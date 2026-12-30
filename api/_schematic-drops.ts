/*
 * Schematic drops (docs/plans/gear-schematics-plan.md B5). Every place that
 * already rolls a gear step drop also rolls this, with its own chance. The tier
 * follows the character's stored level, held down by the content's own level
 * where it has one, so a high-level player cannot farm starter content for
 * legendary schematics.
 *
 * A drop is one counted stack unit (shared/stacked-materials.ts), so it never
 * takes an inventory slot and never refuses on a full bag.
 */
import { randomInt } from 'node:crypto';
import { gearRoll } from './_gear-drops.js';
import { grantItemIds } from '../shared/stacked-materials.js';
import {
    SCHEMATIC_KINDS, schematicDropTier, schematicEffects, schematicItemId, schematicTierForLevel, STAT_SEAL_ID,
    type SchematicKind,
} from '../shared/schematic-roll.js';

/**
 * Chances in basis points (10,000 = 100 percent). `basic` and `inscribed` are
 * bands of one roll, so a source gives at most one schematic. The Stat Seal is
 * its own roll at half the inscribed chance.
 */
export const SCHEMATIC_DROP_BP = {
    normalFight: { basic: 100, inscribed: 0 },
    ancientChest: { basic: 600, inscribed: 100 },
    boss: { basic: 800, inscribed: 300 },
    weeklyBoss: { basic: 1000, inscribed: 500 },
    questLine: { basic: 2000, inscribed: 0 },
} as const;
export type SchematicDropSource = keyof typeof SCHEMATIC_DROP_BP;

/** A number in [0, 1) for one named part of the roll. */
export type SchematicDropRoll = (part: string) => number;

/** Fixed by an event key, so a retried settlement gets the same answer (see gearRoll). */
export const keyedSchematicRoll = (eventKey: string): SchematicDropRoll => (part) => gearRoll(`schematic:${eventKey}:${part}`);
/** For settlements that are already single-use and roll their loot live. */
export const liveSchematicRoll: SchematicDropRoll = () => randomInt(1_000_000) / 1_000_000;

const pickFrom = <T>(values: readonly T[], roll: number): T => values[Math.min(values.length - 1, Math.floor(roll * values.length))];

/**
 * The schematic and Stat Seal ids one source hands out: none, one, or both.
 * `only` fixes the kind (a clan cache is a weapon cache or an armor cache).
 */
export function rollSchematicDrops(
    characterLevel: unknown, source: SchematicDropSource, roll: SchematicDropRoll,
    options: { contentLevel?: unknown; only?: SchematicKind } = {},
): string[] {
    const own = schematicTierForLevel(characterLevel);
    if (!own) return [];
    const chance = SCHEMATIC_DROP_BP[source];
    const out: string[] = [];
    const hit = roll('hit') * 10_000;
    if (hit < chance.inscribed + chance.basic) {
        const kind: SchematicKind = options.only ?? (roll('kind') < 0.5 ? 'weapon' : 'armor');
        const tier = schematicDropTier(characterLevel, kind, options.contentLevel);
        if (tier && SCHEMATIC_KINDS[tier].includes(kind)) {
            // Rare and epic armor roll no special, so there is nothing to guarantee: basic instead.
            const effects = hit < chance.inscribed ? schematicEffects(tier, kind) : [];
            out.push(schematicItemId(tier, kind, effects.length ? pickFrom(effects, roll('effect')) : null));
        }
    }
    if (roll('seal') * 10_000 < chance.inscribed / 2) out.push(STAT_SEAL_ID);
    return out;
}

/** False when this roll gives nothing at any level, so a settlement can skip the save lock. */
export function schematicDropPossible(source: SchematicDropSource, roll: SchematicDropRoll): boolean {
    const chance = SCHEMATIC_DROP_BP[source];
    return roll('hit') * 10_000 < chance.inscribed + chance.basic || roll('seal') * 10_000 < chance.inscribed / 2;
}

/** A guaranteed-effect schematic of one tier and kind, for clan caches. Basic where the tier has no effect to guarantee. */
export function inscribedSchematicId(characterLevel: unknown, kind: SchematicKind, roll: SchematicDropRoll, contentLevel?: unknown): string | null {
    const tier = schematicDropTier(characterLevel, kind, contentLevel);
    if (!tier || !SCHEMATIC_KINDS[tier].includes(kind)) return null;
    const effects = schematicEffects(tier, kind);
    return schematicItemId(tier, kind, effects.length ? pickFrom(effects, roll('effect')) : null);
}

/** Roll and grant in one step. Returns the character and the ids granted (for the response). */
export function withSchematicDrops<T extends { level?: unknown; inventory?: unknown; itemStacks?: unknown }>(
    character: T, source: SchematicDropSource, roll: SchematicDropRoll, options: { contentLevel?: unknown; only?: SchematicKind } = {},
): { character: T; schematics: string[] } {
    const schematics = rollSchematicDrops(character.level, source, roll, options);
    return { character: schematics.length ? grantItemIds(character, schematics) : character, schematics };
}
