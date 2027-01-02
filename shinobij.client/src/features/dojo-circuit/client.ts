import { isCircuitDiscipline, type CircuitDiscipline, type CircuitResponse } from '../../../../shared/dojo-circuit';
import { playerSlug } from '../../lib/utils';

export function circuitPlayer(event: CircuitResponse['event'] | undefined, name?: string) {
    if (!event || !name) return undefined;
    const id = playerSlug(name);
    const player = event.entrants.find(row => row.id === id);
    if (player) return player;
    // If entrant IDs differ, accept only an unambiguous display match.
    const matches = event.entrants.filter(row => row.name.toLowerCase() === name.toLowerCase());
    return matches.length === 1 ? matches[0] : undefined;
}

// Dates also feed the calendar and <time dateTime>. A finite number can be
// outside the JavaScript calendar range and throw during rendering.
const calendarTime = (ms: number) => Number.isSafeInteger(ms) && Math.abs(ms) <= 8.64e15;

function validCircuit(board: CircuitResponse | null, eventId?: string): board is CircuitResponse {
    if (!board || typeof board.enabled !== 'boolean' || !calendarTime(board.serverNow)
        || (board.message !== undefined && typeof board.message !== 'string')
        || !Array.isArray(board.history) || !board.history.every(old => typeof old?.id === 'string'
            && typeof old.name === 'string' && calendarTime(old.startsAt) && calendarTime(old.endsAt)
            && Number.isSafeInteger(old.participants) && Number.isSafeInteger(old.finishers)
            && old.finishers >= 0 && old.finishers <= old.participants
            && (old.champion === undefined || typeof old.champion === 'string'))) return false;
    if (new Set(board.history.map(row => row.id)).size !== board.history.length) return false;
    const { event, attempt } = board;
    if (eventId && event?.id !== eventId) return false;
    if (event === null) return attempt === null;
    if (!event || typeof event.id !== 'string' || !event.id || typeof event.name !== 'string' || !isCircuitDiscipline(event.featured)
        || !calendarTime(event.startsAt) || !calendarTime(event.endsAt) || event.endsAt <= event.startsAt
        || (event.endedAt !== undefined && !calendarTime(event.endedAt))
        || !Array.isArray(event.entrants) || !event.entrants.every(row => typeof row?.id === 'string'
            && typeof row.name === 'string' && typeof row.village === 'string' && Array.isArray(row.seals)
            && row.seals.every(seal => isCircuitDiscipline(seal?.discipline) && calendarTime(seal.earnedAt)))) return false;
    if (new Set(event.entrants.map(row => row.id)).size !== event.entrants.length
        || event.entrants.some(row => !row.id || new Set(row.seals.map(s => s.discipline)).size !== row.seals.length)
        || (event.championId !== undefined && !event.entrants.some(row => row.id === event.championId && row.seals.length === 3))) return false;
    if (attempt === null) return true;
    if (!isCircuitDiscipline(attempt?.discipline) || !calendarTime(attempt.openedAt)) return false;
    const proof = attempt.verifiedVictory;
    return proof === undefined || (typeof proof?.matchId === 'string' && !!proof.matchId
        && calendarTime(proof.startedAt) && calendarTime(proof.finishedAt) && proof.finishedAt >= proof.startedAt);
}

// Event commands are answered with the latest board. If another editor
// already replaced the gathering, that board cannot confirm this decision.
function confirmsCommand(board: CircuitResponse, command?: Record<string, unknown>) {
    const event = board.event;
    switch (command?.action) {
        case 'toggle': return board.enabled === command.enabled;
        case 'schedule': return !!event && typeof command.name === 'string'
            && event.name === command.name.trim() && event.featured === command.featured
            && event.startsAt === command.startsAt && event.endsAt === event.startsAt + Number(command.days ?? 7) * 86_400_000;
        case 'end': return !!event && event.id === command.eventId && event.endedAt !== undefined;
        case 'champion': return !!event && event.id === command.eventId && !!event.championId && event.championId === command.championId;
        default: return true;
    }
}

export async function fetchCircuit(action?: Record<string, unknown>, credential?: string, eventId?: string, signal?: AbortSignal): Promise<CircuitResponse> {
    const response = await fetch(`/api/dojo-circuit/event${eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''}`, {
        method: action ? 'POST' : 'GET', signal: signal ?? AbortSignal.timeout(20_000),
        headers: { ...(action ? { 'Content-Type': 'application/json' } : {}), ...(credential ? { 'x-admin-password': credential } : {}) },
        ...(action ? { body: JSON.stringify(action) } : {}),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'The Circuit could not be reached. Please try again.');
    if (body?.ok === false || body?.error || !validCircuit(body, eventId) || !confirmsCommand(body, action)) throw new Error('The event board returned an incomplete response. Please refresh.');
    return body;
}
const trialKey = (name: string) => `dojo-trial:${name.toLowerCase()}`;
export function rememberCircuitTrial(name: string, discipline: CircuitDiscipline | null) {
    try { if (discipline) sessionStorage.setItem(trialKey(name), discipline); else sessionStorage.removeItem(trialKey(name)); } catch { /* Server state remains authoritative. */ }
    window.dispatchEvent(new Event('dojo-trial-change'));
}
export function rememberedCircuitTrial(name: string): CircuitDiscipline | null {
    try { const value = sessionStorage.getItem(trialKey(name)); return value === 'combat' || value === 'cards' || value === 'pets' ? value : null; } catch { return null; }
}
