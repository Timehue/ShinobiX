import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";
process.env.SESSION_SECRET = "first-pact-handler-authority-secret-32-bytes";

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const PLAYER = "firstpactauthority";
let handler: Handler;
let kv: typeof import("../_storage.js").kv;
let token = "";

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function post(body: Record<string, unknown>,name=PLAYER,sessionToken=token): Promise<Out> {
    const out = response();
    await handler({
        method: "POST",
        body: { playerName: name, ...body },
        headers: { "content-type": "application/json", "x-player-token": sessionToken },
        socket: { remoteAddress: "127.0.0.73" },
    } as never, out.res);
    return out.out;
}

/** The place on Slipway Road where its field note is read. */
async function besideNote() {
    const {journeyArea}=await import('../../shared/first-pact-journey-world.js');
    const [x,y]=journeyArea('floodbell-road')!.sites.find(site=>site.id==='field-note')!.tile;
    return {area:'floodbell-road',x,y};
}

before(async () => {
    ({ kv } = await import("../_storage.js"));
    token = (await import("../_auth.js")).issuePlayerToken(PLAYER)!;
    handler = (await import("./state.js")).default as unknown as Handler;
});

beforeEach(async () => {
    await kv.del(`first-pact:${PLAYER}`);
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: { name: PLAYER, level: 100, pets: [] } });
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

test('a field art comes from the saved partner and rewards each site once',async()=>{
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney}=await import('../../shared/first-pact-journey.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const pet=createOwnedPet('starter-water',{origin:'starter',instanceId:'starter-water'});
    const key='owned:'+pet.id;
    const journey={...newJourney(),scene:null,party:[key],members:[{key,level:1}],position:await besideNote()};
    await kv.set('save:'+PLAYER,{_saveVersion:1,character:{name:PLAYER,level:50,pets:[pet]}});
    await kv.set('first-pact:'+PLAYER,{...createFirstPactProgress(),journey});
    const body={action:'journey-field-art',site:'field-note',helper:key,element:'Fire',revision:0};
    assert.equal((await post({...body,helper:'owned:missing'})).statusCode,409);
    const result=await post(body);
    assert.equal(result.statusCode,200,JSON.stringify(result.body?.error));
    const saved=(result.body!.progress as ReturnType<typeof createFirstPactProgress>).journey!;
    assert.equal(saved.fieldFinds?.['floodbell-road/field-note/Water']?.xp,25);
    assert.equal(saved.members[0].xp,25);
    assert.deepEqual(saved.notes,['floodbell']);
    assert.equal(saved.roadNotes?.floodbell,'before');
    assert.equal((await post({...body,revision:saved.revision})).statusCode,409);
});

