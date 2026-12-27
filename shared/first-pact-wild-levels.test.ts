import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRONTIER_AREAS, FRONTIER_ENCOUNTERS } from './first-pact-frontier.js';
import { JOURNEY_ENCOUNTERS } from './first-pact-journey.js';
import { journeyArea, journeyAreas, journeyWalkMask } from './first-pact-journey-world.js';
import { canApproachWild, meadowSlot, roadMeadows, WILD_SLOTS } from './first-pact-meadows.js';
import { journeyPath } from './first-pact-path.js';
import { ELDER_LEVELS } from './first-pact-sky.js';
import { groveWildLevel, rollWildLevels, WILD_BANDS, wildAreaBand, wildBand, wildSlotLevel, type WildLevelVisit } from './first-pact-wild-levels.js';

const slots = Array.from({ length: WILD_SLOTS }, (_, slot) => slot);
const wildAreas = Array.from(journeyAreas()).filter(area => roadMeadows(area.id).length);
const roads = wildAreas.filter(area => area.kind === 'road');
const bandsOf = (id: string) => {
    const row = WILD_BANDS[id];
    return (typeof row[0] === 'number' ? [row] : row) as (readonly [number, number])[];
};
const standard = (more: WildLevelVisit = {}): WildLevelVisit => ({ templates: slots.map(() => 'standard-0'), ...more });
/** Every level a set can be given, slot by slot. */
function outcomes(area: string, visit: WildLevelVisit, champion = false) {
    const seen = slots.map(() => new Set<number>());
    for (let turn = 0; turn < 60; turn++) {
        rollWildLevels(area, visit, limit => turn % limit, champion).forEach((level, slot) => seen[slot].add(level));
    }
    return seen.map(levels => [...levels].sort((a, b) => a - b));
}
const span = ([low, high]: readonly [number, number], add = 0) => Array.from({ length: high - low + 1 }, (_, i) => low + i + add);

test('every feeding ground has a band, and every band has a feeding ground', () => {
    assert.deepEqual(Object.keys(WILD_BANDS).sort(), wildAreas.map(area => area.id).sort());
    assert.equal(roads.length, 6);
    for (const area of wildAreas) {
        assert.equal(bandsOf(area.id).length, area.kind === 'road' ? 3 : 1, area.id);
        for (const [low, high] of bandsOf(area.id)) assert.ok(low >= 0 && low < high && high <= 14, area.id);
    }
});

test('the animals of a place keep step with the trainers who stand in it', () => {
    const at = (id: string) => JOURNEY_ENCOUNTERS.find(e => e.id === id)!.level;
    for (const area of wildAreas) {
        const road = area.id.slice(0, -'-road'.length);
        // Someone who waits for the champion fights at the end of the road's level, wherever they stand.
        const levels = area.kind === 'road' ? ['handler', 'spur-a', 'spur-b'].map(tail => at(road + '-' + tail))
            : FRONTIER_ENCOUNTERS.filter(e => e.area === area.id && e.level < 16 + 15 * area.district).map(e => e.level);
        if (!levels.length) { assert.equal(area.id, 'the-unfenced'); continue; }
        const [low, high] = wildAreaBand(area.id)!;
        // Fen's required bouts were eased by two levels. The far clearing on those two roads tops him by one.
        const eased = ['reedglass-road', 'saltwake-road'].includes(area.id) ? 1 : 0;
        assert.ok(high <= Math.max(...levels) + eased, area.id + ' ' + high + ' over ' + levels);
        assert.ok(Math.abs(low - Math.min(...levels)) <= 2, area.id + ' ' + low + ' beside ' + levels);
    }
    // The numbers the bands were set against. A trainer who moves should be looked at beside them.
    assert.deepEqual(roads.map(area => ['handler', 'spur-a', 'spur-b'].map(tail => at(area.id.slice(0, -'road'.length) + tail))),
        [[1, 4, 13], [16, 19, 22], [31, 34, 35], [46, 49, 52], [61, 64, 65], [76, 79, 82]]);
});

test('the clearing nearest the entrance of each road is the gentlest', () => {
    for (const area of roads) {
        const mask = journeyWalkMask(area, false), start = area.sites.find(site => site.id === FRONTIER_AREAS.get(area.id)!.road!.ends[0])!.tile;
        const grounds = [0, 2, 4].map(slot => {
            const animal = meadowSlot(area.id, slot)!;
            const steps = journeyPath(area, mask, start, ([x, y]) => canApproachWild(animal, x, y)).length;
            assert.ok(steps, area.id + ' ' + slot);
            return { slot, steps, low: wildBand(area.id, slot)![0] };
        }).sort((a, b) => a.steps - b.steps);
        assert.ok(grounds[0].low < grounds[1].low && grounds[0].low < grounds[2].low, area.id + ' ' + JSON.stringify(grounds));
    }
});

test('the agreed numbers hold on the first road, in the later districts and across an area', () => {
    assert.deepEqual(slots.map(slot => wildBand('floodbell-road', slot)), [[1, 2], [1, 2], [2, 4], [2, 4], [3, 6]]);
    assert.deepEqual(slots.map(slot => wildBand('reedglass-road', slot)), [[32, 34], [32, 34], [31, 33], [31, 33], [33, 36]]);
    assert.deepEqual(wildAreaBand('floodbell-road'), [1, 6]);
    assert.deepEqual(wildAreaBand('lanternwood-road'), [16, 21]);
    assert.deepEqual(wildAreaBand('owl-roost'), [26, 29]);
    assert.deepEqual(wildAreaBand('the-unfenced'), [96, 99]);
    for (const nowhere of ['cedar-house', 'floodbell-town', 'nowhere']) {
        assert.equal(wildBand(nowhere, 0), undefined);
        assert.equal(wildAreaBand(nowhere), undefined);
        assert.equal(wildSlotLevel(nowhere, 0), undefined);
    }
    for (const slot of [-1, WILD_SLOTS, 1.5, NaN]) assert.equal(wildSlotLevel('floodbell-road', slot), undefined);
});

