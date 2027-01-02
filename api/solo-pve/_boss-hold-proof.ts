/*
 * Breaking a proof Hold from the Dungeon run it belongs to.
 *
 * An Elemental Relic Dungeon boss fight pauses at its Card hold (66%) and its
 * beast hold (33%) (api/solo-pve/_boss-hold.ts). The fight is parked as a
 * solo-PvE session while the player wins the duel in its own mode: a Chronicle
 * match or a Showdown battle, each settled onto the run as its `hold` proof
 * (api/dungeon/_encounter-proof.ts). Nothing the client says breaks the Hold:
 * the action service and the state read look at the run in the player's save,
 * and break it only when the run's own hold proof is there.
 *
 * A broken proof stays on the run, so a boss fight retried on the same run
 * breaks that Hold again as soon as it rises.
 */
import { kv } from '../_storage.js';
import { withKvLock, type LockOptions } from '../_lock.js';
import { readSoloPveSession, soloPveSessionKey, writeSoloPveSession } from './_store.js';
import { DUNGEON_HOLD_LOSS_HP_PCT, dungeonCardWasWon, dungeonHoldLosses, dungeonPetWasWon } from '../dungeon/_proof-state.js';
import { continueSoloPveExchange } from './_engine.js';
import { breakBossHoldByProof, bossHoldRaised } from './_boss-hold.js';
import { recordSoloPveStep, type SoloPveSession } from './_session.js';

/** Which hold duels the run has won, and how many of each it has lost. */
export type BossHoldProofs = { card: boolean; pet: boolean; losses?: { card: number; pet: number } };

/** Read which hold duels the named run has won. Nothing for another run. */
export type BossHoldProofReader = (ownerSlug: string, runToken: string) => Promise<BossHoldProofs>;

export const readBossHoldProofs: BossHoldProofReader = async (ownerSlug, runToken) => {
    // A transient failure must not waive the cost of duels already lost.
    const save = await kv.get<Record<string, unknown>>(`save:${ownerSlug}`);
    const character = save?.character && typeof save.character === 'object' && !Array.isArray(save.character)
        ? save.character as Record<string, unknown>
        : null;
    const run = character?.activeDungeonRun && typeof character.activeDungeonRun === 'object' && !Array.isArray(character.activeDungeonRun)
        ? character.activeDungeonRun as Record<string, unknown>
        : null;
    if (!run || run.token !== runToken) return { card: false, pet: false };
    return { card: dungeonCardWasWon(run, 'hold'), pet: dungeonPetWasWon(run, 'hold'), losses: dungeonHoldLosses(run) };
};

/**
 * Charge the raised Hold for the duels of its kind lost since it was last
 * charged: each costs DUNGEON_HOLD_LOSS_HP_PCT of the player's max HP. A charge
 * that takes the player to 0 ends the fight as a loss, like any knockout.
 * Returns true when anything changed.
 */
function chargeLostHoldDuels(session: SoloPveSession, proofs: BossHoldProofs): boolean {
    const hold = session.bossHold;
    if (!hold?.proof || !proofs.losses) return false;
    const lost = proofs.losses[hold.proof];
    const owed = lost - (hold.charged ?? 0);
    if (!Number.isSafeInteger(owed) || owed <= 0) return false;
    hold.charged = lost;
    const cost = Math.ceil(Math.max(1, session.player.maxHp) * DUNGEON_HOLD_LOSS_HP_PCT / 100) * owed;
    session.player.hp = Math.max(0, session.player.hp - cost);
    const duel = hold.proof === 'card' ? 'Card duel' : 'beast duel';
    session.log.push(`${session.player.name} lost the ${duel} and takes ${cost} damage while the ${hold.name} stands.`);
    if (session.player.hp <= 0) {
        session.terminalReason = 'knockout';
        session.status = 'done';
        session.winner = 'enemy';
        session.outcome = 'loss';
        session.log.push(`${session.enemy.name} wins.`);
    }
    return true;
}

/**
 * Break every raised proof Hold the run has already won, in order. Mutates
 * the session it is given and returns true when anything broke. Reads the
 * save only when a raised Hold is waiting, so an ordinary fight pays nothing.
 */
export async function settleRaisedBossHolds(
    session: SoloPveSession,
    readProofs: BossHoldProofReader = readBossHoldProofs,
): Promise<boolean> {
    if (session.status !== 'active' || !bossHoldRaised(session)) return false;
    const hold = session.bossHold!;
    if (!hold.runToken || !hold.proof) return false;
    const proofs = await readProofs(session.ownerSlug, hold.runToken);
    let changed = false;
    // Completing the interrupted turn can raise the next Hold. Apply only
    // its own unpaid losses, before checking for its own proof.
    for (let guard = 0; guard < 4 && session.status === 'active' && bossHoldRaised(session); guard++) {
        const pending = session.bossHold!;
        if (pending.runToken !== hold.runToken || !pending.proof) break;
        if (chargeLostHoldDuels(session, proofs)) changed = true;
        if (session.status !== 'active' || !proofs[pending.proof]) break;
        if (!breakBossHoldByProof(session, pending.proof)) break;
        changed = true;
        continueSoloPveExchange(session, 'hold');
    }
    return changed;
}

export type BreakAtRestDeps = {
    read?: (sessionId: string) => Promise<SoloPveSession | null>;
    write?: (session: SoloPveSession) => Promise<void>;
    lock?: <T>(target: string, fn: () => Promise<T>, options?: LockOptions) => Promise<T>;
    readProofs?: BossHoldProofReader;
    now?: () => number;
};

/**
 * The state read's half: under the session lock, re-read the parked fight and
 * break any raised Hold its run has won, as a new session version. Returns the
 * session as stored afterwards (unchanged when nothing broke), or null when it
 * is gone. Polling never extends an active fight. A knockout retains the
 * same settlement evidence and lifetime as a knockout on a move.
 */
export async function breakRaisedBossHoldsAtRest(sessionId: string, deps: BreakAtRestDeps = {}): Promise<SoloPveSession | null> {
    const read = deps.read ?? readSoloPveSession;
    const write = deps.write ?? writeSoloPveSession;
    const lock = deps.lock ?? withKvLock;
    const now = deps.now ?? Date.now;
    return lock(soloPveSessionKey(sessionId), async () => {
        const session = await read(sessionId);
        if (!session || session.status !== 'active' || session.expiresAt <= now()) return session;
        if (!(await settleRaisedBossHolds(session, deps.readProofs ?? readBossHoldProofs))) return session;
        const next: SoloPveSession = session.terminalReason
            ? recordSoloPveStep(session, session, `hold-${session.terminalReason}-v${session.version + 1}`, now())
            : { ...session, version: session.version + 1 };
        await write(next);
        return next;
    }, { failClosed: true, ttlSec: 10 });
}
