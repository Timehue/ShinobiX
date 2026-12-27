import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { AI_PROFILE_CATALOG } from '../_ai-profile-catalog.js';
import { resolveAiProfileJutsu } from '../_ai-opponent-loadout.js';
import type { CombatJutsu } from '../combat-core/types.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { JUTSU_CATALOG } from '../pvp/_jutsu-catalog.js';
import { LEGACY_JUTSU_CATALOG } from '../pvp/_legacy-jutsu-catalog.js';
import {
    SOLO_PVE_SUPPORTED_METHODS,
    SOLO_PVE_SUPPORTED_TARGETS,
    soloPveItemCompatibility,
    soloPveJutsuCompatibility,
} from './_compatibility.js';

describe('solo-PvE published content compatibility', () => {
    it('supports every published and legacy jutsu without an unsupported branch', () => {
        const jutsu = [...Object.values(JUTSU_CATALOG), ...Object.values(LEGACY_JUTSU_CATALOG)];
        const issues = jutsu.flatMap(soloPveJutsuCompatibility);
        assert.deepEqual(issues, []);
        assert.equal(jutsu.length, 262, 'shipped compatibility census including the global expansion');
    });

    it('supports every published item combat field', () => {
        const items = Object.values(ITEM_CATALOG);
        assert.deepEqual(items.flatMap(soloPveItemCompatibility), []);
        // 164 → 172: the 8 wild relics (open-world RNG drops for the relic slot).
        // 172 → 173: `ration-pack` (Village Stores cooked rations) on this branch,
        // and 172 → 173: profession change approval on main — both landed, so the
        // merged catalog carries BOTH: 174.
        // 174 → 180: Ranked Format's neutral kit (api/pvp/_ranked-format.ts) —
        // 5 "Ranked Seal" armor pieces + the ranked-format-kunai throwable.
        // 180 → 185: the five Beast Seals used by wild-pet binding.
        // 185 to 195: eight gathering materials and two village supply goods (no combat effects).
        // 195 to 202: seven new equippable relics; retired story IDs remain quest keepsakes.
        // 202 to 203: the Village Transfer Scroll, beside the existing profession scroll.
        // 203 to 313: 110 gear step drops (shared/gear-steps.ts), weapon and armor
        // half point upgrades that only change EP or damage reduction.
        // 313 to 333: four gathering tools, four fish grades and twelve graded minerals.
        // 333 to 334: Hollow Beast Cache is a non-combat reward item.
        // 334 to 336: the basic and golden Harvest Kama, gathering tools that
        // combatEquipment strips from every fight (no combat fields).
        // 336 to 344: the first eight quest-only items (shared/quest-items.ts):
        // four materials and proofs with no combat fields, and four tools that
        // use only the existing thrown and item fields, with no tags.
        // 344 to 350: the quest items of The Crossing War II and III: four
        // materials with no combat fields, and two thrown tools (Clouding Ink,
        // Pact-Cutter Snare) on the same thrown fields as the first four.
        // 350 to 353: The Crossing War IV: two materials and the thrown Ember Senbon.
        // 353 to 356: The Boatwright's Tools: three materials, no combat fields.
        // 356 to 360: Untamed Coast: three fish and the Scent Lure, all materials.
        // 360 to 363: Hushcrown Heights: three materials for the remade tools.
        // 363 to 365: the coast finale's two relics. A relic has no combat field
        // of its own: its PvE percentage is read by the multiplier layer.
        // 365 to 369: the Epic "Tempered War" ryo armor (2026-11-29): four armor
        // pieces on the existing bonuses and armorQuality fields, no tags.
        // 369 to 374: the five elemental Relic Dungeon keys (2026-12-03), event
        // items with no combat fields.
        // 374 to 379: the five Warlord's Regalia (2026-12-08), relics whose one PvE
        // element percentage is read by the multiplier layer, like every relic.
        // 379 to 385: woodcutting (2026-12-23): the two Felling Axes and the four
        // Timber grades, gathering tools and materials with no combat fields.
        // 420 to 426 adds six model medallions with no combat fields or equipment bonuses.
        // 426 to 427: the Lieutenant's Stand-Down Writ, a quest-only item of the weekly
        // Operation with no combat effect.
        assert.equal(items.length, 427, 'update the compatibility report when the generated catalog changes');
    });

    it('resolves every catalog AI loadout to compatible server-sealed jutsu', () => {
        for (const profile of Object.values(AI_PROFILE_CATALOG)) {
            const resolved = resolveAiProfileJutsu(profile.jutsuIds, null);
            assert.equal(resolved.length, profile.jutsuIds.length, `${profile.id} has an unresolved jutsu`);
            assert.deepEqual(resolved.flatMap(soloPveJutsuCompatibility), [], profile.id);
        }
    });

    it('covers the complete authoring vocabulary, including the historical line alias', () => {
        const targetFixtures = SOLO_PVE_SUPPORTED_TARGETS.map((target, index): CombatJutsu => ({
            id: `target-${index}`, name: target, type: 'Ninjutsu', target, method: 'SINGLE', ap: 40, effectPower: target === 'SELF' ? 0 : 10,
        }));
        const methodFixtures: CombatJutsu[] = [
            { id: 'single', name: 'Single', type: 'Ninjutsu', target: 'OPPONENT', method: 'SINGLE' },
            { id: 'all', name: 'All', type: 'Ninjutsu', target: 'OPPONENT', method: 'ALL' },
            { id: 'circle', name: 'Circle', type: 'Ninjutsu', target: 'EMPTY_GROUND', method: 'AOE_CIRCLE', tags: [{ name: 'Move' }] },
            { id: 'instant', name: 'Instant', type: 'Ninjutsu', target: 'EMPTY_GROUND', method: 'INSTANT_EFFECT', tags: [{ name: 'Poison' }] },
            { id: 'spiral', name: 'Spiral', type: 'Ninjutsu', target: 'EMPTY_GROUND', method: 'AOE_SPIRAL', tags: [{ name: 'Move' }, { name: 'Poison' }] },
            { id: 'burst', name: 'Burst', type: 'Ninjutsu', target: 'OPPONENT', method: 'AOE_BURST' },
            { id: 'line-alias', name: 'Line', type: 'Ninjutsu', target: 'EMPTY_GROUND', method: 'AOE_LINE', tags: [{ name: 'Poison' }] },
        ];
        assert.deepEqual([...targetFixtures, ...methodFixtures].flatMap(soloPveJutsuCompatibility), []);
        assert.equal(methodFixtures.length, SOLO_PVE_SUPPORTED_METHODS.length);
    });
});

describe('solo-PvE accepts creator buff tiles', () => {
    const tile = (over: Partial<CombatJutsu> = {}): CombatJutsu => ({
        id: 'golden-ground', name: 'Golden Ground', type: 'Any', ap: 40, range: 4,
        target: 'EMPTY_GROUND', method: 'INSTANT_EFFECT', tags: [{ name: 'Absorb', percent: 30 }], ...over,
    });

    it('a 40 AP Instant Effect buff tile, with or without Move, is a supported loadout', () => {
        assert.deepEqual(soloPveJutsuCompatibility(tile()), []);
        assert.deepEqual(soloPveJutsuCompatibility(tile({ tags: [{ name: 'Move', percent: 0 }, { name: 'Reflect', percent: 30 }] })), []);
    });

    it('a buff tile on any other AP, or on a spiral, is still unsupported', () => {
        assert.equal(soloPveJutsuCompatibility(tile({ ap: 60 })).length, 1);
        assert.equal(soloPveJutsuCompatibility(tile({ ap: 60, method: 'AOE_SPIRAL', tags: [{ name: 'Move', percent: 0 }, { name: 'Absorb', percent: 30 }] })).length, 1);
    });
});