test('camp checks casts, one-time materials, resting training and known techniques',async()=>{
    const {newJourney,JOURNEY_ROADS}=await import('../../shared/first-pact-journey.js');
    const {campAction}=await import('./_journey-camp.js');
    const {campCipher,campStock}=await import('../../shared/first-pact-camp.js');
    const {kunaiFish,kunaiFlightMs}=await import('../../shared/kunai-fishing.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {journeyCompanionRecords}=await import('./_journey-battle.js');
    const pets=['starter-water','standard-1'].map((id,i)=>createOwnedPet(id,{origin:'wild',instanceId:'camp-'+i}));
    const character={name:PLAYER,level:50,pets};
    const [a,b]=pets.map(p=>'owned:'+p.id);
    const area='floodbell-road';
    let j:ReturnType<typeof newJourney>={...newJourney(),scene:null,notes:['floodbell'],party:[a],
        members:[{key:a,level:1},{key:b,level:1}],position:await besideNote()};
    const run=(task:string,extra:Record<string,unknown>={},now=1000)=>campAction(j,character,{task,...extra},now);
    assert.equal(new Set(JOURNEY_ROADS.map(r=>campCipher(r.id+'-road')!.order.join())).size,6);
    assert.throws(()=>run('rub',{answer:[]}));
    const answer=campCipher(area)!.order;
    j=run('rub',{answer});
    assert.throws(()=>run('rub',{answer}));
    j=run('fold');
    assert.throws(()=>run('fold'));
    assert.throws(()=>run('teach',{key:a}));
    j=run('teach',{key:b});
    assert.equal(j.members[1].level,2);
    assert.throws(()=>run('teach',{key:b}));
    j=run('cast');
    const seed=j.camp!.catch!.seed;
    const shot={kind:'throw' as const,at:800,x:50,y:50};
    for(let i=0;i<8;i++){
        const {x,y}=kunaiFish(seed,0,shot.at+kunaiFlightMs(shot));
        Object.assign(shot,{x,y});
    }
    const haul={seed,shots:[shot]};
    assert.throws(()=>run('haul',haul));
    assert.throws(()=>run('haul',{...haul,seed:seed+1},5000));
    j=run('haul',haul,5000);
    assert.throws(()=>run('haul',haul,5000));
    assert.throws(()=>run('cast'));
    j=run('cook');
    assert.throws(()=>run('feed',{key:b}));
    j=run('feed',{key:a});
    assert.equal(j.members[0].xp,50);
    assert.deepEqual(campStock(j.camp),{fish:0,paper:0,meals:0,charms:0});
    j.members[0].level=20;
    const art=journeyCompanionRecords(j,character)[0].arts.find(move=>!move.signature)!.name;
    assert.throws(()=>run('arts',{key:a,order:['unknown']}));
    assert.throws(()=>run('arts',{key:a,order:[art,art]}));
    j=run('arts',{key:a,order:[art]});
    assert.deepEqual(j.artOrder?.[a],[art]);
    assert.deepEqual(run('arts',{key:a,order:[]}).artOrder?.[a],[]);
});

test('the slipway display only accepts earned honors and plays the closing scene once',async()=>{
    const {newJourney,JOURNEY_ROADS,FIELD_ARTS}=await import('../../shared/first-pact-journey.js');
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const pet=createOwnedPet('starter-water',{origin:'starter',instanceId:'home'});
    const key='owned:'+pet.id;
    const j={...newJourney(),scene:null,party:[key],members:[{key,level:100}],position:{area:'home',x:6,y:6},
        finalists:[key],unbrokenClears:1,cleared:JOURNEY_ROADS.flatMap(r=>[r.id+'-habitat',r.id+'-spur-b'])};
    await kv.set('save:'+PLAYER,{_saveVersion:1,character:{name:PLAYER,level:50,pets:[pet]}});
    const state={...createFirstPactProgress(),journey:j};
    await kv.set('first-pact:'+PLAYER,state);
    const body={action:'journey-camp',task:'display',title:'Keeper of the Six Roads',revision:0};
    assert.equal((await post(body)).statusCode,409);
    const roads=JOURNEY_ROADS.map(r=>r.id+'-road');
    j.camp={fish:Object.fromEntries(roads.map(id=>[id,'Carp'])),rubbings:roads};
    j.fieldFinds=Object.fromEntries(roads.flatMap(id=>Object.keys(FIELD_ARTS).map(element=>
        [id+'/field-note/'+element,{element:element as keyof typeof FIELD_ARTS,name:'Reed',xp:0}])));
    await kv.set('first-pact:'+PLAYER,state);
    const start=await post(body);
    assert.equal(start.statusCode,200);
    const progress=(start.body!.progress as typeof state).journey;
    assert.equal(progress.camp?.display,body.title);
    assert.deepEqual(progress.scene,{id:'last-knot',page:0});
    const end=await post({action:'journey-page',revision:1,scene:'last-knot',page:0,skip:true});
    assert.equal(end.statusCode,200);
    const again=await post({...body,revision:2});
    assert.equal(again.statusCode,200);
    assert.equal((again.body!.progress as typeof state).journey.scene,null);
});

test('road gear follows the owned unlock and never transfers consumables or modifies the standard kit',async()=>{
    const {newJourney}=await import('../../shared/first-pact-journey.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {campAction}=await import('./_journey-camp.js');
    const {journeyTeam}=await import('./_journey-party.js');
    const {journeyCompanionRecords}=await import('./_journey-battle.js');
    const gear='pvp-spiked-war-harness';
    const pet={...createOwnedPet('starter-water',{origin:'starter',instanceId:'gear'}) as {id:string},trait:'Swift',
        loadout:{pvp:gear,consumable:'unused'}};
    const key='owned:'+pet.id;
    const base={...newJourney(),scene:null,party:[key],members:[{key,level:30}]};
    const character={name:PLAYER,level:50,pets:[pet],inventory:[gear]};
    const kit={task:'kit',key,useGear:true,useTrait:true};
    const equipped=campAction(base,character,kit,100);
    const team=journeyTeam(equipped,[key],character);
    assert.deepEqual(team[0].loadout,{pvp:gear});
    assert.equal(team[0].trait,'Swift');
    const standard=journeyTeam(equipped,[key],character,true)[0];
    assert.equal(standard.trait,undefined);
    assert.deepEqual(standard.loadout,{});
    const stats=journeyCompanionRecords(equipped,character)[0];
    assert.equal(stats.talent,'Swift');
    assert.ok(stats.attack>journeyCompanionRecords(base,character)[0].attack);
    const removed={...character,inventory:[]};
    assert.throws(()=>campAction(base,removed,kit,100));
    assert.deepEqual(journeyTeam(equipped,[key],removed)[0].loadout,{});
    assert.throws(()=>campAction(base,character,{...kit,useGear:'yes'},100));
});

test('road traffic leaves the desk request allowance available',async()=>{
    const name='roadanddesk',ticket=(await import('../_auth.js')).issuePlayerToken(name)!;
    await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
    for(let i=0;i<41;i++)assert.equal((await post({action:'journey-state'},name,ticket)).statusCode,200);
    assert.equal((await post({action:'state'},name,ticket)).statusCode,200);
});

test('the field party record uses the saved journey build and can be read between battles',async()=>{
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney,JOURNEY_LOANS,journeyEncounter}=await import('../../shared/first-pact-journey.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {createJourneyShowdown}=await import('./_journey-battle.js');
    const {journeyTeam}=await import('./_journey-party.js');
    const {showdownStateView}=await import('../_pet-showdown/engine.js');
    const pet={...createOwnedPet('starter-water',{origin:'wild',instanceId:'river',secureInt:min=>min}),
        nickname:'River',evolutionStage:2,rarity:'legendary',level:62};
    const character={name:PLAYER,level:50,pets:[pet]};
    const party=['owned:river',...JOURNEY_LOANS.slice(1).map(id=>'loan:'+id)];
    const levels=[7,1,20,100],members=party.map((key,i)=>({key,level:levels[i],allocation:{guard:i===0?4:0}}));
    const journey={...newJourney(),scene:null,party,members};
    const saved={...createFirstPactProgress(),journey};
    const save={_saveVersion:3,character};
    await kv.set('save:'+PLAYER,save);
    await kv.set('first-pact:'+PLAYER,saved);
    const response=await post({action:'journey-companions',party:['owned:other'],level:100});
    assert.equal(response.statusCode,200);
    const rows=response.body!.companions as import('../../shared/first-pact-journey.js').JourneyCompanionRecord[];
    const actual=showdownStateView(createJourneyShowdown(journeyEncounter('floodbell-keeper')!,journeyTeam(journey,party,character),PLAYER,'test',7)).player;
    assert.deepEqual(rows.map(r=>r.key),party);
    for(const [i,row] of rows.entries()){
        const fighter=actual[i];
        assert.deepEqual([row.name,row.level,row.role,row.element,row.hp,row.attack,row.defense,row.speed],
            [fighter.name,fighter.level,fighter.role,fighter.element,fighter.maxHp,fighter.attack,fighter.defense,fighter.speed]);
        assert.deepEqual(row.arts.map(a=>a.name),fighter.moves.filter(m=>m.abilityId!=='universal:tackle'&&(m.unlockLevel??1)<=fighter.level).map(m=>m.name));
    }
    assert.equal(rows[0].name,'River');
    assert.equal(rows[0].next?.level,10);
    assert.equal(rows[1].next?.level,5);
    assert.equal(rows[3].next,undefined);
    assert.deepEqual(await kv.get('save:'+PLAYER),save);
    assert.deepEqual(await kv.get('first-pact:'+PLAYER),saved);
    await kv.set('save:'+PLAYER,{...save,character:{...character,pets:[]}});
    const away=await post({action:'journey-companions'});
    assert.deepEqual((away.body!.companions as typeof rows).map(r=>r.key),party.slice(1));
});

test('cutover preserves the original grants and settles only proven outstanding parts under concurrent entry',async()=>{
    const {createFirstPactProgress,FIRST_PACT_DISTRICT_WRITS}=await import('../../shared/first-pact-contract.js');
    const {buildCurrencyLedgerRow,currencyLedgerKey}=await import('../_currency-ledger.js');
    const cases=[
        {label:'untouched',complete:false,partial:false,titles:[],stamp:undefined,expected:0,veteran:false},
        {label:'paid stamp with no progress',complete:false,partial:false,titles:[],stamp:{base:true,writs:false,stable:true},expected:0,veteran:false},
        {label:'partial',complete:false,partial:true,titles:['Former keeper'],stamp:undefined,expected:0,veteran:false},
        {label:'completed unpaid',complete:true,partial:false,titles:[],stamp:undefined,expected:25,veteran:true},
        {label:'all paid',complete:true,partial:false,titles:['Pactbound'],stamp:{base:true,writs:true,stable:true},expected:0,veteran:true},
        {label:'some paid',complete:true,partial:false,titles:['Pactbound'],stamp:{base:true,writs:true,stable:false},expected:5,veteran:true},
        {label:'historical title only',complete:false,partial:false,titles:['Pactbound'],stamp:undefined,expected:0,veteran:true},
    ];
    for(const [index,row] of cases.entries()){
        const name='returningpact'+index,key='first-pact:'+name,saveKey='save:'+name;
        const sessionToken=(await import('../_auth.js')).issuePlayerToken(name)!;
        if(row.complete||row.partial)await kv.set(key,{...createFirstPactProgress(),version:9,
            mainStep:row.complete?'complete':'challenge-court-menagerie',writs:FIRST_PACT_DISTRICT_WRITS.map(w=>w.id),
            stableQuest:{status:'complete',tournamentWins:3,battleProofs:[],completedAt:100}});
        const original = {_saveVersion:1,character:{name,level:50,pets:[],auraStones:30,serverTitles:row.titles,
            ...(row.stamp?{firstPactAuraPaid:row.stamp}:{})}};
        await kv.set(saveKey,original);
        const ledgerKey = currencyLedgerKey(name);
        const openingLedger = buildCurrencyLedgerRow(name,original);
        await kv.set(ledgerKey,openingLedger);
        const enter=()=>post({action:'journey-enter'},name,sessionToken);
        const replies=await Promise.all([enter(),enter()]);
        for(const reply of replies)assert.equal(reply.statusCode,200,row.label);
        const refreshed=await post({action:'journey-state'},name,sessionToken);
        assert.equal(refreshed.statusCode,200,row.label);
        const progress=refreshed.body?.progress as ReturnType<typeof createFirstPactProgress>;
        assert.equal(progress.journey?.position.area,'home',row.label);
        assert.equal(progress.journey?.veteran,row.veteran,row.label);
        assert.deepEqual(progress.journey?.cleared,[],row.label);
        const save=await kv.get<{character:{auraStones:number;serverTitles:string[];firstPactAuraPaid?:Record<string,boolean>}}>(saveKey);
        assert.ok(save,row.label);
        assert.equal(save.character.auraStones,30+row.expected,row.label);
        assert(row.titles.every(title=>save?.character.serverTitles.includes(title)),row.label);
        const ledger = await kv.get<typeof openingLedger>(ledgerKey);
        assert.ok(ledger,row.label);
        assert.equal(ledger.balances.auraStones,save.character.auraStones,row.label);
        assert.equal(ledger.seq,openingLedger.seq + (row.expected > 0 ? 1 : 0),row.label);
        if(row.label==='paid stamp with no progress')assert.deepEqual(save.character.firstPactAuraPaid,row.stamp);
        if(row.label==='historical title only')assert.deepEqual(save?.character.firstPactAuraPaid,{base:true,writs:false,stable:false,optionalHeld:true});
    }
});

test("all six regional notes settle the writ payment once the journey closes, including on an old save with extra entries", async () => {
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney,JOURNEY_ROADS}=await import('../../shared/first-pact-journey.js');
    for(const paid of [false,true]){
        const name=paid?'paidfieldnotes':'newfieldnotes', key='first-pact:'+name;
        const auth=(await import('../_auth.js')).issuePlayerToken(name)!;
        // The base part is already paid, so only the notes part can move the balance here.
        await kv.set('save:'+name,{_saveVersion:1,character:{name,level:50,pets:[],auraStones:15,
            firstPactAuraPaid:{base:true,writs:paid,stable:false}}});
        const journey={...newJourney(),scene:null,notes:['chalk',...JOURNEY_ROADS.slice(0,5).map(r=>r.id)]};
        await kv.set(key,{...createFirstPactProgress(),journey});
        const read=()=>post({action:'journey-state'},name,auth);
        const fiveNotes=await read();
        assert.equal(fiveNotes.statusCode,200);
        assert.equal(fiveNotes.body?.grantedAuraStones,undefined);
        journey.notes.push(JOURNEY_ROADS[5].id);
        await kv.set(key,{...createFirstPactProgress(),journey});
        // Owner ruling 2026-12-06: every note is in hand, but nothing pays until the journey is closed.
        // The open journey must still answer normally, not refuse for want of a grant.
        const sixNotes=await read();
        assert.equal(sixNotes.statusCode,200,'an open journey with every note still answers');
        assert.equal(sixNotes.body?.grantedAuraStones,undefined);
        assert.equal((await kv.get<{character:{auraStones:number}}>('save:'+name))?.character.auraStones,15);
        await kv.set(key,{...createFirstPactProgress(),journey:{...journey,closed:true}});
        for(const result of await Promise.all([read(),read()]))assert.equal(result.statusCode,200);
        assert.equal((await read()).body?.grantedAuraStones,undefined);
        const save=await kv.get<{character:{auraStones:number;firstPactAuraPaid:{writs:boolean}}}>('save:'+name);
        assert.equal(save?.character.auraStones,paid?15:20);
        assert.equal(save?.character.firstPactAuraPaid.writs,true);
    }
});

test("a closed journey earns The Withheld with every road note and one spur won on every road", async () => {
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney,JOURNEY_ROADS}=await import('../../shared/first-pact-journey.js');
    const name='withheldjourney',key='first-pact:'+name;
    const auth=(await import('../_auth.js')).issuePlayerToken(name)!;
    await kv.set('save:'+name,{_saveVersion:1,character:{name,level:50,pets:[],auraStones:0,serverTitles:[]}});
    const read=()=>post({action:'journey-state'},name,auth);
    const notes=JOURNEY_ROADS.map(r=>r.id);
    // Alternate spur-a and spur-b, so either spur of a road counts.
    const spurs=JOURNEY_ROADS.map((r,i)=>r.id+(i%2?'-spur-b':'-spur-a'));
    const journey={...newJourney(),scene:null,notes,cleared:spurs.slice(0,5),closed:true};
    await kv.set(key,{...createFirstPactProgress(),journey});
    const partial=await read();
    assert.equal(partial.statusCode,200);
    assert.deepEqual(partial.body?.grantedTitles,['Pactbound'],'a road without a spur leaves the title unearned');
    await kv.set(key,{...createFirstPactProgress(),journey:{...journey,cleared:spurs}});
    const full=await read();
    assert.deepEqual(full.body?.grantedTitles,['The Withheld']);
    assert.equal((await read()).body?.grantedTitles,undefined,'credited once');
    const save=await kv.get<{character:{serverTitles:string[]}}>('save:'+name);
    assert.deepEqual(save?.character.serverTitles,['Pactbound','The Withheld']);
    // Not before the journey is closed, even with every goal met.
    const early='withheldopen',earlyAuth=(await import('../_auth.js')).issuePlayerToken(early)!;
    await kv.set('save:'+early,{_saveVersion:1,character:{name:early,level:50,pets:[],auraStones:0,serverTitles:[]}});
    await kv.set('first-pact:'+early,{...createFirstPactProgress(),journey:{...journey,cleared:spurs,closed:false}});
    const open=await post({action:'journey-state'},early,earlyAuth);
    assert.equal(open.statusCode,200,'an open journey with every goal met still answers');
    assert.equal(open.body?.grantedTitles,undefined);
    assert.equal(open.body?.grantedAuraStones,undefined);
    assert.deepEqual((await kv.get<{character:{serverTitles:string[]}}>('save:'+early))?.character.serverTitles,[]);
});

