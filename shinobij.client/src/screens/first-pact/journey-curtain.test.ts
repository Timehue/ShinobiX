import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { CURTAIN_LIMIT_MS, CURTAIN_MS, hangCurtain, type CurtainKind } from './journey-curtain';

function setup(t: TestContext, { still = false, painted = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const seen: string[] = [], stage = { still, painted, sounds: 0 };
    const curtain = hangCurtain({
        still: () => stage.still, painted: () => stage.painted, sound: () => { stage.sounds++; },
        draw: (step, kind) => { seen.push(step === 'up' ? step : kind + ' ' + step); },
    });
    const watch = (promise: Promise<void>) => { const state = { done: false }; void promise.then(() => { state.done = true; }); return state; };
    // One at a time: a timer set inside a long tick would only start counting at its end.
    const wait = async (ms: number) => { for (let at = 0; at < ms; at++) t.mock.timers.tick(1); await Promise.resolve(); await Promise.resolve(); };
    return { curtain, seen, stage, watch, wait };
}

for (const kind of ['ink', 'fade'] as CurtainKind[]) test('the ' + kind + ' covers, holds until lifted, and is gone', async t => {
    const { curtain, seen, stage, watch, wait } = setup(t);
    const covered = watch(curtain[kind]());
    await wait(CURTAIN_MS[kind].cover - 1);
    assert.equal(covered.done, false);
    await wait(1);
    assert.equal(covered.done, true);
    await wait(2000);
    assert.equal(seen.at(-1), kind + ' covered');
    curtain.lift(); curtain.lift();
    await wait(CURTAIN_MS[kind].reveal);
    assert.deepEqual(seen, [kind + ' covering', kind + ' covered', kind + ' lifting', 'up']);
    assert.equal(stage.sounds, kind === 'ink' ? 1 : 0);
});

for (const kind of ['ink', 'fade'] as CurtainKind[]) test('a forgotten ' + kind + ' is gone within six seconds, even if it is asked for again', async t => {
    const { curtain, seen, wait } = setup(t);
    void curtain[kind]();
    for (let at = 0; at < 5; at++) { await wait(1000); void curtain.ink(); void curtain.fade(); }
    await wait(CURTAIN_LIMIT_MS - 5000);
    assert.equal(seen.at(-1), 'up');
    assert.equal(seen.filter(step => step.endsWith('covering')).length, 1);
});

test('lifting early lets go of whoever was waiting, and never covers again by itself', async t => {
    const { curtain, seen, watch, wait } = setup(t);
    const first = watch(curtain.ink()), second = watch(curtain.fade());
    await wait(100);
    curtain.lift();
    await wait(0);
    assert.deepEqual([first.done, second.done], [true, true]);
    await wait(CURTAIN_LIMIT_MS * 2);
    assert.deepEqual(seen, ['ink covering', 'ink lifting', 'up']);
});

test('a new cover during the reveal starts over with its own limit', async t => {
    const { curtain, seen, watch, wait } = setup(t);
    void curtain.fade();
    await wait(1000);
    curtain.lift();
    await wait(50);
    const again = watch(curtain.ink());
    await wait(CURTAIN_MS.ink.cover);
    assert.equal(again.done, true);
    await wait(CURTAIN_LIMIT_MS - CURTAIN_MS.ink.cover);
    assert.equal(seen.at(-1), 'up');
});

test('without the painting the sweep becomes the fade and keeps its sound', async t => {
    const { curtain, seen, stage, wait } = setup(t, { painted: false });
    void curtain.ink();
    await wait(CURTAIN_MS.fade.cover);
    assert.deepEqual(seen, ['fade covering', 'fade covered']);
    assert.equal(stage.sounds, 1);
});

test('Reduce Motion cuts: the sound plays and nothing is drawn', async t => {
    const { curtain, seen, stage, watch, wait } = setup(t, { still: true });
    const ink = watch(curtain.ink()), fade = watch(curtain.fade());
    await wait(0);
    assert.deepEqual([ink.done, fade.done, stage.sounds], [true, true, 1]);
    curtain.lift();
    await wait(CURTAIN_LIMIT_MS);
    assert.deepEqual(seen, []);
});

test('leaving the road clears the view and settles every promise', async t => {
    const { curtain, seen, watch, wait } = setup(t);
    const covered = watch(curtain.ink());
    curtain.drop();
    await wait(0);
    assert.equal(covered.done, true);
    const late = watch(curtain.ink());
    await wait(CURTAIN_LIMIT_MS);
    assert.equal(late.done, true);
    assert.deepEqual(seen, ['ink covering', 'up']);
});

test('the stylesheet moves at the same pace', () => {
    const css = readFileSync(new URL('./JourneyCurtain.css', import.meta.url), 'utf8');
    for (const [kind, pace] of Object.entries(CURTAIN_MS)) for (const [way, ms] of Object.entries(pace))
        assert.ok(css.includes(`--${kind}-${way}: ${ms}ms`), kind + ' ' + way);
});

test('the sweep and the name board are drawn at the shape they were painted', () => {
    // An extended WebP keeps its canvas size, less one, in two 24-bit fields.
    const size = (name: string) => {
        const file = readFileSync(new URL('../../../public/first-pact-plates/' + name + '.webp', import.meta.url));
        assert.equal(file.toString('latin1', 12, 16), 'VP8X', name + ' has no transparency');
        return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
    };
    const css = readFileSync(new URL('./JourneyCurtain.css', import.meta.url), 'utf8'), card = readFileSync(new URL('./JourneyCard.tsx', import.meta.url), 'utf8');
    const [inkWidth, inkHeight] = size('ink-sweep'), [boardWidth, boardHeight] = size('name-board');
    assert.ok(css.includes(`height: calc(var(--sweep)*${String(inkHeight / inkWidth).replace(/^0/, '')})`));
    assert.ok(card.includes(`width="${boardWidth}" height="${boardHeight}"`));
});
