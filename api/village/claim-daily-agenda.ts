import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { invalidateProcCache } from '../_proc-cache.js';
import { agendaRallies, rallyDoneToday, seededVillageAgenda, verifyAgendaCompletion } from '../_village-agenda.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { MERIT_DAILY_AGENDA, meritNum } from './_village-merit.js';
import { CONTRIBUTION_POINTS, withContributionPoints } from './_contribution-points.js';
import { heldSectorsForVillage } from '../_war-held-sectors.js';
import { assessVillageTax } from '../_war-tax-apply.js';
import { villageTaxEcho } from './_village-tax-echo.js';
import { recordEconomyTxn } from '../_economy.js';
import { readSaveMembership } from '../_save-membership.js';

/*
 * /api/village/claim-daily-agenda  — POST only
 *
 * Server-authoritative VILLAGE-TREASURY half of the daily-agenda reward. The old
 * flow credited the shared village treasury (+15 honorSeals / +1500 ryo / +2
 * boneCharms) via the save blob, which the village-state validator could only
 * cap, not verify — a crafted client could credit arbitrary amounts or claim
 * repeatedly (#17 credit-without-debit on the shared pool).
 *
 * This endpoint credits the FIXED treasury amounts under the village-state lock,
 * at most once per player per UTC day. The claim receipt is committed in the
 * same village-state write as the credit, so an interrupted request can retry
 * without burning the reward or applying it twice.
 *
 * It ALSO credits the player's own fixed PERSONAL reward (audit #7 / Stage 3
 * Phase 2): +750 ryo, +1 boneCharm, +8 honorSeals (Vanguard only). That credit
 * commits through mutatePlayerSave (lock:save:<name>, the same lock the autosave
 * takes, and an exact compare-and-set) with its OWN in-save day receipt
 * committed with the reward — exactly-once, failClosed → 503/retry, and the
 * idle recovery earned since the last save settled rather than discarded — so
 * the player save can no longer be raced and a crafted client
 * can no longer claim the personal reward repeatedly or inflate it. The client
 * still adds the returned `granted` delta to its OWN balance (preserving
 * concurrent ryo gains) and re-asserts via autosave; the two converge. The
 * sanitizer stays permissive for these currencies (they have other legit
 * sources — missions/raids/hunts — until later Stage-3 phases move those too).
 * Task COMPLETION is re-verified server-side: the current agenda pool only
 * contains "control" (sectors held, from world:territory:*, written solely by
 * server endpoints). Client-incremented daily counters are excluded from the
 * rewardable pool until server-side ledgers exist for them.
 *
 * Body: { playerName, village }. Caller MUST be the player (or admin) and a
 * member of `village`. Rate-limited 30/min per actor.
 */

const VILLAGE_STATE_PREFIX = 'game:village-state:';
const AGENDA_TREASURY = { honorSeals: 15, ryo: 1500, boneCharms: 2 } as const;
// Vanguard village tithe (owner ruling 2026-08-17). Village upgrades are shared
// infrastructure funded from this pool, and the Vanguard's whole purpose is to
// be the best at PvP FOR THEIR VILLAGE — but the base agenda credit is
// profession-agnostic, so a Vanguard capping 150 Honor Seals a day funded their
// village exactly as much as someone who never fights. This is the seam that
// makes the role's contribution real: a Vanguard's daily claim pays the
// treasury 50 seals instead of 15.
//
// It lives HERE rather than at the PvP grant on purpose. This path already
// takes the village-state lock, already writes the treasury, and is already
// receipt-guarded one-claim-per-player-per-UTC-day — so the tithe inherits all
// of that. Splitting the seal grant inside api/pvp/claim-rewards.ts would have
// added a brand-new cross-key currency write to the most safety-critical path
// in the game for the same effect.
const AGENDA_TREASURY_VANGUARD_SEALS = 50;
// Personal reward (audit #7 / Stage 3 Phase 2). VERBATIM port of the client
// (App.tsx claimVillageAgenda): flat ryo + boneCharm for everyone; honorSeals
// only for the Vanguard profession (vanguardOnlyHonorSeals). The client's
// fateShards line is nonVanguardShardSubstitute(8) = floor(8/25) = 0, so there
// is no fateShard grant here — omitting it is a zero-balance change.
const AGENDA_PERSONAL = { ryo: 750, boneCharms: 1, honorSeals: 8 } as const;
const AUDIT_LOG_PREFIX = 'audit:village-agenda-claim:';

function villageSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
function num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}
function utcDate(): string {
    return new Date().toISOString().slice(0, 10);
}

