import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bellShrine, crossing, currentAt, reachedPier, shrineRounds, tideMoves, traceStroke, validCrossing, type Boat, type TideMove } from '../../../shared/bell-shrine';
import { crossingHint, landingNote, readStroke } from './bell-crossing';

test('a current has one landing and costs one stroke, including a bell surge', () => {
    const chart = { ...bellShrine('rain', 2), cells: 'S>>1L' + '#H2D#' + '#'.repeat(15) };
    const boat = { tile: 0, high: false, rung: 0 };
    const trip = readStroke(chart, boat, 'east');
    assert.deepEqual(trip.drift, [1, 2]);
    assert.match(trip.ride, /bell 1/);
    assert.deepEqual(trip.next, { tile: 3, high: true, rung: 1 });
    assert.match(landingNote(chart, boat, trip.next, trip.ride), /rings.*high/);
    assert.match(readStroke(chart, trip.next, 'east').obstacle!, /Lower/);
    assert.match(readStroke(chart, { ...boat, high: true }, 'east').obstacle!, /back/);
    assert.match(readStroke(chart, { ...boat, tile: 7 }, 'west').obstacle!, /Raise/);
    assert.match(readStroke(chart, { ...boat, high: true, tile: 6 }, 'tide').obstacle!, /reef/);
    assert.match(readStroke(chart, { ...boat, tile: 4 }, 'tide').obstacle!, /arch/);
    assert.match(landingNote(chart, boat, { ...boat, tile: 7 }, ''), /bell 1 first/);
    assert.match(landingNote(chart, boat, { ...boat, tile: 8 }, ''), /bell 1/);
    assert.match(readStroke(chart, boat, 'north').obstacle!, /shore/);
    assert.match(readStroke(chart, boat, 'south').obstacle!, /rock/);
});

test('a late detour points to the nearest position that can still reach the pier', () => {
    const chart = { ...bellShrine('rain', 0), cells: 'S.1.D' + '#'.repeat(20), limit: 4 };
    const first = { tile: 0, high: false, rung: 0 };
    const history = [first];
    for (const move of ['east', 'west', 'tide'] as const) {
        history.push(readStroke(chart, history.at(-1)!, move).next!);
    }
    assert.match(crossingHint(chart, history[3]!, 1, history).text, /Undo 2 strokes/);
    history.pop();
    assert.match(crossingHint(chart, history[2]!, 2, history).text, /Undo one stroke/);
    history.pop();
    assert.equal(crossingHint(chart, history[1]!, 3, history).move, 'east');
});

test('all 64 shrine charts give executable hints and warn before an impossible finish', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 10000 && seen.size < 64; seed++) for (let phase = 0; phase < shrineRounds; phase++) {
        const token = String(seed), chart = bellShrine(token, phase);
        if (seen.has(chart.cells)) continue;
        seen.add(chart.cells);
        let boat: Boat = chart.start;
        const moves: TideMove[] = [];
        const budget = chart.limit || 128;
        assert.equal(crossingHint(chart, boat, crossing(chart)!.length - 1).move, undefined);
        while (!reachedPier(chart, boat)) {
            const hint = crossingHint(chart, boat, budget - moves.length);
            assert.ok(hint.move && !hint.text.includes('undefined'));
            const trip = readStroke(chart, boat, hint.move);
            assert.ok(trip.next && !trip.obstacle);
            for (const tile of trip.drift) assert.ok(currentAt(chart.cells[tile]!, boat.high) >= 0);
            if (hint.move === 'tide') assert.match(hint.text, boat.high ? /^Lower/ : /^Raise/);
            moves.push(hint.move);
            boat = trip.next;
        }
        assert.ok(validCrossing(token, phase, moves));
        for (const move of tideMoves) assert.equal(traceStroke(chart, boat, move).blocked, 'moored');
    }
    assert.equal(seen.size, 64);
});
