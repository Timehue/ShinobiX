import type { HollowGateCombatDirective, HollowGateCombatDirectorInput } from './hollow-gate-combat-director.js';
import type { RiftId } from './rift-guardians.js';

// Each introduction names the same technique as the first arena cue.
export const riftTechniques = {
    'rift-legacy-echo': ['First Imprint', 'Missing Stroke', 'Witness Mark'],
    'rift-hollow-stalker': ['Fixed Gaze', 'Split Sight', 'Three Sightlines'],
    'rift-beast-warren': ['Collar Call', 'Den Circle', 'Run Free'],
    'rift-engine-echo': ['Intake', 'Ratchet', 'Pressure Release'],
    'rift-hollow-name': ['Opening Form', 'Second Shadow', 'Unfinished Kata'],
    'rift-mirror-shard': ['Borrowed Face', 'Second Pane', 'Cracked Reflection'],
    'rift-gate-heir': ['Divided Court', 'Crossed Drains', 'Fourfold Overflow'],
} as const satisfies Record<RiftId, readonly [string, string, string]>;

// q, r and s describe the three straight lines through a hex in the combat grid.
function hex(tile: number, width: number) {
    const x = tile % width, y = Math.floor(tile / width);
    const r = y - Math.floor(x / 2);
    return { x, y, r, s: x + r };
}

/** The server records both positions at the decision boundary. Subsequent
 * movement can escape a marked row without moving the row along with it. */
export function riftArena(id: RiftId, input: HollowGateCombatDirectorInput, base: HollowGateCombatDirective): HollowGateCombatDirective {
    const { phase } = base;
    const width = Math.max(3, Math.floor(input.gridWidth ?? 12)), height = Math.max(3, Math.floor(input.gridHeight ?? 10));
    const turn = Math.max(1, Math.floor(Number(input.turn) || 1));
    const period = 4 - phase;
    const pulse = Math.floor(turn / period);
    const actor = hex(input.playerPos, width);
    const guard = hex(input.enemyPos, width);
    const mirror = width - 1 - actor.x;
    const phaseName = riftTechniques[id][phase - 1]!;
    const safeTiles: number[] = [], hazardTiles: number[] = [];
    const active = base.hazardDamagePct > 0;

    let title: string;
    let marked: (p: ReturnType<typeof hex>) => boolean;
    switch (id) {
        case 'rift-legacy-echo':
            title = phase === 1 ? 'Chalk traces your last footprint' : phase === 2 ? 'A stroke crosses your starting row' : 'The witness traces your diagonal';
            marked = p => phase === 1 ? p.x === actor.x && p.y === actor.y : phase === 2 ? p.y === actor.y : p.r === actor.r;
            break;
        case 'rift-hollow-stalker':
            title = phase === 1 ? 'The Stalker watches its column' : phase === 2 ? 'The Stalker watches both diagonals' : 'All three sightlines are open';
            marked = p => (phase !== 2 && p.x === guard.x) || (phase !== 1 && (p.r === guard.r || p.s === guard.s));
            break;
        case 'rift-beast-warren':
            title = phase === 1 ? 'A call circles the den' : phase === 2 ? 'The den rings trade places' : 'The pack closes in on alternate rings';
            marked = p => {
                const range = Math.max(Math.abs(p.x - guard.x), Math.abs(p.r - guard.r), Math.abs(p.s - guard.s));
                return (range + pulse) % (phase === 1 ? 3 : 2) === 0;
            };
            break;
        case 'rift-engine-echo':
            title = phase === 1 ? 'The intake skips two channels' : phase === 2 ? 'The ratchet shifts one column' : 'The drain vents across alternate rows';
            marked = p => phase === 3 ? (p.y + turn) % 2 === 0 : (p.x + pulse) % (phase === 1 ? 3 : 2) === 0;
            break;
        case 'rift-hollow-name':
            title = phase === 1 ? 'A single stance cuts the floor' : phase === 2 ? 'The second form cuts back across it' : 'The dance reverses its diagonal';
            marked = p => ((phase === 1 || phase === 3 && pulse % 2 ? p.r : p.s) + pulse) % (phase === 1 ? 3 : 2) === 0;
            break;
        case 'rift-mirror-shard':
            title = phase === 1 ? 'The glass copies your column across the room' : phase === 2 ? 'Another pane reflects your row' : 'The glass strikes both you and your reflection';
            marked = p => p.x === mirror || (phase === 2 && p.y === height - 1 - actor.y) || (phase === 3 && p.x === actor.x);
            break;
        case 'rift-gate-heir':
            title = phase === 1 ? 'Every fourth drain opens' : phase === 2 ? 'Pressure travels down both banks' : 'The four drains overflow in turn';
            marked = p => {
                if (phase === 1) return p.x % 2 + (p.y % 2) * 2 === pulse % 4;
                if (phase === 2) return (p.x + p.y + pulse) % 2 === 0;
                return ([p.x, p.r, p.y, p.s][turn % 4]! + Math.floor(turn / 4)) % 2 === 0;
            };
            break;
    }
    if (active) for (let i = 0; i < width * height; i++) {
        (marked(hex(i, width)) ? hazardTiles : safeTiles).push(i);
    }
    return { ...base, floor: Number(input.floor), phaseName, title, signature: phaseName, hazardTiles, safeTiles,
        instruction: active ? 'End your turn on a marked safe hex.' : period - turn % period === 1 ? 'Pulse next round. Leave an escape route.' : 'Two rounds until the pulse.' };
}
