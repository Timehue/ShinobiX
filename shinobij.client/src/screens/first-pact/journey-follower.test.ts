import { strict as assert } from 'node:assert';
import { it } from 'node:test';
import { newJourney, type JourneyChoice } from '../../../../shared/first-pact-journey';
import { journeyArea, journeyWalkMask, type Tile } from '../../../../shared/first-pact-journey-world';
import { journeyFollower, journeyPetArt, journeyPets } from './journey-follower';
import { petVisualId } from '../../data/pet-evolutions';
import { petCloseupPresentationModel } from '../../lib/pet-3d-models';
import { meadowSlot } from '../../../../shared/first-pact-meadows';
import { closestPartyBowls, closestWildTrack, localAtlasMark, padHeading, nextJourneyStop, readAtlasMark } from './journey-directions';
import { paintPet } from './journey-floodbell';
import { PET_FIELD_CONTACTS, PET_TRAVEL_MS } from '../../generated/pet-travel';
import { petScenicPortraitImage } from '../../lib/pet-scenic-portrait';
import { PET_SCENIC_PORTRAITS } from '../../lib/pet-portrait-assets.generated';
import type { Pet } from '../../types/pet';

const area = journeyArea('floodbell-road')!;
const mask = journeyWalkMask(area, false);
const species = 'starter-lightning';
const open = (x: number, y: number) => x > 0 && x < area.width && y < area.height && mask[y * area.width + x] === 1;
/** The clearing where a wild animal waits. */
const den = (slot: number, template: string): Tile => {
    const [x, y] = meadowSlot(area.id, slot, undefined, Array(5).fill(template))!.home;
    return [x, y];
};

it('steers a held pad through corners, pauses in the center and releases outside the pad', () => {
    for (const radius of [48,69,80]) {
        assert.equal(padHeading(0,-radius,radius,null),'up');
        assert.equal(padHeading(.58*radius,-.56*radius,radius,'up'),'up');
        assert.equal(padHeading(radius,-.3*radius,radius,'up'),'right');
        assert.equal(padHeading(.53*radius,.6*radius,radius,'right'),'right');
        assert.equal(padHeading(0,radius,radius,'right'),'down');
        assert.equal(padHeading(0,.2*radius,radius,'down'),null);
        assert.equal(padHeading(-radius,0,radius,null),'left');
        assert.equal(padHeading(-2*radius,0,radius,'left'),null);
    }
});

it('keeps the field and party model on the same evolved stage for owned starters and loans', () => {
    const lead = { key:'owned:trial', owned:true, species, name:'Sparky', rarity:'rare' };
    for (const evolutionStage of [0,1,2] as const) {
        const hero = journeyPetArt(lead, [{id:'trial',rarity:'rare',evolutionStage}]);
        assert.equal(petVisualId(hero), species + ['', '-r', '-l'][evolutionStage]);
        assert.equal(petCloseupPresentationModel(hero)?.visualId, petVisualId(hero));
    }
    const guest = journeyPetArt({ ...lead, key:'loan:rare-24', owned:false, species:'rare-24' });
    assert.equal(petVisualId(guest),'rare-24');
    assert.equal(petCloseupPresentationModel(guest)?.visualId,petVisualId(guest));
});

it('adds stored companions after the carried ones, and a carried pet wins over its stored copy', () => {
    const stored = (id:string, extra = {}): JourneyChoice => ({ stored:true, key:'owned:'+id, owned:true, species, name:'Stored '+id, realLevel:8,
        look:{ id, templateId:species, name:'Stored '+id, rarity:'legendary', element:'Lightning', evolutionStage:2, ...extra } });
    const carried = [{ id:'a', name:'Ash' }, { id:'b', name:'Birch' }] as Pet[];
    const pets = journeyPets(carried, [stored('c'), stored('a'), { key:'owned:b', owned:true, species, name:'Birch' }, stored('d')]);
    assert.deepEqual(pets.map(pet => pet.id), ['a','b','c','d']);
    assert.equal(pets[0], carried[0]);
    assert.equal(pets[2].level, 8);
    assert.deepEqual(journeyPets(undefined), []);
    // The stored starter keeps its own stage on the road, and species art when its picture was too large to send.
    assert.equal(petVisualId(journeyPetArt(stored('c'), pets)), species + '-l');
    assert.equal(petScenicPortraitImage(pets[2]), PET_SCENIC_PORTRAITS[species + '-l']);
});

