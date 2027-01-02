/**
 * The face of every fighter the missions and world events send at a player, by the
 * fight id the server seals (api/missions/_world-ai-fight.ts). Display only.
 * The first prefix that fits wins, so the narrower ones come first.
 */
const FACES: ReadonlyArray<readonly [string, string]> = [
    ['merchant-guard-', 'caravan-guard'], ['merchant-', 'pve/bandit'],
    ['weekly-op-boss-', 'weekly-captain'], ['weekly-op-', 'pve/bruiser'],
    ['holdout-boss-', 'holdout-chief'], ['holdout-sentry-', 'cellar-sentry'], ['holdout-lookout-', 'pve/skirmisher'], ['holdout-', 'pve/bruiser'],
    ['messenger-guard-', 'messenger-guard'], ['messenger-', 'pve/bruiser'],
    ['infiltration-', 'cellar-sentry'], ['manhunt-', 'manhunt-deserter'],
    ['smuggler-patrol-', 'wanderer-patrol'], ['smuggler-', 'pve/bandit'],
    ['master-', 'wandering-master'],
];

/** Undefined for any fight that is not one of these modes. A master's id does not say which of the three he is, so his name does. */
export function worldModePortrait(id: string, name = ''): string | undefined {
    const face = FACES.find(([prefix]) => id.startsWith('world-' + prefix))?.[1];
    const master = face === 'wandering-master' && /^(?:Rokuro|Toma)\b/.exec(name)?.[0];
    return face && `/portraits/${face}${master ? '-' + master.toLowerCase() : ''}.webp`;
}
