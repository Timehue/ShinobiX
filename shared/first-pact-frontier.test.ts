import assert from 'node:assert/strict';
import test from 'node:test';
import scenes from './first-pact-scenes.json' with { type: 'json' };
import { FRONTIER, FRONTIER_AREAS, FRONTIER_ENCOUNTERS, FRONTIER_REQUESTS, frontierEncounterId, frontierLinkId, frontierPlan, type FrontierNeed } from './first-pact-frontier.ts';
import { JOURNEY_ENCOUNTERS, JOURNEY_ROADS, journeyEncounter, newJourney, winningJourneyExperience, earnedJourneyLevel, type JourneyProgress } from './first-pact-journey.ts';
import { entersWalkingExit, frontierFaults, journeyArea, journeyAreas, journeyEncounterTiles, journeyLedge, journeyStepAllowed, journeyWalkMask, siteAvailable, visibleJourneySite, walkingExitTile, type JourneyArea, type Tile } from './first-pact-journey-world.ts';
import { applyFrontierTouch, frontierTouch, openFrontierWay, requestStep } from './first-pact-requests.ts';
import { PET_TACTICS_IDENTITIES } from './pet-tactics-catalog.ts';
import { journeyTrainingLimit } from './first-pact-experience.ts';
import { campStock } from './first-pact-camp.ts';
import { grassPatch, meadowSlot } from './first-pact-meadows.ts';

const elements = ['Fire', 'Water', 'Earth', 'Wind', 'Lightning'];
const species = new Set(PET_TACTICS_IDENTITIES.map(([id]) => id));
const byName = new Map(PET_TACTICS_IDENTITIES.map(([id, name]) => [name, id]));
const sceneIds = new Set(scenes.map(scene => scene.id.slice('first-pact-'.length)));
// FRONTIER_ONLY=<road id> checks one district's file while the others are still being written.
const only = process.env.FRONTIER_ONLY;
// The seventh file holds the roads beyond the last shrine: FRONTIER_ONLY=crown.
const FILES = FRONTIER.filter(file => !only || (JOURNEY_ROADS[file.district]?.id ?? 'crown') === only);
const frontierAreas = [...journeyAreas()].filter(area => area.frontier && FILES.some(file => file.areas.some(data => data.id === area.id)));
const walk = (area: JourneyArea, [x, y]: Tile, restored = true) => journeyWalkMask(area, restored)[y * area.width + x] === 1;
function reach(area: JourneyArea, from: Tile) {
    const mask = journeyWalkMask(area, true), seen = new Set([from[1] * area.width + from[0]]), queue = [from];
    // A way that leads back into the same area joins its two banks.
    const hops = area.sites.filter(site => site.kind === 'door' && site.target?.area === area.id);
    while (queue.length) {
        const [x, y] = queue.pop()!;
        for (const hop of hops) if (hop.tile[0] === x && hop.tile[1] === y) {
            const index = hop.target!.y * area.width + hop.target!.x;
            if (!seen.has(index)) { seen.add(index);queue.push([hop.target!.x, hop.target!.y]); }
        }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy, index = ny * area.width + nx;
            if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height || !mask[index] || seen.has(index) || !journeyStepAllowed(area, [x, y], [nx, ny])) continue;
            seen.add(index);queue.push([nx, ny]);
        }
    }
    return seen;
}
const said = (text: unknown, where: string) => {
    assert.ok(typeof text === 'string' && text.trim().length > 7, where + ': needs a real line');
    assert.ok(!/["]|--|\u2014/.test(text as string), where + ': use curly quotes and no dashes as pauses');
};
function checkNeed(need: FrontierNeed | undefined, where: string) {
    for (const id of need?.cleared ?? []) assert.ok(journeyEncounter(id), where + ': unknown encounter ' + id);
    for (const id of [...need?.done ?? [], ...need?.started ?? []]) assert.ok(FRONTIER_REQUESTS.has(id), where + ': unknown request ' + id);
    for (const id of need?.scenes ?? []) assert.ok(sceneIds.has(id), where + ': unknown scene ' + id);
    if (need?.seal !== undefined) assert.ok(JOURNEY_ROADS[need.seal], where + ': unknown seal');
}

test('frontier ids are unique and do not shadow the roads', () => {
    const ids = FRONTIER.flatMap(file => file.areas.map(area => area.id));
    for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]{2,30}$/, id + ': area ids are short kebab-case');
    assert.equal(new Set(ids).size, ids.length);
    const encounters = FRONTIER_ENCOUNTERS.map(e => e.id);
    assert.equal(new Set(encounters).size, encounters.length);
    for (const id of encounters) assert.ok(!JOURNEY_ENCOUNTERS.some(e => e.id === id), id);
    const requests = FRONTIER.flatMap(file => file.requests.map(request => request.id));
    assert.equal(new Set(requests).size, requests.length);
    FRONTIER.forEach((file, index) => assert.equal(file.district, index));
});