test("the Celestial crossing enforces level 50 from the stored save", async () => {
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: { name: PLAYER, level: 49, pets: [] } });
    const denied = await post({ action: "journey-enter" });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body?.requiredLevel, 50);
    assert.equal(await kv.get(`first-pact:${PLAYER}`), null);
});

test("a clean seven-round keeper run repairs both Hard Unbroken titles without changing the veteran's balance", async () => {
    const {createFirstPactProgress, FIRST_PACT_STANDING_COURT_ROUNDS, FIRST_PACT_EXHIBITION_LENGTH,
        settleFirstPactStandingCourtRound, settleFirstPactExhibitionSummary} = await import("../../shared/first-pact-contract.js");
    const {newJourney, recordJourneyResult, JOURNEY_REPLAYS, JOURNEY_LOANS} = await import("../../shared/first-pact-journey.js");
    const name = "keeperunbroken";
    const token = (await import("../_auth.js")).issuePlayerToken(name)!;
    const progress = createFirstPactProgress();
    progress.courtStanding = 430;
    progress.journey = {...newJourney(), veteran: true};
    const party = JOURNEY_LOANS.map(id => "loan:" + id);
    for (const encounter of JOURNEY_REPLAYS) {
        const sessionId = "clear-" + encounter;
        progress.journey = recordJourneyResult({...progress.journey, fight: {sessionId, encounter, replay:"unbroken", party}},sessionId,true);
    }
    assert.equal(progress.journey.unbrokenClears,1);
    const finalSitting = FIRST_PACT_STANDING_COURT_ROUNDS.at(-1)!;
    progress.standingCourt.round = finalSitting.round;
    const court = settleFirstPactStandingCourtRound(progress,finalSitting.id,"win","sitting-clear").progress;
    const exhibition = settleFirstPactExhibitionSummary(court,"win",FIRST_PACT_EXHIBITION_LENGTH,"exhibition-clear");
    assert.equal(court.courtStanding,430);
    assert.equal(exhibition.standingPaid,0);
    assert.equal(exhibition.progress.courtStanding,430);
    await kv.set(`first-pact:${name}`,exhibition.progress);
    await kv.set(`save:${name}`,{_saveVersion:1,character:{name,level:100,pets:[],auraStones:20,serverTitles:["Pactbound"],
        firstPactAuraPaid:{base:true,writs:true,stable:false}}});
    const read = () => post({action:"journey-state"},name,token);
    const claim = await read();
    assert.equal(claim.statusCode,200);
    assert.deepEqual((claim.body?.grantedTitles as string[]).sort(),["Court Overruled","Iron Docket","Stable Champion","Unbent"].sort());
    assert.equal((claim.body?.character as {auraStones:number}).auraStones,20);
    assert.equal((await read()).body?.grantedTitles,undefined);
});

