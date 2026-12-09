import type { ApiRequest, ApiResponse } from './_vercel.js';
import { isFullAdmin } from './_auth.js';
import { kv } from './_storage.js';
import { withKvLock } from './_lock.js';
import { safeName } from './_utils.js';
import { coastWarlordKey } from './coast/_warlord.js';
import { COAST_TRIAL_IDS } from '../shared/coast-warlord-trials.js';

/*
 * POST /_qa/coast-warlord  { action: 'seed', playerName, stamps: [1..5], trials: [trial ids] }
 *
 * Test-only, mounted only when NODE_ENV=test with the disposable memory store
 * (server-api-routes.ts), and admin-only on top. It writes the road-to-the-
 * Warlord row (api/coast/_warlord.ts) for one QA account, as if its Infamy 8
 * clears and trial wins had happened, because a live journey cannot win those
 * Solo fights over the API. It never touches a save, pays nothing and writes
 * no title: what the row opens is still decided by the real gates.
 */
export function coastWarlordQaEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
    return env.NODE_ENV === 'test' && env.SHINOBIX_QA_MEMORY_KV === '1';
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    res.setHeader('Cache-Control', 'no-store');
    if (!coastWarlordQaEnabled()) return res.status(404).json({ error: 'Not found.' });
    if (req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Admin only.' });
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>;
        if (body.action !== 'seed') return res.status(400).json({ error: 'Unknown action.' });
        const slug = safeName(String(body.playerName ?? ''));
        if (!slug || !(await kv.get(`save:${slug}`))) return res.status(404).json({ error: 'Seed a registered QA account first.' });
        const stamps = Array.isArray(body.stamps) ? body.stamps.map(Number) : [];
        const trials = Array.isArray(body.trials) ? body.trials.map(String) : [];
        if (stamps.some((region) => !Number.isInteger(region) || region < 1 || region > 5)) return res.status(400).json({ error: 'Stamps are regions 1 to 5.' });
        if (trials.some((id) => !(COAST_TRIAL_IDS as readonly string[]).includes(id))) return res.status(400).json({ error: 'Only the three trials can be seeded; the Throne is won.' });
        const now = Date.now();
        const runId = `qa-fixture-${now}`;
        const row = {
            seals: stamps.length,
            stamps: Object.fromEntries([...new Set(stamps)].map((region) => [region, { at: now, runId }])),
            runs: [],
            trials: Object.fromEntries([...new Set(trials)].map((id) => [id, { at: now, runId }])),
        };
        await withKvLock(coastWarlordKey(slug), async () => { await kv.set(coastWarlordKey(slug), row); }, { failClosed: true });
        return res.status(200).json({ ok: true });
    } catch (error) {
        return res.status(500).json({ error: error instanceof Error ? error.message : 'The warlord row could not be seeded.' });
    }
}
