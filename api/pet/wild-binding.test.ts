import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';
import type { ShowdownSession } from '../_pet-showdown/engine.js';
import type { ShowdownEvent, ShowdownPetView, ShowdownStateView } from '../../shared/pet-showdown-contract.js';
import type { WildTrainingProof } from '../first-pact/_journey-wild-experience.js';
import type { JourneyExperience } from '../../shared/first-pact-experience.js';
import { JOURNEY_LOANS, type JourneyProgress, type JourneyWildTraining } from '../../shared/first-pact-journey.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'wild-binding-test-secret';

type Handler = (req: never, res: never) => Promise<unknown>;
type Json = Record<string, unknown>;
const player = 'wildbindingtester';
const token = 'wildbindingtoken001';
const requestId = 'wildbindingrequest001';
const exploreId = 'wildbindingexplore001';
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let wildHandler: Handler;
let befriendHandler: Handler;
let purchaseHandler: Handler;
let declineHandler: Handler;
let catalog: typeof import('./_catalog.js').PET_CATALOG;
let resetLimits: typeof import('../_ratelimit.js').__resetRateLimitsForTest;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ PET_CATALOG: catalog } = await import('./_catalog.js'));
    ({ __resetRateLimitsForTest: resetLimits } = await import('../_ratelimit.js'));
    wildHandler = (await import('./wild-binding.js')).default as unknown as Handler;
    befriendHandler = (await import('./befriend.js')).default as unknown as Handler;
    purchaseHandler = (await import('../shop/purchase.js')).default as unknown as Handler;
    declineHandler = (await import('./encounter-decline.js')).default as unknown as Handler;
});

/** Capture the discovery's pet, but fail the discovery close once, the way a
 * lock timeout or a restart after the battle saved would. */
async function captureWithFailedDiscoveryClose(attemptId: string) {
    assert.equal((await post(wildHandler, { action: 'start', petId: 'owned-fox-001' })).status, 200);
    const realDel = kv.del.bind(kv);
    let failed = false;
    kv.del = (async (...keys: string[]) => {
        if (!failed && keys.includes(`pet-encounter:${player}:${token}`)) {
            failed = true;
            throw new Error('simulated storage failure');
        }
        return realDel(...keys);
    }) as typeof kv.del;
    try {
        const captured = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId });
        assert.equal(captured.status, 500, 'the close failure surfaces as an error');
    } finally {
        kv.del = realDel;
    }
    assert.equal(failed, true);
    const battle = await kv.get<Record<string, unknown>>(`pet:wild-binding:${player}:${token}`);
    assert.equal(battle?.finished, true, 'the capture itself committed');
    assert.ok(await kv.get(`pet-encounter-active:${player}`), 'the discovery is still open and blocking Explore');
}

beforeEach(async () => {
    resetLimits();
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    const own = { ...structuredClone(catalog['standard-0']), id: 'owned-fox-001' };
    const wild = { ...structuredClone(catalog['standard-1']), id: 'standard-1-17500000' };
    await kv.set(`save:${player}`, {
        character: {
            name: player, level: 1, xp: 0, ryo: 100,
            pets: [own], itemStacks: [{ itemId: 'beast-seal-reinforced', count: 1 }],
            redeemedPetEncounters: [], redeemedSectorExplorations: [{ id: exploreId }],
        },
    });
    await kv.set(`pet-encounter-active:${player}`, {
        playerName: player, requestId, outcome: 'hit', token, pet: wild,
        battleRequired: true, sector: 1, mintedAt: Date.now(),
    });
    await kv.set(`pet-encounter:${player}:${token}`, {
        playerName: player, token, pet: wild, battleRequired: true,
        sector: 1, exploreReceiptId: exploreId, requestId, mintedAt: Date.now(),
    });
    await kv.set(`pet-encounter-request:${player}:${requestId}`, {
        version: 1, playerName: player, requestId, sector: 1,
        day: new Date().toISOString().slice(0, 10), mintedAt: Date.now(),
        token, pet: wild, battleRequired: true,
    });
});

async function post(handler: Handler, body: Json, headers: Record<string, string> = {}): Promise<{ status: number; body: Json }> {
    const output: { status: number; body: Json } = { status: 200, body: {} };
    const res = {
        setHeader: () => res,
        status: (code: number) => { output.status = code; return res; },
        json: (value: Json) => { output.body = value; return res; },
        end: () => res,
    };
    await handler({
        method: 'POST', body: { playerName: player, token, ...body },
        headers: { 'content-type': 'application/json', 'x-player-token': issuePlayerToken(player), ...headers },
        socket: { remoteAddress: '127.0.0.83' },
    } as never, res as never);
    return output;
}

type RoadSession = ShowdownSession & { wild: { resolve: number; party?: true; journeyProof?: WildTrainingProof; pet: Json } };
type WildReply = { winPreview?: JourneyExperience; winPreviews?: Record<string, JourneyExperience>; training?: JourneyWildTraining;
    resolvePercent: number; seals: Array<{ id: string; count: number }> };
const LOAN = 'loan:' + JOURNEY_LOANS[0];

/** A journey standing beside slot 2 of Slipway Road, with the encounter open. */
async function onTheRoad(options: { pets?: Array<[id: string, level: number]>; stored?: string[]; loan?: boolean; cleared?: string[]; xp?: number;
    character?: Json; visit?: Json; journey?: Partial<JourneyProgress> } = {}) {
    const { pets = [['ash', 5], ['birch', 5], ['cedar', 5]], stored = [], loan, cleared = ['floodbell-handler'], xp } = options;
    const { openMeadowBinding } = await import('../first-pact/_journey-binding.js');
    const { newJourney } = await import('../../shared/first-pact-journey.js');
    const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
    const { meadowSlot } = await import('../../shared/first-pact-meadows.js');
    const { readFirstPactProgress } = await import('../first-pact/_state.js');
    const { storePetInSanctuary } = await import('./_sanctuary.js');
    const area = 'floodbell-road', slot = 2, templates = ['standard-16', 'standard-35', 'standard-9', 'standard-3', 'standard-46'];
    const [x, y] = meadowSlot(area, slot, [], templates)!.home;
    const own = (id: string) => ({ ...structuredClone(catalog['standard-0']), templateId: 'standard-0', id, nickname: id });
    const save = (await kv.get<{ character: Json }>('save:' + player))!;
    await kv.set('save:' + player, { ...save, character: { ...save.character, redeemedPetEncounters: ['previous-wild-token'],
        itemStacks: [{ itemId: 'beast-seal-reinforced', count: 5 }],
        pets: pets.filter(([id]) => !stored.includes(id)).map(([id]) => own(id)), ...options.character } });
    for (const id of stored) await storePetInSanctuary(player, own(id), 'wild');
    const members = [...pets.map(([id, level]) => ({ key: 'owned:' + id, level, ...(xp !== undefined && { xp }) })), ...(loan ? [{ key: LOAN, level: 5 }] : [])];
    const journey = { ...newJourney(), position: { area, x, y }, scene: null, cleared, members, party: members.map(m => m.key),
        wildVisit: { enteredAt: 0, slots: {}, rareSlots: [], templates, levels: [2, 2, 5, 4, 6], ...options.visit }, ...options.journey } as JourneyProgress;
    await kv.del('pet-encounter-active:' + player);
    await kv.set('first-pact:' + player, { ...createFirstPactProgress(), journey });
    const { binding } = await openMeadowBinding(player, area, slot, 0);
    const t = binding.token, key = 'pet:wild-binding:' + player + ':' + t;
    return {
        token: t, pet: binding.pet as Json, encounterKey: 'pet-encounter:' + player + ':' + t,
        journey: async () => (await readFirstPactProgress(player)).journey!,
        start: (petId = '') => post(wildHandler, { action: 'start', token: t, petId }),
        turn: (expectedRound: number, commands: unknown) => post(wildHandler, { action: 'turn', token: t, expectedRound, commands }),
        capture: (attemptId: string) => post(wildHandler, { action: 'capture', token: t, sealId: 'beast-seal-reinforced', attemptId }),
        session: async () => (await kv.get<RoadSession>(key))!,
        change: async (edit: (session: RoadSession) => void) => {
            const session = (await kv.get<RoadSession>(key))!;
            edit(session);
            await kv.set(key, session);
        },
        seals: async () => ((await kv.get<{ character: { itemStacks: Array<{ itemId: string; count: number }> } }>('save:' + player))!
            .character.itemStacks.find(row => row.itemId === 'beast-seal-reinforced')?.count ?? 0),
    };
}
type Road = Awaited<ReturnType<typeof onTheRoad>>;
const view = (reply: { body: Json }) => reply.body.state as ShowdownStateView;
const wildOf = (reply: { body: Json }) => reply.body.wild as WildReply;
const eventsOf = (reply: { body: Json }) => reply.body.events as ShowdownEvent[];
/** Leave the companion in the field with one point of health before a poison it cannot survive. */
async function fellActive(road: Road) {
    const { round } = await road.session();
    await road.change(session => {
        const active = session.player.find(pet => !pet.benched && !pet.ko)!;
        active.hp = 1;
        active.statuses = [{ kind: 'burn', rounds: 5, magnitude: 50, bornRound: 0 }];
        session.enemy[0].winded = true;
    });
    const active = (await road.session()).player.find(pet => !pet.benched && !pet.ko)!.id;
    const reply = await road.turn(round, [{ kind: 'rest', petId: active }]);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal(view(reply).player.find(pet => pet.id === active)!.ko, true, active + ' fell');
    return reply;
}
/** Bring the animal to its last point of health and finish it with the companion in the field. */
async function finishAnimal(road: Road) {
    await road.change(session => {
        session.enemy[0].hp = 1;
        session.enemy[0].statuses = [{ kind: 'burn', rounds: 5, magnitude: 50, bornRound: 0 }];
        session.enemy[0].winded = true;
    });
    const session = await road.session();
    const last = await road.turn(session.round, [{ kind: 'rest', petId: session.player.find(pet => !pet.benched && !pet.ko)!.id }]);
    assert.equal(view(last).outcome, 'win', JSON.stringify(last.body));
    assert.equal(view(last).journeyWildPlace?.area, 'floodbell-road', 'the ground stays after the discovery closes');
    return last;
}

