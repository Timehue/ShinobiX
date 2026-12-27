import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fenBoutDue, JOURNEY_ENCOUNTERS, JOURNEY_LOANS, JOURNEY_ROADS, JOURNEY_ROUNDS, newJourney, recordJourneyResult, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { entersWalkingExit, journeyArea, journeyAreas, journeyEncounterTiles, journeySiteDistance, journeyWalkMask, siteAvailable, siteEncounter, visibleJourneySite, waitingJourneyEncounter, walkingExitTile, type Tile } from '../../../../shared/first-pact-journey-world';
import { FRONTIER_REQUESTS } from '../../../../shared/first-pact-frontier';
import { journeyPath, localWalkBarrier, walkingDirections } from '../../../../shared/first-pact-path';
import { TOWN_ERRANDS, TOWN_WORKERS } from '../../../../shared/first-pact-town-errands';
import { currentDestination, fieldApproach, fieldInteraction, freshWildTracks, localAtlasMark, localDirections, openItinerary, readAtlasMark, rematchDestination, walkToSite, wildlifeReferral } from './journey-directions';
import { ROAD_WALKS } from '../../../../shared/first-pact-road-walks';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { wildSlotLevel } from '../../../../shared/first-pact-wild-levels';

const BOUT_ROADS=['reedglass','saltwake'];
const party=JOURNEY_LOANS.map(id=>'loan:'+id);
/** The roadside trainers of one road. A traveler past them has only the handlers left to meet. */
const roadside=(id:string)=>journeyArea(id)!.sites.flatMap(s=>s.watch&&!s.forced&&s.encounter?.startsWith(id)?[s.encounter]:[]);
/** Where the traveler steps onto a road from the place before it. */
function roadEntry(id:string,from:string):Tile{
    const {x,y}=journeyArea(from)!.sites.find(s=>s.target?.area===id)!.target!;
    return [x,y];
}
/** Wherever the guide sends a traveler, the place is there and every way to it is open. */
function reachable(j:JourneyProgress){
    const goal=currentDestination(j),area=journeyArea(goal.area)!;
    assert.ok(area,goal.area);
    if(goal.site){
        const site=area.sites.find(s=>s.id===goal.site);
        assert.ok(site&&visibleJourneySite(site,j),goal.title+' names '+goal.site);
    }
    assert.ok(openItinerary(j,goal.area),goal.title+' cannot be entered');
    return goal;
}

test('E walks up to a labelled site from the painted doorway at Home Bank',()=>{
    const j={...newJourney(),scene:null,scenes:['wake','doorstep']};
    const bank=journeyArea('home-bank')!,door=bank.sites.find(s=>s.target?.area==='home')!;
    const mask=journeyWalkMask(bank,false);
    // Below the painted doorway, two tiles north of the door's step.
    const doorway:Tile=[door.tile[0],door.tile[1]-2];
    assert.equal(mask[doorway[1]*bank.width+doorway[0]],1);
    assert.equal(fieldInteraction(bank,j,doorway),undefined);
    assert.equal(fieldApproach(bank,j,doorway),door);
    const route=walkToSite(bank,j,doorway,door).steps;
    assert.ok(route.length>0&&journeySiteDistance(door,route.at(-1)!)<=1);
    // Already within reach, E opens the site itself; far away, E does nothing.
    assert.equal(fieldApproach(bank,j,[door.tile[0],door.tile[1]-1]),undefined);
    assert.equal(fieldApproach(bank,j,[60,32]),undefined);
    // The painted house carries the same door, so a tap on its doorway opens it too.
    assert.equal(bank.buildings.find(b=>b.art==='home')?.entrance,door);
});

test('each road’s first witness and wildlife sighting are reachable on foot before a handler stops the traveler',()=>{
    const j={...newJourney(),scene:null,party:JOURNEY_LOANS.map(id=>'loan:'+id)};
    let previous=journeyArea('home-bank')!;
    for(const road of JOURNEY_ROADS){
        const area=journeyArea(road.id+'-road')!;
        const entry=previous.sites.find(site=>site.target?.area===area.id)?.target;
        assert.ok(entry,'Missing arrival from '+previous.name);
        j.cleared.push(...roadside(area.id));
        let from:Tile=[entry.x,entry.y];
        for(const id of ['stop-0','stop-1']){
            const site=area.sites.find(s=>s.id===id)!;
            assert.equal(site.kind,id==='stop-0'?'person':'animal');
            j.position={area:area.id,x:from[0],y:from[1]};
            const route=walkToSite(area,j,from,site);
            assert.equal(route.guard,undefined,area.name+' to '+site.name);
            assert.ok(route.steps.length,site.name);
            // A tap selects the animal directly. On foot the deckhand speaks first
            // at the bait pier, one pace before the heron's viewing spot.
            const floor=journeyWalkMask(area,false);
            const walk=journeyPath(area,floor,from,tile=>journeySiteDistance(site,tile)<=1 &&
                fieldInteraction(area,j,tile)?.id===id,localWalkBarrier(area,j,site));
            assert.ok(walk.length && walk.length<=route.steps.length+1,site.name+' is out of keyboard reach');
            assert.ok(walk.every(tile=>!waitingJourneyEncounter(area,j,tile)),area.name+' interrupts the walk');
            from=walk[walk.length-1];
            assert.equal(fieldInteraction(area,j,from)?.id,id,area.name+' at '+from);
        }
        j.cleared.push(road.id+'-keeper');
        previous=journeyArea(road.id+'-town')!;
    }
});

