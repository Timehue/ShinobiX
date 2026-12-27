/*
 * Battlefield sprite geometry — the JS-side mirror of the sprite box that
 * styles/index/37-battlefield-actors.css paints inside each actor anchor.
 *
 * The battle screens position a FIXED-size `.avatar-orb` anchor per fighter and
 * hang everything else off it: movement, targeting, board scaling, and the
 * floating HP badge. Full-body sprites stand taller than the anchor, so the
 * overlay must clear the top of the painted fighter.
 *
 * This module lives apart from BattlefieldActor.tsx so the component file keeps
 * exporting only its component (react-refresh), and so the numbers have one home.
 */

import { LEFT_FACING_PETS } from "./pet-summon-index";
import { isImageAvatar } from "./avatar";
import { towerHexPixel } from "./tower-grid";
import { battleSpritePath } from "./battlefield-imports";
import residentIds from "../data/cinderhold-standing-ids.json";

export type BattlefieldSpriteKind = "humanoid" | "quadruped" | "flying" | "serpentine" | "boss" | "construct";
export type BattlefieldSpriteFacing = "left" | "right";

const LEFT_FACING_RESIDENTS = new Set([
    "akari", "hayate", "jiro", "kaien", "kuroto", "lumen", "mizuki", "nozomi",
    "nyra", "reika", "renji", "riven", "sayo", "virath",
]);

export function cinderholdCombatantId(id?: string): string | undefined {
    return id && Object.hasOwn(residentIds, id) ? id : undefined;
}

type BattlefieldFacingActor = {
    id: string;
    side: "squad" | "enemy" | "npc";
    hp: number;
    pos: number;
};

// Mirrors `.battlefield-actor-sprite` and its per-kind overrides. `heightPct` is
// the sprite box height as a percentage of the anchor; `bottomPx` is the CSS
// `bottom` offset (negative = the art hangs below the anchor's feet).
// `battlefield-sprite.test.ts` parses the stylesheet and fails if these drift
// apart.
const SPRITE_BOX: Record<BattlefieldSpriteKind, { heightPct: number; bottomPx: number }> = {
    humanoid: { heightPct: 136, bottomPx: -3 },
    quadruped: { heightPct: 126, bottomPx: -2 },
    flying: { heightPct: 146, bottomPx: 0 },
    serpentine: { heightPct: 154, bottomPx: -3 },
    boss: { heightPct: 158, bottomPx: -3 },
    construct: { heightPct: 154, bottomPx: -3 },
};

