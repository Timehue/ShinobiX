export const pursuitGuides = {
    tide: ['The Drowned Prison', 'Four low steps, then two high. At high water, hunters in pursuit move every step. A brass wheel pushes them back on contact and for three more steps. Each wheel works once.'],
    pack: ['Forgotten Kennels', 'A hunter on your scent calls the pack. Break contact around corners before the others close in.'],
    vault: ['Buried Reliquary', 'The keepers defend their posts. Draw one out, then retreat beyond six tiles of its post.'],
    sound: ['Silent Ossuary', 'Turning a corner rattles the bone chimes. Keep a straight course to quiet the hunters.'],
    abyss: ['Abyssal Shrine', 'Surge lasts three steps. Hunters close in. During the next three steps of Ebb they drift. Use Ebb to slip past, keeping one tile clear.'],
    echo: ['Fading footprints', 'Hunters aim for the tile you just left. Lead them past a side passage, then turn away from your last footprint.'],
    stalker: ['Blind corners', 'Hunters rush along a clear row or column. Turn a corner or put a wall between you to break their sightline.'],
    nest: ['Brood nests', 'Count four steps from the nest, across and down. Enter that range to draw guards out. Step beyond it to send them home.'],
    engine: ['Ratchet watch', 'Two Advance steps let hunters move. On the two Locked steps they hold still. Cross the corridor while they’re locked, avoiding contact.'],
    falseName: ['Stolen names', 'Watch which hunter follows you. Its doubles move away when they can. Leave a clear tile around all three, even the decoys.'],
    mirror: ['Reflected step', 'On Still, sentries hold position. On Reflect, they try the opposite of your step. Move left to draw them right, unless a wall blocks them.'],
} as const;

export type Pursuit = keyof typeof pursuitGuides;
export function pursuitForFloor(floor: number, variant?: string): Pursuit | undefined {
    if (!variant) return (['tide', 'vault', 'sound', 'abyss'] as const)[Math.floor((floor - 1) / 5)];
    switch (variant) {
        case 'rift-legacy-echo': return 'echo';
        case 'rift-hollow-stalker': return 'stalker';
        case 'rift-beast-warren': return 'nest';
        case 'rift-engine-echo': return 'engine';
        case 'rift-hollow-name': return 'falseName';
        case 'rift-mirror-shard': return 'mirror';
        case 'rift-gate-heir': return (['stalker', 'mirror', 'abyss'] as const)[floor - 1];
    }
}
export function nextPursuitBeat(rule: Pursuit, step: number) {
    if (rule === 'tide') return step % 6 >= 4 ? 'High water' : 'Low water';
    if (rule === 'engine') return step % 4 < 2 ? 'Advance' : 'Locked';
    if (rule === 'abyss') return step % 6 < 3 ? 'Surge' : 'Ebb';
    if (rule === 'mirror') return step % 2 ? 'Reflect' : 'Still';
    return '';
}

// A teammate can advance the patrol while this player stands still.
// Send the same clock used for movement so either player can plan ahead.
export function pursuitTiming(rule: Pursuit, step: number) {
    const beat = nextPursuitBeat(rule, step);
    return beat ? { beat, beatStep: step } : { beat };
}