test('defeat routes join the physical opponent, the restarted bracket or the correct registrar',()=>{
    const j=newJourney();
    j.scene=null;
    j.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    j.refuge={area:'lanternwood-rest',x:4,y:5};
    j.cleared=JOURNEY_ROADS.map(r=>r.id+'-keeper');
    // Whoever lost inside a shrine has already walked through its door.
    j.scenes=JOURNEY_ROADS.map(r=>r.id+'-entry');
    for(const opponent of JOURNEY_ENCOUNTERS){
        const fight={encounter:opponent.id,sessionId:'loss',party:j.party};
        const settled=recordJourneyResult({...j,round:3,fight,cleared:j.cleared.filter(id=>id!==opponent.id)},'loss',false);
        const retry=rematchDestination(settled);
        if(opponent.habitat){assert.equal(retry,undefined);continue;}
        assert.ok(retry,opponent.name);
        if(opponent.kind==='round'){
            assert.equal(settled.round,0);
            assert.equal(retry.site.id,'rail');
            assert.equal(retry.area.id,'tournament');
        }else assert.equal(retry.site.encounter,opponent.id);
        assert.ok(openItinerary(settled,retry.area.id),opponent.name+' has an open return route');
        assert.deepEqual(settled.position,j.refuge);
    }
    const fight={encounter:JOURNEY_ROUNDS[3].id,sessionId:'cup',party:j.party,replay:'unbroken' as const};
    for(const inLobby of [true,false]){
        const settled=recordJourneyResult({...j,fight,lobbyReturn:inLobby?{position:j.position,scene:null}:undefined},'cup',false);
        assert.equal(settled.lastResult?.replay,'unbroken');
        const post=rematchDestination(settled)!;
        assert.equal(post.area.id,inLobby?'tournament-lobby':'tournament');
        assert.equal(post.site.kind,'desk');
    }
    const legacy={sessionId:'old',encounter:'floodbell-keeper',won:false,levels:[]};
    assert.equal(rematchDestination({...j,lastResult:legacy})?.site.kind,'desk');
    assert.equal(rematchDestination({...j,lastResult:{...legacy,won:true}}),undefined);
});

test('the way back to Fen leads to the spot where he is standing',()=>{
    for(const id of BOUT_ROADS){
        const before=JOURNEY_ROADS.slice(0,JOURNEY_ROADS.findIndex(r=>r.id===id)).map(r=>r.id+'-keeper');
        const lost:JourneyProgress={...newJourney(),scene:null,party,cleared:[...before,id+'-handler'],position:{area:id+'-rest',x:4,y:5},
            lastResult:{sessionId:'fen',encounter:id+'-spur-b',won:false,levels:[]}};
        assert.equal(rematchDestination(lost)?.site.id,'fen-road');
        assert.ok(openItinerary(lost,rematchDestination(lost)!.area.id));
        // A shrine already entered leaves him at the lookout.
        assert.equal(rematchDestination({...lost,scenes:[id+'-entry']})?.site.id,'spur-1');
        // A mark saved on either spot follows him.
        const road=id+'-road';
        assert.equal(readAtlasMark(road+'/spur-1',lost)?.site?.id,'fen-road');
        assert.ok(localAtlasMark({...lost,position:{area:road,x:0,y:0}},readAtlasMark(road+'/spur-1',lost)));
        assert.equal(readAtlasMark(road+'/fen-road',{...lost,cleared:[...lost.cleared,id+'-spur-b']})?.site?.id,'spur-1');
    }
    const first:JourneyProgress={...newJourney(),scene:null,party,scenes:['doorstep'],rival:{firstBout:'faced'},
        lastResult:{sessionId:'fen',encounter:'fen-first',won:false,levels:[]}};
    const again=rematchDestination(first)!;
    assert.equal(again.area.id,'home-bank');
    assert.equal(siteEncounter(again.site,{...first,position:{area:'home-bank',x:0,y:0}}),'fen-first');
    assert.equal(rematchDestination({...first,cleared:['floodbell-handler']}),undefined);
});

test('the action prompt follows each animal’s feeding run and gives a sightline challenge priority',()=>{
    const j={...newJourney(),party:JOURNEY_LOANS.map(id=>'loan:'+id),scene:null};
    for(const habitat of Object.values(HABITATS)){
        const area=journeyArea(habitat.area)!;
        const animal=area.sites.find(s=>s.kind==='animal')!;
        for(const at of [habitat.approach,habitat.forage])assert.equal(fieldInteraction(area,j,at),animal,area.name);
    }
    const road=journeyArea('floodbell-road')!;
    const tovin=road.sites.find(s=>s.forced)!,[wx,wy]=tovin.watch!;
    assert.equal(tovin.name,'Tovin');
    assert.equal(fieldInteraction(road,j,[tovin.tile[0]+wx,tovin.tile[1]+wy],[wx,wy]),tovin);
    const room=journeyArea('reedglass-rest')!;
    assert.equal(fieldInteraction(room,j,[4,4],[1,0])?.id,'bowls');
    assert.equal(fieldInteraction(room,j,[4,4],[-1,0])?.id,'healer');
});