test("the closed Court campaign refuses its old story actions for every account and changes nothing", async () => {
    const { FIRST_PACT_COURT_CAMPAIGN_CLOSED } = await import("./_state.js");
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const name = "stalechronicle";
    const sessionToken = (await import("../_auth.js")).issuePlayerToken(name)!;
    await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, level: 100, pets: [], auraStones: 4 } });
    const send = (body: Record<string, unknown>) => post(body, name, sessionToken);
    const oldActions = [
        { action: "enter" },
        { action: "accept-stable-quest" },
        { action: "advance-main", beat: "meet-scribe" },
        { action: "advance-main", beat: "complete-crossing" },
        { action: "enter-finding", writId: "writ-audit" },
        { action: "visit-aftermath", aftermathId: "writ-audit" },
    ];
    const refuseAll = async (label: string) => {
        const progress = await kv.get(`first-pact:${name}`);
        const save = await kv.get(`save:${name}`);
        for (const body of oldActions) {
            const refused = await send(body);
            assert.equal(refused.statusCode, 410, `${label}: ${JSON.stringify(body)}`);
            assert.equal(refused.body?.error, FIRST_PACT_COURT_CAMPAIGN_CLOSED);
        }
        assert.deepEqual(await kv.get(`first-pact:${name}`), progress, label);
        assert.deepEqual(await kv.get(`save:${name}`), save, label);
    };
    await refuseAll("a new account");
    await kv.set(`first-pact:${name}`, {
        ...createFirstPactProgress(100), chapter: 4, mainStep: "return-to-threshold", flags: ["crossed-celestial-threshold"],
    });
    await refuseAll("an account mid-campaign");
    assert.equal((await send({ action: "journey-enter" })).statusCode, 200);
    await refuseAll("an account on the Six Shrines");
    const stale = await send({ action: "checkpoint", position: { x: 2, y: 3 } });
    assert.equal(stale.statusCode, 409);
    assert.match(String(stale.body?.error), /Chronicle has closed/);
});