test('night adds two levels on open ground, one in the first district and none underground', () => {
    for (const area of wildAreas) {
        const look = FRONTIER_AREAS.get(area.id)?.look;
        const dark = look === 'cave' || look === 'ruin' || look === 'mine';
        const bonus = dark ? 0 : area.district ? 2 : 1;
        for (const slot of slots) {
            const day = wildBand(area.id, slot)!, night = wildBand(area.id, slot, true)!;
            assert.deepEqual(night, day.map(level => Math.min(99, level + bonus)), area.id);
        }
    }
    assert.ok(wildAreas.some(area => FRONTIER_AREAS.get(area.id)?.look === 'cave'));
    assert.ok(wildAreas.some(area => FRONTIER_AREAS.get(area.id)?.look === 'mine'));
});

test('a draw covers its whole band, by day and by night', () => {
    for (const area of wildAreas) for (const night of [false, true]) {
        outcomes(area.id, standard({ night })).forEach((levels, slot) =>
            assert.deepEqual(levels, span(wildBand(area.id, slot, night)!), area.id + ' ' + slot));
        const rare = outcomes(area.id, { templates: slots.map(() => 'rare-0'), night });
        rare.forEach((levels, slot) => {
            const high = wildBand(area.id, slot, night)![1];
            assert.deepEqual(levels, [high - 1, high], area.id + ' rare ' + slot);
        });
        const elders = outcomes(area.id, standard({ elders: slots, night }));
        elders.forEach((levels, slot) => assert.deepEqual(levels,
            [...new Set(span(wildBand(area.id, slot, night)!, ELDER_LEVELS).map(level => Math.min(99, level)))], area.id + ' elder ' + slot));
    }
});

test('a veteran takes only the last clearing of an earlier district, and only for a champion', () => {
    for (const area of wildAreas) {
        const usual = outcomes(area.id, standard()), champion = outcomes(area.id, standard({ night: false }), true);
        assert.deepEqual(champion.slice(0, 4), usual.slice(0, 4), area.id);
        assert.deepEqual(champion[4], area.district < 6 ? [92, 93, 94, 95, 96, 97] : usual[4], area.id);
        // The night and an elder's years add nothing to a veteran.
        if (area.district < 6) assert.deepEqual(outcomes(area.id, standard({ night: true, elders: [4] }), true)[4], [92, 93, 94, 95, 96, 97]);
    }
});

test('a great visitor has one level, and only a mythic reaches 100', () => {
    for (const area of wildAreas) for (const champion of [false, true]) for (const night of [false, true]) {
        const ground = wildBand(area.id, 4)![1];
        const guest = (id: string) => standard({ templates: [...slots.slice(1).map(() => 'standard-0'), id], night });
        assert.deepEqual(outcomes(area.id, guest('legendary-2'), champion)[4], [Math.min(99, ground + 4)], area.id);
        assert.deepEqual(outcomes(area.id, guest('mythic-3'), champion)[4], [100], area.id);
        const highest = Math.max(...outcomes(area.id, { templates: slots.map(() => 'rare-0'), elders: slots, night }, champion).flat());
        assert.ok(highest <= 99, area.id);
    }
    assert.deepEqual(['standard-0', 'rare-0', 'legendary-2', 'mythic-0'].map(groveWildLevel), [96, 97, 99, 100]);
});

test('the level on show is the stored one, and an older set reads the middle of its band', () => {
    const levels = [1, 2, 3, 4, 95];
    assert.deepEqual(slots.map(slot => wildSlotLevel('floodbell-road', slot, standard({ levels }))), levels);
    // An elder's stored level already counts its years.
    assert.equal(wildSlotLevel('floodbell-road', 1, standard({ levels, elders: [1] })), 2);
    assert.deepEqual(slots.map(slot => wildSlotLevel('floodbell-road', slot)), [1, 1, 3, 3, 4]);
    assert.deepEqual(slots.map(slot => wildSlotLevel('floodbell-road', slot, { rareSlots: slots })), [2, 2, 4, 4, 6]);
    assert.equal(wildSlotLevel('floodbell-road', 4, { elders: [4] }), 7);
    assert.equal(wildSlotLevel('floodbell-road', 4, { night: true }), 5);
    assert.equal(wildSlotLevel('the-unfenced', 4, { elders: [4], rareSlots: [4], night: true }), 99);
    assert.equal(wildSlotLevel('bellfoot-pit', 4, { templates: ['', '', '', '', 'legendary-2'] }), 13);
    assert.equal(wildSlotLevel('the-unfenced', 4, { templates: ['', '', '', '', 'mythic-3'] }), 100);
    for (const junk of [0, -3, 101, 2.5, NaN, null, '4', {}]) {
        assert.equal(wildSlotLevel('floodbell-road', 2, { levels: [1, 1, junk, 1, 1] as number[] }), 3, String(junk));
    }
    assert.equal(wildSlotLevel('floodbell-road', 4, { levels: [1, 2] }), 4, 'a short list falls back too');
    assert.throws(() => rollWildLevels('floodbell-town', {}, () => 0, false), /no wild levels/);
    assert.equal(journeyArea('floodbell-town')!.kind, 'town');
});