test('approaching wildlife takes one step wherever the traveler can already see a reachable viewing spot one step away',()=>{
    for(const area of journeyAreas()){
        const animal=area.sites.find(s=>s.kind==='animal');
        if(!animal)continue;
        for(const restored of [false,true]){
            const j={...newJourney(),scene:null,cleared:restored?JOURNEY_ROADS.map(r=>r.id+'-keeper'):[]};
            const floor=journeyWalkMask(area,restored),blocked=localWalkBarrier(area,j,animal);
            let approaches=0;
            for(let y=0;y<area.height;y++)for(let x=0;x<area.width;x++){
                const from:Tile=[x,y];
                if(!floor[y*area.width+x] || journeySiteDistance(animal,from)!==2)continue;
                const neighbors=Object.values(walkingDirections).map(([dx,dy]):Tile=>[x+dx,y+dy]);
                const inReach=neighbors.filter(([tx,ty])=>floor[ty*area.width+tx] &&
                    !blocked(ty*area.width+tx,from,[tx,ty]) && journeySiteDistance(animal,[tx,ty])<=1);
                if(!inReach.length)continue;
                const {steps,guard}=walkToSite(area,j,from,animal);
                assert.equal(guard,undefined,area.name);
                assert.equal(steps.length,1,area.name+' from '+from);
                assert.ok(inReach.some(([tx,ty])=>steps[0][0]===tx && steps[0][1]===ty));
                approaches++;
            }
            assert.ok(approaches,area.name);
        }
    }
});

test('each district has a visible side-trail watch, a clear bypass and a handler who waits to be asked',()=>{
    for(const {id} of JOURNEY_ROADS){
        const area=journeyArea(id+'-road')!,spurs=area.sites.filter(s=>s.id.startsWith('spur-'));
        assert.equal(spurs.filter(s=>s.watch).length,1,id);
        assert.equal(spurs.filter(s=>!s.watch&&!s.forced).length,1,id);
        const post=spurs.find(s=>s.watch)!;
        const before=JOURNEY_ROADS.slice(0,area.district),previous=before.at(-1);
        const from=roadEntry(area.id,previous?previous.id+'-town':'home-bank'),town=area.sites.find(s=>s.target?.area===id+'-town')!;
        const settled=[...before.map(r=>r.id+'-keeper'),...roadside(area.id)];
        // On two roads Fen waits lower down until he is beaten or the shrine is begun.
        const spots=post.encounter===id+'-spur-b'&&BOUT_ROADS.includes(id)?[[id+'-acolyte-a'],[id+'-keeper']]:[[],[id+'-keeper']];
        for(const cleared of spots){
            const j={...newJourney(),party,cleared:[...settled,id+'-handler',...cleared],position:{area:area.id,x:from[0],y:from[1]}};
            const lane=journeyEncounterTiles(area,j,post);
            assert.ok(lane.length>1,post.name+' watches no ground');
            for(const at of lane)assert.equal(waitingJourneyEncounter(area,j,at),post,post.name);
            // The way to town never needs this bout, and winning it frees the lane.
            const route=walkToSite(area,j,from,town);
            assert.ok(route.steps.length,post.name);
            assert.equal(route.guard,undefined,post.name);
            const won={...j,cleared:[...j.cleared,post.encounter!]};
            for(const at of lane)assert.equal(waitingJourneyEncounter(area,won,at),undefined,post.name);
        }
    }
});

test('Fen watches the trail below the handler while his bout is due, with room to pass him',()=>{
    for(const id of BOUT_ROADS){
        const area=journeyArea(id+'-road')!,post=area.sites.find(s=>s.id==='fen-road')!;
        const [x,y]=post.tile,[dx,dy]=post.watch!;
        const j:JourneyProgress={...newJourney(),scene:null,party,cleared:[id+'-handler'],position:{area:area.id,x,y}};
        assert.equal(fenBoutDue(j,id),true);
        assert.equal(waitingJourneyEncounter(area,j,[x+dx,y+dy]),post);
        assert.equal(waitingJourneyEncounter(area,{...j,cleared:[]},[x+dx,y+dy]),undefined,'he comes out after the handler');
        assert.equal(waitingJourneyEncounter(area,{...j,cleared:[id+'-handler',id+'-spur-b']},[x+dx,y+dy]),undefined);
        const door=journeyArea(id+'-town')!.sites.find(s=>s.target?.area===id+'-shrine')!;
        assert.equal(siteAvailable(door,j),false);
        assert.equal(openItinerary(j,id+'-shrine'),undefined);
    }
});

test('directions warn about an unavoidable crossing',()=>{
    let previous='home-bank';
    for(const road of JOURNEY_ROADS){
        const area=journeyArea(road.id+'-road')!,from=roadEntry(area.id,previous),town=area.sites.find(s=>s.target?.area===road.id+'-town')!;
        const j={...newJourney(),party,cleared:roadside(area.id),position:{area:area.id,x:from[0],y:from[1]}};
        assert.equal(walkToSite(area,j,from,town).guard?.name,road.handlers[0].name);
        previous=road.id+'-town';
    }
});

