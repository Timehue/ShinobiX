import assert from 'node:assert/strict';
import { test } from 'node:test';
import { earnedJourneyLevel, encounterLines, FEN_FIRST, fenBoutDue, fenFirstDue, journeyBattleFormat, journeyBond, journeyEncounter, JOURNEY_ENCOUNTERS, journeyFightLockReason, JOURNEY_ROADS, JOURNEY_ROUNDS, encounterGreeting, journeyMayFight, journeyOpponentCount, newJourney, recordJourneyResult, resolveJourneyParty, type JourneyChoice, type JourneyEncounter, type JourneyProgress } from './first-pact-journey.js';
import { entersWalkingExit, journeyAmbush, journeyArea, journeyAreas, journeyDistance, journeyEncounterTiles, journeyStepAllowed, journeyWalkMask, siteAvailable, siteEncounter, siteLockText, traceJourneyTrail, visibleJourneySite, waitingJourneyEncounter, type JourneyArea, type JourneySite, type Tile } from './first-pact-journey-world.js';
import { HABITATS } from './first-pact-wildlife.js';
import { FRONTIER_AREAS, FRONTIER_ENCOUNTERS, RECUT_ROADS } from './first-pact-frontier.js';
import { journeyTrainingLimit } from './first-pact-experience.js';
import { createFirstPactProgress } from './first-pact-contract.js';

import { journeySitePlan } from './first-pact-site-tiles.js';
import { journeyPath, localWalkBarrier } from './first-pact-path.js';

const keys = ['owned:a','owned:b','loan:rare-24','loan:rare-10'];
/** The door a traveler comes in by and the door to the shrine town. */
const roadEnds=(area:JourneyArea)=>FRONTIER_AREAS.get(area.id)!.road!.ends.map(id=>area.sites.find(site=>site.id===id)!.tile);
test('the Lowbank healer receives the player inside and the next southward step crosses the sill',()=>{
    const house=journeyArea('floodbell-rest')!;
    const town=journeyArea('floodbell-town')!;
    const porch=town.sites.find(site=>site.target?.area===house.id)!;
    const door=house.sites.find(site=>site.target?.area===town.id)!;
    assert.deepEqual(porch.target,{area:house.id,x:4,y:7});
    assert.deepEqual(door.paint,[4,8]);
    for(const restored of [false,true]){
        const floor=journeyWalkMask(house,restored);
        assert.equal(floor[8*house.width+4],1);
        assert.equal(entersWalkingExit(house,door,[4,6],[4,7]),false);
        assert.equal(entersWalkingExit(house,door,[4,7],[4,8]),true);
        assert.equal(entersWalkingExit(house,door,[4,8],[4,7]),false);
    }
});

test('each road handler recognizes an unfinished challenge after a loss and reconnect',()=>{
    for(const road of JOURNEY_ROADS){
        const encounter=JOURNEY_ENCOUNTERS.find(e=>e.id===road.id+'-handler')!;
        const first={...newJourney(),party:keys,scene:null};
        const fight={encounter:encounter.id,sessionId:'road',party:keys};
        assert.equal(encounterGreeting(encounter,first),encounter.intro);
        const loss=recordJourneyResult({...first,fight},fight.sessionId,false);
        const back:JourneyProgress=JSON.parse(JSON.stringify({...loss,lastResult:null}));
        assert.equal(encounterGreeting(encounter,back),road.handlers[0].retry);
        assert.deepEqual(recordJourneyResult({...back,fight},fight.sessionId,false).roadDefeats,[encounter.id]);
        const win=recordJourneyResult({...back,fight},fight.sessionId,true);
        assert.equal(encounterGreeting(encounter,win),encounter.intro);
        assert.ok(win.cleared.includes(encounter.id));
    }
});

