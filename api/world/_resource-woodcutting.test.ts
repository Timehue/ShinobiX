// Skysplit settlement (docs/plans/gear-schematics-plan.md Part A). The server
// replays the cuts from the sealed seed and pays graded Timber from the sealed
// rules and draws only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIMBER_NODES, resourceNodeAtLevel, validResourceNodeTerrain, type ResourceNode, type ResourceNodeLevel } from '../../shared/resource-nodes.js';
import { readResourceGathering, resourceAttemptsToday, RESOURCE_ACTIVITIES } from '../../shared/resource-gathering.js';
import { RESOURCE_TREE_ART, RESOURCE_TREE_TILES } from '../../shared/resource-node-terrain.js';
import { FLOOR_ART_VERSIONS } from '../../shared/sector-floor-layouts.js';
import { sectorArtKey } from '../../shared/sector-geo.js';
import { skysplitDemoEvents, skysplitSeed } from '../../shared/skysplit.js';
import { woodcuttingPayout } from '../../shared/woodcutting.js';
import { gatheringToolRemaining, initializeGatheringTool } from '../../shared/gathering-tools.js';
import { GATHERING_TOOL_SLOTS, combatEquipment } from '../../shared/gathering-tool-items.js';
import { admitResourceAttempt, mintResourceSeal, resolveResourceAttempt, resourceAdmissionError, type ResourceSeal } from './_resource-gathering.js';
import { countOwned } from '../craft/_forge.js';
import type { OnlinePlayer } from '../_realtime/types.js';

const now = Date.parse('2026-12-23T12:00:00Z');
const FIXED = { template: 3, hookAt: 2400 };
/** The settlement rules are proven on a stand-in on an unreviewed tile, added to
 * the live table for this test process only so the server can find it. */
const STAND_IN = { id: 'timber-test', name: 'Test Cedar', activity: 'woodcutting',
    sector: 9, approach: 40, target: 41, difficulty: 1, ceiling: 1, family: 'gather-timber', layoutVersion: 'test' } as ResourceNode;
const PLACED = TIMBER_NODES.length;
(TIMBER_NODES as ResourceNode[]).push(STAND_IN);
const tree = (level: ResourceNodeLevel): ResourceNode => resourceNodeAtLevel(STAND_IN, level);
const presenceAt = (node: ResourceNode): OnlinePlayer => ({ name: 'feller', displayName: 'Feller', sector: node.sector, tile: node.approach,
    lastSeenAt: now, connectedAt: now, pendingAttacker: null, character: null, movementSeq: 2 });
const base = (extra: Record<string, unknown> = {}) => ({ name: 'feller', level: 100, inventory: [] as string[],
    itemStacks: [] as { itemId: string; count: number }[], equipment: { axe: 'tool-golden-felling-axe' } as Record<string, string>,
    resourceGathering: { woodcuttingXp: 3200 }, ...extra });
function admit(node: ResourceNode, id: string, mode: 'active' | 'relaxed', draws: Partial<ResourceSeal>, character = base()) {
    const seal = { ...mintResourceSeal(character, node, id, mode, presenceAt(node), now), ...FIXED, ...draws };
    const admitted = admitResourceAttempt(character, seal, now);
    assert.ok(admitted, 'admitted');
    return { seal, admitted: admitted! };
}
const perfect = (level: ResourceNodeLevel) => skysplitDemoEvents(skysplitSeed(FIXED), level);

test('woodcutting is a fourth activity with its own slot, and the axe never reaches a fight', () => {
    assert.deepEqual([...RESOURCE_ACTIVITIES], ['fishing', 'mining', 'harvesting', 'woodcutting']);
    assert.ok(GATHERING_TOOL_SLOTS.includes('axe'));
    assert.deepEqual(combatEquipment({ hand: 'rustfang-kunai', axe: 'tool-basic-felling-axe' }), { hand: 'rustfang-kunai' });
});