test('the atlas offers the cellar from the pool first, then from the picking shed',()=>{
    const j={...newJourney(),scene:null,cleared:['floodbell-keeper'],position:{area:'wick-hollow',x:18,y:29}};
    const destinations=(target:string)=>openItinerary(j,target)?.map(leg=>leg.exit.target?.area);
    assert.deepEqual(destinations('moth-orchard'),['lanternwood-road','moth-orchard']);
    j.cleared.push('wick-hollow-guardian');
    assert.deepEqual(destinations('moth-orchard'),['moth-orchard']);
    j.position={area:'moth-orchard',x:24,y:28};
    assert.deepEqual(destinations('wick-hollow'),['lanternwood-road','wick-hollow']);
    assert.deepEqual(openItinerary({...j,orchardCellarOpen:true},'wick-hollow')?.map(leg=>leg.exit.target?.area),['wick-hollow']);
});

test('Siv’s three outside doors accept a step toward the house and let people walk along the porch',()=>{
    for(const id of ['lanternwood-road','lanternwood-town','siv-yard']){
        const area=journeyArea(id)!,door=area.sites.find(site=>site.target?.area==='siv-kitchen')!;
        const [x,y]=door.tile;
        assert.equal(journeyWalkMask(area,true)[(y+1)*area.width+x],1,id);
        assert.equal(entersWalkingExit(area,door,[x,y+1],door.tile),true,id);
        for(const side of [-1,1])assert.equal(entersWalkingExit(area,door,[x+side,y],door.tile),false,id);
    }
});

test('every open walking exit handles approaches from all four directions like a manual step',()=>{
    const j=newJourney(),helper={key:'loan:'+JOURNEY_LOANS[0],name:'Young Direwolf'};
    j.cleared=JOURNEY_ROADS.map(road=>road.id+'-keeper');
    j.passages={'pear-gate':helper,'tile-hoist':helper};
    for(const area of journeyAreas()){
        const avoidExit=localWalkBarrier(area,j);
        for(const site of area.sites){
            const sill=walkingExitTile(area,site);
            if(!sill)continue;
            const blocksChosenExit=localWalkBarrier(area,j,site);
            const targets=site.workSide&&site.paint?[sill,site.paint]:[sill];
            for(const to of targets)for(const [dx,dy] of Object.values(walkingDirections)){
                const from:Tile=[to[0]-dx,to[1]-dy],cell=to[1]*area.width+to[0];
                // A bolted hatch is a wall door too. Only an open exit needs steering around.
                assert.equal(avoidExit(cell,from,to),siteAvailable(site,j)&&entersWalkingExit(area,site,from,to),area.id+'/'+site.id);
                assert.equal(blocksChosenExit(cell,from,to),false,site.name);
            }
        }
    }
});

test('every shrine opens for a traveler who walks or taps into its gateway and lets them walk back out',()=>{
    for(const road of JOURNEY_ROADS){
        const town=journeyArea(road.id+'-town')!,shrine=journeyArea(road.id+'-shrine')!;
        const gate=town.sites.find(s=>s.target?.area===shrine.id)!;
        const [x,y]=gate.tile;
        assert.equal(town.buildings.find(b=>b.art==='shrine')!.entrance,gate,road.id+' gateway tap');
        assert.equal(entersWalkingExit(town,gate,[x,y+1],[x,y]),true,road.id+' walking in');
        assert.equal(entersWalkingExit(town,gate,[x+1,y],[x,y]),false,road.id+' passing the gate');
        const out=shrine.sites.find(s=>s.target?.area===town.id)!;
        const [ox,oy]=out.tile;
        assert.deepEqual([gate.target!.x,gate.target!.y],out.tile);
        assert.equal(entersWalkingExit(shrine,out,[ox,oy-1],[ox,oy]),true,road.id+' walking out');
        // A traveler arrives on the sill. Their first steps inside leave them in the shrine.
        assert.equal(entersWalkingExit(shrine,out,[ox,oy+1],[ox,oy]),false,road.id+' stepping back');
        assert.equal(entersWalkingExit(shrine,out,[ox+1,oy],[ox,oy]),false,road.id+' crossing the mat');
    }
});

test('a wall door never opens under a traveler who arrives on it, and boats and lifts wait to be asked',()=>{
    for(const area of journeyAreas()){
        const floor=journeyWalkMask(area,true);
        for(const site of area.sites){
            if(site.kind!=='door'||!site.target)continue;
            // A way a field art opened is crossed on foot, so the lift bridge is not a lift.
            if(!site.obstacle&&/ferry|cross to lamp|coastal packet|boat|skiff|lift/i.test(site.name)||site.style==='grove-keeper'||site.style==='packet-berth'){
                assert.equal(walkingExitTile(area,site),undefined,site.name);
                continue;
            }
            const sill=walkingExitTile(area,site);
            assert.ok(sill,area.id+'/'+site.id);
            // Whichever way a traveler comes through, walking on in the same direction keeps them there.
            const dest=journeyArea(site.target.area)!,back=dest.sites.find(s=>s.target?.area===area.id&&
                s.tile[0]===site.target!.x&&s.tile[1]===site.target!.y);
            // A companion's latch is worked from one side and has its own approach rules.
            if(!back||back.passage)continue;
            for(const [dx,dy] of Object.values(walkingDirections)){
                const from:Tile=[sill[0]-dx,sill[1]-dy];
                if(!floor[from[1]*area.width+from[0]]||!entersWalkingExit(area,site,from,sill))continue;
                const [bx,by]=back.tile,next:Tile=[bx+dx,by+dy];
                assert.equal(entersWalkingExit(dest,back,back.tile,next),false,area.id+'/'+site.id+' bounces back');
            }
        }
    }
});

