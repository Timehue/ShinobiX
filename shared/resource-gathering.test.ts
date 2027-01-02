import test from 'node:test';
import assert from 'node:assert/strict';
import { RESOURCE_ACTIVITIES, resourceQualityWeights, resourceQuality, resourceSuccessRate, resourceActionsToday, resourceAttemptsToday, exploreActionsToday, resourceNodeState } from './resource-gathering.js';
import { initializeGatheringTool, useGatheringTool, gatheringToolRemaining } from './gathering-tools.js';
import { FRACTURE_TEMPLATES, fractureTemplatePool, solveFractureChain } from './fracture-chain.js';

test('every level improves success and cumulative quality at each site ceiling', () => {
    for (const ceiling of [0, 1, 2, 3] as const) {
        let previous = [100, 0, 0, 0];
        for (let level = 1; level <= 10; level++) {
            const weights = resourceQualityWeights(level, ceiling);
            assert.ok(Math.abs(weights.reduce((a, b) => a + b) - 100) < 1e-8);
            for (let grade = 1; grade <= 3; grade++) {
                assert.ok(weights.slice(grade).reduce((a, b) => a + b) >= previous.slice(grade).reduce((a, b) => a + b) - 1e-8);
            }
            assert.ok(weights.every((weight, grade) => grade <= ceiling || weight === 0));
            assert.ok(resourceSuccessRate(level, 1) >= resourceSuccessRate(Math.max(1, level - 1), 1));
            previous = weights;
        }
    }
    assert.deepEqual(resourceQualityWeights(10, 1), [15, 85, 0, 0]);
    assert.equal(resourceQuality(1, 3, .999999), 0);
    assert.equal(resourceSuccessRate(10, 1, 10), 95);
});
test('mixed actions, midnight and exactly-ten-minute refill boundaries', () => {
    const now = Date.parse('2026-10-07T23:59:59Z');
    const c = { serverExploreDate: '2026-10-07', serverExploresToday: 70, resourceGathering: { date: '2026-10-07', attemptsToday: 30 } };
    assert.equal(resourceActionsToday(c, now), 100);
    assert.equal(resourceActionsToday(c, now + 1000), 0);
    assert.deepEqual(resourceNodeState({ attempts: 3, refillAt: now + 600_000 }, now + 599_999), { attempts: 3, refillAt: now + 600_000 });
    assert.equal(resourceNodeState({ attempts: 3, refillAt: now + 600_000 }, now + 600_000).attempts, 0);
});
test('125th basic use is admitted and breaks; re-equip cannot reset uses; gold is permanent', () => {
    let c: Record<string, unknown> = initializeGatheringTool({ equipment: { pickaxe: 'tool-basic-pickaxe' } }, 'tool-basic-pickaxe');
    assert.equal(gatheringToolRemaining(c, 'tool-basic-pickaxe'), 125);
    for (let i = 0; i < 124; i++) { const use = useGatheringTool(c, 'pickaxe')!; assert.equal(use.broke, false); c = use.character; }
    assert.equal(gatheringToolRemaining(c, 'tool-basic-pickaxe'), 1);
    const last = useGatheringTool(c, 'pickaxe')!;
    assert.equal(last.broke, true);
    assert.equal(useGatheringTool(last.character, 'pickaxe'), null);
    assert.equal(useGatheringTool({ ...last.character, equipment: { pickaxe: 'tool-basic-pickaxe' } }, 'pickaxe'), null);
    const gold = { equipment: { pickaxe: 'tool-golden-pickaxe' } };
    assert.equal(useGatheringTool(gold, 'pickaxe')!.character, gold);
});

test('independent counters start fresh for legacy saves and reset together at UTC midnight', () => {
    const now = Date.parse('2026-11-03T23:59:59Z');
    const legacy = { serverExploreDate: '2026-11-03', serverExploresToday: 100,
        resourceGathering: { date: '2026-11-03', attemptsToday: 100, miningXp: 700 } };
    assert.equal(exploreActionsToday(legacy, now), 100);
    for (const activity of RESOURCE_ACTIVITIES) assert.equal(resourceAttemptsToday(legacy, activity, now), 0);
    const migrated = { ...legacy, resourceGathering: { ...legacy.resourceGathering,
        miningAttemptsToday: 50, fishingAttemptsToday: 49, harvestingAttemptsToday: 12, woodcuttingAttemptsToday: 7 } };
    assert.equal(resourceAttemptsToday(migrated, 'mining', now), 50);
    assert.equal(resourceAttemptsToday(migrated, 'fishing', now), 49);
    assert.equal(resourceAttemptsToday(migrated, 'harvesting', now), 12);
    assert.equal(resourceAttemptsToday(migrated, 'woodcutting', now), 7);
    assert.equal(exploreActionsToday(migrated, now + 1000), 0);
    for (const activity of RESOURCE_ACTIVITIES) assert.equal(resourceAttemptsToday(migrated, activity, now + 1000), 0);
});
test('every fracture formation has a clean solution, legal partial paths and destructive overlap', () => {
    FRACTURE_TEMPLATES.forEach((template, index) => {
        assert.equal(template.faces, template.faults.length);
        for (const site of template.sites) {
            assert.equal(new Set(site.path).size, site.path.length, `${template.name}: path cannot hit itself`);
            assert.ok(site.path.every(face => Number.isInteger(face) && face >= 0 && face < template.faces));
        }
        const solutions: number[][] = [];
        function visit(selected: number[]) {
            if (selected.length === template.charges) {
                const result = solveFractureChain(index, selected)!;
                if (!result.destroyed && result.exposed === template.faces) solutions.push(selected);
                return;
            }
            template.sites.forEach((_, site) => { if (!selected.includes(site)) visit([...selected, site]); });
        }
        visit([]); assert.ok(solutions.length > 0, template.name);
        assert.equal(solveFractureChain(index, Array(template.charges).fill(0)), null);
        assert.equal(solveFractureChain(index, [999]), null);
    });
    assert.equal(solveFractureChain(0, [0, 2])!.destroyed, true);
    assert.equal(solveFractureChain(0, [0, 1])!.performance, 10);
});
test('Veinbreaking expands each tier without repointing historical attempt templates', () => {
    assert.deepEqual(FRACTURE_TEMPLATES.slice(0, 3).map(t => t.name), ['Twin seam', 'Split crown', 'Threefold core']);
    const basic = fractureTemplatePool(1), rich = fractureTemplatePool(4), master = fractureTemplatePool(7);
    assert.ok(basic.length >= 4); assert.ok(rich.length >= 4);
    assert.deepEqual(master, rich);
    for (const [pool, charges] of [[basic, 2], [rich, 3]] as const) {
        assert.equal(new Set(pool).size, pool.length);
        for (const index of pool) assert.equal(FRACTURE_TEMPLATES[index].charges, charges);
    }
});