test('every placed tree stands on a reviewed tile of the painting it was checked against', () => {
    const placed = TIMBER_NODES.slice(0, PLACED);
    assert.equal(PLACED, 17);
    assert.deepEqual(placed.map(node => node.id), placed.map((_, index) => `timber-${index + 1}`));
    for (const node of placed) {
        assert.equal(validResourceNodeTerrain(node), true, node.id);
        const beside = Math.abs(node.approach - node.target);
        assert.ok(beside === 12 || (beside === 1 && Math.floor(node.approach / 12) === Math.floor(node.target / 12)), `${node.id} stands beside its tree`);
        assert.equal(FLOOR_ART_VERSIONS[sectorArtKey(node.sector)], RESOURCE_TREE_ART[node.sector],
            `sector ${node.sector} was repainted: check its trees against the new painting`);
    }
    assert.equal(new Set(placed.map(node => `${node.sector}:${node.target}`)).size, PLACED);
    assert.deepEqual(Object.keys(RESOURCE_TREE_TILES).map(Number).sort((a, b) => a - b), [...new Set(placed.map(node => node.sector))].sort((a, b) => a - b));
});

test('a tree on a tile nobody reviewed is refused', () => {
    assert.equal(validResourceNodeTerrain(STAND_IN), false);
    assert.match(resourceAdmissionError(base(), tree(1), now, true)!, /no longer available/);
});

test('tree level sets the Timber ceiling and the Heartwood Bark chance', () => {
    assert.deepEqual([1, 4, 7].map(level => tree(level as ResourceNodeLevel).ceiling), [1, 2, 3]);
    assert.deepEqual([1, 4, 7].map(level => tree(level as ResourceNodeLevel).trace), [undefined, 'gather-heartwood-bark', 'gather-heartwood-bark']);
    assert.deepEqual(woodcuttingPayout({ level: 1, performance: 10, traceDraw: 0 }), { count: 2 });
    assert.deepEqual(woodcuttingPayout({ level: 4, performance: 9, traceDraw: 0.079 }), { count: 1, traceId: 'gather-heartwood-bark' });
    assert.deepEqual(woodcuttingPayout({ level: 4, performance: 9, traceDraw: 0.08 }), { count: 1 });
    assert.deepEqual(woodcuttingPayout({ level: 7, performance: 10, traceDraw: 0.149 }), { count: 2, traceId: 'gather-heartwood-bark' });
});

test('admission spends one axe use and one woodcutting attempt only', () => {
    const character = initializeGatheringTool(base({ equipment: { axe: 'tool-basic-felling-axe' } }), 'tool-basic-felling-axe');
    const node = tree(1);
    const seal = mintResourceSeal(character, node, 'sky-admission', 'active', presenceAt(node), now);
    assert.deepEqual([seal.activity, seal.toolId, seal.rules.family], ['woodcutting', 'tool-basic-felling-axe', 'gather-timber']);
    const admitted = admitResourceAttempt(character, seal, now)!;
    assert.deepEqual(readResourceGathering(admitted.resourceGathering).active?.wood, { level: 1 }, 'the client is told the log it will see');
    assert.equal(gatheringToolRemaining(admitted, 'tool-basic-felling-axe'), 124);
    assert.deepEqual(RESOURCE_ACTIVITIES.map(activity => resourceAttemptsToday(admitted, activity, now)), [0, 0, 0, 1]);
});

