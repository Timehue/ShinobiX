import { createHash } from 'node:crypto';
import { RECEIPT_TTL_SEC } from '../_receipts.js';
import { safeName } from '../_utils.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import type { KvLike } from '../_storage.js';
import type { PvpFighter, PvpSession } from './session.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';

/*
 * The physical consequence of a world PvP duel.
 *
 * Sector attacks are continuous engagements: makePvpFighter() hydrates each
 * fighter straight from their SAVE when the session is created with
 * `useCurrentVitals` ("a damaged player who keeps raiding stays damaged"), and
 * session-create refuses a 0-HP attacker outright. Until this module existed
 * only that READ half was wired — nothing ever wrote the vitals back, so both
 * fighters walked away at exactly the HP/chakra/stamina they arrived with.
 * Raiding cost nothing and losing cost nothing, and PvP was the only combat
 * mode in the game with no physical consequence: solo AI fights
 * (missions/_ai-fight-outcome.ts), Hollow Gate and the legacy battle lock all
 * persist surviving HP and hospitalize a knocked-out player.
 *
 * This is the write half. Nothing here decides or pays a reward — it moves the
 * numbers the sealed terminal session already recorded onto the two saves.
 */

/** The stay every other defeat path applies (player/heal.ts, _ai-fight-outcome.ts). */
export const PVP_HOSPITAL_DURATION_MS = 60_000;

/**
 * "Field Recovery" — how long after a human-PvP defeat (or a sleeper KO) a
 * player cannot be raided again. 120 s = the 60 s hospital stay plus 60 s to
 * actually leave the sector once discharged.
 *
 * Deliberately SHORT. On a 100-200 player server, opponent availability is
 * already the binding constraint on Honor Seals (see the tuning note in
 * api/pvp/_vanguard-rewards.ts), so a long immunity would starve legitimate
 * sector PvP to stop a grief the reward caps already make unprofitable. This is
 * a regrouping window, not a punishment for winning.
 *
 * Server-owned: written only by settlement code here and in sleeper-kill, and
 * preserved verbatim by the save sanitizer. A client-writable version would be
 * permanent self-immunity — exactly the F01 `inBattle` bug.
 */
export const PVP_RAID_SHIELD_MS = 120_000;

function num(value: unknown): number {
    return Math.max(0, Math.floor(Number(value) || 0));
}

/** A session vital, clamped to the SAVE's own ceiling. */
function clampVital(sessionValue: unknown, saveMaximum: unknown): number {
    return Math.max(0, Math.min(Math.max(1, num(saveMaximum)), num(sessionValue)));
}

/**
 * Whether this battle carried real vitals IN, and so must carry them OUT.
 *
 * Mirrors the `useCurrentVitals` decision sealed at session-create: continuous
 * engagements (sector raids, village guard/defense) settle, while spar, ranked
 * and arena reset both fighters to full on entry — persisting their exit vitals
 * would invent damage the fight never actually charged.
 */
export function pvpSessionCarriesVitals(session: PvpSession): boolean {
    if (typeof session.continuousVitals === 'boolean') return session.continuousVitals;
    // Rows sealed before the flag existed. `world` is exactly the population
    // that ran with useCurrentVitals=true, so it settles; every other legacy
    // row stays inert rather than guessing a physical cost onto a spar.
    return session.rewardAuthority === 'world';
}

/**
 * Whether `side` leaves this battle in the Hospital.
 *
 * Owner ruling (2026-09-03): a knockout admits, and so does LOSING — including
 * losing on the AFK / turn-deadline forfeit, which is how most abandoned duels
 * actually end. Fleeing is the single exception: a successful flee already
 * costs 10% of max HP (the 'flee' action in move.ts) and returns you to your
 * spot in the sector, which is what makes running away a real choice rather
 * than a strictly worse loss.
 *
 * The knockout check comes FIRST and is outcome-blind, so a mutual KO (a
 * damage-over-time tick that drops the winner on the same turn) admits both
 * fighters, and a fighter who somehow flees at 0 HP is still admitted.
 */
export function pvpFighterIsHospitalized(session: PvpSession, side: 'p1' | 'p2'): boolean {
    const fighter = side === 'p1' ? session.p1 : session.p2;
    if (num(fighter.hp) <= 0) return true;
    // A draw — or a row with no decided winner — has no loser to admit.
    if (!session.winner || session.winner === 'draw') return false;
    if (session.winner === side) return false;
    return session.fleedBy !== side;
}

