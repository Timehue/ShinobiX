import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shrineFigurePositions } from './shrine-figure-positions';

test('only shared tiles spread their occupants, including an optimistic local step', () => {
    const players = [{ tile: 0 }, { tile: 12 }, { tile: 12 }, { tile: 143 }];
    const spots = shrineFigurePositions(players, players[0], 12);
    assert.equal(spots[3].left, 11.5 * 100 / 12);
    assert.deepEqual(spots.slice(0, 3).map(spot => spot.top), [12.5, 12.5, 12.5]);
    assert.equal(new Set(spots.slice(0, 3).map(spot => spot.left)).size, 3);
    assert.ok(spots.slice(0, 3).every(spot => spot.left > 0 && spot.left < 100 / 12));
});

test('shared tiles keep both nameplates readable, with a count for crowds and the local player always visible', () => {
    const rivals = [{ tile: 126 }, { tile: 126 }, { tile: 126 }], me = { tile: 114 };
    const pair = shrineFigurePositions([rivals[0], me], me, 126);
    assert.deepEqual(pair.map(spot => spot.label), ['left', 'right']);
    assert.equal(pair[0].player, me);
    assert.equal(pair[1].others, 0);
    const crowd = shrineFigurePositions([...rivals, me], me, 126);
    assert.deepEqual(crowd.map(spot => spot.label), ['left', null, null, 'right']);
    assert.equal(crowd[0].player, me);
    assert.equal(crowd.at(-1)?.others, 3);
    for (const tile of [13, 22, 121, 130]) {
        const [a, b] = shrineFigurePositions([{ tile }, { tile }], undefined);
        assert.ok(a.labelSpace <= a.left && b.labelSpace <= 100 - b.left);
    }
});