test('walks into both workyards stay outside the gate unless the player chooses it',()=>{
    const j=newJourney();
    j.cleared=JOURNEY_ROADS.map(road=>road.id+'-keeper');
    const helper={key:'loan:'+JOURNEY_LOANS[0],name:'Young Direwolf'};
    for(const id of ['moth-orchard','tile-yard']){
        const area=journeyArea(id)!,door=area.sites.find(s=>s.workSide)!;
        const gate=door.passage!,sill=door.approach!,floor=journeyWalkMask(area,true);
        const start:Tile=[sill[0],sill[1]+1],goal:Tile=[sill[0]+2,sill[1]];
        const path=(chosen?:typeof door)=>journeyPath(area,floor,start,goal,localWalkBarrier(area,j,chosen));
        j.passages={};
        const ordinary=path();
        assert.deepEqual(ordinary[0],sill,id+' closed gate');
        j.passages[gate]=helper;
        const safe=path();
        assert.ok(safe.length,id);
        assert.deepEqual(safe.at(-1),goal,id);
        assert.ok(safe.every((tile,i)=>!entersWalkingExit(area,door,safe[i-1]??start,tile)),id);
        assert.deepEqual(path(door),ordinary,id+' intentional crossing');
        const beside:Tile=[sill[0]+1,sill[1]];
        assert.deepEqual(journeyPath(area,floor,beside,sill,localWalkBarrier(area,j)),[sill],id+' walking across the sill sideways');
    }
});

test('a followed animal leads from either first sighting to its home bout and clears only after victory',()=>{
    for(const {id} of JOURNEY_ROADS){
        const road=id+'-road',home=HABITATS[id].area,pin=home+'/wildlife';
        for(const first of [road,home]){
            const j=newJourney();
            assert.equal(readAtlasMark(pin,j),undefined);
            j.wildlife={[first]:'loan:'+JOURNEY_LOANS[0]};
            const second=first===road?home:road;
            const clue=readAtlasMark(pin,j)!;
            assert.equal(clue.area.id,home);
            assert.equal(clue.site?.kind,'animal');
            const roadsidePin=road+'/wildlife';
            if(first===home){
                assert.equal(readAtlasMark(roadsidePin,j)?.area.id,road);
                assert.equal(readAtlasMark(roadsidePin,{...j,cleared:[id+'-habitat']})?.area.id,road);
            }else assert.equal(readAtlasMark(roadsidePin,j),undefined);
            j.wildlife[second]='loan:'+JOURNEY_LOANS[1];
            assert.equal(readAtlasMark(roadsidePin,j),undefined);
            const bout=readAtlasMark(pin,j)!;
            assert.equal(bout.site?.encounter,id+'-habitat');
            assert.equal(bout.area.id,home);
            j.cleared.push(id+'-habitat');
            assert.equal(readAtlasMark(pin,j),undefined);
            assert.equal(readAtlasMark(home+'/'+bout.site!.id,j)?.site?.id,bout.site!.id);
        }
    }
});

test('each local witness can mark the missing sighting in either discovery order', () => {
    for (const {id} of JOURNEY_ROADS) {
        const walk=ROAD_WALKS[id], habitat=HABITATS[id];
        const road=journeyArea(id+'-road')!, home=journeyArea(walk.id)!;
        for (const [area,target,speakerId] of [[road,home,walk.cue.id],[home,road,habitat.resident]] as const) {
            const speaker=area.sites.find(site=>site.id===speakerId)!;
            const [x,y]=speaker.approach??speaker.tile;
            if (area===road) {
                const [px,py]=speaker.paint!;
                for (const restored of [false,true]) {
                    const floor=journeyWalkMask(area,restored);
                    assert.equal(floor[py*area.width+px],0,speaker.name+' stands in the walking lane');
                    assert.equal(floor[y*area.width+x],1,speaker.name+' has no place to talk');
                }
            }
            const j={...newJourney(),position:{area:area.id,x,y},wildlife:{} as Record<string,string>};
            assert.equal(wildlifeReferral(j,id,speaker),undefined);
            j.wildlife[area.id]='loan:'+JOURNEY_LOANS[0];
            const lead=wildlifeReferral(j,id,speaker)!;
            assert.equal(lead.destination,target.id);
            assert.equal(target.sites.find(site=>site.id===lead.site)?.kind,'animal');
            assert.ok(lead.directions.length>40);
            assert.equal(wildlifeReferral(j,id,area.sites.find(site=>site.kind==='animal')),undefined);
            j.wildlife[target.id]='loan:'+JOURNEY_LOANS[1];
            assert.equal(wildlifeReferral(j,id,speaker),undefined);
        }
    }
});

test('older atlas marks and retired landmarks still resolve to their walking area',()=>{
    const area=journeyArea('lanternwood-road')!;
    const note=area.sites.find(s=>s.id==='field-note');
    assert.deepEqual(readAtlasMark(area.id),{area,site:undefined});
    assert.deepEqual(readAtlasMark(area.id+'/retired-post'),{area,site:undefined});
    assert.deepEqual(readAtlasMark(area.id+'/field-note'),{area,site:note});
    assert.equal(readAtlasMark('missing/field-note'),undefined);
    assert.equal(readAtlasMark(null),undefined);
});