test('a perfect run pays two Timber of the sealed grade and 5 XP, once', () => {
    const node = tree(7), events = perfect(7);
    // qualityDraw 0.999 reaches the ceiling a level 7 tree allows a level 10 woodcutter.
    const { seal, admitted } = admit(node, 'sky-perfect', 'active', { successDraw: 0, traceDraw: 0, qualityDraw: 0.999 });
    const at = now + events.at(-1)!.at + 50;
    const result = resolveResourceAttempt(admitted, seal.id, { events }, presenceAt(node), at, seal);
    assert.ok(result.ok); if (!result.ok) return;
    assert.equal(result.receipt.outcome, 'success');
    assert.equal(result.receipt.performance, 10);
    assert.deepEqual(result.receipt.woodCuts, { launch: 2, splits: 7, billets: 8, splinters: 0, glances: 0 });
    assert.match(result.receipt.itemId!, /^gather-timber(-fine|-superior|-pristine)?$/);
    assert.equal(result.receipt.count, 2);
    assert.equal(result.receipt.traceId, 'gather-heartwood-bark');
    assert.equal(countOwned(result.character, result.receipt.itemId!), 2);
    assert.equal(countOwned(result.character, 'gather-heartwood-bark'), 1);
    assert.equal(readResourceGathering(result.character.resourceGathering).woodcuttingXp, 3205);
    const replay = resolveResourceAttempt(result.character, seal.id, { events }, presenceAt(node), at + 1000, seal);
    assert.ok(replay.ok); if (!replay.ok) return;
    assert.equal(replay.replayed, true);
    assert.equal(countOwned(replay.character, result.receipt.itemId!), 2);
});

test('the client cannot claim a better run than its cuts replay to', () => {
    const node = tree(1), events = perfect(1).slice(0, 2);
    const { seal, admitted } = admit(node, 'sky-partial', 'active', { successDraw: 0, traceDraw: 0 });
    const forged = { events, performance: 10, woodCuts: { launch: 2, splits: 7, billets: 8, splinters: 0, glances: 0 }, count: 2 };
    const result = resolveResourceAttempt(admitted, seal.id, forged, presenceAt(node), now + 20_000, seal);
    assert.ok(result.ok); if (!result.ok) return;
    assert.equal(result.receipt.performance, 2, 'one split makes no billets: launch points only');
    assert.equal(result.receipt.woodCuts!.billets, 0);
    assert.ok(result.receipt.count === undefined || result.receipt.count === 1);
    assert.equal(result.receipt.traceId, undefined, 'a level 1 tree sheds no bark');
});

test('a log that lands whole fails even on a winning draw, and pays 1 XP', () => {
    const node = tree(1), launch = perfect(1).slice(0, 1);
    const { seal, admitted } = admit(node, 'sky-whole', 'active', { successDraw: 0 });
    const result = resolveResourceAttempt(admitted, seal.id, { events: launch }, presenceAt(node), now + 20_000, seal);
    assert.ok(result.ok); if (!result.ok) return;
    assert.deepEqual([result.receipt.outcome, result.receipt.itemId, result.receipt.xp], ['failed', undefined, 1]);
});

test('an unfinished or malformed run is refused without settling', () => {
    const node = tree(1), events = perfect(1);
    const { seal, admitted } = admit(node, 'sky-unfinished', 'active', { successDraw: 0 });
    for (const sent of [events.slice(0, 2), 'cuts', [{ ...events[0], at: Number.NaN }], [events[1]]]) {
        const refused = resolveResourceAttempt(admitted, seal.id, { events: sent }, presenceAt(node), now + events[1].at + 10, seal);
        assert.equal(refused.ok, false, JSON.stringify(sent));
        if (!refused.ok) assert.match(refused.error, /still in the air/);
    }
    const cancelled = resolveResourceAttempt(admitted, seal.id, { cancel: true }, presenceAt(node), now + 2000, seal);
    assert.ok(cancelled.ok); if (!cancelled.ok) return;
    assert.deepEqual([cancelled.receipt.outcome, cancelled.receipt.xp], ['cancelled', 0]);
});

test('relaxed woodcutting uses the baseline roll and never earns the bonus', () => {
    const node = tree(4);
    const { seal, admitted } = admit(node, 'sky-relaxed', 'relaxed', { successDraw: 0, traceDraw: 0.9 });
    assert.equal(resolveResourceAttempt(admitted, seal.id, {}, presenceAt(node), now + 1000, seal).ok, false);
    const result = resolveResourceAttempt(admitted, seal.id, {}, presenceAt(node), now + 3000, seal);
    assert.ok(result.ok); if (!result.ok) return;
    assert.deepEqual([result.receipt.outcome, result.receipt.performance, result.receipt.count ?? 1], ['success', 0, 1]);
});
