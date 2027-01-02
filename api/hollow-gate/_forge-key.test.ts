import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { forgeHollowGateKey, KEY_FORGE_COSTS } from './_forge-key.js';

describe('Hollow Gate key forge', () => {
    it('the key recipe rejects broken counts and takes five real units across both stores', () => {
        const itemId = 'dungeon-key';
        for (const count of ['Infinity', true, [5], 0.5]) {
            const itemStacks = [{ itemId, count }, { itemId, count: '4' }];
            assert.deepEqual(forgeHollowGateKey({ itemStacks }, 'dungeonKeys'), { ok: false, reason: 'insufficient-materials' });
            const made = forgeHollowGateKey({ itemStacks, inventory: [itemId, 'map'] }, 'dungeonKeys');
            assert.ok(made.ok);
            assert.deepEqual(made.character.inventory, ['map']);
            assert.deepEqual(made.character.itemStacks, [{ itemId: 'hollow-gate-key', count: 1 }]);
        }
    });

    it('prices a key at 120 Hollow Shards, 5 Dungeon Keys or 15 Fate Shards (rebalance #27)', () => {
        assert.deepEqual({ ...KEY_FORGE_COSTS }, { hollowShards: 120, dungeonKeys: 5, fateShards: 15 });
    });
    it('requires the attunement and atomically spends Hollow Shards', () => {
        assert.equal(forgeHollowGateKey({ hollowShards: 150 }, 'hollowShards').ok, false);
        assert.deepEqual(forgeHollowGateKey({ hollowShards: 119, hollowGateAttunement: { 'key-forge': 1 } }, 'hollowShards'),
            { ok: false, reason: 'insufficient-materials' });
        const result = forgeHollowGateKey({ hollowShards: 150, hollowGateAttunement: { 'key-forge': 1 }, inventory: [] }, 'hollowShards');
        assert.equal(result.ok, true);
        // The key is STACKABLE, so it lands in itemStacks and never spends an
        // inventory[] slot — which is why the forge carries no capacity gate.
        if (result.ok) {
            assert.equal(result.character.hollowShards, 30);
            assert.deepEqual(result.character.inventory, []);
            assert.deepEqual(result.character.itemStacks, [{ itemId: 'hollow-gate-key', count: 1 }]);
        }
    });
    it('supports the two Crafter recipes without trusting client deltas', () => {
        const shards = forgeHollowGateKey({ fateShards: 17, inventory: [] }, 'fateShards');
        assert.equal(shards.ok && shards.character.fateShards, 2);
        const keys = forgeHollowGateKey({ inventory: ['dungeon-key', 'dungeon-key'], itemStacks: [{ itemId: 'dungeon-key', count: 3 }] }, 'dungeonKeys');
        assert.equal(keys.ok, true);
        // 5 dungeon keys are consumed stacks-first, so the 3-count stack empties
        // and 2 loose entries go; the forged key then replaces them in itemStacks.
        if (keys.ok) {
            assert.deepEqual(keys.character.itemStacks, [{ itemId: 'hollow-gate-key', count: 1 }]);
            assert.deepEqual(keys.character.inventory, []);
        }
    });
    it('forges from any mix of wildcard and elemental Relic Dungeon keys', () => {
        const mixed = forgeHollowGateKey({
            inventory: ['dungeon-key'],
            itemStacks: [{ itemId: 'dungeon-key-fire', count: 1 }, { itemId: 'dungeon-key-earth', count: 4 }],
        }, 'dungeonKeys');
        assert.equal(mixed.ok, true);
        // Wildcards go first, then the largest elemental stack; the Ember Key survives.
        if (mixed.ok) {
            assert.deepEqual(mixed.character.inventory, []);
            assert.deepEqual(mixed.character.itemStacks, [{ itemId: 'dungeon-key-fire', count: 1 }, { itemId: 'hollow-gate-key', count: 1 }]);
        }
        const short = forgeHollowGateKey({ itemStacks: [{ itemId: 'dungeon-key-fire', count: 2 }, { itemId: 'dungeon-key-water', count: 2 }] }, 'dungeonKeys');
        assert.equal(short.ok, false);
        if (!short.ok) assert.equal(short.reason, 'insufficient-materials');
    });
    it('fails closed when materials are insufficient', () => {
        assert.deepEqual(forgeHollowGateKey({ fateShards: 14 }, 'fateShards'), { ok: false, reason: 'insufficient-materials' });
    });
});

it('requires a present finite balance even for an attuned player', () => {
    for (const source of ['hollowShards', 'fateShards'] as const) {
        for (const balance of [undefined, 'unavailable', Infinity, -1]) {
            const save = { [source]: balance, hollowGateAttunement: { 'key-forge': 1 } };
            assert.deepEqual(forgeHollowGateKey(save, source), { ok: false, reason: 'insufficient-materials' });
        }
    }
});

it('refuses every key payment when the combined stack is full but still accepts the last free unit', () => {
    const key = 'hollow-gate-key';
    const input = {
        hollowGateAttunement: { 'key-forge': 1 }, hollowShards: 120, fateShards: 15,
        itemStacks: [{ itemId: key, count: 3000 }, { itemId: key, count: 6999 }, { itemId: 'dungeon-key', count: 5 }],
    };
    const original = structuredClone(input);
    for (const source of ['hollowShards', 'fateShards', 'dungeonKeys'] as const) {
        assert.deepEqual(forgeHollowGateKey(input, source), { ok: false, reason: 'stack-full' });
    }
    assert.deepEqual(input, original);
    input.itemStacks[0]!.count--;
    const one = forgeHollowGateKey(input, 'fateShards');
    assert.ok(one.ok);
    assert.equal(one.character.fateShards, 0);
    assert.deepEqual(forgeHollowGateKey({ ...one.character, fateShards: 15 }, 'fateShards'), { ok: false, reason: 'stack-full' });
});