/**
 * The character patch this battle owes `side`: the vitals it actually left them
 * with, plus a hospital admission when they earned one.
 *
 * Pure. Every vital is clamped to the SAVE's own maxima, never the session's —
 * a session sealed before a level-up (or before gear changed the pool) must not
 * be able to set a vital above the real ceiling. A surviving fighter keeps at
 * least 1 HP, so deciding who is unconscious stays this function's job rather
 * than a rounding artifact's.
 */
export function applyPvpVitalsToCharacter(
    character: Record<string, unknown>,
    session: PvpSession,
    side: 'p1' | 'p2',
    now: number,
): Record<string, unknown> {
    const fighter: PvpFighter = side === 'p1' ? session.p1 : session.p2;
    // Chakra and stamina are spent either way, so both branches read the same.
    //
    // ⚠ This used to be free for the admitted branch, because discharge refilled
    // all three bars. It is not any more (MMORPG behavior audit F1: the hospital
    // treats injury, and exhaustion is rested off or bought back at the
    // Cafeteria), so the spend recorded here now actually persists through a
    // defeat. That is deliberate — losing a fight should not refund the chakra
    // it cost — but it is a real consequence, not the no-op the old comment
    // claimed. It is also why the Field Recovery shield exists: it covers the
    // window in which a discharged loser walks out of the sector.
    const spent = {
        chakra: clampVital(fighter.chakra, character.maxChakra),
        stamina: clampVital(fighter.stamina, character.maxStamina),
    };
    if (pvpFighterIsHospitalized(session, side)) {
        return {
            ...character,
            ...spent,
            hp: 0,
            hospitalized: true,
            hospitalizedAt: now,
            ...(session.firstPactRoad ? {firstPactHospitalReturn:{sessionId:session.battleId,admittedAt:now}} : {}),
            hospitalizedUntil: now + PVP_HOSPITAL_DURATION_MS,
            // Field Recovery: the 60 s admission plus 60 s to get clear of the
            // sector that just beat you. Without it a defeated player popped back
            // to full HP in the same wild sector and was immediately re-raidable
            // — the attacker's own rate limit (6/min) was the only brake, and
            // rewards are capped where attacks are not. See PVP_RAID_SHIELD_MS.
            pvpShieldUntil: now + PVP_RAID_SHIELD_MS,
        };
    }
    return { ...character, ...spent, hp: Math.max(1, clampVital(fighter.hp, character.maxHp)) };
}

/** Per-fighter proof that this exact battle already moved this save's vitals. */
export function pvpVitalsReceiptKey(battleId: string, slug: string): string {
    return `pvp:vitals:${battleId}:${slug}`;
}

/**
 * The IN-SAVE receipt identity for one fighter of one battle. Lives in the
 * character's `serverSettlementReceipts` (the convention every other
 * server-authoritative settlement uses), so the consequence and the proof that
 * it was applied land in the SAME save write. The fingerprint seals the exact
 * vitals and result the terminal session carried, so a same-battle request
 * that somehow disagrees is refused rather than re-applied.
 */
export function pvpVitalsReceiptIdentity(session: PvpSession, side: 'p1' | 'p2'): { requestId: string; fingerprint: string } {
    const fighter = side === 'p1' ? session.p1 : session.p2;
    const slug = safeName(fighter.name);
    const sha = (value: string) => createHash('sha256').update(value).digest('hex');
    return {
        requestId: `pvpvitals_${sha(`${session.battleId}:${slug}`).slice(0, 32)}`,
        fingerprint: sha(JSON.stringify({
            battleId: session.battleId,
            side,
            slug,
            winner: session.winner ?? null,
            fleedBy: session.fleedBy ?? null,
            hp: num(fighter.hp),
            chakra: num(fighter.chakra),
            stamina: num(fighter.stamina),
        })),
    };
}

/** Holds the lock-free receipt markers; the saves themselves commit through mutatePlayerSave. */
type VitalsStore = Pick<KvLike, 'get' | 'set'>;

export type PvpVitalsDeps = {
    now?: number;
};