test('road handlers watch a clear lane ahead and release it after a win',()=>{
    for(const road of JOURNEY_ROADS){
        const area=journeyArea(road.id+'-road')!,handler=area.sites.find(s=>s.id==='stop-2')!;
        const [x,y]=handler.tile,[dx,dy]=handler.watch!,traveler={...newJourney(),scene:null,party:keys};
        const lane=journeyEncounterTiles(area,traveler,handler),floor=journeyWalkMask(area,false);
        assert.ok(lane.length>1&&lane.length<=5,area.id+' '+lane.length);
        for(const [step,tile] of lane.entries()){
            assert.deepEqual(tile,[x+dx*step,y+dy*step]);
            assert.ok(floor[tile[1]*area.width+tile[0]]);
            assert.equal(waitingJourneyEncounter(area,traveler,tile),handler);
        }
        // Behind him, beside the lane and one step past its end, he does not call out.
        for(const outside of [[x-dx,y-dy],[x+dx*lane.length,y+dy*lane.length],[x+dx+dy,y+dy+dx],[x+dx-dy,y+dy-dx]] as Tile[]){
            assert.notEqual(waitingJourneyEncounter(area,traveler,outside),handler,area.id+' '+outside);
        }
        const facingWall={...handler,watch:[handler.paint![0]-x,handler.paint![1]-y] as Tile};
        assert.deepEqual(journeyEncounterTiles({...area,sites:[facingWall]},traveler,facingWall),[handler.tile]);
        const cleared={...traveler,cleared:[handler.encounter!]};
        for(const tile of lane)assert.equal(waitingJourneyEncounter(area,cleared,tile),undefined);
    }
});
test('every lookout can be walked past, or met from the shoulder outside the watch, before and after restoration',()=>{
    for(const [district,road] of JOURNEY_ROADS.entries()){
        const area=journeyArea(road.id+'-road')!,[near,far]=roadEnds(area);
        const lookouts=area.sites.filter(site=>site.id.startsWith('spur-')&&site.watch);
        assert.ok(lookouts.length,area.id);
        for(const restored of [false,true]){
            const cleared=JOURNEY_ROADS.slice(0,district+Number(restored)).map(r=>r.id+'-keeper');
            // Fen waits on the main road until the shrine is entered, so look for the lookouts after that.
            const traveler={...newJourney(),scene:null,scenes:[road.id+'-entry'],party:keys,cleared};
            const floor=journeyWalkMask(area,restored).slice();
            for(const lookout of lookouts){
                assert.ok(visibleJourneySite(lookout,traveler));
                for(const [x,y] of journeyEncounterTiles(area,traveler,lookout))floor[y*area.width+x]=0;
            }
            for(const [from,to] of [[near,far],[far,near]]){
                assert.ok(journeyPath(area,floor,from,to).length,area.id+' from '+from);
                for(const lookout of lookouts){
                    const beside=(tile:Tile)=>journeyDistance(tile,lookout.tile)===1;
                    const steps=journeyPath(area,floor,from,beside,localWalkBarrier(area,traveler));
                    assert.ok(steps.length&&beside(steps.at(-1)!),lookout.name+' from '+from);
                }
            }
        }
    }
});
test('each native partner has a standard species and a walkable feeding run in both shrine states',()=>{
    for(const habitat of Object.values(HABITATS)){
        assert.match(habitat.template,/^standard-\d+$/);
        const a=journeyArea(habitat.area)!,[x,y]=habitat.approach,[u,v]=habitat.forage;
        assert.ok((x===u)!==(y===v));
        for(const restored of [false,true]){
            const ground=journeyWalkMask(a,restored);
            for(const [cx,cy] of traceJourneyTrail([habitat.approach,habitat.forage]))
                assert.equal(ground[cy*a.width+cx],1,habitat.area+' '+[cx,cy]);
        }
    }
});
test('all six roads lead back to a changed field note and give their residents a life after the shrine',()=>{
    for(const road of JOURNEY_ROADS){
        const area=journeyArea(road.id+'-road')!;
        const mask=journeyWalkMask(area,true);
        const note=area.sites.find(site=>site.kind==='note')!;
        assert.ok(note.paint && note.approach, road.road);
        const [x,y]=note.paint, [readerX,readerY]=note.approach;
        // A traveler reading from below covers the markings with their head and shoulders. Only the dispatches on the
        // loft wall and the boards over the old working hang on the wall behind the reader.
        const onWall=['reedglass','embervault'].includes(road.id);
        assert.deepEqual([Math.abs(readerX-x),readerY-y],onWall?[0,1]:[1,0],road.fieldNote);
        for(const restored of [false,true]){
            const tiles=journeyWalkMask(area,restored);
            assert.equal(tiles[y*area.width+x],0,road.fieldNote);
            assert.ok(tiles[readerY*area.width+readerX],road.fieldNote);
        }
        for(const n of [0,3,4,5]){
            const resident=area.sites.find(site=>site.id==='stop-'+n)!;
            assert.ok(resident.after && resident.after!==resident.text,road.road+' · '+resident.name);
            assert.ok(journeyPath(area,mask,resident.approach??resident.tile,note.approach??note.tile).length,road.road);
        }
    }
});
test('party selection accepts one to six available companions in the selected order',()=>{
    const options:JourneyChoice[]=['a','b','c','d','e','f','g'].map(id=>({key:'owned:'+id,name:id,species:id,owned:true}));
    const picks=[options[4],options[2],options[0],options[1],options[5],options[3]];
    for(let size=1;size<=6;size++){
        const party=picks.slice(0,size);
        assert.deepEqual(resolveJourneyParty(party.map(o=>o.key),options),party);
    }
    const busy=options.map(o=>({...o,disabled:'Away'}));
    for(const invalid of [[],null,options.map(o=>o.key),['owned:a','owned:a'],['loan:rare-24'],['owned:missing']])
        assert.equal(typeof resolveJourneyParty(invalid,options),'string');
    assert.equal(typeof resolveJourneyParty(['owned:a'],busy),'string');
});
function start(): JourneyProgress {
    return {...newJourney(),scene:null,party:keys,members:keys.map(key=>({key,level:1}))};
}
/** Fen's bout on the main road, where the shrine waits for it. */
const requiredFen=(road:string)=>['reedglass','saltwake'].includes(road)?['spur-b']:[];
function finish(j: JourneyProgress,e: JourneyEncounter,won: boolean) {
    assert(journeyMayFight(j,e),e.id);
    const sessionId=e.id+'-'+j.revision;
    const result=recordJourneyResult({...j,fight:{sessionId,encounter:e.id,party:j.party}},sessionId,won);
    assert.equal(recordJourneyResult(result,sessionId,won),result);
    return {...result,scene:null};
}
test('all twenty-eight first wins train both leads and both reserves through level 100',()=>{
    let j=start();
    for(const [i,r] of JOURNEY_ROADS.entries()){
        for(const tail of ['handler',...requiredFen(r.id),'acolyte-a','acolyte-b','keeper']){
            j=finish(j,JOURNEY_ENCOUNTERS.find(e=>e.id===r.id+'-'+tail)!,true);
        }
        assert.equal(earnedJourneyLevel(j),16+i*15);
        for(const member of j.members)assert.ok(member.level>=16+i*15&&member.level<=journeyTrainingLimit(16+i*15,false),r.id+' '+member.level);
    }
    for(const round of JOURNEY_ROUNDS.slice(0,2))j=finish(j,round,true);
    j=finish(j,JOURNEY_ROUNDS[2],false);
    assert.equal(j.round,0);assert.deepEqual(j.position,j.refuge);
    for(const round of JOURNEY_ROUNDS)j=finish(j,round,true);
    const main=new Set(JOURNEY_ENCOUNTERS.filter(e=>!['spur','wild'].includes(e.kind)).map(e=>e.id));
    assert.equal(j.cleared.filter(id=>main.has(id)).length,28);assert.equal(j.cleared.length,30);assert.deepEqual(j.members.map(p=>p.level),[100,100,100,100]);
    assert.deepEqual(j.finalists,keys);
});
test('a first clear credits its sealed members, and Tovin can bring a new recruit back up to the main route',()=>{
    let j=start(); const handler=JOURNEY_ENCOUNTERS[0];
    j=finish(j,handler,true);assert.deepEqual(j.members.map(m=>m.level),[4,4,4,4]);
    j={...j,party:[...keys.slice(0,3),'owned:new'],members:[...j.members,{key:'owned:new',level:1}]};
    j=finish(j,handler,true);assert.deepEqual(j.members.map(m=>m.level),[4,4,4,4,4]);
    assert.deepEqual(j.cleared,[handler.id]);
    assert.deepEqual(j.lastResult?.levels,[{key:'owned:new',from:1,to:4}]);
    assert.deepEqual(finish(j,handler,true).lastResult?.levels,[]);
});
test('each regional road handler trains the traveling recruits up to the earned route level once',()=>{
    let j=start();
    for (const [index,road] of JOURNEY_ROADS.entries()) {
        const handler=JOURNEY_ENCOUNTERS.find(e=>e.kind==='road' && e.district===index)!;
        for(const tail of ['handler',...requiredFen(road.id),'acolyte-a','acolyte-b','keeper','spur-a']) {
            j=finish(j,JOURNEY_ENCOUNTERS.find(e=>e.id===road.id+'-'+tail)!,true);
        }
        const target=earnedJourneyLevel(j);
        assert.equal(target,16+index*15);
        const recruits=['loan:habitat-'+road.id,'owned:new-'+road.id];
        const visiting={...j,party:[keys[0],recruits[0],keys[1],recruits[1]],
            members:[...j.members,...recruits.map(key=>({key,level:1})),{key:'owned:at-home',level:1}]};
        assert.deepEqual(finish(visiting,handler,false).members,visiting.members);
        const win=finish(visiting,handler,true);
        assert.deepEqual(win.lastResult?.levels,recruits.map(key=>({key,from:1,to:target})));
        assert.deepEqual(win.cleared,visiting.cleared);
        assert.equal(win.members.find(p=>p.key==='owned:at-home')?.level,1);
        assert.deepEqual(finish(win,handler,true).members,win.members);
        assert(road.handlers[0].practice);
    }
});
test('the rescue skiff has a clear aisle from the quay to the outer berth past both crew',()=>{
    const boat=journeyArea('rescue-skiff')!, floor=journeyWalkMask(boat,true);
    const dock=boat.sites.find(site=>site.target?.area==='saltwake-town')!;
    const bow=boat.sites.find(site=>site.target?.area==='salt-pans')!;
    assert.equal(floor[bow.paint![1]*boat.width+bow.paint![0]],0);
    assert.equal(journeyDistance(bow.tile,bow.paint!),1);
    let from=dock.tile;
    for(const id of ['mate','passenger']){
        const person=boat.sites.find(site=>site.id===id)!;
        const [x,y]=person.paint!;
        assert.equal(floor[y*boat.width+x],0);
        assert.equal(journeyDistance(person.paint!,person.approach!),1);
        assert.ok(journeyPath(boat,floor,from,person.approach!).length);
        from=person.approach!;
    }
    assert.ok(journeyPath(boat,floor,from,bow.tile).length);
});

