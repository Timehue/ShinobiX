import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { newJourney, JOURNEY_LOANS, JOURNEY_PARTY_SIZE, JOURNEY_ROADS, journeyEncounter, journeyHasSeal, journeyOpponentCount, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { createFirstPactProgress, type FirstPactProgress } from '../../shared/first-pact-contract.js';
import { frontierTouch } from '../../shared/first-pact-requests.js';
import { journeyArea, journeyAreas, journeyDistance, journeyEncounterTiles, journeyStepAllowed, journeyWalkMask, journeyWindowScene, siteAvailable, visibleJourneySite, waitingJourneyEncounter, type JourneySite, type Tile } from '../../shared/first-pact-journey-world.js';
import { journeyPath } from '../../shared/first-pact-path.js';
import { FRONTIER_AREAS } from '../../shared/first-pact-frontier.js';
import { ROAD_WALKS } from '../../shared/first-pact-road-walks.js';
import { TOWN_ERRANDS } from '../../shared/first-pact-town-errands.js';
import { HABITATS, habitatHomecoming } from '../../shared/first-pact-wildlife.js';
import { chooseJourneyParty, choosePlayerJourneyParty, journeyOptions, journeyTeam } from './_journey-party.js';

process.env.NODE_ENV='test';
process.env.SHINOBIX_QA_MEMORY_KV='1';
process.env.SESSION_SECRET='first-pact-field-recovery-test-signing-key';
let world:typeof import('./_journey-world.js'), battle:typeof import('./_journey-battle.js');
let presence:typeof import('./_journey-presence.js'), training:typeof import('./_journey-training.js');
let kv:typeof import('../_storage.js').kv;
before(async()=>{
    [world,battle,presence,training]=await Promise.all([import('./_journey-world.js'),import('./_journey-battle.js'),
        import('./_journey-presence.js'),import('./_journey-training.js')]);
    ({kv}=await import('../_storage.js'));
});

const siteOf = (area: string, id: string) => journeyArea(area)!.sites.find(s=>s.id===id)!;
const tileOf = ({tile:[x,y]}: JourneySite) => ({x,y});
/** A place on Slipway Road, counted back from Tovin along the lane he watches. His lane is four tiles long. */
function beforeTovin(paces: number) {
    const {tile:[x,y],watch} = siteOf('floodbell-road','stop-2'), [dx,dy] = watch!;
    return {area:'floodbell-road',x:x+paces*dx,y:y+paces*dy};
}
const ROADSIDE = beforeTovin(6);
/** The trainers standing along one road. The road handler is not one of them. */
const roadsideBouts = (district: string) => journeyArea(district+'-road')!.sites
    .flatMap(s=>s.watch&&s.id!=='stop-2'&&s.encounter?.startsWith(district)?[s.encounter]:[]);

function journeyWalker(name: string, initial: JourneyProgress, character:Record<string,unknown>={name,level:50}) {
    let journey = initial;
    let now = Math.max(Date.now(), initial.travelCreditAt);
    async function act(action: string, fields: Record<string,unknown> = {}) {
        const next = await world.actJourney(name, character, {action:'journey-'+action, revision:journey.revision,...fields}, now += 4000);
        assert.ok(next.journey);
        journey = next.journey;
        return journey;
    }
    async function walkTo(destination: Tile) {
        const area = journeyArea(journey.position.area)!;
        const origin: Tile = [journey.position.x, journey.position.y];
        const tiles = journeyPath(area, journeyWalkMask(area,journeyHasSeal(journey,area.district)), origin, destination);
        assert.ok(tiles.length || origin[0] === destination[0] && origin[1] === destination[1], area.id+' has no path to '+destination);
        for (let i=0; i<tiles.length; i+=24) await act('walk',{tiles:tiles.slice(i,i+24)});
        assert.deepEqual([journey.position.x,journey.position.y],destination);
    }
    /** Walk until the way is clear or a trainer's lane stops the traveler. Returns that trainer. */
    async function stroll(destination: Tile) {
        const area = journeyArea(journey.position.area)!;
        const tiles = journeyPath(area, journeyWalkMask(area,journeyHasSeal(journey,area.district)), [journey.position.x,journey.position.y], destination);
        assert.ok(tiles.length || journeyDistance([journey.position.x,journey.position.y],destination)===0, area.id+' has no path to '+destination);
        for (let i=0; i<tiles.length; i+=24) {
            await act('walk',{tiles:tiles.slice(i,i+24)});
            const stopped = waitingJourneyEncounter(area,journey,[journey.position.x,journey.position.y]);
            if (stopped) return stopped;
        }
    }
    async function visit(id: string) {
        const site = journeyArea(journey.position.area)!.sites.find(s=>s.id===id)!;
        assert.ok(site,id);
        await walkTo(site.tile);
        return act('interact',{site:id});
    }
    return {get current(){return journey;}, act, walkTo, stroll, visit};
}

/** Fen's friendly first bout, settled as the battle endpoint settles it. */
async function meetFen(name: string, walk: ReturnType<typeof journeyWalker>, petIds: string[], outcome: 'win' | 'loss' = 'loss') {
    await walk.walkTo(journeyArea('home-bank')!.sites.find(s=>s.id==='fen')!.tile);
    const bout = await battle.beginJourneyFight(name,{site:'fen',encounterId:'fen-first',petIds,revision:walk.current.revision},3600);
    bout.finished = true;
    bout.outcome = outcome;
    await battle.settleJourneyFight(name,bout);
    await walk.act('state');
    return bout;
}

test('a field swap changes the next spotter and opening formation while preserving the sealed four',async()=>{
    const name='orchardfieldorder',key='first-pact:'+name;
    const party=['loan:rare-24','loan:rare-10','loan:habitat-lanternwood','loan:rare-35'];
    const area=journeyArea('lanternwood-road')!,animal=area.sites.find(s=>s.kind==='animal')!;
    const [x,y]=animal.approach??animal.tile;
    const j={...newJourney(),scene:null,cleared:['lanternwood-habitat'],party,
        members:party.map((key,i)=>({key,level:10+i})),position:{area:area.id,x,y}};
    await kv.set(key,{...createFirstPactProgress(),journey:j});
    const walk=journeyWalker(name,j);
    for(const second of ['loan:rare-33',party[0],17])
        await assert.rejects(walk.act('swap',{first:party[0],second}),/two different traveling/);
    const swap={first:party[0],second:party[2]};
    const changed=await walk.act('swap',swap);
    await assert.rejects(walk.act('swap',{...swap,revision:j.revision}),/updated/);
    const recovered=(await world.recoverJourney(name)).journey!;
    assert.deepEqual(recovered.party,[party[2],party[1],party[0],party[3]]);
    assert.deepEqual(recovered.members,j.members);
    assert.deepEqual(recovered.position,j.position);
    assert.deepEqual(recovered.refuge,j.refuge);
    assert.deepEqual(journeyTeam(recovered,recovered.party,{}).map(p=>p.id),recovered.party);
    assert.equal((await walk.act('interact',{site:animal.id})).wildlife?.[area.id],swap.second);
    await kv.set(key,{...createFirstPactProgress(),journey:{...changed,fight:{sessionId:'fieldsealed',encounter:'lanternwood-handler',party:changed.party}}});
    await assert.rejects(journeyWalker(name,changed).act('swap',swap),/current battle/);
});

test('both notch signals require the correct post and the last cart stays in the yard after reconnect',async()=>{
    const area=journeyArea('signal-notch')!,yard=journeyArea('cart-yard')!;
    const cart=yard.sites.find(s=>s.id==='last-cart')!;
    for(const restored of [false,true]){
        const name=restored?'openridge':'closedridge',key='first-pact:'+name;
        const j={...newJourney(),scene:null,scenes:['signal-notch'],position:{area:area.id,x:1,y:25},
            cleared:JOURNEY_ROADS.slice(0,restored?6:5).map(r=>r.id+'-keeper')};
        await kv.set(key,{...createFirstPactProgress(),journey:j});
        const traveler=journeyWalker(name,j);
        assert.equal(visibleJourneySite(cart,j),false);
        await assert.rejects(traveler.act('interact',{site:'upper-post'}),/Walk up/);
        if(!restored)await assert.rejects(traveler.visit('lower-post'),/pass to open/);
        const post=restored?'lower-post':'upper-post',scene=restored?'notch-cart':'notch-wave';
        await traveler.visit(post);
        assert.deepEqual(traveler.current.scene,{id:scene,page:0});
        await traveler.act('page',{scene,page:0});
        const resumed=journeyWalker(name,(await kv.get<ReturnType<typeof createFirstPactProgress>>(key))!.journey!);
        assert.deepEqual(resumed.current.scene,{id:scene,page:1});
        await resumed.act('page',{scene,page:1});
        await resumed.act('page',{scene,page:2});
        await resumed.act('interact',{site:post});
        assert.equal(resumed.current.scene,null);
        assert.equal(resumed.current.scenes.filter(id=>id===scene).length,1);
        assert.equal(visibleJourneySite(cart,resumed.current),restored);
        if(restored){
            const arrival=await resumed.visit('to-cart-yard');
            // The first arrival in the yard introduces its wheelwright.
            if(arrival.scene)await resumed.act('page',{scene:arrival.scene.id,page:0,skip:true});
            await resumed.walkTo(cart.tile);
            assert.equal(resumed.current.position.area,yard.id);
            assert.ok(visibleJourneySite(cart,(await kv.get<ReturnType<typeof createFirstPactProgress>>(key))!.journey!));
        }
        assert.deepEqual(resumed.current.cleared,j.cleared);
        assert.deepEqual(resumed.current.notes,[]);
    }
});

test('both signal orders keep the original wave in the journal after a return from the cart yard',async()=>{
    const notch=journeyArea('signal-notch')!;
    const upper=notch.sites.find(site=>site.id==='upper-post')!;
    for(const cartFirst of [true,false]){
        const name=cartFirst?'cartfirst':'wavefirst';
        const key='first-pact:'+name;
        const initial={...newJourney(),scene:null,scenes:['signal-notch'],position:{area:notch.id,x:36,y:7},
            cleared:JOURNEY_ROADS.map(road=>road.id+'-keeper')};
        await kv.set(key,{...createFirstPactProgress(),journey:initial});
        const walker=journeyWalker(name,initial);
        const wave=cartFirst?'notch-late-wave':'notch-wave';
        if(!cartFirst){
            assert.deepEqual((await walker.visit('upper-post')).scene,{id:wave,page:0});
            await walker.act('page',{scene:wave,page:0,skip:true});
        }
        assert.deepEqual((await walker.visit('lower-post')).scene,{id:'notch-cart',page:0});
        await walker.act('page',{scene:'notch-cart',page:0,skip:true});
        await walker.visit('to-cart-yard');
        assert.ok(visibleJourneySite(journeyArea('cart-yard')!.sites.find(s=>s.id==='last-cart')!,walker.current));
        await walker.visit('to-signal-notch');
        const upperVisit=await walker.visit('upper-post');
        if(cartFirst){
            assert.deepEqual(upperVisit.scene,{id:wave,page:0});
            await walker.act('page',{scene:wave,page:0});
        }else assert.equal(upperVisit.scene,null);
        const resumed=journeyWalker(name,(await kv.get<ReturnType<typeof createFirstPactProgress>>(key))!.journey!);
        if(cartFirst){
            assert.deepEqual(resumed.current.scene,{id:wave,page:1});
            await resumed.act('page',{scene:wave,page:1,skip:true});
        }
        assert.equal(journeyWindowScene(upper,resumed.current),wave);
        assert.equal((await resumed.visit('upper-post')).scene,null);
        assert.deepEqual(resumed.current.scenes.filter(id=>id==='notch-wave'||id==='notch-late-wave'),[wave]);
    }
});

test('the Saltwake crew can be found at the east market whether or not the traveler went aboard',async()=>{
    for(const aboard of [false,true]){
        const name=aboard?'knowncrew':'newcrew',key='first-pact:'+name;
        const start={...newJourney(),scene:null,scenes:aboard?['rescue-skiff']:[],
            cleared:JOURNEY_ROADS.map(road=>road.id+'-keeper'),position:{area:'tournament',x:87,y:72}};
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        const traveler=journeyWalker(name,start);
        await assert.rejects(traveler.act('interact',{site:'skiff'}),/Walk up/);
        await traveler.walkTo([96,71]);
        await traveler.act('interact',{site:'skiff'});
        assert.deepEqual(traveler.current.scene,{id:'yellow-cuff',page:0});
        await traveler.act('page',{scene:'yellow-cuff',page:0});
        const resumed=journeyWalker(name,(await kv.get<ReturnType<typeof createFirstPactProgress>>(key))!.journey!);
        assert.deepEqual(resumed.current.scene,{id:'yellow-cuff',page:1});
        for(const page of [1,2,3])await resumed.act('page',{scene:'yellow-cuff',page});
        await resumed.act('interact',{site:'skiff'});
        assert.equal(resumed.current.scene,null);
        assert.deepEqual(resumed.current.scenes,[...start.scenes,'yellow-cuff']);
        assert.deepEqual(resumed.current.position,{area:'tournament',x:96,y:71});
    }
});

test('each wildlife pair records its first companion, including a detour found before the road sighting', async () => {
    for (const road of JOURNEY_ROADS) {
        const detour = journeyArea(ROAD_WALKS[road.id].id)!;
        const name = 'wildlife-' + road.id;
        const party = JOURNEY_LOANS.map(species => 'loan:'+species);
        const entry = detour.sites.find(s => s.kind === 'door' && s.target?.area === road.id + '-road')!;
        const initial = {...newJourney(), scene:null, party, scenes:['doorstep',detour.id],
            cleared:JOURNEY_ROADS.flatMap(r=>[r.id+'-keeper',r.id+'-handler',...roadsideBouts(r.id)]),
            position:{area:detour.id,x:entry.tile[0],y:entry.tile[1]}};
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:initial});
        const player = journeyWalker(name,initial);
        const animal=detour.sites.find(site=>site.kind==='animal')!;
        await assert.rejects(player.act('interact',{site:animal.id}), /Walk up/);
        await player.walkTo(animal.approach!);
        await assert.rejects(player.act('interact',{site:animal.id,companion:'loan:habitat-'+road.id}),/ready to watch/);
        await player.act('interact',{site:animal.id,companion:party[2]});
        const revision = player.current.revision;
        await player.act('interact',{site:animal.id});
        assert.equal(player.current.revision, revision);
        await player.visit(entry.id);
        const local = journeyArea(road.id+'-road')!.sites.find(s=>s.kind==='animal')!;
        await player.walkTo(local.approach!);
        await player.act('interact',{site:local.id});
        const stored = await (await import('./_state.js')).readFirstPactProgress(name);
        assert.deepEqual(stored.journey?.wildlife,{[detour.id]:party[2],[road.id+'-road']:party[0]});
        assert.deepEqual(stored.journey?.observerNames,{[detour.id]:'Brine Cormorant',[road.id+'-road']:'Young Direwolf'});
        assert.deepEqual(stored.journey?.party,party);
        assert.deepEqual(stored.journey?.notes, []);
    }
});

test('a returning traveler still reads the nickname used at the first sighting', async()=>{
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {wildlifeObserver}=await import('../../shared/first-pact-wildlife.js');
    const name='namedwatcher',area=journeyArea('moth-orchard')!,animal=area.sites.find(s=>s.kind==='animal')!;
    const [x,y]=animal.approach!;
    const pet=createOwnedPet('standard-0',{origin:'wild',instanceId:'reed-watcher',secureInt:min=>min});
    pet.nickname='Pepper';
    const key='owned:'+pet.id,party=[key,...JOURNEY_LOANS.slice(1).map(id=>'loan:'+id)];
    const journey={...newJourney(),scene:null,party,position:{area:area.id,x,y},cleared:['floodbell-keeper']};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey});
    const character={name,level:50,pets:[pet]};
    const input={action:'journey-interact',site:animal.id,companion:key,revision:journey.revision,name:'Another observer'};
    const first=(await world.actJourney(name,character,input)).journey!;
    const renamed={...character,pets:[{...pet,nickname:'Pip'}]};
    const again=(await world.actJourney(name,renamed,{...input,revision:first.revision})).journey!;
    assert.equal(again.revision,first.revision);
    const saved=(await world.recoverJourney(name)).journey!;
    assert.equal(wildlifeObserver(saved,area.id,journeyOptions(renamed,saved)),'Pepper');
    assert.equal(wildlifeObserver(saved,area.id,[]),'Pepper');
    const old={...saved,observerNames:undefined};
    assert.equal(wildlifeObserver(old,area.id,journeyOptions(renamed,old)),'Pip');
    assert.equal(wildlifeObserver(old,area.id,[]),undefined);
});

