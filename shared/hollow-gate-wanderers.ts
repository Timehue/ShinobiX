/** Stable identities; only the API advances positions or grants gifts. */
import { nextPursuitBeat, pursuitTiming, type Pursuit } from './hollow-pursuit.js';
import { advanceDevice, type DeepDevice } from './deep-shrine.js';
import { turnSluices, type Sluices } from './drowned-prison.js';
export type HollowGateWandererRole = 'medic' | 'wayfarer' | 'bandit' | 'night-ninja' | 'patrol';
export type HollowGateWanderer = {
    role: HollowGateWandererRole;
    nodeId: string;
    origin: number;
    tile: number;
    previousTile?: number;
    village?: string;
    spent?: boolean;
    hunting?: boolean;
    pursuit?: Pursuit;
    stride?: number;
    beat?: string;
    beatStep?: number;
    /** One shared copy on the first patrol record, even after its gift is spent. */
    sluices?: Sluices;
    device?: DeepDevice;
    lured?: boolean;
    patrolAt?: number;
    path?: import('./expedition-path.js').ExpeditionPath;
};
export type HollowGatePendingEncounter = { nodeId: string; kind: 'battle' | 'ambush' | 'boss' | 'card' };
export const hollowGateWandererFriendly = (npc: HollowGateWanderer) => npc.role === 'medic' || npc.role === 'wayfarer';
export const hollowGateWandererName = (npc: HollowGateWanderer) => ({
    medic: 'Wandering Medic', wayfarer: 'Relic Wayfarer', bandit: 'Cavern Bandit',
    'night-ninja': 'Night Ninja', patrol: `${npc.village?.replace(/ Village$/, '') || 'Rival Village'} Patrol`,
})[npc.role];
export const hollowGateWandererArt = (npc: HollowGateWanderer) => `/underground/wanderer-${npc.role}-v1.webp`;
export const hollowGateWandererOrigin = (npcs: readonly HollowGateWanderer[] | undefined, index: number) =>
    npcs?.some(npc => !hollowGateWandererFriendly(npc) && npc.origin === index) === true;

type Board = { floor: number; width: number; height: number; spawn: { x: number; y: number }; walkable: string; nodes: Record<string, string>; riftSignal?: { tileIndex: number } };
const hash = (value: string) => [...value].reduce((n, ch) => Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
const neighbors = (tile: number, b: Board) => [tile - b.width, tile + 1, tile + b.width, tile - 1]
    .filter(n => n >= 0 && n < b.walkable.length && Math.abs(n % b.width - tile % b.width) + Math.abs(Math.floor(n / b.width) - Math.floor(tile / b.width)) === 1 && b.walkable[n] === '1');
export const hollowGateWandererDistance = (a: number, b: number, width: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));

export function createHollowGateWanderers(board: Board, seed: string, village?: string): HollowGateWanderer[] {
    const spawn = board.spawn.y * board.width + board.spawn.x;
    const rank = (n: number) => hash(`${seed}:${board.floor}:${n}`);
    const battles = Object.keys(board.nodes).map(Number).filter(n => board.nodes[String(n)] === 'battle' && n !== board.riftSignal?.tileIndex && hollowGateWandererDistance(n, spawn, board.width) >= 5).sort((a, b) => rank(a) - rank(b));
    const empty = [...board.walkable].flatMap((v, n) => v === '1' && !board.nodes[String(n)] && hollowGateWandererDistance(n, spawn, board.width) >= 3 ? [n] : []).sort((a, b) => rank(a) - rank(b));
    const villages = ['Moonshadow Village', 'Stormveil Village', 'Ashen Leaf Village', 'Frostfang Village'].filter(v => v !== village);
    const patrolVillage = villages[hash(`${seed}:patrol:${board.floor}`) % villages.length];
    const result: HollowGateWanderer[] = [];
    const add = (role: HollowGateWandererRole, origin: number | undefined) => {
        if (origin == null) return;
        result.push({ role, origin, tile: origin, nodeId: `floor:${board.floor}:tile:${origin}`, ...(role === 'patrol' ? { village: patrolVillage } : {}) });
    };
    add('medic', empty.shift());
    add('wayfarer', empty.find(n => hollowGateWandererDistance(n, result[0]?.tile ?? spawn, board.width) >= 3));
    (['bandit', 'night-ninja', 'patrol'] as const).forEach(role => add(role, battles.shift()));
    return result;
}

/** Step-paced movement, with shortest-path pursuit through actual passages.
 * Other event nodes stay clear so an NPC cannot hide stairs, loot or the boss. */
