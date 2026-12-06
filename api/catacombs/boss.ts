import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import { CATACOMBS_RUN_ID } from '../../shared/catacombs.js';
import { catacombsCaller } from './_http.js';
import { catacombsRunHasMember, catacombsRunView, loadCatacombsRun } from './_run.js';
import { loadLiveCatacombsRun } from './_settle.js';
import {
    joinCatacombsBossCall,
    openCatacombsBossCall,
    settleFinishedCatacombsFights,
    startCatacombsBossFight,
} from './_boss-fight.js';

/**
 * A floor's bosses. `call` opens the 20-second call from the tile of the boss
 * the caller stands on (`solo` skips the wait and fights alone), `join` joins
 * a call on the caller's floor (`boss` names which, when two are open), `fight` starts the fight for everyone who joined, and `settle` writes
 * back a fight that has ended. The fight itself is played on the Tower's turn
 * endpoints with the `fightRunId` this returns.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['POST']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'catacombs-boss', 60, 60_000, slug)) return;
        const runId = String(input.runId ?? '');
        const action = String(input.action ?? '');
        if (!CATACOMBS_RUN_ID.test(runId)) return res.status(400).json({ error: 'Invalid Catacombs run.', errorCode: 'invalid-run' });
        const run = await loadLiveCatacombsRun(runId);
        if (!run || !catacombsRunHasMember(run, slug)) {
            return res.status(409).json({ error: 'That Catacombs run is over.', errorCode: 'run-ended' });
        }
        const others = run.members.map((member) => member.slug).filter((name) => name !== slug);
        const reply = async (extra: Record<string, unknown> = {}) => {
            kickCatacombsPlayers(others, { reason: 'boss', runId });
            return res.status(200).json({ ok: true, ...extra, run: await catacombsRunView(await loadCatacombsRun(runId) ?? run, slug) });
        };

        if (action === 'settle') {
            const settled = await settleFinishedCatacombsFights(run);
            return settled.length ? reply({ settled }) : res.status(200).json({ ok: true, settled, run: await catacombsRunView(run, slug) });
        }
        const result = action === 'call' ? await openCatacombsBossCall(run, slug, input.solo === true)
            : action === 'join' ? await joinCatacombsBossCall(run, slug, {}, typeof input.boss === 'string' ? input.boss : undefined)
                : action === 'fight' ? await startCatacombsBossFight(run, slug)
                    : null;
        if (!result) return res.status(400).json({ error: 'Unknown boss action.', errorCode: 'unknown-action' });
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        const { ok: _ok, ...value } = result;
        return reply(value);
    } catch (error) {
        console.error('[catacombs/boss]', error);
        return res.status(500).json({ error: 'The boss fight could not be updated.' });
    }
}
