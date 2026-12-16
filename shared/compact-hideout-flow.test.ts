import assert from 'node:assert/strict';
import test from 'node:test';
import {
    applyCompactCommand, compactAnchors, compactBellAvailable, compactCanExtract, compactCanFightPatrol, compactCanInteract,
    compactFloor, compactPassageOpen, compactPatrolActive, compactPatrolAt, compactTerrainOpen, compactWalkable,
    compactWatchAvailable, createCompactRun, emptyCompactCampaign, type CompactCampaign,
    type CompactCommand, type CompactInternalCommand, type CompactRun, type CompactSite,
} from './compact-case.js';
import {
    COMPACT_SITE_RULES, compactFreightBeamOpen, compactFreightCart, compactUsesFreight,
} from './compact-hideout-flow.js';
import { COMPACT_HIDEOUTS, type CompactClan } from './compact-hideouts.js';

const moves = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const north = { type: 'step', dx: 0, dy: -1 } as const;
const south = { type: 'step', dx: 0, dy: 1 } as const;
function expedition(clan: CompactClan, route: 'front' | 'service' = 'front', legacy = false) {
    const run: CompactRun = { ...createCompactRun('op', clan, route), guarded: true, purpose: 'world',
        cycle: 65, cutoff: 3_000, ...(legacy ? { siteRules: undefined } : {}) };
    const state: CompactCampaign = { ...emptyCompactCampaign(), phase: 'compound', operation: run,
        story: { chapter: 100, completed: [15, 25, 35, 50, 65, 75, 85, 100], dossier: [], ending: 'ally' },
        world: { cycle: 65, ruler: clan, clues: {}, contact: 'turn' } };
    return state;
}
function send(state: CompactCampaign, command: CompactCommand | CompactInternalCommand, now = 500) {
    return applyCompactCommand(state, command, { level: 100, now,
        sector: COMPACT_HIDEOUTS[state.operation?.clan ?? 'caldera'].sector, runId: 'op' });
}
function okay(state: CompactCampaign, command: CompactCommand | CompactInternalCommand, now?: number) {
    const snapshot = structuredClone(state);
    const answer = send(state, command, now);
    assert.deepEqual(state, snapshot, 'authoritative transition does not mutate the old save');
    assert.ok(answer.ok, !answer.ok ? answer.error : undefined);
    assert.equal(answer.state.revision, state.revision + 1);
    return answer.state;
}
function path(state: CompactCampaign, goal: (run: CompactRun) => boolean): CompactCampaign {
    const floor = compactFloor(state.operation?.clan);
    let frontier = [state];
    const seen = new Set<string>();
    while (frontier.length) {
        const next: CompactCampaign[] = [];
        for (const item of frontier) {
            const run = item.operation!;
            if (goal(run)) return item;
            for (const [dx, dy] of moves) {
                const x = run.pos % floor.width + dx, y = Math.floor(run.pos / floor.width) + dy;
                if (x < 0 || x >= floor.width || y < 0 || y >= floor.height) continue;
                const cell = x + y * floor.width;
                if (!compactWalkable(run, cell)) continue;
                const settled = send(item, { type: 'step', dx, dy });
                if (!settled.ok) continue;
                const moved = settled.state.operation!;
                const progress = moved.freight?.departure === undefined ? '-' : Math.min(5, moved.patrolStep - moved.freight.departure);
                const key = [moved.pos, moved.alert, moved.patrolStep % 6, progress, moved.freight?.crossed ?? false, moved.signalled].join('/');
                if (seen.has(key)) continue;
                seen.add(key); next.push(settled.state);
            }
        }
        frontier = next;
    }
    assert.fail('no reachable route');
}
const at = (state: CompactCampaign, site: CompactSite) => path(state, run => compactCanInteract(run, site));
const watch = { type: 'act', site: 'watch' } as const;
const bell = { type: 'act', site: 'bell' } as const;
const w = compactFloor('iron').width;
const join = compactAnchors('iron').watch - w;
const west = join - w * 4;
const east = compactFloor('iron').sanctumDoors.find(i => i !== west)!;

