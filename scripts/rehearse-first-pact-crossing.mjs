// Run npm run build:server first. Add --second-trails to take the other regional bouts.
// A fresh mixed party walks the campaign through the authenticated game handlers.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mock} from 'node:test';

process.env.NODE_ENV='test';
process.env.SHINOBIX_QA_MEMORY_KV='1';
process.env.SESSION_SECRET='first-pact-crossing-local-rehearsal-key';
const require=createRequire(new URL('../dist/server.js',import.meta.url));
const {kv,saveStoreKind}=require('./api/_storage.js');
assert.equal(saveStoreKind,'memory-qa');
const stateHandler=require('./api/first-pact/state.js').default;
const showdownHandler=require('./api/pet/showdown.js').default;
const {issuePlayerToken}=require('./api/_auth.js');
const {createOwnedPet}=require('./api/pet/_owned-pet.js');
const {gainServerPetXp}=require('./api/pet/_progress.js');
const {chooseShowdownAiCommands}=require('./api/_pet-showdown/ai.js');
const {JOURNEY_ROADS,earnedJourneyLevel,encounterGreeting,fenBoutDue,journeyEncounter,journeyHasSeal}=require('./shared/first-pact-journey.js');
const {journeyArea,journeyWalkMask,journeyEncounterTiles,journeySiteDistance,siteAvailable,waitingJourneyEncounter}=require('./shared/first-pact-journey-world.js');
const {journeyPath,localWalkBarrier}=require('./shared/first-pact-path.js');
const {HABITATS,habitatHomecoming}=require('./shared/first-pact-wildlife.js');

const name='pactcrossingrehearsal';
const token=issuePlayerToken(name);
const args=process.argv.slice(2);
const secondTrails=args.includes('--second-trails');
const [mode,districtArg]=args.filter(arg=>arg!=='--second-trails');
const cellarRoute=mode==='--cellar-orchard',earlyOrchard=cellarRoute||mode==='--early-orchard';
const recruitDistrict=earlyOrchard?'lanternwood':districtArg??'floodbell';
assert.ok(!mode || earlyOrchard || mode==='--recruit' && JOURNEY_ROADS.some(road=>road.id===recruitDistrict),
    'Usage: node scripts/rehearse-first-pact-crossing.mjs [--recruit district | --early-orchard | --cellar-orchard] [--second-trails]');
const recruit=mode?HABITATS[recruitDistrict]:undefined;
const recruitKey='loan:habitat-'+recruitDistrict;
const startingLevels=[23,96,42,12];
const pets=startingLevels.map((level,i)=>gainServerPetXp(createOwnedPet('standard-'+i,{
    origin:'wild',instanceId:'traveler-'+i,secureInt:min=>min,
}),50*level*(level-1)+35));
const party=pets.map(p=>'owned:'+p.id);
const pairs=[[0,1],[2,3],[0,2],[1,3],[0,3],[1,2]];
const defeats=new Map();
let journey, steps=0, battles=0, turns=0;
const wayside=[];

