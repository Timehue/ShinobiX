import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auraRegenBonus } from '../api/_elapsed-state.js';
import { auraSphereDustNeeded as feedCost } from '../api/aura/_feed.js';
import { missionRewardBonusPct } from '../api/missions/_mission-catalog.js';
import { auraSpherePveDamagePct } from '../api/pvp/_multipliers.js';
import { jutsuTrainingBonusPct } from '../api/training/_jutsu-ryo.js';
import { auraSphereDustNeeded, getActiveAuraSphereBonuses } from '../shinobij.client/src/lib/aura-sphere.js';

test('Aura Sphere bonuses describe the actual effects in both slots and while unequipped', () => {
    for (let level = 1; level <= 300; level++) {
        if (level < 300) assert.equal(auraSphereDustNeeded(level), feedCost(level));
        for (const slot of ['aura', 'accessory', 'none']) {
            const equipment = slot === 'none' ? {} : { [slot]: 'aura-sphere' };
            const character = { auraSphereLevel: level, equipment };
            const bonus = getActiveAuraSphereBonuses(character);
            const label = slot + ' at level ' + level;
            assert.equal(bonus.regen, auraRegenBonus(character), label);
            assert.equal(bonus.missionRewardPercent, missionRewardBonusPct(character), label);
            assert.equal(bonus.pveDamagePercent, auraSpherePveDamagePct(character), label);
            assert.equal(bonus.jutsuTrainingSpeedPercent, jutsuTrainingBonusPct(character), label);
            assert.equal(bonus.jutsuXpPercent, 0, label);
        }
    }
});