test('following a town invitation tracks the live errand through every stop and ends at delivery',()=>{
    const j=newJourney();
    j.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    for(const road of JOURNEY_ROADS){
        const town=road.id+'-town', key=town+'/errand';
        j.position={area:town,x:0,y:0};
        assert.equal(readAtlasMark(key,j),undefined);
        j.cleared.push(road.id+'-keeper');
        const stops=TOWN_ERRANDS[road.id];
        for(const [i,stop] of stops.entries()){
            if(i)j.townErrands={[town]:i};
            const mark=readAtlasMark(key,j)!;
            assert.equal(mark.errandTown,town);
            assert.equal(mark.area.id,stop.area??town);
            assert.equal(mark.site?.name,stop.name);
            assert.ok(localAtlasMark(j,mark));
        }
        const fixed=readAtlasMark(town+'/job',j)!;
        assert.equal(fixed.site!.name,stops[0].name);
        j.seenJobs.push(town);
        assert.equal(readAtlasMark(key,j),undefined);
    }
});

test('a return sketch marks the shrine exit, the town road and the actual observation in every district',()=>{
    const journey=newJourney();
    journey.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    for(const road of JOURNEY_ROADS){
        journey.cleared.push(road.id+'-keeper');
        const mark=readAtlasMark(road.id+'-road/field-note')!;
        for(const [from,to] of [['shrine','town'],['town','road']]){
            const area=journeyArea(road.id+'-'+from)!;
            const door=area.sites.find(s=>s.target?.area===road.id+'-'+to)!;
            journey.position={area:area.id,x:door.tile[0],y:door.tile[1]};
            const step=localAtlasMark(journey,mark)!;
            // A town boundary opens on its threshold. A shrine door is read at its approach.
            assert.deepEqual(step.tile,from==='town'?door.tile:door.approach??door.tile);
            assert.match(step.description,new RegExp(road.fieldNote));
            assert.ok(step.description.includes(door.name));
        }
        journey.position.area=mark.area.id;
        assert.deepEqual(localAtlasMark(journey,mark)?.tile,mark.site!.approach??mark.site!.tile);
        assert.equal(localAtlasMark(journey,{area:mark.area}),undefined);
        assert.equal(localAtlasMark(journey),undefined);
    }
    const otherBank=readAtlasMark('saltwake-road/field-note');
    assert.equal(localAtlasMark(newJourney(),otherBank),undefined);
});

test('the route book takes a companion passage in either direction only after its latch is open',()=>{
    for(const id of ['moth-orchard','tile-yard']){
        const home=journeyArea(id)!,gate=home.sites.find(s=>s.workSide)!;
        const j={...newJourney(),cleared:JOURNEY_ROADS.map(road=>road.id+'-keeper')};
        for(const [start,end] of [[id,gate.target!.area],[gate.target!.area,id]]){
            j.position.area=start;
            assert.ok(openItinerary(j,end)!.length>1);
            const open={...j,passages:{[gate.passage!]:{key:'loan:rare-10',name:'Silver Owl'}}};
            assert.equal(openItinerary(open,end)!.length,1);
        }
    }
});

test('Wickbridge offers the open kitchen lane from the blue door and Lamp Walk from the west entrance',()=>{
    const j={...newJourney(),position:{area:'lanternwood-town',x:43,y:45},
        cleared:['floodbell-keeper','lanternwood-keeper']};
    assert.equal(openItinerary(j,'moth-orchard')![0].exit.target?.area,'lanternwood-road');
    const open={...j,passages:{'pear-gate':{key:'loan:rare-10',name:'Silver Owl'}}};
    assert.deepEqual(openItinerary(open,'moth-orchard')!.map(leg=>leg.exit.target?.area),['siv-kitchen','siv-yard','moth-orchard']);
    open.position={area:'lanternwood-town',x:1,y:40};
    assert.equal(openItinerary(open,'moth-orchard')![0].exit.target?.area,'lanternwood-road');
});

test('each restored town gives directions from a clear street edge to a reachable landmark',()=>{
    const j=newJourney();
    j.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    for(const road of JOURNEY_ROADS){
        const town=journeyArea(road.id+'-town')!,local=TOWN_WORKERS[road.id];
        const worker=town.sites.find(site=>site.id==='worker')!;
        const [x,y]=worker.paint!,[ax,ay]=worker.approach!;
        for(const restored of [false,true]){
            const floor=journeyWalkMask(town,restored);
            for(let row=y-2;row<=y;row++)assert.equal(floor[row*town.width+x],0,worker.name);
            assert.equal(floor[ay*town.width+ax],1,worker.name);
        }
        j.position={area:town.id,x:ax,y:ay};
        j.cleared.push(road.id+'-keeper');
        const legs=openItinerary(j,local.destination)!;
        assert.ok(legs.length,worker.name);
        for(const {exit} of legs){
            assert.doesNotMatch(localDirections(j,exit),/no open path/,worker.name);
            j.position=exit.target!;
        }
        const site=journeyArea(j.position.area)!.sites.find(s=>s.id===local.site)!;
        assert.ok(site,worker.name);
        assert.doesNotMatch(localDirections(j,site),/no open path/,worker.name);
    }
});

