import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import { CATACOMBS_RUN_ID } from '../../shared/catacombs.js';
import { catacombsCaller } from './_http.js';
import { catacombsRunHasMember, catacombsRunView, loadCatacombsRun } from './_run.js';
import { loadLiveCatacombsRun } from './_settle.js';
import { engageCatacombsMob, joinCatacombsMobFight, settleCatacombsMobFight, startCatacombsMobFight } from './_mob-fight.js';

/**
 * A roaming mob. `join` joins a teammate's fight with a combat mob in the same room. `meet` reports a mob that walked into the caller (`mobId`; the
 * server checks they touch), `fight` starts the fight with the mob that has
 * caught them, and `settle` writes back a fight that has ended. The fight is
 * played on its own engine's endpoints with the `id` this returns: the Tower's
 * for `combat`, the Chronicle AI's for `card`, the Showdown's for `pet`.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['POST']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'catacombs-mob', 60, 60_000, slug)) return;
        const runId = String(input.runId ?? '');
        const action = String(input.action ?? '');
        if (!CATACOMBS_RUN_ID.test(runId)) return res.status(400).json({ error: 'Invalid Catacombs run.', errorCode: 'invalid-run' });
        const run = await loadLiveCatacombsRun(runId);
        if (!run || !catacombsRunHasMember(run, slug)) {
            return res.status(409).json({ error: 'That Catacombs run is over.', errorCode: 'run-ended' });
        }
        const reply = async (extra: Record<string, unknown>, changed: boolean) => {
            // Teammates see the mob stop, die or walk on.
            if (changed) kickCatacombsPlayers(run.members.map((member) => member.slug).filter((name) => name !== slug), { reason: 'boss', runId });
            return res.status(200).json({ ok: true, ...extra, run: await catacombsRunView(await loadCatacombsRun(runId) ?? run, slug) });
        };

        if (action === 'meet') {
            const mobId = String(input.mobId ?? '').slice(0, 16);
            const met = mobId ? await engageCatacombsMob(run, slug, mobId) : { mobId: null, changed: false };
            return reply({ mobId: met.mobId }, met.changed);
        }
        if (action === 'join') {
            const joined = await joinCatacombsMobFight(run, slug, String(input.mobId ?? '').slice(0, 16));
            if (!joined.ok) return res.status(joined.status).json({ error: joined.error, errorCode: joined.code });
            return reply({ mobId: joined.mobId }, true);
        }
        if (action === 'settle') {
            const settled = await settleCatacombsMobFight(run, slug);
            return reply(settled, settled.outcome !== 'pending' && settled.outcome !== 'none');
        }
        if (action !== 'fight') return res.status(400).json({ error: 'Unknown mob action.', errorCode: 'unknown-action' });
        const result = await startCatacombsMobFight(run, slug);
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        const { ok: _ok, ...fight } = result;
        return reply({ fight }, true);
    } catch (error) {
        console.error('[catacombs/mob]', error);
        return res.status(500).json({ error: 'The mob fight could not be updated.' });
    }
}