test("checkpoints remain sealed until entry, and checkpoint districts are derived", async () => {
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const prematureCheckpoint = await post({ action: "checkpoint", position: { x: 68, y: 46, district: "arrival-court" } });
    assert.equal(prematureCheckpoint.statusCode, 409);

    await kv.set(`first-pact:${PLAYER}`, {
        ...createFirstPactProgress(100), mainStep: "meet-scribe-vey", flags: ["crossed-celestial-threshold"],
    });
    const checkpoint = await post({ action: "checkpoint", position: { x: 68, y: 46, district: "arrival-court" } });
    assert.equal(checkpoint.statusCode, 200);
    assert.deepEqual((checkpoint.body?.progress as { lastPosition?: unknown }).lastPosition, {
        x: 68,
        y: 46,
        district: "gateworks",
    });
});

test("a repeated completion read repairs a lost response without duplicating its reward", async () => {
    const { advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = {
        ...createFirstPactProgress(100),
        chapter: 4 as const,
        mainStep: "return-to-threshold" as const,
        flags: ["crossed-celestial-threshold"],
        mainQuest: { omens: [], battleProofs: [], pactVow: "open-road" as const },
    };
    await kv.set(`first-pact:${PLAYER}`, advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 4,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 7, serverTitles: [] },
    });

    const first = await post({ action: "state" });
    assert.equal(first.statusCode, 200);
    assert.equal(first.body?.grantedAuraStones, 15);
    assert.deepEqual(first.body?.grantedTitles, ["Pactbound", "Road Unclosed"]);
    assert.equal((first.body?.character as { auraStones?: number }).auraStones, 22);
    assert.equal(Number(first.body?._saveVersion), 5);

    // Model a lost first response by reading again: the save-locked grant writes nothing twice.
    const replay = await post({ action: "state" });
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.body?.grantedAuraStones, undefined);
    assert.equal(replay.body?.grantedTitles, undefined);
    assert.equal((replay.body?.character as { auraStones?: number }).auraStones, 22,
        "a replay still returns the authoritative character for atomic client adoption");
    assert.equal(Number(replay.body?._saveVersion), 5);
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    const character = stored?.character as { auraStones?: number; serverTitles?: string[] };
    assert.equal(character.auraStones, 22);
    assert.deepEqual(character.serverTitles, ["Pactbound", "Road Unclosed"]);
});

test("a failed completion grant is reported and the sealed completion repairs on retry", async () => {
    const { advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const,
        flags: ["crossed-celestial-threshold"] };
    await kv.set(`first-pact:${PLAYER}`, advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 9,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 3, serverTitles: [] },
    });

    const mutableKv = kv as typeof kv & { compareSet: typeof kv.compareSet };
    const compareSet = mutableKv.compareSet;
    mutableKv.compareSet = async (...args: Parameters<typeof kv.compareSet>) => {
        if (args[0] === `save:${PLAYER}`) throw new Error("injected-save-write-failure");
        return compareSet(...args);
    };
    let failed: Out;
    try {
        failed = await post({ action: "state" });
    } finally {
        mutableKv.compareSet = compareSet;
    }
    assert.equal(failed.statusCode, 503);
    assert.equal((failed.body?.progress as { mainStep?: string }).mainStep, "complete",
        "the earned story completion remains sealed while its grant is retryable");
    const beforeRepair = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.equal((beforeRepair?.character as { auraStones?: number }).auraStones, 3);

    const repaired = await post({ action: "state" });
    assert.equal(repaired.statusCode, 200);
    assert.equal(repaired.body?.grantedAuraStones, 15);
    assert.equal((repaired.body?.character as { auraStones?: number }).auraStones, 18);
    assert.equal(Number(repaired.body?._saveVersion), 10);
    const afterRepair = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.equal((afterRepair?.character as { auraStones?: number }).auraStones, 18);
});

test("writs answered after the crossing closes pay their Aura Stones once", async () => {
    // Writs stay open after the crossing, but the stones used to be keyed on
    // the first closing only, so a writ finished afterwards paid nothing.
    const { FIRST_PACT_DISTRICT_WRITS, advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress;
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 0, serverTitles: [] },
    });
    const closed = await post({ action: "state" });
    assert.equal(closed.body?.grantedAuraStones, 15);

    await kv.set(`first-pact:${PLAYER}`, { ...complete, writs: FIRST_PACT_DISTRICT_WRITS.map((writ) => writ.id) });
    const late = await post({ action: "state" });
    assert.equal(late.statusCode, 200);
    assert.equal(late.body?.grantedAuraStones, 5);
    const again = await post({ action: "state" });
    assert.equal(again.body?.grantedAuraStones, undefined, "a repeat read pays nothing");
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    const character = stored?.character as { auraStones?: number; firstPactAuraPaid?: unknown };
    assert.equal(character.auraStones, 20);
    assert.deepEqual(character.firstPactAuraPaid, { base: true, writs: true, stable: false });
});

test("a crossing closed before the paid stamp existed is not backfilled", async () => {
    const { FIRST_PACT_DISTRICT_WRITS, advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = {
        ...advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress,
        writs: FIRST_PACT_DISTRICT_WRITS.map((writ) => writ.id),
    };
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 15, serverTitles: ["Pactbound"] },
    });
    const first = await post({ action: "state" });
    assert.equal(first.statusCode, 200);
    assert.equal(first.body?.grantedAuraStones, undefined, "what was earned before the stamp is treated as paid");
    const stamped = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.deepEqual((stamped?.character as { firstPactAuraPaid?: unknown }).firstPactAuraPaid, { base: true, writs: true, stable: false });

    // Anything earned after the stamp still pays.
    await kv.set(`first-pact:${PLAYER}`, { ...complete, stableQuest: { status: "complete", tournamentWins: 3, battleProofs: [], completedAt: 200 } });
    const stable = await post({ action: "state" });
    assert.equal(stable.body?.grantedAuraStones, 5);
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.equal((stored?.character as { auraStones?: number }).auraStones, 20);
});