test('the route book follows each mandatory encounter, the restored crossings, the bracket and homecoming', () => {
    const j = newJourney();
    assert.equal(currentDestination(j).site, 'bowls');
    assert.equal(openItinerary(j,'floodbell-road'), undefined);
    j.party = JOURNEY_LOANS.map(id=>'loan:'+id);
    j.position.area = 'home-bank';
    assert.deepEqual([reachable(j).area, currentDestination(j).site], ['home-bank','fen']);
    assert.equal(openItinerary(j,'floodbell-road'), undefined, 'the road waits for Fen’s bout');
    j.rival = {firstBout:'faced'};
    const tracks = reachable(j);
    assert.deepEqual([tracks.title, tracks.area, tracks.site], ['Tracks on Slipway Road','floodbell-road',undefined]);
    // One animal tried is enough. Tovin is next, whatever came of it.
    // Running from it and walking off the road does not bring the hint back.
    const met = {'standard-1':{name:'Tiny Wolf',seen:1,bound:0,defeated:0}};
    assert.equal(currentDestination({...j,sightings:met,wildVisit:{enteredAt:1,slots:{}}}).site, 'stop-2');
    j.lastWild = {token:'first',name:'Reed'};
    for (const road of JOURNEY_ROADS) {
        j.position.area = road.id+'-road';
        const stops = ['handler',...(BOUT_ROADS.includes(road.id)?['spur-b']:[]),'acolyte-a','acolyte-b','keeper'];
        for (const id of stops) {
            const goal = reachable(j), site = journeyArea(goal.area)!.sites.find(s=>s.id===goal.site)!;
            assert.equal(site.encounter, road.id+'-'+id);
            if (id==='spur-b') assert.match(goal.action, /^Fen is waiting on /);
            j.cleared.push(road.id+'-'+id);
        }
        j.position.area = road.id+'-shrine';
        const exit = currentDestination(j);
        assert.equal(exit.area, road.id+'-town');
        assert.ok(journeyArea(exit.area)?.sites.some(s=>s.id===exit.site && s.target));
        assert.equal(openItinerary(j,exit.area)?.length, 1);
    }
    j.position.area = 'tournament';
    for (const round of [0,1,2,3]) {
        j.round = round;
        assert.match(currentDestination(j).title,new RegExp((round+1)+' of 4'));
    }
    j.finalists = [...j.party];
    assert.equal(currentDestination(j).site,'window');
    j.scenes.push('homecoming');
    assert.equal(currentDestination(j).site,'tower');
    j.closed = true;
    // After the ending the guide points at what is still out there, then settles on the registrar.
    assert.equal(currentDestination(j).area,'undercourt-shrine');
    j.scenes.push('seventh-shrine');
    assert.notEqual(currentDestination(j).area,'undercourt-shrine');
    j.cleared.push('stilt-row-fen');
    j.frontier = {...j.frontier,visited:[...(j.frontier?.visited??[]),'the-unfenced']};
    assert.equal(currentDestination(j).site,'desk');
});

test('the guide names an open place at every step for saves that passed Fen by',()=>{
    for(const [i,road] of JOURNEY_ROADS.entries()){
        const before=JOURNEY_ROADS.slice(0,i).map(r=>r.id+'-keeper');
        const steps=['handler','acolyte-a','acolyte-b'].map(id=>road.id+'-'+id);
        for(let done=0;done<=steps.length;done++)for(const entered of [false,true]){
            const j:JourneyProgress={...newJourney(),scene:null,rival:undefined,party,cleared:[...before,...steps.slice(0,done)],
                scenes:entered?[road.id+'-entry']:[]};
            for(const area of ['home-bank',road.id+'-road',road.id+'-town']){
                j.position={area,x:1,y:1};
                reachable(j);
            }
        }
    }
});

test('a followed track carries the level the animal really has',()=>{
    const visit={enteredAt:1,slots:{2:'spent'},templates:['standard-1','standard-3','standard-0','standard-3','standard-4'],levels:[1,2,3,4,9]};
    const j:JourneyProgress={...newJourney(),scene:null,party,position:{area:'floodbell-road',x:32,y:24},wildVisit:visit};
    assert.deepEqual(freshWildTracks(j).map(track=>[track.slot,track.level]).sort(),[[0,1],[1,2],[3,4],[4,9]]);
    // Tracks found before levels were stored show the same level as the fight.
    const old={...visit,levels:undefined};
    for(const track of freshWildTracks({...j,wildVisit:old}))assert.equal(track.level,wildSlotLevel('floodbell-road',track.slot,old));
});

