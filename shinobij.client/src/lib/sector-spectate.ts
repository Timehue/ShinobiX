import { readArenaFights } from './arena-fights';
import { GAME_STATE_API } from '../constants/game';
import { playerSlug as accountKey } from './utils';
import { parsePvpSessionProjection } from './pvp-session-runtime';
import type { ArenaSpectatorFight } from './world-state';

/** Read the spectator board directly, without waiting for the shared world poll. */
export async function fetchArenaActiveFights(request: typeof fetch = fetch, signal = AbortSignal.timeout(10_000)): Promise<ArenaSpectatorFight[]> {
    const feed = await request(`${GAME_STATE_API}?activeFights=1`, { cache: 'no-store', signal });
    signal.throwIfAborted();
    const data = feed.ok ? await feed.json().catch(() => null) : null;
    signal.throwIfAborted();
    const fights = data && !data.error && data.ok !== false ? readArenaFights(data.arenaActiveFights) : null;
    if (!fights) throw new Error('Could not load live fights. Try again.');
    return fights;
}

/** Look up on demand, then verify the public session before leaving the sector.
 * Fighting also covers modes without a spectator stream; never invent a session. */
export async function findSectorSpectatorBattle(target: string, viewer: string, request: typeof fetch = fetch): Promise<string> {
    const fights = (await fetchArenaActiveFights(request))
        .filter(f => f.battleId && Array.isArray(f.fighters) && f.fighters.some(name => accountKey(name) === accountKey(target)))
        .sort((a, b) => b.startedAt - a.startedAt);
    const fight = fights[0];
    if (!fight?.battleId) throw new Error('This fight is not available to spectate. Try again shortly.');
    return verifyPvpSpectatorBattle(fight.battleId, viewer, target, request);
}

export class UnavailableSpectatorBattle extends Error {}

/** Check the sealed live session before opening any spectator entry point. */
export async function verifyPvpSpectatorBattle(
    battleId: string, viewer: string, target?: string | readonly string[], request: typeof fetch = fetch,
    signal: AbortSignal = AbortSignal.timeout(10_000),
): Promise<string> {
    const response = await request(`/api/pvp/session?id=${encodeURIComponent(battleId)}`, { cache: 'no-store', signal });
    signal.throwIfAborted();
    if (response.status === 404) throw new UnavailableSpectatorBattle('This fight has ended.');
    if (!response.ok) throw new Error('Could not open this fight. Try again.');
    const parsed = parsePvpSessionProjection(await response.json(), battleId);
    signal.throwIfAborted();
    if (parsed.kind !== 'session' || parsed.session.status !== 'active')
        throw new UnavailableSpectatorBattle('This fight has ended or is no longer available.');
    const fighters = [parsed.session.p1.name, parsed.session.p2.name].map(accountKey);
    const requested = typeof target === 'string' ? [target] : target;
    if (requested && (requested.some(name => !fighters.includes(accountKey(name)))
        || (typeof target !== 'string' && new Set(requested.map(accountKey)).size !== 2)))
        throw new UnavailableSpectatorBattle('This fight has ended or is no longer available.');
    if (fighters.includes(accountKey(viewer))) throw new UnavailableSpectatorBattle('You are a participant in this fight. Resume it from your battle screen.');
    return battleId;
}
