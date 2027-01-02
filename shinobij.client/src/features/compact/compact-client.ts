import type { BeginCharacterSync, Character } from '../../types/character';
import type { SoloPveSession } from '../../lib/solo-pve-api';
import { confirmedEconomySave } from '../../lib/economy-request-intent';
import { playerSlug } from '../../lib/utils';
import { COMPACT_CLANS, isCompactClan } from '../../../../shared/compact-hideouts';
import { isCompactCampaign, type CompactBattleKind, type CompactCampaign } from '../../../../shared/compact-case';
import type { CompactPersonalCommand } from '../../../../shared/compact-campaign';
import type { CompactCheckpoint, CompactWorldCommand, CompactWorldCycle } from '../../../../shared/compact-world';

export type Action = CompactPersonalCommand | CompactWorldCommand | { type: 'start-fight'; kind: CompactBattleKind } | { type: 'settle-fight' };
export type Reply = {
    case: CompactCampaign; session: SoloPveSession | null; resumeRequired?: boolean; character?: Character; _saveVersion?: number; message?: string;
    cycle?: CompactWorldCycle; serverNow?: number;
};

const CASE_RETRY = 'The case could not be confirmed. Refresh the case before continuing.';

function readableCase(state: CompactCampaign) {
    if (!isCompactCampaign(state)) return false;
    const { story, world, operation, encounter } = state;
    if (story != null && (!Number.isSafeInteger(story.chapter) || !Array.isArray(story.completed) || !Array.isArray(story.dossier))) return false;
    if (world != null && (!isCompactClan(world.ruler) || !Number.isSafeInteger(world.cycle)
        || !world.clues || typeof world.clues !== 'object' || Array.isArray(world.clues))) return false;
    if (operation != null && (!operation.id || !Number.isSafeInteger(operation.pos)
        || typeof operation.seed !== 'string' || (operation.clan != null && !isCompactClan(operation.clan)))) return false;
    return encounter == null || (typeof encounter.id === 'string' && !!encounter.id
        && ['rival', 'commander', 'operative', 'patrol', 'pursuit'].includes(encounter.kind));
}

// An active encounter can legitimately be waiting for its busy marker. A
// supplied board, however, must belong to this player and this chapter.
function matchingFight(session: SoloPveSession, encounter: CompactCampaign['encounter'], name: string) {
    return !!encounter && session?.sessionId === encounter.id && session.ownerSlug === playerSlug(name)
        && session.encounter?.kind === `compact-${encounter.kind}` && session.encounter.bindingId === encounter.id
        && (session.status === 'active' || session.status === 'done') && Number.isFinite(session.expiresAt)
        && Array.isArray(session.environment?.blockedTiles) && Array.isArray(session.log)
        && (session.activeSide === 'player' || session.activeSide === 'enemy') && Number.isFinite(session.ap?.[session.activeSide])
        && [session.player, session.enemy].every(actor => typeof actor?.name === 'string' && Number.isFinite(actor.hp)
            && Number.isFinite(actor.maxHp) && Array.isArray(actor.statuses));
}

export function isCompactReply(value: unknown, name: string, command: boolean): value is Reply {
    const body = value as Reply | null;
    if (!body || !readableCase(body.case) || !Number.isFinite(body.serverNow)
        || (body.message != null && typeof body.message !== 'string')) return false;
    const { case: state, cycle, character, session, resumeRequired } = body;
    if (command || character != null) {
        if (!confirmedEconomySave(body, name)) return false;
        const saved = character?.compactCase;
        // A stale first request can be answered with the untouched entry case.
        if (!saved ? state.revision !== 0 || state.phase !== 'entry' || state.encounter || state.operation
            : !readableCase(saved) || saved.revision !== state.revision || saved.phase !== state.phase
                || saved.encounter?.id !== state.encounter?.id || saved.operation?.id !== state.operation?.id) return false;
    }
    if (cycle != null && (!isCompactClan(cycle.ruler) || !Number.isSafeInteger(cycle.cycle)
        || !Array.isArray(cycle.reviews) || !cycle.lastRuled || !Number.isSafeInteger(cycle.qualifyingExtractions)
        || !COMPACT_CLANS.every(clan => Number.isFinite(cycle.support?.[clan])))) return false;
    if (resumeRequired !== undefined && (typeof resumeRequired !== 'boolean' || (resumeRequired && (!state.encounter || session)))) return false;
    return session === null || matchingFight(session, state.encounter, name);
}

export async function fetchCompact(name: string, signal: AbortSignal, action?: Action, revision?: number): Promise<Reply> {
    const timeout = AbortSignal.timeout(action ? 25_000 : 15_000);
    const requestSignal = AbortSignal.any([signal, timeout]);
    let res: Response;
    let body: unknown;
    try {
        res = await fetch(action ? '/api/story/compact' : `/api/story/compact?playerName=${encodeURIComponent(name)}&knownRevision=${revision ?? 0}`,
            action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: requestSignal,
                body: JSON.stringify({ playerName: name, revision, command: action }) } : { cache: 'no-store', signal: requestSignal });
        body = await res.json();
    } catch {
        throw new Error(signal.aborted ? 'The case was closed.' : CASE_RETRY);
    }
    if (signal.aborted) throw new Error('The case was closed.');
    if (timeout.aborted) throw new Error(CASE_RETRY);
    if (!res.ok) {
        const error = (body as { error?: string } | null)?.error;
        throw new Error(typeof error === 'string' && error || CASE_RETRY);
    }
    if (!isCompactReply(body, name, !!action)) throw new Error(CASE_RETRY);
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