test('every frontier plan is a closed, connected place', () => {
    assert.deepEqual(frontierFaults.filter(fault => FILES.some(file => file.district === fault.district)).map(fault => fault.fault), []);
    for (const file of FILES) for (const data of file.areas) assert.ok(journeyArea(data.id), data.id + ': the area was not built');
    for (const area of frontierAreas) {
        const data = FRONTIER_AREAS.get(area.id)!, plan = frontierPlan(area.id)!;
        assert.deepEqual([area.width, area.height], data.size, area.id + ': size');
        for (const row of plan.rows) assert.equal(row.length, area.width, area.id + ': ragged row');
        said(data.blurb, area.id + ' blurb');
        const doors = area.sites.filter(site => site.kind === 'door');
        assert.ok(doors.length, area.id + ': no way in');
        const ground = reach(area, doors[0].tile);
        for (const site of area.sites) {
            const [x, y] = site.tile;
            assert.ok(x >= 0 && y >= 0 && x < area.width && y < area.height, area.id + '/' + site.id + ': off the map');
            assert.ok(walk(area, site.tile), area.id + '/' + site.id + ': stands on blocked ground at ' + site.tile);
            assert.ok(ground.has(y * area.width + x), area.id + '/' + site.id + ': cannot be reached from the first door');
            if (site.paint && site.kind !== 'door') assert.ok(!walk(area, site.paint), area.id + '/' + site.id + ': a traveler could stand on them');
        }
        // No pocket of floor behind a pool or a crate: every walking tile can be walked to.
        const stranded: string[] = [];
        journeyWalkMask(area, true).forEach((open, index) => { if (open && !ground.has(index)) stranded.push(index % area.width + ',' + Math.floor(index / area.width)); });
        assert.deepEqual(stranded.slice(0, 8), [], area.id + ': walking tiles no one can reach (make them `foot` or join them)');
        // The world is walked, not picked from a list: a way on foot stands against a wall or the map edge,
        // so a traveler who keeps walking passes through it. Boats and field-art ways wait to be asked.
        for (const door of doors) {
            if (door.obstacle || /boat|ferry|skiff|lift/i.test(door.name)) continue;
            const [x, y] = door.tile, open = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < area.width && ty < area.height && walk(area, [tx, ty]);
            const through = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => open(x - dx, y - dy) && (!open(x + dx, y + dy) || !open(x + 2 * dx, y + 2 * dy)));
            assert.ok(through, area.id + '/' + door.id + ': put this way out against a wall or the map edge, so walking on carries the traveler through');
        }
        const spots = area.sites.map(site => (site.paint ?? site.tile).join(','));
        assert.equal(new Set(spots).size, spots.length, area.id + ': two things share a tile');
        const names = area.sites.map(site => site.id);
        assert.equal(new Set(names).size, names.length, area.id + ': duplicate site id');
        if (data.arrivalScene) assert.ok(sceneIds.has(data.arrivalScene), area.id + ': arrival scene');
    }
});

