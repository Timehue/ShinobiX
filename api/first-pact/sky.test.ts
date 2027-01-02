import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ELDER_LEVELS, journeySky, meadowKey, speciesUnderSky, wildTitle } from '../../shared/first-pact-sky.js';
import { WORLD_HOUR_MS } from '../../shared/world-clock.js';
import { isWorldNight } from '../../shared/world-phase.js';
import { newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea } from '../../shared/first-pact-journey-world.js';
import { wildJourneyExperience, wildLevelForecast } from '../../shared/first-pact-experience.js';
import { wildBand, wildSlotLevel } from '../../shared/first-pact-wild-levels.js';
import { arriveInWildArea } from './_state.js';
import { isRestingPlace, rollGreatVisitor, rollMeadowVisit } from './_wild-roster.js';
import { PET_CHROMATIC_DENOMINATOR, PET_CHROMATIC_VARIANT_ID } from '../pet/_breeding.js';
import { grantWildPet } from '../pet/_encounter.js';
import { PET_CATALOG } from '../pet/_catalog.js';

const midnight = Date.UTC(2026, 9, 22);
const day = midnight + 12 * WORLD_HOUR_MS, night = midnight + 23 * WORLD_HOUR_MS;
const at = (area: string, from?: JourneyProgress): JourneyProgress => {
    const [x, y] = journeyArea(area)!.sites[0].tile;
    return { ...(from ?? newJourney()), scene: null, position: { area, x, y } };
};

test('night animals wait for dark in the open, and weather brings its own element out', () => {
    assert.equal(isWorldNight(day), false);
    assert.equal(isWorldNight(night), true);
    const owl = { id: 'standard-10', element: 'Wind' }, fox = { id: 'standard-0', element: 'Fire' };
    const calm = { ...journeySky(0, day), favors: undefined };
    assert.deepEqual(speciesUnderSky([owl, fox], calm, false), [fox]);
    assert.deepEqual(speciesUnderSky([owl, fox], calm, true), [owl, fox]);
    assert.deepEqual(speciesUnderSky([owl], calm, false), [owl], 'a pool of night animals never empties');
    assert.equal(speciesUnderSky([owl, fox], { ...calm, night: true }, false).filter(pet => pet === owl).length, 2);
    assert.equal(speciesUnderSky([owl, fox], { ...calm, favors: 'Fire' }, false).filter(pet => pet === fox).length, 2);
    assert.equal(speciesUnderSky([owl, fox], { ...calm, favors: 'Fire' }, true).length, 2, 'no weather underground');
});

test('a road keeps one set of animals for the day and another for the night', () => {
    const noon = arriveInWildArea(undefined, at('floodbell-road'), day);
    assert.deepEqual(Object.keys(noon.meadowDay!.areas), ['floodbell-road']);
    const spent = { ...noon, wildVisit: { ...noon.wildVisit!, slots: { 2: 'token' } } };
    // Dusk falls while the traveler stands in the field. Nothing changes around them.
    const dusk = arriveInWildArea(spent, at('floodbell-road', spent), night);
    assert.deepEqual(dusk.wildVisit!.templates, noon.wildVisit!.templates);
    assert.deepEqual(dusk.wildVisit!.slots, { 2: 'token' });
    const rest = arriveInWildArea(dusk, at('floodbell-rest', dusk), night);
    assert.equal(rest.wildVisit!.night, true);
    const back = arriveInWildArea(rest, at('floodbell-road', rest), night);
    assert.equal(back.wildVisit!.night, true);
    assert.deepEqual(back.wildVisit!.slots, {});
    assert.deepEqual(Object.keys(back.meadowDay!.areas).sort(), ['floodbell-road', meadowKey('floodbell-road', true)]);
    assert.deepEqual(back.meadowDay!.areas['floodbell-road'].slots, { 2: 'token' }, 'the spent day slot stays spent');
});

