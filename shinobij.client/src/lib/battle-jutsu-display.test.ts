import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import type { Character } from '../types/character';
import type { Jutsu, JutsuTag } from '../types/combat';
import { battleMastery, battlePower } from './battle-jutsu-display';
import { jutsuEffectInfo } from './jutsu-effects';
import { scaleJutsuByLevel } from './jutsu-scaling';

const id = 'river-iris';
const trained = (level: number) => [{ jutsuId: id, level, xp: 0 }];
const profile = { level: 100, jutsuMastery: trained(48) } as Character;
const strike = { id, ap: 60, effectPower: 40, target: 'OPPONENT', type: 'Genjutsu', tags: [] } as unknown as Jutsu;
const tag = (name: string): JutsuTag => ({ name, percent: 0 });

test('the sealed loadout and rank take priority over a later profile without changing stored training', () => {
    const fighter = { level: 1, jutsuMastery: trained(45) };
    for (const [level, cap] of [[1, 10], [14, 10], [15, 20], [29, 20], [30, 30], [49, 30], [50, 45], [100, 45]]) {
        assert.deepEqual(battleMastery(profile, { ...fighter, level }, id), { level: cap, stored: 45 });
    }
    assert.deepEqual(battleMastery(profile, { ...fighter, jutsuMastery: [] }, id), { level: 0, stored: 0 });
    assert.deepEqual(battleMastery(profile, { level: 35 }, id), { level: 30, stored: 48 });
    assert.deepEqual(battleMastery(profile, undefined, id), { level: 48, stored: 48 });
    assert.equal(battleMastery(profile, fighter, id, true).level, 50);
    assert.equal(battleMastery(profile, { ...fighter, rankedFormatCombat: true }, id).level, 50);
    assert.equal(profile.jutsuMastery?.[0].level, 48);
    assert.equal(fighter.jutsuMastery[0].level, 45);
});

test('attack power matches the level display, with separate damage and utility at 40 AP', () => {
    for (let level = 0; level <= 50; level++) {
        const power = battlePower(strike, level);
        assert.equal(power.power, scaleJutsuByLevel(strike, level).scaledEffectPower);
        assert.equal(power.label, Math.floor((150 + 7 * level) / 10) + ' EP');
        for (let base = 1; base <= 100; base++) {
            // Use integer arithmetic until the last division to catch 21.999… at 22 EP.
            const expected = Math.floor((base + 10) * (150 + 7 * level) / 500);
            assert.equal(battlePower({ ...strike, effectPower: base }, level).power, expected);
        }
    }
    assert.equal(battlePower({ ...strike, ap: 40 }, 48).label, 'Utility');
    assert.equal(battlePower({ ...strike, ap: 40, isUtility: false }, 48).kind, 'damage');
    assert.equal(battlePower({ ...strike, isUtility: true }, 48).kind, 'utility');
    assert.equal(battlePower({ ...strike, target: 'SELF' }, 48).kind, 'utility');
    assert.equal(battlePower({ ...strike, tags: [tag('Barrier')] }, 48).kind, 'utility');
    assert.equal(battlePower({ ...strike, tags: [tag('Move')] }, 48).kind, 'utility');
    assert.equal(battlePower({ ...strike, tags: [tag('Move'), tag('Damage')] }, 48).kind, 'damage');
    assert.equal(battlePower({ ...strike, tags: [tag('Shield'), tag('Heal')] }, 48).kind, 'damage');
    assert.equal(battlePower({ ...strike, target: 'EMPTY_GROUND', effectPower: 0 }, 48).kind, 'utility');
});

test('Pierce and utility cards never promise a second normal damage calculation', () => {
    const pierce = { ...strike, tags: [tag('Pierce'), tag('Damage')] };
    assert.equal(battlePower(pierce, 30).label, 'Pierce');
    assert.equal(battlePower({ ...pierce, ap: 40 }, 30).label, 'Pierce');
    assert.equal(jutsuEffectInfo(pierce, tag('Damage')).value, 'True damage');
    assert.equal(jutsuEffectInfo({ ...strike, ap: 40 }, tag('Damage')).value, 'Utility');
    assert.equal(jutsuEffectInfo(strike, tag('Damage')).value, '40 EP');
});
