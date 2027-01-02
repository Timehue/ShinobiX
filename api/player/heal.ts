import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { hospitalDischargeRestoresHpOnly } from '../_release-flags.js';
import { dischargeJourneyAdmission } from '../../shared/first-pact-recovery.js';
import { kv } from '../_storage.js';
import { safeName, cors } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { onlineStore } from '../_realtime/online-store.js';
import { kickPlayer } from '../_realtime/notify.js';
import { masteryBonus, masteryHasCapstone } from '../_profession-mastery.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { claimTimedBenefit } from '../save/_timed-claim.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict, SAVE_VERSION_CONFLICT_REPLY } from '../save/_projected-write.js';
import { hospitalDischargeBaseCost } from '../../shared/hospital-discharge-cost.js';
import { getDurableSettlement } from '../_durable-settlement.js';
import { parseSettlementRequestId } from '../_settlement-receipts.js';
import { recordEconomyTxn } from '../_economy.js';
import { memberClanBuildingLevels } from '../../shared/beast-seal.js';
import {
    CrossHealSettlementError,
    crossHealTerms,
    crossHealTransaction,
    settleCrossPlayerHeal,
} from './_cross-heal-settlement.js';
import {
    reportMissionEvent,
    professionRankForXp,
    healerPerTargetCooldownMs,
    HEALER_WORLDWIDE_RANK,
    type CompletedMissionInfo,
} from '../missions/_progress.js';

// Per-target cooldown is now rank-scaled via healerPerTargetCooldownMs(rank).
// Baseline (rank 1) is 5 min; rank 10 is 1.5 min. See api/missions/_progress.ts.
// The base heal XP (capped at 100, then x HEALER_HEAL_XP_MULT) is ./_healer-heal-xp.ts.
// Pay-to-skip discharge cost is shared with the client and scales from level 1
// to the existing 2,500-ryo cap at level 100. Charged only before free checkout.