it('finds a reachable set of bowls and stays in the current healer house when already there', () => {
    const fresh = newJourney();
    const rest = { ...fresh, scene:null, position:{area:'floodbell-rest',x:4,y:5} };
    assert.deepEqual(closestPartyBowls(rest),{area:'floodbell-rest',site:'bowls',distance:0});
    const road = { ...rest, party:['owned:first'], position:{area:area.id,x:32,y:24} };
    const marker = closestPartyBowls(road)!;
    assert.ok(marker.distance > 0);
    assert.equal(journeyArea(marker.area)?.sites.find(site=>site.id===marker.site)?.kind, 'party');
    assert.equal(closestPartyBowls({ ...rest, lobbyReturn:{position:road.position, scene:null} }), undefined);
});

it('traces the previous tile around a corner and keeps its footing when a stride stops or reverses', () => {
    const follow = journeyFollower();
    // Any corner on open ground will do: one step east, then one south.
    const cell = mask.findIndex((_, i) => {
        const x = i % area.width, y = Math.floor(i / area.width);
        return open(x, y) && open(x + 1, y) && open(x + 1, y + 1);
    });
    const x = cell % area.width, y = Math.floor(cell / area.width);
    const start: Tile = [x, y], east: Tile = [x + 1, y], turn: Tile = [x + 1, y + 1];
    const initial = follow(area, mask, species, start, undefined, 1);
    assert.equal(mask[initial.y * area.width + initial.x], 1);
    assert.equal(initial.moving, false);
    follow(area, mask, species, east, start, 1);
    const corner = follow(area, mask, species, turn, east, .5);
    assert.equal(corner.x, x + .5);
    assert.equal(corner.y, y);
    assert.equal(corner.angle, Math.PI / 2);
    const halt = follow(area, mask, species, turn, undefined, 1);
    assert.deepEqual([halt.x, halt.y], east);
    assert.equal(halt.moving, false);
    const back = follow(area, mask, species, east, turn, .5);
    assert.ok(Math.abs(back.x - east[0]) > .3);
    const settled = follow(area, mask, species, east, undefined, 1);
    assert.deepEqual([settled.x, settled.y], turn);
    const changed = follow(area, mask, 'standard-1', den(4, 'standard-1'), undefined, 1);
    const [farX, farY] = den(4, 'standard-1');
    assert.ok(Math.hypot(changed.x - farX, changed.y - farY) <= 1);
    assert.equal(changed.moving, false);
});

it('follows the current animal identity, expires a spent slot and never follows stale tracks into another field', () => {
    const j = { ...newJourney(), scene: null, position: { area: area.id, x: 32, y: 24 },
        wildVisit: { enteredAt: 2, slots: {}, templates: ['standard-1'] } };
    const key = 'floodbell-road/tracks-0-standard-1';
    const mark = readAtlasMark(key, j)!;
    assert.equal(mark.animal?.template, 'standard-1');
    assert.deepEqual(localAtlasMark(j, mark)?.tile, den(0, 'standard-1'));
    assert.equal(nextJourneyStop(j, mark), undefined);
    assert.equal(readAtlasMark(key, { ...j, wildVisit: { ...j.wildVisit, slots: { 0: 'spent' } } }), undefined);
    assert.equal(readAtlasMark(key, { ...j, wildVisit: { ...j.wildVisit, templates: ['standard-3'] } }), undefined);
    assert.equal(readAtlasMark(key, { ...j, position: { ...j.position, area: 'home' } }), undefined);
    assert.equal(readAtlasMark('floodbell-road/tracks-17-standard-1', j), undefined);
});

