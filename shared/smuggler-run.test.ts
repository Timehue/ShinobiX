import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MERCHANT_STARTS, merchantDistance } from './merchant-run.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';
import {
    SMUGGLER_HAZARDS, SMUGGLER_LOADS, SMUGGLER_MAX_ROADS, SMUGGLER_MIN_ROADS, SMUGGLER_SCOUT_COST, SMUGGLER_TIME_MS,
    newSmugglerRun, parseSmugglerFightSource, planSmugglerRoute, smugglerAbandon, smugglerArrive, smugglerBribe, smugglerChooseRoad, smugglerDraws,
    smugglerFightSettled, smugglerFightSource, smugglerFightStarted, smugglerHazardOn, smugglerOffer, smugglerRoads, smugglerRunView, smugglerRyo,
    smugglerScout, smugglerSector, smugglerSlip, smugglerSlips, smugglerTimedOut, type SmugglerLoad, type SmugglerRun,
} from './smuggler-run.js';

const VILLAGE = 'Stormveil Village';
const T0 = 1_800_000_000_000;

function run(id = 'abcdef0123456789', load: SmugglerLoad = 'standard'): SmugglerRun {
    const made = newSmugglerRun({ id, village: VILLAGE, load, now: T0 });
    assert.ok(made);
    return made;
}
const must = (result: ReturnType<typeof smugglerArrive>): SmugglerRun => { assert.equal(result.ok, true, JSON.stringify(result)); return (result as { run: SmugglerRun }).run; };
/** A run that has picked up its load at the gate. */
const loaded = (id?: string, load?: SmugglerLoad) => { const fresh = run(id, load); return must(smugglerArrive(fresh, fresh.origin, T0)); };

/** Walk on, paying at every crossing, until a state the caller wants or the run ends. */
function walkUntil(start: SmugglerRun, want: (run: SmugglerRun) => boolean): SmugglerRun {
    let at = start;
    for (let step = 0; step < 40 && !want(at); step += 1) {
        if (at.status === 'choosing') at = must(smugglerChooseRoad(at, smugglerRoads(at)[0]!.sector));
        else if (at.status === 'moving') at = must(smugglerArrive(at, at.next, T0));
        else if (at.status === 'crossing') at = must(smugglerBribe(at, T0));
        else break;
    }
    return at;
}
/** A run id whose first walk meets a crossing, found by trying ids. */
function atCrossing(load: SmugglerLoad = 'standard', slips?: boolean): SmugglerRun {
    for (let n = 0; n < 400; n += 1) {
        const first = loaded(`seed${String(n).padStart(12, '0')}`, load);
        const stopped = must(smugglerArrive(must(smugglerChooseRoad(first, smugglerRoads(first)[0]!.sector)), smugglerRoads(first)[0]!.sector, T0));
        if (stopped.status === 'crossing' && (slips === undefined || smugglerSlips(stopped) === slips)) return stopped;
    }
    throw new Error('no crossing found');
}

describe('the smuggler\'s run: the road', () => {
    it('runs from each village\'s own gate to a sector beside Central, three to six roads away', () => {
        for (const village of Object.keys(VILLAGE_OUTSKIRTS)) {
            for (let seed = 0; seed < 8; seed += 1) {
                const route = planSmugglerRoute(village, seed);
                assert.ok(route, village);
                assert.equal(route.origin, VILLAGE_OUTSKIRTS[village]);
                assert.ok(MERCHANT_STARTS.includes(route.destination));
                const roads = merchantDistance(route.origin, route.destination);
                assert.ok(roads >= SMUGGLER_MIN_ROADS && roads <= SMUGGLER_MAX_ROADS, `${village}: ${roads} roads`);
            }
        }
        assert.equal(planSmugglerRoute('Nowhere', 0), null);
    });

    it('offers every road that gets closer, and a long way round while detours remain', () => {
        const at = loaded();
        const roads = smugglerRoads(at);
        assert.ok(roads.some((road) => road.kind === 'direct'));
        const left = merchantDistance(smugglerSector(at), at.destination);
        for (const road of roads) assert.equal(merchantDistance(road.sector, at.destination), road.kind === 'direct' ? left - 1 : left);
        assert.equal(smugglerRoads({ ...at, detours: 2 }).some((road) => road.kind === 'detour'), false);
        assert.equal(smugglerChooseRoad(at, 999).ok, false);
    });

    it('fixes what waits on a road, so a lookout\'s word holds', () => {
        const at = loaded();
        for (const road of smugglerRoads(at)) assert.equal(road.hazard, smugglerHazardOn(at.id, 1, smugglerSector(at), road.sector));
        const kinds = new Set<string>();
        for (let n = 0; n < 300; n += 1) kinds.add(String(smugglerHazardOn(`id${n}`, 1, 1, 2)));
        assert.deepEqual([...kinds].sort(), ['bandits', 'null', 'patrol']);
    });
});

