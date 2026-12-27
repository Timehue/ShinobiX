/** Order matches the pairs of rows in the painter's pose guide. */
export const MODEL_WEAPONS = ['sword', 'spear', 'axe', 'staff', 'daggers', 'fan'] as const;
export type ModelWeapon = typeof MODEL_WEAPONS[number];
export const MODEL_MEDALLIONS = {
    sword: { id: 'sword-medallion', name: 'Sword', strike: 'a sweeping cut' },
    spear: { id: 'spear-medallion', name: 'Spear', strike: 'a straight thrust' },
    axe: { id: 'axe-medallion', name: 'Axe', strike: 'an overhead chop' },
    staff: { id: 'staff-medallion', name: 'Staff', strike: 'a two-handed sweep' },
    daggers: { id: 'twin-daggers-medallion', name: 'Twin Daggers', strike: 'two crossing cuts' },
    fan: { id: 'war-fan-medallion', name: 'War Fan', strike: 'a wide fan strike' },
} as const;
export type ModelMedallionId = typeof MODEL_MEDALLIONS[ModelWeapon]['id'];

export function isModelWeapon(value: unknown): value is ModelWeapon {
    return typeof value === 'string' && Object.hasOwn(MODEL_MEDALLIONS, value);
}

export function medallionWeapon(itemId: unknown) {
    return MODEL_WEAPONS.find(weapon => MODEL_MEDALLIONS[weapon].id === itemId);
}

export function medallionName(itemId: unknown) {
    const weapon = medallionWeapon(itemId);
    return weapon && MODEL_MEDALLIONS[weapon].name + ' Medallion';
}

/** Bonus roll per completed event, independent of the existing reward tables. */
export const MEDALLION_CHANCE = { dungeon: 0.10, weekly: 0.20, world: 0.20 } as const;
