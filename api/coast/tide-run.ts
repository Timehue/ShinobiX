import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { loadTideFreight, tideRunView } from './_tide-run.js';
import { claimTideContract, setTideVolunteer, tideLeadsView } from './_tide-leads.js';

/*
 * GET|POST /api/coast/tide-run  { playerName }
 *
 *   -> { ok, tideRun, leads }  this week's sides, bars and chests, the chest fights
 *                       open to the caller, the all-time faction points, each side's
 *                       lead clan and the caller's contracts (api/coast/_tide-leads.ts).
 *
 *   POST { action: 'volunteer' | 'withdraw' }       a founder or leader puts the clan forward to lead
 *   POST { action: 'claim-contract', contract }      -> { ok, paid, tideRun, leads }
 *   POST { action: 'load-freight', way: 'direct' | 'detour' }  a Black Veil member loads the side's freight slot
 *
 * The bars fill from coast activity and the chests move through 'tide-run'
 * world fights (api/coast/_tide-run.ts), not through this route. Reading also
 * scores any finished week not yet scored.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const action = String(caller.input.action ?? 'state');
        const reading = action === 'state';
        if (!enforceRateLimit(req, res, `coast-tide-run-${reading ? 'read' : 'act'}`, reading ? 90 : 20, 60_000, caller.slug)) return;
        let paid: unknown;
        if (action === 'volunteer' || action === 'withdraw') {
            const result = await setTideVolunteer(caller.slug, action === 'volunteer');
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        } else if (action === 'claim-contract') {
            const result = await claimTideContract(caller.slug, caller.input.contract);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            paid = result.paid;
        } else if (action === 'load-freight') {
            const result = await loadTideFreight(caller.slug, caller.input.way);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        } else if (!reading) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
        const [tideRun, leads] = await Promise.all([tideRunView(caller.slug), tideLeadsView(caller.slug)]);
        return res.status(200).json({ ok: true, tideRun, leads, ...(paid ? { paid } : {}) });
    } catch (error) {
        console.error('[coast/tide-run]', error instanceof Error ? error.message : String(error));
        return res.status(500).json({ error: 'The Tide Run record could not be read.', errorCode: 'server-error' });
    }
}
