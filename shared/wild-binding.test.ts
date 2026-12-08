import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    wildBindingChance, wildBindingHasStatus, wildBindingSeal, wildBindingSuccess, WILD_BINDING_SEALS,
    type WildBindingSealId,
} from './wild-binding.js';

const chance = (rarity: string, hpPercent: number, sealId: WildBindingSealId, extra: {
    resolvePercent?: number; hasStatus?: boolean; failedAttempts?: number;
} = {}) => wildBindingChance({ rarity, hpPercent, resolvePercent: extra.resolvePercent ?? 100, sealId,
    hasStatus: extra.hasStatus, failedAttempts: extra.failedAttempts });

describe('wild binding balance contract', () => {
    it('holds five seals of ascending strength', () => {
        assert.deepEqual(WILD_BINDING_SEALS.map((seal) => seal.id),
            ['beast-seal-worn', 'beast-seal-reinforced', 'beast-seal-tempered', 'beast-seal-master', 'beast-seal-ancient']);
        assert.deepEqual(WILD_BINDING_SEALS.map((seal) => seal.power), [1, 1.3, 1.6, 2, 2.5]);
        assert.equal(wildBindingSeal('made-up-seal'), null);
    });

    it('prices the published odds table: rarity × how weakened × seal strength', () => {
        // Full HP, 50%, 25%, 10% HP; no status, no calming, no failed seals.
        const row = (rarity: string, sealId: WildBindingSealId) => [100, 50, 25, 10].map((hp) => chance(rarity, hp, sealId));
        assert.deepEqual(row('standard', 'beast-seal-worn'), [12, 26, 33, 37]);
        assert.deepEqual(row('standard', 'beast-seal-tempered'), [19, 42, 53, 60]);
        assert.deepEqual(row('standard', 'beast-seal-ancient'), [30, 65, 83, 93]);
        assert.deepEqual(row('rare', 'beast-seal-ancient'), [21, 46, 58, 65]);
        assert.deepEqual(row('legendary', 'beast-seal-ancient'), [14, 29, 37, 42]);
        assert.deepEqual(row('mythic', 'beast-seal-ancient'), [9, 20, 25, 28]);
    });

    it('lets any seal be thrown at full HP, but a defeated pet cannot be bound', () => {
        for (const seal of WILD_BINDING_SEALS) assert.ok(chance('mythic', 100, seal.id) >= 5);
        assert.equal(chance('standard', 0, 'beast-seal-ancient'), 0);
    });

    it('rewards weakening more than waiting out rounds', () => {
        const calmedAtFullHp = chance('rare', 100, 'beast-seal-tempered', { resolvePercent: 1 });
        const weakened = chance('rare', 20, 'beast-seal-tempered');
        assert.ok(weakened > calmedAtFullHp + 10, `${weakened} vs ${calmedAtFullHp}`);
    });

    it('adds status, calming and failed-seal bonuses, each capped', () => {
        const plain = chance('rare', 50, 'beast-seal-worn');
        assert.equal(chance('rare', 50, 'beast-seal-worn', { hasStatus: true }), plain + 10);
        assert.equal(chance('rare', 50, 'beast-seal-worn', { resolvePercent: 55 }), plain + 4);
        assert.equal(chance('rare', 50, 'beast-seal-worn', { resolvePercent: 1 }), plain + 9);
        assert.equal(chance('rare', 50, 'beast-seal-worn', { resolvePercent: 0 }), plain + 10);
        assert.equal(chance('rare', 50, 'beast-seal-worn', { failedAttempts: 2 }), plain + 10);
        assert.equal(chance('rare', 50, 'beast-seal-worn', { failedAttempts: 50 }), plain + 25);
        assert.equal(chance('standard', 1, 'beast-seal-ancient', { hasStatus: true, failedAttempts: 9, resolvePercent: 0 }), 95);
    });

    it('counts only hindering conditions as a status bonus', () => {
        assert.equal(wildBindingHasStatus([{ kind: 'stun', rounds: 1 }]), true);
        assert.equal(wildBindingHasStatus([{ kind: 'burn' }, { kind: 'haste' }]), true);
        assert.equal(wildBindingHasStatus([{ kind: 'haste' }, { kind: 'shield' }, { kind: 'steadfast' }]), false);
        assert.equal(wildBindingHasStatus(undefined), false);
        assert.equal(wildBindingHasStatus([null]), false);
    });

    it('can fail without a grant and makes the tutorial attempt certain', () => {
        assert.equal(wildBindingSuccess(25, .9), false);
        assert.equal(wildBindingSuccess(25, .1), true);
        assert.equal(wildBindingSuccess(100, .999), true);
    });
});