test('every link lands on open ground at both ends and every area can be reached', () => {
    const joined = new Map<string, string[]>();
    for (const file of FILES) for (const link of file.links) {
        for (const [id, x, y] of [link.a, link.b]) {
            const area = journeyArea(id);
            assert.ok(area, 'link to missing area ' + id);
            assert.ok(x >= 0 && y >= 0 && x < area.width && y < area.height, id + ': link tile ' + [x, y] + ' is off the map');
            for (const restored of [false, true]) assert.ok(walk(area, [x, y], restored), id + ': link tile ' + [x, y] + ' is blocked');
            if (!area.frontier || area.kind === 'road') {
                assert.ok(Math.min(area.district, 5) <= file.district || link.needs?.seal !== undefined, id + ': links a later district without a seal');
                for (const site of area.sites) {
                    if (site.target?.area === (id === link.a[0] ? link.b[0] : link.a[0])) continue;
                    const gap = Math.abs(site.tile[0] - x) + Math.abs(site.tile[1] - y);
                    assert.ok(gap >= 2, id + ': link at ' + [x, y] + ' crowds ' + site.id);
                    assert.ok(!(site.forced || site.watch) || gap >= 6, id + ': link at ' + [x, y] + ' sits in a challenge lane');
                }
            }
        }
        said(link.out, 'link ' + link.a[0]);said(link.back, 'link ' + link.b[0]);
        checkNeed(link.needs, 'link ' + link.a[0]);
        if (link.needs) said(link.lock, 'link ' + link.a[0] + ' lock line');
        if (link.obstacle) {
            assert.ok(elements.includes(link.obstacle.element));
            said(link.obstacle.text, 'obstacle');said(link.obstacle.opened, 'obstacle opened');
        }
        joined.set(link.a[0], [...joined.get(link.a[0]) ?? [], link.b[0]]);
        joined.set(link.b[0], [...joined.get(link.b[0]) ?? [], link.a[0]]);
    }
    const found = new Set([...journeyAreas()].filter(area => !area.frontier || area.kind === 'road').map(area => area.id)), queue = [...found];
    while (queue.length) for (const next of joined.get(queue.pop()!) ?? []) if (!found.has(next)) { found.add(next);queue.push(next); }
    for (const area of frontierAreas) assert.ok(found.has(area.id), area.id + ': no link leads here');
    // Inside one area every door must be walkable from every other, both ways: a ledge may not strand anyone.
    for (const area of frontierAreas) {
        const doors = area.sites.filter(site => site.kind === 'door');
        for (const from of doors) {
            const ground = reach(area, from.tile);
            for (const door of doors) assert.ok(ground.has(door.tile[1] * area.width + door.tile[0]), area.id + '/' + door.id + ': cut off from ' + from.id);
        }
    }
});

test('a ledge drops onto open ground and nothing stands on it', () => {
    for (const area of frontierAreas) {
        const marks = frontierPlan(area.id)!.marks;
        for (const [y, row] of marks.entries()) for (let x = 0; x < row.length; x++) {
            const drop = journeyLedge(area, [x, y]);
            if (!drop) continue;
            const where = area.id + ': ledge at ' + [x, y];
            assert.ok(walk(area, [x, y]), where + ' is blocked');
            for (const [tile, side] of [[[x - drop[0], y - drop[1]], 'top'], [[x + drop[0], y + drop[1]], 'foot']] as const) {
                assert.ok(walk(area, tile as Tile), where + ' has no open ground at its ' + side);
                assert.ok(!journeyLedge(area, tile as Tile), where + ' runs straight into another ledge');
            }
            assert.ok(!area.sites.some(site => [site.tile, site.paint, site.approach].some(t => t && t[0] === x && t[1] === y)), where + ' has something standing on it');
        }
        // From every door, every site can still be reached: no ledge closes a place off for good.
        for (const door of area.sites.filter(site => site.kind === 'door')) {
            const ground = reach(area, door.tile);
            for (const site of area.sites) assert.ok(ground.has(site.tile[1] * area.width + site.tile[0]), area.id + '/' + site.id + ': a ledge cuts it off from ' + door.id);
        }
    }
});

test('trainers are fair, named and placed where they can see', () => {
    const open = { ...newJourney(), party: ['a'], cleared: JOURNEY_ROADS.map(road => road.id + '-keeper') } as JourneyProgress;
    for (const file of FILES) for (const data of file.areas) for (const trainer of data.trainers ?? []) {
        const where = data.id + '/' + trainer.id, id = frontierEncounterId(data.id, trainer.id);
        const encounter = journeyEncounter(id)!;
        assert.equal(encounter.kind, 'trail');
        assert.ok(Number.isInteger(trainer.level) && trainer.level >= 0 && trainer.level <= 14, where + ': level is an offset from 0 to 14');
        assert.ok(encounter.level <= 99);
        assert.ok((trainer.size ?? 3) >= 1 && (trainer.size ?? 3) <= 6, where + ': team of one to six');
        if (trainer.format === '2v2') assert.ok((trainer.size ?? 3) >= 2, where + ': a pair needs two');
        for (const element of trainer.elements ?? []) assert.ok(elements.includes(element), where + ': element ' + element);
        assert.ok((trainer.elements?.length ?? 0) <= (trainer.size ?? 3), where + ': more elements than companions');
        if (trainer.lead) assert.ok(species.has(trainer.lead), where + ': unknown lead ' + trainer.lead);
        said(trainer.intro, where + ' intro');said(trainer.win, where + ' win');said(trainer.loss, where + ' loss');
        checkNeed(trainer.needs, where);checkNeed(trainer.gone, where);
        if (trainer.scene) assert.ok(sceneIds.has(trainer.scene) && trainer.scene.endsWith('-challenge'), where + ': a battle scene id ends in -challenge');
        if (trainer.winScene) assert.ok(sceneIds.has(trainer.winScene), where + ': win scene');
        if (trainer.watch) {
            const area = journeyArea(data.id)!, site = area.sites.find(s => s.id === trainer.id)!;
            const ready = { ...open, cleared: [...open.cleared, ...(trainer.needs?.cleared ?? [])] };
            assert.ok(journeyEncounterTiles(area, ready, site).length >= 2, where + ': a watcher needs open ground in front');
        }
    }
});

