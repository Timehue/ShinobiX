import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { boneCharmDailyGate } from './_bone-charm-daily.js';

// Owner ruling 2026-11-29 (audit E5): Bone Charms from the first fetch and the
// first hunt claim of each UTC day only.
test('the first claim of a type each day pays charms and stamps the day', () => {
    assert.deepEqual(boneCharmDailyGate(undefined, 'hunt', '2026-11-29'), { pay: true, next: { hunt: '2026-11-29' } });
});

test('a second claim of that type the same day pays none; the other type still pays', () => {
    const afterHunt = boneCharmDailyGate(undefined, 'hunt', '2026-11-29').next;
    assert.equal(boneCharmDailyGate(afterHunt, 'hunt', '2026-11-29').pay, false);
    const field = boneCharmDailyGate(afterHunt, 'field', '2026-11-29');
    assert.equal(field.pay, true);
    assert.deepEqual(field.next, { hunt: '2026-11-29', field: '2026-11-29' });
});

test('a new UTC day pays again; junk stamps are ignored', () => {
    assert.equal(boneCharmDailyGate({ hunt: '2026-11-28' }, 'hunt', '2026-11-29').pay, true);
    assert.equal(boneCharmDailyGate([], 'field', '2026-11-29').pay, true);
    assert.equal(boneCharmDailyGate({ field: 7 }, 'field', '2026-11-29').pay, true);
});

test('the mission claim applies the gate to field and hunt claims, in the payout commit', () => {
    const source = readFileSync('api/missions/claim-mission.ts', 'utf8');
    assert.match(source, /const charmType = missionType === 'field' \|\| missionType === 'hunt' \? missionType : null;/);
    assert.match(source, /if \(gate\.pay\) next = \{ \.\.\.next, boneCharmClaimDays: gate\.next \};\s*else currencyBase = \{ \.\.\.currencyBase, boneCharms: 0 \};/);
    // The gate sits before the currency fields are applied to the same `next`.
    assert.ok(source.indexOf('boneCharmDailyGate(next.boneCharmClaimDays') < source.indexOf('applyCurrencyRewardFields(next, currencyBase)'));
});
