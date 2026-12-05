import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAILED_BEASTS, tailBandForHallTier, tailedBeast, tailedBeastArt, tailedBeastForClan } from '../../shared/tailed-beasts.js';
import { validateBossTransformationPlan } from '../../shared/boss-transformations.js';
import { getFloor, tailedBeastFloor, TAILED_BEAST_FLOOR_BASE } from './_floor-catalog.js';
import { validateFloor } from './_floor-validate.js';
import { tailedBeastRagePlan, towerBossTransformation, towerBossTransformationProblems } from './_boss-forms.js';
import { requireEnemyTemplate } from './_enemy-templates.js';
import { existsSync } from 'node:fs';
import { TAILED_BEAST_IDS } from '../../shared/tailed-beast-art.js';

/*
 * Phase 4 (docs/clan-objectives-plan.md): nine tailed beasts, one to nine
 * tails, fought as Clan Bosses. The owner ruled each beast gets its own painted
 * art, and none joins the rotation before it does.
 */

test('there are nine distinct beasts, one for each tail count', () => {
    assert.deepEqual(TAILED_BEASTS.map((b) => b.tails), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(new Set(TAILED_BEASTS.map((b) => b.id)).size, 9);
    assert.equal(new Set(TAILED_BEASTS.map((b) => b.name)).size, 9);
    assert.equal(tailedBeast(9)?.id, 'eclipse-wolf');
    assert.equal(tailedBeast(10), undefined);
    const art = Object.values(tailedBeastArt(TAILED_BEASTS[0]!));
    assert.equal(new Set(art).size, 4, 'portrait, sprite and both rage images are separate files');
    assert.deepEqual([...TAILED_BEAST_IDS], TAILED_BEASTS.map((b) => b.id), 'the client id list matches the catalog, in tail order');
});

test('a hall faces only its band of beasts, and every beast in the band comes up', () => {
    assert.deepEqual([0, 1, 2, 3, 4].map(tailBandForHallTier), [0, 0, 0, 1, 2]);
    for (const [tier, band] of [[2, [1, 2, 3]], [3, [4, 5, 6]], [4, [7, 8, 9]]] as const) {
        const seen = new Set<number>();
        for (let week = 1; week <= 52; week++) {
            const beast = tailedBeastForClan(tier, `2027-W${String(week).padStart(2, '0')}`);
            assert.ok((band as readonly number[]).includes(beast.tails), `hall tier ${tier} met ${beast.tails} tails`);
            seen.add(beast.tails);
        }
        assert.deepEqual([...seen].sort(), [...band], `hall tier ${tier} meets all three of its beasts over a year`);
    }
    assert.equal(tailedBeastForClan(4, '2027-W10'), tailedBeastForClan(4, '2027-W10'), 'the same week gives the same beast');
});

test('every beast floor is valid, and more tails is harder', () => {
    let previous = { gates: 0, guards: 0, seals: 0 };
    for (const beast of TAILED_BEASTS) {
        const floor = tailedBeastFloor(beast);
        assert.deepEqual(validateFloor(floor), [], `${beast.id} floor`);
        assert.equal(floor.id, TAILED_BEAST_FLOOR_BASE + beast.tails - 1);
        assert.equal(floor.boss?.transformation, `beast-rage-${beast.id}`);
        const now = {
            gates: floor.boss?.phases?.length ?? 0,
            guards: floor.enemies.reduce((sum, pod) => sum + pod.count, 0),
            seals: (floor.features ?? []).filter((f) => f.label === 'Seal Stone').length,
        };
        for (const key of ['gates', 'guards', 'seals'] as const) assert.ok(now[key] >= previous[key], `${beast.id}: ${key} never drops`);
        previous = now;
    }
    assert.ok(previous.seals > 2 && previous.gates > 3, 'the nine-tails has the most seals and gates');
});

test('every rage is a valid form that pays for its power', () => {
    for (const beast of TAILED_BEASTS) {
        const plan = tailedBeastRagePlan(beast);
        assert.deepEqual(validateBossTransformationPlan(plan, { allowSummon: true }), [], beast.id);
        const rage = plan.phases[0]!;
        assert.equal(rage.atHpPct, 50);
        assert.ok((rage.damageTakenMult ?? 1) > 1, `${beast.id} takes more damage while raging`);
        assert.equal(rage.mechanic?.kind, 'charged-strike');
        assert.equal(rage.sprite, tailedBeastArt(beast).rageSprite);
    }
});

test('every beast is playable, and every image it names is painted', () => {
    // Owner ruling 2026-12-02: beasts join the rotation in the change that adds
    // their art. This is that change, so each floor, rage and template resolves
    // and every file the art names exists.
    for (const beast of TAILED_BEASTS) {
        const floor = getFloor(TAILED_BEAST_FLOOR_BASE + beast.tails - 1);
        assert.equal(floor?.name, beast.name, `${beast.id} floor is registered`);
        assert.equal(towerBossTransformation(`beast-rage-${beast.id}`)?.id, `beast-rage-${beast.id}`, `${beast.id} rage is registered`);
        const template = requireEnemyTemplate(`beast-${beast.id}`);
        assert.equal(template.name, beast.name);
        assert.equal(template.visual, `beast-${beast.id}`);
        assert.equal(template.jutsu?.[0]?.element, beast.element);
        for (const path of [...Object.values(tailedBeastArt(beast)), `/clan-boss/${beast.id}-walk-v1.webp`]) {
            assert.ok(existsSync(`shinobij.client/public${path}`), `${beast.id}: ${path} is missing`);
        }
    }
    assert.deepEqual(towerBossTransformationProblems(), [], 'every registered form passes the form rules');
});
