import { WORLD_BOSS_CRYSTAL_MAX_NODES, WORLD_BOSS_HOLLOW_SHARD_POINTS } from '../../../shared/world-boss-event';
import { economyCharacterMatches, economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from './economy-request-intent';
import type { WorldBossContribution, WorldBossEventStatus, WorldBossId } from '../../../shared/world-boss-event';
import { isTowerBoard } from './tower-board';
import type { TowerHostLoadout, TowerSession } from './towers-api';

export type WorldBossEventClientState = {
    event: null | {
        eventId: string;
        bossId: WorldBossId;
        bossName: string;
        status: WorldBossEventStatus;
        startedAt: number;
        roamEndsAt: number;
        endsAt: number;
        endedAt: number | null;
        spawnSector: number | null;
        targetVillage: string | null;
        targetSector: number | null;
        destinationReached: boolean;
        hp: number;
        hpMax: number;
        currentSector: number | null;
        /** Absent from a server that predates the in-sector patrol. */
        previousSector?: number | null;
        nextSector: number | null;
        nextHopInMs: number;
        movementPaused: boolean;
        threatenedVillage: string | null;
        minedCrystalNodeIds: string[];
        crystalNodesMined: number;
        crystalNodeCount: number;
        hollowShardsDeposited: number;
        topCachesPending: boolean;
        topCacheSnapshotExpired?: boolean;
        retreatPenaltyUntil: number;
        active: boolean;
        participantCount: number;
    };
    queue?: {
        waitingCount: number;
        waitingSince?: number | null;
        queueClosesAt?: number | null;
        rejoinAfter?: number | null;
        queued?: boolean;
        match?: null | {
            matchId: string;
            status: 'preparing' | 'active' | 'settled' | 'cancelled';
            runId: string;
            session?: TowerSession;
            error?: string;
            reward?: { ryo: number; statPoints: number; boneCharms: number; itemIds: string[]; gearDrop?: string };
            contribution?: WorldBossContribution;
        };
    };
    personal?: {
        damage: number;
        score: number;
        actions: number;
        matches: number;
        hollowShardsHeld: number;
        hollowShardsDeposited: number;
        crystalPoints: number;
        points: number;
        hollowBeastCacheRank?: number;
        hollowBeastCacheAwarded?: boolean;
    } | null;
    personalRank?: number | null;
    character?: Record<string, unknown>;
    _saveVersion?: number;
    standings?: {
        individual: Array<{ rank: number; name: string; damage: number; crystalPoints: number; hollowShardsDeposited: number; supportPoints: number; points: number }>;
        villages: Array<{ rank: number; name: string; damage: number; crystalPoints: number; supportPoints: number; points: number }>;
        clans: Array<{ rank: number; name: string; damage: number; crystalPoints: number; supportPoints: number; points: number }>;
    };
    serverNow: number;
};

export type WorldBossQueueMutation = {
    ok?: boolean;
    error?: string;
    rejoinAfter?: number | null;
    queue?: WorldBossEventClientState['queue'];
    serverNow?: number;
};

export type WorldBossSettlement = {
    settled: boolean;
    runId?: string;
    eventId: string;
    matchId: string;
    bankedDamage: number;
    hpRemaining: number;
    contribution: WorldBossContribution | null;
    reward: { ryo: number; statPoints: number; boneCharms: number; itemIds: string[]; gearDrop?: string } | null;
    rewardSummary: string;
    gearDrop?: { itemId?: string };
    character?: Record<string, unknown>;
    _saveVersion?: number;
};

/** A published ticket can become active before its board reaches this poll.
 * Wait for the matching board and owner before opening the fight. */
export function readyWorldBossFight(view: WorldBossEventClientState | null, playerName: string) {
    const match = view?.queue?.match;
    if (!view?.event || match?.status !== 'active' || !match.matchId
        || !isTowerBoard(match.session, match.runId, playerName)
        || match.session.worldBossEvent?.eventId !== view.event.eventId
        || match.session.worldBossEvent.matchId !== match.matchId) return null;
    return { runId: match.runId, session: match.session };
}

let serverClockOffsetMs = 0;

/** The server's clock as of the last event read, so every player sees the boss at the same point of its patrol. */
export function worldBossServerNow(): number {
    return Date.now() + serverClockOffsetMs;
}

let requestSequence = 0;
let acceptedClock = 0;

function usableQueue(queue?: WorldBossEventClientState['queue']) {
    if (!queue || !Number.isSafeInteger(queue.waitingCount) || queue.waitingCount < 0
        || (queue.queued !== undefined && typeof queue.queued !== 'boolean')
        || [queue.waitingSince, queue.queueClosesAt, queue.rejoinAfter].some(at => at != null && !Number.isFinite(at))) return false;
    const { match } = queue;
    return match == null || (typeof match.matchId === 'string' && !!match.matchId
        && ['preparing', 'active', 'settled', 'cancelled'].includes(match.status)
        && (match.error == null || typeof match.error === 'string'));
}

function usableEvent(state: WorldBossEventClientState & { ok?: boolean }, playerName?: string) {
    if (!Number.isFinite(state?.serverNow) || state.ok === false) return false;
    const { event, standings, character, personal } = state;
    if (state.queue !== undefined && !usableQueue(state.queue)) return false;
    if (state.personalRank != null && !Number.isSafeInteger(state.personalRank)) return false;
    if (personal != null && (typeof personal !== 'object' || Array.isArray(personal)
        || [personal.damage, personal.points, personal.hollowShardsHeld, personal.hollowShardsDeposited,
            personal.matches, personal.hollowBeastCacheRank].some(n => n != null && (!Number.isFinite(n) || n < 0)))) return false;
    if (event !== null && (!event || typeof event.eventId !== 'string' || !event.eventId.trim()
        || !Number.isFinite(event.hp) || !Number.isFinite(event.hpMax) || event.hpMax <= 0
        || event.hp < 0 || event.hp > event.hpMax || !Number.isFinite(event.endsAt)
        || !Number.isFinite(event.nextHopInMs) || typeof event.active !== 'boolean'
        || [event.bossName, event.targetVillage, event.threatenedVillage].some(label => label != null && typeof label !== 'string')
        || [event.currentSector, event.nextSector, event.crystalNodeCount, event.crystalNodesMined, event.hollowShardsDeposited]
            .some(n => n != null && !Number.isSafeInteger(n))
        || !Number.isSafeInteger(event.participantCount) || event.participantCount < 0)) return false;
    if (character && (!playerName || !economyCharacterMatches(character, playerName)
        || !Number.isSafeInteger(state._saveVersion) || Number(state._saveVersion) < 1)) return false;
    if (!standings) return true;
    return [standings.individual, standings.villages, standings.clans].every(rows =>
        Array.isArray(rows) && rows.every(row => typeof row?.name === 'string'
            && [row.rank, row.damage, row.points, row.crystalPoints, row.supportPoints].every(Number.isFinite)));
}

export function fetchWorldBossEvent(playerName?: string): Promise<WorldBossEventClientState | null> {
    return readEvent(playerName);
}

async function readEvent(playerName?: string, current?: () => boolean): Promise<WorldBossEventClientState | null> {
    const request = ++requestSequence;
    try {
        const query = playerName ? `?playerName=${encodeURIComponent(playerName)}` : '';
        const response = await fetch(`/api/world-boss-event${query}`, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(12_000) });
        if (!response.ok) return null;
        const state = await response.json() as WorldBossEventClientState;
        if (!usableEvent(state, playerName) || (current && !current())) return null;
        // The patrol clock is shared by the map and the event screen. A late
        // or dismissed read must not rewind it. Account for the public cache.
        if (request > acceptedClock) {
            const ageMs = Number(response.headers.get('age')) * 1000;
            serverClockOffsetMs = state.serverNow + (Number.isFinite(ageMs) ? Math.max(0, ageMs) : 0) - Date.now();
            acceptedClock = request;
        }
        return state;
    } catch {
        return null;
    }
}

