import test from 'node:test';
import assert from 'node:assert/strict';
import { RESOURCE_NODES, RETIRED_RESOURCE_NODE_IDS, WORLD_BOSS_CRYSTAL_NODES, validResourceNodeTerrain, resourceNode } from '../../shared/resource-nodes.js';
import { WORLD_BOSS_CRYSTAL_MAX_NODES, WORLD_BOSS_HOLLOW_SHARDS_PER_TIER, WORLD_BOSS_MAX_WEAKENING_TIERS } from '../../shared/world-boss-event.js';
import { resourceActionsToday, resourceAttemptsToday, exploreActionsToday, readResourceGathering } from '../../shared/resource-gathering.js';
import { isPlayableWildSector } from '../../shared/sector-geo.js';
import { admitResourceAttempt, resolveResourceAttempt, mintResourceSeal, resourceAdmissionError, equipGatheringTool } from './_resource-gathering.js';
import type { OnlinePlayer } from '../_realtime/types.js';
import { countOwned, applyForge } from '../craft/_forge.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { applyCookRecipe, cookRecipe } from '../player/_cafeteria.js';
import { purchaseCatalogItem } from '../shop/_purchase.js';
import { FRACTURE_TEMPLATES, fractureTemplatePool } from '../../shared/fracture-chain.js';
import { WEEKLY_CATALOG, snapshotCounters, computeProgress } from '../missions/_weekly-board.js';
const now = Date.parse('2026-10-07T12:00:00Z');
const node = resourceNode('resource-17')!;
const player: OnlinePlayer = { name: 'miner', displayName: 'Miner', sector: node.sector, tile: node.approach, lastSeenAt: now, connectedAt: now, pendingAttacker: null, character: null, movementSeq: 4 };
const base = () => ({ name: 'miner', level: 100, ryo: 999999, fateShards: 500, inventory: [] as string[], itemStacks: [] as { itemId: string; count: number }[], equipment: { pickaxe: 'tool-golden-pickaxe' } });

test('each activity admits its 50th attempt independently and blocked starts do not spend tools', () => {
    for (const activity of ['mining', 'fishing'] as const) {
        const site = RESOURCE_NODES.find(candidate => candidate.activity === activity && candidate.difficulty === 1)!;
        const presence = { ...player, sector: site.sector, tile: site.approach };
        const c = { ...base(), equipment: { pickaxe: 'tool-golden-pickaxe', fishingPole: 'tool-golden-fishing-pole' },
            serverExploreDate: '2026-10-07', serverExploresToday: 100,
            resourceGathering: { date: '2026-10-07', [`${activity}AttemptsToday`]: 49 } };
        assert.equal(resourceAdmissionError(c, site, now, true), null);
        const seal = mintResourceSeal(c, site, `last-${activity}`, 'relaxed', presence, now);
        const admitted = admitResourceAttempt(c, seal, now)!;
        const cancelled = resolveResourceAttempt(admitted, seal.id, { cancel: true }, presence, now + 5000, seal);
        assert.ok(cancelled.ok); if (!cancelled.ok) return;
        assert.equal(resourceAttemptsToday(cancelled.character, activity, now), 50);
        assert.match(resourceAdmissionError(cancelled.character, site, now, true)!, /50/);
        const other = activity === 'mining' ? 'fishing' : 'mining';
        const otherSite = RESOURCE_NODES.find(candidate => candidate.activity === other && candidate.difficulty === 1)!;
        assert.equal(resourceAdmissionError(cancelled.character, otherSite, now, true), null);
        assert.equal(resourceAttemptsToday(cancelled.character, other, now), 0);
        assert.equal(exploreActionsToday(cancelled.character, now), 100);
        assert.equal(resourceAttemptsToday(c, activity, now), 49, 'original save is untouched');
    }
});

