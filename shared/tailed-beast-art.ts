/*
 * The tailed beasts' ids and painted art paths, without the catalog's names,
 * lore and fight numbers (shared/tailed-beasts.ts), so the client art lookups
 * stay small. shared/tailed-beasts.ts builds on these, and its test pins the
 * two lists together.
 */
export const TAILED_BEAST_IDS = [
    'ashmane-stag', 'thornhide-boar', 'mirewing-heron', 'galeblade-mantis', 'rimehorn-ram',
    'gloomcoil-serpent', 'thunderveil-owl', 'ironpelt-bear', 'eclipse-wolf',
] as const;

export type TailedBeastId = typeof TAILED_BEAST_IDS[number];

export function isTailedBeastId(id: string | null | undefined): id is TailedBeastId {
    return !!id && (TAILED_BEAST_IDS as readonly string[]).includes(id);
}

/** The art each beast needs (docs/tailed-beasts-art-brief.md). */
export function tailedBeastArtFor(id: string) {
    return {
        portrait: `/portraits/towers/beasts/${id}.webp`,
        sprite: `/combat-actors/beasts/${id}-idle.webp`,
        ragePortrait: `/portraits/towers/beasts/${id}-rage.webp`,
        rageSprite: `/combat-actors/beasts/${id}-rage-idle.webp`,
    };
}
