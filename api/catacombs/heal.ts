import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import { CATACOMBS_RUN_ID } from '../../shared/catacombs.js';
import { safeName } from '../_utils.js';
import { catacombsCaller } from './_http.js';
import { healCatacombsMember, previewCatacombsHeal } from './_heal.js';
import { catacombsRunHasMember, catacombsRunView, loadCatacombsRun } from './_run.js';
import { loadLiveCatacombsRun } from './_settle.js';

/**
 * GET previews the current patient's choices. POST recalculates them under the
 * member lock. Older clients that omit a percentage keep their full heal.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const { slug, input } = caller;
        const preview = req.method === 'GET';
        if (!enforceRateLimit(req, res, preview ? 'catacombs-heal-preview' : 'catacombs-heal', 30, 60_000, slug)) return;
        const runId = String(input.runId ?? '');
        if (!CATACOMBS_RUN_ID.test(runId)) return res.status(400).json({ error: 'Invalid Catacombs run.', errorCode: 'invalid-run' });
        const run = await loadLiveCatacombsRun(runId);
        if (!run || !catacombsRunHasMember(run, slug)) {
            return res.status(409).json({ error: 'That Catacombs run is over.', errorCode: 'run-ended' });
        }
        const target = input.target == null ? slug : safeName(String(input.target));
        if (!target) return res.status(400).json({ error: 'Choose a party member.', errorCode: 'no-target' });
        if (preview) {
            const offer = await previewCatacombsHeal(run, slug, target);
            if (!offer.ok) return res.status(offer.status).json({ error: offer.error, errorCode: offer.code });
            return res.status(200).json(offer);
        }
        const { percent = 100, expectedChakra, expectedHp, expectedMaxHp } = input;
        const valid = (value: unknown): value is number | undefined =>
            value === undefined || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
        if ((percent !== 50 && percent !== 100) || !valid(expectedChakra) || !valid(expectedHp) || !valid(expectedMaxHp)) {
            return res.status(400).json({ error: 'Choose half or full healing.', errorCode: 'invalid-heal' });
        }
        const result = await healCatacombsMember(run, slug, target, {}, { percent, expectedChakra, expectedHp, expectedMaxHp });
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        const { ok: _ok, ...heal } = result;
        // The healed teammate's screen reads the run again and shows the new health.
        kickCatacombsPlayers(run.members.map((member) => member.slug).filter((name) => name !== slug), { reason: 'boss', runId });
        return res.status(200).json({ ok: true, heal, run: await catacombsRunView(await loadCatacombsRun(runId) ?? run, slug) });
    } catch (error) {
        console.error('[catacombs/heal]', error);
        return res.status(500).json({ error: 'The heal could not be confirmed.' });
    }
}