it('tracks only fresh discoveries across visited roads and hands navigation to the local trail on arrival', () => {
    const visit = {enteredAt: 7, slots:{}, templates:['standard-1','standard-3','standard-0','standard-3','standard-4']};
    const here = { ...newJourney(), scene: null, rival: undefined, party:['scout'], position: {area:'home-bank',x:3,y:4},
        meadowDay:{day:'2026-12-12',areas:{[area.id]:visit}} };
    const trail = closestWildTrack(here, 'standard-1')!;
    assert.equal(trail.area.id,area.id);
    assert.equal(trail.slot,0);
    const key = area.id + '/tracks-0-standard-1';
    const mark = readAtlasMark(key, here)!;
    assert.equal(nextJourneyStop(here, mark)?.target?.area,area.id);
    assert.match(localAtlasMark(here,mark)!.description,/Snow Rabbit/);
    assert.equal(closestWildTrack(here,'rare-1'),undefined);
    const [nearX, nearY] = den(1, 'standard-3');
    const arrived = {...here,position:{area:area.id,x:nearX,y:nearY},wildVisit:visit};
    assert.deepEqual(localAtlasMark(arrived,readAtlasMark(key,arrived))?.tile,den(0,'standard-1'));
    assert.equal(closestWildTrack(arrived,'standard-3')?.slot,1);
    const spent = {...arrived,wildVisit:{...visit,slots:{0:'searched',1:'searched'}}};
    assert.equal(closestWildTrack(spent,'standard-1'),undefined);
    assert.equal(closestWildTrack(spent,'standard-3')?.slot,3);
    assert.equal(readAtlasMark(key,spent),undefined);
    assert.equal(readAtlasMark(key,{...here,meadowDay:undefined}),undefined);
    assert.equal(closestWildTrack({...here,party:[]},'standard-1'),undefined);
});

it('keeps the ground or hover pivot fixed through every idle, walk and run in eight headings', () => {
    const atlas = { naturalWidth: 768, naturalHeight: 2304 } as HTMLImageElement;
    const draws: number[][] = [];
    const c = { drawImage: (_: unknown, ...args: number[]) => draws.push(args) } as unknown as CanvasRenderingContext2D;
    const cell = atlas.naturalWidth / 8;
    // Both bats, Tide Minnow and Marsh Eel hover above the field. No other
    // sheet in the roster may fall back to the center of the cell.
    const hovering = Object.keys(PET_TRAVEL_MS).filter(id => !PET_FIELD_CONTACTS[id]);
    assert.deepEqual(hovering.sort(), ['rare-18', 'standard-18', 'standard-32', 'standard-34']);
    for (const [id, durations] of Object.entries(PET_TRAVEL_MS)) {
        // Each heading has its own floor pivot, including the airborne part of a stride.
        const contacts = PET_FIELD_CONTACTS[id];
        if (contacts) assert.equal(contacts.length, 16, id);
        assert.equal(durations.length, 3, id);
        for (let turn = 0; turn < 8; turn++) {
            const footX = contacts ? contacts[2 * turn] / 1000 : .5;
            const footY = contacts ? contacts[2 * turn + 1] / 1000 : .965;
            for (const [phase, duration] of durations.entries()) {
                for (let frame = 0; frame < 8; frame++) {
                    const ms = duration * (frame + .5) / 8;
                    paintPet(c, atlas, 35, 72, 48, turn * Math.PI / 4, phase > 0, ms, id, phase === 2);
                    assert.equal(draws.length, 1, id);
                    const [left, top, w, h, x, y, width, height] = draws.pop()!;
                    assert.deepEqual([left, top, w, h], [frame * cell, (turn * 3 + phase) * cell, cell, cell], id);
                    assert.ok(width > 0 && width === height, id);
                    assert.equal(x, 35 - width * footX, id);
                    assert.equal(y, 72 - height * footY, id);
                }
            }
        }
    }
});

it('centers an unrecognized sheet on the fallback ground line', () => {
    const atlas = { naturalWidth: 768, naturalHeight: 2304 } as HTMLImageElement;
    const draws: number[][] = [];
    const c = { drawImage: (_: unknown, ...args: number[]) => draws.push(args) } as unknown as CanvasRenderingContext2D;
    paintPet(c, atlas, 35, 72, 48, 0, false, 0);
    const [, , , , x, y, width, height] = draws[0];
    assert.equal(x + width / 2, 35);
    assert.equal(y + height * .965, 72);
});
