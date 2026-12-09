/**
 * The coast expedition party (plan 9: "alone or a party of up to 3") is the
 * Tower's ready room (api/towers/_party.ts), as the Catacombs party is: the same
 * invites, join codes, readiness and launch steps, kept under its own keys so a
 * coast party, a Catacombs party and a Tower party never see each other.
 *
 * The Broken Banner's faction action, the Rally Standard (plan 7), is planted
 * here: it lists the forming room for players pledged to the planter's faction,
 * who may then join it without an invitation. It fills party slots only. It
 * never moves anyone across the world map.
 */
import { kv as realKv } from '../_storage.js';
import { withKvLock as realWithKvLock } from '../_lock.js';
import type { TowerKv, TowerLock } from '../towers/_tower-store.js';
import {
    TOWER_PARTY_TTL,
    closeTowerPartyRun,
    loadTowerParty,
    towerPartyHumanMembers,
    type StoredTowerParty,
    type TowerPartyBinding,
    type TowerPartyDeps,
} from '../towers/_party.js';
import { COAST_EXPEDITION_PARTY_MAX } from '../../shared/coast-expeditions.js';
import type { CoastFaction } from '../../shared/coast-factions.js';
import { COAST_REGION_LEVELS } from '../../shared/world-maps.js';
import { openedCoastRegion, parseQuestLines } from '../quests/_record.js';

/** The Tower room asks for two members at least: one player alone starts a solo run instead. */
export const COAST_EXP_PARTY_MIN = 2;

/** `tower-party…` keys become `coast-exp-party…`; every other key is left alone. */
export const coastExpPartyKeyFor = (key: string) => key.startsWith('tower-party') ? `coast-exp${key.slice('tower'.length)}` : key;

/** The ready room needs a destination. The expedition is chosen at start, so this never varies. */
export const COAST_EXP_PARTY_BINDING: TowerPartyBinding = { mode: 'story', floor: 0 };

/** The room's launch id is `tower-<32 hex>`; the coast run it starts is `cexp-<the same hex>`. */
export const coastExpRunIdForLaunch = (launchRunId: string) => `cexp-${launchRunId.replace(/^tower-/, '')}`;
export const coastExpLaunchIdForRun = (runId: string) => `tower-${runId.replace(/^cexp-/, '')}`;

export type CoastExpPartyDeps = { kv?: TowerKv; lock?: TowerLock; now?: () => number };

export function coastExpPartyDeps(deps: CoastExpPartyDeps = {}): TowerPartyDeps {
    const kv = deps.kv ?? (realKv as TowerKv);
    const lock = deps.lock ?? (realWithKvLock as TowerLock);
    const mapped: TowerKv = {
        get: (key) => kv.get(coastExpPartyKeyFor(key)),
        set: (key, value, opts) => kv.set(coastExpPartyKeyFor(key), value, opts),
        del: (...keys) => kv.del(...keys.map(coastExpPartyKeyFor)),
        incr: (key, opts) => kv.incr(coastExpPartyKeyFor(key), opts),
        ...(kv.compareSet ? { compareSet: (key, expected, value, opts) => kv.compareSet!(coastExpPartyKeyFor(key), expected, value, opts) } : {}),
        ...(kv.delIfEqual ? { delIfEqual: (key, expected) => kv.delIfEqual!(coastExpPartyKeyFor(key), expected) } : {}),
    };
    return {
        kv: mapped,
        lock: (target, fn, opts) => lock(coastExpPartyKeyFor(target), fn, opts),
        ...(deps.now ? { now: deps.now } : {}),
        maxMembers: COAST_EXPEDITION_PARTY_MAX,
        runState: async (launchRunId) => {
            // The run row's key, as api/coast/_expedition.ts names it (not imported: that module imports this one).
            const run = await kv.get<{ status?: string }>(`coast-exp-run:${coastExpRunIdForLaunch(launchRunId)}`);
            return !run ? 'missing' : run.status === 'over' ? 'settled' : 'live';
        },
    };
}

/** Close the room once its run is over and free every member for their next party. Never throws. */
export async function closeCoastExpParty(partyId: string, runId: string, deps: CoastExpPartyDeps = {}): Promise<void> {
    await closeTowerPartyRun(partyId, coastExpLaunchIdForRun(runId), coastExpPartyDeps(deps)).catch((error) => {
        console.warn('[coast/expedition-party] room close deferred:', (error as Error).message);
    });
}

/** The coast regions a player has opened, and the quests they have finished, read from their save. */
export async function readCoastQuestGate(slug: string, deps: CoastExpPartyDeps = {}): Promise<{ region: number; done: (quest: string) => boolean }> {
    const kv = deps.kv ?? (realKv as TowerKv);
    const save = await kv.get<Record<string, unknown>>(`save:${slug}`);
    const lines = parseQuestLines(save?.questLines);
    return { region: openedCoastRegion(lines), done: (quest) => Boolean(lines.done[quest]) };
}

/** The coast's door: the first region's level and the first region opened. Expeditions check their own region at start. */
export const COAST_EXP_ENTRY_LEVEL = COAST_REGION_LEVELS[0][0];

// ─── the Rally Standard ────────────────────────────────────────────────────

export type CoastRally = { partyId: string; faction: CoastFaction; by: string; byName: string; plantedAt: number };

export const coastRallyKey = (partyId: string) => `coast-exp-rally:${partyId}`;
export const COAST_RALLY_INDEX = 'coast-exp-rallies';
/** Far above the rooms that could be forming at once: only guards the index against growth. */
const RALLY_INDEX_CAP = 200;