test("a won Standing Court challenge credits its own title and no currency", async () => {
    const { advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress;
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 0, serverTitles: [] },
    });
    assert.equal((await post({ action: "state" })).body?.grantedAuraStones, 15);
    await kv.set(`first-pact:${PLAYER}`, { ...complete, standingCourt: { round: 0, best: 5, clears: 1, battleProofs: [] } });
    const cleared = await post({ action: "state" });
    assert.deepEqual(cleared.body?.grantedTitles, ["Court Overruled"]);
    assert.equal(cleared.body?.grantedAuraStones, undefined);
});

test("concurrent completion replays serialize the title receipt and currency", async () => {
    const { advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress;
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 1, serverTitles: [] },
    });

    const [left, right] = await Promise.all([post({ action: "state" }), post({ action: "state" })]);
    assert.equal(left.statusCode, 200);
    assert.equal(right.statusCode, 200);
    assert.equal(Number(left.body?.grantedAuraStones ?? 0) + Number(right.body?.grantedAuraStones ?? 0), 15);
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    const character = stored?.character as { auraStones?: number; serverTitles?: string[] };
    assert.equal(character.auraStones, 16);
    assert.deepEqual(character.serverTitles, ["Pactbound"]);
});
test('homecoming settles the sealed finalists once across refresh and a real Sanctuary withdrawal',async()=>{
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney}=await import('../../shared/first-pact-journey.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {gainServerPetXp}=await import('../pet/_progress.js');
    const {storePetInSanctuary}=await import('../pet/_sanctuary.js');
    const transfer=(await import('../pet/sanctuary-transfer.js')).default as unknown as Handler;
    const name='pactgraduation',auth=(await import('../_auth.js')).issuePlayerToken(name)!;
    function member(template:string,id:string,level:number){
        const base=createOwnedPet(template,{origin:'wild',instanceId:id,secureInt:min=>min});
        return gainServerPetXp(base,50*level*(level-1)+21);
    }
    const lead=member('standard-0','lead',23),capped=member('standard-1','capped',98);
    const absent=member('standard-2','away',30),outside=member('standard-3','outside',25);
    const finalists=['owned:lead','loan:rare-10','owned:capped','owned:away'];
    const journey={...newJourney(),finalists,finalProof:'sealed-final',scene:{id:'tower-return',page:0}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey});
    await kv.set('save:'+name,{_saveVersion:1,character:{name,level:50,pets:[lead,capped,outside]}});
    await storePetInSanctuary(name,absent,'roster');
    const closed=await post({action:'journey-page',revision:journey.revision,scene:'tower-return',page:0,skip:true,
        finalists:['owned:outside']},name,auth);
    assert.equal(closed.statusCode,200,JSON.stringify(closed.body));
    type State={pets:Record<string,unknown>[];firstPactJourneyTraining:import('../../shared/first-pact-journey.js').JourneyTrainingGrant};
    const returned=closed.body!.character as State;
    assert.deepEqual(returned.pets.map(p=>p.level),[33,100,25]);
    const grant=returned.firstPactJourneyTraining;
    assert.equal(grant.proof,'sealed-final');
    assert.deepEqual(grant.owed,['away']);
    assert.deepEqual(grant.receipts.map(r=>[r.petId,r.from,r.to,r.points]),[['lead',23,33,30],['capped',98,100,6]]);
    for(const stat of ['hp','attack','defense','speed'] as const){
        assert.equal(grant.receipts[0].statGains?.[stat],Number(returned.pets[0][stat])-Number(lead[stat]));
    }
    const reload=()=>post({action:'journey-state'},name,auth);
    const readers=await Promise.all([reload(),reload()]);
    assert.ok(readers.every(r=>r.statusCode===200&&!r.body?.grantedAuraStones));
    const withdraw=async()=>{
        const {res,out}=response();
        await transfer({method:'POST',body:{action:'to-roster',playerName:name,petId:'away'},
            headers:{'x-player-token':auth},socket:{remoteAddress:'127.0.0.73'}} as never,res);
        assert.equal(out.statusCode,200,JSON.stringify(out.body));
        return out.body!;
    };
    const first=await withdraw(),again=await withdraw();
    assert.equal(first.replayed,false);
    assert.equal(again.replayed,true);
    assert.equal((again.pet as {level:number}).level,40);
    const saved=await kv.get<{character:State}>('save:'+name);
    assert.deepEqual(saved!.character.pets.map(p=>p.level),[33,100,25,40]);
    assert.deepEqual(saved!.character.firstPactJourneyTraining.owed,[]);
    assert.deepEqual(saved!.character.firstPactJourneyTraining.receipts.map(r=>r.petId),['lead','capped','away']);
});

type GiftSave = { _saveVersion: number; character: Record<string, unknown> };
type Journey = import('../../shared/first-pact-journey.js').JourneyProgress;
const giftSave = async (name: string) => (await kv.get<GiftSave>('save:' + name))!;
/** Seals held anywhere on the save, so a grant that lands in the wrong place is still counted. */
function sealsOn(character: Record<string, unknown>) {
    const loose = (character.inventory as unknown[] | undefined ?? []).filter(id => id === 'beast-seal-worn').length;
    const stacks = (character.itemStacks as { itemId?: string; id?: string; count?: number; quantity?: number }[] | undefined ?? [])
        .filter(row => (row.itemId ?? row.id) === 'beast-seal-worn');
    return loose + stacks.reduce((sum, row) => sum + Number(row.count ?? row.quantity ?? 0), 0);
}
async function fenTraveler(name: string, patch: Partial<Journey> = {}, character: Record<string, unknown> = {}) {
    const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
    const { newJourney, recordJourneyResult } = await import('../../shared/first-pact-journey.js');
    const auth = (await import('../_auth.js')).issuePlayerToken(name)!;
    const start: Journey = { ...newJourney(), scene: null, scenes: ['doorstep'], party: ['loan:rare-24'],
        members: [{ key: 'loan:rare-24', level: 1 }], position: { area: 'home-bank', x: 24, y: 33 }, ...patch };
    const put = (journey: Journey) => kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey });
    await put(start);
    await kv.set('save:' + name, { _saveVersion: 1, character: { name, level: 50, pets: [], ...character } });
    return {
        start, put,
        send: (action: string, fields: Record<string, unknown> = {}) => post({ action: 'journey-' + action, ...fields }, name, auth),
        /** Fen's bout is over and settled, as the battle endpoint leaves it. */
        async settle(won: boolean, sessionId = 'fen-bout', from = start) {
            const journey = recordJourneyResult({ ...from, fight: { sessionId, encounter: 'fen-first', party: from.party } }, sessionId, won);
            await put(journey);
            return journey;
        },
    };
}