test('Iron manifest identifies a freight cart, and only following its wake raises the west beam', () => {
    const initial = expedition('iron');
    assert.equal(initial.operation!.siteRules, COMPACT_SITE_RULES);
    assert.equal(send(initial, watch).ok, false, 'no remote manifest read');
    assert.equal(compactPassageOpen(initial.operation!), false);
    const entry = path(initial, run => run.pos === join);
    const before = entry.operation!;
    const parked = compactFreightCart(before)!;
    assert.equal(parked.moving, false);
    assert.equal(parked.ready, false);
    assert.equal(compactWalkable(before, parked.cell), false);
    assert.equal(compactTerrainOpen(before, west), false);
    assert.equal(compactTerrainOpen(before, east), false);
    let state = okay(entry, watch);
    assert.deepEqual(state.operation!.freight, { departure: before.patrolStep });
    assert.equal(state.operation!.patrolStep, before.patrolStep, 'reading does not advance a move');
    assert.deepEqual(state.world, initial.world, 'does not spend an operative favor or write any review state');
    assert.equal(send(state, watch).ok, false);
    assert.equal(compactWatchAvailable(state.operation!), false);
    assert.equal(compactPassageOpen(state.operation!), false);
    for (let advance = 1; advance <= 4; advance++) {
        const prior = state.operation!;
        // Resume from the same serialized server-owned run after a simulated delay.
        state = okay(JSON.parse(JSON.stringify(state)), north, 8_000 + advance);
        const after = state.operation!;
        assert.equal(after.cutoff, initial.operation!.cutoff);
        assert.equal(after.pos, prior.pos - w);
        assert.equal(after.patrolStep, prior.patrolStep + 1);
        assert.equal(compactFreightCart(after)!.cell, after.pos - w);
        assert.equal(compactFreightBeamOpen(after), advance === 3);
        assert.equal(compactTerrainOpen(after, west), advance >= 3);
        assert.equal(compactTerrainOpen(after, east), false);
        assert.equal(!!after.freight?.crossed, advance === 4);
    }
    assert.equal(state.operation!.signalled, true);
    assert.equal(compactPatrolActive(state.operation!), false);
    const inside = okay(state, north);
    assert.equal(compactFreightCart(inside.operation!)!.moving, false);
    assert.equal(compactWalkable(inside.operation!, compactFreightCart(inside.operation!)!.cell), false);
    const boss = at(inside, 'commander');
    const won = okay(okay(boss, { type: 'battle-started', kind: 'commander', id: 'renji' }),
        { type: 'battle-ended', id: 'renji', won: true });
    assert.equal(compactFreightCart(won.operation!), undefined, 'the unloading bay clears after combat');
    assert.equal(compactTerrainOpen(won.operation!, east), true, 'both return passages reopen');
    assert.ok(compactCanExtract(at(won, compactCanExtract(at(won, 'exit').operation!) ? 'exit' : 'bell').operation!));
});

test('Iron can read from either side, and missing the cart is immediately retryable without a wait, cost or hint', () => {
    const entry = path(expedition('iron'), run => run.pos === compactAnchors('iron').watch + w);
    let state = okay(entry, watch);
    assert.equal(state.operation!.freight!.departure, undefined);
    const joinFromSouth = path(state, run => run.pos === join);
    assert.equal(joinFromSouth.operation!.freight!.departure, joinFromSouth.operation!.patrolStep);
    state = okay(okay(okay(joinFromSouth, north), north), north);
    assert.ok(compactFreightBeamOpen(state.operation!));
    const blocked = send(state, { type: 'step', dx: 1, dy: 0 });
    assert.equal(blocked.ok, false, 'a blocked input does not tick the wagon');
    assert.equal(compactFreightBeamOpen(state.operation!), true);
    const reverse = okay(state, south);
    assert.equal(compactFreightBeamOpen(reverse.operation!), false);
    assert.equal(reverse.operation!.freight!.departure, undefined);
    assert.equal(compactFreightCart(reverse.operation!)!.moving, false);
    const fresh = okay(okay(reverse, south), south);
    assert.equal(fresh.operation!.pos, join);
    assert.equal(fresh.operation!.freight!.departure, fresh.operation!.patrolStep);
    const inside = okay(okay(okay(okay(fresh, north), north), north), north);
    assert.equal(inside.operation!.freight!.crossed, true);
    assert.deepEqual(inside.world, entry.world);
    assert.deepEqual(inside.story, entry.story);
});

