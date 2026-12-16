import { elementalDungeonFloor } from './elemental-dungeon-floor.js';

export const COMPACT_CLANS = ['caldera', 'iron', 'census'] as const;
export type CompactClan = typeof COMPACT_CLANS[number];
export type CompactHideout = {
    title: string; faction: string; existingClan: string; commander: string; commanderId: string; portrait: string;
    operative: string; patrol: string; contactSector: number; contact: string; crossing: string;
    sector: number; location: string; pattern: number; shortcut: boolean; seed: string;
    frontName: string; serviceName: string; watchName: string; bellName: string;
    watchLine: string; bellLine: string; confrontation: string; backdrop: string;
};
export const COMPACT_HIDEOUTS: Readonly<Record<CompactClan, CompactHideout>> = {
    caldera: {
        title: 'War Compound', faction: 'Caldera Oath', existingClan: 'Ashen Fang',
        commander: 'Kuroto', commanderId: 'kuroto', portrait: '/npc-portraits/kuroto.avif',
        operative: 'Kat', patrol: 'Sly', contactSector: 59, contact: 'Northroad Saddle · the split-flame toll post',
        crossing: 'At the watch, give two low taps or face the patrol. Cutting the cord in the other hall also opens the inner gate.',
        sector: 58, location: 'Cinder Foothills', pattern: 2, shortcut: true, seed: 'compact-war-compound-v1',
        frontName: 'Front gate', serviceName: 'Service stair', watchName: 'Watch signal', bellName: 'Alarm cord',
        watchLine: 'Two taps draw the watch away. You can pass without raising the alarm.',
        bellLine: 'You cut the alarm cord. The guards lose their signal.',
        confrontation: '“People eat because I keep the road open.” Kuroto plants his feet by the furnace. “Stand too close when the coals turn white and you’ll find out what keeps it open.”',
        backdrop: '/underground/fortress-room-base-v3.webp',
    },
    iron: {
        title: 'Iron Citadel', faction: 'The Iron Seal', existingClan: 'Ember Ward',
        commander: 'Renji', commanderId: 'renji', portrait: '/npc-portraits/renji.avif',
        operative: 'Nozomi', patrol: 'Seiran', contactSector: 61, contact: 'Westfurrow Fields · the last ration bin',
        crossing: 'Take the shift manifest past the watch, face the patrol or unhook the chain. A dropped chain will draw attention.',
        sector: 66, location: 'Emberspine Ridge', pattern: 17, shortcut: false, seed: 'compact-iron-citadel-v1',
        frontName: 'Inspection gate', serviceName: 'Supply conduit', watchName: 'Shift manifest', bellName: 'Chain release',
        watchLine: 'The manifest shows the inspection shift. You pass with a cart on its way out.',
        bellLine: 'You unhook the chain that carries the alarm between the supply halls.',
        confrontation: 'Renji straightens a bar that the last cart bent. “A gate means someone gets through. Ask who would be waiting on the road if I broke mine.” He raises the inner plate. Its join is unarmored.',
        backdrop: '/underground/fortress-corridor-floor-v3.webp',
    },
    census: {
        title: 'Hidden Sanctuary', faction: 'The Census', existingClan: 'Obsidian Veil',
        commander: 'Virath', commanderId: 'virath', portrait: '/npc-portraits/virath.avif',
        operative: 'Roy', patrol: 'Kaien', contactSector: 57, contact: 'Hollow Temple · the back step',
        crossing: 'A steady lantern casts a shadow. Only that signal or defeating the patrol opens the inner door. The other lights are decoys.',
        sector: 64, location: 'Lantern Vigil', pattern: 5, shortcut: true, seed: 'compact-hidden-sanctuary-v1',
        frontName: 'Witness door', serviceName: 'Decoy passage', watchName: 'Steady lantern', bellName: 'Swaying lantern',
        watchLine: 'Two lanterns sway without wind. The steady one marks the living watcher. You leave the decoys looking the other way.',
        bellLine: 'You silence the only bell that casts a shadow. The false alarms no longer carry.',
        confrontation: '“I never touched a ration.” Virath holds two slates at the same angle. Only one casts a shadow. “I did decide who still counted as a person when the next cart arrived.”',
        backdrop: '/underground/fortress-room-base-v3.webp',
    },
};

export function isCompactClan(value: unknown): value is CompactClan {
    return COMPACT_CLANS.some(clan => clan === value);
}
const FLOORS = Object.fromEntries(COMPACT_CLANS.map(clan => {
    const info = COMPACT_HIDEOUTS[clan];
    return [clan, elementalDungeonFloor(info.seed, 2, info.shortcut, info.pattern)];
})) as Record<CompactClan, ReturnType<typeof elementalDungeonFloor>>;
export function compactHideoutFloor(clan: CompactClan = 'caldera') {
    return FLOORS[clan];
}