test('atlas routes follow actual unlocked exits and honor shortcuts, both ways, from every public area', () => {
    const j = newJourney();
    j.party = JOURNEY_LOANS.map(id=>'loan:'+id);
    j.position.area = 'floodbell-town';
    assert.equal(openItinerary(j,'lanternwood-road'),undefined);
    j.cleared.push('floodbell-keeper');
    assert.equal(openItinerary(j,'lanternwood-road')?.[0].exit.name,'Cross to Lamp Walk');
    assert.equal(openItinerary(j,'reedglass-road'),undefined);
    j.cleared = JOURNEY_ROADS.map(r=>r.id+'-keeper');
    assert.equal(openItinerary(j,'reedglass-road')?.[0].exit.name,'Mill towpath');
    assert.equal(openItinerary(j,'saltwake-road')?.[0].exit.name,'Coastal packet');
    // A traveler standing in a frontier area has already opened the ways and finished the requests that led there.
    j.frontier = {opened:[...journeyAreas()].flatMap(area=>area.sites.filter(site=>site.obstacle&&site.key).map(site=>site.key!)),done:[...FRONTIER_REQUESTS.keys()]};
    for (const area of journeyAreas()) {
        j.position.area = area.id;
        // The Unfenced opens only to a traveler who has won the fifth sitting, so one standing there has.
        if (area.id==='the-unfenced') j.cleared = [...j.cleared,'sitting-4'];
        if (area.id==='tournament-lobby') {
            j.lobbyReturn = {position:{area:'home',x:3,y:4},scene:null};
            assert.equal(currentDestination(j).site,'registrar');
            assert.equal(openItinerary(j,'home'),undefined);
            delete j.lobbyReturn;
            continue;
        }
        const route = openItinerary(j,'home');
        assert.ok(route,area.id+' has no way home');
        let location = area.id;
        for (const leg of route) {
            assert.equal(leg.from.id,location);
            location = leg.exit.target!.area;
        }
        assert.equal(location,'home');
    }
});

test('local directions follow the quay and the cave floor, and account for undefeated handlers',()=>{
    const j=newJourney();
    j.cleared=['floodbell-keeper'];
    j.position={area:'floodbell-town',x:56,y:54};
    const ferry=journeyArea(j.position.area)!.sites.find(s=>s.target?.area==='lanternwood-road')!;
    assert.equal(localDirections(j,ferry),'Walk south for 2 paces, then turn east.');
    j.position={area:'wick-hollow',x:1,y:15};
    const window=journeyArea('wick-hollow')!.sites.find(s=>s.id==='shutter')!;
    assert.equal(localDirections(j,window),'Take one step north, then turn east.');
    j.position.x=18;j.position.y=29;
    assert.match(localDirections(j,window),/Ironback Turtle is waiting here/);
    j.cleared.push('wick-hollow-guardian');
    assert.doesNotMatch(localDirections(j,window),/Turtle|no open path/);
    const [startX,startY]=roadEntry('floodbell-road','home-bank');
    j.position={area:'floodbell-road',x:startX,y:startY};
    j.cleared.push(...roadside('floodbell-road'));
    const town=journeyArea('floodbell-road')!.sites.find(s=>s.target?.area==='floodbell-town')!;
    assert.match(localDirections(j,town),/Tovin is waiting on this path/);
    j.cleared.push('floodbell-handler');
    assert.doesNotMatch(localDirections(j,town),/Tovin|no open path/);
    j.position.x=town.tile[0]; j.position.y=town.tile[1];
    assert.equal(localDirections(j,town),'Within reach.');
});

test('the first return to the turtle walks from Wickbridge through the cave mouth to the pool',()=>{
    const j=newJourney();
    j.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    j.scene=null;
    j.cleared=['floodbell-keeper','lanternwood-handler',...roadside('lanternwood-road')];
    j.position={area:'lanternwood-rest',x:4,y:5};
    j.lastResult={sessionId:'south-pool',encounter:'wick-hollow-guardian',won:false,levels:[]};
    const pool=rematchDestination(j)!;
    const legs=openItinerary(j,pool.area.id)!;
    assert.deepEqual(legs.map(leg=>leg.exit.target!.area),['lanternwood-town','lanternwood-road','wick-hollow']);
    for(const {from,exit} of legs){
        assert.equal(j.position.area,from.id);
        const route=walkToSite(from,j,[j.position.x,j.position.y],exit);
        assert.ok(route.steps.length,from.name);
        assert.equal(route.guard,undefined,from.name);
        j.position={...exit.target!};
    }
    const route=walkToSite(pool.area,j,[j.position.x,j.position.y],pool.site);
    assert.deepEqual(route.steps.at(-1),pool.site.tile);
    assert.equal(route.guard,undefined);
    assert.ok(route.steps.length>1);
});

test('walk-up conversations leave the final footstep to the resident',()=>{
    const j=newJourney();
    for(const [id,speaker] of [['moth-orchard','fruit'],['siv-kitchen','siv'],['west-shaft','dav'],['signal-notch','flag']]){
        const area=journeyArea(id)!,resident=area.sites.find(s=>s.id===speaker)!;
        const entrance=area.sites.find(s=>s.kind==='door')!;
        const path=walkToSite(area,j,entrance.tile,resident).steps;
        assert.ok(path.length,id);
        const [x,y]=path.at(-1)!;
        const [rx,ry]=resident.paint??resident.tile;
        assert.equal(Math.abs(x-rx)+Math.abs(y-ry),1,id);
        assert.ok(!path.some(([x,y])=>x===rx&&y===ry),id);
        if(resident.approach)assert.deepEqual([x,y],resident.approach,id);
    }
    const road=journeyArea('floodbell-road')!,tovin=road.sites.find(site=>site.forced)!;
    const from=road.sites.find(site=>site.kind==='door')!.tile;
    assert.deepEqual(walkToSite(road,j,from,tovin).steps.at(-1),tovin.approach??tovin.tile);
});
