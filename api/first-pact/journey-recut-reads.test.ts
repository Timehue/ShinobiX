import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { createFirstPactProgress } from '../../shared/first-pact-contract.js';
import { journeyDrill } from '../../shared/first-pact-drills.js';
import { FRONTIER_AREAS, RECUT_ROADS } from '../../shared/first-pact-frontier.js';
import { JOURNEY_LOANS, newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea, journeyAreas, journeyWalkMask, type Tile } from '../../shared/first-pact-journey-world.js';
import { canApproachWild, meadowSlot, roadMeadows } from '../../shared/first-pact-meadows.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

let kv: typeof import('../_storage.js').kv;
let battle: typeof import('./_journey-battle.js');
let binding: typeof import('./_journey-binding.js');
let drill: typeof import('./_journey-drill.js');
let spar: typeof import('./_journey-spar.js');
let state: typeof import('./_state.js');

const PLAYER = 'recutreader', KEY = 'first-pact:' + PLAYER, LOAN = 'loan:standard-1';
const TEMPLATES = ['standard-16', 'standard-35', 'standard-9', 'standard-3', 'standard-46'];

before(async () => {
    ({ kv } = await import('../_storage.js'));
    battle = await import('./_journey-battle.js');
    binding = await import('./_journey-binding.js');
    drill = await import('./_journey-drill.js');
    spar = await import('./_journey-spar.js');
    state = await import('./_state.js');
});
beforeEach(async () => {
    for (const key of await kv.keys('*')) await kv.del(key);
    await kv.set('save:' + PLAYER, { character: { name: PLAYER, level: 50, hp: 500, maxHp: 500, pets: [] }, _saveVersion: 1 });
});

const door = (road: string): Tile => {
    const [x, y] = journeyArea(road)!.sites.find(site => site.id === FRONTIER_AREAS.get(road)!.road!.ends[0])!.tile;
    return [x, y];
};
/** A save from before the roads were recut carries no mark. */
async function older(patch: Partial<JourneyProgress>, player = PLAYER) {
    const { roadCut: _unmarked, ...before } = newJourney();
    const journey: JourneyProgress = { ...before, scene: null, revision: 7, party: [LOAN], members: [{ key: LOAN, level: 5 }],
        wildVisit: { enteredAt: 0, slots: {}, rareSlots: [], templates: TEMPLATES, levels: [2, 2, 5, 4, 6] }, ...patch };
    await kv.set('first-pact:' + player, { ...createFirstPactProgress(), journey });
}
/** Somewhere an animal can be met on the new map, but out of its reach from the end the traveler is moved to. */
function besideAnimal(road: string) {
    const [dx, dy] = door(road);
    for (let slot = 0; slot < roadMeadows(road).length; slot++) {
        const animal = meadowSlot(road, slot, [], TEMPLATES);
        if (!animal || canApproachWild(animal, dx, dy)) continue;
        const [cx, cy] = animal.center;
        for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) {
            // The tile has to be floor, or a settled journey would be moved off it too.
            if (journeyWalkMask(journeyArea(road)!, false)[y * journeyArea(road)!.width + x] && canApproachWild(animal, x, y)) return { slot, x, y };
        }
    }
    return undefined;
}

test('an old tile never meets an animal the traveler is not standing by', async () => {
    let tried = 0;
    for (const road of RECUT_ROADS) {
        const spot = besideAnimal(road);
        if (!spot) continue;
        tried++;
        await older({ position: { area: road, x: spot.x, y: spot.y } });
        await assert.rejects(binding.openMeadowBinding(PLAYER, road, spot.slot, 7), /approach the animal|Approach the animal/, road);
        assert.equal(await kv.get('pet-encounter-active:' + PLAYER), null);
        // The same tile on a journey that has settled on the new road is a real place to stand.
        await older({ position: { area: road, x: spot.x, y: spot.y }, roadCut: [...RECUT_ROADS] });
        const met = await binding.openMeadowBinding(PLAYER, road, spot.slot, 7);
        assert.deepEqual(met.progress.journey!.position, { area: road, x: spot.x, y: spot.y });
        await kv.del('pet-encounter-active:' + PLAYER);
    }
    assert.ok(tried > 0, 'at least one road has an animal away from its first end');
});