// Server-side mirror of the client hospital-discount math
// (shinobij.client/src/lib/village-upgrades.ts getHospitalDiscountPercent +
// clan-upgrades.ts clanUpgradeEffectPercent('medicalWing')). The Hospital UI
// shows a discounted discharge price; without mirroring it here the server
// charged/required an undiscounted price — overcharging upgraded players and
// hard-blocking anyone holding between the discounted price and full price.
// Keep the discount constants in sync with the client (village hospital perLevel 1%, max 50 levels; clan
// Medical Wing 0.3%/level capped at 15%; medics clan doctrine 5%). The doctrine
// component was previously missing here, so the Hospital UI showed a medics-clan
// discount the server never actually applied. Pinned by _cross-build-parity.test.
const VILLAGE_HOSPITAL_MAX_LEVEL = 50;
const VILLAGE_HOSPITAL_PCT_PER_LEVEL = 1;
const CLAN_MEDICAL_WING_PCT_PER_LEVEL = 0.3;
const CLAN_MEDICAL_WING_MAX_PCT = 15;
// Mirror of DOCTRINE_HOSPITAL_DISCOUNT in shinobij.client/src/lib/clan-doctrines.ts.
const DOCTRINE_HOSPITAL_DISCOUNT_PCT = 5;
function hospitalDiscountPct(char: Record<string, unknown>): number {
    const upgrades = (char.villageUpgrades ?? {}) as Record<string, unknown>;
    const hospLvl = Math.min(VILLAGE_HOSPITAL_MAX_LEVEL, Math.max(0, Math.floor(Number(upgrades.hospital ?? 0))));
    const villagePct = hospLvl * VILLAGE_HOSPITAL_PCT_PER_LEVEL;
    const clanLevels = memberClanBuildingLevels(char, Date.now());
    const medLvl = Math.max(0, Math.floor(Number(clanLevels.medicalWing ?? 0)));
    const clanPct = Math.min(CLAN_MEDICAL_WING_MAX_PCT, CLAN_MEDICAL_WING_PCT_PER_LEVEL * medLvl);
    const doctrinePct = char.clanDoctrine === 'medics' ? DOCTRINE_HOSPITAL_DISCOUNT_PCT : 0;
    return villagePct + clanPct + doctrinePct;
}
// discountCost(level-scaled base price, pct), mirroring lib/village-upgrades.ts.
function discountedDischargeCost(char: Record<string, unknown>): number {
    const pct = hospitalDiscountPct(char);
    return Math.max(1, Math.floor(hospitalDischargeBaseCost(char.level) * Math.max(0, 1 - pct / 100)));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const targetName = safeName(String(body.targetName ?? ''));
        const healerName = safeName(String(body.healerName ?? ''));
        const paySkip = body.paySkip === true;
        const topUp = body.topUp === true;
        if (!targetName) return res.status(400).json({ error: 'Invalid target name.' });

        // Caller identity. For self-heal, identity must match targetName.
        // For cross-player heal (Healer profession), identity matches healerName.
        const identityCandidate = healerName || targetName;
        const identity = await authedPlayerOrAdmin(req, identityCandidate);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });

        const isSelfHeal = identity.admin || identity.name === targetName;
        const actorName = identity.admin ? (healerName || targetName) : identity.name;

        // Fetch target. The full self-heal / cross-heal flow below does
        // read-modify-write on save:<target>; that's serialized under a
        // lock further down to keep a concurrent auto-save from clobbering
        // the heal write. The initial read here is fine outside the lock
        // because we re-read inside before mutating.
        const targetKey = `save:${targetName}`;
        const targetRecord = await kv.get<Record<string, unknown>>(targetKey);
        if (!targetRecord) return res.status(404).json({ error: 'Player not found.' });
        const targetChar = targetRecord.character as Record<string, unknown> | undefined;
        if (!targetChar) return res.status(404).json({ error: 'Character not found.' });

        // Self-heals and Healer-rank-<10 cross-heals require the target to be
        // hospitalized. Rank-10 Healers can also heal merely-injured (non-
        // hospitalized) same-village players anywhere in the world.
        const targetHospitalized = !!targetChar.hospitalized;
        const targetHp = Number(targetChar.hp ?? 0);
        const targetMaxHp = Number(targetChar.maxHp ?? 0);
        const targetInjured = targetMaxHp > 0 && targetHp < targetMaxHp;

        if (isSelfHeal) {
            if (topUp) {
                if (targetHospitalized) {
                    return res.status(400).json({ error: 'Use hospital discharge while admitted.' });
                }
                if (!identity.admin && targetChar.profession !== 'healer') {
                    return res.status(403).json({ error: 'Only Healers can self-heal at the hospital.' });
                }
                if (!identity.admin && onlineStore.get(targetName)?.inBattle) {
                    return res.status(409).json({ error: 'Cannot heal while in an active battle.' });
                }
                // Self top-up gets the SAME rank-scaled cooldown a Healer's heal on
                // anyone else already has (healerPerTargetCooldownMs, 5 min at rank
                // 1 → 1.5 min at rank 10). Without it this was an uncapped, uncooled
                // free restore that did not even require being hurt — a strictly
                // better version of the loop F1 closes everywhere else.
                //
                // Floored at 60 s: the Full Recovery capstone zeroes the cooldown
                // for healing OTHERS, which is the intended reward, but zeroing it
                // here would hand that Healer an instant-refill button again.
                type Reply = { status: 200 | 400 | 403 | 409 | 429; body: Record<string, unknown> };
                const toppedUp = await mutatePlayerSave<Reply>(targetName, async ({ character: freshChar, saveKey, record }) => {
                    const refuse = (reply: Reply) => ({ ok: true as const, write: false, character: freshChar, value: reply });
                    if (!identity.admin && freshChar.profession !== 'healer') {
                        return refuse({ status: 403, body: { error: 'Only Healers can self-heal at the hospital.' } });
                    }
                    if (freshChar.hospitalized) {
                        return refuse({ status: 400, body: { error: 'Use hospital discharge while admitted.' } });
                    }
                    if (!identity.admin && onlineStore.get(targetName)?.inBattle) {
                        return refuse({ status: 409, body: { error: 'Cannot heal while in an active battle.' } });
                    }
                    const restoresHpOnly = hospitalDischargeRestoresHpOnly();
                    if (!identity.admin && restoresHpOnly && Number(freshChar.hp) >= Number(freshChar.maxHp)) {
                        return refuse({ status: 400, body: { error: 'You are already at full HP.' } });
                    }
                    // Spend the cooldown with the recovery it pays for.
                    let cooldown: Awaited<ReturnType<typeof claimTimedBenefit>> = {};
                    if (!identity.admin) {
                        const selfRank = professionRankForXp('healer', Number(freshChar.professionXp ?? 0));
                        const selfCooldownMs = Math.max(60_000, healerPerTargetCooldownMs(selfRank));
                        const selfCooldownKey = `heal:self:${targetName}`;
                        cooldown = await claimTimedBenefit(
                            { saveKey, record }, selfCooldownKey,
                            Math.max(1, Math.ceil(selfCooldownMs / 1000)), { at: Date.now() },
                        );
                        if (!cooldown) {
                            const existing = await kv.get<{ at: number }>(selfCooldownKey);
                            // A vanished key (TTL raced this read) must not report 0 —
                            // the client treats 0 as "ready" and retries immediately.
                            const elapsed = existing?.at ? Date.now() - Number(existing.at) : selfCooldownMs / 2;
                            return refuse({
                                status: 429,
                                body: {
                                    error: 'You have recently recovered. Rest before treating yourself again.',
                                    retryAfterMs: Math.max(1_000, Math.ceil(selfCooldownMs - elapsed)),
                                },
                            });
                        }
                    }
                    // A Healer's self top-up mends INJURY. It used to hand back
                    // all three bars, free, with no cooldown and without even
                    // requiring a defeat — a full restore button. Chakra and
                    // stamina now come from resting or the Cafeteria like
                    // everyone else's. (MMORPG behavior audit F1.)
                    const healed = {
                        ...freshChar,
                        hp: freshChar.maxHp,
                        ...(restoresHpOnly ? {} : {
                            chakra: freshChar.maxChakra,
                            stamina: freshChar.maxStamina,
                        }),
                    };
                    return {
                        ok: true,
                        character: healed,
                        value: {
                            status: 200,
                            body: {
                                ok: true,
                                kind: 'self-top-up',
                                chargedRyo: 0,
                                hp: healed.hp,
                                chakra: healed.chakra,
                                stamina: healed.stamina,
                            },
                        },
                        ...cooldown,
                    };
                });
                if (!toppedUp.ok) return res.status(404).json({ error: toppedUp.code === 'character-not-found' ? 'Character not found.' : 'Player not found.' });
                const topUpResult = toppedUp.value;
                if (topUpResult.status === 200) topUpResult.body._saveVersion = toppedUp._saveVersion;
                return res.status(topUpResult.status).json(topUpResult.body);
            }

            // Self-heal / hospital checkout. Three flavors:
            //   (a) Healer's free checkout — Healers always discharge free.
            //   (b) Wait-out checkout — anyone, after hospital timer expires.
            //   (c) Pay-skip discharge — pay the level-scaled fee to skip the
            //       remaining timer. Charged SERVER-side here.
            //       Previously this was a client-only flow that deducted ryo
            //       locally but the save validator reverted the discharge,
            //       so players paid ryo for nothing. Now the server applies
            //       both the charge AND the discharge in one transaction.
            if (!targetHospitalized) return res.status(200).json({ ok: true, kind: 'self', chargedRyo: 0, alreadyDischarged: true, character: targetChar, _saveVersion: Number(targetRecord._saveVersion ?? 0) });
            // Wrap the discharge write under the save lock. Without it a
            // concurrent /api/save POST (auto-save fired in the same tick
            // as the discharge button press) can wipe the ryo charge or
            // re-set the hospitalized flag using its stale snapshot. We
            // re-read inside the lock to fold in any fresh ryo gains.
            type Discharge = { status: 200 | 402 | 409 | 429; body: Record<string, unknown>; withSave?: boolean };
            // The discharge is a value (the stay ends) and its debit is guarded by
            // the admission stamp, so re-running it after a lost compare-and-set
            // charges and discharges once.
            const discharged = await retryOnSaveVersionConflict(() => mutatePlayerSave<Discharge>(targetName, async ({ character: freshChar }) => {
                const refuse = (reply: Discharge) => ({ ok: true as const, write: false, character: freshChar, value: reply });
                // Re-check every eligibility and price input under the lock. Two
                // concurrent pay-skip requests may both have observed the old
                // hospitalized snapshot above; only the first may debit it.
                if (!freshChar.hospitalized) {
                    return refuse({ status: 200, body: { ok: true, kind: 'self', chargedRyo: 0, alreadyDischarged: true }, withSave: true });
                }
                // A delayed request from a prior stay must not buy treatment for
                // a new defeat. Use the existing server-minted admission stamp,
                // checked under the same lock as the debit and discharge. Zero
                // explicitly supports legacy saves that predate that stamp.
                const requestedAdmission = body.hospitalizedAt;
                if (typeof requestedAdmission !== 'number'
                    || !Number.isSafeInteger(requestedAdmission)
                    || requestedAdmission < 0
                    || requestedAdmission !== Number(freshChar.hospitalizedAt ?? 0)) {
                    return refuse({
                        status: 409,
                        body: {
                            error: 'Your hospital admission changed. Refresh to review your current treatment before trying again.',
                            reason: 'hospital-admission-changed',
                        },
                    });
                }
                const freshUntil = Number(freshChar.hospitalizedUntil ?? 0);
                const freshTimerExpired = !freshUntil || Date.now() >= freshUntil;
                const freshSelfIsHealer = freshChar.profession === 'healer';
                const freshDischargeCost = discountedDischargeCost(freshChar);
                let freshChargedRyo = 0;
                if (!identity.admin && !freshTimerExpired && !freshSelfIsHealer) {
                    if (!paySkip) {
                        return refuse({ status: 429, body: { error: 'Hospital timer not yet expired.', retryAfterMs: Math.max(0, freshUntil - Date.now()) } });
                    }
                    if (Number(freshChar.ryo ?? 0) < freshDischargeCost) {
                        return refuse({ status: 402, body: { error: `Need ${freshDischargeCost} ryo to pay-skip discharge.` } });
                    }
                    freshChargedRyo = freshDischargeCost;
                }
                // The hospital treats INJURY. Handing back chakra and stamina too
                // made a defeat the cheapest and fastest full restore in the game
                // — free and in 60 s, against a 100-ryo Feast and (before the
                // pooled-regen change) a 2h46m rest at level 100. Discharge now
                // returns HP; exhaustion is recovered by resting or at the
                // Cafeteria. Nothing is TAKEN on defeat: this only stops defeat
                // being a reward. (MMORPG behavior audit F1.)
                const restoresHpOnly = hospitalDischargeRestoresHpOnly();
                const dischargedAt=Date.now();
                return {
                    ok: true,
                    character: {
                        ...freshChar,
                        hp: freshChar.maxHp,
                        ...(restoresHpOnly ? {} : {
                            chakra: freshChar.maxChakra,
                            stamina: freshChar.maxStamina,
                        }),
                        hospitalized: false,
                        hospitalizedUntil: 0,
                        hospitalizedAt: 0,
                        // Marker read by sanitizeCharacterSave (api/save/[name].ts):
                        // inside its grace window, a stale in-flight `hospitalized:true`
                        // autosave racing this discharge is ignored instead of
                        // re-admitting the player with a fresh timer.
                        lastDischargeAt: dischargedAt,
                        ...dischargeJourneyAdmission(freshChar,dischargedAt),
                        ryo: Math.max(0, Number(freshChar.ryo ?? 0) - freshChargedRyo),
                    },
                    value: { status: 200, body: { ok: true, kind: 'self', chargedRyo: freshChargedRyo }, withSave: true },
                };
            }));
            if (!discharged.ok) return res.status(404).json({ error: discharged.code === 'character-not-found' ? 'Character not found.' : 'Player not found.' });
            const dischargeResult = discharged.value;
            // Economy telemetry (I-19): the committed pay-skip fee. Refusals and the
            // already-discharged replay report chargedRyo 0 and log nothing.
            const chargedRyo = Number(dischargeResult.body.chargedRyo ?? 0);
            if (dischargeResult.status === 200 && chargedRyo > 0) {
                void recordEconomyTxn({ txnId: `hospital-pay-skip:${targetName}:${discharged._saveVersion}`, player: targetName, currency: 'ryo', delta: -chargedRyo, source: 'hospital.pay-skip', balanceAfter: Number(discharged.character.ryo ?? 0) });
            }
            if (dischargeResult.withSave) {
                dischargeResult.body.character = discharged.character;
                dischargeResult.body._saveVersion = discharged._saveVersion;
            }
            return res.status(dischargeResult.status).json(dischargeResult.body);
        }

        // Cross-player heal — requires Healer profession.
        const healerKey = `save:${actorName}`;
        const healerRecord = await kv.get<Record<string, unknown>>(healerKey);
        if (!healerRecord) return res.status(404).json({ error: 'Healer not found.' });
        const healerChar = healerRecord.character as Record<string, unknown> | undefined;
        if (!healerChar) return res.status(404).json({ error: 'Healer character not found.' });

        const requestId = parseSettlementRequestId(body.requestId);
        if (!requestId) return res.status(400).json({ error: 'A valid requestId is required for cross-player healing.' });
        const { transactionId } = crossHealTransaction(requestId, actorName, targetName);
        const priorSettlement = await getDurableSettlement(transactionId, { kv });
        if (priorSettlement && ['debit-applied', 'credit-applied', 'reconciliation-required', 'completed', 'refunded'].includes(priorSettlement.state)) {
            try {
                const resumed = await settleCrossPlayerHeal({ requestId, actorName, targetName });
                return res.status(200).json(await treatmentReply(resumed, actorName, targetName, requestId));
            } catch (error) {
                // A refunded heal never landed, so it holds no turn on this patient.
                if (error instanceof CrossHealSettlementError && error.details.refunded === true) {
                    const turnKey = `heal:lastHealedAt:${targetName}`;
                    const marker = await kv.get<{ transactionId?: string; by?: string }>(turnKey).catch(() => null);
                    if (marker?.transactionId === transactionId && marker.by === actorName) {
                        await kv.delIfEqual(turnKey, marker).catch(() => undefined);
                    }
                }
                throw error;
            }
        }

        if (!identity.admin && healerChar.profession !== 'healer') {
            return res.status(403).json({ error: 'Only Healers can heal other players.' });
        }

        // Same-village requirement (admins exempt).
        if (!identity.admin && healerChar.village !== targetChar.village) {
            return res.status(403).json({ error: 'Healer and target must be in the same village.' });
        }

        // Hospital vs world-wide rules:
        //   Rank 1-9: target must be hospitalized.
        //   Rank 10+: target may be merely injured (HP < maxHp) anywhere in the
        //             world (same-village gate above still applies).
        // Rank derived from professionXp via the canonical threshold table —
        // never from the saved professionRank field (which a corrupted save
        // or admin edit could trivially set to 10).
        const healerRank = professionRankForXp('healer', Number(healerChar.professionXp ?? 0));
        // Mastery capstone (Village Lifeline) also grants the world-wide / any-
        // sector heal, even before the Rank-10 unlock.
        const hasLifeline = masteryHasCapstone('healer', healerChar.masterySpec, 'village-lifeline');
        if (!identity.admin && !targetHospitalized) {
            if (healerRank < HEALER_WORLDWIDE_RANK && !hasLifeline) {
                return res.status(400).json({ error: `Target is not hospitalized. World-wide healing unlocks at Rank ${HEALER_WORLDWIDE_RANK}.` });
            }
            if (!targetInjured) {
                return res.status(400).json({ error: 'Target is at full HP. There is nothing to heal.' });
            }
        }

        // Reject active-battle heals before reserving the cooldown. A failed
        // eligibility check must never lock every Healer out of this target.
        if (!identity.admin && onlineStore.get(targetName)?.inBattle) {
            return res.status(409).json({ error: 'Target is in an active battle.' });
        }

        // Per-target cooldown — any Healer touching the same target shares
        // the same lockout (prevents two-Healer ping-pong farming). Rank-
        // scaled: r1=5min, r10=1.5min. Higher-rank Healers can ping-pong
        // a single target faster (still bounded so they can't farm one
        // hospitalized friend for unlimited XP).
        //
        // Use NX-set-with-TTL as the cooldown gate instead of get-then-set:
        // the previous pattern let two healers (or one healer firing twice)
        // both pass the "no entry" check and both heal before either
        // stamped the cooldown. NX-set is atomic in Redis/our KV shim, so
        // exactly one of N racing healers wins the reservation; the others
        // see placed=false and get 429'd. Admins bypass the gate.
        const cooldownKey = `heal:lastHealedAt:${targetName}`;
        // Mastery: Field Triage / Tireless / Vigil reduce the per-target cooldown;
        // Full Recovery removes it entirely (heal anyone, anytime).
        const cdReductionPct = Math.min(80, masteryBonus('healer', healerChar.masterySpec, 'healCooldownPct'));
        const hasFullRecovery = masteryHasCapstone('healer', healerChar.masterySpec, 'full-recovery');
        const effectiveCooldownMs = hasFullRecovery ? 0 : Math.round(healerPerTargetCooldownMs(healerRank) * (1 - cdReductionPct / 100));
        if (!identity.admin && effectiveCooldownMs > 0) {
            const placed = await kv.set(
                cooldownKey,
                { at: Date.now(), by: actorName, transactionId },
                { nx: true, ex: Math.max(1, Math.ceil(effectiveCooldownMs / 1000)) } as never,
            );
            if (!placed) {
                // Reservation lost — read the existing entry to compute the
                // retry-after hint. If the key has already vanished (TTL
                // expired between NX-fail and this read), we must NOT return
                // retryAfterMs=0 because the client treats 0 as "ready" and
                // retries immediately, defeating the cooldown. Floor the
                // hint at half the cooldown so the client always waits.
                const existing = await kv.get<{ at: number; by: string; transactionId?: string }>(cooldownKey);
                // A retry for the same durable heal owns this reservation and
                // may resume. A different request still observes the shared
                // per-target cooldown.
                if (existing?.transactionId === transactionId) {
                    // Continue into the receipt-backed settlement below.
                } else {
                    const elapsed = existing?.at ? Date.now() - existing.at : 0;
                    const computed = effectiveCooldownMs - elapsed;
                    const retryAfterMs = existing
                        ? Math.max(250, computed)
                        : Math.max(250, Math.floor(effectiveCooldownMs / 2));
                    return res.status(429).json({
                        error: 'Target was healed recently. Try again later.',
                        retryAfterMs,
                    });
                }
            }
        }

        // The settlement confirms eligibility and recalculates the price
        // against the two locked saves after their idle recovery.
        let healed;
        try {
            healed = await settleCrossPlayerHeal({
                requestId,
                actorName,
                targetName,
                core: crossHealTerms(healerChar, targetChar),
                admissionAt: Number(targetChar.hospitalizedAt ?? 0),
            });
        } catch (error) {
            if (error instanceof CrossHealSettlementError) {
                if (error.status < 500 && !identity.admin && effectiveCooldownMs > 0) {
                    // A second healer may have reserved a new turn during cleanup.
                    const marker = await kv.get<{ transactionId?: string; by?: string }>(cooldownKey);
                    if (marker?.transactionId === transactionId && marker.by === actorName) {
                        await kv.delIfEqual(cooldownKey, marker).catch(() => undefined);
                    }
                }
                return res.status(error.status).json({ error: error.message, ...error.details });
            }
            throw error;
        }
        return res.status(200).json(await treatmentReply(healed, actorName, targetName, requestId));
    } catch (err) {
        if (err instanceof CrossHealSettlementError) return res.status(err.status).json({ error: err.message, ...err.details });
        if (isPlayerSaveVersionConflict(err)) return res.status(503).json(SAVE_VERSION_CONFLICT_REPLY);
        console.error('[heal]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}

/** Only the call that wrote the patient owes a notification and mission events.
 * The healer may already have paid on a previous attempt. */
async function treatmentReply(
    healed: Awaited<ReturnType<typeof settleCrossPlayerHeal>>,
    actorName: string, targetName: string, requestId: string,
) {
    if (!healed.appliedToTarget) {
        return { ok: true, kind: 'healer', ...healed.result, requestId, replayed: true };
    }
    const healerKey = `save:${actorName}`;
    const { transactionId } = crossHealTransaction(requestId, actorName, targetName);
    // If this heal actually discharged a hospitalized player, queue a one-shot
    // "you were healed" signal for them. Their next heartbeat delivers+clears it
    // (api/player/heartbeat.ts) and the client auto-exits the hospital with a
    // "Healed by {healer}" toast instead of being stuck on the admitted screen
    // until a manual refresh. kickPlayer nudges an immediate heartbeat so it
    // lands within ~1s on the live (socket) host; the HTTP poll is the fallback.
    if (healed.result.targetHospitalized) {
        const key = `heal-signal:${targetName}`;
        const signal = { by: actorName, at: Date.now() };
        try {
            try { await kv.set(key, signal, { ex: 120 }); }
            catch {
                // A lost acknowledgement can leave this signal or a more recent
                // one in place. Only fill the gap if the first write was lost.
                await kv.set(key, signal, { ex: 120, nx: true });
            }
            kickPlayer(targetName, 'heal');
        } catch {
            // Treatment is paid and delivered. The next save read also carries it.
            console.warn('[heal] Could not notify the patient after discharge.');
        }
    }

    // Report daily mission progress (best-effort — don't fail the heal
    // if mission storage hiccups). Auto-grants additional XP onto the
    // healer if a mission completes. Both helpers re-read the character
    // each time so XP stacks correctly.
    let missionXpAwarded = 0;
    let missionsCompleted: CompletedMissionInfo[] = [];
    try {
        const countResult = await reportMissionEvent({
            playerName: actorName,
            profession: 'healer',
            receiptId: transactionId,
            kind: 'healer-heal-count',
        });
        const uniqueResult = await reportMissionEvent({
            playerName: actorName,
            profession: 'healer',
            receiptId: transactionId,
            kind: 'healer-heal-unique',
            targetName: targetName.toLowerCase(),
        });
        missionXpAwarded = countResult.xpAwarded + uniqueResult.xpAwarded;
        missionsCompleted = [...countResult.missionsCompleted, ...uniqueResult.missionsCompleted];
    } catch (err) {
        console.error('[heal] mission progress failed', err);
    }

    // Re-read after mission grants to return the truly final state.
    const finalRecord = await kv.get<Record<string, unknown>>(healerKey);
    const finalChar = finalRecord?.character as Record<string, unknown> | undefined;
    const finalXp = Number(finalChar?.professionXp ?? healed.result.professionXp);
    const finalRank = Number(finalChar?.professionRank ?? healed.result.professionRank);

    return {
        ok: true,
        kind: 'healer',
        ...(healed.replayed ? { replayed: true, targetHospitalized: healed.result.targetHospitalized } : {}),
        xpGained: healed.result.xpGained,
        raidAssist: healed.result.raidAssist,
        missionXpAwarded,
        missionsCompleted,
        professionXp: finalXp,
        professionRank: finalRank,
        chakraCost: healed.result.chakraCost,
        requestId,
        _saveVersion: Number(finalRecord?._saveVersion ?? healed.result._saveVersion),
    };
}
