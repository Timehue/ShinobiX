import { elementalDungeonFloor } from './elemental-dungeon-floor.js';

export const COMPACT_CLANS = ['caldera', 'iron', 'census'] as const;
export type CompactClan = typeof COMPACT_CLANS[number];
export type CompactHideout = {
    title: string; faction: string; existingClan: string; commander: string; commanderId: string; portrait: string;
    operative: string; patrol: string; contactSector: number; contact: string; crossing: string;
    sector: number; location: string; pattern: number; shortcut: boolean; seed: string;
    frontName: string; serviceName: string; watchName: string; bellName: string;
    watchLine: string; bellLine: string; confrontation: string;
    /** The hideout's own painted floors (art-source/compact-v1): the room shell and the corridor tile. */
    floorArt: { room: string; passage: string };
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
        confrontation: '“If I leave this post, who gets the flour over the pass?” Kuroto plants his feet by the furnace. “You? Then stand here when the coals turn white.”',
        floorArt: { room: '/underground/compact-caldera-room-v1.webp', passage: '/underground/compact-caldera-corridor-v1.webp' },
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
        confrontation: 'Renji straightens a bent gate bar. “I told him that cart was too wide.” He raises the inner plate. The seam is bare when he moves.',
        floorArt: { room: '/underground/compact-iron-room-v1.webp', passage: '/underground/compact-iron-corridor-v1.webp' },
    },
    census: {
        title: 'Hidden Sanctuary', faction: 'The Census', existingClan: 'Obsidian Veil',
        commander: 'Virath', commanderId: 'virath', portrait: '/npc-portraits/virath.avif',
        operative: 'Roy', patrol: 'Kaien', contactSector: 57, contact: 'Hollow Temple · the back step',
        crossing: 'A steady lantern casts a shadow. Only that signal or defeating the patrol opens the inner door. The other lights are decoys.',
        sector: 64, location: 'Lantern Vigil', pattern: 5, shortcut: true, seed: 'compact-hidden-sanctuary-v1',
        frontName: 'Witness door', serviceName: 'Decoy passage', watchName: 'Steady lantern', bellName: 'Swaying lantern',
        watchLine: 'Two lanterns sway without wind. The steady one marks the living watcher. You leave the decoys looking the other way.',
        bellLine: 'You unhook the bell from the swaying lantern. It rocks in silence.',
        confrontation: '“A missing ration? Of course.” Virath holds two slates to the light. Only one casts a shadow. “First I’ll need proof that the family exists.”',
        floorArt: { room: '/underground/compact-census-room-v1.webp', passage: '/underground/compact-census-corridor-v1.webp' },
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