describe('server-authoritative wild binding', { concurrency: false }, () => {
    it('uses the traveling companion, accounts for one wild win and admits only the pet on that receipt', async () => {
        const { actJourney } = await import('../first-pact/_journey-world.js');
        const { openMeadowBinding } = await import('../first-pact/_journey-binding.js');
        const { newJourney, JOURNEY_LOANS } = await import('../../shared/first-pact-journey.js');
        const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
        const { meadowSlot } = await import('../../shared/first-pact-meadows.js');
        const { wildSlotLevel } = await import('../../shared/first-pact-wild-levels.js');
        const { readFirstPactProgress } = await import('../first-pact/_state.js');
        const area='floodbell-road', slot=2;
        const animal=meadowSlot(area,slot)!;
        const [x,y]=animal.home, key='loan:'+JOURNEY_LOANS[0];
        const journey={...newJourney(),position:{area,x,y},scene:null,party:[key],
            cleared:['floodbell-handler'], members:[{key,level:4,xp:370}]};
        await kv.del('pet-encounter-active:'+player);
        await kv.set('first-pact:'+player,{...createFirstPactProgress(),journey});
        const read=async()=>(await readFirstPactProgress(player)).journey!;
        const {binding}=await openMeadowBinding(player,area,slot,0);
        const start={action:'start',token:binding.token};
        assert.equal((await post(wildHandler,{...start,petId:'owned-fox-001'})).status,409);
        const admitted=await post(wildHandler,{...start,petId:key,level:90,xp:1000});
        assert.equal(admitted.status,200,JSON.stringify(admitted.body));
        const [lead]=((admitted.body.state as Json).player as Json[]);
        assert.equal(lead.level,4);
        const level=Number(((admitted.body.state as Json).enemy as Json[])[0].level);
        // The ground decides the level, whoever leads and whatever the browser says.
        assert.equal(level,wildSlotLevel(area,slot,(await read()).wildVisit));
        assert.equal(lead.id,key);
        assert.equal((admitted.body.wild as Json).training,undefined);
        const preview = (admitted.body.wild as Json).winPreview as Json;
        assert.equal(preview.before,370);
        assert.equal(preview.to,5);
        const resumed=await post(wildHandler,{...start,petId:'owned-fox-001'});
        assert.deepEqual((resumed.body.wild as Json).winPreview,preview);
        assert.equal((await read()).members[0].xp,370);
        const order={action:'capture',sealId:'beast-seal-reinforced',token:binding.token,attemptId:'wild_road_training'};
        // The capture and its battle result commit together, so the write that
        // can still be lost is the journey's. The next call must reconstruct
        // the invitation from the pet already in the save.
        const realCas = kv.compareSet;
        let interrupted = false;
        kv.compareSet = (async (...args: Parameters<typeof realCas>) => {
            if (!interrupted && args[0] === 'first-pact:' + player) {
                interrupted = true;
                throw new Error('simulated journey write failure');
            }
            return realCas.apply(kv, args);
        }) as typeof kv.compareSet;
        try {
            assert.equal((await post(wildHandler,order)).status,500);
        } finally {
            kv.compareSet = realCas;
        }
        assert.ok(interrupted);
        assert.equal((await read()).members[0].level,4);
        const beforeRetry = await kv.get<{character:Json}>('save:'+player);
        const capture=await post(wildHandler,order);
        assert.equal(capture.status,200,JSON.stringify(capture.body));
        assert.equal((capture.body.capture as Json).replayed,true);
        assert.deepEqual((await kv.get<{character:Json}>('save:'+player))?.character,beforeRetry?.character);
        const won=await read();
        assert.equal(won.members[0].level,5);
        assert.equal(won.lastWild?.gain?.before,370);
        assert.deepEqual(won.lastWild?.gain,preview);
        assert.equal((capture.body.wild as Json).winPreview,undefined);
        assert.equal(won.members.find(member=>member.key===won.lastWild?.recruit)?.level,level);
        assert.equal(((capture.body.capture as Json).pet as Json).level,1);
        const {first,...tally}=won.sightings![animal.template];
        assert.deepEqual(tally,{name:binding.pet.name,seen:1,bound:1,defeated:0});
        assert.equal(first?.area,'floodbell-road');
        const recruit='owned:'+binding.pet.id;
        assert.equal(won.lastWild?.recruit,recruit);
        assert.deepEqual((await post(wildHandler,order)).body.wild,capture.body.wild);
        await post(wildHandler,{action:'state',token:binding.token});
        assert.deepEqual(await read(),won);
        const character=(await kv.get<{character:Json}>('save:'+player))!.character;
        const request={action:'journey-recruit',revision:won.revision,recruit};
        await assert.rejects(actJourney(player,character,{...request,recruit:'owned:owned-fox-001'}),/ready to travel/);
        const added=(await actJourney(player,character,request)).journey!;
        assert.deepEqual(added.party,[key,recruit]);
        assert.equal(added.members.find(m=>m.key===recruit)?.level,level);
        assert.deepEqual(added.members[0],won.members[0]);
        await assert.rejects(actJourney(player,character,{...request,revision:added.revision}),/ready to travel/);
        await post(wildHandler,order);
        assert.deepEqual((await read()).members,added.members);
    });

    it('admits an Avatar winner and keeps one bindable grove visitor through re-entry, midnight and replay',async()=>{
        const {actJourney}=await import('../first-pact/_journey-world.js');
        const {openMeadowBinding}=await import('../first-pact/_journey-binding.js');
        const {GROVE_AREA,groveDay}=await import('../../shared/first-pact-grove.js');
        const {newJourney}=await import('../../shared/first-pact-journey.js');
        const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
        const now=Date.UTC(2026,10,27,23,59),tomorrow=now+60_000,key='first-pact:'+player;
        const gate={area:'tournament',x:111,y:47};
        const journey={...newJourney(),position:gate,refuge:gate,scene:null,scenes:['tournament-arrival'],party:['owned:owned-fox-001']};
        const base={...createFirstPactProgress(now),journey};
        await kv.del('pet-encounter-active:'+player);
        await kv.set(key,base);
        const enter={action:'journey-interact',revision:0,site:'to-'+GROVE_AREA};
        await assert.rejects(actJourney(player,{},enter,now),/beaten the Avatar/);
        await kv.set(key,{...base,journey:{...journey,finalists:journey.party}});
        const arrived=(await actJourney(player,{},enter,now)).journey!;
        const visitor=arrived.groveVisitor!;
        assert.equal(visitor.day,groveDay(now));
        await assert.rejects(openMeadowBinding(player,GROVE_AREA,0,arrived.revision,now+5000),/Step into the field/);
        const left=(await actJourney(player,{},{action:'journey-interact',site:'to-tournament',revision:arrived.revision},now)).journey!;
        const again=(await actJourney(player,{},{...enter,revision:left.revision},now)).journey!;
        assert.deepEqual(again.groveVisitor,visitor);
        // Seed the one-in-ten-thousand outcome and approach it on the server's walking grid.
        await kv.set(key,{...base,journey:{...again,groveVisitor:{...visitor,template:'mythic-3'},position:{area:GROVE_AREA,x:19,y:11}}});
        await assert.rejects(openMeadowBinding(player,GROVE_AREA,1,again.revision,now+5000));
        const [a,b]=await Promise.all([1,2].map(()=>openMeadowBinding(player,GROVE_AREA,0,again.revision,now+5000)));
        assert.equal(a.binding.token,b.binding.token);
        assert.equal(a.binding.pet.name,'Solar Stag');
        const state=()=>actJourney(player,{},{action:'journey-state'},tomorrow);
        assert.equal((await state()).journey!.groveVisitor?.day,groveDay(now),'a pending encounter survives midnight');
        const start=await post(wildHandler,{action:'start',token:a.binding.token,petId:'owned-fox-001'});
        assert.equal(start.status,200);
        assert.deepEqual((start.body.state as Json).journeyWildPlace,{area:GROVE_AREA,habitat:'forest'});
        const capture={action:'capture',token:a.binding.token,sealId:'beast-seal-reinforced',attemptId:'cedar_binding_once'};
        assert.equal((await post(wildHandler,capture)).status,200);
        await post(wildHandler,capture);
        await assert.rejects(openMeadowBinding(player,GROVE_AREA,0,a.progress.journey!.revision,now+7000),/already left/);
        const saved=await kv.get<{character:{pets:Json[]}}>('save:'+player);
        assert.equal(saved!.character.pets.filter(p=>p.id===a.binding.pet.id).length,1);
        const back=(await actJourney(player,{},{action:'journey-refuge',revision:a.progress.journey!.revision},now+8000)).journey!;
        const spent=(await actJourney(player,{},{...enter,revision:back.revision},now+9000)).journey!;
        assert.equal(spent.groveVisitor?.token,a.binding.token);
        await assert.rejects(openMeadowBinding(player,GROVE_AREA,0,spent.revision,now+15000),/already left/);
        const fresh=(await state()).journey!;
        assert.equal(fresh.groveVisitor?.day,groveDay(tomorrow));
        assert.equal(fresh.groveVisitor?.token,undefined);
        assert.deepEqual((await state()).journey!.groveVisitor,fresh.groveVisitor);
    });
    for(const rare of [false,true])it('binds a '+(rare?'rare swimmer from the bank':'standard clearing pet')+' once with a Beast Seal',async()=>{
        const {openMeadowBinding}=await import('../first-pact/_journey-binding.js');
        const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
        const {newJourney}=await import('../../shared/first-pact-journey.js');
        const {meadowSlot}=await import('../../shared/first-pact-meadows.js');
        const area=rare?'reedglass-road':'floodbell-road',slot=rare?0:2;
        const rareSlots=rare?[slot]:[];
        const templates=rare?['rare-30','standard-4','standard-8','standard-33','standard-5']:['standard-16','standard-35','standard-9','standard-3','standard-46'];
        const animal=meadowSlot(area,slot,rareSlots,templates)!;
        const [x,y]=animal.home,journey={...newJourney(),position:{area,x,y},scene:null,party:['owned-fox-001'],
            wildVisit:{enteredAt:0,slots:{},rareSlots,templates}};
        const progress={...createFirstPactProgress(),journey},key='first-pact:'+player;
        await kv.del('pet-encounter-active:'+player);
        await kv.set(key,progress);
        const healthy=await kv.get<{character:Json}>('save:'+player);
        assert.ok(healthy);
        await kv.set('save:'+player,{...healthy,character:{...healthy.character,hospitalized:true}});
        await assert.rejects(openMeadowBinding(player,area,slot,0),/hospital/);
        assert.equal(await kv.get('pet-encounter-active:'+player),null);
        await kv.set('save:'+player,healthy);
        await assert.rejects(openMeadowBinding(player,area,5,0));
        await kv.set(key,{...progress,journey:{...journey,position:{area,x:x+8,y}}});
        await assert.rejects(openMeadowBinding(player,area,slot,0));
        await kv.set(key,progress);
        const {binding}=await openMeadowBinding(player,area,slot,0);
        assert.equal(binding.pet.name,catalog[animal.template].name);
        assert.equal(binding.pet.rarity,rare?'rare':'standard');
        assert.equal((await openMeadowBinding(player,area,slot,0)).binding.token,binding.token);
        const stale=await kv.get(key);
        await kv.set(key,progress);
        assert.equal((await post(wildHandler,{action:'start',token:binding.token})).status,409);
        await kv.set(key,stale);
        const started=await post(wildHandler,{action:'start',petId:'owned-fox-001',token:binding.token});
        assert.equal(started.status,200,JSON.stringify(started.body));
        const resumed=await post(wildHandler,{action:'state',token:binding.token});
        for(const response of [started,resumed])assert.deepEqual((response.body.state as Json).journeyWildPlace,{area,habitat:animal.terrain});
        const attempt={action:'capture',sealId:'beast-seal-reinforced',attemptId:'meadow_bind_once',token:binding.token};
        assert.equal((await post(wildHandler,attempt)).status,200);
        await post(wildHandler,attempt);
        const save=await kv.get<{character:{pets:Json[];itemStacks:Json[]}}>('save:'+player);
        assert.equal(save?.character.pets.filter(p=>p.id===binding.pet.id).length,1);
        assert.equal(save?.character.itemStacks.find(s=>s.itemId===attempt.sealId)?.count??0,0);
        await assert.rejects(openMeadowBinding(player,area,slot,1));
        assert.equal(await kv.get('pet-encounter-active:'+player),null);
        const {DAILY_WILD_ENCOUNTER_ATTEMPTS}=await import('./_encounter.js');
        const day=new Date().toISOString().slice(0,10);
        await kv.set('pet-encounter-attempt:'+player+':'+day,DAILY_WILD_ENCOUNTER_ATTEMPTS-1);
        await kv.set(key,progress); // Return to a fresh visit after using the last attempt.
        await assert.rejects(openMeadowBinding(player,area,slot,0),/Daily wild-pet/);
        assert.equal(await kv.get('pet-encounter-active:'+player),null);

    });
    for(const outcome of ['win','loss','decline','forfeit'] as const){
        it('releases the meadow after '+outcome+' and recovers the token after reload', async()=>{
            const {openMeadowBinding}=await import('../first-pact/_journey-binding.js');
            const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
            const {newJourney}=await import('../../shared/first-pact-journey.js');
            const {meadowSlot}=await import('../../shared/first-pact-meadows.js');
            const journeyHandler=(await import('../first-pact/state.js')).default as unknown as Handler;
            const area='floodbell-road',[x,y]=meadowSlot(area,2)!.home;
            const journey={...newJourney(),position:{area,x,y},scene:null,party:['owned-fox-001']};
            const save=await kv.get<{character:Json}>('save:'+player);
            await kv.set('save:'+player,{character:{...save!.character,level:50}});
            await kv.del('pet-encounter-active:'+player);
            await kv.set('first-pact:'+player,{...createFirstPactProgress(),journey});
            const {binding}=await openMeadowBinding(player,area,2,0);
            const t=binding.token;
            if(outcome==='decline'){
                assert.equal((await post(declineHandler,{token:t})).status,200);
            }else{
                const start={action:'start',petId:'owned-fox-001',token:t};
                assert.equal((await post(wildHandler,start)).status,200);
                const recovered=await post(journeyHandler,{action:'journey-state'});
                assert.equal((recovered.body.binding as Json)?.token,t);
                assert.equal((await post(wildHandler,start)).status,200);
                if(outcome==='forfeit')assert.equal((await post(wildHandler,{action:'forfeit',token:t})).status,200);
                else{
                    const key='pet:wild-binding:'+player+':'+t;
                    const session=(await kv.get<import('../_pet-showdown/engine.js').ShowdownSession>(key))!;
                    const loser=outcome==='win'?session.enemy[0]:session.player[0];loser.hp=1;
                    await kv.set(key,session);
                    let state:{round:number;finished:boolean;outcome?:string|null}=session;
                    for(let round=0;round<24&&!state.finished;round++){
                        const res=await post(wildHandler,{action:'turn',token:t,expectedRound:state.round,
                            commands:[{kind:outcome==='win'?'move':'guard',petId:'owned-fox-001',moveIndex:0}]});
                        assert.equal(res.status,200,JSON.stringify(res.body));
                        state=res.body.state as typeof state;
                    }
                    assert.equal(state.outcome,outcome);
                }
            }
            assert.equal(await kv.get('pet-encounter-active:'+player),null);
            const after=await post(journeyHandler,{action:'journey-state'});
            assert.equal(after.body.binding,null);
            const move=await post(journeyHandler,{action:'journey-walk',revision:1,tiles:[[x+1,y]]});
            assert.equal(move.status,200,JSON.stringify(move.body));
        });
    }
    it('connects a freshly minted discovery to a scaled battle and level-1 capture', async () => {
        const startEncounter = (await import('./encounter-start.js')).default as unknown as Handler;
        const { onlineStore } = await import('../_realtime/online-store.js');
        const priorAdmin = process.env.ADMIN_PASSWORD;
        process.env.ADMIN_PASSWORD = 'wild-binding-discovery-qa';
        onlineStore.upsert({ name: player, sector: 65, character: { level: 1 }, tile: 5 });
        try {
            await kv.del(`pet-encounter-active:${player}`, `pet-encounter:${player}:${token}`,
                `pet-encounter-request:${player}:${requestId}`);
            const save = (await kv.get<{ character: { pets: Json[] } }>(`save:${player}`))!;
            save.character.pets[0].level = 50;
            await kv.set(`save:${player}`, save);
            const found = await post(startEncounter, { requestId, sector: 65 },
                { 'x-qa-wild-hit': process.env.ADMIN_PASSWORD });
            assert.equal(found.status, 200, JSON.stringify(found.body));
            assert.equal((found.body.pet as Json).level, 1, 'discovery retains the unscaled species baseline');
            const freshToken = String(found.body.token);
            const encounterKey = `pet-encounter:${player}:${freshToken}`;
            const encounter = (await kv.get<Json>(encounterKey))!;
            assert.equal(encounter.battleRequired, true);
            // Simulate Explore settlement using the receipt already in the saved character.
            await kv.set(encounterKey, { ...encounter, exploreReceiptId: exploreId });
            const started = await post(wildHandler, { action: 'start', token: freshToken, petId: 'owned-fox-001' });
            assert.equal(started.status, 200, JSON.stringify(started.body));
            const level = Number((started.body.state as { enemy: Json[] }).enemy[0].level);
            assert.ok(level >= 30 && level <= 50);
            const captured = await post(wildHandler, { action: 'capture', token: freshToken,
                sealId: 'beast-seal-reinforced', attemptId: 'freshdiscoverycapture01' });
            assert.equal(captured.status, 200, JSON.stringify(captured.body));
            assert.equal((captured.body.capture as { pet: Json }).pet.level, 1);
            assert.equal(await kv.get(`pet-encounter-active:${player}`), null);
        } finally {
            onlineStore.remove(player);
            if (priorAdmin === undefined) delete process.env.ADMIN_PASSWORD;
            else process.env.ADMIN_PASSWORD = priorAdmin;
        }
    });

    it('a lost battle write cannot leave a captured pet in a fight that can spend a second seal', async context => {
        const key = `pet:wild-binding:${player}:${token}`;
        const save = (await kv.get<{ character: Json }>(`save:${player}`))!;
        save.character.itemStacks = [{ itemId: 'beast-seal-reinforced', count: 2 }];
        await kv.set(`save:${player}`, save);
        assert.equal((await post(wildHandler, { action: 'start', petId: 'owned-fox-001' })).status, 200);
        const set = kv.set.bind(kv);
        const commit = kv.compareSetMany!.bind(kv);
        let lostReply = false;
        context.mock.method(kv, 'set', async (...args: Parameters<typeof set>) => {
            if (args[0] === key && (args[1] as Json).finished) throw new Error('interrupted standalone battle write');
            return set(...args);
        });
        context.mock.method(kv as { compareSetMany: typeof commit }, 'compareSetMany', async (ops: Parameters<typeof commit>[0]) => {
            const committed = await commit(ops);
            if (committed && ops.some(op => op.key === key) && !lostReply) {
                lostReply = true;
                throw new Error('lost confirmation after capture commit');
            }
            return committed;
        });
        const command = { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'lostcapturecommit' };
        const captured = await post(wildHandler, command);
        assert.equal(captured.status, 200, JSON.stringify(captured.body));
        assert.equal(lostReply, true);
        const after = await kv.get<{ character: Json }>(`save:${player}`);
        assert.deepEqual(after?.character.itemStacks, [{ itemId: command.sealId, count: 1 }]);
        assert.equal((after?.character.pets as Json[]).length, 2);
        assert.equal((await kv.get<Json>(key))?.finished, true);
        const retry = await post(wildHandler, command);
        assert.equal((retry.body.capture as Json).replayed, true);
        assert.equal(retry.body._saveVersion, captured.body._saveVersion);
        assert.equal((await post(wildHandler, { ...command, attemptId: 'secondattemptafterreload' })).status, 409);
        assert.deepEqual(await kv.get(`save:${player}`), after);
    });

    it('a failed full-roster capture leaves no Sanctuary entry and the seal is still usable', async context => {
        const { listPetSanctuary } = await import('./_sanctuary.js');
        const key = `save:${player}`;
        const save = (await kv.get<{ character: Json }>(key))!;
        save.character.pets = Array.from({ length: 5 }, (_, i) => ({
            ...structuredClone(catalog['standard-0']), id: `occupied-${i}`, level: 20,
        }));
        await kv.set(key, save);
        assert.equal((await post(wildHandler, { action: 'start', petId: 'occupied-0' })).status, 200);
        const before = await kv.get(key);
        let interrupted = false;
        const stop = () => { interrupted = true; throw new Error('interrupted capture'); };
        const one = kv.compareSet.bind(kv);
        const many = kv.compareSetMany!.bind(kv);
        context.mock.method(kv, 'compareSet', async (...args: Parameters<typeof one>) =>
            args[0] === key && !interrupted ? stop() : one(...args));
        context.mock.method(kv as { compareSetMany: typeof many }, 'compareSetMany', async (ops: Parameters<typeof many>[0]) =>
            ops.some(op => op.key === key) && !interrupted ? stop() : many(ops));
        const command = { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'interruptedcapture' };
        assert.equal((await post(wildHandler, command)).status, 500);
        assert.equal(interrupted, true);
        assert.deepEqual(await kv.get(key), before);
        assert.equal((await listPetSanctuary(player)).total, 0);
        const retry = await post(wildHandler, command);
        assert.equal(retry.status, 200, JSON.stringify(retry.body));
        assert.equal((retry.body.capture as Json).destination, 'sanctuary');
        assert.equal((await listPetSanctuary(player)).total, 1);
    });

    it('stores a scaled wild capture in Sanctuary at level 1 and returns that same pet on retry', async () => {
        const { getPetFromSanctuary, listPetSanctuary } = await import('./_sanctuary.js');
        const save = (await kv.get<{ character: { pets: Json[] } }>(`save:${player}`))!;
        save.character.pets = Array.from({ length: 5 }, (_, index) => ({
            ...structuredClone(catalog['standard-0']), id: `full-roster-${index}`, level: 100,
        }));
        await kv.set(`save:${player}`, save);
        const started = await post(wildHandler, { action: 'start', petId: 'full-roster-0' });
        assert.equal(started.status, 200, JSON.stringify(started.body));
        assert.ok(Number((started.body.state as { enemy: Json[] }).enemy[0].level) >= 80);
        const body = { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'sanctuarycapture001' };
        const captured = await post(wildHandler, body);
        assert.equal(captured.status, 200, JSON.stringify(captured.body));
        const capture = captured.body.capture as { pet: Json; destination: string };
        assert.equal(capture.destination, 'sanctuary');
        assert.equal(capture.pet.level, 1);
        assert.equal(capture.pet.xp, 0);
        assert.equal(capture.pet.growthPoints, 0);
        const stored = await getPetFromSanctuary(player, String(capture.pet.id));
        assert.deepEqual(stored?.pet, capture.pet);
        const retry = await post(wildHandler, body);
        assert.equal(retry.status, 200);
        assert.deepEqual((retry.body.capture as { pet: Json }).pet, capture.pet);
        const resumed = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.deepEqual(resumed.body.capture, retry.body.capture);
        assert.equal(resumed.body._saveVersion, retry.body._saveVersion);
        assert.equal((await listPetSanctuary(player)).total, 1);
        const after = (await kv.get<typeof save>(`save:${player}`))!;
        assert.equal(after.character.pets.length, 5);
        assert.ok(after.character.pets.every((pet) => pet.level === 100));
    });

    it('seals the whole party in order, lead first, and leaves busy reserves behind', async () => {
        const road = await onTheRoad({ pets: [['ash', 5], ['birch', 9], ['cedar', 3], ['dahlia', 5]], loan: true });
        const save = (await kv.get<{ character: { pets: Json[] } }>('save:' + player))!;
        save.character.pets.find(pet => pet.id === 'cedar')!.expedition = { endsAt: Date.now() + 60_000 };
        await kv.set('save:' + player, save);

        assert.equal((await road.start('cedar')).status, 409, 'a busy lead is refused');
        assert.equal((await road.start('stranger')).status, 409);
        assert.equal(await road.session(), null);

        const started = await road.start('birch');
        assert.equal(started.status, 200, JSON.stringify(started.body));
        const state = view(started);
        assert.deepEqual(state.player.map(pet => [pet.id, pet.level, pet.benched]),
            [['birch', 9, false], ['ash', 5, true], ['dahlia', 5, true], [LOAN, 5, true]]);
        assert.equal(state.enemy[0].level, 5, 'the sealed slot level, not the lead\'s');
        assert.ok(state.attritionAt > state.turnCap);
        const session = await road.session();
        assert.deepEqual(session.participationIds, ['birch']);
        assert.equal(session.wild.party, true);
        assert.deepEqual(view(await road.start('ash')), state, 'a retry returns the same fight');
    });

    it('sends out the first ready companion when none is named', async () => {
        const road = await onTheRoad();
        const save = (await kv.get<{ character: { pets: Json[] } }>('save:' + player))!;
        save.character.pets[0].expedition = { endsAt: Date.now() + 60_000 };
        await kv.set('save:' + player, save);
        assert.deepEqual(view(await road.start()).player.map(pet => pet.id), ['birch', 'cedar']);
    });

    it('reads a level for encounters opened before levels were sealed, and ignores one from the browser', async () => {
        const { wildSlotLevel } = await import('../../shared/first-pact-wild-levels.js');
        for (const [sealed, visit, expected] of [
            [undefined, {}, 5], [undefined, { levels: undefined }, wildSlotLevel('floodbell-road', 2)],
            [400, {}, 100], [0, {}, 1], ['9', {}, 5], [2.5, {}, 5],
        ] as const) {
            const road = await onTheRoad({ visit });
            const { journeyLevel: _sealed, ...encounter } = (await kv.get<Json>(road.encounterKey))!;
            await kv.set(road.encounterKey, { ...encounter, ...(sealed !== undefined && { journeyLevel: sealed }) });
            const started = await post(wildHandler, { action: 'start', token: road.token, petId: 'ash', level: 77, journeyLevel: 77 });
            assert.equal(view(started).enemy[0].level, expected);
        }
    });

    it('a voluntary switch spends the round and leaves Resolve alone', async () => {
        const road = await onTheRoad();
        const started = await road.start('ash');
        const turned = await road.turn(0, [{ kind: 'switch', petId: 'ash', benchPetId: 'cedar' }]);
        assert.equal(view(turned).round, 1);
        assert.deepEqual(eventsOf(turned).filter(event => event.t === 'switch'),
            [{ t: 'switch', side: 'player', outId: 'ash', inId: 'cedar', reinforcement: false }]);
        assert.ok(eventsOf(turned).some(event => (event.t === 'action' || event.t === 'skip') && event.actorSide === 'enemy'), 'the animal acts');
        assert.equal(wildOf(turned).resolvePercent, wildOf(started).resolvePercent);
        assert.deepEqual((await road.session()).participationIds, ['ash', 'cedar']);
        // The new companion now takes the orders; the old one's no longer count.
        assert.deepEqual(eventsOf(await road.turn(1, [{ kind: 'rest', petId: 'ash' }])), []);
        const rested = await road.turn(1, [{ kind: 'rest', petId: 'cedar' }]);
        assert.equal(view(rested).round, 2);
        assert.ok(wildOf(rested).resolvePercent < wildOf(turned).resolvePercent);
    });

    it('counts a companion that a technique brought in, without another order', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        await road.change(session => {
            const lead = session.player[0];
            lead.speed = 9999;
            lead.moves[0] = { ...lead.moves[0], kind: 'pivot', power: 40, cost: 0, hold: 0 };
        });
        const turned = await road.turn(0, [{ kind: 'move', petId: 'ash', moveIndex: 0 }]);
        const entry = eventsOf(turned).find(event => event.t === 'switch');
        assert.ok(entry?.t === 'switch' && entry.side === 'player', JSON.stringify(turned.body.events));
        assert.ok((await road.session()).participationIds?.includes(entry.inId));
        assert.equal(wildOf(turned).winPreviews?.[entry.inId].gained, wildOf(turned).winPreviews?.ash.gained);
    });

    it('takes every kind of order for the companion that is out', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        let round = 0;
        for (const order of [{ kind: 'guard' }, { kind: 'rest' }, { kind: 'move', moveIndex: 0 }, { kind: 'super' }]) {
            await road.change(session => { for (const pet of [session.player[0], session.enemy[0]]) { pet.hp = pet.maxHp; pet.winded = false; pet.statuses = []; } });
            const reply = await road.turn(round, [{ ...order, petId: 'ash' }]);
            assert.equal(view(reply).round, ++round, order.kind);
        }
    });

    it('changes nothing for an order that does not apply', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        const refuse = async (commands: unknown, round = 0) => {
            const before = JSON.stringify(await road.session());
            const reply = await road.turn(round, commands);
            assert.equal(reply.status, 200);
            assert.deepEqual(eventsOf(reply), [], JSON.stringify(commands));
            assert.equal(JSON.stringify(await road.session()), before, JSON.stringify(commands));
        };
        for (const commands of [
            [], undefined, 'guard', [null], [{}], [{ kind: 'dance', petId: 'ash' }], [{ kind: 'move', petId: 'ash', moveIndex: 'x' }],
            [{ kind: 'rest', petId: 'birch' }], [{ kind: 'rest', petId: 'stranger' }],
            [{ kind: 'switch', petId: 'ash' }], [{ kind: 'switch', petId: 'ash', benchPetId: 'ash' }],
            [{ kind: 'switch', petId: 'ash', benchPetId: 'stranger' }], [{ kind: 'switch', petId: 'birch', benchPetId: 'cedar' }],
        ]) await refuse(commands);
        await refuse([{ kind: 'rest', petId: 'ash' }], 1);

        await fellActive(road);
        const { round } = await road.session();
        for (const commands of [
            undefined, [{ kind: 'guard', petId: 'ash' }], [{ kind: 'rest', petId: 'birch' }], [{ kind: 'move', petId: 'birch', moveIndex: 0 }],
            [{ kind: 'switch', petId: 'birch', benchPetId: 'cedar' }], [{ kind: 'switch', petId: 'ash', benchPetId: 'ash' }],
            [{ kind: 'switch', petId: 'ash', benchPetId: 'stranger' }], [{ kind: 'switch', petId: 'ash' }],
        ]) await refuse(commands, round);
    });

    it('waits for the player after a faint, and the pick costs no round, Resolve or free hit', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        const fell = await fellActive(road), { round } = view(fell);
        assert.equal(view(fell).awaitingReserve, true);
        assert.equal(view(fell).finished, false);
        assert.equal(wildOf(fell).winPreview, undefined);
        const reloaded = await post(wildHandler, { action: 'state', token: road.token });
        assert.deepEqual(view(reloaded), view(fell), 'a reload returns to the choice');

        const seals = await road.seals();
        const refused = await road.capture('pendingcapture01');
        assert.deepEqual([refused.status, refused.body.error], [409, 'Send in a companion first.']);
        assert.equal(await road.seals(), seals);

        const pick = [{ kind: 'switch', petId: 'ash', benchPetId: 'cedar' }];
        const sent = await road.turn(round, pick);
        assert.deepEqual(eventsOf(sent), [{ t: 'switch', side: 'player', outId: 'ash', inId: 'cedar', reinforcement: true }]);
        assert.equal(view(sent).round, round);
        assert.equal(view(sent).awaitingReserve, undefined);
        assert.equal(wildOf(sent).resolvePercent, wildOf(fell).resolvePercent);
        assert.deepEqual(view(sent).player.filter(pet => !pet.benched).map(pet => [pet.id, pet.hp === pet.maxHp]), [['cedar', true]]);

        const settled = JSON.stringify(await road.session());
        assert.deepEqual(eventsOf(await road.turn(round, pick)), [], 'the same pick from a second tab');
        assert.deepEqual(eventsOf(await road.turn(round, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }])), []);
        assert.equal(JSON.stringify(await road.session()), settled);
    });

    it('an empty order from an older tab sends the first living reserve', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        const { round } = view(await fellActive(road));
        assert.deepEqual(eventsOf(await road.turn(round, [])).map(event => event.t === 'switch' && event.inId), ['birch']);
    });

    it('passes the round on an empty order exactly when the battle screen has nobody to ask', async () => {
        const { wildPartyCannotAct } = await import('./wild-binding.js');
        // A plain string keeps the browser's module out of the server typecheck.
        const screen: string = '../../shinobij.client/src/lib/showdown-turn.js';
        const { promptablePets, PROMPT_CASES } = await import(screen) as {
            promptablePets: (living: readonly ShowdownPetView[], bench: number) => ShowdownPetView[];
            PROMPT_CASES: ReadonlyArray<{ name: string; skipsNextAction: boolean; canSwitchOut: boolean; livingBench: number; promptable: boolean }>;
        };
        const { showdownStateView } = await import('../_pet-showdown/engine.js');
        const status = (kind: string) => ({ kind, rounds: 3, magnitude: 1, bornRound: 0 });
        const seen = new Set<string>();
        for (const reserves of [true, false]) for (const winded of [false, true]) for (const kinds of [[], ['stun'], ['freeze'], ['movelock'], ['stun', 'movelock']]) {
            const road = await onTheRoad();
            await road.start('ash');
            await road.change(session => {
                Object.assign(session.player[0], { winded, statuses: kinds.map(status) });
                if (!reserves) for (const pet of session.player.slice(1)) pet.ko = true;
            });
            const session = await road.session(), state = showdownStateView(session);
            const living = state.player.filter(pet => !pet.benched && !pet.ko), bench = state.player.filter(pet => pet.benched && !pet.ko);
            const nobody = promptablePets(living, bench.length).length === 0;
            const label = JSON.stringify({ reserves, winded, kinds });
            assert.equal(wildPartyCannotAct(session), nobody, label);
            assert.equal(view(await road.turn(0, [])).round, nobody ? 1 : 0, label);
            const row = PROMPT_CASES.find(entry => entry.skipsNextAction === living[0].skipsNextAction
                && entry.canSwitchOut === living[0].canSwitchOut && entry.livingBench > 0 === bench.length > 0);
            if (!row) continue;
            assert.equal(nobody, !row.promptable, row.name);
            seen.add(row.name);
        }
        assert.deepEqual([...seen].sort(), PROMPT_CASES.map(row => row.name).sort(), 'every row the screen tests was reached');
    });

    it('shares the XP among those who entered, pays once, and keeps the previews honest', async () => {
        const road = await onTheRoad();
        const started = wildOf(await road.start('ash'));
        // Level five against level five: 300 alone, 180 each for two, 135 each for three.
        assert.deepEqual([started.winPreview?.gained, started.winPreviews?.ash.gained, started.winPreviews?.birch.gained], [300, 300, 180]);
        const fell = wildOf(await fellActive(road));
        assert.deepEqual([fell.winPreviews?.ash.gained, fell.winPreviews?.birch.gained], [300, 180]);
        const { round } = await road.session();
        const sent = wildOf(await road.turn(round, [{ kind: 'switch', petId: 'ash', benchPetId: 'cedar' }]));
        assert.deepEqual([sent.winPreview?.key, sent.winPreview?.gained, sent.winPreviews?.ash.gained, sent.winPreviews?.birch.gained], ['owned:cedar', 180, 180, 135]);

        // Lose the settlement after the win is saved. The next read must finish it once.
        const realDel = kv.del.bind(kv);
        kv.del = (async (...keys: string[]) => {
            if (keys.includes(road.encounterKey)) throw new Error('simulated storage failure');
            return realDel(...keys);
        }) as typeof kv.del;
        await road.change(session => Object.assign(session.enemy[0], { hp: 1, winded: true, statuses: [{ kind: 'burn', rounds: 5, magnitude: 50, bornRound: 0 }] }));
        try {
            assert.equal((await road.turn(round, [{ kind: 'rest', petId: 'cedar' }])).status, 500);
        } finally { kv.del = realDel; }
        const [first, second] = await Promise.all([1, 2].map(() => post(wildHandler, { action: 'state', token: road.token })));
        const won = await road.journey();
        assert.deepEqual(won.members.map(member => [member.key, member.level, member.xp]),
            [['owned:ash', 5, 180], ['owned:birch', 5, undefined], ['owned:cedar', 5, 180]]);
        assert.deepEqual(won.lastWild?.team?.map(row => [row.name, row.gain?.gained]), [['ash', 180], ['cedar', 180]]);
        assert.deepEqual([won.lastWild?.name, won.lastWild?.gain?.gained, won.lastWild?.wildLevel], ['ash', 180, 5]);
        for (const reply of [first, second]) {
            assert.deepEqual(wildOf(reply).training?.team, won.lastWild?.team);
            assert.equal(wildOf(reply).winPreviews, undefined);
        }
        await road.start('birch');
        assert.deepEqual(await road.journey(), won);
    });

    it('pays a pact made after a faint once, to both, whichever tab repeats it', async () => {
        const road = await onTheRoad({ character: { redeemedPetEncounters: [] } });
        await road.start('ash');
        const { round } = view(await fellActive(road));
        await road.turn(round, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }]);
        const replies = await Promise.all([1, 2].map(() => road.capture('pactafterfaint01')));
        for (const reply of replies) assert.equal((reply.body.capture as Json).success, true, JSON.stringify(reply.body));
        const won = await road.journey();
        assert.deepEqual(won.members.slice(0, 3).map(member => member.xp), [180, 180, undefined]);
        assert.equal(await road.seals(), 4);
        assert.deepEqual(won.members[3], { key: won.lastWild!.recruit, level: 5 });
    });

    it('a seal thrown before the first round pays the lead alone', async () => {
        const road = await onTheRoad({ character: { redeemedPetEncounters: [] } });
        await road.start('birch');
        assert.equal(wildOf(await road.capture('beforeroundone01')).training?.gain?.gained, 300);
        const won = await road.journey();
        assert.equal(won.lastWild?.team, undefined);
        assert.deepEqual(won.members.slice(0, 3).map(member => member.xp), [undefined, 300, undefined]);
    });

    it('a low companion can gain several levels, with the news of the level it reaches', async () => {
        const road = await onTheRoad({ pets: [['ash', 1], ['birch', 5]], xp: 90 });
        const preview = wildOf(await road.start('ash')).winPreview!;
        assert.deepEqual([preview.from, preview.to], [1, 3], 'paid as level five: 300 on top of 90');
        const proof = (await road.session()).wild.journeyProof!;
        assert.deepEqual(Object.keys(proof.party![0].news!), ['2', '3']);
        const training = wildOf(await finishAnimal(road)).training!;
        assert.deepEqual(training.statGains, proof.party![0].news![3].statGains);
        assert.ok(Number(training.statGains?.hp) > Number(proof.party![0].news![2].statGains?.hp));
        assert.deepEqual((await road.journey()).members[0], { key: 'owned:ash', level: 3, xp: 90 });

        // Two entrants earn less, so the same companion stops one level sooner.
        const { wildPartyTraining } = await import('../first-pact/_journey-wild-experience.js');
        const shared = wildPartyTraining(proof, ['birch', 'ash', 'ash', 'stranger']);
        assert.deepEqual(shared.team?.map(row => row.name), ['birch', 'ash']);
        assert.equal(shared.name, 'ash');
        assert.equal(shared.gain?.to, 2);
        assert.deepEqual(shared.statGains, proof.party![0].news![2].statGains);
    });

    it('holds trained companions and recruits to the training limit', async () => {
        const { journeyTrainingLimit } = await import('../../shared/first-pact-experience.js');
        const { earnedJourneyLevel } = await import('../../shared/first-pact-journey.js');
        const road = await onTheRoad({ cleared: [], pets: [['ash', 5], ['birch', 2], ['cedar', 2]], visit: { levels: [2, 2, 40, 4, 6] }, character: { redeemedPetEncounters: [] } });
        const j = await road.journey(), limit = journeyTrainingLimit(earnedJourneyLevel(j), false);
        assert.ok(limit < 40);
        await kv.set('first-pact:' + player, { ...(await kv.get<Json>('first-pact:' + player)),
            journey: { ...j, members: j.members.map((member, i) => i ? member : { ...member, level: limit }) } });
        const started = await road.start('ash');
        assert.equal(view(started).enemy[0].level, 40);
        assert.equal(wildOf(started).winPreview, undefined, 'the lead is already at its limit');
        assert.equal(wildOf(started).winPreviews?.ash, undefined);
        await road.turn(0, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }]);
        await road.change(session => { for (const pet of session.player) { pet.ko = false; pet.hp = pet.maxHp; } session.player[0].benched = true; session.player[1].benched = false; session.player[2].benched = true; });
        assert.equal((await road.capture('atthelimit0001')).status, 200);
        const won = await road.journey();
        assert.equal(won.lastWild?.wildLevel, limit);
        assert.equal(won.lastWild?.gain, undefined);
        assert.deepEqual(won.lastWild?.team?.map(row => [row.name, !!row.gain]), [['ash', false], ['birch', true]]);
        assert.equal(won.members.find(member => member.key === won.lastWild!.recruit)?.level, limit);
    });

    it('pays nothing for running, or when the last companion falls', async () => {
        for (const end of ['run', 'fall'] as const) {
            const road = await onTheRoad({ pets: [['ash', 5], ['birch', 5]] });
            const before = await road.journey();
            await road.start('ash');
            const { round } = view(await fellActive(road));
            if (end === 'run') assert.equal((await post(wildHandler, { action: 'forfeit', token: road.token })).status, 200);
            else {
                await road.turn(round, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }]);
                const lost = await fellActive(road);
                assert.equal(view(lost).outcome, 'loss');
                assert.equal(view(lost).slippedAway, undefined);
            }
            // Half of what each one lost comes back. Nothing else moves, and the party stays on the road.
            const health = end === 'run' ? { 'owned:ash': 500 } : { 'owned:ash': 500, 'owned:birch': 500 };
            assert.deepEqual(await road.journey(), { ...before, health, revision: before.revision + 1 });
            assert.equal(await kv.get('pet-encounter-active:' + player), null);
        }
    });

    it('an animal still standing after round 25 slips away: no win, no XP, no pact, and spent seals stay spent', async () => {
        const { SHOWDOWN_TURN_CAP } = await import('../../shared/pet-showdown-contract.js');
        for (const fallsToo of [false, true]) {
            let road: Road, before: JourneyProgress, tries = 0;
            // A seal thrown at full health nearly always fails. Start over when it holds.
            do {
                road = await onTheRoad();
                before = await road.journey();
                await road.start('ash');
                await road.change(session => { session.wild.pet.rarity = 'mythic'; });
                await road.capture('spentseal000001');
            } while ((await road.session()).finished && ++tries < 12);
            assert.equal(await road.seals(), 4);
            await road.change(session => { session.round = SHOWDOWN_TURN_CAP - 1; session.enemy[0].hp = session.enemy[0].maxHp; });
            const last = fallsToo ? await fellActive(road) : await road.turn(SHOWDOWN_TURN_CAP - 1, [{ kind: 'guard', petId: 'ash' }]);
            const state = view(last);
            assert.deepEqual([state.finished, state.slippedAway, state.awaitingReserve], [true, true, undefined]);
            assert.equal(eventsOf(last).some(event => event.t === 'dot' && event.kind === 'attrition'), false);
            assert.equal(wildOf(last).training, undefined);
            const { health, revision, ...rest } = await road.journey(), { revision: sealed, ...untouched } = before;
            assert.deepEqual(rest, untouched);
            assert.ok(revision <= sealed + 1);
            assert.ok(Object.keys(health ?? {}).every(key => key === 'owned:ash'), 'only the companion that fought can be hurt');
            if (fallsToo) assert.equal(health?.['owned:ash'], 500);
            assert.equal((await road.capture('toolatenow00001')).status, 409);
            assert.equal(await road.seals(), 4);
            assert.equal(await kv.get('pet-encounter-active:' + player), null, 'the road is free again');
            assert.equal(view(await post(wildHandler, { action: 'state', token: road.token })).slippedAway, true);
        }
    });

    const HURT = { 'owned:ash': 333, 'owned:birch': 700 };
    const healthOf = async (road: Road) => (await road.journey()).health;

    it('starts a road fight from the stored health and shows it to the player', async () => {
        const road = await onTheRoad({ journey: { health: HURT } });
        const team = view(await road.start('ash')).player, { player: pets, wild } = await road.session();
        assert.deepEqual(wild.journeyProof!.health, { 'owned:ash': 333, 'owned:birch': 700, 'owned:cedar': 1000 });
        assert.deepEqual(team.map(pet => pet.hp), pets.map(pet => pet.hp));
        assert.deepEqual(pets.map(pet => pet.hp), pets.map((pet, i) => Math.round(pet.maxHp * [.333, .7, 1][i])));
        assert.ok((await road.session()).journeyCrit, 'critical hits are sealed in the same fight');
    });

    it('opening and leaving a wild fight heals nobody and writes nothing', async () => {
        const road = await onTheRoad({ journey: { health: HURT } }), before = await road.journey();
        await road.start('ash');
        assert.equal((await post(wildHandler, { action: 'forfeit', token: road.token })).status, 200);
        assert.deepEqual(await road.journey(), before);
        assert.equal(await kv.get('pet-encounter-active:' + player), null);
    });

    it('settles health once for a win, however often the finished fight is asked about', async () => {
        const road = await onTheRoad({ journey: { health: HURT } });
        await road.start('ash');
        await road.change(session => { session.player[0].hp = 1; session.player[0].statuses = []; });
        await finishAnimal(road);
        const won = await road.journey(), { player: [ash] } = await road.session();
        // Half of what is missing would be more than ash walked in with, so 333 is the ceiling.
        assert.ok(ash.hp < ash.maxHp * .333);
        assert.deepEqual(won.health, HURT);
        assert.equal(won.members[0].xp, 300);
        await Promise.all([post(wildHandler, { action: 'state', token: road.token }), road.start('ash'), post(declineHandler, { token: road.token })]);
        assert.deepEqual(await road.journey(), won);
    });

    it('a catch keeps the party hurt and the new companion joins at full health', async () => {
        const { actJourney } = await import('../first-pact/_journey-world.js');
        const road = await onTheRoad({ character: { redeemedPetEncounters: [] }, journey: { health: { 'owned:birch': 700 } } });
        await road.start('ash');
        const { round } = view(await fellActive(road));
        await road.turn(round, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }]);
        assert.equal(((await road.capture('hurtpartycatch1')).body.capture as Json).success, true);
        const won = await road.journey(), { recruit } = won.lastWild!;
        assert.equal(won.health?.['owned:ash'], 500);
        assert.equal(won.health?.[recruit!], undefined);
        const { character } = (await kv.get<{ character: Json }>('save:' + player))!;
        const joined = (await actJourney(player, character, { action: 'journey-recruit', revision: won.revision, recruit })).journey!;
        assert.ok(joined.party.includes(recruit!));
        assert.deepEqual(joined.health, won.health, 'welcoming a companion on the road restores nobody');
    });

    it('leaving a trail settles a battle that ended before its discovery closed', async () => {
        const { updateFirstPactProgress } = await import('../first-pact/_state.js');
        for (const end of ['win', 'loss', 'slip'] as const) {
            const road = await onTheRoad(), before = await road.journey();
            await road.start('ash');
            // The battle row is finished, and the server stopped before it settled anything.
            await road.change(session => {
                session.finished = true;
                session.outcome = end === 'win' ? 'win' : 'loss';
                session.player[0].hp = 0;
                session.player[0].ko = true;
                if (end === 'slip') session.slippedAway = true;
            });
            // A journey write that fails keeps the discovery, so the next try still settles it.
            const realCas = kv.compareSet;
            kv.compareSet = (async () => { throw new Error('simulated storage failure'); }) as typeof kv.compareSet;
            try { assert.equal((await post(declineHandler, { token: road.token })).status, 500, end); } finally { kv.compareSet = realCas; }
            assert.ok(await kv.get('pet-encounter-active:' + player));
            assert.deepEqual(await road.journey(), before);

            assert.equal((await post(declineHandler, { token: road.token })).status, 200);
            const after = await road.journey();
            assert.deepEqual(after.health, { 'owned:ash': 500 }, end);
            assert.equal(after.members[0].xp, end === 'win' ? 300 : undefined);
            assert.equal(after.revision, before.revision + 1);
            assert.equal(await kv.get('pet-encounter-active:' + player), null);
            assert.equal((await post(declineHandler, { token: road.token })).body.replayed, true);
            await post(wildHandler, { action: 'state', token: road.token });
            assert.deepEqual(await road.journey(), after);

            // The journey moves on. Reading the old battle again must not hurt anyone twice.
            await updateFirstPactProgress(player, p => ({ ...p, journey: { ...p.journey!, revision: p.journey!.revision + 1, health: undefined } }));
            await post(wildHandler, { action: 'state', token: road.token });
            assert.equal(await healthOf(road), undefined);
        }
    });

    it('a road fight already open at release, or one before Tovin, leaves health alone', async () => {
        const open = await onTheRoad(), before = await open.journey();
        await open.start('ash');
        await open.change(session => { delete session.wild.journeyProof!.health; });
        await fellActive(open);
        assert.equal((await post(wildHandler, { action: 'forfeit', token: open.token })).status, 200);
        assert.deepEqual(await open.journey(), before);

        const early = await onTheRoad({ cleared: [] });
        await early.start('ash');
        assert.equal((await early.session()).wild.journeyProof!.health, undefined);
        await early.change(session => { session.player[0].hp = 1; session.player[0].statuses = []; });
        await finishAnimal(early);
        assert.equal((await early.session()).finished, true);
        assert.equal(await healthOf(early), undefined);
    });

    it('a stored reserve enters, earns, and never appears in the save', async () => {
        const road = await onTheRoad({ pets: [['ash', 5], ['birch', 5]], stored: ['birch'] });
        const started = await road.start();
        assert.deepEqual(view(started).player.map(pet => pet.id), ['ash', 'birch']);
        await road.turn(0, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }]);
        const won = await finishAnimal(road);
        assert.deepEqual(wildOf(won).training?.team?.map(row => [row.name, row.gain?.gained]), [['ash', 180], ['birch', 180]]);
        assert.deepEqual((await road.journey()).members.map(member => member.xp), [180, 180]);
        const save = (await kv.get<{ character: { pets: Json[] } }>('save:' + player))!;
        assert.deepEqual(save.character.pets.map(pet => pet.id), ['ash']);

        const leads = await onTheRoad({ pets: [['cedar', 5]], stored: ['cedar'] });
        assert.equal((await leads.start('cedar')).status, 200, 'a stored companion can lead too');
    });

    it('a catch with a full roster keeps its road level and its invitation in the Sanctuary, once', async () => {
        const { getPetFromSanctuary, listPetSanctuary } = await import('./_sanctuary.js');
        const { actJourney } = await import('../first-pact/_journey-world.js');
        const road = await onTheRoad({ pets: ['ash', 'birch', 'cedar', 'dahlia', 'elm'].map(id => [id, 5] as [string, number]),
            character: { redeemedPetEncounters: [] }, journey: { party: ['owned:ash', 'owned:birch'] } });
        await road.start('ash');
        // The grant and its battle result commit together. Lose the journey write
        // after them, so the retry has to find the stored pet.
        const realCas = kv.compareSet;
        kv.compareSet = (async (...args: Parameters<typeof realCas>) => {
            if (args[0] === 'first-pact:' + player) throw new Error('simulated journey write failure');
            return realCas.apply(kv, args);
        }) as typeof kv.compareSet;
        try { assert.equal((await road.capture('fullrosterroad1')).status, 500); } finally { kv.compareSet = realCas; }
        const caught = await road.capture('fullrosterroad1');
        assert.equal(caught.status, 200, JSON.stringify(caught.body));
        assert.equal((caught.body.capture as Json).destination, 'sanctuary');
        const id = String(road.pet.id), recruit = 'owned:' + id;
        assert.equal((await getPetFromSanctuary(player, id))?.pet.level, 1);
        const won = await road.journey();
        assert.equal(won.lastWild?.recruit, recruit);
        assert.equal(won.members.find(member => member.key === recruit)?.level, 5);
        await road.capture('fullrosterroad1');
        assert.deepEqual(await road.journey(), won);
        assert.equal((await listPetSanctuary(player)).total, 1);
        assert.equal(await road.seals(), 4);

        const { withStoredCompanions } = await import('../first-pact/_journey-storage.js');
        const { character } = (await kv.get<{ character: Json }>('save:' + player))!;
        const joined = (await actJourney(player, await withStoredCompanions(player, character, [recruit]),
            { action: 'journey-recruit', revision: won.revision, recruit })).journey!;
        assert.deepEqual(joined.party, ['owned:ash', 'owned:birch', recruit]);
        assert.equal(((await kv.get<{ character: { pets: Json[] } }>('save:' + player))!).character.pets.length, 5);
    });

    it('finishes a road battle opened before the whole party came along', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        const old = { name: 'ash', wildLevel: 4, gain: { key: 'owned:ash', from: 5, to: 5, before: 0, after: 240, gained: 240, bonus: 240, limit: 10 } };
        await road.change(session => {
            session.player = session.player.slice(0, 1);
            session.participationIds = [];
            delete session.playerChoosesReserve; delete session.animalSlipsAway; delete session.wild.party;
            const { party: _party, limit: _limit, rare: _rare, wildLevel: _level, ...proof } = session.wild.journeyProof!;
            session.wild.journeyProof = { ...proof, training: old };
        });
        const state = await post(wildHandler, { action: 'state', token: road.token });
        assert.deepEqual([wildOf(state).winPreview, wildOf(state).winPreviews], [old.gain, undefined]);
        // The old parser turns an order it does not know into a guard.
        assert.equal(view(await road.turn(0, [{ kind: 'switch', petId: 'ash', benchPetId: 'birch' }])).round, 1);
        assert.deepEqual(wildOf(await finishAnimal(road)).training, old);
        assert.equal((await road.journey()).members[0].xp, 240);
    });

    it('keeps every fight away from the road at one companion under the ordinary rules', async () => {
        const save = (await kv.get<{ character: { pets: Json[] } }>('save:' + player))!;
        save.character.pets.push({ ...structuredClone(catalog['standard-0']), id: 'second-fox' });
        await kv.set('save:' + player, save);
        const key = 'pet:wild-binding:' + player + ':' + token;
        const started = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.deepEqual(view(started).player.map(pet => pet.id), ['owned-fox-001']);
        const session = (await kv.get<RoadSession>(key))!;
        assert.deepEqual([session.playerChoosesReserve, session.animalSlipsAway, session.wild.party, session.wild.journeyProof], [undefined, undefined, undefined, undefined]);
        assert.equal(view(started).attritionAt, 14);
        assert.deepEqual([wildOf(started).winPreview, wildOf(started).winPreviews], [undefined, undefined]);
        // A switch, a wrong id and an empty order all still pass the round on guard.
        let round = 0;
        for (const commands of [[{ kind: 'switch', petId: 'owned-fox-001', benchPetId: 'second-fox' }], [{ kind: 'rest', petId: 'second-fox' }], []]) {
            await kv.set(key, { ...(await kv.get<RoadSession>(key))!, player: session.player });
            const reply = await post(wildHandler, { action: 'turn', expectedRound: round, commands });
            assert.equal(view(reply).round, ++round);
            assert.equal(view(reply).player.length, 1);
        }
    });

    it('scales to the selected companion, seals the roll across retries, and captures at level 1', async () => {
        const save = (await kv.get<{ character: { level: number; pets: Json[] } }>(`save:${player}`))!;
        save.character.pets.push({ ...structuredClone(catalog['standard-0']), id: 'high-level-fox', level: 100 });
        await kv.set(`save:${player}`, save);
        const started = await post(wildHandler, { action: 'start', petId: 'high-level-fox', level: 1 });
        assert.equal(started.status, 200, JSON.stringify(started.body));
        const enemy = (started.body.state as { enemy: Json[] }).enemy[0];
        const level = Number(enemy.level);
        assert.ok(level >= 80 && level <= 100, `unexpected wild level ${level}`);

        const session = (await kv.get<{ enemy: Json[]; wild: { pet: Json } }>(`pet:wild-binding:${player}:${token}`))!;
        assert.equal(session.wild.pet.level, level);
        assert.ok(Number(enemy.maxHp) > Number(catalog['standard-1'].hp), 'wild combat health grows with its level');
        const reopened = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(reopened.status, 200);
        assert.deepEqual(reopened.body.state, started.body.state, 'changing the selected pet cannot reroll an existing battle');

        const weakened = await post(wildHandler, { action: 'turn', expectedRound: 0,
            commands: [{ kind: 'move', petId: 'high-level-fox', moveIndex: 0 }] });
        assert.equal(weakened.status, 200, JSON.stringify(weakened.body));
        const wounded = (weakened.body.state as { enemy: Json[] }).enemy[0];
        assert.ok(Number(wounded.hp) > 0, 'the leveled wild pet survives a basic attack');
        assert.ok(Number(wounded.hp) < Number(wounded.maxHp), 'the companion can weaken it for capture');

        const captured = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'leveledcapture001' });
        assert.equal(captured.status, 200, JSON.stringify(captured.body));
        const reward = (captured.body.capture as { pet: Json }).pet;
        assert.equal(reward.level, 1);
        assert.equal(reward.xp, 0);
        assert.equal(reward.growthPoints, 0);
        const saved = (await kv.get<{ character: { pets: Json[] } }>(`save:${player}`))!;
        assert.equal(saved.character.pets.find((pet) => pet.id === reward.id)?.level, 1);
        const retry = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'leveledcapture001' });
        assert.equal((retry.body.capture as { pet: Json }).pet.level, 1);
    });

    it('lets a training companion enter and leave a wild battle without changing its training', async () => {
        const save = (await kv.get<{ character: { pets: Json[] } }>(`save:${player}`))!;
        const training = { type: 'strength', endsAt: Date.now() + 60_000, sealedXp: 30 };
        save.character.pets[0].training = training;
        await kv.set(`save:${player}`, save);
        const started = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(started.status, 200, JSON.stringify(started.body));
        assert.equal((await post(wildHandler, { action: 'forfeit' })).status, 200);
        const after = (await kv.get<typeof save>(`save:${player}`))!;
        assert.deepEqual(after.character.pets[0].training, training);
    });

    it('keeps expedition companions out of wild battles without consuming the encounter', async () => {
        const save = (await kv.get<{ character: { pets: Json[] } }>(`save:${player}`))!;
        save.character.pets[0].expedition = { endsAt: Date.now() + 60_000 };
        await kv.set(`save:${player}`, save);
        const started = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(started.status, 409);
        assert.match(String(started.body.error), /expedition/);
        assert.equal(await kv.get(`pet:wild-binding:${player}:${token}`), null);
        assert.ok(await kv.get(`pet-encounter-active:${player}`));
    });

    it('carries a bulk shop purchase into the encounter and spends one seal on capture', async () => {
        const save = await kv.get<Record<string, unknown>>(`save:${player}`);
        await kv.set(`save:${player}`, { ...save, character: { ...(save?.character as Record<string, unknown>), ryo: 40_000 } });
        const purchase = { itemId: 'beast-seal-reinforced', qty: 9, requestId: 'bulksealpurchase001' };
        const bought = await post(purchaseHandler, purchase);
        assert.equal(bought.status, 200);
        assert.equal(((bought.body.purchase as Record<string, unknown>).qty), 9);
        assert.deepEqual((bought.body.character as Record<string, unknown>).itemStacks,
            [{ itemId: 'beast-seal-reinforced', count: 10 }]);
        const replay = await post(purchaseHandler, purchase);
        assert.equal(replay.status, 200);
        assert.equal(replay.body.replayed, true);

        assert.equal((await post(wildHandler, { action: 'start', petId: 'owned-fox-001' })).status, 200);
        const captured = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'bulkbindattempt001' });
        assert.equal(captured.status, 200);
        assert.equal((captured.body.capture as Record<string, unknown>).success, true);
        assert.deepEqual((captured.body.character as Record<string, unknown>).itemStacks,
            [{ itemId: 'beast-seal-reinforced', count: 9 }]);
        const stored = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.deepEqual(stored.itemStacks, [{ itemId: 'beast-seal-reinforced', count: 9 }]);
    });

    it('keeps the full binding history when settling an older direct discovery', async () => {
        const record = await kv.get<Json>(`save:${player}`);
        const prior = Array.from({ length: 256 }, (_, index) => `wb:prior:attempt${index}:0`);
        await kv.set(`save:${player}`, { ...record, character: {
            ...(record?.character as Json), redeemedPetEncounters: prior,
        } });
        const key = `pet-encounter:${player}:${token}`;
        await kv.set(key, { ...await kv.get<Json>(key), battleRequired: false });
        const result = await post(befriendHandler, {});
        assert.equal(result.status, 200, JSON.stringify(result.body));
        const saved = await kv.get<Json>(`save:${player}`);
        assert.deepEqual((saved?.character as Json).redeemedPetEncounters, [...prior.slice(1), token]);
        const replay = await post(befriendHandler, {});
        assert.equal(replay.body.replayed, true);
        assert.deepEqual(await kv.get(`save:${player}`), saved);
    });

    it('requires battle for a newly rolled discovery and seals a single tutorial fight', async () => {
        const direct = await post(befriendHandler, {});
        assert.equal(direct.status, 409);
        assert.equal(direct.body.error, 'wild-battle-required');

        const first = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(first.status, 200);
        const firstWild = first.body.wild as Record<string, unknown>;
        assert.equal(firstWild.tutorial, true);
        assert.equal(firstWild.resolvePercent, 35);
        assert.equal((firstWild.seals as Array<Record<string, unknown>>)[1].available, true);
        const again = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal((again.body.state as Record<string, unknown>).sessionId, (first.body.state as Record<string, unknown>).sessionId);
    });

    it('guarantees the first bind and consumes the gifted seal exactly once across retries', async () => {
        assert.equal((await post(wildHandler, { action: 'start', petId: 'owned-fox-001' })).status, 200);
        const first = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'firstbindattempt001' });
        assert.equal(first.status, 200);
        assert.equal((first.body.capture as Record<string, unknown>).success, true);
        const saved = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.deepEqual(saved.itemStacks, []);
        assert.equal((saved.pets as unknown[]).length, 2);
        assert.equal(await kv.get(`pet-encounter-active:${player}`), null);
        assert.equal((await kv.get<Record<string, unknown>>(`pet-encounter-request:${player}:${requestId}`))?.resolution, 'befriended');

        const retry = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'firstbindattempt001' });
        assert.equal(retry.status, 200);
        assert.equal((retry.body.capture as Record<string, unknown>).replayed, true);
        assert.equal((retry.body.capture as Record<string, unknown>).destination, 'roster');
        assert.equal(((retry.body.capture as Record<string, unknown>).pet as Record<string, unknown>).id, 'standard-1-17500000');
        // Another action may reach the server after a successful throw whose reply was lost.
        for (const action of ['start', 'state', 'turn', 'forfeit']) {
            const resumed = await post(wildHandler, { action, petId: 'owned-fox-001', expectedRound: 0 });
            assert.equal(resumed.status, 200, action);
            assert.deepEqual(resumed.body.capture, retry.body.capture, action);
            assert.deepEqual(resumed.body.character, retry.body.character, action);
            assert.equal(resumed.body._saveVersion, retry.body._saveVersion, action);
        }
        const replaySave = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.equal((replaySave.pets as unknown[]).length, 2);
        assert.deepEqual(replaySave.itemStacks, []);

        // Reading an old win must not bring a released companion back.
        const current = (await kv.get<Json>(`save:${player}`))!;
        await kv.set(`save:${player}`, { ...current, _saveVersion: Number(current._saveVersion) + 1,
            character: { ...replaySave, pets: (replaySave.pets as Json[]).filter(pet => pet.id !== 'standard-1-17500000') } });
        const past = await post(wildHandler, { action: 'state' });
        assert.equal((past.body.capture as Json).destination, null);
        assert.equal((past.body.capture as Json).pet, null);
        assert.equal(past.body._saveVersion, Number(current._saveVersion) + 1);
    });

    it('lends a battle companion when a new character has no pets yet', async () => {
        const save = await kv.get<Record<string, unknown>>(`save:${player}`);
        await kv.set(`save:${player}`, { ...save, character: { ...(save?.character as Record<string, unknown>), pets: [] } });
        const started = await post(wildHandler, { action: 'start', petId: '' });
        assert.equal(started.status, 200);
        assert.equal(((started.body.state as Record<string, unknown>).player as Array<Record<string, unknown>>)[0].name, 'Guild Fox');
        assert.equal((started.body.state as { enemy: Json[] }).enemy[0].level, 1);
        assert.equal((started.body.wild as Record<string, unknown>).tutorial, true);
        const captured = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'loanerbindattempt001' });
        assert.equal((captured.body.capture as Record<string, unknown>).success, true);
        const stored = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.equal((stored.pets as unknown[]).length, 1, 'the captured pet becomes the first owned companion');
    });

    it('an old failed throw cannot replace the latest receipt or be retried as a different seal', async () => {
        const saveKey = `save:${player}`;
        const battleKey = `pet:wild-binding:${player}:${token}`;
        const save = (await kv.get<{ character: Json }>(saveKey))!;
        const old = 'earlierthrow001';
        const current = 'laterthrow00002';
        save.character.redeemedPetEncounters = ['previous-wild-token', `wb:${token}:${old}:0`, `wb:${token}:${current}:0`];
        await kv.set(saveKey, save);
        const start = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(start.status, 200);
        const battle = (await kv.get<{ wild: Json }>(battleKey))!;
        battle.wild.failedAttempts = 2;
        const sealId = 'beast-seal-reinforced';
        battle.wild.lastAttempt = { id: current, sealId, chance: 21, success: false };
        await kv.set(battleKey, battle);

        const late = await post(wildHandler, { action: 'capture', attemptId: old, sealId });
        assert.equal(late.status, 409);
        assert.deepEqual(await kv.get(battleKey), battle);
        const wrong = await post(wildHandler, { action: 'capture', attemptId: current, sealId: 'beast-seal-worn' });
        assert.equal(wrong.status, 409);
        const retry = await post(wildHandler, { action: 'capture', attemptId: current, sealId });
        assert.equal(retry.status, 200);
        assert.equal((retry.body.capture as Json).replayed, true);
        assert.equal((retry.body.capture as Json).chance, 21);
        assert.deepEqual(await kv.get(battleKey), battle);
        assert.deepEqual(await kv.get(saveKey), save);
        // A failed throw with a lost response also needs its inventory debit.
        const turn = await post(wildHandler, { action: 'turn', expectedRound: 0,
            pendingAttemptId: current, commands: [{ kind: 'guard', petId: 'owned-fox-001' }] });
        assert.deepEqual(turn.body.character, retry.body.character);
        assert.equal(turn.body._saveVersion, retry.body._saveVersion);
        assert.equal(turn.body.capture, undefined);
        const exit = await post(wildHandler, { action: 'forfeit', pendingAttemptId: current });
        assert.deepEqual(exit.body.character, retry.body.character);
        assert.equal(exit.body.capture, undefined);
    });

    it('keeps empty and full health distinct from the last and first hit', async () => {
        const open = () => post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal((await open()).status, 200);
        const key = 'pet:wild-binding:' + player + ':' + token;
        const session = (await kv.get<import('../_pet-showdown/engine.js').ShowdownSession>(key))!;
        session.enemy[0].maxHp = 500;
        for (const [hp, shown] of [[500, 100], [499, 99], [310, 62], [1, 1], [0, 0]]) {
            session.enemy[0].hp = hp;
            await kv.set(key, session);
            const reply = await open();
            assert.equal(reply.status, 200);
            assert.equal((reply.body.wild as Json).hpPercent, shown);
            assert.equal((reply.body.state as { enemy: { hp: number }[] }).enemy[0].hp, hp);
        }
    });

    it('seals critical hits on a road fight only, and never sends their dice', async () => {
        const road = await onTheRoad();
        const j = await road.journey();
        await kv.set('first-pact:' + player, { ...(await kv.get<Json>('first-pact:' + player)), journey: { ...j,
            members: j.members.map((member, i) => i ? member : { ...member, allocation: { vitality: 0, power: 0, guard: 0, agility: 12 } }) } });
        const started = await road.start('birch');
        const { rng, ...sealed } = (await road.session()).journeyCrit!;
        assert.deepEqual(sealed, { chance: { ash: .12, birch: 0, cedar: 0 }, spareWild: true });
        assert.deepEqual(view(started).player.map(pet => [pet.id, pet.critChance]), [['birch', 0], ['ash', .12], ['cedar', 0]]);
        assert.equal(view(started).enemy[0].critChance, undefined);
        for (const reply of [started, await road.start('ash'), await road.turn(0, [{ kind: 'switch', petId: 'birch', benchPetId: 'ash' }])]) {
            const text = JSON.stringify(reply.body);
            assert.equal(text.includes(String(rng)) || text.includes('journeyCrit'), false);
        }
        assert.equal((await road.session()).journeyCrit!.rng, rng, 'a reload and a switch roll nothing');
    });

    it('leaves the ordinary wild fight without critical hits', async () => {
        const started = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        const session = (await kv.get<ShowdownSession>('pet:wild-binding:' + player + ':' + token))!;
        assert.equal('journeyCrit' in session, false);
        assert.equal('critChance' in view(started).player[0], false);
    });

    it('an animal spared from a critical hit is still standing after its burn, and a seal can be thrown', async () => {
        const road = await onTheRoad();
        await road.start('ash');
        await road.change(session => {
            const [lead] = session.player, [animal] = session.enemy;
            lead.moves[0] = { ...lead.moves[0], kind: 'burn', power: 220, cost: 0, hold: 0 };
            session.journeyCrit!.chance.ash = 1;
            animal.maxHp = 2000;
            animal.winded = true;
            animal.statuses = [{ kind: 'wound', rounds: 5, magnitude: 50, bornRound: 0 }];
        });
        // Find what an ordinary hit does. The real turn has its own dice, which move a hit by up to 8% each way,
        // so leave the animal above the best ordinary roll and below the worst critical one.
        const { resolveShowdownRound } = await import('../_pet-showdown/engine.js');
        const order = { kind: 'move' as const, petId: 'ash', moveIndex: 0, targetId: '' };
        const { journeyCrit: _seal, ...plain } = structuredClone(await road.session());
        plain.enemy[0].hp = 2000;
        const action = resolveShowdownRound(plain, [{ ...order, targetId: plain.enemy[0].id }], []).find(event => event.t === 'action');
        assert.ok(action?.t === 'action');
        await road.change(session => { session.enemy[0].hp = Math.round(action.targets[0].damage * 1.25); });

        const hit = await road.turn(0, [order]);
        assert.ok(eventsOf(hit).some(event => event.t === 'action' && event.targets.some(target => target.procs?.includes('Critical'))), JSON.stringify(hit.body.events));
        assert.deepEqual([view(hit).enemy[0].hp, view(hit).finished], [1, false]);
        const seal = (hit.body.wild as { seals: Array<{ id: string; chance: number; available: boolean }> }).seals.find(row => row.id === 'beast-seal-reinforced')!;
        assert.ok(seal.available && seal.chance > 40, JSON.stringify(seal));
        const thrown = await road.capture('sparedanimal0001');
        assert.equal(thrown.status, 200, JSON.stringify(thrown.body));
        assert.equal((thrown.body.capture as Json).chance, seal.chance);
    });

    it('a standing animal at a sliver of health is never priced at zero, on the road or off it', async () => {
        await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        const key = 'pet:wild-binding:' + player + ':' + token, session = (await kv.get<RoadSession & { wild: { tutorial: boolean } }>(key))!;
        session.wild.tutorial = false;
        session.enemy[0].maxHp = 900;
        const chanceAt = async (hp: number) => {
            session.enemy[0].hp = hp;
            await kv.set(key, session);
            const reply = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
            return (reply.body.wild as { seals: Array<{ chance: number }> }).seals[4].chance;
        };
        assert.equal(await chanceAt(0), 0);
        assert.ok(await chanceAt(1) >= 90);
        assert.equal(await chanceAt(1), await chanceAt(9));
    });

    it('lets a seal be thrown at full HP at low odds, spends it, and raises the next seal after a failure', async () => {
        const save = await kv.get<Record<string, unknown>>(`save:${player}`);
        await kv.set(`save:${player}`, { ...save, character: {
            ...(save?.character as Record<string, unknown>),
            redeemedPetEncounters: ['previous-wild-token'],
        } });
        const start = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(start.status, 200);
        const wild = start.body.wild as Record<string, unknown>;
        assert.equal(wild.hpPercent, 100);
        const reinforced = (wild.seals as Array<Record<string, unknown>>).find((seal) => seal.id === 'beast-seal-reinforced');
        // Standard pet at full HP: 40 × 0.30 × 1.3 = 15.6.
        assert.equal(reinforced?.chance, 16);
        assert.equal(reinforced?.available, true);
        const attempt = await post(wildHandler, { action: 'capture', sealId: 'beast-seal-reinforced', attemptId: 'earlybindattempt001' });
        assert.equal(attempt.status, 200);
        const capture = attempt.body.capture as Record<string, unknown>;
        assert.equal(capture.chance, 16, 'the roll uses the same price the panel showed');
        const saved = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.deepEqual(saved.itemStacks, [], 'one seal is spent whether the bind holds or not');
        if (!capture.success) {
            const after = attempt.body.wild as Record<string, unknown>;
            assert.equal(after.failedAttempts, 1);
            const next = (after.seals as Array<Record<string, unknown>>).find((seal) => seal.id === 'beast-seal-reinforced');
            assert.equal(next?.chance, 21);
        }
    });

    it('advances the existing battle engine and lowers Resolve without granting a pet', async () => {
        const save = await kv.get<Record<string, unknown>>(`save:${player}`);
        await kv.set(`save:${player}`, { ...save, character: {
            ...(save?.character as Record<string, unknown>), redeemedPetEncounters: ['previous-wild-token'],
        } });
        const started = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(started.status, 200);
        const before = (started.body.wild as Record<string, unknown>).resolvePercent as number;
        const turned = await post(wildHandler, { action: 'turn', expectedRound: 0,
            commands: [{ kind: 'rest', petId: 'owned-fox-001' }] });
        assert.equal(turned.status, 200);
        assert.ok(((turned.body.state as Record<string, unknown>).round as number) > 0);
        assert.ok(((turned.body.wild as Record<string, unknown>).resolvePercent as number) < before);
        const saved = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.equal((saved.pets as unknown[]).length, 1);
        assert.deepEqual(saved.itemStacks, [{ itemId: 'beast-seal-reinforced', count: 1 }]);
    });

    it('closes a finished battle\'s discovery when the battle is reopened', async () => {
        await captureWithFailedDiscoveryClose('reopenclosesdiscovery01');
        const reopened = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(reopened.status, 200);
        assert.equal((reopened.body.state as Record<string, unknown>).finished, true);
        assert.equal(await kv.get(`pet-encounter-active:${player}`), null, 'Explore is free again');
        assert.equal(await kv.get(`pet-encounter:${player}:${token}`), null);
        assert.equal((await kv.get<Record<string, unknown>>(`pet-encounter-request:${player}:${requestId}`))?.resolution, 'befriended');
        const saved = (await kv.get<Record<string, unknown>>(`save:${player}`))?.character as Record<string, unknown>;
        assert.equal((saved.pets as unknown[]).length, 2, 'the captured pet is kept exactly once');
    });

    it('lets the player leave the trail after a finished battle and records its real outcome', async () => {
        await captureWithFailedDiscoveryClose('leavetrailafterbattle01');
        const left = await post(declineHandler, {});
        assert.equal(left.status, 200);
        assert.equal(await kv.get(`pet-encounter-active:${player}`), null);
        assert.equal((await kv.get<Record<string, unknown>>(`pet-encounter-request:${player}:${requestId}`))?.resolution, 'befriended');
        const replay = await post(declineHandler, {});
        assert.equal(replay.status, 200);
        assert.equal(replay.body.replayed, true);
        assert.equal((await kv.get<Record<string, unknown>>(`pet-encounter-request:${player}:${requestId}`))?.resolution, 'befriended',
            'a replayed leave keeps the recorded outcome');
    });

    it('still refuses to leave the trail while the wild battle is in progress', async () => {
        assert.equal((await post(wildHandler, { action: 'start', petId: 'owned-fox-001' })).status, 200);
        const left = await post(declineHandler, {});
        assert.equal(left.status, 409);
        assert.ok(await kv.get(`pet-encounter-active:${player}`));
    });

    it('uses the sealed trait to shape Resolve during a real wild turn', async () => {
        const save = await kv.get<Record<string, unknown>>(`save:${player}`);
        await kv.set(`save:${player}`, { ...save, character: {
            ...(save?.character as Record<string, unknown>), redeemedPetEncounters: ['previous-wild-token'],
        } });
        const encounterKey = `pet-encounter:${player}:${token}`;
        const encounter = await kv.get<Record<string, unknown>>(encounterKey);
        const pet = { ...(encounter?.pet as Record<string, unknown>), trait: 'Loyal' };
        await kv.set(encounterKey, { ...encounter, pet });
        const started = await post(wildHandler, { action: 'start', petId: 'owned-fox-001' });
        assert.equal(started.status, 200);
        assert.equal((started.body.wild as Record<string, unknown>).trait, 'Loyal');
        assert.match(String((started.body.wild as Record<string, unknown>).traitHint), /Rest/);
        const turned = await post(wildHandler, { action: 'turn', expectedRound: 0,
            commands: [{ kind: 'rest', petId: 'owned-fox-001' }] });
        assert.equal(turned.status, 200);
        assert.equal((turned.body.wild as Record<string, unknown>).resolvePercent, 70);
    });
});