test('a Reedglass recruit can train at the local bridge and recover the same level receipt', async () => {
    const {chooseShowdownAiCommands}=await import('../_pet-showdown/ai.js');
    const name='millracetraining',character={name,level:50,pets:[]},key='first-pact:'+name;
    const recruit='loan:habitat-reedglass',party=[...JOURNEY_LOANS.slice(0,3).map(id=>'loan:'+id),recruit];
    const road=journeyArea('reedglass-road')!,site=road.sites.find(s=>s.id==='stop-2')!, [x,y]=site.approach??site.tile;
    const cleared=JOURNEY_ROADS.slice(0,3).flatMap(r=>['handler','acolyte-a','acolyte-b','keeper'].map(s=>r.id+'-'+s));
    const original=JOURNEY_LOANS.map(id=>'loan:'+id);
    const habitat=HABITATS.reedglass;
    const start={...newJourney(),scene:null,cleared:[...cleared,'reedglass-habitat'],party:original,
        scenes:['doorstep','reedglass-arrival'],position:{area:habitat.area,x:habitat.approach[0],y:habitat.approach[1]},
        members:original.map(key=>({key,level:46}))};
    await kv.set('save:'+name,{character});
    await kv.set(key,{...createFirstPactProgress(),journey:start});
    const walk=journeyWalker(name,start);
    await walk.visit('to-rag-mill');
    await walk.visit('to-reedglass-town');
    await walk.visit('to-reedglass-rest');
    await walk.walkTo([5,5]);
    await walk.act('party',{site:'bowls',party});
    assert.equal(walk.current.members.find(m=>m.key===recruit)?.level,1);
    await walk.visit('to-reedglass-town');
    await walk.visit('to-reedglass-road');
    await walk.walkTo([x,y]);
    const challenge={site:site.id,encounterId:'reedglass-handler',petIds:party,revision:walk.current.revision};
    const match=await battle.beginJourneyFight(name,challenge,3600);
    assert.equal((await battle.beginJourneyFight(name,challenge,3600)).sessionId,match.sessionId);
    match.rng=103;
    while(!match.finished&&match.round<150)battle.resolveJourneyRound(match,chooseShowdownAiCommands({...match,tier:'champion'},'player'));
    assert.equal(match.outcome,'win');
    const won=(await battle.settleJourneyFight(name,match)).journey!;
    assert.deepEqual(won.members.map(p=>p.level),[46,46,46,46,46]);
    assert.deepEqual(won.party,party);
    assert.deepEqual(won.lastResult?.levels.map(p=>[p.key,p.from,p.to]),[[recruit,1,46]]);
    assert.ok(won.lastResult?.levels[0].learned?.length);
    assert.deepEqual(won.cleared,start.cleared);
    assert.deepEqual((await battle.settleJourneyFight(name,match)).journey,won);
});

test('a healer can exchange a full owned party member for an earned field partner and welcome both back at their saved levels', async()=>{
    const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
    const name='kilnfoxbowls', recruit='loan:habitat-embervault';
    const pets=JOURNEY_LOANS.map((species,i)=>({...canonicalPetTemplate(species),id:'traveler'+i,templateId:species}));
    const character={name,level:50,pets}, party=pets.map(p=>'owned:'+p.id);
    const area=journeyArea('embervault-rest')!, bowls=area.sites.find(s=>s.id==='bowls')!;
    const journey={...newJourney(),scene:null,scenes:['doorstep'],party,members:party.map(key=>({key,level:56})),
        position:{area:area.id,x:bowls.tile[0],y:bowls.tile[1]},cleared:['embervault-habitat']};
    const key='first-pact:'+name, chosen=[...party.slice(0,3),recruit];
    await kv.set(key,{...createFirstPactProgress(),journey});
    const choose=(keys:string[],revision:number)=>world.actJourney(name,character,{action:'journey-party',party:keys,site:bowls.id,revision});
    await assert.rejects(choose([...party.slice(0,3),'loan:habitat-reedglass'],journey.revision),/unavailable/);
    await assert.rejects(choose([...party.slice(0,3),'loan:'+JOURNEY_LOANS[0]],journey.revision),/unavailable/);
    const seated=(await choose(chosen,journey.revision)).journey!;
    assert.deepEqual(seated.party,chosen);
    assert.equal(journeyTeam(seated,chosen,character)[3].name,HABITATS.embervault.partner);
    const restored=(await choose(party,seated.revision)).journey!;
    assert.deepEqual(restored.party,party);
    assert.equal(restored.members.find(m=>m.key===party[3])?.level,56);
    assert.equal(restored.members.find(m=>m.key===recruit)?.level,1);
});

test('healer training applies only committed points to the chosen companion across reconnect and party changes',async()=>{
    const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
    const name='shrinepractice', pets=JOURNEY_LOANS.slice(0,2).map((species,i)=>({
        ...canonicalPetTemplate(species),id:'trainee'+i,templateId:species,
    }));
    const character={name,level:50,pets}, party=pets.map(p=>'owned:'+p.id);
    const area=journeyArea('embervault-rest')!, bowls=area.sites.find(s=>s.id==='bowls')!;
    const j={...newJourney(),scene:null,scenes:['doorstep'],party,members:party.map(key=>({key,level:12})),
        position:{area:area.id,x:bowls.tile[0],y:bowls.tile[1]}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
    const train=(key:string,revision:number,power:number)=>world.actJourney(name,character,{
        action:'journey-growth',site:bowls.id,revision,key,allocation:{power,guard:0,agility:0,vitality:0},
    });
    const before=journeyTeam(j,party,character);
    await assert.rejects(train(party[0],0,34),/whole number|not enough/i);
    await assert.rejects(train(party[0],0,2.5),/whole number/i);
    const committed=(await train(party[0],0,33)).journey!;
    await assert.rejects(train(party[0],0,33),/journey was updated/i);
    await assert.rejects(train(party[0],committed.revision,32),/committed/i);
    const choose=(keys:string[],revision:number)=>world.actJourney(name,character,{action:'journey-party',party:keys,site:bowls.id,revision});
    const benched=(await choose([party[1]],committed.revision)).journey!;
    await assert.rejects(train(party[0],benched.revision,33),/in your party/i);
    await choose(party,benched.revision);
    const reloaded=(await world.recoverJourney(name)).journey!;
    assert.equal(reloaded.members.find(m=>m.key===party[0])?.allocation?.power,33);
    const after=journeyTeam(reloaded,party,character);
    assert(Number(after[0].attack)>Number(before[0].attack));
    assert.equal(after[1].attack,before[1].attack);
});

test('a habitat bout seals one chosen companion, then opens one native partner at a refuge', async () => {
    const {chooseShowdownAiCommands}=await import('../_pet-showdown/ai.js');
    const {sealShowdownPet}=await import('../_pet-showdown/engine.js');
    for (const road of JOURNEY_ROADS) {
        const habitat=HABITATS[road.id], area=journeyArea(habitat.area)!;
        const site=area.sites.find(s=>s.kind==='animal')!;
        const party=JOURNEY_LOANS.map(id=>'loan:'+id);
        const order=[...party.slice(2),...party.slice(0,2)];
        const name='fieldpartner'+road.id, character={name,level:50,pets:[]};
        const key='first-pact:'+name, encounterId=road.id+'-habitat', localKey='loan:habitat-'+road.id;
        const start={...newJourney(),scene:null,party,members:party.map(key=>({key,level:97})),
            cleared:JOURNEY_ROADS.map(r=>r.id+'-keeper'),position:{area:area.id,x:site.approach![0],y:site.approach![1]}};
        assert.ok(!journeyOptions(character,start).some(o=>o.key===localKey));
        await kv.set('save:'+name,{character});
        const challenge={site:site.id,encounterId,petIds:order,revision:0};
        await kv.set(key,{...createFirstPactProgress(),journey:{...start,wildlife:{[road.id+'-road']:party[0]}}});
        await assert.rejects(battle.beginJourneyFight(name,challenge,3600),/not ready/);
        const ready={...start,wildlife:{[area.id]:party[0]}};
        await kv.set(key,{...createFirstPactProgress(),journey:ready});
        const match=await battle.beginJourneyFight(name,challenge,3600);
        assert.equal(match.format,'1v1');
        assert.deepEqual(match.player.map(p=>p.id),[order[0]]);
        assert.deepEqual(match.enemy.map(p=>p.name),[habitat.species]);
        assert.equal((await battle.beginJourneyFight(name,challenge,3600)).sessionId,match.sessionId);
        match.rng=103;
        while(!match.finished&&match.round<150){
            battle.resolveJourneyRound(match,chooseShowdownAiCommands({...match,tier:'champion'},'player'));
        }
        assert.equal(match.outcome,'win',road.id);
        const won=(await battle.settleJourneyFight(name,match)).journey!;
        assert.deepEqual((await battle.settleJourneyFight(name,match)).journey,won);
        assert.deepEqual(won.party,party);
        assert.ok(!won.lastResult?.habitatRematch);
        const visitor=match.player[0];
        const options=journeyOptions(character,won);
        assert.deepEqual(won.habitatFriends?.[road.id],{key:order[0],name:visitor.name});
        assert.equal(habitatHomecoming(won,road.id,options),habitat.returningOpponent.replace('{companion}',()=>visitor.name));
        assert.ok(area.sites.some(s=>s.id===habitat.resident && s.kind==='person'));
        assert.deepEqual(won.lastResult!.levels.map(g=>g.key),[order[0]]);
        const fieldPartner=options.find(o=>o.key===localKey);
        assert.equal(fieldPartner?.name,habitat.partner);
        assert.equal(fieldPartner?.rarity,'standard',road.id);
        const branch=name+'along',walk=journeyWalker(branch,won);
        await kv.set('first-pact:'+branch,{...createFirstPactProgress(),journey:won});
        const invitation={sessionId:match.sessionId,restingKey:party[0]};
        const addPartner={sessionId:match.sessionId,addPartner:true};
        // Include owned companions sitting out this bout. They keep their level
        // even when a field partner takes the next open traveling place.
        const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
        const pets=Array.from({length:JOURNEY_PARTY_SIZE},(_,i)=>{
            const species=JOURNEY_LOANS[i%JOURNEY_LOANS.length];
            return {...canonicalPetTemplate(species),id:'field'+i,templateId:species};
        });
        const members=pets.map((p,i)=>({key:'owned:'+p.id,level:50+i}));
        // A full party has no open place for the newcomer.
        const fullName=branch+'full',crowded={...won,party:members.map(m=>m.key),members};
        await kv.set('first-pact:'+fullName,{...createFirstPactProgress(),journey:crowded});
        await assert.rejects(journeyWalker(fullName,crowded,{name:fullName,level:50,pets}).act('ack-result',addPartner),/one to six/);
        for(const size of [1,2,3,JOURNEY_PARTY_SIZE-1]){
            const openName=branch+size;
            const small={...won,party:members.slice(0,size).map(m=>m.key),members};
            const owner={name:openName,level:50,pets};
            const open=journeyWalker(openName,small,owner);
            await kv.set('first-pact:'+openName,{...createFirstPactProgress(),journey:small});
            await assert.rejects(open.act('ack-result',{...addPartner,sessionId:'another bout'}),/first bout/);
            await assert.rejects(open.act('ack-result',{...addPartner,restingKey:small.party[0]}),/one place/);
            await assert.rejects(open.act('ack-result',{...addPartner,addPartner:'true'}),/one place/);
            const joined=await open.act('ack-result',addPartner);
            assert.deepEqual(joined.party,[...small.party,localKey]);
            assert.deepEqual(joined.members.filter(m=>m.key!==localKey),members);
            assert.equal(joined.members.find(m=>m.key===localKey)?.level,1);
            assert.equal(joined.lastResult,null);
            assert.equal(joined.revision,small.revision+1);
            assert.deepEqual((await world.actJourney(openName,owner,{action:'journey-state'})).journey,joined);
            await assert.rejects(open.act('ack-result',addPartner),/first bout/);
        }
        await assert.rejects(walk.act('ack-result',{...invitation,restingKey:'other companion'}),/traveling companion/);
        await assert.rejects(walk.act('ack-result',{...invitation,sessionId:'another bout'}),/first bout/);
        const traveling=await walk.act('ack-result',invitation);
        assert.deepEqual(traveling.party,[localKey,...party.slice(1)]);
        assert.equal(traveling.lastResult,null);
        assert.deepEqual(traveling.members.filter(m=>m.key!==localKey),won.members);
        assert.deepEqual(traveling.habitatFriends,won.habitatFriends);
        assert.deepEqual((await world.actJourney(branch,{name:branch,level:50},{action:'journey-state'})).journey,traveling);
        await assert.rejects(walk.act('ack-result',invitation),/first bout/);
        const recruit=journeyTeam(traveling,traveling.party,character)[0];
        assert.equal(recruit.templateId,habitat.template);
        assert.equal(fieldPartner?.battleStyle?.toLowerCase(),
            (recruit.element+' · '+recruit.role).toLowerCase());
        assert.equal(recruit.level,1);
        assert.equal(habitatHomecoming(traveling,road.id,options),habitat.returningPartner);
        const legacy={...won,habitatFriends:undefined};
        const lead=options.find(option=>option.key===party[0])!;
        const today=habitat.returningOpponent.replace('{companion}',()=>lead.name);
        assert.equal(habitatHomecoming(legacy,road.id,options),today);
        assert.equal(habitatHomecoming(won,road.id,options.filter(option=>option.key!==visitor.id)),today);
        const rematch=await battle.beginJourneyFight(name,{...challenge,revision:won.revision},3600);
        rematch.finished=true;rematch.outcome='loss';
        const loss=(await battle.settleJourneyFight(name,rematch)).journey!;
        assert.deepEqual(loss.position,ready.position);
        assert.deepEqual(loss.members,won.members);
        const practice=await battle.beginJourneyFight(name,{...challenge,petIds:party,revision:loss.revision},3600);
        practice.finished=true;practice.outcome='win';
        const practiced=(await battle.settleJourneyFight(name,practice)).journey!;
        assert.deepEqual(practiced.habitatFriends,won.habitatFriends);
        assert.ok(practiced.lastResult?.habitatRematch);

        const visiting=chooseJourneyParty(practiced,[localKey,...party.slice(1)],options);
        visiting.members=visiting.members.map(m=>m.key===localKey?{...m,level:28,allocation:{guard:12}}:m);
        await kv.set(key,{...createFirstPactProgress(),journey:visiting});
        const request={...challenge,revision:visiting.revision,petIds:visiting.party};
        await assert.rejects(battle.beginJourneyFight(name,request,3600),/Choose another companion/);
        assert.deepEqual((await kv.get<FirstPactProgress>(key))?.journey,visiting);
        const ordered=[...visiting.party.slice(1),localKey];
        const homePractice=await battle.beginJourneyFight(name,{...request,petIds:ordered},3600);
        const host=sealShowdownPet(journeyTeam(visiting,ordered,character)[3],'progression-v3');
        assert.deepEqual(homePractice.player.map(p=>p.id),[ordered[0]]);
        assert.deepEqual(homePractice.enemy.map(p=>[p.id,p.name,p.level,p.maxHp,p.defense,p.moves]),
            [[host.id,habitat.partner,28,host.maxHp,host.defense,host.moves]]);
        assert.equal((await battle.beginJourneyFight(name,request,3600)).sessionId,homePractice.sessionId);
        homePractice.rng=103;
        while(!homePractice.finished&&homePractice.round<150)
            battle.resolveJourneyRound(homePractice,chooseShowdownAiCommands({...homePractice,tier:'champion'},'player'));
        assert.ok(homePractice.finished);
        const homeResult=(await battle.settleJourneyFight(name,homePractice)).journey!;
        assert.deepEqual(homeResult.party,visiting.party);
        assert.deepEqual(homeResult.members,visiting.members);
        assert.deepEqual(homeResult.habitatFriends,visiting.habitatFriends);
        assert.deepEqual(homeResult.lastResult?.levels,[]);
        assert.ok(homeResult.lastResult?.habitatRematch);
        await assert.rejects(journeyWalker(name,homeResult).act('ack-result',{sessionId:homePractice.sessionId,restingKey:party[2]}),/first bout/);
        await assert.rejects(journeyWalker(name,homeResult).act('ack-result',{sessionId:homePractice.sessionId,addPartner:true}),/first bout/);
        assert.deepEqual((await battle.settleJourneyFight(name,homePractice)).journey,homeResult);
    }
});

test('a traveling companion opens each work passage from its near side, and it stays open both ways',async()=>{
    const {readFirstPactProgress}=await import('./_state.js');
    for(const id of ['moth-orchard','tile-yard']){
        const area=journeyArea(id)!,gate=area.sites.find(s=>s.workSide)!;
        const far=journeyArea(gate.target!.area)!,back=far.sites.find(s=>s.passage===gate.passage)!;
        const party=JOURNEY_LOANS.map(k=>'loan:'+k), name='fieldgate'+area.district;
        const localSeal=JOURNEY_ROADS[area.district].id+'-keeper';
        const before={...newJourney(),scene:null,party,scenes:[area.id,far.id],
            position:{area:id,x:gate.tile[0],y:gate.tile[1]}};
        const prepare=async(initial:JourneyProgress)=>{
            await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:initial});
            return journeyWalker(name,initial);
        };
        let p=await prepare(before);
        const fields={site:gate.id,helper:party[2]};
        await assert.rejects(p.act('open-passage',fields),/restoring its shrine/);
        const ready={...before,cleared:[localSeal]};
        p=await prepare({...ready,position:{...gate.target!}});
        await assert.rejects(p.act('open-passage',{...fields,site:back.id}),/working end/);
        await assert.rejects(p.act('interact',{site:back.id}),/orchard side|brake is up/);
        p=await prepare({...ready,position:{area:id,x:area.sites[0].tile[0],y:area.sites[0].tile[1]}});
        await assert.rejects(p.act('open-passage',fields),/Walk up/);
        await p.walkTo(gate.approach!);
        await assert.rejects(p.act('interact',{site:gate.id}),/loop of rope|brake cord/);
        await assert.rejects(p.act('open-passage',{...fields,helper:'loan:unknown'}),/traveling party/);
        const opened=await p.act('open-passage',fields);
        const helper={key:party[2],name:journeyOptions({},ready).find(o=>o.key===party[2])!.name};
        assert.deepEqual(opened.passages?.[gate.passage!],helper);
        assert.deepEqual(opened.notes,[]);
        assert.deepEqual(opened.cleared,ready.cleared);
        const retry=await p.act('open-passage',{...fields,helper:party[0]});
        assert.equal(retry.revision,opened.revision);
        p=journeyWalker(name,(await readFirstPactProgress(name)).journey!);
        await p.act('interact',{site:gate.id});
        assert.deepEqual(p.current.position,gate.target);
        await p.act('interact',{site:back.id});
        assert.deepEqual(p.current.position,back.target);
        assert.deepEqual(p.current.passages?.[gate.passage!],helper);
    }
});

