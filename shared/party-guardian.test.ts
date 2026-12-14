import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardianTurn, guardianMasks, guardianIntent, guardianLimit, summonGuardian } from './party-guardian.js';

test('a committed choice cannot be overwritten and an unfunded move cannot be taken', () => {
    const battle = summonGuardian('a', 0, 2);
    const ready = guardianTurn(battle, 0, 0)!;
    assert.equal(ready.turn, 1);
    assert.equal(guardianTurn(ready, 0, 1), null);
    assert.equal(guardianTurn(ready, 2, 0), null);
    assert.equal(guardianTurn(ready, 1, 9), null);
    assert.equal(guardianTurn({ ...ready, chakra: [3, 0] }, 1, 0), null);
    const counter = guardianTurn(ready, 1, 2)!;
    assert.equal(counter.bond, 9);
    assert.equal(counter.hp, battle.max - 6);
    assert.deepEqual(counter.chakra, [2, 4]);
    assert.deepEqual(battle.moves, [null, null]);
});

for (const n of [2, 3]) test(n + ' players can defeat every guardian by following the marked target and the tell', () => {
    for (const [mask, [name]] of guardianMasks.entries()) {
        let battle = summonGuardian('test', mask, n);
        while (battle.turn <= guardianLimit && battle.hp > 0 && battle.bond > 0) {
            const { kind, target } = guardianIntent(battle);
            const others = battle.chakra.map((_, i) => i).filter(i => i !== target)
                .sort((a, b) => battle.chakra[b]! - battle.chakra[a]!);
            const actions = battle.chakra.map<number>(c => c > 0 ? 0 : 3);
            if (kind === 'rush') actions[others.at(-1)!] = 2;
            if (kind === 'mirror') actions[target] = 3;
            if (kind === 'chant' && battle.chakra[others[0]!]! >= 2) actions[others[0]!] = 1;
            for (const [i, action] of actions.entries()) battle = guardianTurn(battle, i, action)!;
            assert.ok(battle.chakra.every(c => c >= 0 && c <= 4));
        }
        assert.ok(battle.hp === 0 && battle.bond > 0, name + ' ' + JSON.stringify(battle));
    }
});
