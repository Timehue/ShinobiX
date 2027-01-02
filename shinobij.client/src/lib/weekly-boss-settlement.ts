import type { SoloPveSession } from './solo-pve-api';
import { playerSlug } from './utils';

/** Combat completion and physical-outcome reporting share one receipt request. */
export function createWeeklyBossSettlementCoordinator(timeoutMs = 10_000) {
    let receipt: Promise<unknown> | null = null;
    return (request: () => Promise<unknown>): Promise<unknown> => {
        if (!receipt) {
            let timer: ReturnType<typeof setTimeout>;
            const pending = new Promise<unknown>((resolve, reject) => {
                timer = setTimeout(() => reject(new Error('Saving your Weekly Boss result timed out. Try again to finish saving this attempt.')), timeoutMs);
                void Promise.resolve().then(request).then(resolve, reject);
            }).finally(() => clearTimeout(timer));
            receipt = pending;
            void pending.catch(() => { if (receipt === pending) receipt = null; });
        }
        return receipt;
    };
}

/** Older receipts omit the run id. Never adopt a different run's result. */
export function weeklyBossReceiptMatches(reply: unknown, runId: string, player: string): boolean {
    const r = reply as { ok?: boolean; runId?: string; dealt?: number; character?: { name?: string }; closed?: boolean } | null;
    return r?.ok === true && Number.isSafeInteger(r.dealt) && Number(r.dealt) >= 0
        && (r.runId === undefined || r.runId === runId)
        && (r.closed === undefined || typeof r.closed === 'boolean')
        && (r.character == null || (typeof r.character.name === 'string' && playerSlug(r.character.name) === playerSlug(player)));
}

/** An interrupted attempt may already be terminal. Both states must belong
 * to this player and to the exact boss spawn the player selected. */
export function weeklyBossAttemptMatches<T>(
    reply: T, player: string, boss: { weekKey: string; startedAt: number; aiId: string } | null, expectedRun?: string,
): reply is T & { runId: string; session: SoloPveSession } {
    const r = reply as { ok?: boolean; runId?: string; session?: SoloPveSession } | null;
    if (!boss || r?.ok !== true || typeof r.runId !== 'string' || !r.runId || (expectedRun && r.runId !== expectedRun)) return false;
    const s = r.session;
    const encounter = s?.encounter;
    return s?.runtime === 'solo-pve' && s.sessionId === r.runId && s.ownerSlug === playerSlug(player)
        && !!s.player && !!s.enemy && (s.status === 'active' || (s.status === 'done' && !!s.terminalEvidence))
        && encounter?.kind === 'weekly-boss' && encounter.bindingId === r.runId && encounter.sourceId === boss.aiId
        && encounter.metadata?.weekKey === boss.weekKey && Number(encounter.metadata.bossStartedAt) === boss.startedAt;
}