test('a bed at a keeper with an open request saves the rest point and leaves the request alone',async()=>{
    const beds=[...journeyAreas()].flatMap(area=>area.sites.filter(s=>s.kind==='refuge').map(site=>({area,site})));
    const every=[...journeyAreas()].flatMap(a=>a.sites.flatMap(s=>s.encounter??[]));
    let asked=0;
    for(const {area,site} of beds){
        const name='bedrequest'+asked;
        const j:JourneyProgress={...newJourney(),scene:null,party:JOURNEY_LOANS.map(k=>'loan:'+k),scenes:['doorstep'],
            cleared:[...new Set([...every,...JOURNEY_ROADS.map(r=>r.id+'-keeper')])],position:{area:area.id,x:site.tile[0],y:site.tile[1]}};
        if(frontierTouch(j,area.id,site,[])?.kind!=='offer')continue;
        asked++;
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        const press={action:'journey-interact',site:site.id};
        const rested=(await world.actJourney(name,{name,level:50,pets:[]},{...press,rest:true,revision:j.revision})).journey!;
        assert.deepEqual(rested.refuge,{area:area.id,x:site.tile[0],y:site.tile[1]},area.id);
        assert.deepEqual(rested.frontier,j.frontier,area.id);
        const taken=(await world.actJourney(name,{name,level:50,pets:[]},{...press,revision:rested.revision})).journey!;
        assert.notDeepEqual(taken.frontier,rested.frontier,'talking still takes the request');
    }
    assert.ok(asked>0,'at least one bed keeper has a request to give');
});

test('a field passage keeps an owned helper’s name after that companion leaves the roster',async()=>{
    const name='pearlatchowner', key='owned:pearbird';
    const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
    const pet={...canonicalPetTemplate('rare-10'),id:'pearbird',templateId:'rare-10',nickname:'Fig'};
    const party=[key,...JOURNEY_LOANS.slice(0,3).map(k=>'loan:'+k)];
    const orchard=journeyArea('moth-orchard')!,gate=orchard.sites.find(s=>s.workSide)!;
    const j={...newJourney(),scene:null,party,scenes:['siv-kitchen'],cleared:['lanternwood-keeper'],
        position:{area:orchard.id,x:gate.tile[0],y:gate.tile[1]}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
    const press={action:'journey-open-passage',revision:j.revision,site:gate.id,helper:key,helperName:'Wrong name'};
    await assert.rejects(world.actJourney(name,{name,level:50,pets:[]},press),/available companion/);
    const opened=await world.actJourney(name,{name,level:50,pets:[pet]},press);
    const crossed=await world.actJourney(name,{name,level:50,pets:[]},{action:'journey-interact',site:gate.id,revision:opened.journey!.revision});
    assert.deepEqual(crossed.journey?.position,gate.target);
    assert.deepEqual(crossed.journey?.passages?.['pear-gate'],{key,name:'Fig'});
});

test('the pear gate leads into Siv’s yard and her kitchen scene starts at the blue door',async()=>{
    const name='peardoor',key='first-pact:'+name;
    const initial:JourneyProgress={...newJourney(),scene:null,cleared:['lanternwood-keeper'],scenes:['moth-orchard'],
        position:{area:'moth-orchard',x:3,y:23},passages:{'pear-gate':{key:'loan:rare-10',name:'Silver Owl'}}};
    await kv.set(key,{...createFirstPactProgress(),journey:initial});
    const traveler=journeyWalker(name,initial);
    const yard=await traveler.act('interact',{site:'to-siv-kitchen'});
    assert.deepEqual(yard.position,{area:'siv-yard',x:13,y:20});
    assert.equal(yard.scene,null);
    await assert.rejects(traveler.act('interact',{site:'to-siv-kitchen'}),/Walk up/);
    const resumed=journeyWalker(name,(await kv.get<ReturnType<typeof createFirstPactProgress>>(key))!.journey!);
    await resumed.visit('sill');
    const inside=await resumed.visit('to-siv-kitchen');
    assert.deepEqual(inside.position,{area:'siv-kitchen',x:1,y:3});
    assert.deepEqual(inside.scene,{id:'siv-kitchen',page:0});
    await resumed.act('page',{scene:'siv-kitchen',page:0,skip:true});
    assert.deepEqual((await resumed.visit('to-moth-orchard')).position,{area:'siv-yard',x:13,y:13});
    const orchard=await resumed.visit('to-moth-orchard');
    assert.deepEqual(orchard.position,{area:'moth-orchard',x:3,y:24});
    assert.deepEqual(orchard.passages,initial.passages);
});

test('a saved traveler can resume on foot after a millrace or building replaces their tile', async () => {
    const {readFirstPactProgress}=await import('./_state.js');
    const wall=(area:string)=>siteOf(area,'stop-1').paint!;
    for(const [area,x,y,landmark] of [
        ['reedglass-town',38,49,'witness'],['reedglass-town',41,50,'witness'],['reedglass-town',33,42,'witness'],
        ['embervault-road',...wall('embervault-road'),'stop-1'],['floodbell-town',46,31,'witness'],['reedglass-road',...wall('reedglass-road'),'stop-1'],
        ['reedglass-rest',8,2,'healer'],['embervault-rest',7,2,'healer'],
        ['saltwake-rest',2,2,'healer'],['skyweir-rest',8,2,'healer'],
        ['siv-kitchen',8,5,'siv'],['picking-shed',3,5,'bunk'],['kiln-hut',9,5,'kiln-bed'],
        ['rag-mill',18,8,'vat'],['rag-mill',15,6,'vat'],
        ['rescue-skiff',15,6,'passenger'],['rescue-skiff',18,6,'mate'],
    ] as const){
        const name='recover-'+area;
        const original={...newJourney(),scene:null,revision:7,notes:['chalk'],position:{area,x,y}};
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:original});
        const a=journeyArea(area)!,mask=journeyWalkMask(a,false);
        assert.equal(mask[y*a.width+x],0);
        const recovered=(await readFirstPactProgress(name)).journey!;
        assert.deepEqual({...recovered,position:original.position},original);
        const p=recovered.position;
        assert.equal(p.area,area);
        assert.equal(mask[p.y*a.width+p.x],1);
        assert.deepEqual((await readFirstPactProgress(name)).journey,recovered);
        const player=journeyWalker(name,recovered);
        await player.walkTo(a.sites.find(s=>s.id===landmark)!.tile);
        assert.deepEqual((await readFirstPactProgress(name)).journey!.position,player.current.position);
    }
});

test('reconnecting repairs occupied site tiles for the traveler, their bed and their parked road', async()=>{
    const name='return-to-the-mill';
    const original={...newJourney(),scene:null,revision:27,notes:['chalk'],cleared:['floodbell-keeper'],
        position:{area:'rag-mill',x:18,y:7},refuge:{area:'home',x:2,y:4},
        lobbyReturn:{position:{area:'sheet-loft',x:9,y:10},scene:null}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:original});
    const recovered=(await world.recoverJourney(name)).journey!;
    for(const [old,point] of [[original.position,recovered.position],[original.refuge,recovered.refuge],
        [original.lobbyReturn.position,recovered.lobbyReturn!.position]]){
        const area=journeyArea(old.area)!,walk=journeyWalkMask(area,journeyHasSeal(recovered,area.district));
        assert.equal(walk[old.y*area.width+old.x],0,old.area);
        assert.equal(point.area,old.area);
        assert.equal(walk[point.y*area.width+point.x],1);
    }
    assert.deepEqual({...recovered,position:original.position,refuge:original.refuge,lobbyReturn:original.lobbyReturn},original);
    assert.deepEqual((await world.recoverJourney(name)).journey,recovered);
});

test('the orchard shed, kiln hut and medic take the traveler back to the visible refuge',async()=>{
    for(const [areaId,siteId,oldTile] of [
        ['moth-orchard','bunk',[28,29]],['tile-yard','kiln-bed',[31,20]],['tournament','medic',[28,26]],
    ] as const){
        const area=journeyArea(areaId)!,bed=area.sites.find(s=>s.id===siteId)!;
        const [x,y]=bed.approach!;
        assert.deepEqual(bed.tile,[x,y]);
        for(const restored of [false,true])assert.equal(journeyWalkMask(area,restored)[y*area.width+x],1);
        const name='bed-'+areaId,key='first-pact:'+name,old={area:areaId,x:oldTile[0],y:oldTile[1]};
        const sill={area:areaId,x,y},start={...newJourney(),scene:null,position:old,refuge:old};
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        const again=(await world.recoverJourney(name)).journey!;
        assert.deepEqual(again.position,old,'a traveler already on the path keeps their feet');
        assert.deepEqual(again.refuge,sill);
        const traveler=journeyWalker(name,again);
        await assert.rejects(traveler.act('interact',{site:siteId}),/Walk up/);
        await traveler.walkTo([x,y]);
        await traveler.act('interact',{site:siteId});
        await traveler.walkTo(oldTile);
        assert.deepEqual((await traveler.act('refuge')).position,sill);
        const defeated={...start,lastResult:{sessionId:'unread',encounter:'floodbell-handler',won:false,levels:[]}};
        await kv.set(key,{...createFirstPactProgress(),journey:defeated});
        const resumed=(await world.recoverJourney(name)).journey!;
        assert.deepEqual(resumed,{...defeated,position:sill,refuge:sill});
        assert.deepEqual((await world.recoverJourney(name)).journey,resumed);
    }
});