/** A response started before a mutation, a dismissal or a newer applied read
 * cannot restore an obsolete ticket or reopen a fight. */
export function createWorldBossReader() {
    let sequence = 0;
    let applied = 0;
    let changing = false;
    return {
        invalidate() { applied = ++sequence; changing = false; },
        async read(playerName: string, unavailable?: () => void) {
            if (changing) return null;
            const id = ++sequence;
            const view = await readEvent(playerName, () => id > applied);
            if (id <= applied || (!view && id !== sequence)) return null;
            applied = id;
            if (!view) unavailable?.();
            return view;
        },
        // A join, leave or deposit supersedes earlier reads and holds the poll
        // until its reply. Retiring the screen also retires its pending action.
        async change<T>(action: () => Promise<T>): Promise<T | null> {
            if (changing) return null;
            changing = true;
            const id = ++sequence;
            applied = id;
            try {
                const result = await action();
                return id === applied ? result : null;
            } finally {
                if (id === applied) changing = false;
            }
        },
    };
}

export async function mutateWorldBossQueue(input: {
    playerName: string;
    eventId?: string;
    action: 'join' | 'leave';
    hostLoadout?: TowerHostLoadout;
}): Promise<WorldBossQueueMutation> {
    try {
        const response = await fetch('/api/world-boss-event/queue', {
            method: 'POST', signal: AbortSignal.timeout(20_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
        });
        const body = await response.json().catch(() => ({})) as WorldBossQueueMutation;
        if (!response.ok || body?.ok !== true || typeof body.queue?.queued !== 'boolean'
            || !usableQueue(body.queue) || !Number.isFinite(body.serverNow)) {
            return { ok: false, rejoinAfter: body?.rejoinAfter, error: typeof body?.error === 'string' && body.error || 'The queue change could not be confirmed. Check your queue before trying again.' };
        }
        return body;
    } catch {
        return { ok: false, error: 'The world boss queue is offline. Try again shortly.' };
    }
}

export type WorldBossHollowShardDeposit = {
    ok: boolean;
    error?: string;
    replayed?: boolean;
    deposited?: number;
    points?: number;
    heldHollowShards?: number;
    totalDeposited?: number;
    serverNow?: number;
};

function depositKey(player: string, eventId: string) {
    return [player.trim().toLowerCase(), eventId];
}

export function hasPendingShardDeposit(player: string, eventId: string) {
    return !!readPendingEconomyIntent('boss-shards', depositKey(player, eventId));
}

export async function depositWorldBossHollowShards(input: { eventId: string; playerName: string; expectedHeld?: number }): Promise<WorldBossHollowShardDeposit> {
    const uncertain = { ok: false, error: 'Your deposit could not be confirmed. Retry to check the same turn-in.' };
    try {
        const intent = pendingEconomyIntent('boss-shards', depositKey(input.playerName, input.eventId));
        const response = await fetch('/api/world-boss-event', {
            method: 'POST', signal: AbortSignal.timeout(20_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'depositHollowShards', ...input, requestId: intent.requestId }),
        });
        const body = await response.json() as WorldBossHollowShardDeposit & { eventId?: string; requestId?: string };
        if (!response.ok) {
            if (typeof body?.error !== 'string' || !body.error) return uncertain;
            if (economyIntentSettled(response.status, body)) intent.complete();
            return { ok: false, error: body.error };
        }
        const { deposited, heldHollowShards, totalDeposited } = body;
        if (body.ok !== true || typeof body.replayed !== 'boolean' || body.eventId !== input.eventId || body.requestId !== intent.requestId
            || deposited == null || !Number.isSafeInteger(deposited) || deposited < 1
            || body.points !== deposited * WORLD_BOSS_HOLLOW_SHARD_POINTS
            || heldHollowShards == null || !Number.isSafeInteger(heldHollowShards) || heldHollowShards < 0
            || totalDeposited == null || !Number.isSafeInteger(totalDeposited) || totalDeposited < deposited || totalDeposited > WORLD_BOSS_CRYSTAL_MAX_NODES
            || (!body.replayed && input.expectedHeld !== undefined && heldHollowShards + deposited !== input.expectedHeld)) return uncertain;
        intent.complete();
        return body;
    } catch {
        return uncertain;
    }
}

