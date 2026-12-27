import assert from 'node:assert/strict';
import test from 'node:test';
import { COAST_JOBS } from './coast-work.js';
import { COAST_RESOURCE_NODES } from './coast-resource-nodes.js';
import { coastExits, coastLayout, coastSite, OPEN_COAST_SECTOR_IDS } from './coast-world.js';
import { pathInMask, walkableInMask } from './sector-walk-mask.js';
import { resourceNode, resourceNodeOffer } from './resource-nodes.js';
import { questSite, QUEST_SITES, TWIN_WARD_GATHERING_LEVEL } from './quest-sites.js';
import { COAST_NET_RACK } from './sector-buildings.js';
import { coastRegionOf, COAST_REGION_COUNT } from './world-maps.js';

const activities = ['mining', 'fishing', 'harvesting'] as const;

function reachable(sector: number, tile: number) {
    const mask = coastLayout(sector)!.mask;
    assert.ok(walkableInMask(mask, tile), 'Standing cell ' + sector + '/' + tile);
    for (const exit of coastExits(sector)) assert.ok(pathInMask(mask, exit.tile, tile), exit.id + ' to ' + tile);
}
test('all coast profession nodes have stable ordinary identities and reachable work surfaces', () => {
    assert.equal(new Set(COAST_RESOURCE_NODES.map(node => node.id)).size, COAST_RESOURCE_NODES.length);
    for (const node of COAST_RESOURCE_NODES) {
        assert.equal(resourceNode(node.id), node);
        assert.equal(questSite(node.id), undefined);
        if (node.siteId) {
            assert.equal(coastSite(node.siteId)?.sector, node.sector);
        } else {
            const layout = coastLayout(node.sector)!;
            const target = layout.mask[Math.floor(node.target / 12)][node.target % 12];
            // A tree stand is a blocked cell with a tree painted on it. The mask
            // marks some painted trees as rock, so each one is reviewed by eye.
            assert.match(target, { mining: /^#$/, fishing: /^~$/, harvesting: /^\.$/, woodcutting: /^[T#]$/ }[node.activity], node.id);
            if (node.activity === 'woodcutting') {
                assert.equal(node.approach, node.target + 12, node.id + ' is worked from below');
                assert.equal(node.family, 'gather-timber', node.id);
                assert.equal(node.trace, node.difficulty === 1 ? undefined : 'gather-heartwood-bark', node.id);
            }
            if (node.activity === 'fishing') assert.ok(layout.water.includes(node.target), node.id);
            for (const site of Object.values(layout.sites)) {
                assert.ok(![site.approach, site.returnTile].some(tile => tile === node.target || tile === node.approach), node.id);
            }
        }
        assert.equal(resourceNodeOffer(node, Date.UTC(2026, 10, 25)).family, node.family);
        assert.equal(resourceNodeOffer(node, 0).difficulty, node.difficulty);
        reachable(node.sector, node.approach);
        assert.equal(Math.abs(node.target % 12 - node.approach % 12) + Math.abs(Math.floor(node.target / 12) - Math.floor(node.approach / 12)), 1);
        assert.ok(!coastExits(node.sector).some(exit => exit.tile === node.target || exit.tile === node.approach));
    }
});
test('ordinary gathering covers every skill tier', () => {
    for (const activity of [...activities, 'woodcutting'] as const) {
        const nodes = COAST_RESOURCE_NODES.filter(node => node.activity === activity);
        assert.deepEqual([...new Set(nodes.map(node => node.difficulty))], [1, 4, 7], activity);
    }
});
test('Whitecrown has beginner and intermediate training for every Twin Ward requirement', () => {
    const training = COAST_RESOURCE_NODES.filter(node => coastRegionOf(node.sector) === 4);
    const requirements = Object.values(QUEST_SITES).filter(site => site.id.startsWith('hushcrown-'));
    assert.equal(TWIN_WARD_GATHERING_LEVEL, 7);
    assert.equal(requirements.length, activities.length);
    for (const activity of activities) {
        assert.equal(requirements.find(site => site.activity === activity)?.level, TWIN_WARD_GATHERING_LEVEL);
        const levels = training.filter(node => node.activity === activity).map(node => node.difficulty);
        assert.deepEqual([...new Set(levels)].sort(), [1, 4], activity);
    }
});
test('each region has seven gathering sectors and reaches every activity within three trails', () => {
    const regionDifficulty = [1, 1, 4, 4, 7];
    for (let region = 1; region <= COAST_REGION_COUNT; region++) {
        const sectors = OPEN_COAST_SECTOR_IDS.filter(sector => coastRegionOf(sector) === region);
        const nodes = COAST_RESOURCE_NODES.filter(node => coastRegionOf(node.sector) === region);
        assert.ok(new Set(nodes.map(node => node.sector)).size >= 7, `region ${region} coverage`);
        for (const activity of [...activities, 'woodcutting'] as const) {
            // Whitecrown is bare rock above the tree line: nothing there to fell.
            if (activity === 'woodcutting' && region === 4) { assert.equal(nodes.filter(node => node.activity === activity).length, 0); continue; }
            const sources = nodes.filter(node => node.activity === activity && node.difficulty === regionDifficulty[region - 1]);
            assert.ok(new Set(sources.map(node => node.sector)).size >= 2, `region ${region} needs two ${activity} sectors`);
            const reached = new Set(sources.map(node => node.sector));
            for (let hop = 1; hop <= 3; hop++) {
                for (const sector of [...reached]) {
                    for (const { destinationSector } of coastExits(sector)) {
                        if (sectors.includes(destinationSector)) reached.add(destinationSector);
                    }
                }
            }
            for (const sector of sectors) assert.ok(reached.has(sector), `sector ${sector} is over three trails from ${activity}`);
        }
    }
});
test('every resident station and fieldwork step is reachable from each entrance', () => {
    for (const job of COAST_JOBS) {
        reachable(job.steps[0].sector, job.workerTile);
        for (const step of job.steps) reachable(step.sector, step.tile);
    }
    reachable(COAST_NET_RACK.sector, COAST_NET_RACK.approach);
});