test('the post clerk’s walk stays closed until the bell seal and works in reverse after reconnect',async()=>{
    const owner='mailwalker',key='first-pact:'+owner,position={area:'letter-steps',x:10,y:1};
    const start={...newJourney(),scene:null,position,scenes:['floodbell-entry']};
    await kv.set(key,{...createFirstPactProgress(),journey:start});
    await assert.rejects(journeyWalker(owner,start).act('interact',{site:'to-floodbell-shrine'}),/gangway is up/);
    const restored={...start,cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b','floodbell-keeper']};
    await kv.set(key,{...createFirstPactProgress(),journey:restored});
    const walk=journeyWalker(owner,restored);
    assert.deepEqual((await walk.visit('to-floodbell-shrine')).position,{area:'floodbell-shrine',x:19,y:6});
    await walk.visit('water-notch');
    const recovered=(await world.recoverJourney(owner)).journey!;
    const home=await journeyWalker(owner,recovered).visit('to-letter-steps');
    assert.deepEqual(home.position,{area:'letter-steps',x:10,y:0});
    assert.deepEqual(home.notes,start.notes);
    assert.deepEqual(home.cleared,restored.cleared);
});

test('each town healer keeps the chosen refuge after walking back outside and reconnecting',async()=>{
    for(const road of JOURNEY_ROADS){
        const town=journeyArea(road.id+'-town')!,room=journeyArea(road.id+'-rest')!;
        const [x,y]=town.sites.find(s=>s.target?.area===room.id)!.tile;
        const owner='bowl-'+road.id,position={area:town.id,x,y:y+1};
        const start={...newJourney(),scene:null,position,scenes:[road.id+'-arrival']};
        await kv.set('first-pact:'+owner,{...createFirstPactProgress(),journey:start});
        const traveler=journeyWalker(owner,start);
        assert.equal((await traveler.visit('to-'+room.id)).position.area,room.id);
        const checkpoint=(await traveler.visit('healer')).refuge;
        assert.deepEqual(checkpoint,{area:room.id,x:4,y:5});
        assert.equal((await traveler.visit('to-'+town.id)).position.area,town.id);
        const resumed=journeyWalker(owner,(await world.recoverJourney(owner)).journey!);
        assert.deepEqual((await resumed.act('refuge')).position,checkpoint);
    }
});

test('a traveler can sleep inside either work hut and recover there after leaving the yard',async()=>{
    for(const [yard,room,cot,worker,porch] of [
        ['moth-orchard','picking-shed','bunk','picker',[23,26]],
        ['tile-yard','kiln-hut','kiln-bed','tender',[27,18]],
    ] as const){
        const owner='inside-'+room,key='first-pact:'+owner;
        const position={area:yard,x:porch[0],y:porch[1]};
        const start={...newJourney(),scene:null,position,refuge:position,scenes:[yard]};
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        const traveler=journeyWalker(owner,start);
        assert.equal((await traveler.visit('to-'+room)).position.area,room);
        await traveler.visit(worker);
        const checkpoint=(await traveler.visit(cot)).refuge;
        assert.equal(checkpoint.area,room);
        assert.equal((await traveler.visit('to-'+yard)).position.area,yard);
        const resumed=journeyWalker(owner,(await world.recoverJourney(owner)).journey!);
        assert.deepEqual((await resumed.act('refuge')).position,checkpoint);
    }
});

test('each roadside detour rejoins its road, journals once and respects the local seal', async () => {
    for (const [district,walk] of Object.entries(ROAD_WALKS)) {
        const road=district+'-road', place=journeyArea(walk.id)!;
        const key='first-pact:walk'+district;
        const won=[district+'-handler',...roadsideBouts(district)];
        const start={...newJourney(),scene:null,cleared:won,position:{area:road,...tileOf(siteOf(road,FRONTIER_AREAS.get(road)!.road!.ends[0]))}};
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        const player=journeyWalker('walk'+district,start);
        await player.visit(walk.cue.id);
        await player.visit('to-'+walk.id);
        assert.deepEqual(player.current.scene,{id:walk.id,page:0});
        await player.act('page',{scene:walk.id,page:0});
        const resumed=journeyWalker('walk'+district,await player.act('state'));
        assert.deepEqual(resumed.current.scene,{id:walk.id,page:1});
        await resumed.act('page',{scene:walk.id,page:1,skip:true});
        for(const site of walk.sites) await resumed.visit(site.id);
        if(walk.onward) await assert.rejects(resumed.visit('to-'+walk.onward.area),/seal/i);
        await resumed.visit('to-'+road);
        await resumed.visit(walk.cue.id);
        await resumed.visit('to-'+walk.id);
        assert.equal(resumed.current.scene,null);
        assert.deepEqual(resumed.current.scenes,[walk.id]);
        assert.deepEqual(resumed.current.notes,[]);
        assert.deepEqual(resumed.current.cleared,won);
        if(walk.onward) {
            const restored={...resumed.current,cleared:[...won,district+'-keeper']};
            await kv.set(key,{...createFirstPactProgress(),journey:restored});
            const returning=journeyWalker('walk'+district,restored);
            await returning.visit('to-'+walk.onward.area);
            assert.equal(returning.current.position.area,walk.onward.area);
            const scene=returning.current.scene;
            if(scene) await returning.act('page',{scene:scene.id,page:scene.page,skip:true});
            await returning.visit('to-'+walk.id);
            assert.equal(returning.current.scene,null);
        } else {
            const rest=place.sites.find(site=>site.kind==='refuge')!;
            await resumed.visit('to-'+road);
            assert.deepEqual((await resumed.act('refuge')).position,{area:place.id,x:rest.tile[0],y:rest.tile[1]});
        }
    }
});

test('the mail boat, mill lift and shepherd road each open on a return walk', async () => {
    for (const [district,entry,place] of [
        ['floodbell','letter-steps','gull-rock'],
        ['reedglass','rag-mill','sheet-loft'],
        ['skyweir','cart-yard','shepherd-steps'],
    ]) {
        const town = journeyArea(district+'-town')!;
        const name = 'returnwalk'+district;
        const key = 'first-pact:'+name;
        const start = {...newJourney(),scene:null,scenes:[district+'-arrival'],position:{area:town.id,x:18,y:40}};
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        const walk = journeyWalker(name,start);
        await walk.visit('to-'+entry);
        assert.equal(walk.current.position.area,entry);
        assert.equal(walk.current.scene,null);
        const host = journeyArea(entry)!.sites.find(site=>site.kind==='person')!;
        await walk.visit(host.id);
        assert.ok(host.after && host.after!==host.text);
        await assert.rejects(walk.visit('to-'+place),/seal/i);
        await walk.visit('to-'+town.id);
        if (district==='skyweir') {
            const city = {...start,position:{area:'tournament',x:18,y:64}};
            await kv.set(key,{...createFirstPactProgress(),journey:city});
            await assert.rejects(journeyWalker(name,city).visit('to-'+place),/Pass seal/);
        }
        const restored = {...walk.current,cleared:[district+'-keeper']};
        await kv.set(key,{...createFirstPactProgress(),journey:restored});
        const returning = journeyWalker(name,restored);
        await returning.visit('to-'+entry);
        await returning.visit(host.id);
        await returning.visit('to-'+place);
        assert.deepEqual(returning.current.scene,{id:place,page:0});
        await returning.act('page',{scene:place,page:0});
        const resumed = journeyWalker(name,await returning.act('state'));
        assert.equal(resumed.current.position.area,place);
        assert.deepEqual(resumed.current.scene,{id:place,page:1});
        await resumed.act('page',{scene:place,page:1,skip:true});
        for (const person of journeyArea(place)!.sites.filter(site=>site.kind==='person')) await resumed.visit(person.id);
        if (district==='skyweir') {
            await resumed.visit('shelter');
            const shelter = resumed.current.refuge;
            assert.deepEqual(shelter,resumed.current.position);
            await resumed.visit('to-tournament');
            assert.deepEqual(resumed.current.scene,{id:'tournament-arrival',page:0});
            await resumed.act('page',{scene:'tournament-arrival',page:0,skip:true});
            await resumed.visit('to-'+place);
            assert.equal(resumed.current.scene,null);
            await resumed.visit('to-tournament');
            assert.deepEqual((await resumed.act('refuge')).position,shelter);
        }
        await resumed.visit('to-'+entry);
        await resumed.visit('to-'+place);
        assert.equal(resumed.current.scene,null);
        assert.equal(resumed.current.scenes.filter(id=>id===place).length,1);
        await resumed.visit('to-'+entry);
        await resumed.visit('to-'+town.id);
        assert.equal(resumed.current.position.area,town.id);
        assert.deepEqual(resumed.current.cleared,restored.cleared);
    }
});

test('the cave window is reachable before Leth and reuses the district note receipt',async()=>{
    const name='wickwindow',start={...newJourney(),scene:null,position:{area:'lanternwood-road',...tileOf(siteOf('lanternwood-road','to-floodbell-town'))},
        cleared:['floodbell-keeper',...roadsideBouts('lanternwood')],scenes:['wake','doorstep']};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    const walk=journeyWalker(name,start);
    await walk.visit('to-wick-hollow');
    await walk.visit('lamp-tag');
    assert.deepEqual(walk.current.notes,[]);
    assert.ok(!walk.current.sawKitchenWindow);
    await walk.visit('shutter');
    assert.equal((await walk.act('state')).sawKitchenWindow,true);
    assert.ok(!walk.current.cleared.includes('wick-hollow-guardian'));
    assert.equal(walk.current.roadNotes?.lanternwood,undefined);
    assert.deepEqual(walk.current.notes,['lanternwood']);
    await walk.visit('shutter');
    await walk.visit('to-lanternwood-road');
    assert.deepEqual(walk.current.position,{area:'lanternwood-road',...tileOf(siteOf('lanternwood-road','to-wick-hollow'))});
    await walk.visit('field-note');
    assert.equal((await walk.act('state')).roadNotes?.lanternwood,'before');
    await walk.visit('to-wick-hollow');
    await walk.visit('shutter');
    assert.equal(walk.current.roadNotes?.lanternwood,'before');
    assert.deepEqual(walk.current.notes,['lanternwood']);
    assert.equal(journeyHasSeal(walk.current,1),false);
});

test('an old roadside entry survives the first wave from Wick Hollow',async()=>{
    const start={...newJourney(),scene:null,notes:['lanternwood'],position:{area:'wick-hollow',x:30,y:7}};
    const name='oldroadsidebowl';
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    const walk=journeyWalker(name,start);
    await walk.visit('shutter');
    const saved=await walk.act('state');
    assert.equal(saved.roadNotes?.lanternwood,'before');
    assert.equal(saved.sawKitchenWindow,true);
    assert.deepEqual(saved.notes,['lanternwood']);
});

test('restored roads record a new observation for each district, including a first visit after the win',async()=>{
    for(const road of JOURNEY_ROADS){
        const area=journeyArea(road.id+'-road')!, note=area.sites.find(s=>s.id==='field-note')!;
        assert.ok(note.after && note.after!==note.text);
        for(const known of [false,true]){
            const name='returnnote'+area.district+Number(known);
            const start={...newJourney(),scene:null,cleared:[road.id+'-keeper'],notes:known?[road.id]:[],
                position:{area:area.id,x:note.tile[0],y:note.tile[1]}};
            await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
            const walk=journeyWalker(name,start);
            await walk.visit('field-note');
            await walk.visit('field-note');
            const saved=await walk.act('state');
            assert.deepEqual(saved.notes,[road.id]);
            assert.deepEqual(saved.roadNotes,{[road.id]:known?'both':'after'});
        }
    }
});

test('the picking shed cellar opens from below and remains a two-way route after reconnect',async()=>{
    const name='orchardcellar', key='first-pact:'+name;
    const cave=journeyArea('wick-hollow')!,blocked=journeyWalkMask(cave,false).slice();
    blocked[29*cave.width+18]=0;
    for(const bank of [[16,29],[20,29]] as const)
        assert.equal(journeyPath(cave,blocked,bank,[22,32]).length,0,'The middle stone guards the cellar branch.');
    const start={...newJourney(),scene:null,scenes:['moth-orchard'],position:{area:'moth-orchard',x:24,y:28},
        cleared:['floodbell-keeper','wick-hollow-guardian']};
    await kv.set(key,{...createFirstPactProgress(),journey:start});
    const walk=journeyWalker(name,start);
    await assert.rejects(walk.act('interact',{site:'to-wick-hollow'}),/bolted it from below/);
    await walk.visit('to-lanternwood-road');
    await walk.visit('to-wick-hollow');
    await assert.rejects(walk.act('interact',{site:'to-moth-orchard'}),/Walk up/);
    await walk.walkTo([18,29]);
    const orchard=await walk.visit('to-moth-orchard');
    assert.deepEqual(orchard.position,start.position);
    assert.equal(orchard.orchardCellarOpen,true);
    const resumed=journeyWalker(name,(await world.recoverJourney(name)).journey!);
    assert.deepEqual((await resumed.visit('to-wick-hollow')).position,{area:cave.id,x:22,y:32});
    await resumed.walkTo([18,29]);
    const fork=await resumed.visit('to-lanternwood-road');
    assert.equal(fork.position.area,'lanternwood-road');
    assert.deepEqual(fork.cleared,start.cleared);
    assert.deepEqual(fork.notes,start.notes);
});

test('the pool medic saves an optional refuge on the entrance side of the turtle',async()=>{
    const name='poolmedic',cave=journeyArea('wick-hollow')!,medic=cave.sites.find(s=>s.id==='pool-medic')!;
    const previous={area:'lanternwood-rest',x:4,y:5},party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const start={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),
        cleared:['floodbell-keeper'],refuge:previous,position:{area:cave.id,x:1,y:15}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    await kv.set('save:'+name,{character:{name,level:50,pets:[]}});
    const walk=journeyWalker(name,start);
    await assert.rejects(walk.act('interact',{site:medic.id}),/Walk up/);
    await walk.visit('lamp-tag');
    await walk.walkTo(medic.tile);
    assert.deepEqual((await walk.act('state')).refuge,previous);
    await assert.rejects(walk.act('walk',{tiles:[medic.paint]}),/blocked/);
    await walk.visit(medic.id);
    const camp={area:cave.id,x:medic.tile[0],y:medic.tile[1]};
    const resumed=journeyWalker(name,(await world.recoverJourney(name)).journey!);
    assert.deepEqual(resumed.current.refuge,camp);
    const guardian=cave.sites.find(s=>s.style==='turtle')!;
    await resumed.walkTo(guardian.tile);
    const match=await battle.beginJourneyFight(name,{site:guardian.id,encounterId:guardian.encounter,petIds:party,revision:resumed.current.revision},7200);
    match.finished=true;match.outcome='loss';
    await kv.set('pet:showdown:'+name+':'+match.sessionId,match);
    const returned=(await world.recoverJourney(name)).journey!;
    assert.deepEqual(returned.position,camp);
    assert.deepEqual(returned.cleared,start.cleared);
    assert.deepEqual(returned.members,start.members);
    const again=journeyWalker(name,returned);
    await again.act('ack-result',{sessionId:match.sessionId});
    await again.walkTo(guardian.tile);
    await assert.rejects(again.act('walk',{tiles:[[19,29]]}),/turtle/);
});

test('the pool stops both approaches, resumes the guardian and opens permanently only after victory',async()=>{
    const area='wick-hollow', encounter='wick-hollow-guardian', party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const cave=journeyArea(area)!, site=cave.sites.find(s=>s.encounter===encounter)!;
    for(const direction of [-1,1]){
        const name=direction===1?'poolwest':'pooleast', key='first-pact:'+name;
        const start={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),
            cleared:['floodbell-keeper'],position:{area,x:18-direction,y:29}};
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        await kv.set('save:'+name,{character:{name,level:50,pets:[]}});
        const walk=journeyWalker(name,start);
        await assert.rejects(walk.act('walk',{tiles:[[start.position.x,28]]}),/blocked/);
        await walk.act('walk',{tiles:[site.tile,[18+direction,29]]});
        assert.deepEqual(walk.current.position,{area,x:18,y:29});
        const resumed=journeyWalker(name,await walk.act('state'));
        await assert.rejects(resumed.act('walk',{tiles:[[18-direction,29]]}),/turtle/);
        const order={site:site.id,encounterId:encounter,petIds:party,revision:resumed.current.revision};
        const fight=await battle.beginJourneyFight(name,order,7200);
        assert.equal(fight.enemy[0].name,'Ironback Turtle');
        assert.equal(fight.enemy.length,4);
        assert.equal((await battle.beginJourneyFight(name,order,7200)).sessionId,fight.sessionId);
        const active=journeyWalker(name,(await world.recoverJourney(name)).journey!);
        await assert.rejects(active.act('refuge'),/current battle/);
        fight.finished=true;fight.outcome=direction===1?'win':'loss';
        await kv.set('pet:showdown:'+name+':'+fight.sessionId,fight);
        const settled=(await world.recoverJourney(name)).journey!;
        assert.deepEqual((await world.recoverJourney(name)).journey,settled);
        if(direction===1){
            assert.equal(visibleJourneySite(site,settled),false);
            assert.deepEqual(settled.members.map(m=>m.level),[17,17,17,17]);
            await assert.rejects(battle.beginJourneyFight(name,{...order,revision:settled.revision},7200),/not ready/);
            const ahead=journeyWalker(name,settled);
            await ahead.walkTo([25,29]);await ahead.walkTo([30,7]);await ahead.walkTo([1,15]);
        }else{
            assert.deepEqual(settled.position,settled.refuge);
            assert.equal(visibleJourneySite(site,settled),true);
            assert.deepEqual(settled.members,start.members);
        }
    }
});

for(const district of ['lanternwood','reedglass'])test('reconnecting settles the first '+district+' companion memory exactly once',async()=>{
    const name=district+'reconnect',party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const encounter=district+'-keeper',sessionId=district+'-sealed-round';
    const start={...newJourney(),scene:null,party,members:party.map(key=>({key,level:25})),
        fight:{sessionId,encounter,party},position:{area:district+'-shrine',x:8,y:6}};
    const legacy=district==='lanternwood';
    const memory={petId:party[0],name:'Pip',priority:4,line:legacy?'Both of Leth’s leads were watching Pip when you called for the switch.':'Pip came off the bench when Renn’s hook pulled Moss out.'};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    await kv.set('pet:showdown:'+name+':'+sessionId,{sessionId,finished:true,outcome:'win',...(legacy?{wickMoment:memory}:{keeperMoment:memory})});
    const first=(await world.recoverJourney(name)).journey!;
    assert.deepEqual(legacy?first.wickMoment:first.keeperMoments?.[encounter],memory);
    assert.deepEqual(first.scene,{id:district+'-restored',page:0});
    assert.deepEqual((await world.recoverJourney(name)).journey,first);
});

test('optional visits unlock with the local seal, resume the same page, and lead back to the road', async () => {
    for (const [district, destination] of [['lanternwood','siv-kitchen'],['embervault','west-shaft'],['saltwake','rescue-skiff']]) {
        const town = journeyArea(district+'-town')!;
        const place = journeyArea(destination)!;
        const door = town.sites.find(site=>site.target?.area===destination)!;
        const name = 'visit'+district;
        const start = {...newJourney(),scene:null,position:{area:town.id,x:door.tile[0],y:door.tile[1]}};
        const key = 'first-pact:'+name;
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        await assert.rejects(journeyWalker(name,start).visit(door.id),door.beforeRestoration
            ? {message:door.beforeRestoration} : /seal/i);
        assert.deepEqual((await world.recoverJourney(name)).journey?.position,start.position);
        const restored = {...start,scenes:[district+'-arrival'],cleared:[district+'-keeper']};
        await kv.set(key,{...createFirstPactProgress(),journey:restored});
        const walk = journeyWalker(name,restored);
        await walk.visit(door.id);
        assert.deepEqual(walk.current.scene,{id:destination,page:0});
        await walk.act('page',{scene:destination,page:0});
        const resumed = journeyWalker(name,await walk.act('state'));
        assert.equal(resumed.current.position.area,destination);
        assert.deepEqual(resumed.current.scene,{id:destination,page:1});
        await resumed.act('page',{scene:destination,page:1,skip:true});
        for (const person of place.sites.filter(site=>site.kind==='person')) await resumed.visit(person.id);
        const seen=[...restored.scenes,destination];
        for (const exit of place.sites.filter(site=>site.target)) {
            if(exit.passage){
                await assert.rejects(resumed.visit(exit.id),/orchard side|brake is up/);
                continue;
            }
            await resumed.visit(exit.id);
            assert.deepEqual(resumed.current.position,exit.target);
            const arrival=journeyArea(exit.target!.area)!.arrivalScene;
            if (arrival && !seen.includes(arrival)) {
                assert.deepEqual(resumed.current.scene,{id:arrival,page:0});
                await resumed.act('page',{scene:arrival,page:0,skip:true});
                seen.push(arrival);
            }
            await resumed.visit('to-'+destination);
            assert.equal(resumed.current.scene,null);
        }
        assert.deepEqual(resumed.current.cleared,restored.cleared);
        assert.deepEqual(resumed.current.scenes,seen);
    }
});

test('each restored town errand requires its actual stops, resumes after refresh and remembers its ending', async () => {
    for (const [i,road] of JOURNEY_ROADS.entries()) {
        const name = 'errandtest'+i, town = journeyArea(road.id+'-town')!;
        const stops = TOWN_ERRANDS[road.id].map((stop,index)=>
            (stop.area ? journeyArea(stop.area)! : town).sites.find(s=>s.id===(index?'job-'+index:'job'))!);
        const first = stops[0], last = stops.at(-1)!;
        const endArea = TOWN_ERRANDS[road.id].at(-1)!.area ?? town.id;
        const start = {...newJourney(), scene:null, scenes:[endArea,road.id+'-arrival'], position:{area:town.id,x:first.tile[0],y:first.tile[1]}};
        const key = 'first-pact:'+name;
        await kv.set(key,{...createFirstPactProgress(),journey:start});
        let walk = journeyWalker(name,start);
        await assert.rejects(walk.act('interact',{site:first.id}),first.beforeRestoration
            ? {message:first.beforeRestoration} : /seal/i);
        const restored = {...start,cleared:[road.id+'-keeper']};
        await kv.set(key,{...createFirstPactProgress(),journey:restored});
        walk = journeyWalker(name,restored);
        if (endArea!==town.id) {
            assert.ok(!town.sites.some(s=>s.id===last.id));
            await walk.visit('to-'+endArea);
        }
        await walk.walkTo(last.tile);
        // A permanent fixture such as the west well is visible before anyone asks for it.
        assert.equal(visibleJourneySite(last,walk.current),Boolean(last.beforeRestoration));
        await assert.rejects(walk.act('interact',{site:last.id}),/journal/);
        if (endArea!==town.id) await walk.visit('to-'+town.id);
        for (const [index, stop] of stops.entries()) {
            if(index && endArea!==town.id) await walk.visit('to-'+endArea);
            assert.ok(visibleJourneySite(stop,walk.current));
            await walk.visit(stop.id);
            const saved = await walk.act('state');
            assert.deepEqual(saved.cleared, restored.cleared);
            if (index+1<stops.length) {
                assert.equal(saved.townErrands?.[town.id],index+1);
                assert.deepEqual(saved.seenJobs,[]);
                await assert.rejects(walk.act('interact',{site:stop.id}),/journal/);
            }
        }
        const done = walk.current;
        assert.deepEqual(done.seenJobs,[town.id]);
        assert.equal(done.townErrands?.[town.id],undefined);
        assert.equal((await walk.act('interact',{site:last.id})).revision, done.revision);
        if (endArea!==town.id) await walk.visit('to-'+town.id);
        assert.deepEqual((await walk.visit(first.id)).seenJobs,[town.id]);
    }
});