describe('the smuggler\'s run: the walk', () => {
    it('starts by picking the load up at the gate, and only there', () => {
        const fresh = run();
        assert.equal(fresh.status, 'moving');
        assert.equal(fresh.next, fresh.origin);
        assert.equal(smugglerArrive(fresh, fresh.origin + 1, T0).ok, false);
        const at = must(smugglerArrive(fresh, fresh.origin, T0));
        assert.equal(at.status, 'choosing');
        assert.equal(at.cargo, SMUGGLER_LOADS.standard.cargo);
        assert.equal(smugglerArrive(at, at.origin, T0).ok, false, 'not on the road');
    });

    it('a lookout costs cargo once per sector and shows what waits on each road', () => {
        const at = loaded();
        assert.equal(smugglerRunView(at, 1000, T0).roads.every((road) => road.hazard === undefined), true);
        const scouted = must(smugglerScout(at));
        assert.equal(scouted.cargo, at.cargo - SMUGGLER_SCOUT_COST);
        const view = smugglerRunView(scouted, 1000, T0);
        assert.equal(view.canScout, false);
        assert.deepEqual(view.roads.map((road) => road.hazard), smugglerRoads(scouted).map((road) => road.hazard));
        assert.equal(smugglerScout(scouted).ok, false);
        assert.equal(smugglerScout({ ...at, cargo: SMUGGLER_SCOUT_COST }).ok, false, 'cannot spend the last of the load');
    });

    it('a detour uses one of the two long ways round', () => {
        const at = loaded();
        const detour = smugglerRoads(at).find((road) => road.kind === 'detour');
        if (!detour) return;
        assert.equal(must(smugglerChooseRoad(at, detour.sector)).detours, 1);
    });

    it('delivers when the buyer is reached with cargo left', () => {
        const done = walkUntil(loaded(), (at) => at.status === 'delivered' || at.status === 'lost');
        assert.equal(done.status, 'delivered');
        assert.equal(smugglerSector(done), done.destination);
        assert.ok(done.cargo > 0 && done.cargo <= SMUGGLER_LOADS.standard.cargo);
        assert.equal(smugglerChooseRoad(done, done.origin).ok, false);
    });
});