test('an old tile never starts a fight with a trainer the traveler is not standing by', async () => {
    const area = 'floodbell-road', site = journeyArea(area)!.sites.find(s => s.id === 'stop-2')!, [x, y] = site.approach ?? site.tile;
    const begin = () => battle.beginJourneyFight(PLAYER, { site: site.id, encounterId: 'floodbell-handler', revision: 7, petIds: [lead] }, 600);
    const lead = 'loan:' + JOURNEY_LOANS[0];
    const here = { position: { area, x, y }, scenes: ['doorstep'], wildVisit: undefined, party: [lead], members: [{ key: lead, level: 5 }] };
    await older(here);
    await assert.rejects(begin(), /Walk up to that spot first/);
    await older({ ...here, roadCut: [...RECUT_ROADS] });
    assert.equal((await begin()).journeyEncounterId, 'floodbell-handler');
});

test('returning to an animal met before the roads changed answers with the new place', async () => {
    for (const road of RECUT_ROADS) {
        const token = 'old-token-' + road;
        await older({ position: { area: road, x: 90, y: 48 }, wildVisit: { enteredAt: 0, slots: { 2: token }, rareSlots: [], templates: TEMPLATES } });
        await kv.set('pet-encounter-active:' + PLAYER, { playerName: PLAYER, token, requestId: 'old', pet: { id: 'a' }, journeyArea: road, journeySlot: 2, outcome: 'hit' });
        const { progress, binding: open } = await binding.openMeadowBinding(PLAYER, road, 2, 7);
        const [x, y] = door(road);
        assert.equal(open.token, token);
        assert.deepEqual(progress.journey!.position, { area: road, x, y }, road);
    }
});

test('no drill is offered on a recut road, and one in a repainted town never answers from inside a wall', async () => {
    for (const road of RECUT_ROADS) assert.equal(journeyDrill(road), undefined, road);
    let tried = 0;
    for (const area of journeyAreas()) {
        const site = journeyDrill(area.id) && area.sites.find(s => s.kind === 'drill');
        if (!site) continue;
        const [sx, sy] = site.tile, floor = journeyWalkMask(area, false);
        const wall = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => [sx + dx, sy + dy]).find(([x, y]) => !floor[y * area.width + x]);
        if (!wall) continue;
        tried++;
        await older({ position: { area: area.id, x: wall[0], y: wall[1] }, drill: { sessionId: 'open', area: area.id } });
        const { x, y } = (await drill.startJourneyDrill(PLAYER, 7)).journey!.position;
        assert.equal(floor[y * area.width + x], 1, area.id);
    }
    assert.ok(tried > 0, 'at least one drill stands beside a wall');
});

test('a spar lost from an older save ends at the healer\'s bed, not at the old tile', async () => {
    const rival = 'recutrival', room = 'abcd1234';
    const party = { spar: { room, rival } };
    // Before the bed moved, the orchard refuge was saved at this tile.
    await older({ position: { area: 'lanternwood-road', x: 90, y: 48 }, refuge: { area: 'moth-orchard', x: 28, y: 29 }, ...party });
    await older({ position: { area: 'lanternwood-road', x: 90, y: 48 }, spar: { room, rival: PLAYER } }, rival);
    const { tacticsRoomKey } = await import('../_pet-tactics/session.js');
    await kv.set(tacticsRoomKey(room), { phase: 'finished', names: { a: rival, b: PLAYER }, arenaResult: 'a' });
    const after = (await spar.recoverJourneySpar(PLAYER, await state.readFirstPactProgress(PLAYER))).journey!;
    const bed = journeyArea('moth-orchard')!.sites.find(site => site.kind === 'refuge')!.tile;
    assert.equal(after.sparResult?.outcome, 'loss');
    assert.deepEqual(after.position, { area: 'moth-orchard', x: bed[0], y: bed[1] });
    // The winner keeps the road, at the end the recut moved them to.
    const winner = (await state.readFirstPactProgress(rival)).journey!, [x, y] = door('lanternwood-road');
    assert.equal(winner.sparResult?.outcome, 'win');
    assert.deepEqual(winner.position, { area: 'lanternwood-road', x, y });
});

test('a journey that was never begun still has no trail', async () => {
    await kv.set(KEY, createFirstPactProgress());
    await assert.rejects(binding.openMeadowBinding(PLAYER, 'floodbell-road', 0, 0), /This trail is no longer here/);
});