test('routes connect every walkable tile in either seal state and every signed stop after restoration',()=>{
    // A frontier area may be two banks joined by a field-art way; its own validator walks those.
    for(const a of journeyAreas().filter(area=>!area.frontier))for(const restored of [false,true]){
        const mask=journeyWalkMask(a,restored);
        const start=mask.indexOf(1),seen=new Set([start]),queue=[start];
        for(let n=0;n<queue.length;n++){
            const p=queue[n],x=p%a.width,y=Math.floor(p/a.width);
            for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
                const nx=x+dx,ny=y+dy,k=ny*a.width+nx;
                if(nx>=0&&ny>=0&&nx<a.width&&ny<a.height&&mask[k]&&!seen.has(k)){seen.add(k);queue.push(k);}
            }
        }
        assert.equal(seen.size,mask.reduce((sum,tile)=>sum+tile,0),a.id+' has an isolated walking tile');
        if(!restored)continue;
        for(const s of a.sites){
            assert(seen.has(s.tile[1]*a.width+s.tile[0]),a.id+'/'+s.id);
            if(s.target){
                const dest=journeyArea(s.target.area)!;
                const arrival:Tile=[s.target.x,s.target.y];
                assert(journeyWalkMask(dest,true)[arrival[1]*dest.width+arrival[0]],a.id+'/'+s.id+' arrival');
                assert(dest.sites.some(d=>d.target?.area===a.id&&journeyDistance(d.tile,arrival)===0),a.id+'/'+s.id);
            }
        }
    }
});

test('each district can be crossed before its seal and the mandatory handler controls that crossing',()=>{
    for(const a of journeyAreas()){
        if(a.kind!=='road')continue;
        const mask=journeyWalkMask(a,false).slice(),[near,far]=roadEnds(a),traveler={...newJourney(),scene:null,party:keys};
        const index=([x,y]:Tile)=>y*a.width+x;
        const start=index(near),finish=index(far);
        function reachable(){
            const seen=new Set([start]),queue=[start];
            for(let n=0;n<queue.length;n++){
                const pos=queue[n],x=pos%a.width,y=Math.floor(pos/a.width);
                for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
                    const tx=x+dx,ty=y+dy,k=ty*a.width+tx;
                    if(tx<0||ty<0||tx>=a.width||ty>=a.height||!mask[k]||seen.has(k)||!journeyStepAllowed(a,[x,y],[tx,ty]))continue;
                    seen.add(k);queue.push(k);
                }
            }
            return seen;
        }
        assert(reachable().has(finish),a.id+' must connect its two edges.');
        const handler=a.sites.find(s=>s.id==='stop-2')!;
        for(const tile of journeyEncounterTiles(a,traveler,handler))assert.equal(waitingJourneyEncounter(a,traveler,tile),handler);
        mask[index(handler.tile)]=0;
        assert(!reachable().has(finish),a.id+' must lead through its first mandatory bout.');
    }
});

