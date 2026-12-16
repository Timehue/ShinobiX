import assert from 'node:assert/strict';
import test from 'node:test';
import {
    applyCompactCommand, compactAnchors, compactCaseReady, compactCanInteract, compactFloor, compactPatrolAt, compactWalkable,
    emptyCompactCampaign, COMPACT_DISPOSITIONS, COMPACT_ROUTES, type CompactCampaign, type CompactCommand,
    type CompactInternalCommand, type CompactRun, type CompactSite,
} from './compact-case.js';

const directions = [[-1, 0], [0, -1], [1, 0], [0, 1]] as const;
const context = { level: 65, sector: 58, now: 700, runId: 'first-run' };
function apply(state: CompactCampaign, input: CompactCommand | CompactInternalCommand, opts: Partial<typeof context> = {}) {
    const result = applyCompactCommand(state, input, { ...context, ...opts });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) throw new Error(result.error);
    return result.state;
}
function setup(disposition: typeof COMPACT_DISPOSITIONS[number]) {
    let state = apply(emptyCompactCampaign(), { type: 'begin' });
    state = apply(state, { type: 'battle-started', kind: 'rival', id: 'ritsu' });
    state = apply(state, { type: 'battle-ended', id: 'ritsu', won: true });
    state = apply(state, { type: 'choose', disposition });
    if (disposition === 'release') state = apply(state, { type: 'inspect', leadId: 'foreman-copy' }, { sector: 59 });
    state = apply(state, { type: 'inspect', leadId: 'empty-tally' }, { sector: 60 });
    state = apply(state, { type: 'inspect', leadId: 'watch-change' });
    return state;
}
function path(run: CompactRun, site: CompactSite) {
    const width = compactFloor().width;
    const queue = [{ pos: run.pos, steps: [] as (typeof directions[number])[] }];
    const seen = new Set([run.pos]);
    for (const node of queue) {
        if (compactCanInteract({ ...run, pos: node.pos }, site)) return node.steps;
        for (const [dx, dy] of directions) {
            const x = node.pos % width + dx;
            if (x < 0 || x >= width) continue;
            const pos = node.pos + dx + dy * width;
            if (seen.has(pos) || !compactWalkable({ ...run, pos: node.pos }, pos)) continue;
            seen.add(pos);
            queue.push({ pos, steps: [...node.steps, [dx, dy]] });
        }
    }
    assert.fail(`${site} not reachable from ${run.route}/${run.alert}`);
}

test('Academy cameo is optional, single-write, and does not bypass level 15', () => {
    let state = emptyCompactCampaign();
    for (const level of [0, 1, 10, 11, 14, 15]) {
        const remembered = applyCompactCommand(state, { type: 'cameo', impression: 'seal' }, { ...context, level });
        assert.equal(remembered.ok, level >= 1 && level <= 10);
        assert.equal(applyCompactCommand(state, { type: 'begin' }, { ...context, level }).ok, level >= 15);
    }
    state = apply(state, { type: 'cameo', impression: 'seal' }, { level: 8 });
    assert.equal(state.impression, 'seal');
    assert.equal(applyCompactCommand(state, { type: 'cameo', impression: 'name' }, { ...context, level: 8 }).ok, false);
    assert.equal(apply(state, { type: 'begin' }, { level: 15 }).phase, 'rival');
    assert.equal(apply(emptyCompactCampaign(), { type: 'begin' }, { level: 100 }).phase, 'rival');
});

test('all three choices can finish investigation; only Turn opens the service stair', () => {
    for (const disposition of COMPACT_DISPOSITIONS) {
        const state = setup(disposition);
        assert.ok(compactCaseReady(state));
        assert.equal(applyCompactCommand(state, { type: 'inspect', leadId: 'ash-latch' }, context).ok, false);
        assert.equal(applyCompactCommand(state, { type: 'choose', disposition: 'turn' }, context).ok, false);
        assert.equal(applyCompactCommand(state, { type: 'breach', route: 'front' }, { ...context, sector: 60 }).ok, false);
        assert.equal(applyCompactCommand(state, { type: 'breach', route: 'service' }, context).ok, disposition === 'turn');
    }
});

test('both routes remain connected to commander and extraction in every alert state', () => {
    for (const route of COMPACT_ROUTES) {
        for (const alert of ['quiet', 'suspicious', 'lockdown'] as const) {
            const started = apply(setup('turn'), { type: 'breach', route });
            const run = { ...started.operation!, alert };
            assert.ok(path(run, 'commander').length > 0);
            assert.ok(path({ ...run, pos: compactAnchors().commander }, 'exit').length > 0);
        }
    }
});

test('wrong-site evidence, wall movement, bogus fight result and early extraction cannot advance', () => {
    let state = apply(emptyCompactCampaign(), { type: 'begin' });
    state = apply(state, { type: 'battle-started', kind: 'rival', id: 'ritsu' });
    assert.equal(applyCompactCommand(state, { type: 'battle-ended', id: 'different', won: true }, context).ok, false);
    state = apply(state, { type: 'battle-ended', id: 'ritsu', won: true });
    state = apply(state, { type: 'choose', disposition: 'release' });
    assert.equal(applyCompactCommand(state, { type: 'inspect', leadId: 'carter-statement' }, context).ok, false);
    state = apply(setup('turn'), { type: 'breach', route: 'service' });
    assert.equal(applyCompactCommand(state, { type: 'step', dx: 1, dy: 1 }, context).ok, false);
    assert.equal(applyCompactCommand(state, { type: 'extract' }, context).ok, false);
    assert.equal(applyCompactCommand(state, { type: 'battle-started', kind: 'commander', id: 'boss' }, context).ok, false);
});

test('patrol is pinned; defeat preserves leads, abandoned fight resumes at safe entrance, extraction records once', () => {
    let state = apply(setup('turn'), { type: 'breach', route: 'service' });
    assert.equal(compactPatrolAt(state.operation!), compactPatrolAt(structuredClone(state.operation!)));
    const walk = (site: CompactSite) => {
        for (const [dx, dy] of path(state.operation!, site)) state = apply(state, { type: 'step', dx, dy });
    };
    walk('commander');
    state = apply(state, { type: 'battle-started', kind: 'commander', id: 'boss' });
    state = apply(state, { type: 'battle-ended', id: 'boss', won: false, expired: true });
    assert.equal(state.phase, 'compound');
    assert.equal(state.operation?.pos, compactAnchors().front);
    walk('commander');
    state = apply(state, { type: 'battle-started', kind: 'commander', id: 'boss-retry' });
    state = apply(state, { type: 'battle-ended', id: 'boss-retry', won: false });
    assert.equal(state.phase, 'investigation');
    assert.ok(compactCaseReady(state));
    state = apply(state, { type: 'breach', route: 'front' });
    walk('commander');
    state = apply(state, { type: 'battle-started', kind: 'commander', id: 'boss-last' });
    state = apply(state, { type: 'battle-ended', id: 'boss-last', won: true });
    assert.equal(state.phase, 'compound');
    assert.equal(state.operation?.defeated, true);
    walk('exit');
    state = apply(state, { type: 'extract' });
    assert.equal(state.phase, 'complete');
    assert.deepEqual(state.extracted, { runId: 'first-run', at: 700, route: 'front' });
    assert.equal(applyCompactCommand(state, { type: 'extract' }, context).ok, false);
});