test("Fen's first bout gives three Worn Beast Seals, win or lose, and never before it", async () => {
    for (const won of [true, false]) {
        const name = won ? 'fengiftwin' : 'fengiftloss', fen = await fenTraveler(name, {}, { inventory: ['beast-seal-worn'], ryo: 40 });
        for (const action of ['enter', 'state']) {
            const early = await fen.send(action);
            assert.equal(early.statusCode, 200);
            assert.equal(early.body?.grantedSeals, undefined);
            assert.equal(early.body?.character, undefined);
        }
        assert.equal(sealsOn((await giftSave(name)).character), 1);
        const j = await fen.settle(won);
        const reply = await fen.send('ack-result', { revision: j.revision, sessionId: 'fen-bout' });
        assert.equal(reply.statusCode, 200, JSON.stringify(reply.body));
        assert.equal(reply.body?.grantedSeals, 3);
        const save = await giftSave(name);
        assert.equal(sealsOn(save.character), 4);
        assert.equal(save.character.firstPactSealGift, true);
        assert.equal(save.character.ryo, 40);
        assert.equal(save._saveVersion, 2);
        assert.equal(reply.body?._saveVersion, 2, 'the character and its version arrive as one pair');
        assert.deepEqual(reply.body?.character, save.character);
    }
});

test('two tabs, a lost reply and a second loss still leave exactly three seals', async () => {
    const name = 'fengifttabs', fen = await fenTraveler(name);
    const j = await fen.settle(false);
    const replies = await Promise.all([fen.send('state'), fen.send('enter'), fen.send('state'), fen.send('ack-result', { revision: j.revision, sessionId: 'fen-bout' })]);
    assert.ok(replies.every(reply => reply.statusCode === 200), JSON.stringify(replies.map(r => r.body?.error)));
    assert.equal(replies.reduce((sum, reply) => sum + Number(reply.body?.grantedSeals ?? 0), 0), 3, 'one reply announces them');
    // Say every one of those replies was lost. The next read still hands over the save, without paying.
    const later = await fen.send('state');
    const save = await giftSave(name);
    assert.equal(later.body?.grantedSeals, undefined);
    assert.deepEqual([later.body?.character, later.body?._saveVersion], [save.character, save._saveVersion]);
    assert.equal(sealsOn(save.character), 3);
    assert.equal(save._saveVersion, 2);

    const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
    const current = (await kv.get<ReturnType<typeof createFirstPactProgress>>('first-pact:' + name))!.journey!;
    const again = await fen.settle(false, 'fen-again', current);
    assert.equal((await fen.send('ack-result', { revision: again.revision, sessionId: 'fen-again' })).body?.grantedSeals, undefined);
    assert.deepEqual(await giftSave(name), save, 'a second loss writes nothing');
    // Once Tovin is beaten there is nothing left to catch up on.
    await fen.put({ ...again, lastResult: null, cleared: ['floodbell-handler'] });
    assert.equal((await fen.send('state')).body?.character, undefined);
});

test('a cleared journey pays no second gift when Fen is faced again', async () => {
    const name = 'fengiftrestart', fen = await fenTraveler(name);
    await fen.settle(true);
    assert.equal((await fen.send('state')).body?.grantedSeals, 3);
    await kv.del('first-pact:' + name);
    const fresh = await fen.send('enter');
    assert.equal((fresh.body?.progress as { journey: Journey }).journey.rival?.firstBout, 'due');
    await fen.settle(false, 'fen-restart');
    for (const action of ['enter', 'state']) assert.equal((await fen.send(action)).body?.grantedSeals, undefined);
    assert.equal(sealsOn((await giftSave(name)).character), 3);
});

test('a gift that cannot be written never holds up the journey, and is paid on the next read', async () => {
    const name = 'fengiftfailed', fen = await fenTraveler(name);
    const j = await fen.settle(false);
    const mutable = kv as typeof kv & { compareSet: typeof kv.compareSet; compareSetMany: typeof kv.compareSetMany };
    const { compareSet, compareSetMany } = mutable, quiet = console.error;
    const logged: unknown[] = [];
    mutable.compareSet = async (...args: Parameters<typeof compareSet>) => {
        if (args[0] === 'save:' + name) throw new Error('injected-save-write-failure');
        return compareSet.apply(kv, args);
    };
    mutable.compareSetMany = compareSetMany && (async (...args: Parameters<NonNullable<typeof compareSetMany>>) => {
        if (args[0].some(op => op.key === 'save:' + name && op.op === 'cas')) throw new Error('injected-save-write-failure');
        return compareSetMany.apply(kv, args);
    });
    console.error = (...args: unknown[]) => { logged.push(args[0]); };
    let failed: Out;
    try { failed = await fen.send('ack-result', { revision: j.revision, sessionId: 'fen-bout' }); }
    finally { mutable.compareSet = compareSet; mutable.compareSetMany = compareSetMany; console.error = quiet; }
    assert.equal(failed.statusCode, 200);
    assert.equal(failed.body?.grantedSeals, undefined);
    assert.equal((failed.body?.progress as { journey: Journey }).journey.lastResult, null, 'the result was still acknowledged');
    assert.ok(logged.some(line => /seals are still owed/.test(String(line))));
    assert.equal((await giftSave(name)).character.firstPactSealGift, undefined);
    assert.equal((await fen.send('state')).body?.grantedSeals, 3);
    assert.equal(sealsOn((await giftSave(name)).character), 3);
});

