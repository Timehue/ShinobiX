import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceHollowGateWanderers, type HollowGateWanderer } from '../../../shared/hollow-gate-wanderers';
import { nextPursuitBeat, type Pursuit } from '../../../shared/hollow-pursuit';
import { patrolForecast, readRiftPatrol } from './rift-patrol';

const board = { width: 11, height: 9, floor: 1, nodes: {}, walkable: '1'.repeat(99), spawn: { x: 1, y: 1 } };
const hunter = (tile: number, pursuit: Pursuit): HollowGateWanderer => ({
    role: 'bandit', origin: tile, tile, nodeId: String(tile), pursuit, beat: nextPursuitBeat(pursuit, 0),
});
const lit = new Set([...board.walkable].map((_, i) => i));
const advance = (roster: HollowGateWanderer[], count = 1) =>
    advanceHollowGateWanderers(board, roster, { x: 7, y: 4 }, count, [], { x: 6, y: 4 });

test('patrol forecasts start on the next accepted move and respect active mechanisms', () => {
    const tide = hunter(46, 'tide');
    assert.deepEqual(patrolForecast(tide), []);
    assert.deepEqual(patrolForecast({ ...tide, beatStep: 5 }), []);
    const high = advance([tide], 4)[0]!;
    assert.deepEqual(patrolForecast(high), ['High', 'High', 'Low', 'Low', 'Low', 'Low']);
    const flowing = { ...high, sluices: { wheels: [51], opened: [51], current: 3 } };
    assert.deepEqual(patrolForecast(flowing), ['Push', 'Push', 'Push', 'Low', 'Low', 'Low']);
    assert.equal(flowing.sluices.current, 3);
    const abyss = advance([hunter(46, 'abyss')], 2)[0]!;
    assert.deepEqual(patrolForecast({ ...abyss, device: { region: 'abyss', sites: [], used: [], remaining: 2 } }),
        ['Shield', 'Ebb', 'Ebb', 'Ebb', 'Shield', 'Surge']);
    assert.deepEqual(patrolForecast(advance([hunter(46, 'engine')], 1)[0]!), ['Advance', 'Locked', 'Locked', 'Advance']);
    assert.deepEqual(patrolForecast(advance([hunter(46, 'mirror')], 1)[0]!), ['Reflect', 'Still', 'Reflect', 'Still']);
    assert.deepEqual(patrolForecast(advance([hunter(46, 'echo')], 1)[0]!), []);
});

test('echo hunters turn toward the previous accepted footfall and forget a trail beyond the door', () => {
    const roster = advance([hunter(46, 'echo')]);
    const trace = readRiftPatrol(roster, lit, 51, 11);
    assert.equal(trace.footprint, 50);
    assert.equal(trace.readings.get(46)?.target, 50);
    assert.equal(readRiftPatrol(roster, new Set([46, 51]), 51, 11).footprint, undefined);
    assert.equal(readRiftPatrol(roster, new Set([50, 51]), 51, 11).cue, '');
    assert.equal(readRiftPatrol(roster, lit, 55, 11).footprint, undefined);
    assert.equal(readRiftPatrol([{ ...roster[0]!, spent: true }], lit, 51, 11).cue, '');
});

test('sight and nest readings use the last observed pursuit, not proximity alone', () => {
    const roster = advance([hunter(46, 'stalker')]);
    assert.equal(readRiftPatrol(roster, lit, 51, 11).readings.get(47)?.subtitle, 'Spotted you');
    const hidden = advanceHollowGateWanderers({ ...board, walkable: '1'.repeat(48) + '0' + '1'.repeat(50) },
        [hunter(46, 'stalker')], { x: 7, y: 4 }, 1, [], { x: 6, y: 4 });
    assert.equal(readRiftPatrol(hidden, lit, 51, 11).readings.size, 0);
    assert.equal(readRiftPatrol(advance([hunter(46, 'nest')]), lit, 51, 11).readings.get(46)?.subtitle, 'Asleep');
    assert.equal(readRiftPatrol(advance([hunter(47, 'nest')]), lit, 51, 11).readings.get(47)?.subtitle, 'Nest disturbed');
});

test('the sworn hunter must actually be in pursuit in torchlight before a decoy is identified', () => {
    const start = [hunter(46, 'falseName'), hunter(37, 'falseName'), hunter(60, 'falseName')];
    assert.equal(readRiftPatrol(start, lit, 51, 11).readings.size, 0);
    const roster = advance(start);
    const sworn = roster.find(n => n.hunting)!;
    const decoys = roster.filter(n => !n.hunting).map(n => n.tile);
    const report = readRiftPatrol(roster, lit, 51, 11);
    assert.equal(report.readings.get(sworn.tile)?.subtitle, 'Sworn hunter');
    assert.equal(decoys.length, 2);
    for (const t of decoys) assert.equal(report.readings.get(t)?.subtitle, 'Hostile decoy');
    assert.equal(readRiftPatrol(roster, new Set(decoys), 51, 11).readings.size, 0);
});

test('the public clock and the visible patrol agree on mirror, engine and final Heir beats', () => {
    for (const rule of ['mirror', 'engine', 'abyss'] as const) for (let turn = 1; turn <= 12; turn++) {
        const before = advance([hunter(46, rule)], turn);
        const read = readRiftPatrol(before, lit, 51, 11);
        const next = advance(before, turn + 1)[0]!;
        const { tile, beat } = before[0]!;
        assert.ok(read.cue);
        assert.equal(readRiftPatrol(before, new Set(), 51, 11).readings.size, 0);
        if (beat === 'Reflect') assert.equal(next.tile, tile - 1);
        if (beat === 'Still' || beat === 'Locked') {
            assert.equal(read.readings.get(tile)?.subtitle, 'Holding position');
            assert.equal(next.tile, tile);
        }
        if (beat === 'Ebb') assert.equal(read.readings.get(tile)?.subtitle, 'Drifting');
    }
});
