import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_ENCOUNTERS, JOURNEY_ROADS, JOURNEY_ROUNDS, encounterGreeting, journeyMayFight, newJourney, recordJourneyResult, resolveJourneyParty, type JourneyChoice, type JourneyEncounter, type JourneyProgress } from './first-pact-journey.js';
import { entersWalkingExit, journeyArea, journeyAreas, journeyDistance, journeyEncounterTiles, journeyWalkMask, siteAvailable, traceJourneyTrail, waitingJourneyEncounter, type Tile } from './first-pact-journey-world.js';
import { HABITATS } from './first-pact-wildlife.js';

import { journeySitePlan } from './first-pact-site-tiles.js';
import { journeyPath, localWalkBarrier } from './first-pact-path.js';

const keys = ['owned:a','owned:b','loan:rare-24','loan:rare-10'];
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

test('road handlers watch four clear tiles ahead and release the lane after a win',()=>{
    for(const road of JOURNEY_ROADS){
        const area=journeyArea(road.id+'-road')!,handler=area.sites.find(s=>s.watch)!;
        const [x,y]=handler.tile,traveler={...newJourney(),scene:null,party:keys};
        assert.equal(waitingJourneyEncounter(area,traveler,[x-4,y]),handler);
        for(const outside of [[x-5,y],[x-2,y+1],[x+1,y]] as Tile[]){
            assert.equal(waitingJourneyEncounter(area,traveler,outside),undefined);
        }
        const facingWall={...handler,watch:[0,-1] as Tile};
        assert.equal(waitingJourneyEncounter({...area,sites:[facingWall]},traveler,[x,y-2]),undefined);
        assert.equal(waitingJourneyEncounter(area,{...traveler,cleared:[handler.encounter!]},[x-2,y]),undefined);
    }
});
test('both ends of all six lookout trails reach a shoulder outside the watch before and after restoration',()=>{
    for(const [district,road] of JOURNEY_ROADS.entries()){
        const area=journeyArea(road.id+'-road')!;
        const lookout=area.sites.find(site=>site.id.startsWith('spur-')&&site.watch)!;
        const branch=road.paths[1]; // The low bank, high bridge, barge steps, chalk ledge, market steps and summit.
        for(const restored of [false,true]){
            const cleared=JOURNEY_ROADS.slice(0,district+Number(restored)).map(r=>r.id+'-keeper');
            const traveler={...newJourney(),scene:null,party:keys,cleared};
            const floor=journeyWalkMask(area,restored).slice();
            for(const site of area.sites){
                for(const [x,y] of journeyEncounterTiles(area,traveler,site))floor[y*area.width+x]=0;
            }
            const beside=(tile:Tile)=>journeyDistance(tile,lookout.tile)===1;
            for(const entry of [branch.tiles[0],branch.tiles.at(-1)!]){
                const from:Tile=[entry[0],entry[1]];
                const steps=journeyPath(area,floor,from,beside,localWalkBarrier(area,traveler));
                assert.ok(steps.length&&beside(steps.at(-1)!),road.road+' from '+from);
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
        // A traveler reading from below covers the markings with their head and shoulders.
        assert.equal(readerY,y,road.fieldNote);
        assert.equal(Math.abs(readerX-x),1,road.fieldNote);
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
test('party selection accepts any four ready owned pets and loans only for unfilled places',()=>{
    const owned:JourneyChoice[]=['a','b','c','d','e'].map(id=>({key:'owned:'+id,name:id,species:id,owned:true}));
    const loans:JourneyChoice[]=['r','s','t','u'].map(id=>({key:'loan:'+id,name:id,species:id,owned:false}));
    const options=[...owned,...loans];
    const chosen=[owned[4],owned[1],owned[0],owned[2]];
    assert.deepEqual(resolveJourneyParty(chosen.map(p=>p.key),options),chosen);
    const mixed=[owned[0],loans[1],owned[1],loans[0]];
    const selected=mixed.map(p=>p.key);
    assert.equal(typeof resolveJourneyParty(selected,options),'string');
    const restricted=options.map(p=>p.owned&&!mixed.includes(p)?{...p,disabled:'On expedition'}:p);
    assert.deepEqual(resolveJourneyParty(selected,restricted),mixed);
    for(const invalid of [null,selected.slice(1),[selected[0],...selected.slice(0,3)],
        [owned[4].key,...selected.slice(1)],['owned:departed',...selected.slice(1)]]) {
        assert.equal(typeof resolveJourneyParty(invalid,restricted),'string');
    }
    assert.deepEqual(resolveJourneyParty(loans.map(p=>p.key),loans),loans);
});
function start(): JourneyProgress {
    return {...newJourney(),scene:null,party:keys,members:keys.map(key=>({key,level:1}))};
}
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
        for(const tail of ['handler','acolyte-a','acolyte-b','keeper']){
            j=finish(j,JOURNEY_ENCOUNTERS.find(e=>e.id===r.id+'-'+tail)!,true);
        }
        assert.deepEqual(j.members.map(p=>p.level),Array(4).fill(16+i*15));
    }
    for(const round of JOURNEY_ROUNDS.slice(0,2))j=finish(j,round,true);
    j=finish(j,JOURNEY_ROUNDS[2],false);
    assert.equal(j.round,0);assert.deepEqual(j.position,j.refuge);
    for(const round of JOURNEY_ROUNDS)j=finish(j,round,true);
    assert.equal(j.cleared.length,28);assert.deepEqual(j.members.map(p=>p.level),[100,100,100,100]);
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
        for(const tail of ['handler','acolyte-a','acolyte-b','keeper','spur-a']) {
            j=finish(j,JOURNEY_ENCOUNTERS.find(e=>e.id===road.id+'-'+tail)!,true);
        }
        const target=16+index*15;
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
    for(const a of journeyAreas())for(const restored of [false,true]){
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
                // Wick Hollow returns to the fork one pace below its entrance.
                const reach=a.id==='wick-hollow'&&dest.id==='lanternwood-road'?1:0;
                assert(dest.sites.some(d=>d.target?.area===a.id&&journeyDistance(d.tile,arrival)===reach),a.id+'/'+s.id);
            }
        }
        if(a.kind==='road'){
            const route=traceJourneyTrail(a.trails[0].tiles);
            assert(route.length>=141 && route.length<=241);
            const gate=a.sites.find(s=>s.forced)!;
            const crossed=(p:Tile)=>p[0]===gate.tile[0]&&p[1]===gate.tile[1];
            assert(route.some(crossed));
        }
    }
});

