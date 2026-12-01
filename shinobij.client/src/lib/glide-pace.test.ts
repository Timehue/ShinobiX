import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glideGraceMs, glidePaceMs } from './glide-pace';

const BASE = 200;

/** Walk a run of step arrivals and report when the figure would have stood still mid-walk. */
function stalls(gaps: number[], startPace = BASE) {
    let pace = startPace, waited = 0;
    for (const gap of gaps) {
        pace = glidePaceMs(pace, BASE, gap);
        // The glide for the previous step ended `gap - previous pace` before this one arrived.
        waited += Math.max(0, gap - pace - glideGraceMs(pace, BASE));
    }
    return { pace, waited };
}

test('on a fast link the glide keeps the fixed run pace', () => {
    for (const gap of [172, 187, 199, 200]) assert.equal(glidePaceMs(BASE, BASE, gap), BASE);
    // Timer jitter of a few milliseconds barely moves it.
    assert.ok(glidePaceMs(BASE, BASE, 212) <= 212);
    assert.equal(glideGraceMs(BASE, BASE), 1000 / 30);
});

test('steps that arrive slower than one glide stretch the glide to meet them', () => {
    // Measured in a stronghold with a 300 ms server reply: steps about 325 ms apart.
    const slow = [321, 327, 328, 318, 335, 332, 325, 317];
    const { pace, waited } = stalls(slow, glidePaceMs(BASE, BASE, slow[0]));
    assert.ok(pace >= 317 && pace <= 335, 'pace follows the cadence: ' + pace);
    assert.equal(waited, 0, 'the figure never stands waiting between tiles');
    // The fixed pace left it standing about 90 ms on every tile.
    const fixed = slow.reduce((sum, gap) => sum + Math.max(0, gap - BASE - 1000 / 30), 0);
    assert.ok(fixed > 600);
});

test('a single slow reply slows one tile and the pace returns within a few steps', () => {
    let pace = BASE;
    pace = glidePaceMs(pace, BASE, 420);
    assert.equal(pace, 420);
    const recovered: number[] = [];
    for (let i = 0; i < 5; i++) recovered.push(pace = glidePaceMs(pace, BASE, 200));
    assert.deepEqual(recovered.map(Math.round), [310, 255, 228, 214, 207]);
});

test('the glide never crawls, and a new walk keeps the pace learned on the last', () => {
    assert.equal(glidePaceMs(BASE, BASE, 590), 500);
    // A pause of three glides or more is a new walk: no change from the gap itself.
    assert.equal(glidePaceMs(330, BASE, 600), 330);
    assert.equal(glidePaceMs(330, BASE, 60_000), 330);
    assert.equal(glidePaceMs(BASE, BASE, Number.POSITIVE_INFINITY), BASE);
    assert.equal(glidePaceMs(0, BASE, Number.POSITIVE_INFINITY), BASE);
});

test('the brake waits a little longer for the next step on a slow link, within a limit', () => {
    assert.ok(glideGraceMs(330, BASE) > glideGraceMs(BASE, BASE));
    assert.equal(glideGraceMs(500, BASE), 1000 / 30 + 120);
    assert.equal(glideGraceMs(5000, BASE), 1000 / 30 + 120);
});