test('every resting place shares one draw a day, at the Cedar House odds', () => {
    assert.equal(rollGreatVisitor(() => 0), 'mythic');
    assert.equal(rollGreatVisitor(() => 1), 'legendary');
    assert.equal(rollGreatVisitor(() => 100), 'legendary');
    assert.equal(rollGreatVisitor(() => 101), 'none');
    assert.equal(isRestingPlace('bellfoot-pit'), true);
    assert.equal(isRestingPlace('floodbell-road'), false);
    const first = arriveInWildArea(undefined, at('bellfoot-pit'), day);
    assert.ok(first.meadowDay!.great);
    const waiting: JourneyProgress = { ...first, meadowDay: { ...first.meadowDay!, great: 'legendary' } };
    const second = arriveInWildArea(waiting, at('stormwell', waiting), day);
    assert.match(second.wildVisit!.templates!.at(-1)!, /^legendary-/);
    assert.equal(second.meadowDay!.great, 'met');
    const third = arriveInWildArea(second, at('knockers-rest', second), day);
    third.wildVisit!.templates!.forEach(id => assert.match(id, /^(standard|rare)-/));
    // A mythic waits for the one place that holds them.
    const mythic: JourneyProgress = { ...first, meadowDay: { ...first.meadowDay!, great: 'mythic' } };
    const passed = arriveInWildArea(mythic, at('stormwell', mythic), day);
    assert.equal(passed.meadowDay!.great, 'mythic');
    assert.match(arriveInWildArea(passed, at('the-unfenced', passed), day).wildVisit!.templates!.at(-1)!, /^mythic-/);
});

test('elders and chromatic animals are drawn once with the visit', () => {
    const lucky = rollMeadowVisit('floodbell-road', () => 0);
    assert.deepEqual(lucky.elders, [0, 1, 2, 3, 4]);
    assert.deepEqual(lucky.colors, [0, 1, 2, 3, 4]);
    const plain = rollMeadowVisit('floodbell-road', limit => limit === 100 ? 3 : limit === PET_CHROMATIC_DENOMINATOR ? 1 : 0);
    assert.deepEqual([plain.elders, plain.colors], [[], []]);
    assert.equal(wildTitle('Red Fox', 1, { elders: [1], colors: [1] }), 'Chromatic Elder Red Fox');
    assert.equal(wildTitle('Red Fox', 0, { elders: [1] }), 'Red Fox');
});

/** A repeatable stand-in for the server's draw, with the limits it was asked for. */
function seeded(seed: number) {
    const limits: number[] = [];
    let state = seed * 7919;
    return { limits, pick(limit: number) {
        limits.push(limit);
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor(state / 4294967296 * limit);
    } };
}

test('levels are drawn after everything else, so the animals of a fixed seed do not change', () => {
    // Taken from this same seed before levels belonged to the ground.
    const { levels, ...known } = rollMeadowVisit('floodbell-road', seeded(1).pick);
    assert.deepEqual(known, { rareSlots: [2], elders: [], colors: [],
        templates: ['standard-44', 'standard-44', 'rare-9', 'standard-0', 'standard-46'] });
    assert.equal(levels.length, 5);
    for (const area of ['floodbell-road', 'reedglass-road', 'bellfoot-pit', 'the-unfenced']) for (let seed = 1; seed <= 60; seed++) {
        const draw = seeded(seed), first = rollMeadowVisit(area, draw.pick);
        const again = seeded(seed), before = draw.limits.length - 5;
        const second = rollMeadowVisit(area, limit => {
            const value = again.pick(limit);
            return again.limits.length > before ? 0 : value;
        });
        assert.deepEqual({ ...first, levels: [] }, { ...second, levels: [] }, area + ' ' + seed);
    }
});

test('a great visitor is given its level after it takes the last clearing', () => {
    const lucky = rollMeadowVisit('bellfoot-pit', () => 0, undefined, 'legendary');
    assert.match(lucky.templates[4], /^legendary-/);
    assert.ok(!lucky.rareSlots.includes(4) && !lucky.elders.includes(4));
    assert.equal(lucky.levels[4], 13, 'four above the pit, with nothing added for an elder');
    const champion = rollMeadowVisit('bellfoot-pit', () => 0, undefined, 'legendary', true);
    assert.equal(champion.levels[4], 13, 'a great visitor keeps its clearing from the veteran');
    assert.equal(rollMeadowVisit('the-unfenced', () => 0, undefined, 'mythic', true).levels[4], 100);
});

