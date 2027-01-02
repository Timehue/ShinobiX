/*
 * Lapse reconciliation (F08): terminalize a fight that its owner walked away
 * from, using the owning store's own evidence, and settle the consequences
 * that evidence permits.
 *
 * "Expired" used to mean "the row's storage TTL ran out": the fight vanished
 * untouched, so walking away was the one exit that cost nothing, and a late
 * client found "session not found" where its obligation had been. Every mode
 * now keeps its active row past the fight's GAMEPLAY expiry and treats that
 * expiry as a terminal event with a per-mode ruling:
 *
 *   • Solo-PvE  — the engine's own abandon rule (10% max-HP cost, loss, no
 *                 rewards), stamped at the moment the fight lapsed, then the
 *                 ordinary physical settlement (api/pve/_fight-outcome-settlement.ts)
 *                 writes the HP the player left with; a 0-HP actor was already
 *                 down when they left, which is evidence, not invention.
 *   • Towers    — the run is forfeit: enemy win, nothing paid, the entry fee
 *                 stays spent (no "confirmed-missing" compensation for a run
 *                 that was published and abandoned), leases released, each
 *                 human actor's evidenced HP settled as above.
 *   • PvP       — a duel nobody has touched for its whole session TTL is a
 *                 double walk-out: a draw (no admission, no rewards) whose
 *                 vitals settle exactly as any other terminal duel's do.
 *   • Hollow Gate dives, pet showdowns and card duels — never the body, and
 *                 each owns its own ending (a dive's run key is deleted when it
 *                 settles or the diver dies; a showdown marks itself `finished`;
 *                 a card duel goes `done`). Nothing is terminalized here; a
 *                 projection naming one that is over is simply retired.
 *   • A Solo-PvE fight INSIDE a dive is voided rather than abandoned: the dive
 *                 owns the consequence of a lost fight (death and hospital), and
 *                 a lapse is not a loss. Deleting the lapsed row restores what
 *                 expiry always did for dives — the encounter restarts.
 *
 * Three callers reach this: the owner's own heartbeat (battle-authority.ts
 * reports the lapse it found), any read of the session by its mode, and the
 * scheduled sweep over the battle projections (api/cron/_battle-lapse-sweep.ts).
 * All three are idempotent: a lapse is terminalized under the session's lock,
 * fenced on the exact row it was derived from, and re-reading a terminal row
 * is a no-op. A projection that names a fight which is already terminal or
 * gone is retired here, so the sweep never re-reads a finished fight for the
 * rest of the projection's retention.
 *
 * The mode modules are imported lazily so the heartbeat's hot path does not
 * load three combat engines' worth of settlement code up front.
 */
import { safeName } from './_utils.js';
import type { LapsedBattle } from './_realtime/battle-projection.js';

export type LapseReconciliation = {
    kind: LapsedBattle['kind'];
    sessionId: string;
    transitioned: boolean;
    settled: boolean;
    error?: string;
};

type Outcome = Pick<LapseReconciliation, 'transitioned' | 'settled' | 'error'>;

// One in-flight reconciliation per session: the heartbeat fires once a second
// and the resolver caches its verdict, so without this a lapse would be retried
// on every beat until the projection cleared.
const inFlight = new Map<string, number>();
const IN_FLIGHT_MS = 60_000;

function claimLapse(sessionId: string, now: number): boolean {
    const until = inFlight.get(sessionId);
    if (until !== undefined && until > now) return false;
    inFlight.set(sessionId, now + IN_FLIGHT_MS);
    if (inFlight.size > 2_000) {
        for (const [id, expiry] of inFlight) if (expiry <= now) inFlight.delete(id);
    }
    return true;
}

export function resetLapseReconciliationForTests(): void {
    inFlight.clear();
}

/** A projection naming a fight that is over (or gone) is stale: retire it. */
async function retireStaleProjection(playerName: string | undefined, battle: LapsedBattle): Promise<boolean> {
    if (!playerName) return false;
    const { retireBattlePresence } = await import('./_realtime/battle-projection.js');
    const { kv } = await import('./_storage.js');
    return retireBattlePresence(kv, playerName, battle).catch(() => false);
}

export async function reconcileLapsedBattle(
    lapsed: LapsedBattle,
    playerName?: string,
    now: number = Date.now(),
): Promise<LapseReconciliation> {
    const base = { kind: lapsed.kind, sessionId: lapsed.sessionId };
    const claim = `${lapsed.kind}:${lapsed.sessionId}`;
    if (!claimLapse(claim, now)) {
        return { ...base, transitioned: false, settled: false, error: 'in-flight' };
    }
    try {
        switch (lapsed.kind) {
            case 'solo-pve': return { ...base, ...(await reconcileSoloPve(lapsed.sessionId, playerName)) };
            case 'tower': return { ...base, ...(await reconcileTower(lapsed.sessionId, playerName)) };
            case 'pvp': return { ...base, ...(await reconcilePvp(lapsed.sessionId, playerName)) };
            case 'hollow-gate': return { ...base, ...(await reconcileHollowGate(lapsed.sessionId, playerName)) };
            case 'pet-showdown': return { ...base, ...(await reconcilePetShowdown(lapsed.sessionId, playerName)) };
            case 'card-clash': return { ...base, ...(await reconcileCardDuel(lapsed.sessionId, playerName)) };
        }
    } catch (err) {
        return { ...base, transitioned: false, settled: false, error: (err as Error)?.message ?? String(err) };
    } finally {
        inFlight.delete(claim);
    }
}

