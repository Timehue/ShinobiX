import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug } from '../_utils.js';
import { CATACOMBS_RUNS_PER_DAY } from '../../shared/catacombs.js';

/*
 * The Catacombs pass (docs/clan-objectives-plan.md, Clear the Catacombs).
 *
 * A clan that wins the Clear the Catacombs objective may enter one more time a
 * day for a week (owner ruling 2026-12-05: "Third daily run, 7 days"). The top
 * of 150 Hollow Shards a run stays. A run started under the pass is marked
 * (`run.pass`), and the weekly cap of a member paid by such a run is 3,150, not
 * 2,100 (api/catacombs/_payout.ts), so every honest run still pays in full.
 *
 *   catacombs-pass:<clanSlug> → { runId, until }
 */

export type CatacombsPass = { runId: string; until: number };
export const CATACOMBS_PASS_RUNS_PER_DAY = CATACOMBS_RUNS_PER_DAY + 1;
export const catacombsPassKey = (clan: string) => `catacombs-pass:${clanBareSlug(clan)}`;

/** Write the pass for a won objective run. A later win replaces an earlier pass. */
export async function grantCatacombsPass(clan: string, pass: CatacombsPass, fresh: boolean): Promise<void> {
    if (!clanBareSlug(clan)) return;
    const key = catacombsPassKey(clan);
    await withKvLock(key, async () => {
        const prior = await kv.get<CatacombsPass>(key);
        // A retry of the same run never moves the end it already set.
        if (prior?.runId === pass.runId) return;
        if (!fresh && prior && prior.until >= pass.until) return;
        await kv.set(key, pass, { ex: Math.max(60, Math.ceil((pass.until - Date.now()) / 1000)) });
    }, { failClosed: true });
}

/** How many times a day a member of `clan` may enter. Fails to the normal limit. */
export async function catacombsRunsPerDay(clan: unknown, atMs: number = Date.now()): Promise<number> {
    const slug = clanBareSlug(String(clan ?? ''));
    if (!slug) return CATACOMBS_RUNS_PER_DAY;
    try {
        const pass = await kv.get<CatacombsPass>(catacombsPassKey(slug));
        return pass && Number(pass.until) > atMs ? CATACOMBS_PASS_RUNS_PER_DAY : CATACOMBS_RUNS_PER_DAY;
    } catch {
        return CATACOMBS_RUNS_PER_DAY;
    }
}