test('the slipway opening leads through defeat, the healer retry, restoration and the return ferry', async () => {
    const {chooseShowdownAiCommands} = await import('../_pet-showdown/ai.js');
    const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
    const pets=JOURNEY_LOANS.map(species=>({...canonicalPetTemplate(species),id:'traveler-'+species,templateId:species}));
    const name = 'floodbellcrossingtest', character = {name,level:50,pets};
    await kv.set('save:'+name,{_saveVersion:1,character});
    const progress = await world.actJourney(name,character,{action:'journey-enter'});
    const walk = journeyWalker(name,progress.journey!,character);
    const party = pets.map(p=>'owned:'+p.id);
    async function finishScene(id: string) {
        assert.equal(walk.current.scene?.id,id);
        await walk.act('page',{scene:id,page:0,skip:true});
    }
    const results:{encounterId:string;levels:NonNullable<JourneyProgress['lastResult']>['levels']}[]=[];
    async function fight(site: string, encounterId: string, concede = false) {
        const session = await battle.beginJourneyFight(name,{site,encounterId,petIds:party,revision:walk.current.revision},3600);
        // This fixture verifies the route and the consequences of settled
        // outcomes. The campaign replay exercises the three preliminary bouts.
        if (concede || encounterId !== 'floodbell-keeper') {
            session.finished = true;
            session.outcome = concede ? 'loss' : 'win';
        } else {
            session.rng = 103;
            while (!session.finished && session.round < 150) {
                battle.resolveJourneyRound(session,chooseShowdownAiCommands({...session,tier:'champion'},'player'));
            }
            assert.equal(session.outcome,'win',encounterId);
        }
        await battle.settleJourneyFight(name,session);
        await walk.act('state');
        assert.equal(walk.current.lastResult?.sessionId,session.sessionId);
        results.push({encounterId,levels:walk.current.lastResult!.levels});
        return session.sessionId;
    }
    /** Go where a player would. Everyone who stops the party on the way is beaten first. */
    async function travel(id: string) {
        const site=siteOf(walk.current.position.area,id);
        for(let stop=await walk.stroll(site.approach??site.tile);stop;stop=await walk.stroll(site.approach??site.tile)){
            await fight(stop.id,stop.encounter!);
        }
        if(site.kind!=='battle')await walk.act('interact',{site:id});
    }
    await finishScene('wake');
    await walk.visit('to-home-bank');
    await finishScene('doorstep');
    await walk.walkTo([24,33]);
    await walk.act('party',{site:'bowls',party});
    await meetFen(name,walk,party);
    await walk.visit('to-floodbell-road');
    const animals=walk.current.wildVisit!;
    assert.equal(animals.templates?.length,5);
    animals.templates!.forEach((id,slot)=>assert.ok(id.startsWith(animals.rareSlots!.includes(slot)?'rare-':'standard-')));
    await walk.act('state');
    assert.deepEqual(walk.current.wildVisit,animals);
    await travel('field-note');
    assert.deepEqual(walk.current.wildVisit,animals);
    assert.equal((await walk.stroll(siteOf('floodbell-road','stop-2').tile))?.id,'stop-2');
    await fight('stop-2','floodbell-handler');
    const promised=walk.current.lastResult!.levels.map(row=>row.upcoming);
    assert.ok(promised.every(art=>art?.level===5));
    await travel('to-floodbell-town');
    await assert.rejects(walk.visit('to-lanternwood-road'),/Bell seal/);
    await walk.visit('to-floodbell-rest');
    await walk.visit('healer');
    await walk.visit('to-floodbell-town');
    await walk.visit('to-floodbell-shrine');
    await finishScene('floodbell-entry');
    await walk.walkTo([8,12]);
    await fight('lower','floodbell-acolyte-a');
    // The two trainers between the bridge and Lowbank bring the promised arts early.
    const gained=results.slice(-3,-1);
    assert.deepEqual(gained.map(bout=>bout.encounterId),['maud','rafe'].map(id=>'floodbell-road-'+id));
    const byName=(arts:typeof promised)=>arts.map(art=>art!.name).sort();
    assert.deepEqual(byName(gained.flatMap(bout=>bout.levels.flatMap(row=>row.learned??[]))),byName(promised));
    assert.ok(walk.current.lastResult!.levels.every(row=>row.from===5 && row.to>=7 && row.name));
    await walk.walkTo([8,9]);
    await fight('upper','floodbell-acolyte-b');
    await walk.visit('keeper');
    await finishScene('floodbell-challenge');
    const loss = await fight('keeper','floodbell-keeper',true);
    assert.deepEqual(walk.current.position,{area:'floodbell-rest',x:4,y:5});
    assert.deepEqual(walk.current.members.map(p=>p.level),[10,10,10,10]);
    assert.deepEqual(walk.current.notes,['floodbell']);
    await walk.act('ack-result',{sessionId:loss});
    assert.equal((await walk.act('state')).lastKeeperDefeat, 'floodbell-keeper');
    await walk.visit('to-floodbell-town');
    await walk.visit('to-floodbell-shrine');
    await walk.walkTo([8,5]);
    await fight('keeper','floodbell-keeper');
    assert.equal(walk.current.lastKeeperDefeat, undefined);
    await finishScene('floodbell-restored');
    await walk.visit('to-floodbell-town');
    await walk.visit('job');
    await walk.visit('job-1');
    await walk.visit('to-lanternwood-road');
    await finishScene('ferry');
    assert.deepEqual(walk.current.position,{area:'lanternwood-road',...tileOf(siteOf('lanternwood-road','to-floodbell-town'))});
    await walk.visit('to-floodbell-town');
    assert.deepEqual(walk.current.position,{area:'floodbell-town',x:80,y:62});
    assert.deepEqual(walk.current.seenJobs,['floodbell-town']);
    assert.deepEqual([...walk.current.cleared].sort(),[...new Set(results.map(bout=>bout.encounterId))].sort());
    assert.equal(walk.current.cleared.length,8,'four trainers on the road and four bouts for the bell');
});

test('a retained v9 fight resumes without a browser breadcrumb and settles once before the six seals begin',async()=>{
    const name='pactcutover',id='retained-court',character={name,level:50};
    const progressKey='first-pact:'+name;
    await kv.set(progressKey,{...createFirstPactProgress(),version:9,mainStep:'challenge-court-menagerie'});
    await kv.set('sd-fp:'+name+':'+id,{encounterId:'court-menagerie'});
    const key='pet:showdown:'+name+':'+id;
    const session={sessionId:id,bindingKind:'first-pact',player:[],finished:false};
    await kv.set(key,session);
    assert.equal(await world.previousCourtBattle(name),id);
    await kv.set(key,{...session,finished:true,outcome:'win'});
    assert.equal(await world.previousCourtBattle(name),undefined);
    const settled=await kv.get<ReturnType<typeof createFirstPactProgress>>(progressKey);
    assert.equal(settled?.mainStep,'recover-withheld-record');
    assert.equal(await world.previousCourtBattle(name),undefined);
    assert.equal((await kv.get<typeof settled>(progressKey))?.courtStanding,settled.courtStanding);
    const arrived=await world.actJourney(name,character,{action:'journey-enter'});
    assert.deepEqual(arrived.journey?.cleared,[]);
    assert.deepEqual(arrived.journey?.position,newJourney().position);
    assert.equal(arrived.journey?.veteran,false);
});

test('a veteran visits the tournament lobby without skipping the opening or unlocking any road',async()=>{
    const name='pactveteran',character={name,level:50,serverTitles:['Pactbound']};
    const enter=(await world.actJourney(name,character,{action:'journey-enter'})).journey!;
    assert.equal(enter.veteran,true);
    const visit=(await world.actJourney(name,character,{action:'journey-visit-lobby',revision:enter.revision})).journey!;
    assert.equal(visit.position.area,'tournament-lobby');
    assert.equal(visit.scene,null);
    assert.deepEqual((await world.recoverJourney(name)).journey,visit);
    assert.equal(journeyArea(visit.position.area)?.sites.some(s=>!!s.target),false);
    await assert.rejects(world.actJourney(name,character,{action:'journey-refuge',revision:visit.revision}),/lobby threshold/);
    await kv.set('save:'+name,{character,_saveVersion:1});
    const party=JOURNEY_LOANS.map(id=>'loan:'+id).reverse();
    const replay={encounterId:'floodbell-keeper',replayMode:'hard',petIds:party,revision:visit.revision};
    await assert.rejects(battle.beginJourneyFight(name,replay,3600),/registrar/);
    const counter=(await world.actJourney(name,character,{action:'journey-walk',revision:visit.revision,tiles:[[6,7],[6,6],[6,5],[6,4]]})).journey!;
    const fight=await battle.beginJourneyFight(name,{...replay,revision:counter.revision},3600);
    assert.deepEqual(fight.player.map(p=>p.id),party);
    assert.deepEqual(fight.player.map(p=>p.level),[100,100,100,100]);
    const after=(await battle.settleJourneyFight(name,{...fight,finished:true,outcome:'loss'})).journey!;
    assert.deepEqual(after.position,counter.position);
    assert.deepEqual(after.party,[]);
    assert.deepEqual(after.members,[]);
    const next=(await world.actJourney(name,character,{action:'journey-resume-road',revision:after.revision})).journey!;
    assert.deepEqual(next.position,enter.position);
    assert.deepEqual(next.scene,enter.scene);
    assert.deepEqual(next.cleared,[]);
    assert.equal(next.lobbyReturn,undefined);
    await assert.rejects(world.actJourney(name,character,{action:'journey-resume-road',revision:visit.revision}),/updated/);
});

test('city and town instructors enroll nearby visitors at their usual posts and keep the same seal requirement as the yard',async()=>{
    const {readSoloPveSession}=await import('../solo-pve/_store.js');
    for(const [area,host,keeper] of [['embervault-town','witness','embervault-keeper'],['skyweir-town','witness','skyweir-keeper'],['tournament','desk','']]){
        const name='drillvisitor'+area.split('-')[0],a=journeyArea(area)!;
        const resident=a.sites.find(s=>s.id===host)!,[x,y]=resident.approach!;
        const character={name,level:50,hp:3000,maxHp:3000,chakra:400,maxChakra:400,stamina:400,maxStamina:400,pets:[]};
        const j={...newJourney(),scene:null,position:{area,x,y}};
        const persist=()=>kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        const enroll=(site:string)=>world.actJourney(name,character,{action:'journey-drill',site,revision:j.revision});
        await kv.set('save:'+name,{_saveVersion:1,character});await persist();
        if(keeper){
            await assert.rejects(enroll(host),/field instructor/);
            j.cleared.push(keeper);await persist();
        }
        await assert.rejects(enroll('drill'),/Walk up/);
        await assert.rejects(enroll('unknown'),/Walk up/);
        const first=await enroll(host),id=first.journey!.drill!.sessionId;
        assert.equal((await enroll(host)).journey!.drill!.sessionId,id);
        assert.equal((await readSoloPveSession(id))?.encounter.sourceId,area);
    }
});

test('Kes offers an optional shinobi drill, summons on her turn, and a refreshed result never advances a shrine',async()=>{
    const name='pactfieldkes',area='floodbell-town',start=newJourney();
    const site=journeyArea(area)!.sites.find(s=>s.kind==='drill')!;
    const character={name,level:50,hp:3000,maxHp:3000,chakra:400,maxChakra:400,stamina:400,maxStamina:400,pets:[]};
    const rested='loan:'+JOURNEY_LOANS[0];
    const drillState={...start,scene:null,position:{area,x:site.tile[0],y:site.tile[1]},cleared:['lanternwood-keeper'],
        members:[{key:rested,level:5}],health:{[rested]:300}};
    await kv.set('save:'+name,{_saveVersion:1,character});
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:drillState});
    const enroll=()=>world.actJourney(name,character,{action:'journey-drill',revision:0});
    const [enrolled,repeated]=await Promise.all([enroll(),enroll()]);
    const id=enrolled.journey?.drill?.sessionId;
    assert(id);
    assert.equal(repeated.journey?.drill?.sessionId,id);
    const {readSoloPveSession}=await import('../solo-pve/_store.js');
    const {executeSoloPveAction}=await import('../solo-pve/_action-service.js');
    assert.equal((await readSoloPveSession(id))?.encounter.metadata?.summonCue,'opening');
    const opening=(await readSoloPveSession(id))!;
    assert.equal((await world.recoverJourney(name)).journey?.drill?.sessionId,id);
    const command={sessionId:id,ownerSlug:name,expectedVersion:1,moveToken:'drill-wait-1',action:{type:'wait' as const}};
    const fought=await executeSoloPveAction(command);
    assert.equal(fought.status,200,fought.body.error??"field drill response");
    assert(fought.body.session?.enemyCompanion);
    assert(fought.body.session.events.some(e=>e.action==='summon'&&e.actor==='enemy'));
    const {applySoloPveAction,runSoloPveAiUntilPlayer}=await import('../solo-pve/_engine.js');
    const {FIRST_PACT_DRILLS}=await import('../../shared/first-pact-drills.js');
    for(const [district,definition] of Object.entries(FIRST_PACT_DRILLS)){
        assert(journeyArea(district)?.sites.some(s=>s.kind==='drill'),district);
        for(const triggered of [false,true]){
            const s=structuredClone(opening);
            s.activeSide='enemy';s.ap.enemy=100;s.encounter.metadata={summonCue:definition.cue};
            if(triggered){
                if(definition.cue==='exchange')s.round=2;
                if(definition.cue==='answer')s.companion=structuredClone(fought.body.session.enemyCompanion);
                if(definition.cue==='wounded')s.enemy.hp=Math.floor(s.enemy.maxHp/2);
            }
            runSoloPveAiUntilPlayer(s);
            assert.equal(s.events.some(e=>e.actor==='enemy'&&e.action==='summon'),triggered||definition.cue==='opening',district);
        }
    }
    const sparring=structuredClone(fought.body.session);
    sparring.player.pos=12;sparring.enemyCompanion!.pos=13;sparring.enemy.pos=87;
    sparring.ap.player=100;sparring.activeSide='player';sparring.actionsThisTurn=0;
    const struck=applySoloPveAction(sparring,{type:'basicAttack',target:'enemyCompanion'});
    assert(struck.applied,struck.reason??"companion strike");
    assert.equal(struck.session.enemy.hp,sparring.enemy.hp);
    assert((struck.session.enemyCompanion?.hp??0)<sparring.enemyCompanion!.hp);
    assert(struck.event && 'target' in struck.event);
    assert.equal(struck.event.target,'enemyCompanion');
    await assert.rejects(world.actJourney(name,character,{action:'journey-refuge',revision:enrolled.journey!.revision}),/current battle/);
    const ended=await executeSoloPveAction({...command,expectedVersion:fought.body.session.version,moveToken:'drill-abandon-2',action:{type:'abandon'}});
    assert.equal(ended.status,200,ended.body.error??"field drill result");
    const {recordTerminalDrill}=await import('./_journey-drill.js');
    await recordTerminalDrill(ended.body.session!);
    const stored=await kv.get<FirstPactProgress>('first-pact:'+name);
    assert.equal(stored?.journey?.drillResult?.sessionId,id);
    await recordTerminalDrill(ended.body.session!);
    const recovered=(await world.recoverJourney(name)).journey!;
    assert.equal(recovered.revision,stored?.journey?.revision);
    assert.equal(recovered.drill,undefined);
    assert.equal(recovered.drillResult?.sessionId,id);
    assert.deepEqual(recovered.position,recovered.refuge);
    assert.equal(recovered.health,undefined,'a lost drill wakes at the refuge, restored');
    assert.deepEqual(recovered.cleared,drillState.cleared);
    assert.deepEqual((await world.recoverJourney(name)).journey,recovered);
    const acknowledged=await world.actJourney(name,character,{action:'journey-ack-result',sessionId:id,revision:recovered.revision});
    assert.equal(acknowledged.journey?.drillResult,undefined);
    assert.deepEqual((await world.recoverJourney(name)).journey,acknowledged.journey);
});

test('a field knockout goes through hospital checkout and restores the saved refuge once',async()=>{
    const name='pactfieldpatient',area='floodbell-town',start=newJourney();
    const site=journeyArea(area)!.sites.find(s=>s.kind==='drill')!;
    const character={name,level:50,hp:1,maxHp:30,chakra:30,maxChakra:30,stamina:30,maxStamina:30,ryo:10000,pets:[],pvpShieldUntil:100};
    const refuge={area:'floodbell-rest',x:4,y:5};
    await kv.set('save:'+name,{_saveVersion:1,character});
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:{...start,refuge,scene:null,
        position:{area,x:site.tile[0],y:site.tile[1]},cleared:['lanternwood-keeper']}});
    const enrolled=await world.actJourney(name,character,{action:'journey-drill',revision:0});
    const sessionId=enrolled.journey!.drill!.sessionId;
    const {executeSoloPveAction}=await import('../solo-pve/_action-service.js');
    let version=1,terminal=false;
    for(let n=0;n<24&&!terminal;n++){
        const action=await executeSoloPveAction({ownerSlug:name,sessionId,expectedVersion:version,moveToken:'patient-wait-'+n,action:{type:'wait'}});
        assert.equal(action.status,200);
        const s=action.body.session!;
        version=s.version;terminal=s.status==='done';
        if(terminal)assert.equal(s.outcome,'loss');
    }
    assert(terminal,'The instructor must reach the waiting player.');
    const recovered=(await world.recoverJourney(name)).journey!;
    const save=async()=>(await kv.get<{character:Record<string,unknown>}>('save:'+name))!.character;
    const patient=await save();
    assert.equal(patient.hospitalized,true);
    assert.equal(Number(patient.hospitalizedUntil)-Number(patient.hospitalizedAt),60_000);
    assert.equal(patient.pvpShieldUntil,character.pvpShieldUntil);
    assert.deepEqual(patient.firstPactHospitalReturn,{sessionId,admittedAt:patient.hospitalizedAt});
    await assert.rejects(world.actJourney(name,patient,{action:'journey-refuge',revision:recovered.revision}),/hospital/);
    await assert.rejects(battle.beginJourneyFight(name,{revision:recovered.revision},60),/hospital/);
    const {issuePlayerToken}=await import('../_auth.js');
    const {default:heal}=await import('../player/heal.js');
    let status=0;
    const response={setHeader(){},status(code:number){status=code;return this;},json(){},end(){}};
    const discharge=heal as unknown as (req:never,res:never)=>Promise<unknown>;
    await discharge({method:'POST',headers:{'x-player-token':issuePlayerToken(name)},socket:{remoteAddress:'127.0.0.1'},
        body:{targetName:name,paySkip:true,hospitalizedAt:patient.hospitalizedAt}} as never,response as never);
    assert.equal(status,200);
    const released=await save();
    assert.equal(released.hospitalized,false);assert.equal(released.hp,character.maxHp);
    assert.equal(released.pvpShieldUntil,patient.pvpShieldUntil);
    const returned=(await world.actJourney(name,released,{action:'journey-state'})).journey!;
    assert.equal(returned.returnedFromHospital,sessionId);assert.deepEqual(returned.position,refuge);
    assert.deepEqual((await world.actJourney(name,released,{action:'journey-state'})).journey,returned);
});

test('the packet waits for the Chain seal and returns a reconnected traveler to their boarding pier',async()=>{
    const name='packetpassenger',character={name,level:50,pets:[]},key='first-pact:'+name;
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const start={...newJourney(),scene:null,party,cleared:JOURNEY_ROADS.slice(0,4).map(r=>r.id+'-keeper'),
        position:{area:'saltwake-road',...tileOf(siteOf('saltwake-road','stop-4'))}};
    await kv.set('save:'+name,{character});
    await kv.set(key,{...createFirstPactProgress(),journey:start});
    const waiting=journeyWalker(name,start);
    await waiting.walkTo(siteOf('saltwake-road','to-floodbell-town').tile);
    await assert.rejects(waiting.act('interact',{site:'to-floodbell-town'}),/chalked a line/);
    const sealed={...waiting.current,cleared:[...start.cleared,'saltwake-keeper']};
    await kv.set(key,{...createFirstPactProgress(),journey:sealed});
    const voyage=journeyWalker(name,sealed);
    await voyage.act('interact',{site:'to-floodbell-town'});
    const again=(await world.actJourney(name,character,{action:'journey-state'})).journey!;
    assert.deepEqual(again.position,{area:'floodbell-town',x:68,y:60});
    const homeward=journeyWalker(name,again);
    await homeward.act('interact',{site:'to-saltwake-road'});
    assert.deepEqual(homeward.current.position,waiting.current.position);
    assert.deepEqual(homeward.current.party,party);
    assert.deepEqual(homeward.current.cleared,sealed.cleared);
});

