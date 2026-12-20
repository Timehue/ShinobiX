import test from 'node:test';
import assert from 'node:assert/strict';
import {lifeSceneView,parseLifeState,lifeHuntSites} from './sector-life.js';
import {lifeRegionFor} from './sector-life-content.js';
import {parseShrineCare} from './sector-life-memory.js';
import {CHRONICLE_STOP_SECTOR,CHRONICLE_STOP_SEATS,CHRONICLE_WATCH_TILES} from './sector-chronicle-stop.js';
import {PLAYABLE_WILD_SECTOR_IDS} from './sector-geo.js';
import {LIFE_STANDING_CODES,lifeStandingTiles} from './sector-life-standing.js';
import {lifeWalkPath} from './sector-life-path.js';
import {isWalkableTile} from './sector-walk-mask.js';

/** Thirty hours of samples, cycling weather, errand stage and shrine upkeep, catch
 * every traveler stop, crew post, courier, keeper and pilgrim. The 337 s step
 * drifts against the five-minute traveler slots and the world day, so each
 * combination is seen at many times of day. A hunt party and the roadside
 * Chronicle match need state only a player or the server writes, so their stops
 * are added directly. */
function standingTiles(sector:number):number[] {
    const tiles=new Set<number>(),start=Date.UTC(2026,9,1);
    for(let i=0;i<480;i++){
        // Eight samples span one 45-minute window, so a step cycle of eight
        // would pin each errand stage to the same window phase. Twelve drifts it.
        const now=start+i*337_000,weather=i%2?'rain':'clear',step=Math.floor(i/3)%4,tier=Math.floor(i/8)%3;
        for(const actor of lifeSceneView(sector,{...parseLifeState(null,now),step,updatedAt:now-60_000},now,weather,undefined,undefined,{tier,...parseShrineCare(null,now)}).actors)
            for(const tile of [actor.restTile,actor.workTile,...[...actor.phases??[],...actor.cyclePhases??[]].map(phase=>phase.workTile)])if(tile!==undefined)tiles.add(tile);
    }
    if(lifeRegionFor(sector).event==='tracks'){const stops=lifeHuntSites(sector);tiles.add(stops.scout);tiles.add(stops.tracker);}
    if(sector===CHRONICLE_STOP_SECTOR)for(const tile of [...CHRONICLE_STOP_SEATS,...CHRONICLE_WATCH_TILES])tiles.add(tile);
    return [...tiles].sort((a,b)=>a-b);
}

test('the client table of resident standing tiles matches the live sector-life cast',()=>{
    const last=Math.max(...PLAYABLE_WILD_SECTOR_IDS);
    const expected=Array.from({length:last},(_,i)=>PLAYABLE_WILD_SECTOR_IDS.includes(i+1)?standingTiles(i+1):[]);
    const codes=expected.map(tiles=>tiles.map(tile=>tile.toString(36).padStart(2,'0')).join('')).join(',');
    assert.equal(LIFE_STANDING_CODES,codes,`Residents moved. Replace LIFE_STANDING_CODES in shared/sector-life-standing.ts with:\n'${codes}'`);
    for(let sector=1;sector<=last;sector++)assert.deepEqual(lifeStandingTiles(sector),expected[sector-1],`sector ${sector} decodes`);
});

test('sectors without residents reserve nothing',()=>{
    assert.deepEqual(lifeStandingTiles(0),[]);
    assert.deepEqual(lifeStandingTiles(54),[]);
    assert.deepEqual(lifeStandingTiles(75),[]);
    assert.ok(lifeStandingTiles(55).includes(70),"Gen's road stop in sector 55");
});

test('walking behind foreground scenery is for players while residents use the visible lane', () => {
    // Sector 43's cottage door faces tile 99 in the 2026-12 repaint (the fenced garden now blocks 109).
    for (const [sector, porch, cover] of [[7, 65, 28], [43, 104, 80], [43, 99, 86], [45, 80, 44]] as const) {
        assert(isWalkableTile(sector, cover));
        assert.equal(lifeWalkPath(sector, porch, cover), null);
        assert(!lifeStandingTiles(sector).includes(cover));
        for (const tile of lifeStandingTiles(sector)) {
            const path = lifeWalkPath(sector, porch, tile);
            assert(path && !path.includes(cover), `hidden destination ${sector}:${tile}`);
        }
    }
});