test('a frontier win trains the party without lifting the training limit', () => {
    const encounter = FRONTIER_ENCOUNTERS[0];
    if (!encounter) return;
    const j = { ...newJourney(), party: ['a', 'b'], members: [{ key: 'a', level: 1 }, { key: 'b', level: 1 }],
        cleared: JOURNEY_ROADS.slice(0, encounter.district).map(road => road.id + '-keeper') } as JourneyProgress;
    const route = earnedJourneyLevel(j), limit = journeyTrainingLimit(route, false);
    const gains = winningJourneyExperience(j, encounter, ['a', 'b'], ['a']);
    assert.ok(gains.length);
    for (const gain of gains) assert.ok(gain.to <= limit && gain.limit === limit, 'limit stays at the road limit');
    assert.equal(earnedJourneyLevel({ ...j, cleared: [...j.cleared, encounter.id] }), route);
});

test('people, finds and requests are complete and can be finished', () => {
    const everything = { ...newJourney(), party: ['a'], members: [{ key: 'a', level: 1 }], finalists: ['a'],
        cleared: [...JOURNEY_ROADS.map(road => road.id + '-keeper'), ...FRONTIER_ENCOUNTERS.map(e => e.id)],
        scenes: [...sceneIds] } as JourneyProgress;
    for (const file of FILES) {
        for (const data of file.areas) {
            for (const person of data.people ?? []) {
                said(person.text, data.id + '/' + person.id);
                if (person.after) said(person.after, data.id + '/' + person.id + ' after');
                checkNeed(person.needs, data.id + '/' + person.id);checkNeed(person.gone, data.id + '/' + person.id);
                if (person.scene) assert.ok(sceneIds.has(person.scene), data.id + '/' + person.id + ': scene');
            }
            for (const find of data.finds ?? []) { said(find.text, data.id + '/' + find.id);checkNeed(find.needs, data.id + '/' + find.id); }
        }
        for (const request of file.requests) {
            const where = 'request ' + request.id;
            said(request.name.padEnd(8, ' '), where);said(request.offer, where + ' offer');said(request.thanks, where + ' thanks');said(request.log, where + ' log');
            checkNeed(request.needs, where);
            const site = (at: readonly [string, string]) => journeyArea(at[0])?.sites.find(s => s.id === at[1]);
            assert.ok(site(request.giver), where + ': giver ' + request.giver);
            assert.ok(request.steps.length >= 1 && request.steps.length <= 6, where + ': one to six steps');
            assert.equal(request.steps.at(-1)!.kind, 'talk', where + ': ends by talking to someone');
            const { meals = 0, charms = 0, xp = 0, keepsake } = request.reward;
            assert.ok(meals + charms + xp > 0 || keepsake, where + ': a reward');
            assert.ok(meals <= 3 && charms <= 2 && xp <= 1, where + ': reward too large');
            for (const [index, step] of request.steps.entries()) {
                const stop = site(step.at);
                assert.ok(stop, where + ' step ' + index + ': no site ' + step.at);
                said(step.hint, where + ' hint ' + index);said(step.text, where + ' text ' + index);
                if (step.kind === 'win') assert.equal(stop.kind, 'battle', where + ' step ' + index + ': win needs a trainer');
                else assert.notEqual(stop.kind, 'battle', where + ' step ' + index + ': talk steps cannot be a trainer');
                if (step.kind === 'find') assert.equal(stop.find, 'thing', where + ' step ' + index + ': a find step takes a find with no supply');
                if (step.kind === 'art') assert.ok(elements.includes(step.element!), where + ' step ' + index + ': element');
            }
            // Walk the request from offer to thanks with every art in the party.
            let j = everything;
            const giverArea = journeyArea(request.giver[0])!, giver = site(request.giver)!;
            assert.ok(visibleJourneySite(giver, j) && siteAvailable(giver, j), where + ': giver hidden with everything done');
            const offer = frontierTouch(j, giverArea.id, giver, elements);
            assert.ok(offer?.kind === 'offer' && offer.request.id === request.id, where + ': the giver offers something else first');
            j = applyFrontierTouch(j, giverArea.id, giver, elements);
            for (let guard = 0; guard < 8 && j.frontier?.requests?.[request.id] !== undefined; guard++) {
                const { step } = requestStep(j, request)!;
                assert.ok(step, where + ': stuck with no step');
                const stop = site(step.at)!;
                assert.ok(visibleJourneySite(stop, j), where + ': step site ' + step.at + ' is hidden while the request is active');
                const before = j;
                j = applyFrontierTouch(j, step.at[0], stop, elements);
                assert.notEqual(j, before, where + ': step at ' + step.at + ' does nothing');
            }
            assert.ok(j.frontier?.done?.includes(request.id), where + ': never completes');
            const stock = campStock(j.camp);
            assert.ok(stock.meals >= meals && stock.charms >= charms);
            assert.equal(stock.fish, 0);assert.equal(stock.paper, 0);
        }
    }
    // A thing that only a request needs must wait for that request.
    for (const area of frontierAreas) for (const stop of area.sites.filter(s => s.find === 'thing'))
        assert.ok(stop.needs?.started?.length, area.id + '/' + stop.id + ': a request item needs `needs.started`');
});

