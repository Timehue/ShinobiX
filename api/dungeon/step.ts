import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { withKvLock } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { isDungeonElement } from '../../shared/elemental-dungeons.js';
import { elementalDungeonFloor, elementalFloorWalkable, type ElementalDungeonFloor } from '../../shared/elemental-dungeon-floor.js';
import { dungeonGuardiansBeaten } from './_proof-state.js';
import { applyDungeonWard, dungeonMapKey, type DungeonMapRow } from './_ward.js';

/**
 * The Elemental Relic Dungeon floor (docs/elemental-relic-dungeons-plan.md,
 * Phase 5): one step per request, checked against the run's floor
 * (shared/elemental-dungeon-floor.ts). The Sanctum's doors stay shut until the
 * run holds both guardian wins.
 *
 * The position lives on its own row, not the save, as Hollow Gate's steps do:
 * a step never rewrites the save. The fights do not read it. Their order is
 * already the run's proofs (guardians before the boss), so the floor is the way
 * between the fights, never a second gate on them.
 */
export type { DungeonMapRow } from './_ward.js';
export { dungeonMapKey } from './_ward.js';

const ROW_TTL_SEC = 6 * 60 * 60;

export function freshDungeonMapRow(token: string, floor: ElementalDungeonFloor): DungeonMapRow {
    return { token, position: floor.spawn, visited: markVisited('', floor, floor.spawn), recent: [] };
}

function markVisited(mask: string, floor: ElementalDungeonFloor, index: number): string {
    const cells = (mask.length === floor.tiles.length ? mask : '0'.repeat(floor.tiles.length)).split('');
    cells[index] = '1';
    return cells.join('');
}

/** Apply one step to the row, or say why it is refused. Pure. */
export function applyDungeonStep(row: DungeonMapRow, floor: ElementalDungeonFloor, step: { requestId: string; from: number; to: number }, sanctumOpen: boolean):
    { ok: true; row: DungeonMapRow } | { ok: false; error: string } {
    if (row.recent.includes(step.requestId)) return { ok: true, row };
    if (step.from !== row.position) return { ok: false, error: 'The step origin is stale.' };
    const fx = step.from % floor.width, fy = Math.floor(step.from / floor.width);
    const tx = step.to % floor.width, ty = Math.floor(step.to / floor.width);
    if (Math.abs(fx - tx) + Math.abs(fy - ty) !== 1) return { ok: false, error: 'Move one tile at a time.' };
    if (!elementalFloorWalkable(floor, step.to, sanctumOpen)) {
        return { ok: false, error: floor.sanctumDoors.includes(step.to) ? 'The Sanctum is sealed until both guardians fall.' : 'The step does not match the dungeon floor.' };
    }
    return { ok: true, row: { ...row, position: step.to, visited: markVisited(row.visited, floor, step.to), recent: [...row.recent, step.requestId].slice(-32) } };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const runToken = String(body.runToken ?? '').slice(0, 64);
        const resume = body.action === 'resume', takeWard = body.action === 'ward';
        const requestId = typeof body.requestId === 'string' && /^[A-Za-z0-9:_-]{8,96}$/.test(body.requestId) ? body.requestId : '';
        const from = Math.floor(Number(body.from)), to = Math.floor(Number(body.to));
        if (!playerName || !runToken || (!resume && !takeWard && (!requestId || !Number.isInteger(from) || !Number.isInteger(to)))) {
            return res.status(400).json({ error: 'Invalid dungeon step.' });
        }
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your dungeon run.' });
        // Click-to-move sends a request per tile, as Hollow Gate's steps do.
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'dungeon-step', 480, 60_000, identity.name))) return;

        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${playerName}`);
        const run = save?.character?.activeDungeonRun as Record<string, unknown> | undefined;
        if (!run || run.token !== runToken || !isDungeonElement(run.element)) return res.status(409).json({ error: 'That dungeon run has ended.' });
        const sanctumOpen = dungeonGuardiansBeaten(run);
        const floor = elementalDungeonFloor(runToken);
        const key = dungeonMapKey(playerName);
        const result = await withKvLock(key, async () => {
            const stored = await kv.get<DungeonMapRow>(key);
            const row = stored?.token === runToken ? stored : freshDungeonMapRow(runToken, floor);
            if (resume) return { status: 200, row };
            const applied = takeWard ? applyDungeonWard(row, floor) : applyDungeonStep(row, floor, { requestId, from, to }, sanctumOpen);
            if (!applied.ok) return { status: 409, row, error: applied.error };
            if (applied.row !== row) await kv.set(key, applied.row, { ex: ROW_TTL_SEC });
            return { status: 200, row: applied.row };
        }, { failClosed: true, ttlSec: 10 });
        return res.status(result.status).json({
            ...(result.error ? { error: result.error } : { ok: true }),
            position: result.row.position, visited: result.row.visited, sanctumOpen, ward: result.row.ward === true,
        });
    } catch (error) {
        console.error('[dungeon/step]', error);
        return res.status(500).json({ error: 'The dungeon step could not be checked.' });
    }
}
