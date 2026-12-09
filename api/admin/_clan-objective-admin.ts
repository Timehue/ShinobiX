import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanRecordKey } from '../_utils.js';
import { cleanRun, clanObjectiveKey, evictClanObjectiveCache } from '../clan/_objective-store.js';
import { clanObjectiveFinaleKey } from '../clan/_objective-finale.js';
import { clanBoostKey } from '../clan/_clan-boost.js';
import { clanRivalKey } from '../clan/_clan-rival.js';
import { cleanClanBlade, evictClanBladeCache } from '../clan/_clan-blade.js';
import { evictBeastSealCache } from '../clan/_beast-cloak.js';
import { cleanBeastSeal } from '../../shared/beast-seal.js';
import { hallTierIndex, storedHallTier } from '../../shared/clan-hall-tier.js';
import { CLAN_OBJECTIVES } from '../../shared/clan-objectives.js';

/*
 * Admin view and repairs for one clan's objective state (docs/clan-objectives-plan.md).
 *
 * Read: the run, the finale lobby, the clan-only boost, the rival, the stored
 * hall tier, the blade holder, the sealed beast and its hosts, and the scroll
 * grants. Repairs are narrow and each one is a single field on the clan record
 * (or one row), written under the clan record's lock. None of them pays or
 * takes currency. The route records an audit entry for every repair.
 */

export const CLAN_OBJECTIVE_REPAIRS = ['clear-blade-holder', 'end-beast-seal', 'set-hall-tier', 'clear-rival'] as const;
export type ClanObjectiveRepair = typeof CLAN_OBJECTIVE_REPAIRS[number];
export function isClanObjectiveRepair(value: unknown): value is ClanObjectiveRepair {
    return typeof value === 'string' && (CLAN_OBJECTIVE_REPAIRS as readonly string[]).includes(value);
}

const until = (value: unknown): number | null => {
    const at = Number((value as { until?: unknown } | null)?.until);
    return Number.isFinite(at) && at > 0 ? at : null;
};

export async function inspectClanObjective(clan: string, now = Date.now()): Promise<Record<string, unknown> | null> {
    const record = await kv.get<Record<string, unknown>>(clanRecordKey(clan));
    if (!record) return null;
    const [runRow, finale, boost, rival] = await Promise.all([
        kv.get(clanObjectiveKey(clan)), kv.get(clanObjectiveFinaleKey(clan)), kv.get(clanBoostKey(clan)), kv.get(clanRivalKey(clan)),
    ]);
    const run = cleanRun(runRow);
    const blade = cleanClanBlade(record.clanBlade);
    const blade2 = cleanClanBlade(record.clanBlade2);
    const seal = cleanBeastSeal(record.beastSeal);
    return {
        clan: String(record.name ?? clan),
        serverNow: now,
        level: Number(record.level) || 1,
        hallTier: { stored: storedHallTier(record), allowedByLevel: hallTierIndex(record.level) },
        run: run ? { ...run, name: CLAN_OBJECTIVES[run.objectiveId]?.name ?? run.objectiveId } : null,
        finale: finale ?? null,
        boost: boost ?? null,
        rival: rival ?? null,
        blade: blade ? { name: blade.def?.name ?? null, holder: blade.holder ?? null } : null,
        // An Iron Sovereigns clan's second blade.
        blade2: blade2 ? { name: blade2.def?.name ?? null, holder: blade2.holder ?? null } : null,
        beastSeal: seal ? { beastId: seal.beastId, tails: seal.tails, until: seal.until, hosts: seal.hosts } : null,
        scrolls: { clanJutsuUntil: until(record.clanJutsu), clanSpiritsUntil: until(record.clanSpirits) },
        trophies: Array.isArray(record.trophies) ? record.trophies.length : 0,
    };
}

/** One narrow repair. Returns the field's value before and after, for the audit. */
export async function repairClanObjective(clan: string, repair: ClanObjectiveRepair, input: { hallTier?: unknown } = {}): Promise<{ before: unknown; after: unknown }> {
    if (repair === 'clear-rival') {
        const key = clanRivalKey(clan);
        const before = await kv.get(key);
        await kv.del(key);
        return { before, after: null };
    }
    const key = clanRecordKey(clan);
    const out = await withKvLock(key, async () => {
        const record = await kv.get<Record<string, unknown>>(key);
        if (!record) throw Object.assign(new Error('Clan not found.'), { status: 404 });
        if (repair === 'clear-blade-holder') {
            // Clears whoever holds either blade (the second exists only for an Iron Sovereigns clan).
            const held = (['clanBlade', 'clanBlade2'] as const).filter((field) => cleanClanBlade(record[field])?.holder);
            if (!held.length) throw Object.assign(new Error('Nobody holds the clan blade.'), { status: 409 });
            const before = Object.fromEntries(held.map((field) => [field, cleanClanBlade(record[field])!.holder]));
            await kv.set(key, { ...record, ...Object.fromEntries(held.map((field) => [field, { ...(record[field] as Record<string, unknown>), holder: null }])) });
            return { before: held.length === 1 && held[0] === 'clanBlade' ? before.clanBlade : before, after: null };
        }
        if (repair === 'end-beast-seal') {
            if (!record.beastSeal) throw Object.assign(new Error('The clan has no sealed beast.'), { status: 409 });
            await kv.set(key, { ...record, beastSeal: null });
            return { before: record.beastSeal, after: null };
        }
        // set-hall-tier: never above what the clan's level allows (ruling D1).
        const tier = Math.floor(Number(input.hallTier));
        const max = hallTierIndex(record.level);
        if (!Number.isInteger(tier) || tier < 0 || tier > max) {
            throw Object.assign(new Error(`Hall tier must be 0 to ${max} for a level ${Number(record.level) || 1} clan.`), { status: 400 });
        }
        const before = storedHallTier(record);
        await kv.set(key, { ...record, hallTier: tier });
        return { before, after: tier };
    }, { failClosed: true });
    // The party-fight starts and the board cache these rows for a few seconds.
    evictClanBladeCache();
    evictBeastSealCache();
    evictClanObjectiveCache(clan);
    return out;
}