test('legacy attempts keep 10/3 XP while newly sealed attempts use 5/1 XP', () => {
    for (const version of [1, 2] as const) for (const success of [true, false]) {
        const fresh = mintResourceSeal(base(), node, `xp-${version}-${success}`, 'relaxed', player, now);
        assert.equal(fresh.rules.version, 2);
        const seal = { ...fresh, rules: { ...fresh.rules, version }, successDraw: success ? 0 : .999 };
        const admitted = admitResourceAttempt(base(), seal, now)!;
        const settled = resolveResourceAttempt(admitted, seal.id, {}, player, now + 5000, seal);
        assert.ok(settled.ok); if (!settled.ok) return;
        assert.equal(settled.receipt.xp, version === 1 ? (success ? 10 : 3) : (success ? 5 : 1));
        const replay = resolveResourceAttempt(settled.character, seal.id, {}, player, now + 6000, seal);
        assert.ok(replay.ok); if (replay.ok) assert.deepEqual(replay.character, settled.character);
    }
});

test('an attempt settling after midnight retains its charged day and does not consume the new day', () => {
    const before = Date.parse('2026-10-07T23:59:58Z'), after = before + 5000;
    const old = { ...base(), resourceGathering: { date: '2026-10-07', miningAttemptsToday: 49, fishingAttemptsToday: 50 } };
    const seal = { ...mintResourceSeal(old, node, 'midnight-attempt', 'relaxed', player, before), successDraw: 0 };
    const admitted = admitResourceAttempt(old, seal, before)!;
    const settled = resolveResourceAttempt(admitted, seal.id, {}, player, after, seal);
    assert.ok(settled.ok); if (!settled.ok) return;
    assert.equal(readResourceGathering(settled.character.resourceGathering).miningAttemptsToday, 50);
    assert.equal(resourceAttemptsToday(settled.character, 'mining', after), 0);
    const next = admitResourceAttempt(settled.character, mintResourceSeal(settled.character, node, 'new-day-attempt', 'relaxed', player, after), after)!;
    assert.equal(resourceAttemptsToday(next, 'mining', after), 1);
    assert.equal(resourceAttemptsToday(next, 'fishing', after), 0);
});
test('older open tabs keep receiving formations their deployed client can render', () => {
    for (const difficulty of [1, 4, 7] as const) {
        for (let i = 0; i < 20; i++) {
            const seal = mintResourceSeal(base(), { ...node, difficulty }, `old-tab-${i}`, 'active', player, now, false);
            assert.ok((difficulty === 1 ? [0, 1] : [2]).includes(seal.template));
        }
    }
});
test('every new formation preserves extraction, quality, trace rewards, XP and one action per attempt', () => {
    for (const difficulty of [1, 4, 7] as const) {
        const site = RESOURCE_NODES.find(n => n.activity === 'mining' && n.difficulty === difficulty && (difficulty === 1 || n.trace))!;
        const presence = { ...player, sector: site.sector, tile: site.approach };
        for (const template of fractureTemplatePool(difficulty)) {
            const c = { ...base(), resourceGathering: { miningXp: 3200 } };
            const seal = { ...mintResourceSeal(c, site, `vein-${difficulty}-${template}`, 'active', presence, now), template, successDraw: 0, qualityDraw: .999, traceDraw: 0 };
            const admitted = admitResourceAttempt(c, seal, now)!;
            assert.equal(readResourceGathering(admitted.resourceGathering).active?.toolId, 'tool-golden-pickaxe');
            const result = resolveResourceAttempt(admitted, seal.id, { placements: Array.from({ length: FRACTURE_TEMPLATES[template].charges }, (_, i) => i) }, presence, now + 4000, seal);
            assert.ok(result.ok); if (!result.ok) continue;
            assert.equal(result.receipt.outcome, 'success'); assert.equal(result.receipt.performance, 10);
            assert.equal(result.receipt.xp, 5); assert.equal(result.receipt.grade, site.ceiling);
            assert.equal(countOwned(result.character, result.receipt.itemId!), 1);
            if (site.trace) { assert.ok(result.receipt.traceId); assert.equal(countOwned(result.character, result.receipt.traceId!), 1); }
            assert.equal(resourceActionsToday(result.character, now), 1);
            assert.equal(readResourceGathering(result.character.resourceGathering).nodes[site.id].attempts, 1);
            const replay = resolveResourceAttempt(result.character, seal.id, {}, presence, now + 5000);
            assert.ok(replay.ok); if (replay.ok) assert.deepEqual(replay.character, result.character);
        }
    }
});
test('failed mining reports fracture damage separately from the unchanged extraction roll', () => {
    for (const [placements, reason] of [[[0, 2], 'fracture'], [[0, 1], 'extraction']] as const) {
        const seal = { ...mintResourceSeal(base(), node, `failure-${reason}`, 'active', player, now), template: 0, successDraw: .999 };
        const admitted = admitResourceAttempt(base(), seal, now)!;
        const result = resolveResourceAttempt(admitted, seal.id, { placements }, player, now + 4000, seal);
        assert.ok(result.ok); if (!result.ok) continue;
        assert.equal(result.receipt.miningFailure, reason); assert.equal(result.receipt.outcome, 'failed');
        assert.equal(result.receipt.itemId, undefined); assert.equal(result.receipt.xp, 1);
        assert.equal(resourceActionsToday(result.character, now), 1);
    }
});
test('real fishing and mining settlements advance their weekly goals exactly once, including at max skill', () => {
    for (const activity of ['fishing', 'mining'] as const) {
        const site = RESOURCE_NODES.find((n) => n.activity === activity)!;
        const presence = { ...player, sector: site.sector, tile: site.approach };
        const character = { ...base(), resourceGathering: { fishingXp: 3200, miningXp: 3200 },
            equipment: { pickaxe: 'tool-golden-pickaxe', fishingPole: 'tool-golden-fishing-pole' } };
        const counter = activity === 'fishing' ? 'fishingXp' : 'miningXp';
        const mission = WEEKLY_CATALOG.find((m) => m.counter === counter)!;
        const baseline = snapshotCounters(character);
        for (const outcome of ['success', 'failed', 'cancelled'] as const) {
            const seal = { ...mintResourceSeal(character, site, `weekly-${activity}-${outcome}`, 'relaxed', presence, now),
                successDraw: outcome === 'success' ? 0 : .999, traceDraw: 1 };
            const admitted = admitResourceAttempt(character, seal, now)!;
            assert.ok(admitted);
            const settled = resolveResourceAttempt(admitted, seal.id, { cancel: outcome === 'cancelled' }, presence, now + 5000, seal);
            assert.ok(settled.ok); if (!settled.ok) continue;
            const earned = outcome === 'success' ? 5 : outcome === 'failed' ? 1 : 0;
            assert.equal(computeProgress(mission, baseline, settled.character), earned);
            const replay = resolveResourceAttempt(settled.character, seal.id, {}, presence, now + 6000);
            assert.ok(replay.ok); if (!replay.ok) continue;
            assert.equal(computeProgress(mission, baseline, replay.character), earned);
        }
    }
});
test('all 92 active nodes have reviewed water/rock targets and walkable adjacent approaches', () => {
    assert.equal(RESOURCE_NODES.length, 92); // + 8 Cinderhold seams (2026-11-08)
    assert.equal(new Set(RESOURCE_NODES.map(n => n.id)).size, 92);
    assert.equal(RESOURCE_NODES.filter(n => n.activity === 'fishing').length, 36, 'fishing tripled from 12');
    for (const n of RESOURCE_NODES) {
        assert.ok(validResourceNodeTerrain(n), n.id);
        const distance = Math.abs(n.target % 12 - n.approach % 12) + Math.abs(Math.floor(n.target / 12) - Math.floor(n.approach / 12));
        assert.equal(distance, 1, n.id);
    }
});
test('sectors without suitable terrain need no node, and historical IDs keep their meaning', () => {
    // The node id is its index in the placement list, and saved gathering state
    // is keyed by it, so the 2026-10-14 world-wide pass only APPENDED.
    assert.deepEqual([1, 13, 17, 24].map(i => { const n = resourceNode(`resource-${i}`)!; return [n.sector, n.activity, n.name]; }), [
        [2, 'fishing', 'Dockside shoal'], [2, 'mining', 'Harbor iron seam'], [29, 'mining', 'Highpass iron seam'], [60, 'mining', 'Obsidian heart'],
    ]);
    for (let sector = 1; sector <= 66; sector++) {
        if (!isPlayableWildSector(sector)) continue;
        assert.equal(RESOURCE_NODES.some(n => n.sector === sector), ![50, 52, 60, 62, 65].includes(sector), `sector ${sector}`);
    }
    // Nothing shares a tile with another node or a world-boss crystal vein.
    const all = [...RESOURCE_NODES, ...WORLD_BOSS_CRYSTAL_NODES];
    const tiles = all.flatMap(n => [`${n.sector}:${n.target}`, `${n.sector}:${n.approach}`]);
    const ordinaryNew = RESOURCE_NODES.filter(n => Number(n.id.slice(9)) > 24).flatMap(n => [`${n.sector}:${n.target}`, `${n.sector}:${n.approach}`]);
    for (const tile of ordinaryNew) assert.equal(tiles.filter(t => t === tile).length, 1, tile);
});

