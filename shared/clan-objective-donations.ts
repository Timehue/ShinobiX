/** Which gathered materials a clan objective takes, and their points. Kept apart
 *  from shared/clan-objectives.ts so the client card imports only this. */
export const COMMON_DONATION_IDS = ['gather-field-herb', 'gather-binding-fiber', 'gather-iron-sand', 'gather-river-fish'] as const;
export const RARE_DONATION_IDS = ['gather-rime-crystal', 'gather-ember-ore', 'gather-stormglass-shard'] as const;
export const MAX_DONATION_PER_ACTION = 40;

/** Points a donation of `count` items is worth: common 1 per 2, rare 5 each. */
export function donationPoints(itemId: string, count: number): number {
    const n = Math.max(0, Math.floor(count));
    if ((COMMON_DONATION_IDS as readonly string[]).includes(itemId)) return Math.floor(n / 2);
    if ((RARE_DONATION_IDS as readonly string[]).includes(itemId)) return n * 5;
    return 0;
}
export function isObjectiveDonationItem(itemId: string): boolean {
    return (COMMON_DONATION_IDS as readonly string[]).includes(itemId) || (RARE_DONATION_IDS as readonly string[]).includes(itemId);
}
