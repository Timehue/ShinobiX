import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    ALL_DUNGEON_KEY_IDS,
    DUNGEON_ELEMENTS,
    ELEMENTAL_DUNGEONS,
    WILDCARD_DUNGEON_KEY_ID,
    dungeonElementForRoll,
    dungeonKeyToSpend,
    elementOfDungeonKey,
    isDungeonKeyId,
    planDungeonKeySpend,
    totalDungeonKeys,
} from './elemental-dungeons.js';
import { ELEMENTAL_DUNGEON_KEY_IDS } from './elemental-dungeon-keys.js';

describe('elemental dungeon catalog', () => {
    it('a damaged elemental row never outranks a usable wildcard key', () => {
        for (const count of ['Infinity', true, [7], 0.25]) {
            const character = { inventory: [WILDCARD_DUNGEON_KEY_ID], itemStacks: [{ itemId: 'dungeon-key-fire', count }] };
            assert.equal(totalDungeonKeys(character), 1);
            assert.equal(dungeonKeyToSpend(character, 'Fire'), WILDCARD_DUNGEON_KEY_ID);
            assert.equal(planDungeonKeySpend(character, 2), null);
        }
    });

    it('keeps the standalone key list equal to the catalog keys, in element order', () => {
        assert.deepEqual(ELEMENTAL_DUNGEON_KEY_IDS, DUNGEON_ELEMENTS.map((e) => ELEMENTAL_DUNGEONS[e].keyId));
    });
    it('names the five keys the owner chose (2026-12-03)', () => {
        assert.deepEqual(DUNGEON_ELEMENTS.map((e) => ELEMENTAL_DUNGEONS[e].keyName),
            ['Ember Key', 'Tide Key', 'Gale Key', 'Stone Key', 'Storm Key']);
    });

    it('makes each boss weak to the element that beats it on the shared wheel', () => {
        // Fire > Wind > Lightning > Earth > Water > Fire
        const beats: Record<string, string> = { Fire: 'Wind', Wind: 'Lightning', Lightning: 'Earth', Earth: 'Water', Water: 'Fire' };
        for (const element of DUNGEON_ELEMENTS) {
            assert.equal(beats[ELEMENTAL_DUNGEONS[element].weakTo], element, element);
        }
    });

    it('keeps the old Dungeon Key as a wildcard and recognizes all six keys', () => {
        assert.equal(ALL_DUNGEON_KEY_IDS.length, 6);
        assert.ok(isDungeonKeyId(WILDCARD_DUNGEON_KEY_ID));
        assert.equal(elementOfDungeonKey(WILDCARD_DUNGEON_KEY_ID), null);
        assert.equal(elementOfDungeonKey('dungeon-key-earth'), 'Earth');
        assert.equal(isDungeonKeyId('hollow-gate-key'), false);
    });

    it('maps every roll in [0, 1) onto an element, evenly, and clamps bad rolls', () => {
        assert.equal(dungeonElementForRoll(0), 'Fire');
        assert.equal(dungeonElementForRoll(0.2), 'Water');
        assert.equal(dungeonElementForRoll(0.999999), 'Lightning');
        assert.equal(dungeonElementForRoll(1), 'Lightning');
        assert.equal(dungeonElementForRoll(-3), 'Fire');
        assert.equal(dungeonElementForRoll(Number.NaN), 'Fire');
    });
});

describe('which key a run spends', () => {
    it('spends the matching key first, then a wildcard, else nothing', () => {
        const both = { inventory: [WILDCARD_DUNGEON_KEY_ID], itemStacks: [{ itemId: 'dungeon-key-fire', count: 1 }] };
        assert.equal(dungeonKeyToSpend(both, 'Fire'), 'dungeon-key-fire');
        assert.equal(dungeonKeyToSpend(both, 'Water'), WILDCARD_DUNGEON_KEY_ID);
        assert.equal(dungeonKeyToSpend({ itemStacks: [{ itemId: 'dungeon-key-fire', count: 3 }] }, 'Water'), null);
    });
});

describe('the Hollow Gate forge spend plan', () => {
    it('counts every kind of dungeon key', () => {
        assert.equal(totalDungeonKeys({ inventory: ['dungeon-key', 'dungeon-key-wind'], itemStacks: [{ itemId: 'dungeon-key-fire', count: 3 }] }), 5);
    });

    it('spends wildcards first, then the largest elemental stacks', () => {
        const character = { inventory: ['dungeon-key'], itemStacks: [{ itemId: 'dungeon-key-fire', count: 1 }, { itemId: 'dungeon-key-earth', count: 4 }] };
        assert.deepEqual(planDungeonKeySpend(character, 5), [
            { itemId: 'dungeon-key', count: 1 },
            { itemId: 'dungeon-key-earth', count: 4 },
        ]);
        assert.equal(planDungeonKeySpend(character, 7), null);
    });
});