test('a visit keeps its levels when the traveler leaves and returns, and the night set has its own', () => {
    const noon = arriveInWildArea(undefined, at('reedglass-road'), day), levels = noon.wildVisit!.levels!;
    assert.equal(levels.length, 5);
    levels.forEach((level, slot) => assert.equal(wildSlotLevel('reedglass-road', slot, noon.wildVisit), level));
    const rest = arriveInWildArea(noon, at('reedglass-rest', noon), day);
    const back = arriveInWildArea(rest, at('reedglass-road', rest), day);
    assert.deepEqual(back.wildVisit!.levels, levels);
    // The save is plain JSON, and dusk does not move the animals the traveler is standing among.
    const reloaded = JSON.parse(JSON.stringify(back)) as JourneyProgress;
    assert.deepEqual(arriveInWildArea(reloaded, at('reedglass-road', reloaded), night).wildVisit!.levels, levels);
    const town = arriveInWildArea(back, at('reedglass-rest', back), night);
    const dark = arriveInWildArea(town, at('reedglass-road', town), night);
    assert.equal(dark.wildVisit!.night, true);
    dark.wildVisit!.levels!.forEach((level, slot) => {
        const [low, high] = wildBand('reedglass-road', slot, true)!;
        const elder = dark.wildVisit!.elders!.includes(slot) ? ELDER_LEVELS : 0;
        assert.ok(level >= low + elder && level <= high + elder);
    });
    assert.deepEqual(dark.meadowDay!.areas['reedglass-road'].levels, levels, 'the day set is still waiting');
});

test('a visit from before levels were stored reads the middle of its band and gains nothing on the way through', () => {
    const { levels: _drawn, ...older } = arriveInWildArea(undefined, at('floodbell-road'), day).wildVisit!;
    const plain = { ...older, templates: Array<string>(5).fill('standard-0'), rareSlots: [], elders: [3] };
    const held: JourneyProgress = { ...at('floodbell-road'), wildVisit: plain, meadowDay: { day: '2026-10-22', areas: { 'floodbell-road': plain } } };
    const rest = arriveInWildArea(held, at('floodbell-rest', held), day);
    const back = arriveInWildArea(rest, at('floodbell-road', rest), day);
    assert.equal(back.wildVisit!.levels, undefined);
    assert.deepEqual([0, 1, 2, 3, 4].map(slot => wildSlotLevel('floodbell-road', slot, back.wildVisit)), [1, 1, 3, 6, 4]);
    // The oldest saves had no species either. They are given the pair that was on screen.
    const oldest: JourneyProgress = { ...at('floodbell-road'), wildVisit: { enteredAt: day, slots: {}, rareSlots: [2] } };
    const kept = arriveInWildArea(oldest, at('floodbell-road', oldest), day).wildVisit!;
    assert.equal(kept.templates!.length, 5);
    assert.equal(kept.levels, undefined);
    assert.equal(wildSlotLevel('floodbell-road', 2, kept), 4);
    assert.equal(wildSlotLevel('floodbell-road', 2, oldest.wildVisit), 4);
});

test('a veteran settles in the far clearing once the tournament is won', () => {
    const before = arriveInWildArea(undefined, at('floodbell-road'), day);
    assert.ok(before.wildVisit!.levels![4] < 20);
    const champion = { ...at('floodbell-road'), finalists: ['owned:fox'] };
    const levels = arriveInWildArea(undefined, champion, day).wildVisit!.levels!;
    assert.ok(levels[4] >= 92 && levels[4] <= 97);
    assert.ok(levels.slice(0, 4).every(level => level < 20));
});

