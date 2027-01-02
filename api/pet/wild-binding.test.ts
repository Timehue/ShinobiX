import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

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

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ PET_CATALOG: catalog } = await import('./_catalog.js'));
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

describe('server-authoritative wild binding', { concurrency: false }, () => {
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
