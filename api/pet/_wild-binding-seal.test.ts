import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSealAttempt, sealCount } from './_wild-binding-seal.js';

const id = 'beast-seal-reinforced';

test('each successful or failed binding attempt consumes exactly one seal', () => {
    const initial = { inventory: [id, 'keepsake'], itemStacks: [{ itemId: id, count: 2 }] };
    assert.equal(sealCount(initial, id), 3);

    const failed = resolveSealAttempt(initial, id, 25, () => 0.9);
    assert.equal(failed?.success, false);
    assert.equal(sealCount(failed!.character, id), 2);
    assert.deepEqual(failed!.character.itemStacks, [{ itemId: id, count: 1 }]);

    const caught = resolveSealAttempt(failed!.character, id, 25, () => 0.1);
    assert.equal(caught?.success, true);
    assert.equal(sealCount(caught!.character, id), 1);
    assert.deepEqual(caught!.character.itemStacks, []);

    const legacy = resolveSealAttempt(caught!.character, id, 25, () => 0.9);
    assert.equal(legacy?.success, false);
    assert.equal(sealCount(legacy!.character, id), 0);
    assert.deepEqual(legacy!.character.inventory, ['keepsake']);

    let rolled = false;
    assert.equal(resolveSealAttempt(legacy!.character, id, 25, () => { rolled = true; return 0; }), null);
    assert.equal(rolled, false);
    assert.equal(sealCount(initial, id), 3, 'the original save remains unchanged');
});

test('a damaged seal never buys a roll or hides the real debit', () => {
    for (const count of [undefined, 'lost', Infinity, NaN, 0.5, -1]) {
        const broken = { itemId: id, count };
        const invalid = { itemStacks: [broken] };
        assert.equal(sealCount(invalid, id), 0);
        assert.equal(resolveSealAttempt(invalid, id, 50, () => assert.fail('no seal')), null);
        for (const source of [
            { itemStacks: [broken, { itemId: id, count: 1 }] },
            { itemStacks: [broken], inventory: [id, 'keepsake'] },
        ]) {
            let rolls = 0;
            const applied = resolveSealAttempt(source, id, 50, () => { rolls++; return 0.9; });
            assert.ok(applied);
            assert.equal(rolls, 1);
            assert.equal(sealCount(applied.character, id), 0);
            assert.equal(sealCount(source, id), 1);
        }
    }
});
