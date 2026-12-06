/**
 * Closing a Catacombs run.
 *
 * A run ends at its sealed `endsAt`, or sooner when every member has left.
 * Any endpoint that meets a run past its time closes it on the spot, and the
 * sweep (api/cron/_scheduler.ts) closes the ones nobody came back to.
 *
 * Closing a run marks it settled, frees its members and its fights, and pays
 * each member who stayed for the points they hold (_payout.ts). The payout is
 * idempotent, and a run is taken off the sweep's list only once everyone is
 * paid, so a payout that failed is tried again.
 */
import { closeTowerPartyRun } from '../towers/_party.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import { settleFinishedCatacombsFights } from './_boss-fight.js';
import { settleCatacombsMobFight } from './_mob-fight.js';
import { catacombsPartyDeps } from './_party.js';
import { payCatacombsMember, releaseCatacombsFights } from './_payout.js';
import {
    CATACOMBS_ROW_TTL_SEC,
    catacombsActiveKey,
    catacombsDepsOf,
    catacombsRunKey,
    catacombsRunLive,
    editOpenCatacombsRuns,
    listOpenCatacombsRuns,
    type CatacombsDeps,
    type CatacombsRun,
} from './_run.js';

export async function settleCatacombsRun(
    runId: string,
    reason: NonNullable<CatacombsRun['settleReason']>,
    deps: CatacombsDeps = {},
): Promise<CatacombsRun | null> {
    const { kv, lock, now } = catacombsDepsOf(deps);
    // A fight that finished before the run closed still counts: its points (or its
    // knockout) are written first, so a win in the last seconds is paid. A fight
    // still being played when the run closes leaves nothing.
    const open = await kv.get<CatacombsRun>(catacombsRunKey(runId));
    if (open?.status === 'active') {
        await settleFinishedCatacombsFights(open, deps).catch(() => undefined);
        for (const member of open.members) await settleCatacombsMobFight(open, member.slug, deps).catch(() => undefined);
    }
    let closedNow = false;
    const settled = await lock(catacombsRunKey(runId), async () => {
        const run = await kv.get<CatacombsRun>(catacombsRunKey(runId));
        if (!run || run.status === 'settled') return run;
        const next: CatacombsRun = { ...run, status: 'settled', settledAt: now(), settleReason: reason };
        if ((await kv.set(catacombsRunKey(runId), next, { ex: CATACOMBS_ROW_TTL_SEC })) === null) {
            throw new Error(`Catacombs settle rejected: ${runId}`);
        }
        closedNow = true;
        return next;
    }, { failClosed: true });
    if (!settled) return null;
    // Everything below is safe to repeat, so a settle that died half-way is
    // finished by the next caller or the sweep.
    for (const member of settled.members) {
        const key = catacombsActiveKey(member.slug);
        if (kv.delIfEqual) await kv.delIfEqual(key, runId);
        else if ((await kv.get<string>(key)) === runId) await kv.del(key);
    }
    await closeTowerPartyRun(settled.partyId, runId, catacombsPartyDeps(deps));
    await releaseCatacombsFights(settled);
    // Each member is paid on their own: one member's payout that cannot go through
    // (a held ledger, an unreadable receipt) must not leave the teammates after
    // them unpaid. The run stays on the open list, so the sweep asks again; a
    // payout that already went through is answered from its receipt.
    const unpaid: string[] = [];
    for (const member of settled.members) {
        try {
            await payCatacombsMember(settled, member.slug, deps);
        } catch (error) {
            unpaid.push(`${member.slug}: ${(error as Error).message}`);
        }
    }
    if (unpaid.length) throw new Error(`Catacombs payout pending for ${runId} (${unpaid.join('; ')})`);
    await editOpenCatacombsRuns((runs) => runs.filter((entry) => entry.id !== runId), deps);
    if (closedNow) kickCatacombsPlayers(settled.members.map((member) => member.slug), { reason: 'ended', runId });
    return settled;
}

/**
 * The run for an endpoint to act on: the run when it is still live, otherwise
 * null after closing it if its time is up.
 */
export async function loadLiveCatacombsRun(runId: string, deps: CatacombsDeps = {}): Promise<CatacombsRun | null> {
    const { kv, now } = catacombsDepsOf(deps);
    const run = await kv.get<CatacombsRun>(catacombsRunKey(runId));
    if (!run) return null;
    if (catacombsRunLive(run, now())) return run;
    if (run.status === 'active') await settleCatacombsRun(runId, 'time', deps);
    return null;
}

export type CatacombsSweepResult = { open: number; settled: string[]; failures: string[] };

/** Close every run whose 30 minutes are up and which nobody closed. */
export async function sweepCatacombsRuns(deps: CatacombsDeps = {}): Promise<CatacombsSweepResult> {
    const { now } = catacombsDepsOf(deps);
    const open = await listOpenCatacombsRuns(deps);
    const result: CatacombsSweepResult = { open: open.length, settled: [], failures: [] };
    for (const entry of open) {
        if (entry.endsAt > now()) continue;
        try {
            const run = await settleCatacombsRun(entry.id, 'time', deps);
            // A run whose row is gone has nothing left to close.
            if (!run) await editOpenCatacombsRuns((runs) => runs.filter((other) => other.id !== entry.id), deps);
            else result.settled.push(entry.id);
        } catch (error) {
            result.failures.push(`${entry.id}: ${(error as Error).message}`);
        }
    }
    return result;
}
