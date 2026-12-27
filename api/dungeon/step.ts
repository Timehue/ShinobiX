import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { withKvLock } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { isDungeonElement } from '../../shared/elemental-dungeons.js';
import { trialLights } from '../../shared/elemental-trial.js';
import { forgePhases, validFurnaceTurns } from '../../shared/fox-furnace.js';
import { shrineRounds, validCrossing } from '../../shared/bell-shrine.js';
import { galeTrials, validAscent } from '../../shared/gale-monastery.js';
import { validVault, vaultTrials } from '../../shared/stone-vault.js';
import { validStorm, stormTrials } from '../../shared/storm-temple.js';
import { sealRelay } from './_seal-relay.js';
import { appendExpeditionStep } from '../../shared/expedition-path.js';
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
const keeperKey = (name: string) => 'expedition-discovery:v1:kiln:' + name;
const heronKey = (name: string) => 'expedition-discovery:v1:heron:' + name;
const abbotKey = (name: string) => 'expedition-discovery:v1:abbot:' + name;
const masonKey = (name: string) => 'expedition-discovery:v1:mason:' + name;
const lynxKey = (name: string) => 'expedition-discovery:v1:lynx:' + name;
const challenges = [
    { action: 'storm', element: 'Lightning', phase: 'stormPhase', room: 'temple', check: validStorm, rounds: stormTrials.length,
        key: lynxKey, error: 'Check your position in the temple and the paths between the drums.' },
    { action: 'vault', element: 'Earth', phase: 'vaultPhase', room: 'vault', check: validVault, rounds: vaultTrials.length,
        key: masonKey, error: 'Check your position in the fortress and the stones on each plate.' },
    { action: 'gale', element: 'Wind', phase: 'galePhase', room: 'monastery', check: validAscent, rounds: galeTrials.length,
        key: abbotKey, error: 'Check the gust order and your position in the monastery.' },
    { action: 'tide', element: 'Water', phase: 'tidePhase', room: 'shrine', check: validCrossing, rounds: shrineRounds,
        key: heronKey, error: 'Check the tide, the bell order and your position in the shrine.' },
    { action: 'furnace', element: 'Fire', phase: 'kilnPhase', room: 'forge', check: validFurnaceTurns, rounds: forgePhases.length,
        key: keeperKey, error: 'The kiln has shifted. Check your position and the current flues.' },
] as const;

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
        const resume = body.action === 'resume', takeWard = body.action === 'ward', trial = body.action === 'trial';
        const requestId = typeof body.requestId === 'string' && /^[A-Za-z0-9:_-]{8,96}$/.test(body.requestId) ? body.requestId : '';
        const from = Math.floor(Number(body.from)), to = Math.floor(Number(body.to));
        const journal = body.action === 'journal';
        const challenge = challenges.find(c => c.action === body.action);
        const inbox = body.action === 'relay' && (body.op === 'invitations' || body.op === 'decline');
        if (!playerName || (!journal && !inbox && !runToken) || (!journal && !challenge && body.action !== 'relay' && !trial && !resume && !takeWard && (!requestId || !Number.isInteger(from) || !Number.isInteger(to)))) {
            return res.status(400).json({ error: 'Invalid dungeon step.' });
        }
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your dungeon run.' });
        if (body.action === 'relay') {
            if (!await enforceRateLimitKv(req, res, 'seal-relay', 90, 60_000, playerName)) return;
            const result = await sealRelay(playerName, runToken, body);
            return res.status('error' in result ? 409 : 200).json(result);
        }
        // Click-to-move sends a request per tile, as Hollow Gate's steps do.
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'dungeon-step', 480, 60_000, identity.name))) return;

        if (journal) {
            const [keeper, heron, abbot, mason, lynx] = await Promise.all([keeperKey, heronKey, abbotKey, masonKey, lynxKey].map(key => kv.get(key(playerName))));
            return res.status(200).json({ keeper: keeper === true, heron: heron === true, abbot: abbot === true, mason: mason === true, lynx: lynx === true });
        }
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${playerName}`);
        const run = save?.character?.activeDungeonRun as Record<string, unknown> | undefined;
        if (!run || run.token !== runToken || !isDungeonElement(run.element)) return res.status(409).json({ error: 'That dungeon run has ended.' });
        const sanctumOpen = dungeonGuardiansBeaten(run);
        const floorVersion = run.floorVersion === 2 ? 2 : 1;
        const pattern = typeof run.partyPattern === 'number' ? run.partyPattern : undefined;
        const element = run.element;
        const key = dungeonMapKey(playerName);
        const result = await withKvLock(key, async () => {
            const stored = await kv.get<DungeonMapRow>(key);
            const active = stored?.token === runToken ? stored : undefined;
            const floor = elementalDungeonFloor(runToken, floorVersion, active?.shortcut === true, pattern,
                element === 'Lightning' && active?.stormPhase ? 'temple' :
                element === 'Earth' && active?.vaultPhase ? 'vault' :
                element === 'Wind' && active?.galePhase ? 'monastery' :
                element === 'Water' && active?.tidePhase ? 'shrine' : element === 'Fire' && !!active?.kilnPhase);
            const row = stored?.token === runToken ? stored : freshDungeonMapRow(runToken, floor);
            if (resume) return { status: 200, row };
            if (challenge) {
                const phase = row[challenge.phase] ?? 0;
                const room = phase ? floor[challenge.room] : floor.rooms.gate;
                if (element !== challenge.element || floorVersion !== 2 || !room || room.id !== floor.tiles[row.position]?.roomId
                    || phase !== body.phase || !challenge.check(runToken, phase, body.turns)) {
                    return { status: 409, row, error: challenge.error };
                }
                const next = { ...row, shortcut: true, [challenge.phase]: phase + 1 };
                // Idempotent collectible. A failed map write can safely retry this round.
                if (phase + 1 === challenge.rounds) await kv.set(challenge.key(playerName), true);
                await kv.set(key, next, { ex: ROW_TTL_SEC });
                return { status: 200, row: next };
            }
            if (trial) {
                if (row.shortcut) return { status: 200, row };
                if (floorVersion !== 2 || floor.tiles[row.position]?.roomId !== floor.rooms.gate.id
                    || !Number.isInteger(body.levers) || body.levers < 0 || body.levers > 31
                    || trialLights(runToken, element, body.levers) !== 31) {
                    return { status: 409, row, error: 'Align all five seals in the Gate hall.' };
                }
                const opened = { ...row, shortcut: true };
                await kv.set(key, opened, { ex: ROW_TTL_SEC });
                return { status: 200, row: opened };
            }
            const applied = takeWard ? applyDungeonWard(row, floor) : applyDungeonStep(row, floor, { requestId, from, to }, sanctumOpen);
            if (!applied.ok) return { status: 409, row, error: applied.error };
            if (run.entry === 'key' && floorVersion === 2 && applied.row.position !== row.position) {
                applied.row.partyPath = appendExpeditionStep(row.partyPath, 1, floor.width, row.position, applied.row.position);
            }
            if (applied.row !== row) await kv.set(key, applied.row, { ex: ROW_TTL_SEC });
            return { status: 200, row: applied.row };
        }, { failClosed: true, ttlSec: 10 });
        return res.status(result.status).json({
            ...(result.error ? { error: result.error } : { ok: true }),
            position: result.row.position, visited: result.row.visited, sanctumOpen, ward: result.row.ward === true,
            floorVersion, pattern, shortcut: result.row.shortcut === true, kilnPhase: result.row.kilnPhase, tidePhase: result.row.tidePhase,
            galePhase: result.row.galePhase, vaultPhase: result.row.vaultPhase, stormPhase: result.row.stormPhase,
        });
    } catch (error) {
        console.error('[dungeon/step]', error);
        return res.status(500).json({ error: 'The dungeon step could not be checked.' });
    }
}