export async function settleWorldBossEvent(
    runId: string, playerName: string, expected?: TowerSession['worldBossEvent'],
): Promise<WorldBossSettlement> {
    let response: Response;
    try {
        response = await fetch('/api/world-boss-event/settle', {
            method: 'POST', signal: AbortSignal.timeout(20_000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ runId, playerName }),
        });
    } catch {
        throw new Error('Your world boss result could not be confirmed. Press Try again on the result screen.');
    }
    const body = await response.json().catch(() => ({})) as Partial<WorldBossSettlement> & { error?: string };
    if (!response.ok || body?.settled !== true || typeof body.eventId !== 'string' || !body.eventId.trim()
        || typeof body.matchId !== 'string' || !body.matchId.trim() || (body.runId !== undefined && body.runId !== runId)
        || (expected && (body.eventId !== expected.eventId || body.matchId !== expected.matchId))
        || !Number.isFinite(body.hpRemaining) || Number(body.hpRemaining) < 0
        || !Number.isFinite(body.bankedDamage) || Number(body.bankedDamage) < 0
        || (body.character && (!economyCharacterMatches(body.character, playerName) || !Number.isSafeInteger(body._saveVersion) || Number(body._saveVersion) <= 0))) {
        throw new Error(body?.error || 'Your world boss result could not be confirmed. Try again.');
    }
    return body as WorldBossSettlement;
}