test('each district can be crossed before its seal and the mandatory handler controls that crossing',()=>{
    for(const a of journeyAreas()){
        if(a.kind!=='road')continue;
        const mask=journeyWalkMask(a,false).slice(), route=traceJourneyTrail(a.trails[0].tiles);
        const index=([x,y]:Tile)=>y*a.width+x;
        const start=index(route[0]),finish=index(route[route.length-1]);
        function reachable(){
            const seen=new Set([start]),queue=[start];
            for(let n=0;n<queue.length;n++){
                const pos=queue[n],x=pos%a.width,y=Math.floor(pos/a.width);
                for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
                    const tx=x+dx,ty=y+dy,k=ty*a.width+tx;
                    if(tx<0||ty<0||tx>=a.width||ty>=a.height||!mask[k]||seen.has(k))continue;
                    seen.add(k);queue.push(k);
                }
            }
            return seen;
        }
        assert(reachable().has(finish),a.id+' must connect its two edges.');
        mask[index(a.sites.find(s=>s.forced)!.tile)]=0;
        assert(!reachable().has(finish),a.id+' must lead through its first mandatory bout.');
    }
});

test('authored site grids fit their areas and keep both shrine approaches behind the acolytes',()=>{
    for(const area of journeyAreas())for(const restored of [false,true]){
        const plan=journeySitePlan(area.id,restored);
        if(!plan)continue;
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
