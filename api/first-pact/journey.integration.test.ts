import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { newJourney, JOURNEY_LOANS, JOURNEY_ROADS, journeyHasSeal, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { createFirstPactProgress, type FirstPactProgress } from '../../shared/first-pact-contract.js';
import { journeyArea, journeyWalkMask, journeyWindowScene, visibleJourneySite, traceJourneyTrail, type Tile } from '../../shared/first-pact-journey-world.js';
import { journeyPath } from '../../shared/first-pact-path.js';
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
    async function visit(id: string) {
        const site = journeyArea(journey.position.area)!.sites.find(s=>s.id===id)!;
        assert.ok(site,id);
        await walkTo(site.tile);
        return act('interact',{site:id});
    }
    return {get current(){return journey;}, act, walkTo, visit};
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
            cleared:JOURNEY_ROADS.flatMap(r=>[r.id+'-keeper',r.id+'-handler']),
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
        await assert.rejects(walk.act('ack-result',addPartner),/one to four/);
        // Include owned companions sitting out this bout. They keep their level
        // even when a field partner takes the next open traveling place.
        const {canonicalPetTemplate}=await import('../pet/_owned-pet.js');
        const pets=JOURNEY_LOANS.map((species,i)=>({...canonicalPetTemplate(species),id:'field'+i,templateId:species}));
        const members=pets.map((p,i)=>({key:'owned:'+p.id,level:50+i}));
        for(const size of [1,2,3]){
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
    for(const [area,x,y,landmark] of [
        ['reedglass-town',38,49,'witness'],['reedglass-town',41,50,'witness'],['reedglass-town',33,42,'witness'],
        ['embervault-road',38,55,'stop-2'],['floodbell-town',46,31,'witness'],['reedglass-road',32,38,'stop-1'],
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
        const start={...newJourney(),scene:null,position:{area:road,x:walk.fork[0][0],y:walk.fork[0][1]}};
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
        await resumed.walkTo(walk.fork.at(-1)!);
        await resumed.visit('to-'+walk.id);
        assert.equal(resumed.current.scene,null);
        assert.deepEqual(resumed.current.scenes,[walk.id]);
        assert.deepEqual(resumed.current.notes,[]);
        assert.deepEqual(resumed.current.cleared,[]);
        if(walk.onward) {
            const restored={...resumed.current,cleared:[district+'-keeper']};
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
    const name='wickwindow',start={...newJourney(),scene:null,position:{area:'lanternwood-road',x:31,y:38},
        cleared:['floodbell-keeper'],scenes:['wake','doorstep']};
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
    assert.deepEqual(walk.current.position,{area:'lanternwood-road',x:38,y:22});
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
        return session.sessionId;
    }
    await finishScene('wake');
    await walk.visit('to-home-bank');
    await finishScene('doorstep');
    await walk.walkTo([24,33]);
    await walk.act('party',{site:'bowls',party});
    await walk.visit('to-floodbell-road');
    const animals=walk.current.wildVisit!;
    assert.equal(animals.templates?.length,5);
    animals.templates!.forEach((id,slot)=>assert.ok(id.startsWith(animals.rareSlots!.includes(slot)?'rare-':'standard-')));
    await walk.act('state');
    assert.deepEqual(walk.current.wildVisit,animals);
    await walk.visit('field-note');
    assert.deepEqual(walk.current.wildVisit,animals);
    await walk.walkTo([60,32]);
    await fight('stop-2','floodbell-handler');
    const promised=walk.current.lastResult!.levels.map(row=>row.upcoming);
    assert.ok(promised.every(art=>art?.level===5));
    await walk.visit('to-floodbell-town');
    await assert.rejects(walk.visit('to-lanternwood-road'),/Bell seal/);
    await walk.visit('to-floodbell-rest');
    await walk.visit('healer');
    await walk.visit('to-floodbell-town');
    await walk.visit('to-floodbell-shrine');
    await finishScene('floodbell-entry');
    await walk.walkTo([8,12]);
    await fight('lower','floodbell-acolyte-a');
    assert.deepEqual(walk.current.lastResult!.levels.map(row=>row.learned?.[0]),promised);
    assert.ok(walk.current.lastResult!.levels.every(row=>row.from===4 && row.to===7 && row.name));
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
    assert.deepEqual(walk.current.position,{area:'lanternwood-road',x:1,y:10});
    await walk.visit('to-floodbell-town');
    assert.deepEqual(walk.current.position,{area:'floodbell-town',x:80,y:62});
    assert.deepEqual(walk.current.seenJobs,['floodbell-town']);
    assert.equal(walk.current.cleared.length,4);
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
    const drillState={...start,scene:null,position:{area,x:site.tile[0],y:site.tile[1]},cleared:['lanternwood-keeper']};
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
        position:{area:'saltwake-road',x:138,y:49}};
    await kv.set('save:'+name,{character});
    await kv.set(key,{...createFirstPactProgress(),journey:start});
    const waiting=journeyWalker(name,start);
    await waiting.walkTo([154,73]);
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

test('each side-trail handler stops queued movement, waits through reconnect and opens their own battle',async()=>{
    for(const {id:district} of JOURNEY_ROADS){
        const area=journeyArea(district+'-road')!,post=area.sites.find(s=>s.id.startsWith('spur-')&&s.watch)!;
        const [dx,dy]=post.watch!,[x,y]=post.tile,name=district+'watcher',party=JOURNEY_LOANS.map(id=>'loan:'+id);
        const mask=journeyWalkMask(area,false);
        const lane=[1,-1].find(side=>[3,4,5].every(n=>mask[(y+n*dy+side*dx)*area.width+x+n*dx+side*dy]));
        assert.ok(lane,post.name);
        const step=(n:number,side=0)=>[x+n*dx+side*dy,y+n*dy+side*dx];
        const [sx,sy]=step(5,lane);
        const character={name,level:50,pets:[]};
        const start={...newJourney(),scene:null,scenes:['doorstep'],party,members:party.map(key=>({key,level:65})),
            cleared:JOURNEY_ROADS.slice(0,area.district).map(r=>r.id+'-keeper'),position:{area:area.id,x:sx,y:sy}};
        await kv.set('save:'+name,{character});
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:start});
        const walk=journeyWalker(name,start);
        await walk.act('walk',{tiles:[step(4,lane),step(3,lane)]});
        assert.deepEqual([walk.current.position.x,walk.current.position.y],step(3,lane));
        // Step sideways into view, with one extra step already queued.
        await walk.act('walk',{tiles:[step(3),step(2)]});
        assert.deepEqual([walk.current.position.x,walk.current.position.y],step(3));
        const resumed=(await world.actJourney(name,character,{action:'journey-state'})).journey!;
        assert.deepEqual(resumed.position,walk.current.position);
        await assert.rejects(walk.act('walk',{tiles:[step(3,lane)]}),/handler is waiting/);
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
    async function walk(vertices:number[][]){
        const path=traceJourneyTrail(vertices.map(([x,y])=>[x,y])).slice(1);
        while(path.length)await act('walk',{tiles:path.splice(0,24)});
    }
    await act('page',{scene:'wake',page:0,skip:true});
    await walk([[3,4],[6,4],[6,8]]);await act('interact',{site:'to-home-bank'});
    await act('page',{scene:'doorstep',page:0,skip:true});await walk([[20,32],[24,32]]);
    const party=['owned:walker'];
    await assert.rejects(act('party',{site:'bowls',party:[...party,'loan:rare-24']}),/unavailable/);
    await act('party',{site:'bowls',party});
    await walk([[24,32],[95,32]]);await act('interact',{site:'to-floodbell-road'});
    await walk([[0,48],[36,48],[36,32],[64,32]]);
    await assert.rejects(act('walk',{tiles:[[65,32]]}),/handler/);
    const body={site:'stop-2',encounterId:'floodbell-handler',petIds:[...party].reverse(),revision:j.revision};
    const fight=await battle.beginJourneyFight(name,body,3600);
    assert.equal(fight.journeyEncounterId,body.encounterId);
    assert.deepEqual(fight.player.map(p=>p.level),[1]);
    assert.deepEqual(fight.player.map(p=>p.id),body.petIds);
    assert.equal(fight.enemy.length,4);
    assert.equal((await battle.beginJourneyFight(name,body,3600)).sessionId,fight.sessionId);
    assert.equal((await world.recoverJourney(name)).journey?.fight?.sessionId,fight.sessionId);
    await kv.set('pet:showdown:'+name+':'+fight.sessionId,{...fight,finished:true,outcome:'loss'});
    const recovered=(await world.recoverJourney(name)).journey!;
    assert.deepEqual(recovered.position,recovered.refuge);assert.equal(recovered.fight,null);
    assert.equal((await world.recoverJourney(name)).journey?.revision,recovered.revision);
});

test('two occupied road tiles share travelers and interiors isolate them immediately',()=>{
    const road=journeyArea('floodbell-road')!,base={...newJourney(),scene:null,position:{area:road.id,x:2,y:48}};
    const equipped={assetId:'a'.repeat(32),version:'b'.repeat(64)};
    presence.visitJourney('pactalice','one',base,1000,{avatarImage:'/starter-avatar-two.webp',playerModel:equipped});
    const roster=presence.visitJourney('pactben','two',{...base,position:{...base.position,x:3}},1000);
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
    const road={...newJourney(),scene:null,position:{area:'floodbell-road',x:58,y:32}};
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
    const player='dailyroadvisitor', noon=Date.UTC(2026,9,22,12);
    const move=(area:string,now:number)=>updateFirstPactProgress(player,p=>({...p,journey:{
        ...(p.journey??newJourney()),scene:null,position:{area,x:58,y:32}
    }}),now);
    const first=(await move('floodbell-road',noon)).journey!.wildVisit!;
    assert.equal(first.templates?.length,WILD_SLOTS);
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
    const legacy={...newJourney(),revision:7,scene:null,position:{area,x:80,y:34},wildVisit};
    await kv.set('first-pact:'+player,{...createFirstPactProgress(),journey:legacy});
    const recovered=(await world.actJourney(player,{},{action:'journey-state'},now)).journey!;
    assert.equal(recovered.revision,legacy.revision);
    assert.equal(recovered.wildVisit?.enteredAt,wildVisit.enteredAt);
    assert.deepEqual(recovered.wildVisit?.slots,wildVisit.slots);
    assert.equal(recovered.wildVisit?.templates?.[1],meadowSlot(area,1,[1])!.template);
    assert.equal(recovered.wildVisit?.templates?.[0],meadowSlot(area,0,[])!.template);
    const tomorrow=(await world.actJourney(player,{},{action:'journey-state'},now+86400000)).journey!;
    assert.equal(tomorrow.revision,8);
    assert.deepEqual(tomorrow.wildVisit?.slots,{});
});

test('a pending binding blocks a handler fight and a refuge save releases its orphaned encounter',async()=>{
    const {readActivePetEncounter}=await import('../pet/_active-encounter.js');
    const {petEncounterActiveKey,petEncounterRequestKey}=await import('../pet/_encounter-pointer.js');
    const player='refugevisitor', token='aaaabbbbccccdddd', requestId='refugerequest';
    const active={playerName:player,token,requestId,outcome:'hit',journeyArea:'floodbell-road',sector:0,mintedAt:Date.now(),pet:{id:'standard-0'}};
    const j={...newJourney(),scene:null,position:{area:active.journeyArea,x:58,y:32},wildVisit:{enteredAt:Date.now(),slots:{0:token}}};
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
        const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),position:{area:'floodbell-road',x:58+i,y:32}};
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
        position:{area:'floodbell-road',x:59,y:32}};
    for(const name of [walker,friend]){
        await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
        await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
        presence.visitJourney(name,'road',j);
    }
    await inviteOnRoad(friend,walker);
    const traveler=journeyWalker(walker,j);
    const halt=await traveler.act('walk',{tiles:[[60,32],[61,32],[62,32]]});
    assert.deepEqual(halt.position,{area:'floodbell-road',x:60,y:32});
    assert.deepEqual((await world.recoverJourney(walker)).journey!.position,halt.position);
    await assert.rejects(inviteOnRoad(walker,friend),/ready companions/);
    await assert.rejects(answerRoadInvite(walker,friend,true),/moved or changed/);
    presence.visitJourney(walker,'road',halt);
    const roster=presence.visitJourney(friend,'road',j);
    assert.equal(roster.travelers.find(t=>t.name===walker)?.busy,true);
    assert.equal(await roadInvitation(walker),null);
    await assert.rejects(traveler.act('walk',{tiles:[[59,32]]}),/handler is waiting/);
    assert.deepEqual((await traveler.act('refuge')).position,j.refuge);
    assert.deepEqual(traveler.current.cleared,[]);
    presence.leaveJourney(walker,'road');presence.leaveJourney(friend,'road');
});

test('a road spar seals two loan squads into a real two-seat room and moves only the losing traveler',async()=>{
    const {inviteOnRoad,answerRoadInvite,roadInvitation}=await import('./_journey-spar.js');
    const {tacticsRoomKey,concedeTacticsSession,tacticsView}=await import('../_pet-tactics/session.js');
    const ids=['pactduelwest','pactdueleast'],party=JOURNEY_LOANS.map(id=>'loan:'+id);
    for(const [i,name] of ids.entries()){
        const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),position:{area:'floodbell-road',x:58+i,y:32}};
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
        position:{area:'floodbell-road',x:59,y:32}};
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
        const moved={...j,revision:j.revision+1,position:{...j.position,x:58}};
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