test('every trainer on a road stops queued movement, waits through reconnect and opens their own battle',async()=>{
    for(const {id:district} of JOURNEY_ROADS)for(const post of journeyArea(district+'-road')!.sites.filter(s=>s.watch&&s.encounter?.startsWith(district))){
        const area=journeyArea(district+'-road')!,name=district+post.id.replace(/\W/g,''),party=JOURNEY_LOANS.map(id=>'loan:'+id);
        const mask=journeyWalkMask(area,false);
        const character={name,level:50,pets:[]};
        // Fen waits by the road until he has had his bout. After the shrine has opened he is up at the lookout.
        const start={...newJourney(),scene:null,scenes:post.id==='fen-road'?['doorstep']:['doorstep',district+'-entry'],party,members:party.map(key=>({key,level:65})),
            cleared:[...JOURNEY_ROADS.slice(0,area.district).map(r=>r.id+'-keeper'),
                ...[district+'-handler',...roadsideBouts(district)].filter(id=>id!==post.encounter)],position:{area:area.id,x:0,y:0}};
        // Step into the lane from any open tile outside it, with one extra step already queued.
        const lane=journeyEncounterTiles(area,start,post);
        const inLane=(p:Tile)=>lane.some(q=>journeyDistance(p,q)===0);
        const next=([x,y]:Tile)=>([[x+1,y],[x-1,y],[x,y+1],[x,y-1]] as Tile[]).filter(([i,j])=>
            i>=0&&j>=0&&i<area.width&&j<area.height&&mask[j*area.width+i]===1);
        const [halt,outside]=lane.flatMap(p=>next(p).filter(q=>!inLane(q)&&journeyStepAllowed(area,q,p)&&journeyStepAllowed(area,p,q)).map(q=>[p,q]))[0]??[];
        assert.ok(halt&&outside,area.id+' '+post.name);
        const onward=next(halt).find(p=>journeyDistance(p,outside)>0&&journeyStepAllowed(area,halt,p))??outside;
        [start.position.x,start.position.y]=outside;
        await kv.set('save:'+name,{character});
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
        const walk=journeyWalker(name,start);
        await walk.act('walk',{tiles:[halt,onward]});
        assert.deepEqual([walk.current.position.x,walk.current.position.y],halt);
        const resumed=(await world.actJourney(name,character,{action:'journey-state'})).journey!;
        assert.deepEqual(resumed.position,walk.current.position);
        await assert.rejects(walk.act('walk',{tiles:[outside]}),/handler is waiting/);
        const fight=await battle.beginJourneyFight(name,{site:post.id,encounterId:post.encounter,petIds:party,revision:resumed.revision},Date.now());
        assert.equal(fight.journeyEncounterId,post.encounter);
    }
});

test('authenticated journey actions preserve footsteps, forced encounter, a short owned party and defeat recovery',async()=>{
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const name='pactwalktest',character={name,level:50,pets:[createOwnedPet('standard-0',{origin:'wild',instanceId:'walker'})]};
    await kv.set('save:'+name,{character,_saveVersion:1});
    let now=Date.now(),j=(await world.actJourney(name,character,{action:'journey-enter'},now)).journey!;
    async function act(action:string,body:Record<string,unknown>={}){
        now+=4000;
        j=(await world.actJourney(name,character,{action:'journey-'+action,revision:j.revision,...body},now)).journey!;
    }
    await act('page',{scene:'wake',page:0,skip:true});
    const early=journeyWalker(name,j,character);
    await early.visit('to-home-bank');
    await early.act('page',{scene:'doorstep',page:0,skip:true});
    await early.walkTo([24,32]);
    j=early.current;now=Math.max(now,j.travelCreditAt);
    const party=['owned:walker'];
    await assert.rejects(act('party',{site:'bowls',party:[...party,'loan:rare-24']}),/unavailable/);
    await act('party',{site:'bowls',party});
    const friendly=journeyWalker(name,j,character);
    await meetFen(name,friendly,party);
    await friendly.visit('to-floodbell-road');
    const {tile}=siteOf('floodbell-road','stop-2');
    // The first trainer on the road stops the party on the way to the bridge.
    const first=(await friendly.stroll(tile))!;
    assert.equal(first.encounter,roadsideBouts('floodbell').find(id=>id.endsWith('linnet')));
    const bout=await battle.beginJourneyFight(name,{site:first.id,encounterId:first.encounter,petIds:party,revision:friendly.current.revision},3600);
    bout.finished=true;bout.outcome='win';
    await battle.settleJourneyFight(name,bout);
    await friendly.act('state');
    assert.equal((await friendly.stroll(tile))?.id,'stop-2');
    j=friendly.current;now=Math.max(now,j.travelCreditAt);
    const {x,y}=beforeTovin(5);
    await assert.rejects(act('walk',{tiles:[[x,y]]}),/handler/);
    const body={site:'stop-2',encounterId:'floodbell-handler',petIds:[...party].reverse(),revision:j.revision};
    const fight=await battle.beginJourneyFight(name,body,3600);
    assert.equal(fight.journeyEncounterId,body.encounterId);
    assert.deepEqual(fight.player.map(p=>p.level),j.members.map(m=>m.level));
    assert.deepEqual(fight.player.map(p=>p.id),body.petIds);
    assert.equal(fight.enemy.length,journeyOpponentCount(journeyEncounter('floodbell-handler')!,party.length));
    assert.equal((await battle.beginJourneyFight(name,body,3600)).sessionId,fight.sessionId);
    assert.equal((await world.recoverJourney(name)).journey?.fight?.sessionId,fight.sessionId);
    await kv.set('pet:showdown:'+name+':'+fight.sessionId,{...fight,finished:true,outcome:'loss'});
    const recovered=(await world.recoverJourney(name)).journey!;
    assert.deepEqual(recovered.position,recovered.refuge);assert.equal(recovered.fight,null);
    assert.equal((await world.recoverJourney(name)).journey?.revision,recovered.revision);
});

test('two occupied road tiles share travelers and interiors isolate them immediately',()=>{
    const road=journeyArea('floodbell-road')!,base={...newJourney(),scene:null,position:beforeTovin(5)};
    const equipped={assetId:'a'.repeat(32),version:'b'.repeat(64)};
    presence.visitJourney('pactalice','one',base,1000,{avatarImage:'/starter-avatar-two.webp',playerModel:equipped});
    const roster=presence.visitJourney('pactben','two',{...base,position:beforeTovin(6)},1000);
    assert.deepEqual(roster.travelers.map(p=>p.name),['pactalice']);
    assert.equal(roster.travelers[0].starterWorldModel,'starter-two');
    assert.deepEqual(roster.travelers[0].playerModel,equipped);
    assert.equal(presence.journeyChallengeLocation('pactalice','pactben',1100),'allowed');
    const inside={...base,revision:1,position:{area:'floodbell-rest',x:4,y:7}};
    assert.equal(presence.visitJourney('pactben','two',inside,1200).travelers.length,0);
    assert.equal(presence.visitJourney('pactalice','one',base,1200).travelers.length,0);
    assert.match(presence.journeyChallengeLocation('pactalice','pactben',1200)!,/same First Pact road/);
    presence.leaveJourney('pactben','two',1200);presence.leaveJourney('pactalice','one',1200);
    assert.equal(presence.journeyChallengeLocation('pactalice','pactben',1200),null);
});

test('world arrival takes precedence over a hidden journey tab until the traveler re-enters',async()=>{
    const {onlineStore}=await import('../_realtime/online-store.js');
    const player='worldreturner', rival='worldneighbor';
    const road={...newJourney(),scene:null,position:ROADSIDE};
    presence.visitJourney(player,'hidden',road,Date.now()-2000);
    const now=onlineStore.upsert({name:player,sector:1,character:{name:player}}).lastSeenAt;
    presence.heartbeatJourney(player,'hidden',road,now+100,{});
    assert.equal(presence.journeyChallengeLocation(player,rival,now+100),null);
    presence.visitJourney(player,'foreground',road,now+200);
    presence.visitJourney(rival,'other',road,now+200);
    const {isAccountOnlyPresence,presenceForTransport}=await import('../../shared/account-presence.js');
    assert.equal(isAccountOnlyPresence({sector:1,journeyTab:'foreground'}),false);
    assert.equal(isAccountOnlyPresence({sector:1,accountOnly:true}),false);
    const shellBeat=onlineStore.upsert({name:player,sector:1,character:{name:player},
        accountOnly:isAccountOnlyPresence(presenceForTransport({journeyTab:'foreground',sector:1}))});
    assert.equal(shellBeat.lastWorldSeenAt,now);
    assert.equal(presence.journeyChallengeLocation(player,rival,now+300),'allowed');
    presence.heartbeatJourney(player,'hidden',road,now+44000,{});
    assert.equal(presence.journeyChallengeLocation(player,rival,now+46000),null);
});

test('journey saves survive later progress envelope versions', async()=>{
    const {normalizeFirstPactProgress,FIRST_PACT_PROGRESS_VERSION}=await import('../../shared/first-pact-contract.js');
    const journey={...newJourney(),revision:27,cleared:['floodbell-handler']};
    const original={...createFirstPactProgress(),journey};
    for(const version of [10,FIRST_PACT_PROGRESS_VERSION+1]){
        const read=normalizeFirstPactProgress({...original,version});
        assert.deepEqual(normalizeFirstPactProgress(read).journey,journey);
    }
    assert.equal(normalizeFirstPactProgress({...original,version:9}).journey,undefined);
});

test('changing the party keeps earned levels for owned and finalist pets and drops departed pets',async()=>{
    const {storePetInSanctuary,removePetFromSanctuary}=await import('../pet/_sanctuary.js');
    const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
    const player='partyarchive';
    const pet={...canonicalPetTemplate('rare-10'),id:'active',templateId:'rare-10'};
    const character={name:player,level:50,pets:[pet]};
    const keys=['owned:active','owned:resting','owned:former','owned:finalist'];
    const journey={...newJourney(),members:keys.map(key=>({key,level:37})),finalists:['owned:finalist']};
    await storePetInSanctuary(player,{...pet,id:'resting'},'roster');
    const change=(j:JourneyProgress)=>choosePlayerJourneyParty(player,j,['owned:active'],character);
    const next=await change(journey);
    assert.deepEqual(next.members,journey.members.filter(m=>m.key!=='owned:former'));
    assert.deepEqual((await change(next)).members,next.members);
    await removePetFromSanctuary(player,'resting');
    assert.deepEqual((await change(next)).members,next.members.filter(m=>m.key!=='owned:resting'));
});

test('each road retains its roster and spent slots until UTC midnight across area changes',async()=>{
    const {WILD_SLOTS}=await import('../../shared/first-pact-meadows.js');
    const {updateFirstPactProgress}=await import('./_state.js');
    const player='dailyroadvisitor', noon=Date.UTC(2026,9,22,13);
    const move=(area:string,now:number)=>updateFirstPactProgress(player,p=>({...p,journey:{
        ...(p.journey??newJourney()),scene:null,position:{...ROADSIDE,area}
    }}),now);
    const first=(await move('floodbell-road',noon)).journey!.wildVisit!;
    assert.equal(first.templates?.length,WILD_SLOTS);
    assert.equal(first.levels?.length,WILD_SLOTS);
    await updateFirstPactProgress(player,p=>({...p,journey:{...p.journey!,wildVisit:{...first,slots:{0:'spent-token'}}}}),noon+1);
    const second=(await move('reedglass-road',noon+2)).journey!.wildVisit!;
    await move('floodbell-rest',noon+3);
    const again=(await move('floodbell-road',noon+4)).journey!.wildVisit!;
    assert.deepEqual(again,{...first,enteredAt:noon+4,slots:{0:'spent-token'}});
    assert.deepEqual((await move('reedglass-road',noon+5)).journey!.wildVisit,{...second,enteredAt:noon+5});
    const nextDay=(await move('floodbell-road',noon+86400000)).journey!;
    assert.deepEqual(nextDay.wildVisit!.slots,{});
    assert.deepEqual(Object.keys(nextDay.meadowDay!.areas),['floodbell-road']);
});

test('an older habitat roll keeps its rare animal and spent slot when the player reconnects',async()=>{
    const {meadowSlot}=await import('../../shared/first-pact-meadows.js');
    const area='reedglass-road', player='oldriverbank', now=Date.now();
    const wildVisit={enteredAt:now-12000,slots:{1:'claimed-token'},rareSlots:[1]};
    const legacy={...newJourney(),revision:7,scene:null,position:{area,...tileOf(siteOf(area,'stop-0'))},wildVisit};
    await kv.set('first-pact:'+player,{...createFirstPactProgress(),journey:legacy});
    const recovered=(await world.actJourney(player,{},{action:'journey-state'},now)).journey!;
    assert.equal(recovered.revision,legacy.revision);
    assert.equal(recovered.wildVisit?.enteredAt,wildVisit.enteredAt);
    assert.deepEqual(recovered.wildVisit?.slots,wildVisit.slots);
    assert.equal(recovered.wildVisit?.templates?.[1],meadowSlot(area,1,[1])!.template);
    assert.equal(recovered.wildVisit?.templates?.[0],meadowSlot(area,0,[])!.template);
    // It was rolled before animals carried a level, so each one stands at the middle of its ground.
    assert.equal(recovered.wildVisit?.levels,undefined);
    const {wildBand,wildSlotLevel}=await import('../../shared/first-pact-wild-levels.js');
    const levels=Array.from({length:5},(_,slot)=>wildSlotLevel(area,slot,recovered.wildVisit));
    levels.forEach((level,slot)=>{const [lo,hi]=wildBand(area,slot)!;assert.ok(level!>=lo&&level!<=hi,String(slot));});
    const again=(await world.actJourney(player,{},{action:'journey-state'},now+1000)).journey!;
    assert.deepEqual(levels,levels.map((_,slot)=>wildSlotLevel(area,slot,again.wildVisit)));
    const tomorrow=(await world.actJourney(player,{},{action:'journey-state'},now+86400000)).journey!;
    assert.equal(tomorrow.revision,8);
    assert.deepEqual(tomorrow.wildVisit?.slots,{});
    assert.equal(tomorrow.wildVisit?.levels?.length,5);
});

test('a pending binding blocks a handler fight and a refuge save releases its orphaned encounter',async()=>{
    const {readActivePetEncounter}=await import('../pet/_active-encounter.js');
    const {petEncounterActiveKey,petEncounterRequestKey}=await import('../pet/_encounter-pointer.js');
    const player='refugevisitor', token='aaaabbbbccccdddd', requestId='refugerequest';
    const active={playerName:player,token,requestId,outcome:'hit',journeyArea:'floodbell-road',sector:0,mintedAt:Date.now(),pet:{id:'standard-0'}};
    const j={...newJourney(),scene:null,position:ROADSIDE,wildVisit:{enteredAt:Date.now(),slots:{0:token}}};
    const progress={...createFirstPactProgress(),journey:j};
    const pointerKey=petEncounterActiveKey(player), receiptKey=petEncounterRequestKey(player,requestId);
    const proofKey='pet-encounter:'+player+':'+token;
    await kv.set('first-pact:'+player,progress);
    await kv.set(pointerKey,active);
    await kv.set(receiptKey,{...active,version:1});
    await kv.set(proofKey,{token});
    await assert.rejects(battle.beginJourneyFight(player,{revision:j.revision},60),/Finish the wild encounter/);
    assert.deepEqual(await readActivePetEncounter(player),active);
    const discharge={lastDischargeAt:123,firstPactHospitalReturn:{sessionId:'drill',admittedAt:100,dischargedAt:123}};
    const resumed=(await world.actJourney(player,discharge,{action:'journey-state'})).journey!;
    assert.deepEqual(resumed.position,j.position);
    assert.equal(resumed.returnedFromHospital,undefined);
    assert.deepEqual(await readActivePetEncounter(player),active);
    await kv.del(pointerKey);
    const returned=(await world.actJourney(player,discharge,{action:'journey-state'})).journey!;
    assert.equal(returned.returnedFromHospital,'drill');
    assert.deepEqual(returned.position,j.refuge);
    await kv.set(pointerKey,active);
    await kv.set('first-pact:'+player,{...progress,journey:{...j,position:j.refuge,wildVisit:{enteredAt:Date.now(),slots:{}}}});
    assert.equal(await readActivePetEncounter(player),null);
    assert.equal(await kv.get(pointerKey),null);
    assert.equal(await kv.get(proofKey),null);
    assert.equal((await kv.get<{resolution:string}>(receiptKey))?.resolution,'expired');
    await kv.set(pointerKey,{...active,journeyArea:undefined,sector:1});
    assert.equal((await readActivePetEncounter(player))?.token,token);
});