const idList = (value: unknown): string[] => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

export async function loadCoastRally(partyId: string, deps: CoastExpPartyDeps = {}): Promise<CoastRally | null> {
    const kv = deps.kv ?? (realKv as TowerKv);
    const rally = await kv.get<CoastRally>(coastRallyKey(partyId));
    return rally && rally.partyId === partyId ? rally : null;
}

/** A rally is open while its room is still forming and has a free slot. */
export function coastRallyOpen(party: StoredTowerParty | null): party is StoredTowerParty {
    return !!party && party.status === 'forming' && towerPartyHumanMembers(party).length < COAST_EXPEDITION_PARTY_MAX;
}

/** Plant the standard on a forming room. One per room: a second planting changes nothing. */
export async function plantCoastRally(
    input: { partyId: string; by: string; byName: string; faction: CoastFaction },
    deps: CoastExpPartyDeps = {},
): Promise<{ rally: CoastRally; planted: boolean }> {
    const kv = deps.kv ?? (realKv as TowerKv);
    const lock = deps.lock ?? (realWithKvLock as TowerLock);
    const now = (deps.now ?? Date.now)();
    const result = await lock(coastRallyKey(input.partyId), async () => {
        const existing = await loadCoastRally(input.partyId, deps);
        if (existing) return { rally: existing, planted: false };
        const rally: CoastRally = { partyId: input.partyId, faction: input.faction, by: input.by, byName: input.byName.slice(0, 40), plantedAt: now };
        if ((await kv.set(coastRallyKey(input.partyId), rally, { ex: TOWER_PARTY_TTL })) === null) throw new Error('The Rally Standard could not be planted.');
        return { rally, planted: true };
    }, { failClosed: true });
    if (result.planted) {
        await lock(COAST_RALLY_INDEX, async () => {
            const ids = idList(await kv.get(COAST_RALLY_INDEX)).filter((id) => id !== input.partyId);
            await kv.set(COAST_RALLY_INDEX, [...ids, input.partyId].slice(-RALLY_INDEX_CAP), { ex: TOWER_PARTY_TTL });
        }, { failClosed: true });
    }
    return result;
}

export type CoastRallyCall = { partyId: string; byName: string; hostName: string; members: string[]; max: number; plantedAt: number };

/**
 * The open rallies of one faction, oldest first. A room that launched, closed,
 * filled or lapsed is not shown, and a gone one leaves the index.
 */
export async function openCoastRallies(faction: CoastFaction, deps: CoastExpPartyDeps = {}): Promise<CoastRallyCall[]> {
    const kv = deps.kv ?? (realKv as TowerKv);
    const lock = deps.lock ?? (realWithKvLock as TowerLock);
    const partyDeps = coastExpPartyDeps(deps);
    const ids = idList(await kv.get(COAST_RALLY_INDEX));
    const calls: CoastRallyCall[] = [];
    const gone: string[] = [];
    for (const partyId of ids) {
        const [rally, party] = await Promise.all([loadCoastRally(partyId, deps), loadTowerParty(partyId, partyDeps)]);
        if (!rally || !party || party.status === 'closed' || party.status === 'active') { gone.push(partyId); continue; }
        if (rally.faction !== faction || !coastRallyOpen(party)) continue;
        const members = towerPartyHumanMembers(party);
        calls.push({
            partyId, byName: rally.byName, plantedAt: rally.plantedAt, max: COAST_EXPEDITION_PARTY_MAX,
            hostName: members.find((member) => member.slug === party.hostSlug)?.displayName ?? party.hostSlug,
            members: members.map((member) => member.displayName),
        });
    }
    if (gone.length) {
        await lock(COAST_RALLY_INDEX, async () => {
            const kept = idList(await kv.get(COAST_RALLY_INDEX)).filter((id) => !gone.includes(id));
            await kv.set(COAST_RALLY_INDEX, kept, { ex: TOWER_PARTY_TTL });
        }, { failClosed: false }).catch(() => undefined);
    }
    return calls;
}

// ─── the view ──────────────────────────────────────────────────────────────

export function coastExpPartyView(party: StoredTowerParty, rally: CoastRally | null) {
    const members = towerPartyHumanMembers(party);
    return {
        id: party.id,
        inviteCode: party.inviteCode,
        hostSlug: party.hostSlug,
        status: party.status,
        members: members.map((member) => ({ slug: member.slug, displayName: member.displayName, ready: member.ready })),
        invitedSlugs: party.invitedSlugs,
        version: party.version,
        expiresAt: party.expiresAt,
        runId: party.launch && (party.status === 'launching' || party.status === 'active') ? coastExpRunIdForLaunch(party.launch.runId) : null,
        min: COAST_EXP_PARTY_MIN,
        max: COAST_EXPEDITION_PARTY_MAX,
        /** Two or three members, all ready, and the room has not started. */
        canStart: party.status === 'forming'
            && members.length >= COAST_EXP_PARTY_MIN && members.length <= COAST_EXPEDITION_PARTY_MAX
            && members.every((member) => member.ready),
        rally: rally ? { byName: rally.byName, faction: rally.faction } : null,
    };
}
export type CoastExpPartyView = ReturnType<typeof coastExpPartyView>;

/** The Tower room's messages, said for the coast. */
export function coastExpPartyError(error: string): string {
    return error
        .replace('A Tower party requires two to four members.', 'An expedition party needs two or three members.')
        .replace(/Tower /g, '');
}
