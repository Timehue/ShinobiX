/**
 * The Catacombs party is the Tower's ready room (api/towers/_party.ts): the
 * same invites, join codes, readiness and launch steps. It keeps its rooms
 * under its own keys, so a Catacombs party and a Tower party never see each
 * other, and no Tower endpoint can launch or repair one.
 */
import { kv as realKv } from '../_storage.js';
import { withKvLock as realWithKvLock } from '../_lock.js';
import type { TowerKv, TowerLock } from '../towers/_tower-store.js';
import {
    towerPartyHumanMembers,
    type StoredTowerParty,
    type TowerPartyBinding,
    type TowerPartyDeps,
} from '../towers/_party.js';
import { CATACOMBS_PARTY_MAX, CATACOMBS_PARTY_MIN } from '../../shared/catacombs.js';
import { catacombsRunKey, type CatacombsDeps, type CatacombsRun } from './_run.js';

/** `tower-party…` keys become `catacombs-party…`; every other key is left alone. */
export const catacombsPartyKeyFor = (key: string) => key.startsWith('tower-party') ? `catacombs${key.slice('tower'.length)}` : key;

/** The ready room needs a destination. The Catacombs has one, so this never varies. */
export const CATACOMBS_PARTY_BINDING: TowerPartyBinding = { mode: 'story', floor: 0 };

export function catacombsPartyDeps(deps: CatacombsDeps = {}): TowerPartyDeps {
    const kv = deps.kv ?? (realKv as TowerKv);
    const lock = deps.lock ?? (realWithKvLock as TowerLock);
    const mapped: TowerKv = {
        get: (key) => kv.get(catacombsPartyKeyFor(key)),
        set: (key, value, opts) => kv.set(catacombsPartyKeyFor(key), value, opts),
        del: (...keys) => kv.del(...keys.map(catacombsPartyKeyFor)),
        incr: (key, opts) => kv.incr(catacombsPartyKeyFor(key), opts),
        ...(kv.compareSet ? { compareSet: (key, expected, value, opts) => kv.compareSet!(catacombsPartyKeyFor(key), expected, value, opts) } : {}),
        ...(kv.delIfEqual ? { delIfEqual: (key, expected) => kv.delIfEqual!(catacombsPartyKeyFor(key), expected) } : {}),
    };
    return {
        kv: mapped,
        lock: (target, fn, opts) => lock(catacombsPartyKeyFor(target), fn, opts),
        ...(deps.now ? { now: deps.now } : {}),
        maxMembers: CATACOMBS_PARTY_MAX,
        runState: async (runId) => {
            const run = await kv.get<CatacombsRun>(catacombsRunKey(runId));
            return !run ? 'missing' : run.status === 'settled' ? 'settled' : 'live';
        },
    };
}

export type CatacombsPartyView = {
    id: string;
    inviteCode: string;
    hostSlug: string;
    status: StoredTowerParty['status'];
    members: Array<{ slug: string; displayName: string; ready: boolean }>;
    invitedSlugs: string[];
    version: number;
    expiresAt: number;
    runId: string | null;
    min: number;
    max: number;
    /** Two or three members, all ready, and the room has not started. */
    canStart: boolean;
};

export function catacombsPartyView(party: StoredTowerParty): CatacombsPartyView {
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
        runId: party.launch && (party.status === 'launching' || party.status === 'active') ? party.launch.runId : null,
        min: CATACOMBS_PARTY_MIN,
        max: CATACOMBS_PARTY_MAX,
        canStart: party.status === 'forming'
            && members.length >= CATACOMBS_PARTY_MIN && members.length <= CATACOMBS_PARTY_MAX
            && members.every((member) => member.ready),
    };
}

/** The Tower room's messages, said for the Catacombs. */
export function catacombsPartyError(error: string): string {
    return error
        .replace('A Tower party requires two to four members.', 'A Catacombs party needs two or three members.')
        .replace(/Tower /g, '');
}
