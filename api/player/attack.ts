import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { readNpcWound, woundActive, woundShieldUntil } from '../_npc-wounds.js';
import { NPC_ATTACK_HOLD_MS, npcAttackRefusal, pinNpc } from '../_npc-attack-hold.js';
import { cors, parseJsonBody, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { onlineStore } from '../_realtime/online-store.js';
import { journeyChallengeLocation } from '../first-pact/_journey-presence.js';
import { attackBlock, worldInteractionBlock, isBelowAttackableFloor, ATTACKABLE_MIN_LEVEL } from '../_realtime/presence-gating.js';
import type { OnlinePlayer } from '../_realtime/types.js';
import { kickPlayer } from '../_realtime/notify.js';
import { kv } from '../_storage.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { loadSectorWar } from '../_sector-war-store.js';
import { isSectorWarActive, sectorWarId, type SectorWarSession } from '../_sector-war.js';
import { alertSectorPreparation } from '../_war-preparations.js';
import { endOwnFieldRecoveryShield } from '../_field-recovery-shield.js';
import { worldBossPvpProtectionBlock, withWorldBossPvpLock } from '../world-boss-event/_pvp-protection.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    // Require a logged-in player. Prevents anonymous DoS where any name
    // can be marked as "engaged" to block their PvP.
    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });

    // Per-actor rate limit. Without this, an authed attacker could hammer
    // /api/player/attack against arbitrary `targetName` values, repeatedly
    // overwriting their presence row (and refreshing the 60s TTL — keeping
    // them perpetually "engaged" so their own PvP gets blocked). 6 per
    // 60s leaves plenty of headroom for legitimate fights but kills the
    // spam vector.
    const rlName = identity.admin ? undefined : identity.name;
    if (!identity.admin && !enforceRateLimit(req, res, 'player-attack', 6, 60_000, rlName)) return;

    try {
        const parsed = parseJsonBody(req.body);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        const { targetName, attacker } = parsed.body as { targetName?: string; attacker?: { name?: string } | null };
        if (!targetName) return res.status(400).json({ error: 'Missing targetName.' });

        const targetWorldBossBlock = await worldBossPvpProtectionBlock(safeName(String(targetName)));
        if (targetWorldBossBlock) return res.status(targetWorldBossBlock.status).json({ error: targetWorldBossBlock.error });
        if (!identity.admin) {
            const attackerWorldBossBlock = await worldBossPvpProtectionBlock(identity.name);
            if (attackerWorldBossBlock) return res.status(attackerWorldBossBlock.status).json({ error: attackerWorldBossBlock.error });
        }

        // Attacker's reported name (if any) must match the authed identity —
        // a player can't initiate an attack masquerading as someone else.
        if (!identity.admin && attacker && attacker.name) {
            const claimedName = safeName(String(attacker.name));
            if (claimedName !== identity.name) {
                return res.status(403).json({ error: 'Attacker name does not match authenticated user.' });
            }
        }

        // Presence is in process memory; get → check → set runs synchronously on
        // Node's single thread (no await gap for a concurrent heartbeat to
        // interleave), so no lock is needed. setPendingAttacker does NOT bump the
        // target's lastSeen — the same "can't be perpetually refreshed" property
        // the old `ex: 60` re-stamp guaranteed. attackBlock carries the offline
        // (404), Academy-protection (403 for sub-Genin), and traveling / engaged
        // / in-battle (409) gates.
        const targetPresence = onlineStore.get(targetName);
        const road=identity.admin?null:journeyChallengeLocation(identity.name,targetName);
        if (!identity.admin) {
            if(road && road!=='allowed')return res.status(409).json({error:road});
            const locationBlock = road ? null : worldInteractionBlock(onlineStore.get(identity.name), targetPresence);
            if (locationBlock) return res.status(locationBlock.status).json({ error: locationBlock.error });
        }
        // The presence `level` is whatever the target's own client last sent, so a
        // level-60 player claiming level 5 there would be refused as a newcomer by
        // every attacker, forever. For player attacks the newcomer floor is
        // checked from the target's SAVE below; presence keeps its other gates.
        const block = attackBlock(identity.admin ? targetPresence : withoutClaimedLevel(targetPresence));
        if (block) return res.status(block.status).json({ error: block.error });
        // Post-defeat protection, read from the target's AUTHORITATIVE save.
        //
        // It is deliberately not read from presence: the presence character is
        // whatever the target's own client sent, so a `hospitalized` or shield
        // field there would be self-declared permanent immunity — the exact bug
        // server-owned `inBattle` was introduced to close. `hospitalized` /
        // `hospitalizedUntil` / `pvpShieldUntil` are all enforced server-side in
        // the save validator, so the save is the only trustworthy source.
        //
        // Why this matters beyond the fight itself: stamping `pendingAttacker` on
        // a downed player makes `engagedInWorldDuel` refuse their safe-zone exit
        // (api/_realtime/world-duel-engagement.ts). The heartbeat clears the
        // stamp each cycle, so at 6 attacks/minute a single attacker could pin a
        // recovering player out of town indefinitely — and unlike the rewards,
        // which are capped at 3 per target per day, nothing capped the attacks.
        // The offline path already refused this ("Target has already been
        // defeated.", api/player/sleeper-kill.ts); the online path now agrees.
        // The war on the target's sector, when this attack is between its two sides.
        let war: { contest: SectorWarSession; targetVillage: string } | null = null;
        if (!identity.admin) {
            const targetSave = await kv.get<{ character?: Record<string, unknown> }>(`save:${safeName(targetName)}`);
            const targetChar = targetSave?.character;
            if (targetPresence && !road) {
                try { war = await warBetween(identity.name, targetChar, targetPresence.sector); }
                catch {
                    return res.status(503).json({ error: 'Could not verify the sector battle type. Try Attack again.' });
                }
            }
            // In a Card or Pet war the two sides fight in the war's own game. A
            // shinobi fight here would score nothing for the war, so it never
            // starts. The client normally routes there itself
            // (lib/sector-war-engagement.ts), but its copy of the contest can be
            // missing or stale; the refusal names the contest so it can start the
            // right battle instead.
            if (war && war.contest.winCondition !== 'combat') {
                return res.status(409).json({
                    error: `This sector's war is fought with ${war.contest.winCondition} battles.`,
                    sectorContest: { kind: war.contest.winCondition, sectorWarId: war.contest.id },
                });
            }
            if (targetChar) {
                const now = Date.now();
                if (isBelowAttackableFloor(Math.floor(Number(targetChar.level ?? 0)) || 0)) {
                    return res.status(403).json({
                        error: `Shinobi below level ${ATTACKABLE_MIN_LEVEL} are under newcomer protection and cannot be attacked.`,
                    });
                }
                if (isIncapacitated(targetChar, now)) {
                    return res.status(409).json({ error: 'Target has already been defeated.' });
                }
                // A Cinderhold NPC's vitals are never written back; its defeat
                // lives in its wound row (api/_npc-wounds.ts), read here so it
                // answers exactly as a beaten player's save would.
                const npcWound = isNpcAccount(safeName(String(targetName))) ? await readNpcWound(safeName(String(targetName))) : null;
                if (npcWound && woundActive(npcWound, now)) {
                    return res.status(409).json({ error: 'Target has already been defeated.' });
                }
                const shieldedUntil = Math.max(Math.floor(Number(targetChar.pvpShieldUntil ?? 0)) || 0, woundShieldUntil(npcWound, now));
                if (shieldedUntil > now) {
                    return res.status(409).json({
                        error: 'Target is recovering from a recent defeat.',
                        retryAfterMs: shieldedUntil - now,
                    });
                }
            }
        }
        // PvP admission is serialized against world-boss queue joins for both participants.
        if (!identity.admin) endOwnFieldRecoveryShield(identity.name);
        const protectedPlayers = identity.admin ? [safeName(String(targetName))] : [identity.name, safeName(String(targetName))];
        // A Cinderhold NPC has no client to wake and is reserved by the duel's own
        // seal (api/_npc-duel.ts), so it gets no attack flag: one would only let
        // repeated attacks with no duel behind them hold it out of reach.
        const npcTarget = isNpcAccount(safeName(String(targetName)));
        // Instead it is pinned where it stands for a few seconds (api/_npc-attack-hold.ts),
        // and a second attacker meanwhile is refused as a pending attacker refuses one.
        const npcSlug = safeName(String(targetName));
        if (npcTarget && !identity.admin) {
            const refusal = npcAttackRefusal(npcSlug, identity.name);
            if (refusal) return res.status(409).json({ error: refusal });
        }
        const admission = await withWorldBossPvpLock(protectedPlayers, () =>
            npcTarget ? !!onlineStore.get(targetName) : onlineStore.setPendingAttacker(targetName, attacker ?? null));
        if (!admission.ok) return res.status(admission.block.status).json({ error: admission.block.error });
        if (!identity.admin && !admission.value) return res.status(404).json({ error: 'Target is no longer online.' });
        if (npcTarget && !identity.admin) pinNpc(npcSlug, `attack:${identity.name}`, Date.now() + NPC_ATTACK_HOLD_MS);
        // Instant delivery: nudge the target to run an immediate heartbeat (which
        // is the authoritative path that reads + clears pendingAttacker). No-op if
        // the target has no socket / realtime is off — the poll still delivers it.
        if (!npcTarget) kickPlayer(targetName, 'attack');
        if (!identity.admin && attacker && war) {
            // Only an admitted world attack between this contest's two sides.
            const now = Date.now();
            await alertSectorPreparation(war.contest, `combat:${identity.name}:${safeName(targetName)}:${now}`, 'combat', now, war.targetVillage)
                .catch(() => undefined);
        }
        return res.status(200).json({ ok: true });
    } catch (err) {
        console.error('[attack]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}

/** The presence record with its client-claimed level dropped (0 = unknown, not protected). */
function withoutClaimedLevel(target: OnlinePlayer | null): OnlinePlayer | null {
    if (!target) return target;
    const character = { ...((target.character as Record<string, unknown> | null) ?? {}) };
    delete character.level;
    return { ...target, character } as OnlinePlayer;
}

/** Check the two possible declarations for this pair. A failed read must never
 * turn a card or pet attack into an unrelated shinobi fight. */
async function warBetween(
    attackerName: string,
    targetChar: Record<string, unknown> | undefined,
    sector: number,
): Promise<{ contest: SectorWarSession; targetVillage: string } | null> {
    const b = String(targetChar?.village ?? '').trim();
    if (!b || sector <= 0) return null;
    const from = await kv.get<{ character?: { village?: string } }>(`save:${attackerName}`);
    const a = String(from?.character?.village ?? '').trim();
    if (!a || a === b) return null;
    const wars = await Promise.all([loadSectorWar(sectorWarId(sector, a, b)), loadSectorWar(sectorWarId(sector, b, a))]);
    const now = Date.now();
    for (const contest of wars) {
        if (!contest || contest.sector !== sector || !isSectorWarActive(contest, now)) continue;
        const sides = [contest.attackerVillage, contest.defenderVillage];
        if (sides.includes(a) && sides.includes(b)) return { contest, targetVillage: b };
    }
    return null;
}