export function applyAgendaPersonalReward(char: Record<string, unknown>, date: string) {
    if (char.claimedVillageAgendaDate === date) {
        return {
            character: char,
            alreadyClaimed: true,
            granted: { ryo: 0, boneCharms: 0, honorSeals: 0 },
        };
    }
    const granted = {
        ryo: AGENDA_PERSONAL.ryo,
        boneCharms: AGENDA_PERSONAL.boneCharms,
        honorSeals: char.profession === 'vanguard' ? AGENDA_PERSONAL.honorSeals : 0,
    };
    return {
        character: {
            ...char,
            ryo: num(char.ryo) + granted.ryo,
            boneCharms: num(char.boneCharms) + granted.boneCharms,
            honorSeals: num(char.honorSeals) + granted.honorSeals,
            claimedVillageAgendaDate: date,
            villageMerit: meritNum(char.villageMerit) + MERIT_DAILY_AGENDA,
        },
        alreadyClaimed: false,
        granted,
    };
}

export function applyAgendaTreasuryReward(state: Record<string, unknown>, claimId: string, isVanguard = false) {
    const claimDate = claimId.slice(0, 10);
    const receipts = Array.isArray(state.agendaClaimReceipts)
        ? (state.agendaClaimReceipts as unknown[]).filter((value): value is string =>
            typeof value === 'string' && value.startsWith(`${claimDate}:`))
        : [];
    const treasury = (state.treasury ?? {}) as Record<string, unknown>;
    if (receipts.includes(claimId)) return { state, treasury, alreadyClaimed: true };
    const nextTreasury = {
        ...treasury,
        honorSeals: num(treasury.honorSeals) + (isVanguard ? AGENDA_TREASURY_VANGUARD_SEALS : AGENDA_TREASURY.honorSeals),
        ryo: num(treasury.ryo) + AGENDA_TREASURY.ryo,
        boneCharms: num(treasury.boneCharms) + AGENDA_TREASURY.boneCharms,
    };
    return {
        state: { ...state, treasury: nextTreasury, agendaClaimReceipts: [...receipts, claimId] },
        treasury: nextTreasury,
        alreadyClaimed: false,
    };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const village = typeof body.village === 'string' ? body.village.trim() : '';
        if (!playerName || !village) return res.status(400).json({ error: 'Missing playerName or village.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only claim for yourself.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-agenda-claim', 30, 60_000, identity.name))) return;

        const slug = villageSlug(village);
        if (!slug) return res.status(400).json({ error: 'Invalid village name.' });
        const villageStateKey = `${VILLAGE_STATE_PREFIX}${slug}`;

        // Membership: the caller's character must belong to this village (admin exempt).
        if (!identity.admin) {
            const donorRec = await readSaveMembership(playerName);
            const donorChar = (donorRec?.character ?? null) as Record<string, unknown> | null;
            if (!donorChar) return res.status(404).json({ error: 'Your save was not found.' });
            if (String(donorChar.village ?? '').trim() !== village) {
                return res.status(403).json({ error: 'You are not a member of this village.' });
            }
        }

        const date = utcDate();

        // ── Server-side task-completion check (verifiable subset) ──────────────
        // Re-derive today's seeded agenda and verify it BEFORE crediting or
        // placing any NX marker. The current pool only contains "control"
        // (sectors held): world:territory:* is written by server endpoints, so
        // the count cannot be faked. A village holding none rallies instead:
        // the claimer must have helped the village today, which is checked on
        // the full save inside the personal credit below. A refusal (no marker
        // placed) lets the player re-claim once they meet it. Admins skip -
        // they may test without holding territory.
        let needsRally = false;
        if (!identity.admin) {
            const seededKinds = seededVillageAgenda(village, date).map((task) => task.kind);
            let heldSectors = 0;
            if (seededKinds.includes('control')) {
                // The held WAR sectors (api/_war-held-sectors.ts), the count map
                // control pays on: a stray ownerVillage stamp on a non-war
                // sector no longer completes the task (2026-10 rebalance, I-10).
                try {
                    heldSectors = await heldSectorsForVillage(village);
                } catch (e) {
                    console.error('[village/claim-daily-agenda] territory scan failed', safeLogValue(e));
                    return res.status(503).json({ error: 'Could not read territory. Please retry.' });
                }
            }
            needsRally = seededKinds.includes('control') && agendaRallies(heldSectors);
            if (!needsRally) {
                const gate = verifyAgendaCompletion(seededKinds, heldSectors);
                if (!gate.ok) return res.status(403).json({ error: gate.error });
            }
        }

        // The occupation tax, assessed by the server on a path every member
        // takes daily (2026-10 rebalance, I-11): it used to run only when the
        // client called /api/village/tax. After every refusal above, before the
        // save lock (the tax takes its own locks). Idempotent per day; never throws.
        const villageTax = await assessVillageTax(playerName);

        // ── PERSONAL reward (audit #7 / Stage 3 Phase 2) ───────────────────────
        // Credit the player's OWN fixed agenda reward under lock:save:<name> (the
        // same lock the autosave takes) with its in-save day receipt. The reward
        // and receipt share one write, and a contention abort leaves both absent
        // for a clean retry. Done BEFORE the treasury credit so a personal 503
        // cannot leave a partial personal payout. The client adds the returned
        // `granted` delta to its OWN balance (not the absolute — so concurrent ryo
        // gains elsewhere survive) and re-asserts via autosave; the two converge.
        type Personal = { alreadyClaimed: boolean; granted: { ryo: number; boneCharms: number; honorSeals: number }; isVanguard: boolean; balances: { ryo: number; boneCharms: number; honorSeals: number } };
        let personal: Personal & { saveVersion: number };
        try {
            // The day receipt commits with the reward, so re-running the whole
            // personal credit after a lost compare-and-set pays at most once.
            const out = await retryOnSaveVersionConflict(() => mutatePlayerSave<Personal>(playerName, ({ character: char }) => {
                // Today's claim already paid: answer it again whatever the rally says.
                if (needsRally && char.claimedVillageAgendaDate !== date) {
                    const gate = verifyAgendaCompletion(['control'], 0, rallyDoneToday(char, date));
                    if (!gate.ok) return { ok: false as const, status: 403, error: gate.error };
                }
                const applied = applyAgendaPersonalReward(char, date);
                const nextChar = applied.character;
                return {
                    ok: true,
                    write: !applied.alreadyClaimed,
                    character: nextChar,
                    value: {
                        alreadyClaimed: applied.alreadyClaimed,
                        granted: applied.granted,
                        // `profession` is server-owned (locked to stored by the save
                        // sanitizer), so the tithe cannot be claimed by a forged save.
                        isVanguard: char.profession === 'vanguard',
                        balances: { ryo: num(nextChar.ryo), boneCharms: num(nextChar.boneCharms), honorSeals: num(nextChar.honorSeals) },
                    },
                };
            }));
            // Refusals after the assessment still echo it (its day stamp moved
            // the save version; the client adopts that).
            if (!out.ok) {
                if (out.status === 404) return res.status(404).json({ error: 'Your save was not found.' });
                return res.status(out.status).json({ error: out.error, ...villageTaxEcho(villageTax) });
            }
            personal = { ...out.value, saveVersion: out._saveVersion };
            // Economy telemetry (framework I-19): the agenda reward is a daily faucet.
            if (!personal.alreadyClaimed) {
                for (const currency of ['ryo', 'boneCharms', 'honorSeals'] as const) {
                    const delta = Number(personal.granted[currency]) || 0;
                    if (delta > 0) void recordEconomyTxn({ txnId: `village-agenda:${playerName}:${date}:${currency}`, player: playerName, currency, delta, source: 'village.agenda' });
                }
            }
        } catch (e) {
            console.error('[village/claim-daily-agenda] personal credit failed', e);
            return res.status(503).json({ error: 'Could not credit your daily reward. Please retry.', ...villageTaxEcho(villageTax) });
        }

        // One treasury credit per player per UTC day. The bounded claim-ID list
        // lives in the village state and is written atomically with the treasury
        // increase. If the personal write completed before an interruption, a
        // retry skips it and safely finishes this half.
        const claimId = `${date}:${playerName.toLowerCase()}`;
        const isVanguardClaimer = personal.isVanguard;
        const treasuryOutcome = await withKvLock(villageStateKey, async () => {
            const state = (await kv.get<Record<string, unknown>>(villageStateKey)) ?? {};
            const applied = applyAgendaTreasuryReward(state, claimId, isVanguardClaimer);
            if (!applied.alreadyClaimed) {
                // The day's claim ID guards the points as it guards the tithe.
                await kv.set(villageStateKey, withContributionPoints(applied.state, CONTRIBUTION_POINTS.dailyAgenda));
                invalidateProcCache('game-state:frame');
            }
            return { alreadyClaimed: applied.alreadyClaimed, treasury: applied.treasury };
        }, { failClosed: true });
        const treasury = treasuryOutcome.treasury;

        await kv.set(`${AUDIT_LOG_PREFIX}${slug}:${Date.now()}`, {
            ts: Date.now(),
            actor: identity.admin ? 'admin' : identity.name,
            village,
            player: playerName,
            granted: treasuryOutcome.alreadyClaimed ? { honorSeals: 0, ryo: 0, boneCharms: 0 } : AGENDA_TREASURY,
        }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);

        return res.status(200).json({
            ok: true,
            alreadyClaimed: treasuryOutcome.alreadyClaimed && personal.alreadyClaimed,
            treasuryAlreadyClaimed: treasuryOutcome.alreadyClaimed,
            personalAlreadyClaimed: personal.alreadyClaimed,
            treasury,
            granted: treasuryOutcome.alreadyClaimed ? { honorSeals: 0, ryo: 0, boneCharms: 0 } : AGENDA_TREASURY,
            personal,
            _saveVersion: personal.saveVersion,
            ...villageTaxEcho(villageTax),
        });
    } catch (err) {
        console.error('[village/claim-daily-agenda]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