async function reconcileSoloPve(sessionId: string, playerName?: string): Promise<Outcome> {
    const { terminalizeLapsedSoloPveSession } = await import('./solo-pve/_abandon.js');
    const { settlePveFightOutcome } = await import('./pve/_fight-outcome-settlement.js');
    const result = await terminalizeLapsedSoloPveSession(sessionId);
    if (!result.ok) return { transitioned: false, settled: false, error: result.error };
    const session = result.session;
    if (!session) {
        // Gone from storage (or a Hollow Gate fight voided so the dive's own
        // recovery restarts the encounter): nothing to prove, nothing to charge.
        await retireStaleProjection(playerName, { kind: 'solo-pve', sessionId });
        return { transitioned: result.transitioned, settled: false };
    }
    if (session.status !== 'done') return { transitioned: false, settled: false };
    const { repairSoloPveTerminalPublication } = await import('./solo-pve/_store.js');
    await repairSoloPveTerminalPublication(session);
    // The physical consequence the client would have reported had it stayed:
    // receipt-idempotent, so a late /api/pve/fight-outcome replays harmlessly.
    const settled = await settlePveFightOutcome(session, safeName(session.ownerSlug));
    if (!settled.ok) return { transitioned: result.transitioned, settled: false, error: settled.error };
    return { transitioned: result.transitioned, settled: settled.applied === true };
}

async function reconcileTower(runId: string, playerName?: string): Promise<Outcome> {
    const { terminalizeLapsedTowerRun } = await import('./towers/_lapse.js');
    const result = await terminalizeLapsedTowerRun(runId);
    if (!result.ok) return { transitioned: false, settled: false, error: result.error };
    if (!result.session || result.session.status === 'done') {
        // A clan objective finale that ended (or vanished) without anyone
        // settling it would hold its clan; settle it here. A transitioned run
        // was already settled by the lapse hook in towers/_lapse.ts.
        if (!result.transitioned && runId.startsWith('cobjf-')) {
            const { settleClanFinaleForTowerRun } = await import('./clan/_objective-finale.js');
            const { towerBattleLeaseMembers } = await import('./towers/_battle-lease.js');
            const members = result.session ? towerBattleLeaseMembers(result.session) : playerName ? [playerName] : [];
            await settleClanFinaleForTowerRun(runId, members).catch(() => false);
        }
        if (!result.transitioned) await retireStaleProjection(playerName, { kind: 'tower', sessionId: runId });
    }
    return { transitioned: result.transitioned, settled: result.settled };
}

async function reconcilePvp(battleId: string, playerName?: string): Promise<Outcome> {
    const { terminalizeLapsedPvpSession } = await import('./pvp/_lapse.js');
    const result = await terminalizeLapsedPvpSession(battleId);
    if (!result.ok) return { transitioned: false, settled: false, error: result.error };
    if (!result.session || result.session.status === 'done') {
        if (!result.transitioned) await retireStaleProjection(playerName, { kind: 'pvp', sessionId: battleId });
    }
    return { transitioned: result.transitioned, settled: result.settled };
}

/** A dive is live exactly while its run key exists; a projection outliving it is stale. */
async function reconcileHollowGate(token: string, playerName?: string): Promise<Outcome> {
    if (!playerName) return { transitioned: false, settled: false };
    const { hollowGateRunKey } = await import('./hollow-gate/_run-token.js');
    const { kv } = await import('./_storage.js');
    const run = await kv.get<unknown>(hollowGateRunKey(safeName(playerName), token));
    if (!run) await retireStaleProjection(playerName, { kind: 'hollow-gate', sessionId: token });
    return { transitioned: false, settled: false };
}

/** A card duel's session key is the projection's sessionId; gone or `done` means the projection is stale. */
async function reconcileCardDuel(sessionKey: string, playerName?: string): Promise<Outcome> {
    if (!playerName) return { transitioned: false, settled: false };
    const { cardDuelEngages } = await import('./card-clash/_presence.js');
    const { kv } = await import('./_storage.js');
    const session = await kv.get<{ p1Name?: string; p2Name?: string; status: string } | null>(sessionKey);
    if (!cardDuelEngages(session, safeName(playerName))) await retireStaleProjection(playerName, { kind: 'card-clash', sessionId: sessionKey });
    return { transitioned: false, settled: false };
}

/** A showdown marks itself `finished`; a projection outliving the session, or naming a finished one, is stale. */
async function reconcilePetShowdown(sessionId: string, playerName?: string): Promise<Outcome> {
    if (!playerName) return { transitioned: false, settled: false };
    const { petShowdownSessionKey } = await import('./_realtime/battle-authority.js');
    const { kv } = await import('./_storage.js');
    const session = await kv.get<{ finished?: boolean } | null>(petShowdownSessionKey(safeName(playerName), sessionId));
    if (!session || session.finished) await retireStaleProjection(playerName, { kind: 'pet-showdown', sessionId });
    return { transitioned: false, settled: false };
}