for(const size of [1,2])test('a road spar accepts an owned party of '+size,async()=>{
    const {inviteOnRoad,answerRoadInvite}=await import('./_journey-spar.js');
    const {tacticsRoomKey,lockTacticsLeads}=await import('../_pet-tactics/session.js');
    const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
    const names=['smallwest'+size,'smalleast'+size];
    const pets=JOURNEY_LOANS.slice(0,size).map((species,i)=>({...canonicalPetTemplate(species),id:'travel'+i,templateId:species}));
    const party=pets.map(p=>'owned:'+p.id);
    for(const [i,name] of names.entries()){
        const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),position:beforeTovin(6-i)};
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        await kv.set('save:'+name,{character:{name,level:50,pets},_saveVersion:1});
        presence.visitJourney(name,'road',j);
    }
    await inviteOnRoad(names[0],names[1]);
    await answerRoadInvite(names[1],names[0],true);
    const first=(await world.recoverJourney(names[0])).journey!;
    const room=await kv.get<import('../_pet-tactics/session.js').TacticsSession>(tacticsRoomKey(first.spar!.room));
    assert(room);
    for(const seat of ['a','b'] as const)lockTacticsLeads(room,seat,pets.map((_,i)=>i),Date.now());
    assert.equal(room.phase,'planning');
    for(const team of [room.arena!.player,room.arena!.enemy]){
        assert.equal(team.length,size);
        assert.equal(team.filter(p=>!p.benched).length,size);
    }
});

test('the winning four carry their capped stat growth and deferred training through duplicate settlement',async()=>{
    const {gainServerPetXp}=await import('../pet/_progress.js');
    const pet={id:'first',name:'First',level:21,maxLevel:100,xp:135,hp:60,attack:12,defense:10,speed:9};
    const capped={...pet,id:'near-cap',level:97},untouched={...pet,id:'outside'};
    const proof={proof:'final-1',finalists:['owned:first','owned:near-cap','owned:away','loan:rare-24']};
    const paid=training.settleJourneyTraining({pets:[pet,capped,untouched]},proof);
    const pets=paid.pets as Record<string,unknown>[];
    assert.deepEqual(pets[0],gainServerPetXp(pet,50*10*(31+21-1)));
    assert.equal(pets[0].level,31);assert.equal(pets[1].level,100);assert.deepEqual(pets[2],untouched);
    const grant=paid.firstPactJourneyTraining as import('../../shared/first-pact-journey.js').JourneyTrainingGrant;
    assert.deepEqual(grant.receipts.map(({from,to,points})=>({from,to,points})),
        [training.journeyTrainingPreview(pet),training.journeyTrainingPreview(capped)]);
    assert.deepEqual(training.journeyTrainingPreview({...pet,level:97,maxLevel:98}),{from:97,to:98,points:3});
    assert.deepEqual(training.journeyTrainingPreview({...pet,level:100}),{from:100,to:100,points:0});
    assert.equal(training.settleJourneyTraining(paid,proof),paid);
    const returned=training.settleJourneyTraining({...paid,pets:[...pets,{...pet,id:'away'}]});
    assert.equal((returned.pets as typeof pets)[3].level,31);
    assert.equal(training.settleJourneyTraining(returned,proof),returned);
    const loans=training.settleJourneyTraining({pets:[]},{proof:'loans',finalists:JOURNEY_LOANS.map(s=>'loan:'+s)});
    assert.deepEqual(loans.firstPactJourneyTraining,{proof:'loans',owed:[],receipts:[]});
});

test('a saved handler stop takes priority over a road spar even before the roster catches up',async()=>{
    const {inviteOnRoad,answerRoadInvite,roadInvitation}=await import('./_journey-spar.js');
    const [walker,friend]=['bridgevisitor','bridgefriend'];
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:1})),
        position:beforeTovin(5)};
    for(const name of [walker,friend]){
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
        presence.visitJourney(name,'road',j);
    }
    await inviteOnRoad(friend,walker);
    const traveler=journeyWalker(walker,j);
    const at=(paces:number)=>{const {x,y}=beforeTovin(paces);return [x,y];};
    const halt=await traveler.act('walk',{tiles:[at(4),at(3),at(2)]});
    assert.deepEqual(halt.position,beforeTovin(4));
    assert.deepEqual((await world.recoverJourney(walker)).journey!.position,halt.position);
    await assert.rejects(inviteOnRoad(walker,friend),/ready companions/);
    await assert.rejects(answerRoadInvite(walker,friend,true),/moved or changed/);
    presence.visitJourney(walker,'road',halt);
    const roster=presence.visitJourney(friend,'road',j);
    assert.equal(roster.travelers.find(t=>t.name===walker)?.busy,true);
    assert.equal(await roadInvitation(walker),null);
    await assert.rejects(traveler.act('walk',{tiles:[at(5)]}),/handler is waiting/);
    assert.deepEqual((await traveler.act('refuge')).position,j.refuge);
    assert.deepEqual(traveler.current.cleared,[]);
    presence.leaveJourney(walker,'road');presence.leaveJourney(friend,'road');
});

test('a road spar seals two loan squads into a real two-seat room and moves only the losing traveler',async()=>{
    const {inviteOnRoad,answerRoadInvite,roadInvitation}=await import('./_journey-spar.js');
    const {tacticsRoomKey,concedeTacticsSession,tacticsView}=await import('../_pet-tactics/session.js');
    const {storePetInSanctuary}=await import('../pet/_sanctuary.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const ids=['pactduelwest','pactdueleast'],loans=JOURNEY_LOANS.map(id=>'loan:'+id);
    // One side travels with a companion resting in the Sanctuary.
    const resting=createOwnedPet('standard-0',{origin:'wild',instanceId:'duel-resting'});
    await storePetInSanctuary(ids[0],resting,'roster');
    for(const [i,name] of ids.entries()){
        const party=i?loans:['owned:duel-resting',...loans.slice(1)];
        const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),position:beforeTovin(6-i)};
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
        presence.visitJourney(name,'a',j);
    }
    await inviteOnRoad(ids[0],ids[1]);assert.equal((await roadInvitation(ids[1]))?.from,ids[0]);
    await answerRoadInvite(ids[1],ids[0],true);
    const first=(await world.recoverJourney(ids[0])).journey!;
    const second=(await world.recoverJourney(ids[1])).journey!;
    assert.equal(first.spar?.room,second.spar?.room);
    const key=tacticsRoomKey(first.spar!.room),room=await kv.get<import('../_pet-tactics/session.js').TacticsSession>(key);
    assert(room);assert.equal(room.ranked,undefined);
    assert.equal(tacticsView(room,'a',Date.now()).battle.player[0].level,16);
    assert.equal(tacticsView(room,'b',Date.now()).battle.player[0].level,16);
    assert.equal(new Set([...room.arena!.player,...room.arena!.enemy].map(p=>p.id)).size,8);
    concedeTacticsSession(room,'b');await kv.set(key,room);
    const settled=(await world.recoverJourney(ids[0])).journey!,other=(await world.recoverJourney(ids[1])).journey!;
    assert.deepEqual(settled.position,first.position);assert.deepEqual(other.position,second.refuge);
    assert.equal(settled.sparResult?.outcome,'win');assert.equal(other.sparResult?.outcome,'loss');
    assert.equal(settled.sparRecord?.win,1);
    assert.equal(settled.sparRecord?.best,1);
    assert.equal(other.sparRecord?.loss,1);
    assert.equal(other.sparRecord?.recent[0].area,second.position.area);
    assert.equal((await world.recoverJourney(ids[0])).journey?.sparRecord?.recent.length,1);
    assert.equal(settled.spar,undefined);assert.equal(other.spar,undefined);assert.deepEqual(other.cleared,[]);
    assert.equal((await world.recoverJourney(ids[1])).journey?.revision,other.revision);
    const ack=await world.actJourney(ids[1],{name:ids[1],level:50},{action:'journey-ack-result',revision:other.revision,sessionId:other.sparResult!.room});
    assert.equal(ack.journey?.sparResult,undefined);
    assert.equal((await world.recoverJourney(ids[1])).journey?.sparResult,undefined);
    assert.deepEqual((await world.recoverJourney(ids[0])).journey?.sparResult,settled.sparResult);
});

test('a road answer applies only to the displayed invitation and movement clears a stale challenge',async()=>{
    const {inviteOnRoad,answerRoadInvite,roadInvitation}=await import('./_journey-spar.js');
    const [host,guest]=['tidecarrier','maplecarrier'];
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:1})),
        position:ROADSIDE};
    for(const name of [host,guest]){
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
        presence.visitJourney(name,'road',j);
    }
    try{
        await inviteOnRoad(host,guest);
        const offered=await roadInvitation(guest);
        assert.ok(offered);
        for(const accept of [false,true]){
            await assert.rejects(answerRoadInvite(guest,host,accept,offered.expires-1000),/invitation has changed/i);
            assert.deepEqual(await roadInvitation(guest),offered);
        }
        const moved={...j,revision:j.revision+1,position:beforeTovin(7)};
        await kv.set('first-pact:'+host,{...createFirstPactProgress(),journey:moved});
        presence.visitJourney(host,'road',moved);
        assert.equal(await roadInvitation(guest),null);
        await inviteOnRoad(host,guest);
        const replacement=await roadInvitation(guest);
        assert.ok(replacement);
        await answerRoadInvite(guest,host,false,replacement.expires);
        assert.equal(await roadInvitation(guest),null);
    }finally{
        for(const name of [host,guest])presence.leaveJourney(name,'road');
    }
});

/** The doors to take from where the traveler stands to another place, found by trying every way out that is open. */
function doorsTo(start: JourneyProgress, goal: string) {
    const from = { ...start.position };
    const queue: { at: typeof from; doors: { area: string; id: string }[] }[] = [{ at: from, doors: [] }];
    const seen = new Set<string>();
    while (queue.length) {
        const { at, doors } = queue.shift()!;
        if (at.area === goal) return doors;
        const area = journeyArea(at.area)!, mask = journeyWalkMask(area, journeyHasSeal(start, area.district));
        for (const site of area.sites) {
            if (site.kind !== 'door' || !site.target || seen.has(area.id + '/' + site.id) || !siteAvailable(site, start) || !visibleJourneySite(site, start)) continue;
            const here = at.x === site.tile[0] && at.y === site.tile[1];
            if (!here && !journeyPath(area, mask, [at.x, at.y], site.tile).length) continue;
            seen.add(area.id + '/' + site.id);
            queue.push({ at: { ...site.target }, doors: [...doors, { area: area.id, id: site.id }] });
        }
    }
    assert.fail('no open way to ' + goal);
}
async function readScene(traveler: ReturnType<typeof journeyWalker>, id: string) {
    assert.deepEqual(traveler.current.scene, { id, page: 0 });
    while (traveler.current.scene?.id === id) await traveler.act('page', { scene: id, page: traveler.current.scene.page });
}

test('the ending plays through to the closing scene, and the road stays open after it', async () => {
    const name = 'endingwalk', home = journeyArea('home')!, window = home.sites.find(s => s.kind === 'window')!;
    const champion: JourneyProgress = { ...newJourney(), scene: null, party: ['loan:rare-24'], members: [{ key: 'loan:rare-24', level: 60 }],
        cleared: JOURNEY_ROADS.flatMap(r => [r.id + '-handler', r.id + '-keeper']), finalists: ['loan:rare-24'],
        position: { area: 'home', x: window.tile[0], y: window.tile[1] } };
    await kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey: champion });
    const traveler = journeyWalker(name, champion);
    await traveler.visit(window.id);
    await readScene(traveler, 'homecoming');
    await traveler.visit(home.sites.find(s => s.kind === 'tower')!.id);
    assert.ok(!traveler.current.closed);
    await readScene(traveler, 'tower-return');
    assert.equal(traveler.current.closed, true);
    await readScene(traveler, 'credits');
    assert.equal(traveler.current.scene, null);
    assert.ok(traveler.current.scenes.includes('credits'));
    assert.ok(traveler.current.clock!.ms > 0, 'time on the road was counted');
    await traveler.visit(home.sites.find(s => s.kind === 'tower')!.id);
    assert.equal(traveler.current.scene, null, 'the closing scene plays once');
});

test('the seventh shrine can be reached on foot, and freeing it moves the old companion outside', async () => {
    const { FRONTIER_AREAS, frontierEncounterId } = await import('../../shared/first-pact-frontier.js');
    const { recordJourneyResult } = await import('../../shared/first-pact-journey.js');
    const name = 'seventhwalk', last = 'undercourt-shrine-unbound';
    const beaten = [...FRONTIER_AREAS.values()].flatMap(a => (a.trainers ?? []).map(t => frontierEncounterId(a.id, t.id))).filter(id => id !== last);
    const party = ['loan:rare-24'];
    const start: JourneyProgress = { ...newJourney(), scene: null, party, members: [{ key: party[0], level: 90 }], scenes: ['tournament-arrival'],
        cleared: [...JOURNEY_ROADS.flatMap(r => [r.id + '-handler', r.id + '-keeper']), 'sitting-1', 'sitting-2', 'sitting-3', 'sitting-4', ...beaten],
        finalists: party, closed: true, position: { area: 'tournament', x: 70, y: 72 } };
    const spot = journeyArea('tournament')!, open = journeyWalkMask(spot, true);
    const tile = spot.sites.find(s => s.kind === 'desk')!.tile;
    assert.ok(open[tile[1] * spot.width + tile[0]]);
    start.position = { area: 'tournament', x: tile[0], y: tile[1] };
    await kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey: start });
    const traveler = journeyWalker(name, start);
    async function travel(goal: string) {
        for (const door of doorsTo(traveler.current, goal)) {
            assert.equal(traveler.current.position.area, door.area);
            await traveler.visit(door.id);
            if (traveler.current.scene) await readScene(traveler, traveler.current.scene.id);
        }
        assert.equal(traveler.current.position.area, goal);
    }
    await travel('undercourt-shrine');
    const shrine = journeyArea('undercourt-shrine')!, old = shrine.sites.find(s => s.id === 'old-one')!;
    assert.ok(visibleJourneySite(old, traveler.current));
    await traveler.walkTo(shrine.sites.find(s => s.id === 'unbound')!.tile);
    const fight = { sessionId: 'seventh', encounter: last, party };
    const won = recordJourneyResult({ ...traveler.current, fight }, 'seventh', true);
    assert.deepEqual(won.scene, { id: 'seventh-shrine', page: 0 });
    await kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey: won });
    const after = journeyWalker(name, won);
    await after.act('page', { scene: 'seventh-shrine', page: 0, skip: true });
    assert.equal(visibleJourneySite(old, after.current), false);
    assert.ok(visibleJourneySite(journeyArea('the-unfenced')!.sites.find(s => s.id === 'old-one')!, after.current));
});

test('a trade is made on the spot with the pedlar and refused from across the map', async () => {
    const name = 'stallwalk', stall = journeyArea('stilt-row')!.sites.find(s => s.id === 'stall')!;
    const start: JourneyProgress = { ...newJourney(), scene: null, party: ['loan:rare-24'], members: [{ key: 'loan:rare-24', level: 20 }],
        cleared: JOURNEY_ROADS.flatMap(r => [r.id + '-handler', r.id + '-keeper']), camp: { gifts: { meals: 4 } },
        position: { area: 'stilt-row', x: stall.tile[0], y: stall.tile[1] } };
    await kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey: start });
    const traveler = journeyWalker(name, start);
    await traveler.act('barter', { site: 'stall', offer: 'keepsake' });
    assert.deepEqual(traveler.current.frontier?.keepsakes, ['Eel-skin purse']);
    await assert.rejects(traveler.act('barter', { site: 'stall', offer: 'keepsake' }), /no longer on the table/);
    await assert.rejects(traveler.act('barter', { site: 'stall', offer: 'meal' }), /more camp supplies/);
    await traveler.act('barter', { site: 'stall', offer: 'charm' });
    await assert.rejects(traveler.act('barter', { site: 'fen', offer: 'charm' }));
});

test('the way out of Home Bank waits for one bout with Fen, and either result opens it', async () => {
    const party = ['loan:rare-24'];
    for (const outcome of ['win','loss'] as const) {
        const name = 'fendoor'+outcome;
        const start: JourneyProgress = {...newJourney(),scene:null,scenes:['doorstep'],party,members:[{key:party[0],level:1}],
            position:{area:'home-bank',x:24,y:33}};
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
        await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
        const walk = journeyWalker(name,start);
        await assert.rejects(walk.visit('to-floodbell-road'),
            {message:'Fen is waiting by the slipway for a quick bout. Win or lose, you can go on afterwards.',status:409});
        const bout = await meetFen(name,walk,party,outcome);
        assert.equal(walk.current.rival?.firstBout,'faced');
        assert.equal(walk.current.position.area,'home-bank','the party is not sent back to its refuge');
        await walk.act('ack-result',{sessionId:bout.sessionId});
        assert.equal((await walk.visit('to-floodbell-road')).position.area,'floodbell-road');
    }
});

test('a journey begun before the first bout existed is never sent back to it', async () => {
    const name = 'olderroad', party = ['loan:rare-24'];
    const {rival,...older} = newJourney();
    assert.deepEqual(rival,{firstBout:'due'});
    const start: JourneyProgress = {...older,scene:null,scenes:['doorstep'],party,members:[{key:party[0],level:1}],
        position:{area:'home-bank',x:24,y:33}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    const walk = journeyWalker(name,start);
    assert.equal((await walk.visit('to-floodbell-road')).position.area,'floodbell-road');
    assert.equal(walk.current.rival?.firstBout,undefined);
    // Re-entering, or beating Tovin with the bout still open, does not bring him back either.
    assert.deepEqual((await world.actJourney(name,{name,level:50},{action:'journey-enter'})).journey?.rival,walk.current.rival);
    const past: JourneyProgress = {...start,rival:{firstBout:'due'},cleared:['floodbell-handler']};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:past});
    assert.equal((await journeyWalker(name,past).visit('to-floodbell-road')).position.area,'floodbell-road');
});