test('a write that landed without an answer is not paid twice', async () => {
    const name = 'fengiftunsure', fen = await fenTraveler(name);
    await fen.settle(true);
    const mutable = kv as typeof kv & { compareSet: typeof kv.compareSet };
    const compareSet = mutable.compareSet;
    let dropped = 0;
    mutable.compareSet = async (...args: Parameters<typeof compareSet>) => {
        const ok = await compareSet.apply(kv, args);
        if (args[0] === 'save:' + name) { dropped++; throw new Error('injected-lost-acknowledgement'); }
        return ok;
    };
    try { assert.equal((await fen.send('state')).statusCode, 200); }
    finally { mutable.compareSet = compareSet; }
    assert.equal(dropped, 1);
    await fen.send('enter');
    await fen.send('state');
    assert.equal(sealsOn((await giftSave(name)).character), 3);
});

test('an older journey is owed nothing, and a browser cannot write the stamp or the seals', async () => {
    const name = 'fengiftolder', fen = await fenTraveler(name, { rival: undefined, cleared: ['floodbell-handler'] });
    for (const action of ['enter', 'state']) assert.equal((await fen.send(action, { grantedSeals: 3, firstPactSealGift: false })).body?.grantedSeals, undefined);
    assert.equal(sealsOn((await giftSave(name)).character), 0);

    const { sanitizeCharacterSave } = await import('../save/[name].js');
    const base = { name, level: 50, pets: [], inventory: [], itemStacks: [] };
    const clean = (incoming: Record<string, unknown>, stored: Record<string, unknown>) =>
        (sanitizeCharacterSave({ character: { ...base, ...incoming } }, { character: { ...base, ...stored } }) as { character: Record<string, unknown> }).character;
    assert.equal(clean({ firstPactSealGift: false }, { firstPactSealGift: true }).firstPactSealGift, true, 'a paid stamp cannot be cleared');
    assert.equal(clean({}, { firstPactSealGift: true }).firstPactSealGift, true);
    assert.notEqual(clean({ firstPactSealGift: true }, {}).firstPactSealGift, true, 'nor set by a browser');
    assert.equal(sealsOn(clean({ inventory: Array(3).fill('beast-seal-worn') }, {})), 0);
});

test('the gift and the closing reward settle in one reply on the newest save', async () => {
    const name = 'fengiftclosed', fen = await fenTraveler(name, { closed: true, rival: { element: 'Fire', firstBout: 'faced' } }, { auraStones: 0, serverTitles: [] });
    const reply = await fen.send('state');
    assert.equal(reply.statusCode, 200, JSON.stringify(reply.body));
    assert.equal(reply.body?.grantedSeals, 3);
    assert.deepEqual(reply.body?.grantedTitles, ['Pactbound']);
    const save = await giftSave(name);
    assert.deepEqual([reply.body?.character, reply.body?._saveVersion], [save.character, save._saveVersion]);
    assert.equal(sealsOn(save.character), 3);
    assert.equal(save.character.auraStones, reply.body?.grantedAuraStones);
});

test('the bowls can browse the Sanctuary from anywhere, read-only and only their own', async () => {
    const { createOwnedPet } = await import('../pet/_owned-pet.js');
    const { storePetInSanctuary } = await import('../pet/_sanctuary.js');
    const name = 'browsebowls', resting = createOwnedPet('rare-24', { origin: 'wild', instanceId: 'browse' });
    const fen = await fenTraveler(name, { position: await besideNote() });
    await storePetInSanctuary(name, resting, 'roster');
    const rows = async () => Object.fromEntries(await Promise.all((await kv.keys('*' + name + '*')).filter(key => !/rate|rl:/.test(key)).sort()
        .map(async key => [key, await kv.get(key)] as const)));
    const before = await rows();
    const page = await fen.send('storage', { search: '', cursor: null });
    assert.equal(page.statusCode, 200);
    assert.deepEqual((page.body!.stored as { key: string }[]).map(row => row.key), ['owned:browse']);
    assert.deepEqual([page.body!.total, page.body!.nextCursor], [1, null]);
    assert.equal((await fen.send('party', { site: 'bowls', party: ['owned:browse'], revision: 0 })).statusCode, 409, 'choosing still needs the bowls');
    assert.deepEqual(await rows(), before);
    assert.equal((await post({ action: 'journey-storage' }, name, 'not-a-token')).statusCode, 401);
    const denied = await post({ action: 'journey-storage' }, name, token);
    assert.ok([401, 403].includes(denied.statusCode), 'another player is refused');
    assert.equal(denied.body?.stored, undefined);
});

test('replies name a stored traveler while the character they carry never holds it', async () => {
    const { createOwnedPet } = await import('../pet/_owned-pet.js');
    const { storePetInSanctuary } = await import('../pet/_sanctuary.js');
    const name = 'storedreply', key = 'owned:tide', resting = createOwnedPet('starter-water', { origin: 'starter', instanceId: 'tide' });
    const fen = await fenTraveler(name, { party: [key], members: [{ key, level: 12, xp: 5 }], rival: { firstBout: 'faced' } });
    await storePetInSanctuary(name, resting, 'roster');
    type Choice = { key: string; stored?: boolean; look?: { id: string } };
    const named = (out: Out, label: string) => {
        assert.equal(out.statusCode, 200, label + JSON.stringify(out.body?.error));
        const choice = (out.body!.journeyChoices as Choice[]).find(row => row.key === key);
        assert.equal(choice?.stored, true, label);
        assert.equal(choice?.look?.id, 'tide', label);
        if (out.body!.character) assert.deepEqual((out.body!.character as { pets: unknown[] }).pets, [], label);
    };
    const enter = await fen.send('enter', { tab: 'one' });
    named(enter, 'enter');
    assert.equal(enter.body?.grantedSeals, 3, 'this reply does carry a character');
    named(await fen.send('state', { tab: 'one' }), 'state');
    const j = (enter.body!.progress as { journey: Journey }).journey;
    const step = await fen.send('walk', { revision: j.revision, tiles: [[24, 34]] });
    named(step, 'walk');
    assert.ok((step.body!.progress as { journey: Journey }).journey.rival?.element, 'the first step settles Fen’s companion');
    const records = await fen.send('companions');
    assert.deepEqual((records.body!.companions as Choice[]).map(row => row.key), [key]);
    const techniques = (await fen.send('records')).body!.techniques as unknown[];
    assert.ok(techniques.length > 0);
    const save = await giftSave(name);
    assert.deepEqual(save.character.pets, []);
    assert.ok(!JSON.stringify(save).includes('tide'));
});