test('Iron chain guarantees entry, redirects the live patrol to the chain hall, and can be resolved once', () => {
    const lever = at(expedition('iron'), 'bell');
    const before = lever.operation!;
    assert.equal(compactPassageOpen(before), false);
    const state = okay(lever, bell);
    const after = state.operation!;
    assert.equal(after.chainPulledAt, before.patrolStep);
    assert.notEqual(compactPatrolAt(after), compactPatrolAt(before));
    assert.equal(compactPatrolAt(after), compactAnchors('iron').bell + 2);
    assert.equal(after.alert, before.alert === 'lockdown' ? 'lockdown' : 'suspicious');
    assert.equal(compactPatrolActive(after), true);
    assert.equal(compactCanFightPatrol(after), true);
    assert.equal(compactPassageOpen(after), true);
    assert.equal(compactFreightCart(after), undefined);
    assert.equal(compactTerrainOpen(after, west), true);
    assert.equal(compactTerrainOpen(after, east), true);
    assert.equal(send(state, bell).ok, false);
    const stepsToBoss = at(state, 'commander');
    assert.ok(stepsToBoss.operation!.signalled);
    const fight = okay(state, { type: 'battle-started', kind: 'patrol', id: 'shift-watch' });
    const won = okay(fight, { type: 'battle-ended', id: 'shift-watch', won: true });
    assert.equal(compactPatrolActive(won.operation!), false);
    assert.equal(won.operation!.alert, 'lockdown');
    assert.equal(send(won, { type: 'battle-started', kind: 'patrol', id: 'again' }).ok, false);
});

test('the Sanctuary decoy rings once; a real signal and a no-fight exit remain reachable', () => {
    const located = at(expedition('census'), 'bell');
    assert.equal(compactBellAvailable(located.operation!), true);
    const trapped = okay(located, bell);
    assert.equal(trapped.operation!.alert, 'lockdown');
    assert.equal(trapped.operation!.ambushTriggered, true);
    assert.equal(compactBellAvailable(trapped.operation!), false);
    assert.equal(send(trapped, bell).ok, false, 'the same false lantern does not cancel the alarm');
    assert.equal(compactPassageOpen(trapped.operation!), false);
    const signalled = okay(at(trapped, 'watch'), watch);
    assert.equal(compactPassageOpen(signalled.operation!), true);
    assert.equal(signalled.operation!.alert, 'lockdown');
    const boss = okay(at(signalled, 'commander'), { type: 'battle-started', kind: 'commander', id: 'virath' });
    const won = okay(boss, { type: 'battle-ended', id: 'virath', won: true });
    assert.equal(compactCanExtract(at(won, 'exit').operation!), false);
    const stair = at(won, 'bell');
    assert.equal(compactCanExtract(stair.operation!), true);
    assert.equal(send(stair, bell).ok, false, 'the decoy cannot downgrade alert after the fight');
});

test('unversioned Iron and Sanctuary saves retain their older steps; service routes are not forced through the new lane', () => {
    const oldIron = at(JSON.parse(JSON.stringify(expedition('iron', 'front', true))), 'watch');
    assert.equal(compactUsesFreight(oldIron.operation!), false);
    const open = okay(oldIron, watch, 8_000);
    assert.equal(open.operation!.signalled, true);
    assert.equal(open.operation!.freight, undefined);
    assert.equal(open.operation!.chainPulledAt, undefined);
    assert.equal(open.operation!.cycle, oldIron.operation!.cycle);
    assert.equal(compactPatrolActive(open.operation!), false);
    assert.ok(at(open, 'commander'));
    const oldCensus = okay(at(expedition('census', 'front', true), 'bell'), bell);
    assert.equal(oldCensus.operation!.alert, 'lockdown');
    assert.equal(okay(oldCensus, bell).operation!.alert, 'suspicious', 'existing runs keep their original bell result');
    for (const clan of ['caldera', 'census', 'iron'] as const) {
        const service = expedition(clan, 'service');
        assert.equal(compactUsesFreight(service.operation!), false);
        assert.equal(compactPassageOpen(service.operation!), true);
        assert.ok(at(service, 'commander'));
    }
});
