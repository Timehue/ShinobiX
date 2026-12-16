import type { Character } from '../../types/character';
import type { SoloPveSession } from '../../lib/solo-pve-api';
import type { CompactBattleKind, CompactCampaign } from '../../../../shared/compact-case';
import type { CompactPersonalCommand } from '../../../../shared/compact-campaign';
import type { CompactWorldCommand, CompactWorldCycle } from '../../../../shared/compact-world';

export type Action = CompactPersonalCommand | CompactWorldCommand | { type: 'start-fight'; kind: CompactBattleKind } | { type: 'settle-fight' };
export type Reply = {
    case: CompactCampaign; session: SoloPveSession | null; character?: Character; _saveVersion?: number; message?: string;
    cycle?: CompactWorldCycle; serverNow?: number;
};
export function compactJournalKey(name: string) {
    return 'compact-case:' + name.toLowerCase();
}
export function rememberCompactJournal(name: string, open: boolean) {
    try {
        if (open) sessionStorage.setItem(compactJournalKey(name), 'open');
        else sessionStorage.removeItem(compactJournalKey(name));
    } catch { /* The server case stays available without storage. */ }
}
export function returningToCompact(name: string) {
    try { return sessionStorage.getItem(compactJournalKey(name)) === 'open'; } catch { return false; }
}
export async function fetchCompact(name: string, signal: AbortSignal, action?: Action, revision?: number): Promise<Reply> {
    const res = await fetch(action ? '/api/story/compact' : `/api/story/compact?playerName=${encodeURIComponent(name)}`,
        action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
            body: JSON.stringify({ playerName: name, revision, command: action }) } : { cache: 'no-store', signal });
    const body = await res.json() as Reply & { error?: string };
    if (!res.ok) throw new Error(body.error ?? 'The case could not sync.');
    if (signal.aborted) throw new Error('The case was closed.');
    return body;
}
