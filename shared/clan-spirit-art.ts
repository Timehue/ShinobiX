/*
 * The clan spirits' painted art (docs/clan-spirits-art-brief.md), kept apart
 * from shared/clan-spirits.ts so the client art lookups stay small.
 *
 * The owner ruled the four spirits are painted fresh (2026-12-03), and new art
 * is reviewed by the owner before it ships. Until that art lands,
 * CLAN_SPIRIT_ART_PAINTED is false: the Summoning Contract stays locked on the
 * objective board, so no clan can win spirits that would fight without bodies.
 * The change that adds the art flips it to true; a test then fails if any file
 * named here is missing from shinobij.client/public.
 */
// Painted by Codex and approved by the owner on 2026-12-03 (all four spirits and the contract scroll).
export const CLAN_SPIRIT_ART_PAINTED: boolean = true;

/** The Summoning Contract scroll as it shows in the inventory's Scroll slot. */
export const CLAN_SPIRIT_SCROLL_IMAGE = '/portraits/spirits/summoning-contract.webp';

export function clanSpiritArtFor(id: string) {
    return {
        portrait: `/portraits/spirits/${id}.webp`,
        sprite: `/combat-actors/spirits/${id}-idle.webp`,
        summon: `/combat-actors/spirits/${id}-summon.webp`,
    };
}