async function settleFighterVitals(
    store: VitalsStore,
    session: PvpSession,
    side: 'p1' | 'p2',
    now: number,
): Promise<void> {
    const fighter = side === 'p1' ? session.p1 : session.p2;
    const slug = safeName(fighter.name);
    if (!slug) return;
    const receiptKey = pvpVitalsReceiptKey(session.battleId, slug);
    // The finishing move usually settles these vitals; every later replay of
    // the saga (each player's claim, any recovery pass) used to take the
    // fail-closed save lock and read the whole save only to find its receipt
    // inside. This marker is written strictly AFTER the save write that applied
    // the vitals, and the locked path below returns on it unconditionally too,
    // so seeing it first is the same answer without the lock or the
    // multi-hundred-KB read. A missing marker (expired, or its write failed)
    // just falls through to the locked path and the in-save receipt.
    if (await store.get(receiptKey)) return;
    // No save row (mutatePlayerSave's 404) is an NPC guard or a deleted account:
    // there is no body to mark. Not an error, and not something a retry could
    // improve. The vitals and their receipt commit in one write, so re-running
    // after a lost compare-and-set applies them once. The fight's final vitals
    // replace all three pools, so no idle recovery is credited here either way.
    await retryOnSaveVersionConflict(() => mutatePlayerSave<null>(slug, async ({ character: freshChar }) => {
        const unwritten = { ok: true as const, write: false, character: freshChar, value: null };

        // The receipt is what stops a LATER replay from re-hospitalizing a
        // player who has since healed. The terminal session is frozen, so
        // re-writing its vitals is idempotent in VALUE and catastrophic in
        // EFFECT: PvP reward completion legitimately replays for up to 48h
        // (PVP_REWARD_RECOVERY_TTL_SECONDS), which is long enough to span a
        // hospital discharge and another fight.
        //
        // The proof used to be a KV key CLAIMED BEFORE the save write and
        // released on a thrown write. A process death between the claim and the
        // write (the one failure a try/catch cannot see) left the claim standing
        // and the fight's consequence never applied — and every replay then read
        // the claim as "already settled". The proof is now written IN the save,
        // in the same write as the consequence, so the two can only ever land
        // together. The KV marker is written AFTER the save; it serves rows
        // settled by the previous generation and the lock-free check above.
        const legacyMarker = await store.get(receiptKey);
        if (legacyMarker) return unwritten;
        const identity = pvpVitalsReceiptIdentity(session, side);
        const inspected = inspectSettlementReceipt(freshChar, identity.requestId, identity.fingerprint);
        if (inspected.status === 'replay') return unwritten;
        if (inspected.status === 'conflict' || inspected.status === 'invalid') {
            // The same battle cannot legitimately present different vitals: the
            // session is terminal and frozen. Leave the save alone and say so.
            console.error('[pvp/vitals] receipt conflict', { battleId: session.battleId, slug, status: inspected.status });
            return unwritten;
        }
        const settled = appendSettlementReceipt(
            applyPvpVitalsToCharacter(freshChar, session, side, now),
            inspected.receipts,
            {
                requestId: identity.requestId,
                fingerprint: identity.fingerprint,
                value: { kind: 'pvp-vitals', battleId: session.battleId, side },
                settledAt: now,
            },
        );
        return {
            ok: true,
            character: settled,
            value: null,
            // The marker the lock-free check above reads (and readers of the
            // previous generation). The save is already durable, so a failure
            // here changes nothing: the next replay takes the lock, finds the
            // in-save receipt and stops there.
            afterCommit: () => store.set(receiptKey, { battleId: session.battleId, side, name: fighter.name, settledAt: now }, { ex: RECEIPT_TTL_SEC })
                .then(() => undefined, () => undefined),
        };
    }));
}

/**
 * Move both fighters' vitals from the terminal session onto their saves.
 *
 * Locks are taken ONE AT A TIME and never held together: two players can be
 * raiding each other concurrently, and holding save:A while waiting on save:B
 * is the classic inverted-order deadlock. For the same reason nothing here may
 * take BOUNTY_KEY, which is acquired BEFORE a save lock on the bounty path
 * (api/pvp/bounty.ts) — inverting that order would deadlock the two.
 *
 * Reached only from replayCommittedPvpTerminalEffects, whose every call site
 * invokes it after releasing the pvp session lock.
 */
export async function settlePvpTerminalVitals(
    store: VitalsStore,
    session: PvpSession,
    deps: PvpVitalsDeps,
): Promise<void> {
    if (session.status !== 'done') return;
    if (!pvpSessionCarriesVitals(session)) return;
    const now = deps.now ?? Date.now();
    // A Cinderhold NPC's save is rebuilt whole from its roster: a fight never
    // leaves it wounded or in the Hospital, so the next challenger meets it fresh.
    for (const side of ['p1', 'p2'] as const) {
        if (!isNpcAccount(String(session[side]?.name ?? ''))) await settleFighterVitals(store, session, side, now);
    }
}
