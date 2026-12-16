import type { BeginCharacterSync, Character } from '../../types/character';
import type { SoloPveSession } from '../../lib/solo-pve-api';
import type { CompactBattleKind, CompactCampaign } from '../../../../shared/compact-case';
import type { CompactPersonalCommand } from '../../../../shared/compact-campaign';
import type { CompactCheckpoint, CompactWorldCommand, CompactWorldCycle } from '../../../../shared/compact-world';

export type Action = CompactPersonalCommand | CompactWorldCommand | { type: 'start-fight'; kind: CompactBattleKind } | { type: 'settle-fight' };
export type Reply = {
    case: CompactCampaign; session: SoloPveSession | null; resumeRequired?: boolean; character?: Character; _saveVersion?: number; message?: string;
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
    const res = await fetch(action ? '/api/story/compact' : `/api/story/compact?playerName=${encodeURIComponent(name)}&knownRevision=${revision ?? 0}`,
        action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
            body: JSON.stringify({ playerName: name, revision, command: action }) } : { cache: 'no-store', signal });
    const body = await res.json() as Reply & { error?: string };
    if (!res.ok) throw new Error(body.error ?? 'The case could not sync.');
    if (signal.aborted) throw new Error('The case was closed.');
    return body;
}

export async function fetchCompactCheckpoint(name: string, signal: AbortSignal): Promise<CompactCheckpoint | { retryIn: number } | null> {
    const response = await fetch(`/api/story/compact?playerName=${encodeURIComponent(name)}&view=checkpoint`, { cache: 'no-store', signal });
    if (response.ok) return await response.json() as CompactCheckpoint;
    if (response.status === 408 || response.status === 429 || response.status >= 500) {
        const seconds = Number(response.headers.get('Retry-After'));
        return { retryIn: seconds > 0 ? Math.min(seconds, 3600) * 1000 : response.status === 429 ? 60_000 : 0 };
    }
    return null;
}

// A lost acknowledgement (or another tab) may advance the case without
// advancing the map's character. A partial read must never advance the save
// version. Only a mismatched case asks for the full owner snapshot, and the
// standard session-scoped reconciler keeps unrelated unsaved edits.
export async function readCompact(name: string, signal: AbortSignal, revision: number, beginSync: BeginCharacterSync) {
    const scope = await beginSync(name);
    if (signal.aborted || !scope.isCurrent()) throw new Error('The case was closed.');
    const reply = await fetchCompact(name, signal, undefined, revision);
    if (signal.aborted || !scope.isCurrent()) throw new Error('The case was closed.');
    if (reply.case.revision !== revision && (!reply.character || !scope.commit(reply.character, reply._saveVersion))) {
        throw new Error('Your character changed. Refresh the case to continue.');
    }
    return reply;
}