describe('the smuggler\'s run: a crossing', () => {
    it('paying costs that crossing\'s price and opens the road', () => {
        const stopped = atCrossing();
        const price = SMUGGLER_HAZARDS[stopped.crossing!.hazard].bribe;
        const on = must(smugglerBribe(stopped, T0));
        assert.equal(on.cargo, stopped.cargo - price);
        assert.equal(on.crossing, null);
        assert.notEqual(on.status, 'crossing');
        assert.equal(smugglerBribe(on, T0).ok, false);
    });

    it('slipping past is free when it works and dearer than paying when it fails', () => {
        const lucky = atCrossing('light', true);
        assert.equal(must(smugglerSlip(lucky, T0)).cargo, lucky.cargo);
        const caught = atCrossing('heavy', false);
        const hazard = SMUGGLER_HAZARDS[caught.crossing!.hazard];
        assert.equal(must(smugglerSlip(caught, T0)).cargo, caught.cargo - hazard.caught);
        assert.ok(hazard.caught > hazard.bribe);
        assert.equal(smugglerSlips(caught), false, 'asking again cannot change it');
    });

    it('a lighter load slips past more often', () => {
        const count = (load: SmugglerLoad) => {
            let slipped = 0;
            for (let n = 0; n < 400; n += 1) if (smugglerSlips({ ...loaded(`s${String(n).padStart(8, '0')}`, load), path: [1, 2] })) slipped += 1;
            return slipped;
        };
        const light = count('light'), standard = count('standard'), heavy = count('heavy');
        assert.ok(light > standard && standard > heavy, `${light} ${standard} ${heavy}`);
    });

    it('a fight for the road keeps the load on a win and costs the most on a loss', () => {
        const stopped = atCrossing();
        assert.deepEqual(parseSmugglerFightSource(smugglerFightSource(stopped)), { id: stopped.id, hop: 1 });
        assert.equal(parseSmugglerFightSource('mrun-abc:1:guard'), null);
        assert.equal(smugglerFightStarted(stopped, 0, T0).ok, false, 'not this crossing');
        const fighting = must(smugglerFightStarted(stopped, 1, T0));
        assert.equal(smugglerBribe(fighting, T0 + 1).ok, false, 'no paying mid-fight');
        assert.equal(smugglerAbandon(fighting, T0 + 1).ok, false);
        assert.equal(smugglerFightSettled(stopped, 1, true, T0), stopped, 'a fight never started settles nothing');
        const won = smugglerFightSettled(fighting, 1, true, T0 + 5);
        assert.equal(won.cargo, stopped.cargo);
        assert.equal(won.crossing, null);
        const lost = smugglerFightSettled(fighting, 1, false, T0 + 5);
        assert.equal(lost.cargo, stopped.cargo - SMUGGLER_HAZARDS[stopped.crossing!.hazard].beaten);
        assert.equal(smugglerFightSettled(won, 1, false, T0 + 6), won, 'settled once');
    });

    it('a load that runs out is lost', () => {
        const stopped = { ...atCrossing(), cargo: 5 };
        const gone = must(smugglerBribe(stopped, T0));
        assert.equal(gone.cargo, 0);
        assert.equal(gone.status, 'lost');
    });
});

describe('the smuggler\'s run: time and pay', () => {
    it('is lost when the buyer stops waiting, but a fight in progress may finish', () => {
        const at = loaded();
        assert.equal(smugglerTimedOut(at, T0 + SMUGGLER_TIME_MS - 1), at);
        const late = smugglerTimedOut(at, T0 + SMUGGLER_TIME_MS);
        assert.equal(late.status, 'lost');
        assert.equal(late.cargo, 0);
        const fighting = must(smugglerFightStarted(atCrossing(), 1, T0 + SMUGGLER_TIME_MS - 1000));
        assert.equal(smugglerTimedOut(fighting, T0 + SMUGGLER_TIME_MS + 1), fighting);
    });

    it('can be abandoned, for nothing', () => {
        const dropped = must(smugglerAbandon(loaded(), T0));
        assert.equal(dropped.status, 'abandoned');
        assert.equal(dropped.cargo, 0);
        assert.equal(smugglerAbandon(dropped, T0).ok, false);
    });

    it('pays by the cargo that arrives, so a bigger load is worth more', () => {
        assert.equal(smugglerRyo(100, 2000), 2000);
        assert.equal(smugglerRyo(70, 2000), 1400);
        assert.equal(smugglerRyo(0, 2000), 0);
        assert.equal(smugglerDraws(0), 0);
        assert.equal(smugglerDraws(100), 4);
        assert.equal(smugglerDraws(10), 1);
        const offer = smugglerOffer(VILLAGE, 3, 2000, 2);
        assert.ok(offer);
        assert.deepEqual(offer.loads.map((load) => load.ryo), [1200, 2000, 2800]);
        assert.ok(offer.loads[0]!.slip > offer.loads[2]!.slip);
        assert.equal(smugglerRunView(loaded(), 2000, T0).worth, 2000);
    });
});

describe('what only the server knows', () => {
    const keyed = (key: string) => { const made = newSmugglerRun({ id: 'abcdef0123456789', village: VILLAGE, load: 'standard', now: T0, key })!; return must(smugglerArrive(made, made.origin, T0)); };
    it('leaves the key out of what the smuggler is sent, and the roads differ by key and not by id', () => {
        const at = keyed('c0ffee00c0ffee00');
        assert.equal(JSON.stringify(smugglerRunView(must(smugglerScout(at)), 1000, T0)).includes('c0ffee00'), false);
        assert.equal(smugglerFightSource(at).includes('c0ffee00'), false);
        assert.ok(new Set(Array.from({ length: 30 }, (_, n) => JSON.stringify(smugglerRoads(keyed(`key${n}`))))).size > 1);
    });
});