test('the encounter seals the level on show, and no later request can change it', async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    const { kv } = await import('../_storage.js');
    const { openMeadowBinding } = await import('./_journey-binding.js');
    const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
    const { meadowSlot } = await import('../../shared/first-pact-meadows.js');
    const { GROVE_AREA, groveDay } = await import('../../shared/first-pact-grove.js');
    const now = Date.now(), area = 'floodbell-road', [x, y] = meadowSlot(area, 2)!.home;
    const templates = ['standard-0', 'standard-0', 'standard-0', 'rare-0', 'standard-0'];
    const sealed = async (player: string, change: Partial<JourneyProgress>, slot = 2) => {
        const journey = { ...newJourney(), scene: null, party: ['owned:fox'], members: [{ key: 'owned:fox', level: 60 }], position: { area, x, y }, ...change };
        await kv.set('save:' + player, { character: { name: player, pets: [] } });
        await kv.set('first-pact:' + player, { ...createFirstPactProgress(now), journey });
        const { binding } = await openMeadowBinding(player, journey.position.area, slot, journey.revision, now);
        const proof = await kv.get<Record<string, unknown>>('pet-encounter:' + player + ':' + binding.token);
        const pointer = await kv.get<Record<string, unknown>>('pet-encounter-active:' + player);
        assert.equal(pointer!.journeyLevel, proof!.journeyLevel);
        // Another tab, a retry and a reload all reach the same encounter.
        const stored = await kv.get<{ journey: JourneyProgress }>('first-pact:' + player);
        const swapped = { ...stored!.journey, party: ['owned:cub'], members: [{ key: 'owned:cub', level: 1 }] };
        await kv.set('first-pact:' + player, { ...stored, journey: swapped });
        assert.equal((await openMeadowBinding(player, journey.position.area, slot, swapped.revision, now)).binding.token, binding.token);
        assert.deepEqual(await kv.get('pet-encounter:' + player + ':' + binding.token), proof);
        return proof!.journeyLevel;
    };
    const visit = { enteredAt: now - 12_000, slots: {}, rareSlots: [3], templates };
    assert.equal(await sealed('wildlevelone', { wildVisit: { ...visit, levels: [1, 2, 4, 3, 5] } }), 4);
    assert.equal(await sealed('wildleveltwo', { wildVisit: visit }), 3, 'an older set reads the middle of the band');
    assert.equal(await sealed('wildlevelthree', { wildVisit: { enteredAt: now - 12_000, slots: {}, rareSlots: [2] } }), 4, 'and so does one without species');
    assert.equal(await sealed('wildlevelfour', { finalists: ['owned:fox'], position: { area: GROVE_AREA, x: 19, y: 11 },
        groveVisitor: { day: groveDay(now), template: 'legendary-2' }, wildVisit: { enteredAt: now - 12_000, slots: {} } }, 0), 99);
});

test('an elder stands higher and pays for it, and joins as an ordinary companion that keeps its color', () => {
    const member = { key: 'owned:fox', level: 20 };
    const usual = wildLevelForecast(member, 99, false, 20), elder = wildLevelForecast(member, 99, false, 20 + ELDER_LEVELS);
    assert.deepEqual([usual.xp, elder.xp], [60 * 20, 60 * 23]);
    assert.deepEqual([usual.above, elder.above], [0, ELDER_LEVELS]);
    assert.equal(wildJourneyExperience(member, 99, 40, false)!.gained, 60 * 25, 'the allowance stops five levels up');
    const pet = { ...PET_CATALOG['standard-0'], templateId: 'standard-0', id: 'standard-0-1760000000000', trait: 'Swift',
        elder: true, paletteVariantId: PET_CHROMATIC_VARIANT_ID };
    const granted = grantWildPet({ pets: [] }, pet, () => 0.5);
    assert.ok(granted.ok);
    assert.equal('elder' in granted.pet, false);
    assert.equal(granted.pet.level, 1);
    assert.equal(granted.pet.paletteVariantId, PET_CHROMATIC_VARIANT_ID);
});
