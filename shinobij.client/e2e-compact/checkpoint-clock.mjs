// Opt-in Playwright preload. No deployed route or test-only service hook.
import { basename } from 'node:path';
import { readFileSync, watchFile, unwatchFile } from 'node:fs';
import { createRequire } from 'node:module';
const control = process.env.COMPACT_CHECKPOINT_CONTROL;
if (process.env.NODE_ENV !== 'test' || process.env.SHINOBIX_QA_MEMORY_KV !== '1'
    || !control?.startsWith('/tmp/') || !/^compact-checkpoint-[a-zA-Z0-9]+$/.test(basename(control))) {
    throw new Error('Compact checkpoint fixture requires a private local test control path and isolated storage.');
}
const require = createRequire(import.meta.url);
const { kv } = require('../../dist/api/_storage.js');
const { compactCutoff, compactCycleOf, emptyCompactCycle, COMPACT_WORLD_KEY } = require('../../dist/shared/compact-world.js');
const ruler = process.env.COMPACT_FIXTURE_RULER;
if (ruler !== undefined && !['caldera', 'iron', 'census'].includes(ruler)) throw new Error('Unknown test ruler.');
const realNow = Date.now;
const week = compactCycleOf(realNow());
const cutoff = compactCutoff(week);
// Server startup, signing in both players and walking to the post all happen
// before the test requests the change of ruler. Keep them in the outgoing week.
let offset = cutoff - 20 * 60_000 - realNow();
Date.now = () => realNow() + offset;
if (ruler) await kv.set(COMPACT_WORLD_KEY, emptyCompactCycle(week, ruler));
watchFile(control, { persistent: false, interval: 100 }, async stat => {
    if (!stat.size || readFileSync(control, 'utf8') !== 'review-census') return;
    unwatchFile(control);
    const stored = await kv.get(COMPACT_WORLD_KEY) ?? emptyCompactCycle(week);
    if (stored.cycle !== week || stored.ruler !== (ruler ?? 'caldera') || stored.ruler === 'census')
        throw new Error('Expected the pinned outgoing review in the checkpoint fixture.');
    await kv.set(COMPACT_WORLD_KEY, { ...stored, qualifyingExtractions: 1, support: { caldera: 0, iron: 0, census: 1 } });
    offset = cutoff + 500 - realNow();
});
