import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { kickCatacombsPlayers, pushCatacombsStep } from '../_realtime/notify.js';
import { engageCatacombsMob } from './_mob-fight.js';
import { CATACOMBS_REQUEST_ID, CATACOMBS_RUN_ID } from '../../shared/catacombs.js';
import { catacombsCaller } from './_http.js';
import { catacombsRunHasMember, openCatacombsChest, stepCatacombsMember, takeCatacombsStairs, type CatacombsMoveResult } from './_run.js';
import { loadLiveCatacombsRun } from './_settle.js';

const coord = (value: unknown): number => Math.floor(Number(value));

/**
 * One move by one member: a step to the next tile, or the stairs they stand
 * on (`stairs: 'down' | 'up'`). It reads the party's row and locks only the
 * member's own; the party's row is locked and written only when the move
 * changes what a mob is doing or opens a chest. Each accepted move is shown to
 * the party room.
 *
 * The reply adds `chest: { key, points }` when this move opened a chest for
 * the caller, and `healed: true` when it put them on a Keeper who restored them.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['POST']);
        if (!caller) return;
        const { slug, input } = caller;
        const runId = String(input.runId ?? '');
        const requestId = String(input.requestId ?? '');
        const stairs = input.stairs === 'down' || input.stairs === 'up' ? input.stairs : null;
        if (!CATACOMBS_RUN_ID.test(runId) || !CATACOMBS_REQUEST_ID.test(requestId)) {
            return res.status(400).json({ error: 'Invalid Catacombs step.', errorCode: 'invalid-step' });
        }
        // Held keys and click-to-move send up to 300 steps a minute (Hollow Gate's limit).
        if (!caller.admin && !(await enforceRateLimitKv(req, res, 'catacombs-step', 480, 60_000, slug))) return;

        const run = await loadLiveCatacombsRun(runId);
        if (!run || !catacombsRunHasMember(run, slug)) {
            return res.status(409).json({ error: 'That Catacombs run is over.', errorCode: 'run-ended' });
        }
        let result: CatacombsMoveResult;
        if (stairs) {
            result = await takeCatacombsStairs(run, slug, { requestId, direction: stairs });
        } else {
            const from = { x: coord(input.fromX), y: coord(input.fromY) };
            const to = { x: coord(input.toX), y: coord(input.toY) };
            if (![from.x, from.y, to.x, to.y].every(Number.isInteger)) {
                return res.status(400).json({ error: 'Invalid Catacombs step.', errorCode: 'invalid-step' });
            }
            result = await stepCatacombsMember(run, slug, { requestId, floor: coord(input.floor), from, to });
        }
        const member = result.member;
        const position = member ? { floor: member.floor, x: member.x, y: member.y, stepVersion: member.stepVersion } : undefined;
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code, position });
        if (!result.replayed) pushCatacombsStep({ runId, slug, floor: result.member.floor, x: result.member.x, y: result.member.y });
        // A chest under the member opens for whoever reached it first. A replayed step asks again, so a
        // chest whose points were not written the first time is paid now. A failure here leaves the
        // step standing: the chest stays shut and opens the next time somebody steps on it.
        const chest = await openCatacombsChest(run, result.member).catch((error) => { console.error('[catacombs/step] chest', error); return null; });
        // A step that ends beside a roaming mob is caught by it: the member is held until that fight is settled.
        // A mob that shares the room sets off after them. `mobs` tells the browser to read the run again.
        const met = result.replayed ? { mobId: result.member.mobId ?? null, changed: false }
            : await engageCatacombsMob(run, slug, null).catch(() => ({ mobId: null, changed: false }));
        if (met.changed || chest) kickCatacombsPlayers(run.members.map((mate) => mate.slug).filter((name) => name !== slug), { reason: 'boss', runId });
        return res.status(200).json({ ok: true, position, endsAt: run.endsAt, ...(met.mobId ? { mobId: met.mobId } : {}), ...(met.changed ? { mobs: true } : {}),
            ...(chest ? { chest } : {}), ...(result.healed ? { healed: true } : {}) });
    } catch (error) {
        console.error('[catacombs/step]', error);
        return res.status(500).json({ error: 'The step could not be confirmed.' });
    }
}