test('authored site grids fit their areas and keep both shrine approaches behind the acolytes',()=>{
    for(const area of journeyAreas())for(const restored of [false,true]){
        const plan=journeySitePlan(area.id,restored);
        // Frontier fittings stand on wall fill and are checked by the frontier validator.
        if(!plan||area.frontier)continue;
        assert.equal(plan.rows.length,area.height,area.id);
        for(const row of plan.rows){
            assert.ok(row.length<=area.width,area.id);
            assert.match(row,/^[ wtsbgnerpd:WTSBGNERP~=#*!|]*$/);
        }
        for(const [art,x,y,,,state] of plan.props){
            if(state && (state==='won')!==restored || art==='ferry-boat')continue;
            assert.ok(!['~',' ',undefined].includes(plan.rows[y]?.[x]),area.id+' has unsupported '+art);
        }
        if(area.kind!=='shrine'||area.district>=6)continue;
        const door=area.sites.find(site=>site.kind==='door')!;
        const keeper=area.sites.find(site=>site.id.endsWith('keeper'))!;
        const acolytes=area.sites.filter(site=>site.forced);
        assert.equal(acolytes.length,2);
        const mask=journeyWalkMask(area,restored);
        assert.ok(journeyPath(area,mask,door.tile,keeper.tile).length);
        const traveler={...newJourney(),party:keys,scene:null};
        assert.equal(waitingJourneyEncounter(area,traveler,door.tile),undefined,area.name+' welcomes the traveler first');
        for(const site of acolytes){
            const blocked=mask.slice();
            const sight=journeyEncounterTiles(area,traveler,site);
            assert.equal(sight.length,3,area.name+' '+site.name);
            for(const [x,y] of sight)blocked[y*area.width+x]=0;
            assert.equal(waitingJourneyEncounter(area,traveler,sight[2]),site);
            assert.equal(waitingJourneyEncounter(area,{...traveler,cleared:[site.encounter!]},sight[2]),undefined);
            assert.deepEqual(journeyPath(area,blocked,door.tile,keeper.tile),[],area.id+'/'+site.id);
        }
    }
});

test('the lowered mail gangway links Floodbell to the post clerk and the boat without crossing another shrine gate',()=>{
    const shrine=journeyArea('floodbell-shrine')!,steps=journeyArea('letter-steps')!;
    const walk=shrine.sites.find(s=>s.target?.area===steps.id)!,back=steps.sites.find(s=>s.target?.area===shrine.id)!;
    const keeper=shrine.sites.find(s=>s.id==='keeper')!;
    const first={...newJourney(),party:keys,scene:null},won={...first,cleared:['floodbell-keeper']};
    assert.deepEqual(journeyPath(shrine,journeyWalkMask(shrine,false),keeper.tile,walk.tile),[]);
    const route=journeyPath(shrine,journeyWalkMask(shrine,true),keeper.tile,walk.tile);
    assert.ok(route.some(([x,y])=>journeySitePlan(shrine.id,true)!.rows[y][x]==='b'));
    for(const exit of [walk,back]){
        assert.equal(siteAvailable(exit,first),false);
        assert.equal(siteAvailable(exit,won),true);
    }
    assert.deepEqual([walk.target!.x,walk.target!.y],back.tile);
    assert.deepEqual([back.target!.x,back.target!.y],walk.tile);
    for(const id of ['post','to-gull-rock']){
        const stop=steps.sites.find(s=>s.id===id)!;
        assert.ok(journeyPath(steps,journeyWalkMask(steps,true),back.tile,stop.approach??stop.tile).length);
    }
});

test('Floodbell has two continuous three-wide stair flights and straight canal walls through both tide states',()=>{
    const shrine=journeyArea('floodbell-shrine')!;
    for(const won of [false,true]){
        const {rows}=journeySitePlan(shrine.id,won)!;
        const mask=journeyWalkMask(shrine,won);
        for(const [row,start] of [[9,8],[12,6]]){
            assert.equal(rows[row].slice(start-1,start+4),'|:::|');
            for(let x=start;x<start+3;x++)for(let y=row-1;y<=row+1;y++)
                assert.equal(mask[y*shrine.width+x],1);
        }
        rows.forEach((row,y)=>{
            const deck=won&&y>=5&&y<=7;
            assert.equal(row.slice(14,18),deck?'bbbb':'~~~~');
            for(let x=14;x<18;x++)assert.equal(mask[y*shrine.width+x],Number(deck));
        });
    }
});

test('the west shutter opens a lamp lane to the pear pickers and Siv without unlatching the orchard gate',()=>{
    const shrine=journeyArea('lanternwood-shrine')!,yard=journeyArea('siv-yard')!;
    const exit=shrine.sites.find(s=>s.target?.area===yard.id)!,back=yard.sites.find(s=>s.target?.area===shrine.id)!;
    const before=newJourney(),won={...before,cleared:['lanternwood-keeper']};
    const keeper=shrine.sites.find(s=>s.id==='keeper')!;
    const walk=(area:typeof shrine,open:boolean,start:Tile,end:Tile)=>journeyPath(area,journeyWalkMask(area,open),start,end);
    for(const door of [exit,back]){
        assert.equal(siteAvailable(door,before),false);
        assert.equal(siteAvailable(door,won),true);
    }
    assert.deepEqual([exit.target!.x,exit.target!.y],back.tile);
    assert.deepEqual([back.target!.x,back.target!.y],exit.tile);
    assert.deepEqual(walk(shrine,false,keeper.tile,exit.tile),[]);
    assert.ok(walk(shrine,true,keeper.tile,exit.tile).length);
    for(const id of ['lunch-table','to-siv-kitchen']){
        const target=yard.sites.find(s=>s.id===id)!;
        assert.ok(walk(yard,true,back.tile,target.approach??target.tile).length);
    }
    assert.equal(siteAvailable(yard.sites.find(s=>s.passage==='pear-gate')!,won),false);
});

test('the mill wheel rests against the bank and the lift is reached on its two rows of boards',()=>{
    const mill=journeyArea('rag-mill')!;
    for(const restored of [false,true]){
        const {rows,props}=journeySitePlan(mill.id,restored)!;
        const [,x,y]=props.find(([art])=>art==='sluice')!;
        assert.equal(rows[y].slice(x-1,x+2),'SS~');
        const walk=journeyWalkMask(mill,restored);
        for(let row=3;row<=12;row++)for(let col=16;col<=20;col++){
            assert.equal(walk[row*mill.width+col],Number(row===9||row===10));
        }
        const path=journeyPath(mill,walk,[1,9],[22,9]);
        assert(path.some(([col,row])=>col===18&&rows[row][col]==='b'));
    }
});

test('every healer receives a returning traveler beside the healer and within reach of the bowl table',()=>{
    for(const road of JOURNEY_ROADS){
        const room=journeyArea(road.id+'-rest')!, door=room.sites.find(s=>s.kind==='door')!;
        const town=journeyArea(road.id+'-town')!, facade=town.buildings.find(b=>b.art==='healer')!;
        const porch=facade.entrance!;
        assert.equal(porch.target?.area,room.id);
        const [x,y]=porch.tile, [dx,dy]=door.tile;
        assert.equal(entersWalkingExit(town,porch,[x,y+1],[x,y]),true);
        assert.equal(entersWalkingExit(town,porch,[x+1,y],[x,y]),false);
        const [sx,sy]=door.approach??door.tile;
        assert.equal(entersWalkingExit(room,door,[sx,sy-1],[sx,sy]),true);
        assert.equal(entersWalkingExit(room,door,[sx,sy+1],[sx,sy]),false);
        const healer=room.sites.find(s=>s.kind==='refuge')!, bowls=room.sites.find(s=>s.kind==='party')!;
        const {props,rows}=journeySitePlan(room.id,false)!;
        const table=props.find(([art])=>art==='bowl-table')!;
        // The break in the street-facing wall is directly outside the arrival tile.
        assert.match(rows[dy+1].trim(),/^\|+d\|+$/,room.name);
        assert.equal(rows[dy+1].indexOf('d'),dx,room.name);
        assert.deepEqual(healer.approach,[4,5],room.name+' saved refuge');
        assert.deepEqual(bowls.paint,table.slice(1,3),room.name+' bowl table');
        for(const restored of [false,true]){
            const mask=journeyWalkMask(room,restored);
            for(const stop of [healer,bowls]){
                const [x,y]=stop.paint!;
                assert.equal(mask[y*room.width+x],0,room.name+' occupied floor');
                assert.equal(journeyDistance(stop.approach!,stop.paint!),1);
                assert.ok(journeyPath(room,mask,door.tile,stop.approach!).length);
            }
            assert.equal(journeyDistance(healer.approach!,bowls.approach!),1);
        }
    }
});

test('the fry pools path crosses a single bridge over the stream between two earthen banks',()=>{
    const area=journeyArea('fry-pools')!,plan=journeySitePlan(area.id,false)!;
    const start=area.sites.find(s=>s.target?.area==='reedglass-road')!.tile;
    const finish=area.sites.find(s=>s.target?.area==='rag-mill')!.tile;
    const mask=journeyWalkMask(area,false);
    assert.ok(journeyPath(area,mask,start,finish).length);
    const removed=mask.slice();
    for(const [y,row] of plan.rows.entries())for(let x=0;x<row.length;x++)if(row[x]==='b')removed[y*area.width+x]=0;
    assert.deepEqual(journeyPath(area,removed,start,finish),[]);
    for(const x of [20,21,22,23]){
        assert.equal(plan.rows[12][x],'~');assert.equal(plan.rows[15][x],'~');
    }
    for(const x of [18,25])assert.equal(plan.rows[14][x],'e');
    assert.equal(plan.rows[7][9],'~');
    assert.equal(plan.rows[19][33],'~');
    const shed=plan.props.find(([art])=>art==='hatchery-shed')!;
    for(const y of [shed[2]-1,shed[2]])for(let x=shed[1]-2;x<=shed[1]+2;x++)
        assert.equal(mask[y*area.width+x],0,'shed foundation');
    const tender=area.sites.find(site=>site.id==='fingerlings')!;
    assert.ok(journeyPath(area,mask,[4,12],tender.tile).length,'workyard to the nursery');
});

test('the three tournament teams remember only their own completed road encounters',()=>{
    const first=newJourney();
    const records=['floodbell-spur-b','siv-kitchen','yellow-cuff'];
    for(const [index,round] of JOURNEY_ROUNDS.entries()){
        assert.equal(encounterGreeting(round,first),round.intro);
        for(const [seen,id] of records.entries()){
            const j={...first,...(seen===0?{cleared:[id]}:{scenes:[id]})};
            const line=encounterGreeting(round,j);
            if(seen===index)assert.notEqual(line,round.intro);
            else assert.equal(line,round.intro);
        }
    }
});

test('only the fighters earn road bonds and the third win unlocks extra participation XP', () => {
    const encounter = JOURNEY_ENCOUNTERS.find(e => e.id === JOURNEY_ROADS[0].id + '-handler')!;
    const party = ['a','b'];
    const j = {...newJourney(), scene:null, party, cleared:[encounter.id],
        members:party.map(key => ({key,level:1,roadWins:2})),
        fight:{sessionId:'bond',encounter:encounter.id,party}};
    const win = recordJourneyResult(j,'bond',true,undefined,['a','a']);
    assert.deepEqual(win.members.map(member => member.roadWins),[3,2]);
    assert.equal(journeyBond(win.members[0]).bonus,5);
    assert.equal(recordJourneyResult(j,'bond',false,undefined,['a']).members[0].roadWins,2);
    assert.equal(recordJourneyResult(win,'bond',true,undefined,['a']),win);
});

test('the fifth discovery shares XP with the party, respecting the level limit and resting roster', async () => {
    const {fieldNoteProgress,fieldNoteRewards} = await import('./first-pact-journey.js');
    const area = 'floodbell-road';
    const j: JourneyProgress = {...newJourney(),party:['a','b','c'],
        members:['a','b','c','d'].map(key=>({key,level:key==='c'?100:1})),fieldFinds:{}};
    for (const element of ['Fire','Earth','Water','Wind'] as const) {
        assert.deepEqual(fieldNoteRewards(j,area,'a').map(row=>row.gained),[25]);
        j.fieldFinds![area+'/field-note/'+element]={element,name:'Kit',xp:25};
    }
    assert.deepEqual(fieldNoteProgress(j,area).remaining,['Lightning']);
    assert.deepEqual(fieldNoteRewards(j,area,'a').map(row=>[row.key,row.gained]),[['a',50],['b',25]]);
    assert.equal(fieldNoteProgress(j,'other-road').found,0);
});

test('Fen remembers the previous road and brings the completed rope to Court', () => {
    const j = newJourney();
    for (const [i,road] of JOURNEY_ROADS.entries()) {
        const site = journeyArea(road.id+'-road')!.sites.find(s=>s.id==='spur-1')!;
        const bout = JOURNEY_ENCOUNTERS.find(e=>e.id===site.encounter)!;
        assert.equal(bout.name,'Fen');
        assert.equal(encounterGreeting(bout,newJourney()),bout.intro.replace('{ace}','partner'));
        if(i) assert.notEqual(encounterGreeting(bout,j),encounterGreeting(bout,newJourney()));
        for(const line of [site.text!,encounterGreeting(bout,j),bout.win,bout.loss])assert.doesNotMatch(line,/[{}]/);
        j.cleared.push(bout.id);
        assert.equal(encounterGreeting(bout,j),bout.win);
    }
    assert.match(encounterGreeting(JOURNEY_ROUNDS[0],j),/Six knots/);
});

test('Unbroken records retain the fastest complete team, ignore duplicate results and reset on defeat',async()=>{
    const {JOURNEY_REPLAYS,courtTotals}=await import('./first-pact-journey.js');
    let j=newJourney();
    function settle(encounter:string,rounds:number,fallen=0,won=true){
        const sessionId='session-'+j.revision;
        j=recordJourneyResult({...j,fight:{sessionId,encounter,party:['a'],partyNames:{a:'Reed'},replay:'unbroken'}},
            sessionId,won,undefined,[],{rounds,fallen});
        assert.equal(recordJourneyResult(j,sessionId,won),j);
    }
    settle(JOURNEY_REPLAYS[0],3);
    settle(JOURNEY_REPLAYS[1],5,1,false);
    assert.deepEqual(j.courtTrail,[]);
    for(const id of JOURNEY_REPLAYS)settle(id,4);
    assert.equal(j.flawlessClears,1);
    assert.deepEqual(courtTotals(j.lastCourtRun!.legs),{rounds:28,fallen:0});
    for(const id of JOURNEY_REPLAYS)settle(id,5,1);
    assert.equal(j.flawlessClears,1);
    assert.equal(j.fastestCourtRun!.difficulty,1);
    assert.equal(j.lastCourtRun!.difficulty,2);
    assert.deepEqual(j.lastCourtRun!.legs[0].team,['Reed']);
    for(const id of JOURNEY_REPLAYS)settle(id,3);
    assert.equal(j.fastestCourtRun!.difficulty,3);
    assert.equal(j.flawlessClears,2);
});

const fen=(road:string)=>journeyEncounter(road+'-spur-b')!;
const cleared=(...ids:string[]):JourneyProgress=>({...start(),cleared:ids});
/** Everything won up to a road's handler, the point where Fen's required bout falls due. */
const atTown=(road:string)=>{
    const index=JOURNEY_ROADS.findIndex(r=>r.id===road);
    return cleared(...JOURNEY_ROADS.slice(0,index).flatMap(r=>['handler','acolyte-a','acolyte-b','keeper'].map(s=>r.id+'-'+s)),road+'-handler');
};

test('every encounter brings the written number of companions in the written format',()=>{
    // handler, spur a, Fen, first acolyte, second acolyte. `s` is one at a time, `d` is a pair.
    const table:Record<string,string[]>={
        floodbell:['1 s2','4 d2','13 s2','4 s2','7 s2'], lanternwood:['16 s3','19 d4','22 s3','19 s3','22 d4'],
        reedglass:['31 s3','34 s4','35 s3','34 s3','37 s4'], embervault:['46 d4','49 d4','52 s4','49 d4','52 d4'],
        saltwake:['61 d4','64 d4','65 s4','64 d4','67 d4'], skyweir:['76 d4','79 d4','82 s4','79 d4','82 d4'],
    };
    const seen=new Set<string>();
    const sheet=(e:JourneyEncounter)=>{seen.add(e.id);return e.level+' '+(journeyBattleFormat(e)==='1v1'?'s':'d')+journeyOpponentCount(e);};
    for(const [road,rows] of Object.entries(table)){
        assert.deepEqual(['handler','spur-a','spur-b','acolyte-a','acolyte-b'].map(s=>sheet(journeyEncounter(road+'-'+s)!)),rows,road);
        const habitat=journeyEncounter(road+'-habitat')!,keeper=journeyEncounter(road+'-keeper')!;
        seen.add(habitat.id);seen.add(keeper.id);
        assert.deepEqual([journeyBattleFormat(habitat),journeyOpponentCount(habitat,6)],['1v1',1]);
        assert.equal(journeyBattleFormat(keeper),'2v2');
        assert.equal(journeyOpponentCount(keeper),4);
        assert.deepEqual([1,2,3,4,5,6].map(size=>journeyOpponentCount(keeper,size)),road==='floodbell'?[3,3,3,4,5,6]:[4,4,4,4,5,6]);
    }
    for(const e of [...JOURNEY_ROUNDS,journeyEncounter('wick-hollow-guardian')!]){
        seen.add(e.id);
        assert.deepEqual([journeyBattleFormat(e),journeyOpponentCount(e),journeyOpponentCount(e,6)],['2v2',4,4],e.id);
    }
    assert.deepEqual(JOURNEY_ENCOUNTERS.filter(e=>!seen.has(e.id)),[]);
    for(const e of FRONTIER_ENCOUNTERS)assert.equal(journeyOpponentCount(e,6),e.size,e.id);
    assert.deepEqual([journeyBattleFormat(FEN_FIRST),journeyOpponentCount(FEN_FIRST,6)],['1v1',1]);
});

test('each shrine keeper favors one element and nobody else on the main list has one',()=>{
    assert.deepEqual(JOURNEY_ROADS.map(road=>journeyEncounter(road.id+'-keeper')!.element),['Water','Fire','Lightning','Earth','Water','Wind']);
    assert.ok(JOURNEY_ENCOUNTERS.every(e=>e.kind==='keeper'||e.element===undefined));
});

test('Fen names his first companion by its species, and it grows up before Reedglass',()=>{
    const forms={Fire:['Red Fox','Crimson Fox'],Wind:['Forest Hawk','Cyclone Harrier'],Lightning:['Spark Shrew','Volt Polecat'],
        Earth:['Rock Badger','Granite Badger'],Water:['River Otter','Tide Otter']} as const;
    for(const [element,[first,grown]] of Object.entries(forms)){
        const j:JourneyProgress={...start(),rival:{element:element as keyof typeof forms}};
        assert.ok(encounterGreeting(FEN_FIRST,j).startsWith('Can my '+first+' and your partner'));
        assert.ok(encounterGreeting(fen('reedglass'),j).includes('how big my '+grown+' got'));
        assert.ok(encounterGreeting(fen('reedglass'),{...j,cleared:['lanternwood-spur-b']}).includes('Look at my '+grown+' now!'));
    }
    assert.ok(encounterGreeting(FEN_FIRST,start()).startsWith('Can my partner and your partner'));
    for(const e of [...JOURNEY_ENCOUNTERS,...FRONTIER_ENCOUNTERS,FEN_FIRST])
        for(const line of [encounterGreeting(e,start()),e.win,e.loss])assert.doesNotMatch(line,/[{}]/,e.id);
});

test('the first bout with Fen opens at the slipway and settles once, win or lose',()=>{
    const home:JourneyProgress={...start(),scenes:['doorstep'],position:{area:'home-bank',x:24,y:37}};
    const site=journeyArea('home-bank')!.sites.find(s=>s.id==='fen')!;
    assert.ok(!JOURNEY_ENCOUNTERS.includes(FEN_FIRST));
    assert.equal(journeyEncounter('fen-first'),FEN_FIRST);
    assert.equal(fenFirstDue(home),true);
    assert.equal(siteEncounter(site,home),'fen-first');
    assert.equal(siteEncounter(site,{...home,scenes:[]}),undefined);
    assert.equal(journeyMayFight({...home,scenes:[]},FEN_FIRST),false);
    assert.equal(fenFirstDue({...home,party:[]}),false);

    const settle=(won:boolean)=>recordJourneyResult({...home,fight:{sessionId:'fen',encounter:'fen-first',party:keys}},'fen',won,undefined,[keys[0]]);
    const loss=settle(false),win=settle(true);
    for(const j of [loss,win]){
        assert.equal(j.rival?.firstBout,'faced');
        assert.deepEqual(j.position,home.position);
        assert.equal(fenFirstDue(j),false);
        assert.equal(j.scene,null);
        assert.equal(journeyTrainingLimit(earnedJourneyLevel(j),false),4);
    }
    assert.deepEqual(loss.members,home.members);
    assert.equal(journeyMayFight(loss,FEN_FIRST),true,'he can be asked again after a loss');
    assert.equal(win.lastResult?.experience?.find(row=>row.key===keys[0])?.gained,130);
    assert.deepEqual([win.members[0].level,win.members[0].xp],[2,30]);
    for(const closed of [win,{...home,cleared:['floodbell-handler']}]){
        assert.equal(journeyMayFight(closed,FEN_FIRST),false);
        assert.equal(fenFirstDue(closed),false);
        assert.equal(siteEncounter(site,closed),undefined);
        assert.equal(journeyFightLockReason(closed,FEN_FIRST),'Fen is ready to move on.');
    }
    // His sealed element outlives the bout, and an older journey may still play it.
    assert.deepEqual(recordJourneyResult({...home,rival:{element:'Fire',firstBout:'due'},fight:{sessionId:'fen',encounter:'fen-first',party:keys}},'fen',false).rival,
        {element:'Fire',firstBout:'faced'});
    const {rival:_rival,...older}=home;
    assert.equal(fenFirstDue(older),false);
    assert.equal(journeyMayFight(older,FEN_FIRST),true);
});

test('Fen promises the seals on the first bout only, and greets a second try as one',()=>{
    const home:JourneyProgress={...start(),scenes:['doorstep'],rival:{element:'Fire',firstBout:'due'}};
    const play=(j:JourneyProgress,won:boolean)=>recordJourneyResult({...j,fight:{sessionId:'fen',encounter:'fen-first',party:keys}},'fen',won);
    const loss=play(home,false);
    assert.equal(loss.lastResult?.rematch,undefined);
    assert.equal(encounterLines(FEN_FIRST,loss.lastResult?.rematch),FEN_FIRST);
    assert.ok(encounterGreeting(FEN_FIRST,loss).startsWith('Ready for another go? My Red Fox'));
    for(const won of [true,false]){
        const again=play(loss,won).lastResult!,lines=encounterLines(FEN_FIRST,again.rematch);
        assert.equal(again.rematch,true);
        for(const line of [lines.intro,lines.win,lines.loss])assert.doesNotMatch(line,/seal/i);
    }
    const other=journeyEncounter('floodbell-handler')!;
    assert.equal(encounterLines(other,true),other);
});

test('a frontier trainer who was beaten greets the traveler as someone they have met',()=>{
    for(const e of FRONTIER_ENCOUNTERS){
        assert.equal(encounterGreeting(e,cleared(e.id)),e.win,e.id);
        assert.notEqual(encounterGreeting(e,start()),e.win,e.id);
    }
});

test('no line said after a fight counts the party for the player',()=>{
    for(const e of [...JOURNEY_ENCOUNTERS,...FRONTIER_ENCOUNTERS,FEN_FIRST])
        for(const line of [e.win,e.loss])assert.doesNotMatch(line,/\byour four\b/i,e.id);
});

test('Fen’s two required bouts fall due once and never for a shrine already entered',()=>{
    for(const road of ['reedglass','saltwake']){
        const due=atTown(road);
        assert.equal(fenBoutDue(due,road),true);
        for(const stop of ['spur-b','acolyte-a','acolyte-b','keeper'])
            assert.equal(fenBoutDue({...due,cleared:[...due.cleared,road+'-'+stop]},road),false,stop);
        assert.equal(fenBoutDue({...due,scenes:[road+'-entry']},road),false,'entry scene seen');
        assert.equal(fenBoutDue({...due,scene:{id:road+'-entry',page:0}},road),false,'entry scene open');
        assert.equal(fenBoutDue({...due,scene:{id:road+'-arrival',page:0}},road),true);
    }
    for(const road of ['floodbell','lanternwood','embervault','skyweir','elsewhere'])assert.equal(fenBoutDue(start(),road),false,road);
});

test('Fen stands on the main road only while his bout is due, and the shrine door names the place',()=>{
    const said:Record<string,string>={
        reedglass:'Fen is waiting on Millrace, past the footbridge. Win your bout with him before you go up to the shrine.',
        saltwake:'Fen is waiting on Chain Coast, past Jori. Win your bout with him before you go up to the shrine.',
    };
    for(const area of journeyAreas())assert.equal(area.sites.some(s=>s.id==='fen-road'),['reedglass-road','saltwake-road'].includes(area.id),area.id);
    for(const road of ['reedglass','saltwake']){
        const way=journeyArea(road+'-road')!,town=journeyArea(road+'-town')!;
        const waiting=way.sites.find(s=>s.id==='fen-road')!,lookout=way.sites.find(s=>s.id==='spur-1')!;
        const door=town.sites.find(s=>s.target?.area===road+'-shrine')!;
        const due=atTown(road),before={...due,cleared:due.cleared.slice(0,-1)};
        const beaten=finish(due,fen(road),true),entered={...due,scenes:[road+'-entry']};
        const shown=(j:JourneyProgress)=>[waiting,lookout].map(s=>{
            assert.equal(visibleJourneySite(s,j),siteAvailable(s,j));
            assert.equal(journeyEncounterTiles(way,{...j,cleared:j.cleared.filter(id=>id!==road+'-spur-b')},s).length>0||j===beaten,siteAvailable(s,j)||j===beaten);
            return siteAvailable(s,j);
        });
        assert.deepEqual(shown(before),[false,false]);
        assert.deepEqual(shown(due),[true,false]);
        assert.deepEqual(shown(beaten),[false,true]);
        assert.deepEqual(shown(entered),[false,true]);
        assert.equal(siteLockText(waiting,beaten),'That spot is empty.');
        assert.ok(siteLockText(lookout,due).startsWith('Nobody is at the lookout today. Fen is waiting on '));

        assert.equal(siteAvailable(door,due),false);
        assert.equal(visibleJourneySite(door,due),true);
        assert.equal(siteLockText(door,due),said[road]);
        // Fen's spot is still empty before the handler is beaten, so neither sentence may send the player there.
        const handler=journeyEncounter(road+'-handler')!.name;
        for(const site of [door,lookout]){
            assert.equal(siteAvailable(site,before),false);
            assert.ok(siteLockText(site,before).includes('Win against '+handler+' on the road first.'));
            assert.doesNotMatch(siteLockText(site,before),/Millrace|Chain Coast/);
        }
        for(const stop of ['acolyte-a','acolyte-b','keeper'])assert.equal(journeyFightLockReason(due,journeyEncounter(road+'-'+stop)!),said[road]);
        for(const j of [beaten,entered]){
            assert.equal(siteAvailable(door,j),true);
            assert.equal(journeyMayFight(j,journeyEncounter(road+'-acolyte-a')!),true);
        }

        // The lane is open ground with room to walk around him, and no way in or bed lies on it.
        const lane=journeyEncounterTiles(way,due,waiting);
        assert.equal(lane.length,5);
        for(const restored of [false,true]){
            const ground=journeyWalkMask(way,restored);
            for(const [x,y] of lane)assert.ok(ground[y*way.width+x]&&(ground[y*way.width+x-1]||ground[y*way.width+x+1]),road+' '+[x,y]);
        }
        const arrivals=[...journeyAreas()].flatMap(a=>a.sites.flatMap(s=>s.target?.area===way.id?[[s.target.x,s.target.y]]:[]));
        const stops=way.sites.filter(s=>s!==waiting).map(s=>[...s.tile]);
        for(const [x,y] of lane)assert.ok(![...arrivals,...stops].some(([ax,ay])=>ax===x&&ay===y),road+' lane covers '+[x,y]);
    }
});

test('no shrine lane holds a player whose fight is refused',()=>{
    for(const [index,road] of JOURNEY_ROADS.entries()){
        const shrine=journeyArea(road.id+'-shrine')!,door=journeyArea(road.id+'-town')!.sites.find(s=>s.target?.area===shrine.id)!;
        const earlier=JOURNEY_ROADS.slice(0,index).map(r=>r.id+'-keeper');
        for(const fought of [[],['spur-b'],['acolyte-a'],['spur-b','acolyte-a'],['acolyte-a','acolyte-b']])
            for(const scenes of [[],[road.id+'-entry']]){
                const j:JourneyProgress={...start(),scenes,cleared:[...earlier,...['handler',...fought].map(s=>road.id+'-'+s)]};
                // Entering plays the entry scene, so a player inside has either seen it or came through an open door.
                if(!siteAvailable(door,j)){assert.deepEqual(scenes,[]);continue;}
                const lower=shrine.sites.find(s=>s.id==='lower')!,upper=shrine.sites.find(s=>s.id==='upper')!;
                for(const site of [lower,upper])for(const tile of journeyEncounterTiles(shrine,j,site)){
                    const held=waitingJourneyEncounter(shrine,j,tile);
                    if(held===upper&&!j.cleared.includes(lower.encounter!))continue; // Only reached past the first acolyte.
                    assert.ok(held&&journeyMayFight(j,journeyEncounter(held.encounter!)!),road.id+'/'+held?.id+' '+fought);
                }
            }
    }
});

test('a lane fight is one the trainer started, at a spot the server accepts',async()=>{
    process.env.NODE_ENV='test';
    process.env.SHINOBIX_QA_MEMORY_KV='1';
    const {nearbyJourneySite}=await import('../api/first-pact/_journey-world.js');
    const sealed=JOURNEY_ROADS.map(road=>road.id+'-keeper');
    const at=(area:JourneyArea,[x,y]:Tile,won:string[]=[]):JourneyProgress=>({...cleared(...won),position:{area:area.id,x,y}});
    const caught=(area:JourneyArea,site:JourneySite,won:string[],tiles:number)=>{
        const lane=journeyEncounterTiles(area,at(area,site.tile,won),site);
        assert.equal(lane.length,tiles,area.id+'/'+site.id);
        for(const tile of lane){
            const j=at(area,tile,won);
            assert.equal(journeyAmbush(area,j,site)?.id,site.encounter,area.id+'/'+site.id+' '+tile);
            assert.equal(nearbyJourneySite(j,site.id),site);
            assert.equal(journeyAmbush(area,{...j,party:[]},site),undefined);
            assert.equal(journeyAmbush(area,{...j,cleared:[...won,site.encounter!]},site),undefined);
        }
        const [dx,dy]=site.watch!;
        assert.equal(journeyAmbush(area,at(area,[site.tile[0]+dx*tiles,site.tile[1]+dy*tiles],won),site),undefined);
    };
    const road=journeyArea('floodbell-road')!;
    caught(road,road.sites.find(s=>s.id==='stop-2')!,[],5);
    for(const [index,r] of JOURNEY_ROADS.entries())for(const id of ['lower','upper']){
        const shrine=journeyArea(r.id+'-shrine')!;
        caught(shrine,shrine.sites.find(s=>s.id===id)!,sealed.slice(0,index),3);
    }
    const never=(area:JourneyArea,site:JourneySite)=>{
        for(const tile of [site.tile,...(site.watch?journeyEncounterTiles(area,at(area,site.tile,sealed),site):[])])
            assert.equal(journeyAmbush(area,at(area,tile,sealed),site),undefined,area.id+'/'+site.id);
    };
    const kinds=new Map<string,number>();
    for(const area of journeyAreas())for(const site of area.sites){
        const e=journeyEncounter(site.encounter??'');
        if(!e)continue;
        if(['keeper','wild'].includes(e.kind)||e.kind==='trail'&&e.tier==='champion')never(area,site);
        else if(e.kind!=='trail'||!site.watch)continue;
        else {
            const j=at(area,site.tile,[...sealed,...e.after??[]]);
            const lane=journeyEncounterTiles(area,j,site);
            if(!siteAvailable(site,j)||waitingJourneyEncounter(area,j,site.tile)!==site)continue;
            assert.ok(lane.length>1);
            assert.equal(journeyAmbush(area,j,site),e);
            assert.equal(nearbyJourneySite(j,site.id),site);
        }
        kinds.set(e.kind+' '+e.tier,(kinds.get(e.kind+' '+e.tier)??0)+1);
    }
    for(const kind of ['keeper champion','wild scrapper','wild warrior','trail warrior','trail champion'])assert.ok(kinds.get(kind),kind+' is covered');
    const rail=[...journeyAreas()].flatMap(area=>area.sites.filter(s=>s.id==='rail').map(site=>[area,site] as const));
    assert.ok(rail.length);
    for(const [area,site] of rail)never(area,site);
});

test('a journey saved before Fen’s bouts loads where it stopped and can go on',async()=>{
    process.env.NODE_ENV='test';
    process.env.SHINOBIX_QA_MEMORY_KV='1';
    const {kv}=await import('../api/_storage.js');
    const {firstPactStateKey,readFirstPactProgress}=await import('../api/first-pact/_state.js');
    const {rival:_rival,roadCut:_roadCut,...fresh}=start();
    const load=async(journey:JourneyProgress)=>{
        await kv.set(firstPactStateKey('fenoldsave'),{...createFirstPactProgress(),journey});
        return (await readFirstPactProgress('fenoldsave')).journey!;
    };
    const next=(j:JourneyProgress)=>JOURNEY_ENCOUNTERS.find(e=>!['spur','wild'].includes(e.kind)&&!j.cleared.includes(e.id))!;
    const saves:JourneyProgress[]=[
        {...fresh,position:{area:'floodbell-road',x:40,y:32}},
        // A bout begun as a pair settles by its session, whatever the road book says now.
        {...fresh,position:{area:'floodbell-road',x:64,y:32},fight:{sessionId:'old',encounter:'floodbell-handler',party:keys}},
        ...JOURNEY_ROADS.map((road):JourneyProgress=>{
            const door=journeyArea(road.id+'-town')!.sites.find(s=>s.target?.area===road.id+'-shrine')!;
            return {...fresh,position:{...door.target!},cleared:atTown(road.id).cleared,scenes:[road.id+'-entry']};
        }),
    ];
    const stops=['floodbell-handler','floodbell-handler',...JOURNEY_ROADS.map(road=>road.id+'-acolyte-a')];
    for(const [index,saved] of saves.entries()){
        const j=await load(saved);
        // The road was drawn again since. A traveler who had not beaten its handler starts it from the near end.
        const [x,y]=saved.position.area==='floodbell-road'?roadEnds(journeyArea('floodbell-road')!)[0]:[saved.position.x,saved.position.y];
        assert.deepEqual(j,{...saved,position:{area:saved.position.area,x,y},roadCut:RECUT_ROADS});
        assert.equal(j.rival,undefined);
        assert.equal(fenFirstDue(j),false);
        assert.equal(next(j).id,stops[index]);
        assert.ok(journeyMayFight({...j,fight:null},next(j)),saved.position.area+' can take its next bout');
    }
    const open=await load(saves[1]),won=recordJourneyResult(open,'old',true);
    assert.deepEqual([won.cleared,won.fight,won.position],[['floodbell-handler'],null,open.position]);
    assert.equal(won.rival,undefined);
});
