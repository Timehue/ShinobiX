import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { releaseTowerPartyMember } from '../towers/_party.js';
import { CATACOMBS_RUN_ID } from '../../shared/catacombs.js';
import { catacombsCaller } from './_http.js';
import { catacombsPartyDeps } from './_party.js';
import { catacombsRunHasMember, leaveCatacombsRun, loadCatacombsRun } from './_run.js';
import { settleCatacombsRun } from './_settle.js';
import { releaseCatacombsMemberFights } from './_payout.js';

/**
 * Leave a run before its time is up. The run carries on for the others, and
 * closes when the last member has left. The run still counts against the day.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['POST']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'catacombs-leave', 20, 60_000, slug)) return;
        const runId = String(input.runId ?? '');
        const run = CATACOMBS_RUN_ID.test(runId) ? await loadCatacombsRun(runId) : null;
        if (!run || !catacombsRunHasMember(run, slug)) return res.status(200).json({ ok: true, run: null });
        // Past its time the run is over, not left: this member stayed to the end and is paid.
        const finished = run.status === 'settled' || Date.now() >= run.endsAt;
        if (finished && run.status === 'active') await settleCatacombsRun(run.id, 'time');
        if (!finished) {
            await releaseCatacombsMemberFights(run, slug);
            const empty = await leaveCatacombsRun(run, slug);
            if (empty) await settleCatacombsRun(run.id, 'left');
            else await releaseTowerPartyMember(run.partyId, slug, catacombsPartyDeps());
        }
        return res.status(200).json({ ok: true, run: null, settled: finished });
    } catch (error) {
        console.error('[catacombs/leave]', error);
        return res.status(500).json({ error: 'Could not leave the Catacombs.' });
    }
}