export function inferSpriteKind(src: string): BattlefieldSpriteKind {
    src = battleSpritePath(src);
    const petKind = /\/combat-actors\/pets\/(flying|serpentine|quadruped|humanoid)\//.exec(src)?.[1];
    if (petKind) return petKind as BattlefieldSpriteKind;
    // The tailed beasts are Clan Bosses, so they stand in the boss box. Their
    // names (wolf, bear, boar...) would otherwise shrink them to a road beast.
    if (/\/combat-actors\/beasts\//.test(src)) return "boss";
    // The clan spirits are legends, painted larger than any pet: the tortoise
    // stands just under a boss, the koi, moth and tiger a size above a pet.
    // The kind only sizes the box here; the names below would shrink the tiger.
    const spirit = /\/combat-actors\/spirits\/([a-z]+)-/.exec(src)?.[1];
    if (spirit) return spirit === "templeshell" ? "construct" : "flying";
    if (/forest-hawk/i.test(src)) return "flying";
    if (/(moon-serpent|leviathan)/i.test(src)) return "serpentine";
    if (/(wild-boar|wolf|lizard|panther|bear|chakra-beast|warren-alpha|hollow-hound)/i.test(src)) return "quadruped";
    if (/(golem|wooden-root-guardian|first-flame-sentinel|frost-seal-guardian)/i.test(src)) return "construct";
    // `/world-boss/` is the roaming event bosses' public art folder.
    if (/(apex-|boss-|\/world-boss\/|ravager|armored|spectral|worldstorm|drake|oni|gate-heir|mirror-shard|scorpion-queen|tempest-twins|glacier-twins)/i.test(src)) return "boss";
    return "humanoid";
}

/** Authored direction of body art; the existing facing system mirrors from it. */
export function inferSpriteNativeFacing(src: string): BattlefieldSpriteFacing {
    const path = battleSpritePath(src);
    const pet = /\/combat-actors\/pets\/[^/]+\/([\w-]+)-guard\.webp$/.exec(path)?.[1];
    if (pet) return LEFT_FACING_PETS.has(pet) ? "left" : "right";
    const cinderhold = /\/combat-actors\/cinderhold\/([a-z]+)-idle\.webp$/.exec(path)?.[1];
    if (cinderhold && cinderholdCombatantId(cinderhold)) return LEFT_FACING_RESIDENTS.has(cinderhold) ? "left" : "right";
    const filename = path.split("/").pop() ?? "";
    // Murogane, Donkaku and the Hollow Hound are drawn with their heads leading
    // to the right.
    if (/^(hollow-gate-bull|donkaku)-battle-v1\.webp$/i.test(filename) || /^hollow-hound-idle\.webp$/i.test(filename)) return "right";
    // The hound's admin-assigned combat art (/api/img?id=hollow-gate:hound:combat)
    // replaces that same right-facing painting, so it keeps the same direction.
    let decoded = src;
    try { decoded = decodeURIComponent(src); } catch { /* keep the raw src */ }
    if (/[?&]id=hollow-gate:hound:combat(?:&|#|$)/i.test(decoded)) return "right";
    return "left";
}

/**
 * Presentation-only horizontal facing for a board actor. Full directional art
 * would be needed to represent north/south, so actors in the same column hold
 * a deterministic inward pose instead of flickering between left and right.
 */
export function battlefieldFacingTowardNearest(
    actor: BattlefieldFacingActor,
    actors: readonly BattlefieldFacingActor[],
    gridWidth: number,
): BattlefieldSpriteFacing {
    const width = Math.max(1, Math.floor(gridWidth));
    const actorColumn = ((actor.pos % width) + width) % width;
    const inwardFallback: BattlefieldSpriteFacing = actorColumn < (width - 1) / 2 ? "right" : "left";
    const actorPixel = towerHexPixel(actor.pos, width);
    let target: BattlefieldFacingActor | null = null;
    let targetDistance = Number.POSITIVE_INFINITY;

    for (const candidate of actors) {
        const hostile = actor.side === "enemy" ? candidate.side !== "enemy" : candidate.side === "enemy";
        if (!hostile || candidate.hp <= 0 || candidate.id === actor.id) continue;
        const candidatePixel = towerHexPixel(candidate.pos, width);
        const dx = candidatePixel.left - actorPixel.left;
        const dy = candidatePixel.top - actorPixel.top;
        const distance = dx * dx + dy * dy;
        if (distance < targetDistance || (distance === targetDistance && candidate.id < (target?.id ?? "\uffff"))) {
            target = candidate;
            targetDistance = distance;
        }
    }

    if (!target) return inwardFallback;
    const targetColumn = ((target.pos % width) + width) % width;
    if (targetColumn === actorColumn) return inwardFallback;
    return targetColumn < actorColumn ? "left" : "right";
}

/**
 * How far (in board px) a full-body sprite's art rises ABOVE the top edge of the
 * `orbSize` actor anchor. Zero for marker-rendered actors (player pins, emoji
 * fallbacks, missing art), whose portrait stays inside the anchor.
 *
 * Purely a layout query — it changes nothing about the actor itself. Callers add
 * it to whatever offset they already use for an above-the-head overlay. If the
 * sprite image 404s the actor falls back to a marker and this over-reports by a
 * few px, which reads as a slightly high badge rather than a covered face.
 */
export function battlefieldSpriteHeadroom(
    orbSize: number,
    sprite?: string | null,
    spriteKind?: BattlefieldSpriteKind,
): number {
    if (!sprite || !isImageAvatar(sprite)) return 0;
    const box = SPRITE_BOX[spriteKind ?? inferSpriteKind(sprite)];
    return Math.max(0, (box.heightPct / 100) * orbSize - orbSize + box.bottomPx);
}
