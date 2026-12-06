/*
 * The clan jutsu (Clan Objectives Phase 3, docs/clan-objectives-plan.md).
 *
 * Won from the "Recover a Forbidden Scroll" objective. Each member who wears
 * the scroll in their Scroll slot gets 5 casts in PvE party fights (Battle
 * Towers, Clan Boss, World Boss, clan finales); the scroll ends after 4 weeks
 * or when the casts run out, whichever comes first, and a new win refills it
 * (CLAN_SCROLL_USES below). It never enters 1v1 PvP or Tower PvP: it is
 * added after sealing, at the party call sites only (api/clan/_clan-jutsu.ts).
 *
 * It uses the Legacy signature format: 60 AP, cooldown 10, two tags. Its power
 * grows by 10% for each other clanmate in the same fight, up to +30%.
 */

export const CLAN_JUTSU_ID = 'clan-forbidden-binding-circle';
export const CLAN_JUTSU_DURATION_MS = 28 * 24 * 60 * 60 * 1000;
/**
 * Uses one clan scroll gives each member for one clan win (owner ruling
 * 2026-12-03), for the Forbidden Scroll and the Summoning Contract alike: a use
 * is one cast of the scroll's jutsu, or one spirit call. The scroll ends when
 * its uses run out or its 4 weeks end, whichever comes first; a new win refills it.
 */
export const CLAN_SCROLL_USES = 5;
/** Sealed on a party fighter: uses left of the scroll they wear (api/clan/_clan-scroll-uses.ts). */
export const CLAN_SCROLL_CHARGES_FIELD = 'clanScrollCharges';
export const CLAN_JUTSU_BASE_POWER = 36;
export const CLAN_JUTSU_BONUS_PER_CLANMATE = 0.1;
export const CLAN_JUTSU_MAX_CLANMATE_BONUS = 3;

export const CLAN_JUTSU_DEF = {
    id: CLAN_JUTSU_ID,
    name: 'Forbidden Scroll: Binding Circle',
    type: 'Any',
    element: 'None',
    ap: 60,
    range: 4,
    effectPower: CLAN_JUTSU_BASE_POWER,
    cooldown: 10,
    chakraCost: 250,
    staminaCost: 250,
    target: 'OPPONENT',
    method: 'AOE_BURST',
    battleDescription: 'The clan unrolls the recovered scroll and a binding circle bites into the enemy line.',
    tags: [{ name: 'Increase Damage Taken', percent: 35 }, { name: 'Wound', percent: 30 }],
    bloodlineRank: 'S Rank',
    image: '/chronicle/cards/chronicle-sealing-circle-painted-v2-512.webp',
    clanJutsu: true,
} as const;

/** Power multiplier for a fighter with `clanmates` OTHER members of their clan in the fight. */
export function clanJutsuPowerMultiplier(clanmates: number): number {
    const n = Math.max(0, Math.min(CLAN_JUTSU_MAX_CLANMATE_BONUS, Math.floor(Number(clanmates) || 0)));
    return 1 + n * CLAN_JUTSU_BONUS_PER_CLANMATE;
}

export type ClanJutsuGrant = { grantedAt: number; until: number };
