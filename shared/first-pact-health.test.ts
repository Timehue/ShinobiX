import assert from 'node:assert/strict';
import { test } from 'node:test';
import { healCompanion, healJourney, healthAfterFight, journeyHealthShare, journeyStartingHp, settleJourneyHealth, usesJourneyHealth, withJourneyHealth } from './first-pact-health.js';
import { courierRide } from './first-pact-journey-world.js';
import { journeyEncounter, newJourney, recordJourneyResult, type JourneyFight, type JourneyProgress } from './first-pact-journey.js';

const [A, B, C] = ['loan:a', 'loan:b', 'loan:c'];
const road = (patch: Partial<JourneyProgress> = {}): JourneyProgress => ({ ...newJourney(), scene: null, cleared: ['floodbell-handler'],
    party: [A, B], members: [A, B, C].map(key => ({ key, level: 20 })), position: { area: 'floodbell-road', x: 9, y: 9 }, ...patch });
const fallen = [{ id: A, hp: 0, maxHp: 400 }, { id: B, hp: 100, maxHp: 200 }];
/** Finish a fight the way the server does. `sealed` is what it recorded at the start. */
function finish(j: JourneyProgress, encounter: string, won: boolean, fight: Partial<JourneyFight> = {}, pets = fallen) {
    return recordJourneyResult({ ...j, fight: { sessionId: 's', encounter, party: j.party, ...fight } }, 's', won, undefined, j.party,
        { rounds: 5, fallen: 1, pets });
}

test('half of the missing health comes back, up to what the companion walked in with', () => {
    for (const [start, hp, max, after] of [
        [1000, 1000, 1000, 1000], [1000, 400, 1000, 700], [1000, 0, 1000, 500], [1000, 998, 1000, 999],
        [500, 0, 1000, 500], [500, 200, 1000, 500], [200, 0, 1000, 200], [900, 100, 1000, 550],
        // Only its own arts can leave it better off than it arrived.
        [300, 800, 1000, 800], [1000, 1, 3, 667],
    ]) assert.equal(healthAfterFight(start, hp, max), after, JSON.stringify([start, hp, max]));
});

test('a companion nobody touched keeps its exact share, at every share and size', () => {
    for (const max of [1, 7, 133, 254, 999, 4001]) for (let share = 1; share <= 1000; share++) {
        const hp = journeyStartingHp(share, max);
        assert.ok(hp >= 1 && hp <= max);
        assert.equal(healthAfterFight(share, hp, max), share);
    }
});

test('a missing or damaged record means full health, and full health is never stored', () => {
    const old = road();
    assert.equal('health' in old, false);
    assert.equal(journeyHealthShare(old, A), 1000);
    for (const [stored, share] of [[Number.NaN, 1000], [Infinity, 1000], ['5', 1000], [null, 1000], [-40, 1], [0, 1], [2000, 1000], [499.6, 500]] as const)
        assert.equal(journeyHealthShare({ health: { [A]: stored as number } }, A), share);
    assert.equal(journeyHealthShare({ health: {} }, 'constructor'), 1000);
    assert.equal('health' in withJourneyHealth(old, { [A]: 1000, stranger: 5 }), false);
    assert.deepEqual(withJourneyHealth(old, { [A]: 400, [B]: 1000, stranger: 5 }).health, { [A]: 400 });
    assert.equal(healJourney(old), old);
    assert.equal('health' in healJourney(road({ health: { [A]: 5 } })), false);
    assert.deepEqual(healCompanion(road({ health: { [A]: 5, [B]: 6 } }), A).health, { [B]: 6 });
});

test('health is carried from the win over Tovin on, and only by ordinary fights', () => {
    const before = { cleared: ['fen-first', 'floodbell-road-linnet'] }, after = { cleared: ['floodbell-handler'] };
    const uses = (j: { cleared: string[] }, id: string, replay?: 'hard' | 'unbroken' | 'weekly') => usesJourneyHealth(j, journeyEncounter(id)!, replay);
    for (const id of ['floodbell-road-maud', 'floodbell-handler', 'floodbell-acolyte-a', 'lanternwood-spur-a', 'wick-hollow-guardian']) {
        assert.equal(uses(before, id), false, id);
        assert.equal(uses(after, id), true, id);
        assert.equal(uses(after, id, 'hard'), false, id);
    }
    for (const id of ['fen-first', 'floodbell-habitat', 'floodbell-keeper', 'sitting-1', 'sitting-4']) assert.equal(uses(after, id), false, id);
});