test('retired sites reject new admission while previously sealed attempts settle and replay once', () => {
    assert.equal(RETIRED_RESOURCE_NODE_IDS.length, 12); // + 5 seams buried by the half-sector gate villages (2026-12-26)
    for (const id of RETIRED_RESOURCE_NODE_IDS) {
        const retired = resourceNode(id)!;
        assert.ok(retired, `${id} remains available to historical saves`);
        assert.equal(RESOURCE_NODES.some(n => n.id === id), false);
        const character = base(), presence = { ...player, sector: retired.sector, tile: retired.approach };
        assert.match(resourceAdmissionError(character, retired, now)!, /no longer available/);
        // Simulate a seal admitted before the terrain correction deployed.
        const seal = { ...mintResourceSeal(character, retired, `historical-${id}`, 'relaxed', presence, now), successDraw: 0, traceDraw: 1 };
        const admitted = admitResourceAttempt(character, seal, now)!;
        const result = resolveResourceAttempt(admitted, seal.id, {}, presence, now + 5000, seal);
        assert.ok(result.ok); if (!result.ok) return;
        assert.equal(result.receipt.outcome, 'success');
        assert.equal(result.receipt.xp, 5);
        assert.equal(countOwned(result.character, 'gather-iron-sand'), 1);
        assert.equal(resourceActionsToday(result.character, now), 1);
        const replay = resolveResourceAttempt(result.character, seal.id, {}, presence, now + 6000);
        assert.ok(replay.ok); if (!replay.ok) return;
        assert.equal(replay.replayed, true);
        assert.deepEqual(replay.character, result.character);
    }
});
test('world-boss Hollow Shard veins can fill every weakening tier', () => {
    const capped = { ...base(), resourceGathering: { date: '2026-10-07', miningXp: 3200, miningAttemptsToday: 50 } };
    assert.match(resourceAdmissionError(capped, WORLD_BOSS_CRYSTAL_NODES[0], now, true)!, /50 mining/);
    assert.equal(WORLD_BOSS_CRYSTAL_NODES.length, WORLD_BOSS_CRYSTAL_MAX_NODES);
    assert.equal(new Set(WORLD_BOSS_CRYSTAL_NODES.map(n => n.id)).size, WORLD_BOSS_CRYSTAL_NODES.length);
    const sitesPerSector = new Map<number, number>();
    for (const n of WORLD_BOSS_CRYSTAL_NODES) {
        assert.ok(n.worldBossCrystal, n.id);
        assert.ok(validResourceNodeTerrain(n), n.id);
        const distance = Math.abs(n.target % 12 - n.approach % 12) + Math.abs(Math.floor(n.target / 12) - Math.floor(n.approach / 12));
        assert.equal(distance, 1, n.id);
        sitesPerSector.set(n.sector, (sitesPerSector.get(n.sector) ?? 0) + 1);
    }
    assert.ok([...sitesPerSector.values()].every(count => count >= 2));
    assert.equal(Math.floor(WORLD_BOSS_CRYSTAL_NODES.length / WORLD_BOSS_HOLLOW_SHARDS_PER_TIER), WORLD_BOSS_MAX_WEAKENING_TIERS);
});
test('failed and cancelled attempts spend only the mining allowance and all three charges', () => {
    let c: Record<string, unknown> = { ...base(), serverExploreDate: '2026-10-07', serverExploresToday: 100, resourceGathering: { date: '2026-10-07', miningAttemptsToday: 47 } };
    for (let i = 0; i < 3; i++) {
        const seal = { ...mintResourceSeal(c, node, `attempt-number-${i}`, 'active', player, now + i * 5000), successDraw: .999 };
        c = admitResourceAttempt(c, seal, now + i * 5000)!;
        assert.equal(resourceAttemptsToday(c, 'mining', now), 48 + i);
        assert.equal(exploreActionsToday(c, now), 100);
        assert.equal(resourceAttemptsToday(c, 'fishing', now), 0);
        const result = resolveResourceAttempt(c, seal.id, i === 1 ? { cancel: true } : { placements: [0, 1] }, player, now + i * 5000 + 3000, seal);
        assert.ok(result.ok); if (!result.ok) return;
        assert.equal(result.receipt.outcome, i === 1 ? 'cancelled' : 'failed'); c = result.character;
    }
    assert.equal(readResourceGathering(c.resourceGathering).miningXp, 2);
    assert.equal(readResourceGathering(c.resourceGathering).nodes[node.id].attempts, 3);
    assert.match(resourceAdmissionError(c, node, now)!, /50 mining/);
});
test('resolution replay pays once and a level-up only improves the next attempt', () => {
    const c = { ...base(), resourceGathering: { miningXp: 99 } };
    const seal = { ...mintResourceSeal(c, node, 'one-successful-attempt', 'active', player, now), successDraw: 0, qualityDraw: .999 };
    const admitted = admitResourceAttempt(c, seal, now)!;
    const result = resolveResourceAttempt(admitted, seal.id, { placements: [0, 1] }, player, now + 5000, seal);
    assert.ok(result.ok); if (!result.ok) return;
    assert.equal(result.receipt.grade, 0);
    assert.equal(countOwned(result.character, 'gather-iron-sand'), 1);
    assert.equal(readResourceGathering(result.character.resourceGathering).miningXp, 104);
    assert.equal(readResourceGathering(result.character.resourceGathering).fishingXp, 0);
    const replay = resolveResourceAttempt(result.character, seal.id, { placements: [2, 3] }, player, now + 6000);
    assert.ok(replay.ok); if (!replay.ok) return;
    assert.equal(replay.replayed, true); assert.equal(replay.character, result.character);
    assert.equal(mintResourceSeal(result.character, node, 'another-attempt', 'active', player, now).skillLevel, 2);
});
test('movement, battle epoch and expiry close attempts without items or XP', () => {
    for (const [changed, at] of [[{ ...player, movementSeq: 6 }, now + 5000], [{ ...player, resourceEpoch: 1 }, now + 5000], [player, now + 90_000]] as const) {
        const seal = { ...mintResourceSeal(base(), node, 'interrupted-attempt', 'relaxed', player, now), successDraw: 0 };
        const c = admitResourceAttempt(base(), seal, now)!;
        const resolved = resolveResourceAttempt(c, seal.id, {}, changed, at, seal);
        assert.ok(resolved.ok); if (!resolved.ok) return;
        assert.equal(resolved.receipt.xp, 0); assert.equal(resolved.receipt.itemId, undefined);
        assert.equal(resourceActionsToday(resolved.character, now), 1);
    }
});

