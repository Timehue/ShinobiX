import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { catacombsCaller } from './_http.js';
import { catacombsActiveKey, catacombsRunCleared, catacombsRunHasMember, catacombsRunLive, catacombsRunView, loadCatacombsRun } from './_run.js';
import { settleCatacombsRun } from './_settle.js';
import { settleFinishedCatacombsFights } from './_boss-fight.js';
import { settleCatacombsMobFight } from './_mob-fight.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import { CATACOMBS_RUN_ID } from '../../shared/catacombs.js';

/**
 * The caller's run: where every member stands and what the party has seen.
 * A run past its 30 minutes is closed here and reported once as settled.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'catacombs-state', 120, 60_000, slug)) return;
        // With no run in progress, `runId` names the one the browser was last in, so it can show how that run ended.
        const last = String(input.runId ?? '');
        const runId = await kv.get<string>(catacombsActiveKey(slug)) ?? (CATACOMBS_RUN_ID.test(last) ? last : null);
        let run = runId ? await loadCatacombsRun(runId) : null;
        if (!run || !catacombsRunHasMember(run, slug)) return res.status(200).json({ run: null });
        if (run.status === 'active' && !catacombsRunLive(run, Date.now())) run = await settleCatacombsRun(run.id, 'time') ?? run;
        // A boss fight that has ended is written back here, so the poll every
        // member already runs is what frees the fighters.
        else if (run.status === 'active') {
            // The caller's own mob fight is settled the same way.
            const bosses = (await settleFinishedCatacombsFights(run)).length > 0;
            const mob = (await settleCatacombsMobFight(run, slug)).outcome;
            if (bosses || (mob !== 'pending' && mob !== 'none')) {
                run = await loadCatacombsRun(run.id) ?? run;
                kickCatacombsPlayers(run.members.map((member) => member.slug).filter((name) => name !== slug), { reason: 'boss', runId: run.id });
            }
            // Owner ruling 2026-12-04 ("Yes, pay early"): with every boss dead the run closes now and pays.
            if (catacombsRunCleared(run)) run = await settleCatacombsRun(run.id, 'cleared') ?? run;
        }
        const view = await catacombsRunView(run, slug);
        // A paid run hands back the save it paid into, so the wallet on screen is the server's.
        const save = view.status === 'settled' && view.you?.paid ? await kv.get<{ character?: unknown; _saveVersion?: number }>(`save:${slug}`) : null;
        return res.status(200).json({ run: view, ...(save?.character ? { character: save.character, _saveVersion: save._saveVersion } : {}) });
    } catch (error) {
        console.error('[catacombs/state]', error);
        return res.status(500).json({ error: 'The Catacombs run could not be read.' });
    }
}