test('a blocked way opens once, for the element it asks for', () => {
    for (const area of frontierAreas) for (const door of area.sites.filter(site => site.obstacle)) {
        const j = { ...newJourney(), cleared: JOURNEY_ROADS.map(road => road.id + '-keeper'), scenes: [...sceneIds],
            frontier: { done: [...FRONTIER_REQUESTS.keys()] } } as JourneyProgress;
        assert.equal(siteAvailable(door, j), false);
        const element = door.obstacle!.element;
        assert.ok(String(openFrontierWay(j, door, [])).endsWith((element === 'Earth' ? 'Bring an ' : 'Bring a ') + element + ' companion in your party.'));
        const opened = openFrontierWay(j, door, [door.obstacle!.element]);
        assert.ok(typeof opened !== 'string' && siteAvailable(door, opened));
    }
});

// Opened ways are saved under these keys. A key that moves shuts a way the player already opened.
const WAY_KEYS = [
    'the-backwater:7,36>the-backwater', 'bellfoot-sump:29,11>bellfoot-pit', 'tideline:36,10>tideline',
    'charcoal-track:5,56>charcoal-track', 'lampblack-den:13,14>lampblack-den', 'lampblack-deep:18,10>lampblack-deep',
    'owl-vaults:18,18>owl-vaults', 'root-stair:11,3>root-stair-high',
    'lock-ladder:34,11>lock-ladder', 'lock-ladder:63,6>lock-ladder', 'reed-maze:13,31>reed-maze',
    'reed-maze:25,28>glasswater-grotto', 'wheel-pit-sump:3,15>wheel-pit',
    'spoil-road:22,30>spoil-road', 'kiln-line:36,10>kiln-line', 'kiln-line:33,5>kiln-line', 'kiln-line:50,21>underlode',
    'deep-wet-cut:25,8>deep-wet-cut', 'knockers-gallery:33,11>knockers-rest',
    'breakwater:35,13>breakwater', 'outer-light:23,9>under-light', 'wrack-flats:30,9>wrack-flats', 'chainlocker:20,17>chainlocker',
    'cornice-walk:16,46>cornice-walk', 'cornice-walk:14,31>cornice-walk', 'cornice-walk:17,12>cornice-walk',
    'ice-stair-foot:12,14>ice-stair-foot', 'weir-vault:31,17>weir-vault-deep', 'fold-track:26,17>fold-track',
    'the-long-stair:22,29>the-long-stair', 'undercourt-stores:21,13>undercourt-stores', 'undercourt-rows:18,14>undercourt-rows',
    'undercourt-count:28,17>undercourt-count', 'the-unfenced:14,15>the-unfenced',
    // One on each main road.
    'floodbell-road:74,20>floodbell-road', 'lanternwood-road:20,40>lanternwood-road', 'reedglass-road:30,6>reedglass-road',
    'embervault-road:73,8>embervault-road', 'saltwake-road:70,19>saltwake-road', 'skyweir-road:19,14>skyweir-road',
];
test('the forty field-art ways keep their saved keys', () => {
    const links = FRONTIER.flatMap(file => file.links.filter(link => link.obstacle));
    assert.equal(WAY_KEYS.length, 40);
    assert.deepEqual(links.map(frontierLinkId).sort(), [...WAY_KEYS].sort());
    const doors = [...journeyAreas()].flatMap(area => area.sites.filter(site => site.obstacle));
    for (const key of WAY_KEYS) assert.equal(doors.filter(door => door.key === key).length, 2, key + ': one door at each end');
});

