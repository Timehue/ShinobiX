/*
 * The nine tailed beasts (docs/clan-objectives-plan.md, Phase 4; owner ruling
 * 2026-12-02: nine distinct beasts, one to nine tails, each with its own painted
 * art). They are Clan Bosses: in a beast week every clan fights the beast its
 * hall can face, and the Seal a Tailed Beast objective's finale is a sealing
 * fight against it.
 *
 * Art paths name the files the Codex brief asks for
 * (docs/tailed-beasts-art-brief.md). The art is painted (Codex, 2026-12-02),
 * so the floors, enemy templates, rage forms and weekly rotation are registered.
 *
 * The fight numbers are provisional, to be tuned after release (ruling D4).
 */

import { tailedBeastArtFor } from './tailed-beast-art.js';

export type TailedBeastMechanic = 'enrage' | 'summon' | 'regen' | 'bulwark';
export type TailedBeastStrikeKind = 'slam' | 'nova' | 'volley';

export type TailedBeastDef = {
    tails: number;
    id: string;
    name: string;
    /** what the beast is, in a few words */
    kind: string;
    element: 'Fire' | 'Earth' | 'Water' | 'Wind' | 'Lightning';
    biome: 'volcano' | 'snow' | 'shadow' | 'central' | 'forest';
    mechanic: TailedBeastMechanic;
    strike: TailedBeastStrikeKind;
    /** the raged form at half health */
    rage: { formName: string; aura: 'storm' | 'flame' | 'steam' | 'moon' | 'obsidian' | 'eclipse' | 'tempest'; strikeName: string; line: string };
};

export const TAILED_BEASTS: readonly TailedBeastDef[] = [
    { tails: 1, id: 'ashmane-stag', name: 'Ashmane the One Tail', kind: 'a one-tailed stag of smouldering ash', element: 'Fire', biome: 'volcano', mechanic: 'enrage', strike: 'slam',
        rage: { formName: 'Ashmane Ablaze', aura: 'flame', strikeName: 'Cinder Stampede', line: 'The forest burned once for me. It will burn again.' } },
    { tails: 2, id: 'thornhide-boar', name: 'Thornhide the Two Tail', kind: 'a two-tailed boar armoured in briar', element: 'Earth', biome: 'forest', mechanic: 'bulwark', strike: 'slam',
        rage: { formName: 'Thornhide Uprooted', aura: 'obsidian', strikeName: 'Briar Charge', line: 'Every root in this ground answers to me.' } },
    { tails: 3, id: 'mirewing-heron', name: 'Mirewing the Three Tail', kind: 'a three-tailed heron of the black marsh', element: 'Water', biome: 'shadow', mechanic: 'summon', strike: 'volley',
        rage: { formName: 'Mirewing Unfurled', aura: 'steam', strikeName: 'Drowning Rain', line: 'The marsh keeps everything it takes. It will keep you.' } },
    { tails: 4, id: 'galeblade-mantis', name: 'Galeblade the Four Tail', kind: 'a four-tailed mantis with wind-honed scythes', element: 'Wind', biome: 'central', mechanic: 'enrage', strike: 'nova',
        rage: { formName: 'Galeblade Whirlwind', aura: 'tempest', strikeName: 'Thousand-Cut Gale', line: 'You are standing inside my reach. You always were.' } },
    { tails: 5, id: 'rimehorn-ram', name: 'Rimehorn the Five Tail', kind: 'a five-tailed ram of glacier ice', element: 'Water', biome: 'snow', mechanic: 'bulwark', strike: 'slam',
        rage: { formName: 'Rimehorn Avalanche', aura: 'storm', strikeName: 'Glacier Break', line: 'The mountain is patient. I am not.' } },
    { tails: 6, id: 'gloomcoil-serpent', name: 'Gloomcoil the Six Tail', kind: 'a six-tailed serpent of the deep shadow', element: 'Earth', biome: 'shadow', mechanic: 'regen', strike: 'volley',
        rage: { formName: 'Gloomcoil Shed', aura: 'moon', strikeName: 'Coil of Night', line: 'I have shed a thousand skins. Yours is next.' } },
    { tails: 7, id: 'thunderveil-owl', name: 'Thunderveil the Seven Tail', kind: 'a seven-tailed owl that nests in storm clouds', element: 'Lightning', biome: 'central', mechanic: 'summon', strike: 'nova',
        rage: { formName: 'Thunderveil Ascendant', aura: 'storm', strikeName: 'Sky Splitter', line: 'Look up. The storm has already chosen where to fall.' } },
    { tails: 8, id: 'ironpelt-bear', name: 'Ironpelt the Eight Tail', kind: 'an eight-tailed bear with a hide of forged iron', element: 'Earth', biome: 'volcano', mechanic: 'bulwark', strike: 'slam',
        rage: { formName: 'Ironpelt Molten', aura: 'flame', strikeName: 'Forgefall', line: 'Iron does not bend. Iron does not break. Iron endures.' } },
    { tails: 9, id: 'eclipse-wolf', name: 'Eclipsefang the Nine Tail', kind: 'a nine-tailed wolf that swallows the light', element: 'Fire', biome: 'shadow', mechanic: 'regen', strike: 'nova',
        rage: { formName: 'Eclipsefang Totality', aura: 'eclipse', strikeName: 'Devouring Dark', line: 'Every sun sets. I am what comes after.' } },
];

export function tailedBeast(tails: number): TailedBeastDef | undefined {
    return TAILED_BEASTS.find((beast) => beast.tails === tails);
}

/** The art each beast needs (docs/tailed-beasts-art-brief.md). */
export function tailedBeastArt(beast: TailedBeastDef) {
    return tailedBeastArtFor(beast.id);
}

/** How strong a beast is: 0 for one to three tails, 1 for four to six, 2 for seven to nine. */
export function tailedBeastBand(beast: TailedBeastDef): 0 | 1 | 2 {
    return Math.min(2, Math.max(0, Math.floor((beast.tails - 1) / 3))) as 0 | 1 | 2;
}

/**
 * Which three beasts a hall can face: Compound and below 1–3, Fortress 4–6,
 * Citadel 7–9 (hall tiers 0 Camp … 4 Citadel). Shared by the server and client.
 */
export function tailBandForHallTier(hallTier: number): 0 | 1 | 2 {
    const tier = Math.floor(Number(hallTier) || 0);
    return tier >= 4 ? 2 : tier >= 3 ? 1 : 0;
}

/** The beast a clan faces in a given week: its band, varied by the week id so all three appear. */
export function tailedBeastForClan(hallTier: number, weekId: string): TailedBeastDef {
    let hash = 0;
    for (let i = 0; i < weekId.length; i++) hash = (Math.imul(hash, 31) + weekId.charCodeAt(i)) >>> 0;
    return TAILED_BEASTS[tailBandForHallTier(hallTier) * 3 + (hash % 3)]!;
}
