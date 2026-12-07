/**
 * Who a stronghold patrol is. Each patrol borrows a story AI profile for its
 * stats and techniques, but it is a stronghold guard, not that story fight.
 * Without its own look the client drew the profile's story body: the
 * Sealkeeper fought as the Frost Seal Guardian, an ice construct, under a
 * human portrait. Each guard therefore names one ordinary shinobi role, whose
 * portrait (`/portraits/pve/<role>.webp`) and battle sprite are a matched pair.
 * Presentation only: the profile, and so every number, is unchanged.
 */
export const STRONGHOLD_PATROL_PROFILES = [
    'story-ai-ashen-leaf-village-15',
    'story-ai-stormveil-village-15',
    'story-ai-frostfang-village-25',
] as const;

const GUARDS = [
    { name: 'Stronghold Sentry', role: 'defender' },
    { name: 'Stronghold Skirmisher', role: 'skirmisher' },
    { name: 'Stronghold Sealkeeper', role: 'elementalist' },
] as const;

const OBSIDIAN_GUARDS = [
    { name: 'Cinder Sentry', role: 'defender' },
    { name: 'Ash Stalker', role: 'assassin' },
    { name: 'Obsidian Warden', role: 'bruiser' },
] as const;

/** The patrol that a visit's `steps` call up. `steps` reaches 25, 50, 75 … */
export function strongholdPatrol(steps: number, obsidian: boolean) {
    const slot = ((Math.floor(steps / 25) - 1) % 3 + 3) % 3;
    const guard = (obsidian ? OBSIDIAN_GUARDS : GUARDS)[slot]!;
    return {
        profileId: STRONGHOLD_PATROL_PROFILES[slot]!,
        name: guard.name,
        visual: guard.role,
        avatarImage: `/portraits/pve/${guard.role}.webp`,
    };
}