test('admitted difficulty, grade ceiling and reward family survive a node configuration change', () => {
    const character = { ...base(), resourceGathering: { miningXp: 3200 } };
    const formerNode = { ...node, difficulty: 7 as const, ceiling: 3 as const, family: 'gather-ember-ore' as const };
    for (const draw of [0, .9]) {
        const seal = { ...mintResourceSeal(character, formerNode, `sealed-rules-${draw}`, 'relaxed', player, now), successDraw: draw, qualityDraw: .999 };
        const admitted = admitResourceAttempt(character, seal, now)!;
        // The live node definition is a basic Iron Sand seam; this admitted
        // attempt must still use its former master-tier Ember Ore settings.
        const result = resolveResourceAttempt(admitted, seal.id, {}, player, now + 4000, seal);
        assert.ok(result.ok); if (!result.ok) return;
        assert.equal(result.receipt.outcome, draw === 0 ? 'success' : 'failed');
        assert.equal(result.receipt.itemId, draw === 0 ? 'gather-ember-ore-pristine' : undefined);
    }
});
test('gold tools cost exactly 50 shards with trade focus and equipped duplicates cannot be purchased', () => {
    const purchased = purchaseCatalogItem({ ...base(), equipment: {}, elderFocus: 'trade' }, 'tool-golden-pickaxe', 1);
    assert.ok(purchased.ok); if (!purchased.ok) return;
    assert.equal(purchased.item.totalCost, 50);
    const equipped = equipGatheringTool(purchased.character, 'tool-golden-pickaxe', false)!;
    assert.equal(countOwned(equipped, 'tool-golden-pickaxe'), 0);
    assert.equal(purchaseCatalogItem(equipped, 'tool-golden-pickaxe', 1).ok, false);
});

