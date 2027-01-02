import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateHollowGateShrineRun } from './hollow-gate-dungeon';
import { hollowGateDeepStairCap, hollowGateStairStakes } from './hollow-gate-descent';
import { hollowGateRunMaxFloor } from './hollow-gate-variant';
import { hollowGateFloorProfile } from './hollow-gate-presentation';
import { hollowGateSeededFloor } from '../../../api/hollow-gate/_seeded-floor';
import { validateHollowGateFloorManifest } from '../../../api/hollow-gate/_floor-manifest';
import { HOLLOW_GATE_WEEKLY_AFFIXES, hollowGateAffixFloorExtras } from '../../../shared/hollow-gate-depth';
import type { Character } from '../types/character';

// floor-seal redraws every floor from the run's seed and refuses a board that
// differs, so the browser must draw exactly what the server draws: on the deep
// floors and with each weekly affix's extra traps and elites.

const DIMS = { width: 31, height: 21 };

for (const affix of [undefined, ...HOLLOW_GATE_WEEKLY_AFFIXES.map((a) => a.id)]) {
    test(`browser and server draw the same deep floors (${affix ?? 'no affix'})`, () => {
        for (const [floor, depthCap] of [[1, undefined], [5, undefined], [6, 10], [10, 10], [14, 15], [20, 20]] as const) {
            const seed = `parity-${affix ?? 'none'}-${floor}`;
            const run = generateHollowGateShrineRun(floor, undefined, seed, false, true, 'auto', DIMS, { depthCap, affixId: affix });
            const floorDepth = depthCap ?? 5;
            assert.equal(hollowGateRunMaxFloor(run), floorDepth, `floor ${floor} keeps its block cap`);
            const server = hollowGateSeededFloor({ seed, floorDepth, floorWidth: DIMS.width, floorHeight: DIMS.height, weeklyAffixId: affix }, floor, run);
            assert.ok(server, `floor ${floor}: the server recognises the browser's board`);
            const manifest = validateHollowGateFloorManifest({ floor, finalFloor: floor >= floorDepth, width: run.width, height: run.height,
                playerX: run.playerX, playerY: run.playerY, tiles: run.tiles, extras: hollowGateAffixFloorExtras(affix) });
            assert.equal(manifest.ok, true, `floor ${floor}: ${manifest.ok ? '' : manifest.reason}`);
            assert.equal(run.tiles.some((t) => t.kind === 'boss'), floor === floorDepth, `floor ${floor}: a boss only on the block floor`);
        }
    });
}

test('an affixed board is refused on a run without that affix', () => {
    const seed = 'affix-mismatch';
    const run = generateHollowGateShrineRun(3, undefined, seed, false, true, 'auto', DIMS, { affixId: 'thorned-halls' });
    assert.equal(hollowGateSeededFloor({ seed, floorDepth: 5, floorWidth: DIMS.width, floorHeight: DIMS.height }, 3, run), null);
});

test('the deep stair is offered only below a standard block boss', () => {
    const at5 = generateHollowGateShrineRun(5, undefined, 'stair', false, true, 'auto', DIMS);
    assert.equal(hollowGateDeepStairCap(at5), 10);
    const at20 = generateHollowGateShrineRun(20, undefined, 'stair', false, true, 'auto', DIMS, { depthCap: 20 });
    assert.equal(hollowGateDeepStairCap(at20), null);
    const event = generateHollowGateShrineRun(3, { id: 'event', label: 'Mirror Trial', maxFloor: 3 }, 'stair', false, true, 'auto', DIMS);
    assert.equal(hollowGateDeepStairCap(event), null);
});

test('the staircase names what is safe, what is at risk and what the next floor adds', () => {
    const run = { ...generateHollowGateShrineRun(9, undefined, 'stakes', false, true, 'auto', DIMS, { depthCap: 10, affixId: 'iron-hide' }),
        entryCurrencies: { ryo: 100, hollowShards: 10 } };
    const character = { ryo: 500, hollowShards: 30, hollowGateDepthMilestones: [] } as unknown as Character;
    const stakes = hollowGateStairStakes(character, run, 10, 10);
    assert.match(stakes, /^SAFE: /m);
    assert.match(stakes, /AT RISK if you fall: 200 ryo and 10 Hollow Shards/);
    assert.match(stakes, /A boss guards Floor 10\./);
    assert.match(stakes, /First arrival pays 10 Fate Shards and 150 Hollow Shards/);
    assert.match(stakes, /Iron Hide/);
    assert.doesNotMatch(stakes, /\bXP\b/);
    const partial = hollowGateStairStakes({ ...character, ryo: 100, hollowShards: 10, auraDust: 13, auraStones: 4,
        boneCharms: 5, honorSeals: 2, fateShards: 1 }, run, 10, 10);
    for (const loss of ['7 Aura Dust', '2 Aura Stones', '3 Bone Charms', '1 Honor Seal', '1 Fate Shard']) assert.ok(partial.includes(loss), loss);
    assert.doesNotMatch(partial, /none of this run/);
    const claimed = hollowGateStairStakes({ ...character, hollowGateDepthMilestones: [10] } as Character, run, 10, 10);
    assert.doesNotMatch(claimed, /First arrival/);
});

test('deep floors loop the five painted depths', () => {
    assert.equal(hollowGateFloorProfile(6).name, hollowGateFloorProfile(1).name);
    assert.equal(hollowGateFloorProfile(10).name, hollowGateFloorProfile(5).name);
    assert.equal(hollowGateFloorProfile(20).name, hollowGateFloorProfile(5).name);
});