async function post(handler,action,fields={}){
    // Allow normal walking credit and rate windows to elapse without delaying the run.
    mock.timers.tick(4000);
    let status=200,reply;
    const res={setHeader(){},status(code){status=code;return this;},json(body){reply=body;return this;},end(){}};
    await handler({method:'POST',headers:{'x-player-token':token},socket:{remoteAddress:'127.0.0.93'},
        body:{playerName:name,action,...fields}},res);
    assert.equal(status,200,action+' '+JSON.stringify(fields)+' '+JSON.stringify(reply));
    return reply;
}
async function act(action,fields={}){
    const response=await post(stateHandler,'journey-'+action,{revision:journey?.revision,...fields});
    journey=response.progress.journey;
    return response;
}
async function readSceneAndResult(){
    while(journey.scene){
        const {id,page}=journey.scene;
        await act('page',{scene:id,page,skip:true});
    }
    if(journey.lastResult)await act('ack-result',{sessionId:journey.lastResult.sessionId});
}
async function approach(siteId){
    const area=journeyArea(journey.position.area);
    const site=area.sites.find(s=>s.id===siteId);
    assert.ok(site,area.id+' / '+siteId);
    let path;
    for(;;){
        const from=[journey.position.x,journey.position.y];
        const open=journeyWalkMask(area,journeyHasSeal(journey,area.district)),floor=open.slice();
        for(const guard of area.sites){
            if(guard===site)continue;
            for(const [x,y] of journeyEncounterTiles(area,journey,guard))floor[y*area.width+x]=0;
        }
        const watch=journeyEncounterTiles(area,journey,site);
        const arrived=([x,y])=>watch.length?watch.some(([gx,gy])=>gx===x&&gy===y):journeySiteDistance(site,[x,y])<=1;
        path=journeyPath(area,floor,from,arrived,localWalkBarrier(area,journey,site));
        if(path.length||arrived(from))break;
        // Some trainers watch the only way through, so the walk waits for their bout.
        const guard=journeyPath(area,open,from,arrived,localWalkBarrier(area,journey,site))
            .map(tile=>waitingJourneyEncounter(area,journey,tile)).find(Boolean);
        assert.ok(guard&&guard!==site,area.id+' has no path to '+site.id);
        await clear(area.id,guard.id,guard.encounter);
        if(journeyEncounter(guard.encounter).kind==='trail')wayside.push(guard.encounter);
    }
    for(let i=0;i<path.length;i+=24){
        const tiles=path.slice(i,i+24);
        await act('walk',{tiles});
        assert.deepEqual([journey.position.x,journey.position.y],tiles.at(-1),area.id+' / '+site.id);
    }
    steps+=path.length;
    return site;
}
async function visit(siteId){
    await approach(siteId);
    await act('interact',{site:siteId});
    await readSceneAndResult();
}
async function travel(destination){
    const start=journey.position.area, paths=new Map([[start,[]]]);
    for(const [area,route] of paths){
        if(area===destination)break;
        for(const door of journeyArea(area).sites){
            if(!door.target||!siteAvailable(door,journey)||paths.has(door.target.area))continue;
            paths.set(door.target.area,[...route,door.id]);
        }
    }
    assert.ok(paths.has(destination),start+' cannot reach '+destination);
    for(const door of paths.get(destination))await visit(door);
    assert.equal(journey.position.area,destination);
}
async function fight(area,siteId,encounterId,concede=false,firstLead){
    await travel(area);
    const site=await approach(siteId);
    if(site.scene&&!journey.scenes.includes(site.scene))await visit(siteId);
    const losses=defeats.get(encounterId)??0;
    assert.ok(losses<24,'No clear after 24 losses at '+encounterId);
    const party=journey.party;
    const leads=pairs[losses%pairs.length].filter(i=>i<party.length).map(i=>party[i]);
    const petIds=[...new Set([...(firstLead?[firstLead]:[]),...leads,...party])];
    const begin=await post(showdownHandler,'first-pact',{journey:true,site:siteId,encounterId,petIds,revision:journey.revision});
    const sessionId=begin.state.sessionId;
    await act('state');
    assert.equal(journey.fight?.sessionId,sessionId);
    let view=(await post(showdownHandler,'state',{sessionId})).state;
    assert.deepEqual(view.player.map(p=>p.id),site.kind==='animal'?petIds.slice(0,1):petIds);
    if(concede)await post(showdownHandler,'forfeit',{sessionId});
    else while(!view.finished){
        assert.ok(view.round<150,encounterId+' exceeded the order limit');
        // Read the sealed state for the order driver. All turns settle through Showdown.
        const stored=await kv.get('pet:showdown:'+name+':'+sessionId);
        const commands=chooseShowdownAiCommands({...stored,tier:'champion'},'player');
        const turn={sessionId,expectedRound:view.round,commands};
        view=(await post(showdownHandler,'turn',turn)).state;
        turns++;
        if(encounterId==='sitting-4'&&view.round===1&&!view.finished){
            assert.equal((await post(showdownHandler,'turn',turn)).state.round,view.round);
            assert.equal((await post(showdownHandler,'state',{sessionId})).state.round,view.round);
        }
    }
    await act('state');
    const result=journey.lastResult;
    assert.equal(result?.sessionId,sessionId);
    if(!result.won)defeats.set(encounterId,losses+1);
    if(result.won&&encounterId==='sitting-4'){
        assert.deepEqual(journey.finalists,petIds);
        assert.equal(journey.finalProof,sessionId);
        assert.equal((await post(showdownHandler,'turn',{sessionId,expectedRound:view.round,commands:[]})).state.outcome,'win');
        await act('state');
        assert.equal(journey.finalProof,sessionId);
    }
    if(recruit && result.won && encounterId===recruitDistrict+'-habitat'){
        assert.deepEqual(result.levels.map(row=>row.key),[petIds[0]]);
        await act('ack-result',{sessionId,restingKey:'owned:traveler-2'});
        const chosen=party.map(key=>key==='owned:traveler-2'?recruitKey:key);
        assert.deepEqual(journey.party,chosen);
        await act('state');
        assert.deepEqual(journey.party,chosen);
        assert.equal(journey.members.find(m=>m.key===chosen[2]).level,1);
    }
    await readSceneAndResult();
    battles++;
    return result.won;
}
async function clear(area,site,encounter){
    let won=false;
    while(!won)won=await fight(area,site,encounter);
}
async function trainAt(area,site){
    await travel(area);
    await visit(site);
    for(const member of journey.members.filter(m=>journey.party.includes(m.key))){
        const n=member.level-1,agility=Math.floor(n/2);
        await act('growth',{site,key:member.key,allocation:{vitality:n,power:n,agility,guard:n-agility}});
    }
}

