import { capturePlayerSession } from '../authFetch';
import type { Character } from '../types/character';
import { RALLY_RIVALS } from '../../../shared/sunscar/rally-rivals';
import type { RallyChampionship, RallyProgress } from '../../../shared/sunscar/rally-championship';
import { RALLY_MAX_TICKS, type RallyShot, type RallyState } from '../../../shared/sunscar/rally-types';
import { RALLY_TRACKS } from '../../../shared/sunscar/rally-tracks';
import { RALLY_TECHNIQUES } from '../../../shared/sunscar/rally-profiles';
import { confirmedEconomySave } from './economy-request-intent';
export type RallyResponse = {
    ok: true; progress: RallyProgress; daily: { day: string; seed: number; tracks: string[]; rivals: string[] };
    serverNow: number; practice?: RallyState; preview?: RallyState; character?: Character; _saveVersion?: number;
};
function roster(ids: string[], catalog: readonly { id: string }[]) {
    return Array.isArray(ids) && ids.length === 3 && new Set(ids).size === 3
        && ids.every(id => catalog.some(entry => entry.id === id));
}

// The old race format predates per-element speeds and widths. Restoration
// supplies those defaults, but drawing and advancing a shot always needs the
// original owner, element, position, remaining range and slow duration.
function usableShot(shot: RallyShot, rivals: string[]) {
    const known = (id: string) => id === 'player' || rivals.includes(id);
    return !!shot && known(shot.ownerId) && Object.hasOwn(RALLY_TECHNIQUES, shot.element)
        && [shot.distance, shot.lane, shot.remaining, shot.slowTicks].every(Number.isFinite)
        && shot.remaining >= 0 && shot.slowTicks >= 0 && (shot.targetId == null || known(shot.targetId))
        && [shot.speed, shot.width, shot.slowSpeed].every(n => n == null || (Number.isFinite(n) && n > 0));
}

function playable(state: RallyState | undefined | null, track: unknown, pet: unknown, rivals: string[]) {
    if (!state || state.trackId !== track || !Number.isSafeInteger(state.tick) || state.tick < 0 || state.tick > RALLY_MAX_TICKS
        || typeof state.finished !== 'boolean' || (!state.finished && state.tick === RALLY_MAX_TICKS)
        || !Array.isArray(state.racers) || state.racers.length !== 4 || state.racers[0]?.pet?.id !== pet) return false;
    // The simulator dereferences rival profiles and tracks processed obstacles on each lap.
    return state.racers.every((r, i) => r?.id === (i ? rivals[i - 1] : 'player') && r.rivalId === (i ? r.id : null)
        && (r.finishTick === null || (Number.isFinite(r.finishTick) && r.finishTick >= 0))
        && Array.isArray(r.processed) && r.pet?.profile && Object.hasOwn(RALLY_TECHNIQUES, r.pet.element)
        && [r.distance, r.lane, r.targetLane, r.speed, r.stamina, r.jump, r.verticalSpeed, r.aiNextTick, r.aiDecision,
            r.pet.profile.speed, r.pet.profile.acceleration, r.pet.profile.agility, r.pet.profile.endurance, r.pet.profile.stability].every(Number.isFinite))
        && (state.shots == null || (Array.isArray(state.shots) && state.shots.every(s => usableShot(s, rivals))))
        && (state.events == null || (Array.isArray(state.events) && state.events.every(e => Number.isFinite(e?.tick))));
}

function validRun(run: RallyChampionship, preview: RallyState | undefined) {
    if (!run.id || !run.pet?.id || !roster(run.tracks, RALLY_TRACKS) || !roster(run.rivals, RALLY_RIVALS)
        || !Number.isInteger(run.raceIndex) || run.raceIndex < 0 || run.raceIndex >= 3
        || !Array.isArray(run.results) || run.results.length > 3) return false;
    const lineup = ['player', ...run.rivals];
    if (!run.results.every((r, i) => r?.trackId === run.tracks[i] && Array.isArray(r.placements) && r.placements.length === 4
        && r.placements.every(entry => lineup.includes(entry?.id) && Number.isFinite(entry.tick) && Number.isFinite(entry.points))
        && new Set(r.placements.map(entry => entry.id)).size === 4)) return false;
    const count = run.results.length;
    if (run.status === 'ready' || run.status === 'between') {
        if (count >= 3 || !playable(preview, run.tracks[count], run.pet.id, run.rivals) || preview?.finished) return false;
        if (run.status === 'ready') return count === 0 && run.raceIndex === 0;
        if (count === 0) return false;
    }
    if (!playable(run.race, run.tracks[run.raceIndex], run.pet.id, run.rivals)) return false;
    if (run.status === 'racing') return count === run.raceIndex && !run.race?.finished;
    if (!run.race?.finished || count !== run.raceIndex + 1) return false;
    if (run.status === 'between') return true;
    return run.status === 'complete' && count === 3 && Number.isFinite(run.reward?.ryo)
        && Number.isFinite(run.reward?.reputation) && Number.isInteger(run.reward?.place);
}

// Check the response before it replaces either the desk or the last acknowledged inputs.
function usable(data: RallyResponse, name: string, request?: Record<string, unknown>) {
    const { daily, progress, serverNow } = data;
    if (!daily || !roster(daily.tracks, RALLY_TRACKS) || !roster(daily.rivals, RALLY_RIVALS) || !Number.isFinite(new Date(serverNow).getTime())
        || typeof serverNow !== 'number' || daily.day !== new Date(serverNow).toISOString().slice(0, 10)
        || !progress || !Number.isFinite(progress.reputation) || !progress.best || typeof progress.best !== 'object') return false;
    if ((request || data.character) && !confirmedEconomySave(data, name)) return false;
    if (request?.action === 'practice' && (!playable(data.practice, request.trackId, request.petId, daily.rivals) || data.practice?.finished)) return false;

    const run = progress.current;
    if (run && !validRun(run, data.preview)) return false;
    if (request?.action === 'prepare') return run?.status === 'ready' && run.day === daily.day && run.pet.id === request.petId;
    if (request?.action === 'withdraw') return !run || run.id !== request.runId;
    if (request?.action === 'begin' || request?.action === 'checkpoint') {
        if (!run?.race || run.id !== request.runId || run.raceIndex !== request.raceIndex) return false;
        if (request.action === 'begin') return run.status === 'racing' && !run.race.finished;
        return run.race.finished || run.race.tick >= Number(request.toTick);
    }
    return true;
}

export async function requestRally(playerName: string, action?: Record<string, unknown>, signal?: AbortSignal): Promise<RallyResponse> {
    const current = capturePlayerSession();
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch(action ? '/api/festival/rally' : `/api/festival/rally?playerName=${encodeURIComponent(playerName)}`, {
        method: action ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' },
        ...(action ? { body: JSON.stringify({ ...action, playerName }) } : {}), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await response.json().catch(() => null) as (RallyResponse & { error?: unknown }) | null;
    signal?.throwIfAborted();
    if (!current()) throw new Error('The player changed. Reopen the race desk.');
    if (!response.ok || data?.ok !== true || data.error) throw new Error(
        typeof data?.error === 'string' && data.error || 'The race desk is unavailable. Please retry.');
    if (!usable(data, playerName, action)) throw new Error('The race desk could not confirm this response. Retry or return to the race desk.');
    return data;
}
