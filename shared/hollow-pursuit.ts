export const pursuitGuides = {
    tide: ['The Drowned Prison', 'Patrols rush on high water. Step on a brass wheel to push them back for four moves. Each wheel works once.'],
    pack: ['Forgotten Kennels', 'A hunter on your scent calls the pack. Break contact around corners before the others close in.'],
    vault: ['Buried Reliquary', 'The keepers defend their posts. Draw one out, then retreat beyond six tiles of its post.'],
    sound: ['Silent Ossuary', 'Turning a corner rattles the bone chimes. Keep a straight course to quiet the hunters.'],
    abyss: ['Abyssal Shrine', 'The hunters close in for three steps, then drift for three. Cross their paths on the ebb.'],
    echo: ['Fading footprints', 'The lost follow your last footfall. Turn down a side passage to leave them behind.'],
    stalker: ['Blind corners', 'The stalker runs when you share a clear sightline. Put stone between you.'],
    nest: ['Brood nests', 'Brood guards sleep until you come within four tiles of their nest. Lure them out before circling back.'],
    engine: ['Ratchet watch', 'The engine drives hunters twice, then locks them in place for two steps.'],
    falseName: ['Stolen names', 'Only the sworn hunter gives chase. Its doubles retreat on approach. All three are dangerous on contact.'],
    mirror: ['Reflected step', 'Every second step, sentries move opposite your stride. Draw them away from narrow crossings.'],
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