mock.timers.enable({apis:['Date'],now:Date.now()});
try{
    await kv.set('save:'+name,{_saveVersion:1,character:{name,level:50,pets}});
    await act('enter');
    await readSceneAndResult();
    await visit('to-home-bank');
    await approach('bowls');
    await act('party',{site:'bowls',party});
    assert.deepEqual(journey.members.map(m=>m.level),party.map(()=>1));
    // The road waits for Fen's first bout. A loss opens the door as well.
    const beatFen=await fight('home-bank','fen','fen-first');
    assert.equal(journey.rival.firstBout,'faced');
    const fenElement=journey.rival.element;
    assert.ok(fenElement);
    for(const [i,{id}] of JOURNEY_ROADS.entries()){
        const road=id+'-road',rest=id+'-rest',shrine=id+'-shrine';
        const orchardFirst=earlyOrchard && id===recruitDistrict;
        if(!orchardFirst)await clear(road,'stop-2',id+'-handler');
        if(recruit && id===recruitDistrict){
            if(cellarRoute){
                await travel('wick-hollow');
                await visit('lamp-tag');
                await visit('pool-medic');
                const ledge={...journey.refuge},guardian='wick-hollow-guardian';
                assert.equal(ledge.area,'wick-hollow');
                assert.equal(await fight(ledge.area,'pool-guardian',guardian,true),false);
                await act('state');
                assert.deepEqual(journey.position,ledge);
                assert.ok(!journey.cleared.includes(guardian));
                assert.ok(!journey.orchardCellarOpen);
                await clear(ledge.area,'pool-guardian',guardian);
                await visit('to-moth-orchard');
                await act('state');
                assert.equal(journey.position.area,recruit.area);
                assert.equal(journey.orchardCellarOpen,true);
            }
            await travel(recruit.area);
            const animal=journeyArea(recruit.area).sites.find(s=>s.kind==='animal');
            await approach(animal.id);
            await act('interact',{site:animal.id,companion:party[0]});
            assert.equal(journey.wildlife[recruit.area],party[0]);
            await clear(recruit.area,animal.id,id+'-habitat');
            if(cellarRoute){
                await visit('to-wick-hollow');
                assert.deepEqual(journey.position,{area:'wick-hollow',x:22,y:32});
                await visit('to-lanternwood-road');
            }
            const target=earnedJourneyLevel(journey),cleared=[...journey.cleared];
            const trainer=orchardFirst?'floodbell':id;
            assert.ok(cleared.includes(trainer+'-handler'));
            while(!await fight(trainer+'-road','stop-2',trainer+'-handler',false,recruitKey)){
                assert.equal(journey.members.find(m=>m.key===recruitKey).level,1);
            }
            await act('state');
            assert.equal(journey.members.find(m=>m.key===recruitKey).level,target);
            assert.deepEqual(journey.cleared,cleared);
            console.log(recruit.partner+' led the practice win on '+journeyArea(trainer+'-road').name+' and reached level '+target+'.');
        }
        if(orchardFirst)await clear(road,'stop-2',id+'-handler');
        const fenWaits=fenBoutDue(journey,id);
        if(fenWaits)await clear(road,'fen-road',id+'-spur-b');
        await trainAt(rest,'healer');
        await clear(shrine,'lower',id+'-acolyte-a');
        await clear(shrine,'upper',id+'-acolyte-b');
        await clear(shrine,'keeper',id+'-keeper');
        assert.ok(journeyHasSeal(journey,i));
        await travel(road);
        await visit('field-note');
        const site=journeyArea(road).sites.find(s=>s.id===(secondTrails?'spur-1':'spur-0'));
        if(!journey.cleared.includes(site.encounter))await clear(road,site.id,site.encounter);
        await act('state');
        assert.ok(journey.cleared.includes(site.encounter));
        assert.equal(journey.cleared.includes(id+(secondTrails?'-spur-a':'-spur-b')),!secondTrails&&fenWaits);
        assert.deepEqual(journeyEncounterTiles(journeyArea(road),journey,site),[]);
        console.log(id+' restored, note recorded, '+site.name+' beaten on '+JOURNEY_ROADS[i].handlers[secondTrails?2:1].site+'.');
        if(secondTrails){
            const home=journeyArea(HABITATS[id].area);
            const localName=home.name.replace(/^The /,'');
            const encounter=journeyEncounter(site.encounter);
            assert.ok(encounter.win.includes(localName),site.name+' should name '+localName+' after the bout');
            assert.equal(encounterGreeting(encounter,journey),encounter.win);
            await travel(home.id);
            const animal=home.sites.find(s=>s.kind==='animal');
            await approach(animal.id);
            const observer=journey.wildlife?.[home.id]??journey.party[0];
            if(!journey.wildlife?.[home.id]){
                await act('interact',{site:animal.id,companion:observer});
            }
            await act('state');
            assert.equal(journey.wildlife[home.id],observer);
            console.log(site.name+' led the party to '+animal.name+' at '+home.name+'.');
        }
    }
    await trainAt('tournament','medic');
    let testedReset=false;
    while(!journey.finalists){
        const round=journey.round+1;
        const concede=round===4&&!testedReset;
        const won=await fight('tournament','rail','sitting-'+round,concede);
        if(concede){assert.equal(won,false);assert.equal(journey.round,0);testedReset=true;}
    }
    assert.ok(testedReset);
    assert.equal(journey.rival.element,fenElement);
    console.log(wayside.length+' trainers met on the only way through: '+wayside.map(id=>journeyEncounter(id).name).join(', ')+'.');
    // On the second trails, his two waiting bouts are the lookout bouts.
    assert.equal(journey.cleared.length,34+wayside.length+(secondTrails?0:2)+Number(beatFen)+Number(!!recruit)+Number(cellarRoute));
    assert.equal(journey.notes.length,6);
    assert.deepEqual(journey.finalists.map(key=>journey.members.find(m=>m.key===key).level),journey.party.map(()=>100));
    const finalists=[...journey.finalists];
    if(recruit){
        assert.equal(journey.finalistNames[recruitKey],recruit.partner);
        // Bring the rested pet back before homecoming. Only the companions who won the final are owed training.
        await travel(recruitDistrict+'-rest');
        await approach('healer');
        await act('party',{site:'healer',party});
        assert.deepEqual(journey.party,party);
        assert.deepEqual(journey.finalists,finalists);
    }
    const victoryProof=journey.finalProof;
    await travel('home');
    await visit('window');
    assert.ok(journey.scenes.includes('homecoming'));
    const beforeCrossing=(await kv.get('save:'+name)).character;
    assert.deepEqual(beforeCrossing.pets,pets);
    assert.equal(beforeCrossing.firstPactJourneyTraining,undefined);
    await visit('tower');
    assert.ok(journey.closed);
    const settled=(await kv.get('save:'+name)).character;
    assert.equal(settled.firstPactJourneyTraining.proof,victoryProof);
    if(recruit){
        await travel(recruitDistrict+'-rest');
        await approach('healer');
        await act('party',{site:'healer',party:finalists});
        await travel(recruit.area);
        await visit(recruit.resident);
        const reunion=await act('state');
        assert.deepEqual(journey.party,finalists);
        assert.equal(journey.members.find(m=>m.key===recruitKey).level,100);
        assert.equal(habitatHomecoming(journey,recruitDistrict,reunion.journeyChoices),recruit.returningPartner);
        console.log(recruit.partner+' returned to '+journeyArea(recruit.area).name+' at journey level 100.');
    }
    await travel('tournament');
    await visit('desk');
    assert.ok(journey.scenes.includes('postgame'));
    const rematch=await post(showdownHandler,'first-pact',{journey:true,replayMode:'hard',encounterId:'floodbell-keeper',
        petIds:journey.finalists,revision:journey.revision});
    assert.equal(rematch.state.journeyEncounterId,'floodbell-keeper');
    await post(showdownHandler,'forfeit',{sessionId:rematch.state.sessionId});
    await act('state');
    assert.equal(journey.lastResult.won,false);
    assert.deepEqual(journey.lastResult.levels,[]);
    await readSceneAndResult();
    for(let i=0;i<2;i++)await act('state');
    const {character}=await kv.get('save:'+name);
    assert.deepEqual(character.firstPactJourneyTraining,settled.firstPactJourneyTraining);
    assert.equal(character.auraStones,25);
    assert.ok(character.serverTitles.includes('Pactbound'));
    assert.deepEqual(character.pets.map(p=>p.level),recruit?[33,100,42,22]:[33,100,52,22]);
    if(recruit)assert.deepEqual(character.pets[2],pets[2]);
    const grant=character.firstPactJourneyTraining;
    assert.equal(grant.proof,journey.finalProof);
    assert.deepEqual(grant.owed,[]);
    for(const [i,pet] of pets.entries()){
        if (!finalists.includes('owned:'+pet.id)) continue;
        const receipt=grant.receipts.find(r=>r.petId===pet.id);
        const after=character.pets[i];
        assert.equal(receipt.points,3*(after.level-pet.level));
        for(const stat of ['hp','attack','defense','speed'])assert.equal(receipt.statGains[stat],after[stat]-pet[stat]);
    }
    assert.equal(grant.receipts.length,recruit?3:4);
    console.log(steps+' tile steps, '+battles+' campaign battles, '+turns+' submitted turns and one registrar rematch. Four journey level-100 finalists, '+grant.receipts.length+' permanent training receipts and 25 Aura Stones.');
}finally{mock.timers.reset();}