export function advanceHollowGateWanderers(board: Board, npcs: readonly HollowGateWanderer[], player: { x: number; y: number }, step: number, withdrawn: readonly string[] = [], from?: { x: number; y: number }, held?: ReadonlySet<string>): HollowGateWanderer[] {
    const target = player.y * board.width + player.x;
    const origins = new Set(npcs.filter(n => !hollowGateWandererFriendly(n)).map(n => n.origin));
    const device = npcs[0]?.device;
    const open = (n: number) => n === target || (!device?.sites.includes(n) && (!board.nodes[String(n)] || origins.has(n)));
    const occupied = new Set(npcs.filter(n => !n.spent).map(n => n.tile));
    const last = from ? from.y * board.width + from.x : target;
    const stride = target - last;
    const hunters = npcs.filter(n => !n.spent && !hollowGateWandererFriendly(n) && !withdrawn.includes(`${board.floor}:battle:${n.nodeId}`));
    const caller = hunters.some(n => n.hunting);
    const sworn = hunters.slice().sort((a, b) => hash(a.nodeId) - hash(b.nodeId))[0];
    const clearLine = (tile: number) => {
        const vertical = tile % board.width === target % board.width;
        if (!vertical && Math.floor(tile / board.width) !== Math.floor(target / board.width)) return false;
        const delta = Math.sign(target - tile) * (vertical ? board.width : 1);
        for (let n = tile; n !== target; n += delta) if (board.walkable[n] !== '1') return false;
        return true;
    };
    const water = npcs[0]?.sluices;
    const sluices = water && turnSluices(water, target);
    const flushing = water && (water.current > 0 || water.opened.length !== sluices?.opened.length);
    const effect = device && advanceDevice(device, target, stride, step);
    const moved = npcs.map(npc => {
        if (npc.spent || held?.has(npc.nodeId)) return npc;
        const friendly = hollowGateWandererFriendly(npc);
        const escaped = withdrawn.includes(`${board.floor}:battle:${npc.nodeId}`);
        const rule = friendly ? undefined : npc.pursuit;
        const lure = rule === 'vault' ? effect?.lure : undefined;
        const quiet = (rule === 'sound' && effect?.hush) || (rule === 'abyss' && effect?.still);
        const returning = lure == null && (rule === 'vault' || rule === 'nest') && hollowGateWandererDistance(npc.origin, target, board.width) > (rule === 'nest' ? 4 : 6);
        const goal = lure ?? (returning ? npc.origin : rule === 'echo' ? last : target);
        const queue = [goal], distances = new Map<number, number>([[goal, 0]]);
        for (let i = 0; i < queue.length; i++) {
            const n = queue[i], d = distances.get(n)!;
            if (d >= (rule === 'pack' ? caller ? 12 : 6 : 9)) continue;
            for (const next of neighbors(n, board)) if (open(next) && !distances.has(next)) { distances.set(next, d + 1); queue.push(next); }
        }
        const beat = rule && nextPursuitBeat(rule, step - 1);
        const lastStride = device?.region === 'sound' ? device.stride : npc.stride;
        const rattle = lastStride !== undefined && stride !== lastStride;
        const decoy = rule === 'falseName' && sworn !== npc;
        const swept = rule === 'tide' && flushing && distances.has(npc.tile);
        const lured = lure != null && !escaped && distances.has(npc.tile);
        const hunting = !quiet && !lured && !swept && !friendly && !escaped && !returning && !decoy && distances.has(npc.tile)
            && beat !== 'Ebb' && (rule !== 'sound' || rattle) && (rule !== 'stalker' || clearLine(npc.tile));
        const state = rule ? { ...npc, ...(rule === 'vault' ? { lured } : {}), hunting, stride, ...pursuitTiming(rule, step) } : { ...npc, hunting };
        const pace = friendly ? 4 : lured || swept || (hunting && beat === 'High water') || rule === 'engine' || (hunting && (rule === 'sound' || rule === 'stalker' || rule === 'abyss')) ? 1
            : rule === 'mirror' || npc.role === 'night-ninja' ? 2 : 3;
        // Neighbors pause for conversation; hunters move at a readable cadence.
        if (quiet || (lured && distances.get(npc.tile) === 1) || npc.tile === target || (!swept && !lured && hollowGateWandererDistance(npc.tile, target, board.width) <= 1) || escaped
            || step % pace !== 0 || beat === 'Locked' || (returning && npc.origin === npc.tile)) return state;
        const candidates = neighbors(npc.tile, board).filter(n => open(n) && n !== target && !occupied.has(n) && !sluices?.wheels.includes(n)
            && (!lured || (distances.get(n) ?? Infinity) < distances.get(npc.tile)!)
            && (!swept || (distances.get(n) ?? 99) > distances.get(npc.tile)!));
        candidates.sort((a, b) => hunting || lured || returning || decoy || swept ? (decoy || swept ? -1 : 1) * ((distances.get(a) ?? 99) - (distances.get(b) ?? 99))
            : Number(a === npc.previousTile) - Number(b === npc.previousTile) || hash(`${npc.nodeId}:${step}:${a}`) - hash(`${npc.nodeId}:${step}:${b}`));
        const tile = rule === 'mirror' ? candidates.find(t => t === npc.tile - stride) ?? npc.tile : candidates[0] ?? npc.tile;
        occupied.delete(npc.tile); occupied.add(tile);
        return { ...state, tile, previousTile: npc.tile };
    });
    if (sluices && moved[0]) moved[0] = { ...moved[0], sluices, ...pursuitTiming('tide', step) };
    if (effect && moved[0]) moved[0] = { ...moved[0], device: effect.device, ...pursuitTiming(effect.device.region, step) };
    return moved;
}
