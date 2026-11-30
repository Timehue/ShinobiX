/**
 * The day's reacting sector contracts (owner ruling 2026-11-29).
 *
 * Up to REACTIVE_CONTRACT_SLOTS of the daily board follow the world, in this
 * order of priority:
 *   1. the week's clan-boss sector, while its pressure is above 25;
 *   2. the world boss's sector, while the event is open;
 *   3. a sector under an active village war;
 *   4. a quiet neighbour of ground whose shared pool was gathered out yesterday.
 *
 * SEALED ONCE PER UTC DAY. The first reader of a day computes the list and
 * stores it (`nx`, so racing readers keep the first answer); everyone after,
 * and every claim, reads that same list. A war or boss that starts mid-day
 * therefore shapes tomorrow's board, never a contract a player is already
 * working. Each source is best effort: one failing read only drops its slot,
 * and the board falls back to the plain hashed six.
 */
import { kv } from './_storage.js';
import { cleanReactiveContracts, REACTIVE_CONTRACT_SLOTS, utcDayOf, type ReactiveContract } from '../shared/sector-contracts.js';
import { PLAYABLE_WILD_SECTOR_IDS, isPlayableWildSector } from '../shared/sector-geo.js';
import { sectorExits } from '../shared/sector-links.js';
import { clanBossWeekId, loadClanBossWeek, resolveClanBossDef } from './clan-boss/_storage.js';
import { loadSectorState } from './clan-boss/_sector-state.js';
import { readActiveWorldBossEvent, worldBossEventIsOpen } from './world-boss-event/_event.js';
import { listActiveSectorWars } from './_sector-war-store.js';
import { SECTOR_POOL_CAPS, cleanSectorPoolRow, sectorPoolKey } from './world/_sector-pool.js';

export const REACTIVE_CONTRACT_PRESSURE_FLOOR = 25;
const DAY_MS = 24 * 60 * 60 * 1000;
const SEAL_TTL_SECONDS = 3 * 24 * 60 * 60;
export const reactiveContractsKey = (day: string) => `world:contract-reactive:${day}`;

/** The sources, in priority order; exported for tests. */
export async function computeReactiveContracts(now: number): Promise<ReactiveContract[]> {
    const picked: ReactiveContract[] = [];
    const take = (sector: unknown, reason: ReactiveContract['reason']) => {
        const id = Math.floor(Number(sector));
        if (picked.length < REACTIVE_CONTRACT_SLOTS && isPlayableWildSector(id) && !picked.some(p => p.sector === id)) picked.push({ sector: id, reason });
    };
    try {
        const weekId = clanBossWeekId(now);
        const boss = resolveClanBossDef(await loadClanBossWeek(weekId));
        if (boss && (await loadSectorState(weekId, boss)).pressure > REACTIVE_CONTRACT_PRESSURE_FLOOR) take(boss.sectorId, 'clan-boss');
    } catch { /* this slot is simply not posted */ }
    try {
        const event = await readActiveWorldBossEvent();
        if (event && worldBossEventIsOpen(event, now) && event.spawnSector != null) take(event.spawnSector, 'world-boss');
    } catch { /* ditto */ }
    try {
        for (const war of [...await listActiveSectorWars(now)].sort((a, b) => a.sector - b.sector)) take(war.sector, 'war');
    } catch { /* ditto */ }
    if (picked.length < REACTIVE_CONTRACT_SLOTS) {
        try {
            const yesterday = now - DAY_MS;
            const rows = await kv.mget<unknown[]>(...PLAYABLE_WILD_SECTOR_IDS.map(s => sectorPoolKey(s, yesterday)));
            const explores = new Map(PLAYABLE_WILD_SECTOR_IDS.map((s, i) => [s, cleanSectorPoolRow(rows[i]).explores]));
            const spent = (s: number) => (explores.get(s) ?? 0) >= SECTOR_POOL_CAPS.explores;
            for (const sector of PLAYABLE_WILD_SECTOR_IDS.filter(spent)) {
                const quiet = sectorExits(sector).map(exit => exit.destinationSector)
                    .filter(s => isPlayableWildSector(s) && !spent(s))
                    .sort((a, b) => (explores.get(a) ?? 0) - (explores.get(b) ?? 0) || a - b)[0];
                if (quiet !== undefined) take(quiet, 'spent-ground');
            }
        } catch { /* ditto */ }
    }
    return picked;
}

const sealed = new Map<string, Promise<ReactiveContract[]>>();

/** The day's sealed reacting contracts: computed and stored by the first reader. */
export function reactiveContractsFor(now: number = Date.now()): Promise<ReactiveContract[]> {
    const day = utcDayOf(now);
    const cached = sealed.get(day);
    if (cached) return cached;
    const read = (async () => {
        const key = reactiveContractsKey(day);
        const stored = await kv.get<unknown>(key);
        if (stored != null) return cleanReactiveContracts(stored);
        const fresh = await computeReactiveContracts(now);
        // First writer wins; a racing reader adopts whatever landed.
        if (await kv.set(key, fresh, { ex: SEAL_TTL_SECONDS, nx: true }) === null) return cleanReactiveContracts(await kv.get<unknown>(key));
        return fresh;
    })();
    // A failed read is not sealed in memory: the next request tries again, and
    // this one falls back to the plain board.
    const safe = read.catch(() => { sealed.delete(day); return [] as ReactiveContract[]; });
    if (sealed.size > 2) sealed.clear();
    sealed.set(day, safe);
    return safe;
}

/** Tests only. */
export function __resetReactiveContractsForTests(): void { sealed.clear(); }
