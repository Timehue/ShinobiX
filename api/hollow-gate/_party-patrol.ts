import { kv, type KvCasOp } from '../_storage.js';
import { readKvProjection } from '../_storage-projection.js';
import type { RelayRoom } from '../dungeon/_seal-relay.js';
import { hollowGateRunKey, type HollowGateRunToken } from './_run-token.js';
import { hollowGatePhysicalBoard } from './_floor-features.js';
import { hollowGateWanderersForRun } from './_wanderers.js';
import { advanceHollowGateWanderers, hollowGateWandererDistance, type HollowGateWanderer } from '../../shared/hollow-gate-wanderers.js';
import { appendExpeditionStep } from '../../shared/expedition-path.js';

type Patrol = { seed: string; turn: number; roster: HollowGateWanderer[] };
const roomKey = (code: string) => 'seal-relay:v1:' + code;

async function patrolContext(run: HollowGateRunToken, token: string, supplied?: RelayRoom) {
    const code = run.patrolRoom;
    if (!code || run.variantId || !run.paidRelay) return;
    const floor = run.currentFloor ?? 1;
    const manifest = run.floorManifests?.[String(floor)];
    const local = hollowGateWanderersForRun(run);
    if (!manifest || !local?.length) return;
    const room = supplied ?? await kv.get<RelayRoom>(roomKey(code));
    if (!room || room.activity !== 'hollow' || room.expires <= Date.now()) return;
    const seats = room.members.filter(m => m.trail);
    if (seats.length < 2 || !seats.some(m => m.name === run.playerName && m.token === token)) return;
    const key = 'hg-patrol:v1:' + code + ':' + room.expires + ':' + floor;
    const prev = await kv.get<Patrol>(key);
    const board = hollowGatePhysicalBoard(run, manifest);
    // A legacy floor may use different collision or spawn points. Don't put
    // a hunter inside a wall or give a guest a new encounter from another run.
    if (prev && (prev.seed !== run.seed || prev.roster.length !== local.length ||
        prev.roster.some((n, i) => n.nodeId !== local[i]?.nodeId || n.role !== local[i]?.role || n.pursuit !== local[i]?.pursuit ||
            n.sluices?.wheels.join() !== local[i]?.sluices?.wheels.join() ||
            n.device?.region !== local[i]?.device?.region || n.device?.sites.join() !== local[i]?.device?.sites.join() ||
            board.walkable[n.tile] !== '1'))) return;
    return { key, code, prev, room, board, local, peers: seats.filter(m => m.name !== run.playerName) };
}

function personalize(roster: HollowGateWanderer[], local: HollowGateWanderer[]): HollowGateWanderer[] {
    return roster.map((npc, i) => ({ ...npc, village: local[i]!.village, spent: local[i]!.spent }));
}

export async function readPatrol(run: HollowGateRunToken, token: string, room?: RelayRoom) {
    const ctx = await patrolContext(run, token, room);
    return ctx?.prev ? personalize(ctx.prev.roster, ctx.local) : undefined;
}

// A step commits both the next patrol and the mover's run, or neither.
// Other players' saves, gifts, forced encounters and clocks are never written.
export async function planPatrol(run: HollowGateRunToken, token: string, to: { x: number; y: number }) {
    const ctx = await patrolContext(run, token);
    if (!ctx) return;
    const { key, code, prev, room, board, local, peers } = ctx;
    const others = await readKvProjection(kv, peers.map(m => hollowGateRunKey(m.name, m.token)), {
        seed: ['seed'], floor: ['currentFloor'], position: ['position'], active: ['activeEncounter', 'nodeId'],
        pending: ['pendingAmbush', 'nodeId'], code: ['patrolRoom'],
    });
    const roster = (prev?.roster ?? local).map(n => ({ ...n, spent: false, path: prev ? n.path : undefined }));
    // The chimes measure a change in the mover's own bearing. Diver B
    // walking east after A walks north cannot spend a shared quiet turn.
    if (roster[0]?.device?.region === 'sound') {
        roster[0].device = { ...roster[0].device, stride: local[0]?.device?.stride };
    }
    const held = new Set<string>();
    for (const [i, peer] of others.entries()) {
        if (!peer || peer.code !== code || peer.seed !== run.seed || peer.floor !== board.floor) continue;
        const pos = peer.position as { x: number; y: number } | undefined;
        for (const npc of roster) {
            if (peer.active === npc.nodeId || peer.pending === npc.nodeId ||
                (pos && Date.now() - peers[i]!.seen < 60_000 &&
                    hollowGateWandererDistance(npc.tile, pos.y * board.width + pos.x, board.width) <= 1)) held.add(npc.nodeId);
        }
    }
    const turn = (prev?.turn ?? local[0]?.device?.turn ?? run.stepVersion ?? 0) + 1;
    const patrolAt = Math.max(Date.now(), (roster[0]?.patrolAt ?? 0) + 1);
    const moved = advanceHollowGateWanderers(board, roster, to, turn, run.withdrawnEncounterIds, run.position, held)
        .map((npc, i) => {
            const from = roster[i]!.tile;
            return { ...npc, patrolAt, path: from === npc.tile ? npc.path
                : appendExpeditionStep(npc.path, board.floor, board.width, from, npc.tile) };
        });
    const ops: KvCasOp[] = [
        { op: 'assert', key: roomKey(code), expected: room },
        { op: 'cas', key, expected: prev, value: { seed: run.seed, turn, roster: moved },
            ex: Math.max(1, Math.ceil((room.expires - Date.now()) / 1000)) },
    ];
    return { wanderers: personalize(moved, local), ops };
}
