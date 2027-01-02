import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buyHollowGateAttunement } from './_attunement.js';

describe('Hollow Gate attunement settlement', () => {
    test('charges the server-derived next-rank cost', () => {
        const first = buyHollowGateAttunement({ hollowShards: 100 }, 'seasoned-delver');
        assert.equal(first.ok, true);
        if (!first.ok) return;
        assert.equal(first.cost, 30);
        assert.equal(first.character.hollowShards, 70);
        const second = buyHollowGateAttunement(first.character, 'seasoned-delver');
        assert.equal(second.ok, true);
        if (!second.ok) return;
        assert.equal(second.cost, 60);
        assert.equal((second.character.hollowGateAttunement as Record<string, number>)['seasoned-delver'], 2);
    });

    test('rejects unknown, maxed, and unaffordable purchases', () => {
        assert.equal(buyHollowGateAttunement({ hollowShards: 999 }, 'unknown').ok, false);
        assert.equal(buyHollowGateAttunement({ hollowShards: 999, hollowGateAttunement: { cartographer: 1 } }, 'cartographer').ok, false);
        assert.equal(buyHollowGateAttunement({ hollowShards: 29 }, 'seasoned-delver').ok, false);
    });
});

test('the displayed rank is a purchase limit even after a lost reply', () => {
    const first = buyHollowGateAttunement({ hollowShards: 200 }, 'seasoned-delver', 1);
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const retry = buyHollowGateAttunement(first.character, 'seasoned-delver', 1);
    assert.equal(retry.ok, true);
    if (!retry.ok) return;
    assert.equal(retry.cost, 0);
    assert.equal(retry.rank, 1);
    assert.equal(retry.character, first.character);
    const second = buyHollowGateAttunement(retry.character, 'seasoned-delver', 2);
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.cost, 60);
    assert.equal(second.character.hollowShards, 110);
    for (const intended of [1, 2]) {
        const late = buyHollowGateAttunement(second.character, 'seasoned-delver', intended);
        assert.equal(late.ok && late.cost === 0 && late.rank === 2, true);
    }
});

test('invalid rank selections and unavailable nodes cannot buy a different rank', () => {
    for (const rank of [0, null, true, '1', -1, 1.2, 2, 3]) {
        assert.equal(buyHollowGateAttunement({ hollowShards: 1000 }, 'seasoned-delver', rank).ok, false);
    }
    for (const id of ['not-a-node', 'toString', 'constructor']) {
        assert.equal(buyHollowGateAttunement({ hollowShards: 1000 }, id, 1).ok, false);
    }
});
