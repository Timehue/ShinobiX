import { capturePlayerSession } from '../authFetch';
import { parseHuntCombatAction } from '../../../shared/hunt-combat';
import type { SoloPveActionInput, SoloPveSession } from './solo-pve-api';
import type { TowerActionInput, TowerActionResponse, TowerSession } from './towers-api';

/** Presentation projection only; all mutations go through the hunt's original
 * authenticated, versioned fight endpoint and its existing settlement receipt. */
export function huntSessionForTower(session: SoloPveSession): TowerSession {
    if (!session.huntCombat) throw new Error('The server did not return a battlefield.');
    return {
        ...session.huntCombat.battle,
        actionVersion: session.version,
        terminalReason: session.terminalReason,
    };
}

export async function fetchHuntCombatState(sessionId: string, playerName: string, signal?: AbortSignal): Promise<TowerSession> {
    const current = capturePlayerSession();
    const { fetchSoloPveState } = await import('./solo-pve-api');
    if (!current()) throw new Error('The player changed. Reopen the fight.');
    return huntSessionForTower(await fetchSoloPveState(sessionId, playerName, signal, true));
}

export async function submitHuntCombatAction(sessionId: string, playerName: string, intent: TowerActionInput, expectedVersion?: number): Promise<TowerActionResponse> {
    const parsed = intent.type === 'forfeit' ? null : parseHuntCombatAction(intent);
    if (intent.type !== 'forfeit' && !parsed) throw new Error('That command is not available in this encounter.');
    const action: SoloPveActionInput = intent.type === 'forfeit' ? { type: 'abandon' } : { type: 'huntAction', action: parsed! };
    const moveToken = crypto.randomUUID();
    // Resolved at call time so this lazy hunt chunk reuses the host's solo-PvE client
    // instead of forcing a shared chunk into the initial graph.
    const current = capturePlayerSession();
    const { submitSoloPveActionWithRetry } = await import('./solo-pve-api');
    if (!current()) throw new Error('The player changed. Reopen the fight.');
    const response = await submitSoloPveActionWithRetry({ sessionId, playerName, expectedVersion: expectedVersion ?? 0, moveToken, action });
    if (!response.session) throw new Error(response.error ?? 'The server returned no battlefield.');
    return { applied: response.applied === true, replayed: response.duplicate, reason: response.reason ?? response.error,
        session: huntSessionForTower(response.session), currentVersion: response.session.version };
}

/** Reporting a live fight means giving up. Wait for a final group result
 * before either receipt, including when reconnecting to a finished board. */
export async function settleGroupStoryFight(
    runId: string, playerName: string,
    settleChapter: (runId: string, playerName: string) => Promise<unknown>,
    reportOutcome?: (runId: string, playerName: string) => Promise<unknown>,
): Promise<unknown> {
    const current = capturePlayerSession();
    const terminal = await fetchHuntCombatState(runId, playerName);
    if (!current()) throw new Error('The player changed. Reopen the fight.');
    if (terminal.status !== 'done' || !['squad', 'enemy', 'draw'].includes(terminal.winner ?? '')) {
        throw new Error('The server has not confirmed the end of this fight. Retry the result.');
    }
    const reward = terminal.winner === 'squad' ? await settleChapter(runId, playerName) : undefined;
    if (!current()) throw new Error('The player changed. Reopen the fight.');
    const outcome = await reportOutcome?.(runId, playerName);
    if (!current()) throw new Error('The player changed. Reopen the fight.');
    return reward ?? outcome;
}
