import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ELEMENTAL_SHARDS_PER_CORE, forgeElementalCore } from './forge-elemental-core.js';

describe('Elemental Core forging', () => {
    it('requires ten usable shards and credits only one existing core stack', () => {
        const shard = 'elemental-shard';
        const core = 'elemental-core';
        for (const count of ['Infinity', true, [19], 0.75]) {
            const nine = { itemStacks: [{ itemId: shard, count }, { itemId: shard, count: 9 }] };
            assert.equal(forgeElementalCore(nine).ok, false);
        }
        const mixed = { inventory: [shard, 'map'], itemStacks: [
            { itemId: shard, count: 'Infinity' }, { itemId: shard, count: '9' },
            { itemId: core, count: 2, mark: 'one' }, { itemId: core, count: 4, mark: 'two' },
        ] };
        const original = structuredClone(mixed);
        const made = forgeElementalCore(mixed);
        assert.ok(made.ok);
        assert.deepEqual(made.character.inventory, ['map']);
        assert.deepEqual(made.character.itemStacks, [
            { itemId: core, count: 3, mark: 'one' }, { itemId: core, count: 4, mark: 'two' },
        ]);
        assert.deepEqual(mixed, original);
    });

    it('atomically converts ten stacked shards into one counted core', () => {
        const result = forgeElementalCore({
            inventory: [],
            itemStacks: [{ itemId: 'elemental-shard', count: 12 }],
        });
        assert.equal(result.ok, true);
        if (!result.ok) return;
        assert.deepEqual(result.character.itemStacks, [
            { itemId: 'elemental-shard', count: 2 },
            { itemId: 'elemental-core', count: 1 },
        ]);
        assert.equal(result.value.shardsSpent, ELEMENTAL_SHARDS_PER_CORE);
    });

    it('supports legacy inline shards and refuses an insufficient balance', () => {
        const forged = forgeElementalCore({
            inventory: Array.from({ length: 10 }, () => 'elemental-shard'),
            itemStacks: [{ itemId: 'elemental-core', count: 2 }],
        });
        assert.equal(forged.ok, true);
        if (forged.ok) {
            assert.deepEqual(forged.character.inventory, []);
            assert.deepEqual(forged.character.itemStacks, [{ itemId: 'elemental-core', count: 3 }]);
        }
        assert.equal(forgeElementalCore({ inventory: ['elemental-shard'], itemStacks: [] }).ok, false);
    });
});

it('does not charge ten shards for a core that cannot fit in the saved stacks', () => {
    const itemId = 'elemental-core';
    const input = { itemStacks: [{ itemId, count: 9998 }, { itemId, count: 1 }, { itemId: 'elemental-shard', count: 10 }] };
    const original = structuredClone(input);
    assert.equal(forgeElementalCore(input).ok, false);
    assert.deepEqual(input, original);
    input.itemStacks[0]!.count--;
    assert.ok(forgeElementalCore(input).ok);
});