test('public attempts hide reward rolls and missing or mismatched journals cannot grant rewards', () => {
    const seal = { ...mintResourceSeal(base(), node, 'private-reward-rolls', 'relaxed', player, now), successDraw: 0 };
    const admitted = admitResourceAttempt(base(), seal, now)!;
    const publicAttempt = readResourceGathering(admitted.resourceGathering).active!;
    for (const key of ['successDraw', 'qualityDraw', 'traceDraw', 'rules', 'authorityEpoch'])
        assert.equal(Object.hasOwn(publicAttempt, key), false, key);
    for (const unavailable of [undefined, { ...seal, id: 'another-attempt-id' }]) {
        const refused = resolveResourceAttempt(admitted, seal.id, {}, player, now + 4000, unavailable);
        assert.equal(refused.ok, false);
    }
    const cancelled = resolveResourceAttempt(admitted, seal.id, { cancel: true }, player, now + 4000);
    assert.ok(cancelled.ok); if (!cancelled.ok) return;
    assert.equal(cancelled.receipt.outcome, 'cancelled'); assert.equal(cancelled.receipt.xp, 0);
    assert.equal(cancelled.receipt.itemId, undefined);
    const expired = resolveResourceAttempt(admitted, seal.id, {}, player, now + 90_000);
    assert.ok(expired.ok); if (!expired.ok) return;
    assert.equal(expired.receipt.outcome, 'expired'); assert.equal(expired.receipt.xp, 0);
});
test('retired weapon recipes are refused; high-grade fish uses eight units and respects output cap', () => {
    const weapon = Object.values(ITEM_CATALOG).find(item => item.rarity === 'epic' && item.slot === 'hand' && item.weaponEp != null && !item.id.startsWith('named-') && !item.id.includes('step'))!;
    const c = { ...base(), itemStacks: [{ itemId: 'hunt-torn-hide', count: 2000 }, { itemId: 'gather-iron-sand-fine', count: 100 },
        { itemId: 'gather-heartwood-bark', count: 3 }, { itemId: 'gather-binding-fiber', count: 9 }, { itemId: 'gather-stormglass-shard-fine', count: 2 }] };
    assert.equal(applyForge(c, 'weapon', weapon.id, 1), null);
    // Owner ruling 2026-12-23: epic weapons are built from a schematic, so the old
    // recipe stays refused even with its ore grade held.
    assert.equal(applyForge({ ...c, itemStacks: [...c.itemStacks, { itemId: 'gather-iron-sand-superior', count: 27 }] }, 'weapon', weapon.id, 1), null);
    const recipe = cookRecipe('fish-rations-pristine')!;
    const kitchen = { ...base(), itemStacks: [{ itemId: 'gather-river-fish-pristine', count: 16 }, { itemId: 'gather-field-herb', count: recipe.herbs * 2 }, { itemId: 'gather-heartwood-bark', count: 4 }] };
    const cook = applyCookRecipe(kitchen, recipe, now); assert.ok(cook.ok); if (!cook.ok) return;
    assert.equal(cook.cooked, 20); assert.equal(countOwned(cook.character, 'gather-river-fish-pristine'), 8);
    const twice = applyCookRecipe(cook.character, recipe, now); assert.ok(twice.ok); if (!twice.ok) return;
    assert.equal(twice.dailyCooked, 40); assert.equal(applyCookRecipe(twice.character, recipe, now).ok, false);
});
