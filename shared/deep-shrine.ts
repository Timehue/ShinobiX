import { isHollowHoundEncounterId, type HollowGateHoundKind } from './hollow-gate-contract.js';
import { placeRouteSites } from './drowned-prison.js';
import { nextPursuitBeat } from './hollow-pursuit.js';

/** Only new standard floors below the prison carry a record. In particular
 * the Heir's final Rift uses an abyss beat without opening a deep stair. */
export type DeepRegion = 'vault' | 'sound' | 'abyss';
export type DeepDevice = {
    region: DeepRegion;
    sites: number[];
    used: number[];
    remaining: number;
    /** Last accepted patrol tick. Shared travel can run ahead of a diver's personal steps. */
    turn?: number;
    stride?: number;
};

export const deepCast = {
    vault: [['coffer-guard', 'Coffer Guard'], ['jade-lion', 'Jade Lion'], ['last-appraiser', 'The Last Appraiser']],
    sound: [['chime-bearer', 'Chime Bearer'], ['bell-moth', 'Bell Moth'], ['hushed-conductor', 'The Hushed Conductor']],
    abyss: [['ink-drifter', 'Ink Drifter'], ['tide-oracle', 'Tide Oracle'], ['starless-abbot', 'The Starless Abbot']],
} as const;

export const deepSignatures = {
    vault: ['Counterweight', 'Split Balance', 'Final Reckoning'],
    sound: ['First Peal', 'Aftertone', 'Broken Measure'],
    abyss: ['Black Current', 'Moonless Undertow', 'The Last Name'],
} as const;

export const deepFigures = Object.values(deepCast).flat();
export const deepArt = (visual: string) => '/underground/' + visual + '-v1.webp';

export function deepFoe(region: DeepRegion, kind: HollowGateHoundKind) {
    const [visual, name] = deepCast[region][kind === 'boss' ? 2 : kind === 'elite' ? 1 : 0];
    return { visual, name: kind === 'ambush' ? 'Ambushing ' + name : name, avatarImage: deepArt(visual) };
}

/** A player can give their own companion any of these names. Only a sealed
 * encounter pet may resolve a regional appearance, including pack letters. */
export function deepDuelArt(id: string, name: string) {
    if (!isHollowHoundEncounterId(id)) return;
    const base = name.replace(/^Ambushing /, '').replace(/ [ABC]$/, '');
    const actor = deepFigures.find(([, label]) => label === base);
    return actor && deepArt(actor[0]);
}

/** A mechanism never competes with a secret, a doorway or the moving
 * fissure across the final hall. Use the physical board after furnishings. */
export function placeDeepSites(board: Parameters<typeof placeRouteSites>[0], occupied: ReadonlySet<number>,
    tiles: ReadonlyArray<{ kind: string; terrain?: string; roomId?: number | null; secret?: boolean }>) {
    const reserved = new Set(occupied);
    const arena = tiles.find(t => t.kind === 'boss')?.roomId;
    tiles.forEach((t, i) => {
        if (t.secret || t.terrain === 'door' || (arena != null && t.roomId === arena)) reserved.add(i);
    });
    return placeRouteSites(board, reserved);
}

/** Advance once per accepted patrol step. Power is counted in the unit the
 * player can control in each region. Arriving at a second site while a ward
 * is active leaves the second one available for a later return. */
export function advanceDevice(previous: DeepDevice, target: number, stride: number, step: number) {
    const { region, used, sites, remaining } = previous;
    const turn = previous.stride !== undefined && previous.stride !== stride;
    const surge = region === 'abyss' && nextPursuitBeat(region, step - 1) === 'Surge';
    const trigger = !remaining && sites.includes(target) && !used.includes(target) && !surge;
    const lure = region === 'vault' && remaining ? used.at(-1) : undefined;
    const hush = region === 'sound' && turn && remaining > 0;
    const still = surge && remaining > 0;
    const device: DeepDevice = {
        region, sites, stride, turn: step,
        used: trigger ? [...used, target] : used,
        remaining: trigger ? (region === 'vault' ? 5 : 3) : remaining - Number(lure != null || hush || still),
    };
    return { device, lure, hush, still };
}