test('an opened way is crossed on foot from both ends, the lift bridge included', () => {
    for (const area of [...journeyAreas()]) for (const door of area.sites.filter(site => site.obstacle))
        assert.deepEqual(walkingExitTile(area, door), door.tile, area.id + '/' + door.id);
    const ladder = journeyArea('lock-ladder')!, bridge = ladder.sites.filter(site => site.name === 'Cross the lift bridge');
    assert.equal(bridge.length, 2);
    for (const door of bridge) {
        const [x, y] = door.tile;
        const steps = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => walk(ladder, [x - dx, y - dy]));
        assert.ok(steps.some(([dx, dy]) => entersWalkingExit(ladder, door, [x - dx, y - dy], door.tile)), door.id + ': no step carries the traveler across');
    }
});

test('wild ground lists real standard and rare companions', () => {
    for (const file of FILES) for (const data of file.areas) {
        if (!data.wild) continue;
        const area = journeyArea(data.id)!;
        assert.ok(data.wild.standard.length >= 2 && data.wild.rare.length >= 1, data.id + ': at least two standard and one rare companion');
        for (const [tier, names] of [['standard', data.wild.standard], ['rare', data.wild.rare], ['legendary', data.wild.sanctum?.legendary ?? []], ['mythic', data.wild.sanctum?.mythic ?? []]] as const)
            for (const name of names) assert.ok(byName.get(name)?.startsWith(tier + '-'), data.id + ': ' + name + ' is not a ' + tier + ' companion');
        for (const slot of [0, 2, 4]) assert.ok(meadowSlot(data.id, slot)?.name, data.id + ': feeding ground ' + slot);
        assert.equal(data.wild.meadows.length, 3, data.id + ': three meadows');
        for (const [x, y] of data.wild.meadows) assert.ok(walk(area, [x, y]), data.id + ': meadow ' + [x, y] + ' is blocked');
    }
});

// Wild animals walk in the tall grass, so a feeding ground outdoors needs a stand of it to walk in.
test('every outdoor feeding ground stands in tall grass', () => {
    for (const file of FILES) for (const data of file.areas) {
        if (!data.wild || ['cave', 'ruin', 'mine'].includes(data.look)) continue;
        for (const slot of [0, 2, 4]) {
            const ground = meadowSlot(data.id, slot)!;
            if (ground.terrain !== 'water') assert.ok(grassPatch(data.id, ground.home).size >= 6, data.id + ': feeding ground ' + slot + ' at ' + ground.home);
        }
    }
});

// Fittings are scenery with a reason to be where they are, not things dropped in a walkway.
test('a fitting stands on blocked ground, and a way out has a painted piece beside it', () => {
    const through = /arch|bridge/, faults: string[] = [];
    for (const file of FILES) for (const data of file.areas) {
        const area = journeyArea(data.id)!, props = (data.props ?? []) as [string, number, number, number, number][];
        for (const [art, x, y] of props) {
            const tile: Tile = [Math.floor(x), Math.floor(y)];
            if (through.test(art) || tile[0] < 0 || tile[1] < 0 || tile[0] >= area.width || tile[1] >= area.height) continue;
            if (walk(area, tile)) faults.push(data.id + ': ' + art + ' stands in the walking ground at ' + tile + '. Give it a foot or move it to a wall');
        }
        if (data.look === 'house') continue;
        for (const door of area.sites.filter(site => site.kind === 'door' && site.target && site.target.area !== area.id)) {
            if (!props.some(([, x, y]) => Math.hypot(x - door.tile[0], y - door.tile[1]) <= 3.2)) faults.push(data.id + '/' + door.id + ': nothing painted marks this way out at ' + door.tile);
        }
    }
    assert.deepEqual(faults, []);
});