test('a won road fight stores what is left, keeps resting companions as they were, and settles once', () => {
    const j = road({ health: { [C]: 250 } });
    const won = finish(j, 'floodbell-road-maud', true, { health: { [A]: 1000, [B]: 1000 } });
    assert.deepEqual(won.health, { [A]: 500, [B]: 750, [C]: 250 });
    assert.deepEqual(won.position, j.position);
    assert.equal(recordJourneyResult(won, 's', true, undefined, [], { rounds: 5, fallen: 1, pets: fallen }), won);
});

test('the fight against Tovin and a fight already open at release leave health alone', () => {
    const first = finish(road({ cleared: [] }), 'floodbell-handler', true);
    assert.equal('health' in first, false);
    const open = finish(road({ health: { [C]: 250 } }), 'floodbell-road-maud', true);
    assert.deepEqual(open.health, { [C]: 250 });
    // A sealed fight whose battle record is gone keeps the stored health too.
    const lost = recordJourneyResult({ ...road({ health: { [A]: 300 } }), fight: { sessionId: 's', encounter: 'floodbell-road-maud', party: [A], health: { [A]: 300 } } }, 's', true);
    assert.deepEqual(lost.health, { [A]: 300 });
});

test('every loss that ends at the refuge restores the party', () => {
    const hurt = road({ health: { [A]: 200, [C]: 250 } });
    for (const id of ['floodbell-road-maud', 'floodbell-acolyte-a', 'floodbell-spur-a', 'wick-hollow-guardian', 'floodbell-keeper', 'sitting-1']) {
        const lost = finish(hurt, id, false, { health: { [A]: 200, [B]: 1000 } });
        assert.deepEqual(lost.position, hurt.refuge, id);
        assert.equal('health' in lost, false, id);
    }
});

test('a keeper and each sitting leave the party restored, won or lost', () => {
    for (const id of ['floodbell-keeper', 'sitting-1', 'sitting-4']) for (const won of [true, false])
        assert.equal('health' in finish(road({ health: { [A]: 200, [C]: 250 } }), id, won), false, id);
    const hall = finish(road(), 'sitting-4', true).hall!;
    assert.equal(JSON.stringify(hall).includes('maxHp'), false, 'the record keeps rounds and falls only');
});

test('a friendly bout never touches the stored health', () => {
    const hurt = road({ health: { [A]: 200 } });
    for (const id of ['fen-first', 'floodbell-habitat']) for (const won of [true, false])
        assert.deepEqual(finish(hurt, id, won).health, hurt.health, id);
});

test('a replay ignores health. One lost on the road ends at the refuge, and the refuge restores everyone', () => {
    const hurt = road({ health: { [A]: 200 } }), lobby = { ...hurt, lobbyReturn: { position: hurt.position, scene: null }, position: { area: 'tournament-lobby', x: 6, y: 4 } };
    for (const replay of ['hard', 'unbroken', 'weekly'] as const) {
        assert.deepEqual(finish(hurt, 'sitting-4', true, { replay }).health, hurt.health, replay);
        const lost = finish(hurt, 'sitting-4', false, { replay });
        assert.deepEqual([lost.position, lost.health], [hurt.refuge, undefined], replay);
        // In the lobby nobody goes to a refuge, so the road party is as it was left.
        for (const won of [true, false]) assert.deepEqual(finish(lobby, 'sitting-4', won, { replay }).health, hurt.health, replay);
    }
});

test('a level gained keeps the same share of health', () => {
    const after = settleJourneyHealth(road(), { [A]: 1000 }, [{ id: A, hp: 0, maxHp: 400 }]);
    assert.equal(journeyStartingHp(after.health![A], 400), 200);
    assert.equal(journeyStartingHp(after.health![A], 500), 250);
});

test('the courier ride ends in a healer house and restores the party', () => {
    const j = road({ health: { [A]: 200 }, cleared: ['floodbell-handler', 'floodbell-keeper'], position: { area: 'floodbell-rest', x: 4, y: 5 } });
    const ride = courierRide(j, 'lanternwood-rest');
    assert.ok(typeof ride !== 'string', String(ride));
    assert.equal(ride.position.area, 'lanternwood-rest');
    assert.equal('health' in ride, false);
});