test('a first bout whose record is lost is simply asked again, and a finished one settles', async () => {
    const name = 'fenlost', party = ['loan:rare-24'];
    const start: JourneyProgress = {...newJourney(),scene:null,scenes:['doorstep'],party,members:[{key:party[0],level:1}],
        rival:{element:'Water',firstBout:'due'},position:{area:'home-bank',x:24,y:33}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
    const walk = journeyWalker(name,start);
    await walk.walkTo(journeyArea('home-bank')!.sites.find(s=>s.id==='fen')!.tile);
    const bout = await battle.beginJourneyFight(name,{site:'fen',encounterId:'fen-first',petIds:party,revision:walk.current.revision},3600);
    const at = walk.current.position;
    await kv.del('pet:showdown:'+name+':'+bout.sessionId);
    const [one,two] = await Promise.all([world.recoverJourney(name),world.recoverJourney(name)]);
    for (const {journey} of [one,two]) {
        assert.equal(journey?.fight,null);
        assert.deepEqual(journey?.rival,start.rival);
        assert.deepEqual(journey?.position,at);
        assert.equal(journey?.lastResult,null,'nobody is told they lost');
    }
    assert.equal(one.journey?.revision,two.journey?.revision);
    const again = journeyWalker(name,one.journey!);
    await assert.rejects(again.visit('to-floodbell-road'),/Fen is waiting by the slipway/);
    await again.walkTo([at.x,at.y]);
    const second = await battle.beginJourneyFight(name,{site:'fen',encounterId:'fen-first',petIds:party,revision:again.current.revision},3600);
    await kv.set('pet:showdown:'+name+':'+second.sessionId,{...second,finished:true,outcome:'loss'});
    const settled = (await world.recoverJourney(name)).journey!;
    assert.equal(settled.rival?.firstBout,'faced');
    assert.equal(settled.lastResult?.won,false);
    // Any other battle that vanishes still returns the party to its refuge.
    const road: JourneyProgress = {...settled,lastResult:null,position:ROADSIDE,
        fight:{sessionId:'gone',encounter:'floodbell-handler',party}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:road});
    assert.deepEqual((await world.recoverJourney(name)).journey?.position,road.refuge);
});

test('both shrine doors that wait for Fen refuse with their own sentence', async () => {
    const {fenShrineText} = await import('../../shared/first-pact-journey.js');
    for (const road of ['reedglass','saltwake']) {
        const town = journeyArea(road+'-town')!, door = town.sites.find(s=>s.kind==='door'&&s.target?.area===road+'-shrine')!;
        const district = JOURNEY_ROADS.findIndex(r=>r.id===road), name = 'fenshrine'+road;
        const base: JourneyProgress = {...newJourney(),scene:null,scenes:[road+'-arrival'],party:['loan:rare-24'],
            members:[{key:'loan:rare-24',level:30}],cleared:JOURNEY_ROADS.slice(0,district).map(r=>r.id+'-keeper'),
            position:{area:town.id,x:door.tile[0],y:door.tile[1]}};
        const attempt = async (patch: Partial<JourneyProgress>) => {
            const j = {...base,...patch};
            await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
            return journeyWalker(name,j).act('interact',{site:door.id});
        };
        const beaten = [...base.cleared,road+'-handler'];
        await assert.rejects(attempt({}),/Win against .+ on the road first\. Fen will be waiting for you after that\./);
        await assert.rejects(attempt({cleared:beaten}),{message:fenShrineText(road)});
        assert.equal((await attempt({cleared:[...beaten,road+'-spur-b']})).position.area,road+'-shrine');
        assert.equal((await attempt({cleared:beaten,scenes:[...base.scenes,road+'-entry']})).position.area,road+'-shrine',
            'a shrine already entered stays open');
    }
});

test('Fen’s companion is settled on the first step and a party swap never redraws it', async () => {
    const {createOwnedPet} = await import('../pet/_owned-pet.js');
    const {fenElement} = await import('../../shared/first-pact-rival.js');
    const {storePetInSanctuary} = await import('../pet/_sanctuary.js');
    const name = 'fenelement', at = {area:'home-bank',x:24,y:33};
    const starter = createOwnedPet('starter-fire',{origin:'starter',instanceId:'spark'}), other = createOwnedPet('standard-0',{origin:'wild',instanceId:'other'});
    const character = {name,level:50,pets:[starter,other]};
    const start: JourneyProgress = {...newJourney(),scene:{id:'doorstep',page:0},position:at};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    await kv.set('save:'+name,{character,_saveVersion:1});
    const walk = journeyWalker(name,start,character);
    await walk.act('page',{scene:'doorstep',page:0,skip:true});
    assert.deepEqual(walk.current.party,['owned:spark']);
    const sealed = fenElement('Fire');
    assert.deepEqual(walk.current.rival,{firstBout:'due',element:sealed});
    await walk.act('party',{site:'bowls',party:['owned:other']});
    await walk.act('party',{site:'bowls',party:['owned:other','owned:spark']});
    assert.equal(walk.current.rival?.element,sealed);

    // An older save has no element yet. Walking settles it, even from a starter resting in the Sanctuary.
    const older = 'fenelementolder', resting = createOwnedPet('starter-water',{origin:'starter',instanceId:'deep'});
    await storePetInSanctuary(older,resting,'roster');
    const {rival:_none,...before} = newJourney();
    const j: JourneyProgress = {...before,scene:null,party:['owned:deep'],members:[{key:'owned:deep',level:6}],position:ROADSIDE};
    await kv.set('first-pact:'+older,{...createFirstPactProgress(),journey:j});
    const road = journeyWalker(older,j,{name:older,level:50,pets:[]});
    const {x,y}=beforeTovin(5);
    await road.act('walk',{tiles:[[x,y]]});
    assert.deepEqual(road.current.rival,{element:fenElement('Water')});
});

test('a stored companion works at every stop of the journey and is never written into it', async () => {
    const {createOwnedPet} = await import('../pet/_owned-pet.js');
    const {storePetInSanctuary} = await import('../pet/_sanctuary.js');
    const {withStoredCompanions} = await import('./_journey-storage.js');
    const {PET_CATALOG} = await import('../pet/_catalog.js');
    const name = 'storedroad', carried = createOwnedPet('standard-0',{origin:'wild',instanceId:'carried'});
    const resting = {...createOwnedPet('starter-water',{origin:'starter',instanceId:'resting'}),nickname:'Tidepool'};
    await storePetInSanctuary(name,resting,'roster');
    const character = {name,level:50,pets:[carried]}, key = 'owned:resting', party = ['owned:carried',key];
    const save = {character,_saveVersion:1};
    await kv.set('save:'+name,save);
    const start: JourneyProgress = {...newJourney(),scene:null,scenes:['doorstep'],rival:{element:'Fire'},
        party:['owned:carried'],members:[{key:'owned:carried',level:5},{key,level:37,roadWins:2}],position:{area:'home-bank',x:24,y:33}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    const walk = journeyWalker(name,start,character);
    const forged = {message:'Remove the unavailable companion to continue.'};
    await assert.rejects(walk.act('party',{site:'bowls',party:['owned:carried','owned:forged']}),forged);
    await walk.act('party',{site:'bowls',party});
    const traveler = await withStoredCompanions(name,character,party);
    assert.deepEqual(journeyTeam(walk.current,party,traveler).map(p=>[p.id,p.level]),[['owned:carried',5],[key,37]]);
    await walk.act('growth',{site:'bowls',key,allocation:{vitality:3,power:0,guard:0,agility:0}});
    assert.deepEqual(walk.current.members.find(m=>m.key===key)?.allocation,{vitality:3,power:0,guard:0,agility:0});
    await walk.act('swap',{first:party[0],second:party[1]});
    assert.deepEqual(walk.current.party,[key,'owned:carried']);
    await walk.act('camp',{task:'favorite',key});
    assert.deepEqual(walk.current.camp?.favorites,[key]);

    // On the road it reads a field note and watches an animal like anyone else.
    const note = journeyArea('floodbell-road')!.sites.find(s=>s.id==='field-note')!;
    const onRoad = {...walk.current,position:{area:'floodbell-road',x:note.tile[0],y:note.tile[1]}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:onRoad});
    const road = journeyWalker(name,onRoad,character);
    await road.act('field-art',{site:'field-note',helper:key});
    const element = String(PET_CATALOG['starter-water'].element);
    assert.equal(road.current.fieldFinds?.['floodbell-road/field-note/'+element]?.name,'Tidepool');

    // Resting keeps what it earned. Coming back needs no new start.
    const level = road.current.members.find(m=>m.key===key)!.level;
    const home = {...road.current,position:start.position};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:home});
    const bowls = journeyWalker(name,home,character);
    await bowls.act('party',{site:'bowls',party:['owned:carried']});
    await bowls.act('party',{site:'bowls',party:[key]});
    assert.equal(bowls.current.members.find(m=>m.key===key)?.level,level);

    // Moving it home and back changes neither the party nor its level.
    const atHome = {...character,pets:[carried,resting]};
    const moved = journeyWalker(name,bowls.current,atHome);
    await moved.act('walk',{tiles:[[24,34]]});
    assert.deepEqual(moved.current.party,bowls.current.party);
    assert.deepEqual(moved.current.members,bowls.current.members);
    assert.deepEqual(await kv.get('save:'+name),save);
    const row = JSON.stringify(await kv.get('first-pact:'+name));
    assert.ok(!row.includes('"maxLevel"')&&!row.includes('"pets"'),'the journey row holds keys and names, never a companion');
});

test('a supporter’s extra companion keeps traveling after the pass lapses', async () => {
    const {createOwnedPet} = await import('../pet/_owned-pet.js');
    const name = 'lapsedroad', pets = Array.from({length:6},(_,i)=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'over-'+i}));
    const character = {name,level:50,pets}, party = pets.map(p=>'owned:'+p.id);
    const start: JourneyProgress = {...newJourney(),scene:null,scenes:['doorstep'],position:{area:'home-bank',x:24,y:33}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    const walk = journeyWalker(name,start,character);
    await walk.act('party',{site:'bowls',party});
    await walk.act('swap',{first:party[0],second:party[5]});
    assert.equal(walk.current.party[0],party[5]);
});

test('a stored companion leaving mid-admission stops the battle, and leaving afterwards does not cost its reward', async () => {
    const {createOwnedPet} = await import('../pet/_owned-pet.js');
    const {storePetInSanctuary,removePetFromSanctuary} = await import('../pet/_sanctuary.js');
    const name = 'storedbout', key = 'owned:bout', pet = createOwnedPet('standard-0',{origin:'wild',instanceId:'bout'});
    const start: JourneyProgress = {...newJourney(),scene:null,rival:{element:'Fire'},party:[key],members:[{key,level:1}],
        position:beforeTovin(4)};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
    await storePetInSanctuary(name,pet,'roster');
    const order = {site:'stop-2',encounterId:'floodbell-handler',petIds:[key],revision:0};
    const real = kv.compareSetMany!;
    kv.compareSetMany = (async (ops: Parameters<typeof real>[0]) => {
        kv.compareSetMany = real;
        await removePetFromSanctuary(name,'bout');
        return real.call(kv,ops);
    }) as typeof real;
    try { await assert.rejects(battle.beginJourneyFight(name,order,3600),/party was updated/); }
    finally { kv.compareSetMany = real; }
    assert.equal((await world.recoverJourney(name)).journey?.fight,null);
    await storePetInSanctuary(name,pet,'roster');
    const fight = await battle.beginJourneyFight(name,order,3600);
    await removePetFromSanctuary(name,'bout');
    await kv.set('pet:showdown:'+name+':'+fight.sessionId,{...fight,finished:true,outcome:'win'});
    const won = (await world.recoverJourney(name)).journey!;
    assert.ok(won.cleared.includes('floodbell-handler'));
    assert.ok(won.members[0].level>1);
});

test('each road keeps separate day and night animals, and both keep their levels across a visit elsewhere', async () => {
    const {isWorldNight} = await import('../../shared/world-phase.js');
    const {groveDay} = await import('../../shared/first-pact-grove.js');
    const name = 'levelvisitor', midnight = Date.UTC(2026,9,24);
    const hours = Array.from({length:23},(_,h)=>midnight+h*3600000);
    const day = hours.find(at=>!isWorldNight(at))!;
    const night = hours.find(at=>at>day&&isWorldNight(at))!;
    assert.ok(day && night && groveDay(day)===groveDay(night));
    const inn = journeyArea('floodbell-road')!.sites.find(s=>s.kind==='door'&&s.target&&!s.obstacle&&!s.needs)!;
    const outside: JourneyProgress = {...newJourney(),scene:null,rival:{element:'Fire'},party:['loan:rare-24'],members:[{key:'loan:rare-24',level:3}],
        cleared:['floodbell-handler'],scenes:['doorstep','floodbell-arrival'],refuge:{area:'floodbell-road',x:inn.tile[0],y:inn.tile[1]}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:outside});
    let j = outside;
    const act = async (action: string, now: number, fields = {}) =>
        j = (await world.actJourney(name,{name,level:50},{action:'journey-'+action,revision:j.revision,...fields},now)).journey!;
    // The refuge here is the road itself, so a return trip is a door out and the way back.
    const visit = async (now: number) => (await act('refuge',now)).wildVisit!;
    const leave = async (now: number) => { await act('interact',now,{site:inn.id}); if (j.scene) await act('page',now,{scene:j.scene.id,page:0,skip:true}); };
    const first = await visit(day);
    assert.equal(first.levels?.length,5);
    await leave(day+1000);
    assert.notEqual(j.position.area,'floodbell-road');
    const back = await visit(day+2000);
    assert.deepEqual([back.levels,back.templates],[first.levels,first.templates]);
    await leave(day+3000);
    const dark = await visit(night);
    assert.equal(dark.night,true);
    assert.equal(dark.levels?.length,5);
    assert.deepEqual(Object.keys(j.meadowDay!.areas).filter(id=>id.startsWith('floodbell-road')).sort(),['floodbell-road','floodbell-road@night']);
    await leave(night+1000);
    assert.deepEqual((await visit(night+2000)).levels,dark.levels);
    assert.deepEqual(j.meadowDay!.areas['floodbell-road'].levels,first.levels);
});

test('every way a field art opens refuses without its element, opens once and leads across', async () => {
    const {JOURNEY_ENCOUNTERS} = await import('../../shared/first-pact-journey.js');
    const {FRONTIER_ENCOUNTERS,FRONTIER_REQUESTS} = await import('../../shared/first-pact-frontier.js');
    const {journeyAreas} = await import('../../shared/first-pact-journey-world.js');
    const {PET_CATALOG} = await import('../pet/_catalog.js');
    const {createOwnedPet} = await import('../pet/_owned-pet.js');
    const name = 'wayopener';
    const elements = ['Fire','Water','Earth','Wind','Lightning'];
    const pets = elements.map(element=>createOwnedPet(Object.keys(PET_CATALOG).find(id=>id.startsWith('standard-')&&PET_CATALOG[id].element===element)!,
        {origin:'wild',instanceId:'way-'+element}));
    const character = {name,level:50,pets};
    let ways = 0;
    for (const area of journeyAreas()) for (const site of area.sites) {
        if (!site.obstacle || !site.target || !site.key) continue;
        ways++;
        const helper = 'owned:way-'+site.obstacle.element, wrong = 'owned:way-'+elements.find(e=>e!==site.obstacle!.element);
        const others = [...journeyAreas()].flatMap(a=>a.sites).filter(s=>s.obstacle&&s.key&&s.key!==site.key).map(s=>s.key!);
        const base: JourneyProgress = {...newJourney(),scene:null,rival:{element:'Fire'},closed:true,finalists:['loan:rare-24'],
            cleared:[...JOURNEY_ENCOUNTERS,...FRONTIER_ENCOUNTERS].map(e=>e.id),scenes:site.needs?.scenes?.slice()??[],
            frontier:{done:[...FRONTIER_REQUESTS.keys()],opened:others},
            position:{area:area.id,x:site.tile[0],y:site.tile[1]},party:[],members:pets.map(p=>({key:'owned:'+p.id,level:20}))};
        const label = area.id+' '+site.id, stand = async (j: JourneyProgress) => {
            await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
            return journeyWalker(name,j,character);
        };
        const stuck = await stand({...base,party:[wrong]});
        await assert.rejects(stuck.act('frontier-open',{site:site.id}),/^Error: This needs [^.]+\. Bring an? /,label);
        await assert.rejects(stuck.act('interact',{site:site.id}),{message:site.obstacle.text},label);
        const walk = await stand({...base,party:[helper]});
        const opened = await walk.act('frontier-open',{site:site.id});
        assert.ok(opened.frontier?.opened?.includes(site.key),label);
        assert.equal((await walk.act('frontier-open',{site:site.id})).revision,opened.revision,label+' repeats');
        assert.deepEqual((await walk.act('interact',{site:site.id})).position,site.target,label);
    }
    assert.ok(ways>0);
});

test('a main road marked as frontier ground is not listed among the byways seen', async () => {
    const name = 'mainroadseen', road = journeyArea('floodbell-road')!, before = road.frontier;
    const start: JourneyProgress = {...newJourney(),scene:null,rival:{element:'Fire',firstBout:'faced'},party:['loan:rare-24'],
        members:[{key:'loan:rare-24',level:3}],scenes:['doorstep'],position:{area:'home-bank',x:24,y:33}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
    try {
        road.frontier = true;
        assert.equal((await journeyWalker(name,start).visit('to-floodbell-road')).frontier?.visited,undefined);
    } finally { road.frontier = before; }
    const byway = road.sites.find(s=>s.kind==='door'&&s.target&&journeyArea(s.target.area)?.frontier&&siteAvailable(s,start));
    if (byway) {
        const there: JourneyProgress = {...start,position:{area:road.id,x:byway.tile[0],y:byway.tile[1]}};
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:there});
        assert.deepEqual((await journeyWalker(name,there).act('interact',{site:byway.id})).frontier?.visited,[byway.target!.area]);
    }
});
