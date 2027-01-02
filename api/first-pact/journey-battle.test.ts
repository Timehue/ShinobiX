import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { JOURNEY_ENCOUNTERS, JOURNEY_LOANS, JOURNEY_REPLAYS, journeyBattleFormat, journeyEncounter, journeyOpponentCount, newJourney, recordJourneyResult, type FieldElement, type JourneyEncounter, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { FRONTIER_ENCOUNTERS } from '../../shared/first-pact-frontier.js';
import { FEN_FIRST_SLOT, FEN_TEAMS, fenElement, fenFirstForm } from '../../shared/first-pact-rival.js';
import { journeyArea } from '../../shared/first-pact-journey-world.js';
import { createFirstPactProgress, normalizeFirstPactProgress } from '../../shared/first-pact-contract.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { beginWithStarter, chooseJourneyParty, journeyOptions, journeyTeam } from './_journey-party.js';
import { createJourneyShowdown, journeyCompanionRecords, journeyOrderPlan, journeyTrainingNews, resolveJourneyRound } from './_journey-battle.js';
import { showdownStateView, type ShowdownSession } from '../_pet-showdown/engine.js';
import { sivKitchenGreeting } from '../../shared/first-pact-town-errands.js';
import { createOwnedPet } from '../pet/_owned-pet.js';

function enter(id:string|JourneyEncounter, seed=32, formation=[0,1,2,3], replay?:'hard'|'unbroken'|'weekly', rival?:FieldElement) {
    const encounter=typeof id==='string'?journeyEncounter(id)!:id;
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const members=party.map(key=>({key,level:encounter.level}));
    return createJourneyShowdown(encounter,journeyTeam({...newJourney(),party,members},formation.map(i=>party[i]),{}),'journeytest',encounter.id,seed,replay,0,undefined,rival);
}
/** The road fights that were doubles before some of them became one-on-one. */
const asDoubles=(id:string):JourneyEncounter=>({...journeyEncounter(id)!,format:'2v2',size:undefined});
const names=(s:ShowdownSession)=>s.enemy.map(p=>p.name);
test('the first crossing remembers the original companion even after changing the active pet',()=>{
    const starter=createOwnedPet('starter-water',{origin:'starter',instanceId:'starter-water'});
    const other=createOwnedPet('standard-0',{origin:'wild',instanceId:'fox'});
    const character={pets:[other,starter],activePetId:other.id};
    const fresh=newJourney();
    const j=beginWithStarter(fresh,character);
    assert.deepEqual(j.party,['owned:starter-water']);
    assert.equal(beginWithStarter(fresh,{pets:[other]}),fresh);
    const saved=chooseJourneyParty(j,['owned:fox'],journeyOptions(character,j));
    assert.equal(beginWithStarter(saved,character),saved);
    assert.equal(saved.members.length,2);
});

test('a sixth traveling companion can switch in from the last reserve slot',()=>{
    const character={pets:Array.from({length:5},(_,i)=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'road-'+i}))};
    const fresh={...newJourney(),cleared:['floodbell-habitat']};
    const options=journeyOptions(character,fresh);
    const keys=options.map(o=>o.key);
    assert.equal(keys.length,6);
    const j=chooseJourneyParty(fresh,keys,options);
    const s=createJourneyShowdown(journeyEncounter('floodbell-handler')!,journeyTeam(j,keys,character),'traveler','six',103);
    assert.deepEqual(s.player.map(p=>p.id),keys);
    assert.equal(s.player.filter(p=>p.benched).length,5);
    const events=resolveJourneyRound(s,[{kind:'switch',petId:keys[0],benchPetId:keys[5]}]);
    assert.ok(events.some(e=>e.t==='switch'&&e.inId===keys[5]));
});

test('each Unbroken clear raises the next difficulty without changing ordinary encounters',()=>{
    const keys=JOURNEY_LOANS.map(id=>'loan:'+id);
    const team=journeyTeam({...newJourney(),party:keys,members:keys.map(key=>({key,level:100}))},keys,{});
    const fight=(clears:number,mode:'unbroken'|'hard')=>createJourneyShowdown(journeyEncounter('floodbell-keeper')!,team,'traveler','repeat',103,mode,clears);
    assert.ok(fight(2,'unbroken').enemy[0].maxHp>fight(1,'unbroken').enemy[0].maxHp);
    assert.equal(fight(2,'hard').enemy[0].maxHp,fight(0,'hard').enemy[0].maxHp);
});

test('opening parties use only chosen owned pets and keep each opponent’s field and bench',()=>{
    for(const size of [1,2,3,4]){
        const character={pets:Array.from({length:size},(_,i)=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'road-'+i}))};
        const choices=journeyOptions(character,newJourney());
        assert.equal(choices.length,size);
        assert.ok(choices.every(c=>c.owned));
        const keys=choices.map(c=>c.key).reverse();
        const journey=chooseJourneyParty(newJourney(),keys,choices);
        assert.deepEqual(journey.members,keys.map(key=>({key,level:1})));
        assert.throws(()=>journeyTeam(journey,keys.slice(1),character));
        const team=journeyTeam(journey,keys,character);
        for(const [id,leads,opponents] of [['reedglass-spur-a',1,4],['floodbell-handler',1,2],['floodbell-spur-a',2,2],
            ['floodbell-keeper',2,size<4?3:4],['sitting-4',2,4]] as const){
            const fight=createJourneyShowdown(journeyEncounter(id)!,team,'traveler',id,103);
            assert.equal(fight.format,leads===1?'1v1':'2v2');
            assert.deepEqual(fight.player.map(p=>p.id),keys);
            assert.deepEqual(fight.player.filter(p=>p.benched).map(p=>p.id),keys.slice(leads));
            assert.deepEqual(fight.participationIds,keys.slice(0,leads));
            assert.equal(fight.enemy.length,opponents);
            assert.equal(fight.enemy.filter(p=>!p.benched).length,leads);
        }
    }
});

function play(s:ShowdownSession) {
    const plan=journeyOrderPlan(s)!;
    assert.deepEqual(journeyOrderPlan(s),plan,'reading the preview twice must preserve the orders');
    const guard=s.player.filter(p=>!p.benched&&!p.ko).map(p=>({kind:'guard' as const,petId:p.id}));
    return {tell:plan.tell,events:resolveJourneyRound(s,guard)};
}

test('growth news matches the next battle kit at every milestone, including signatures and mastery',()=>{
    const encounter=journeyEncounter('floodbell-acolyte-a')!;
    const pet={...createOwnedPet('starter-water',{origin:'wild',instanceId:'river-owned',secureInt:min=>min}),
        nickname:'River',evolutionStage:2,rarity:'legendary'};
    const character={level:50,pets:[pet]};
    const party=['owned:river-owned',...JOURNEY_LOANS.slice(1).map(id=>'loan:'+id)];
    for (const level of [5,10,20,30,50,75]) {
        const journey={...newJourney(),party,members:party.map(key=>({key,level:level-3}))};
        const news=journeyTrainingNews(journey,encounter,journeyTeam(journey,party,character));
        const next={...journey,members:party.map(key=>({key,level}))};
        const previous=journeyCompanionRecords(journey,character);
        for(const grown of journeyCompanionRecords(next,character)){
            const old=previous.find(record=>record.key===grown.key)!;
            assert.deepEqual(news[grown.key].statGains,{hp:grown.hp-old.hp,attack:grown.attack-old.attack,
                defense:grown.defense-old.defense,speed:grown.speed-old.speed});
        }
        const match=createJourneyShowdown(encounter,journeyTeam(next,party,character),'training','training',32);
        assert.equal(match.player[0].name,'River');
        for (const pet of showdownStateView(match).player) {
            const gained=pet.moves.find(art=>art.unlockLevel===level)!;
            assert.deepEqual(news[pet.id].learned,[{name:gained.name,level,mastery:!!gained.upgrade,signature:gained.signature,effect:gained.effect}]);
        }
    }
});

test('Leth remembers the named pet actually withdrawn from focus, only on its first story win',()=>{
    const s=enter('lanternwood-keeper');
    const [lead,partner,reserve]=s.player;
    lead.name='Pip';
    const events=resolveJourneyRound(s,[{kind:'switch',petId:lead.id,benchPetId:reserve.id},{kind:'guard',petId:partner.id}]);
    assert.ok(events.some(e=>e.t==='switch'&&e.outId===lead.id&&e.inId===reserve.id));
    assert.equal(s.wickMoment?.name,'Pip');
    assert.match(sivKitchenGreeting(s.wickMoment!),/for Pip.*called that switch/);
    assert.match(s.wickMoment!.line,/Pip when you called for the switch/);
    const j={...newJourney(),fight:{sessionId:s.sessionId,encounter:'lanternwood-keeper',party:s.player.map(p=>p.id)}};
    assert.equal(recordJourneyResult(j,s.sessionId,false,s.wickMoment).wickMoment,undefined);
    const won=recordJourneyResult(j,s.sessionId,true,s.wickMoment);
    assert.deepEqual(won.wickMoment,s.wickMoment);
    assert.equal(recordJourneyResult(won,s.sessionId,true,undefined),won);
    assert.equal(recordJourneyResult({...j,fight:{...j.fight,replay:'hard'}},s.sessionId,true,s.wickMoment).wickMoment,undefined);
});

test('an attack that actually drops one of Leth’s two leads earns the saved line',()=>{
    const s=enter('lanternwood-keeper');
    const [first,second]=s.player;
    const rival=s.enemy[0];
    rival.hp=1;
    const moveIndex=first.moves.findIndex(m=>m.kind==='damage'&&first.level>=(m.unlockLevel??1));
    assert.ok(moveIndex>=0);
    const events=resolveJourneyRound(s,[{kind:'move',petId:first.id,moveIndex,targetId:rival.id},{kind:'guard',petId:second.id}]);
    assert.ok(events.some(e=>e.t==='action'&&e.actorId===first.id&&e.targets.some(t=>t.id===rival.id&&t.ko)));
    assert.equal(s.wickMoment?.petId,first.id);
    assert.equal(s.wickMoment?.kind,'knockout');
    assert.equal(s.wickMoment?.line,first.name+' broke up Leth’s pair by dropping '+rival.name+'.');
});

test('a switch earns practice XP on entry even if the partner wins before the reserve can act',()=>{
    const s=enter('floodbell-spur-a');
    const [lead,partner,incoming,waiting]=s.player;
    const [target,...rest]=s.enemy;
    target.hp=1;
    for(const other of rest){other.ko=true;other.hp=0;}
    const moveIndex=lead.moves.findIndex(m=>m.kind==='damage'&&lead.level>=(m.unlockLevel??1));
    assert.ok(moveIndex>=0);
    const events=resolveJourneyRound(s,[
        {kind:'switch',petId:partner.id,benchPetId:incoming.id},
        {kind:'move',petId:lead.id,moveIndex,targetId:target.id},
    ]);
    assert.equal(s.outcome,'win');
    assert.ok(events.some(e=>e.t==='switch'&&e.side==='player'&&e.inId===incoming.id));
    assert.ok(!events.some(e=>e.t==='action'&&e.actorId===incoming.id));
    assert.equal(incoming.hp,incoming.maxHp);
    assert.deepEqual(new Set(s.participationIds),new Set([lead.id,partner.id,incoming.id]));
    const party=s.player.map(row=>row.id);
    const fight={encounter:'floodbell-spur-a',party,sessionId:s.sessionId};
    const result=recordJourneyResult({...newJourney(),fight,party,cleared:['floodbell-handler',fight.encounter],
        members:party.map(key=>({key,level:4}))},s.sessionId,true,undefined,s.participationIds);
    assert.equal(result.members.find(row=>row.key===incoming.id)?.xp,260);
    assert.equal(result.members.find(row=>row.key===waiting.id)?.xp,undefined);
});

test('every road fight has its own format and number of opponents',()=>{
    // [format, opponents] for handler, spur a, Fen, acolyte a, acolyte b and the keeper.
    const rows:Record<string,[string,number][]>={
        floodbell:[['1v1',2],['2v2',2],['1v1',2],['1v1',2],['1v1',2],['2v2',4]],
        lanternwood:[['1v1',3],['2v2',4],['1v1',3],['1v1',3],['2v2',4],['2v2',4]],
        reedglass:[['1v1',3],['1v1',4],['1v1',3],['1v1',3],['1v1',4],['2v2',4]],
        embervault:[['2v2',4],['2v2',4],['1v1',4],['2v2',4],['2v2',4],['2v2',4]],
        saltwake:[['2v2',4],['2v2',4],['1v1',4],['2v2',4],['2v2',4],['2v2',4]],
        skyweir:[['2v2',4],['2v2',4],['1v1',4],['2v2',4],['2v2',4],['2v2',4]],
    };
    for(const [road,row] of Object.entries(rows)){
        for(const [i,stop] of ['handler','spur-a','spur-b','acolyte-a','acolyte-b','keeper'].entries()){
            const s=enter(road+'-'+stop),leads=row[i][0]==='1v1'?1:2;
            assert.deepEqual([s.format,s.enemy.length],row[i],road+'-'+stop);
            assert.equal(s.enemy.filter(p=>!p.benched).length,leads);
            assert.equal(s.player.filter(p=>!p.benched).length,leads);
            assert.equal(s.player.length,4,'the whole party travels to a one-on-one fight');
        }
    }
    const first=enter('fen-first');
    assert.deepEqual([first.format,first.enemy.length],['1v1',1]);
});

test('Tovin braces, bites, and then fights freely at level one',()=>{
    for(const seed of [1,32,103,225]){
        const fight=enter('floodbell-handler',seed);
        const [near,far]=fight.enemy;
        assert.deepEqual([near.role,far.role,far.benched],['defender','tracker',true]);
        assert.deepEqual(journeyOrderPlan(fight)!.orders,[{kind:'guard',petId:near.id}]);
        assert.equal(play(fight).tell,'Tovin’s Tiny Wolf braces.');
        const [strike]=journeyOrderPlan(fight)!.orders;
        assert.ok(strike.kind==='move'&&strike.petId===near.id&&strike.targetId===fight.player[0].id);
        const {tell,events}=play(fight);
        assert.equal(tell,'Tovin’s Tiny Wolf aims at your '+fight.player[0].name+'.');
        assert.ok(events.some(e=>e.t==='action'&&e.actorId===near.id&&e.targets.some(t=>t.damage>0)));
        assert.equal(journeyOrderPlan(fight),null);
    }
});

test('Ona guards every other turn, and Tev strikes twice before the guard drops',()=>{
    for(const [id,beats] of [
        ['floodbell-acolyte-a',['guard','move','guard','move','guard','move']],
        ['floodbell-acolyte-b',['move','move','guard','move','move','guard']],
    ] as const){
        const s=enter(id);
        assert.deepEqual(beats.map(()=>{
            const [order]=journeyOrderPlan(s)!.orders;
            const {tell}=play(s);
            assert.equal(tell,journeyEncounter(id)!.name+'’s '+s.enemy[0].name+(order.kind==='guard'?' braces.':' aims at your '+s.player[0].name+'.'));
            return order.kind;
        }),beats);
    }
});

test('Otta’s pup marks and then strikes the one it marked',()=>{
    const s=enter('lanternwood-handler'),[pup]=s.enemy,[target]=s.player;
    const mark=play(s);
    assert.equal(mark.tell,'Magma Pup aims Searing Mark at your '+target.name+'.');
    assert.ok(mark.events.some(e=>e.t==='action'&&e.actorId===pup.id&&e.moveName==='Searing Mark'&&e.targets.some(t=>t.id===target.id)));
    const [strike]=journeyOrderPlan(s)!.orders;
    assert.ok(strike.kind==='move'&&strike.targetId===target.id&&pup.moves[strike.moveIndex].kind==='damage');
    assert.ok(play(s).events.some(e=>e.t==='action'&&e.actorId===pup.id&&e.targets.some(t=>t.id===target.id&&t.damage>0)));
    assert.equal(journeyOrderPlan(s),null);
});

test('a lone lead is relieved from the bench and attacks between changes',()=>{
    const brin=enter('reedglass-handler');
    assert.equal(journeyOrderPlan(brin)!.tell,'Stone Turtle is coming forward.');
    assert.ok(play(brin).events.some(e=>e.t==='switch'&&e.side==='enemy'&&e.outId===brin.enemy[0].id&&!e.reinforcement));
    assert.equal(journeyOrderPlan(brin),null);
    for(const id of ['reedglass-acolyte-a','reedglass-acolyte-b']){
        const s=enter(id),kinds:string[]=[];
        for(let turn=0;turn<6;turn++){kinds.push(journeyOrderPlan(s)!.orders[0].kind);play(s);}
        assert.deepEqual(kinds,['switch','move','move','switch','move','move'],id);
    }
});

test('each wild animal shows the opening it executes in its solo bout',()=>{
    const openings=[
        ['floodbell','damage'],['lanternwood','confuse'],['reedglass','guard'],
        ['embervault','barrier'],['saltwake','freeze'],['skyweir','debuff'],
    ];
    for(const [district,kind] of openings){
        const fight=enter(district+'-habitat');
        const [host]=fight.enemy,[visitor]=fight.player;
        const plan=journeyOrderPlan(fight)!;
        assert.equal(fight.format,'1v1');
        assert.equal(host.rarity,'standard');
        assert.deepEqual(journeyOrderPlan(JSON.parse(JSON.stringify(fight))),plan);
        const order=plan.orders[0];
        if(kind==='guard'){
            assert.deepEqual(order,{kind:'guard',petId:host.id});
        }else{
            assert.ok(order.kind==='move');
            assert.equal(host.moves[order.moveIndex].kind,kind);
            assert.ok(plan.tell.includes(host.moves[order.moveIndex].name));
            assert.equal(order.targetId,kind==='barrier'?host.id:visitor.id);
        }
        const events=resolveJourneyRound(fight,[{kind:'rest',petId:visitor.id}]);
        const action=events.find(event=>event.t==='action' && event.actorId===host.id);
        assert.ok(action?.t==='action',district);
        assert.equal(action.moveKind,kind);
        assert.equal(action.targets[0].id,kind==='guard'||kind==='barrier'?host.id:visitor.id);
        assert.equal(journeyOrderPlan(fight),null);

        const home=enter(district+'-habitat');
        home.enemy[0].id='loan:habitat-'+district;
        assert.equal(journeyOrderPlan(home),null);
    }
});

test('Eda’s formation briefing matches her two field roles and the first target after reordering', () => {
    const encounter = journeyEncounter('floodbell-keeper')!;
    const keys = JOURNEY_LOANS.map(id => 'loan:' + id);
    const progress = {...newJourney(), party:keys, members:keys.map(key => ({key,level:10}))};
    for (const order of [keys, [...keys].reverse()]) {
        const s = createJourneyShowdown(encounter,journeyTeam(progress,order,{}),'edatest','opening',103);
        const [near,far] = s.enemy.filter(p => !p.benched);
        assert.deepEqual([near.role,far.role],encounter.roles.slice(0,2));
        const first = s.player.find(p => !p.benched)!;
        assert.equal(first.id,order[0]);
        const plan = journeyOrderPlan(s)!;
        assert.deepEqual(plan.orders[0],{kind:'guard',petId:near.id});
        const attack = plan.orders[1];
        assert.ok(attack.kind === 'move' && attack.petId === far.id && attack.targetId === first.id);
    }
});

test('the road handlers bring back their named teams and teach the moves they call',()=>{
    for(const [id,first,second] of [
        ['floodbell','Tiny Wolf','Magma Pup'],['lanternwood','Magma Pup','Ember Mole'],['reedglass','Gravel Pangolin','Stone Turtle'],
        ['embervault','Blue Frog','Black Cat'],['saltwake','Iron Beetle','Cinder Rat'],['skyweir','Tide Minnow','Black Cat'],
    ]){
        const fight=enter(id+'-handler',27),returning=enter(id+'-handler',309,[3,1,0,2]);
        assert.deepEqual(fight.enemy.map(p=>p.templateId),returning.enemy.map(p=>p.templateId));
        assert.deepEqual(names(fight).slice(0,2),[first,second]);
        if(fight.format==='1v1')continue;
        const [lead,partner]=fight.player;
        const opening=journeyOrderPlan(fight)!;
        const {events}=play(fight);
        const hits=(target:string)=>events.filter(e=>e.t==='action'&&e.actorSide==='enemy'&&e.targets.some(t=>t.id===target));
        if(id==='embervault'){
            assert.equal(opening.lampTarget,lead.id);
            const strike=play(fight);
            assert.ok(strike.events.some(e=>e.t==='action' && e.actorId===fight.enemy[0].id && e.weight==='heavy' && e.targets.some(t=>t.id===lead.id)));
            assert.equal(journeyOrderPlan(fight)?.orders[0].kind,'rest');
            play(fight);
        }
        if(id==='saltwake'){assert.equal(hits(lead.id).length,1);assert.equal(hits(partner.id).length,1);}
        if(id==='skyweir'){
            assert.equal(opening.orders[0].kind,'guard');
            assert.ok(play(fight).events.some(e=>e.t==='switch'&&e.side==='enemy'&&!e.reinforcement));
        }
        assert.equal(journeyOrderPlan(fight),null);
    }
});

test('a doubles battle opened before the change keeps its team, its orders and its words',()=>{
    // Written down from the code before any of these fights became one-on-one.
    const w='your Young Direwolf';
    const before:Record<string,(string|null)[]>={
        'floodbell-handler':['Tovin’s Tiny Wolf braces. Magma Pup aims at '+w+'.',null],
        'floodbell-acolyte-a':['Ona’s Terra Porcupine braces. Stormfin Gull aims at '+w+'.','Ona’s Terra Porcupine and Stormfin Gull aim at '+w+'.',
            'Ona’s Terra Porcupine braces. Stormfin Gull aims at '+w+'.'],
        'floodbell-acolyte-b':['Tev’s Terra Porcupine braces. Tidal Mink aims at '+w+'.','Tev’s Terra Porcupine and Tidal Mink aim at '+w+'.',
            'Tev’s Terra Porcupine braces. Tidal Mink aims at '+w+'.'],
        'lanternwood-handler':['Magma Pup and Ember Mole aim at '+w+'.',null],
        'lanternwood-acolyte-a':['Stormfin Gull and Terra Porcupine aim at '+w+'.','Stormfin Gull and Terra Porcupine aim at '+w+'.'],
        'reedglass-handler':['Shadow Bat is coming forward.',null],
        'reedglass-acolyte-a':['Terra Porcupine is coming forward.','Stormfin Gull is coming forward.','Granite Badger is coming forward.'],
        'reedglass-acolyte-b':['Tidal Mink is coming forward.','Terra Porcupine is coming forward.','Stormfin Gull is coming forward.'],
    };
    for(const [id,tells] of Object.entries(before)){
        const s=JSON.parse(JSON.stringify(enter(asDoubles(id)))) as ShowdownSession;
        assert.deepEqual([s.format,s.enemy.length],['2v2',4]);
        for(const tell of tells){
            assert.equal(journeyOrderPlan(s)?.tell??null,tell,id+' turn '+s.round);
            if(tell)play(s);
        }
        while(!s.finished)resolveJourneyRound(s,s.player.filter(p=>!p.benched&&!p.ko).map(p=>({kind:'guard' as const,petId:p.id})));
        assert.ok(s.outcome,id);
    }
    // One fallen lead does not turn an old doubles battle into the new one-on-one lesson.
    const tev=enter(asDoubles('floodbell-acolyte-b'));
    for(const pet of tev.enemy.slice(1)){pet.ko=true;pet.hp=0;}
    assert.deepEqual(journeyOrderPlan(tev)!.orders.map(o=>o.kind),['guard']);
    const tovin=enter(asDoubles('floodbell-handler'));
    for(const pet of tovin.enemy.slice(1)){pet.ko=true;pet.hp=0;}
    play(tovin);
    assert.equal(journeyOrderPlan(tovin),null);
});

test('Eda calls the fallback when one lead needs rest and drops the pattern when the pair breaks',()=>{
    const s=enter('floodbell-keeper');
    s.enemy[1].winded=true;
    const plan=journeyOrderPlan(s)!;
    assert.deepEqual(plan.orders.map(order=>order.kind),['guard','rest']);
    assert.equal(plan.tell,'Eda’s Tide Otter braces. Glacier Marten takes a breather.');
    s.enemy[0].ko=true;
    assert.equal(journeyOrderPlan(s),null);
});

test('Eda remembers the attack on her unguarded partner, and a replay cannot replace it',()=>{
    const s=enter('floodbell-keeper'),[lead,other]=s.player;
    const target=s.enemy[1],moveIndex=lead.moves.findIndex(m=>m.kind==='damage'&&lead.level>=(m.unlockLevel??1));
    const events=resolveJourneyRound(s,[{kind:'move',petId:lead.id,moveIndex,targetId:target.id},{kind:'guard',petId:other.id}]);
    assert.ok(events.some(e=>e.t==='action'&&e.actorId===lead.id&&e.targets.some(t=>t.id===target.id&&t.damage>0)));
    assert.equal(s.keeperMoment?.line,lead.name+' hit '+target.name+' while Eda’s '+s.enemy[0].name+' guarded.');
    const encounter='floodbell-keeper',party=s.player.map(p=>p.id),fight={sessionId:s.sessionId,encounter,party};
    const j={...newJourney(),fight};
    assert.equal(recordJourneyResult(j,s.sessionId,false,s.keeperMoment).keeperMoments,undefined);
    assert.equal(recordJourneyResult(j,s.sessionId,true,{...s.keeperMoment!,petId:'other-party'}).keeperMoments,undefined);
    const won=recordJourneyResult(j,s.sessionId,true,s.keeperMoment);
    assert.deepEqual(won.keeperMoments?.[encounter],s.keeperMoment);
    assert.equal(won.lastResult?.keeperMemory,true);
    assert.equal(recordJourneyResult(won,s.sessionId,true,s.keeperMoment),won);
    const replay=recordJourneyResult({...won,fight:{...fight,replay:'hard'}},s.sessionId,true,{...s.keeperMoment!,line:'Later match'});
    assert.deepEqual(replay.keeperMoments,won.keeperMoments);
    assert.equal(replay.lastResult?.keeperMemory,undefined);
});

test('Lanternwood marks with the companion that owns Opening Strike and focuses both orders on one lead',()=>{
    const s=enter('lanternwood-keeper');
    const target=s.player[0].id;
    const {tell,events}=play(s);
    assert.match(tell,/Ember Ocelot lines up a mark/);
    assert.ok(events.some(e=>e.t==='action' && e.actorId===s.enemy[1].id && e.targets.some(hit=>hit.id===target && hit.applied==='mark')));
    assert.ok(events.some(e=>e.t==='action' && e.actorId===s.enemy[0].id && e.targets.some(hit=>hit.id===target)));
    assert.equal(s.wickMoment?.kind,'guard');
    assert.match(sivKitchenGreeting(s.wickMoment!),/first hit.*second/);
    assert.doesNotMatch(journeyOrderPlan(s)!.tell,/lines up a mark/);
});

test('a winded lead cannot lend its partner a two-on-one tell or a kitchen memory',()=>{
    for (const id of ['lanternwood-keeper','sitting-2']) {
        const s=enter(id);
        s.enemy[0].winded=true;
        const [out,partner,reserve]=s.player;
        const plan=journeyOrderPlan(s)!;
        assert.deepEqual(plan.orders.map(o=>o.kind),['rest','move']);
        assert.ok(plan.tell.includes(s.enemy[0].name+' is winded.'));
        assert.ok(plan.tell.includes(s.enemy[1].name+' aims at your '+out.name));
        const events=resolveJourneyRound(s,[{kind:'switch',petId:out.id,benchPetId:reserve.id},{kind:'guard',petId:partner.id}]);
        assert.ok(events.some(e=>e.t==='switch' && e.outId===out.id));
        assert.notEqual(s.wickMoment?.kind,'withdraw');
    }
});

test('Reedglass genuinely hooks in the weakest reserve, and calls an available reserve when the hook is locked',()=>{
    const s=enter('reedglass-keeper');
    const weakest=s.player[3];
    weakest.hp=Math.floor(weakest.maxHp/2);
    const {tell,events}=play(s);
    assert.match(tell,/Thunder Raiju.*hook/);
    assert.ok(events.some(e=>e.t==='switch' && e.side==='player' && e.inId===weakest.id && e.outId===s.player[0].id));
    assert.equal(s.keeperMoment?.petId,weakest.id);
    assert.equal(s.keeperMoment?.priority,4);
    const raiju=s.enemy[0];
    raiju.moves.find(m=>m.kind==='pull')!.availableAtRound=99;
    assert.equal(journeyOrderPlan(s)!.orders[0].kind,'switch');
    raiju.statuses.push({kind:'movelock',rounds:1,magnitude:1,bornRound:s.round});
    assert.notEqual(journeyOrderPlan(s)!.orders[0].kind,'switch');
});

test('Embervault calls one turn early, resolves a guarded heavy hit, and rests the same attacker while its partner acts',()=>{
    const s=enter('embervault-keeper');
    const attacker=s.enemy[0],target=s.player[0];
    assert.match(play(s).tell,/heavy strike for next turn/);
    const hit=play(s);
    assert.match(hit.tell,/Granite Wombat aims Boulder Press/);
    assert.ok(hit.events.some(e=>e.t==='action' && e.actorId===attacker.id && e.weight==='heavy' && e.targets.some(h=>h.id===target.id && h.guarded)));
    assert.equal(s.keeperMoment?.petId,target.id);
    assert.match(s.keeperMoment!.line,/guarded against Boulder Press when Oss lowered the lamp/);
    const opening=play(s);
    assert.ok(opening.events.some(e=>e.t==='action' && e.actorId===attacker.id && e.targets.some(h=>h.applied==='rest')));
    assert.ok(opening.events.some(e=>e.t==='action' && e.actorId===s.enemy[1].id && e.targets.some(h=>h.damage>0)));
});

test('Saltwake splits the opening flags and naturally earns a signature that reaches both active foes',()=>{
    const s=enter('saltwake-keeper');
    const [a,b]=s.player;
    const split=play(s);
    for(const pet of [a,b]) assert.ok(split.events.some(e=>e.t==='action' && e.actorSide==='enemy' && e.targets.some(h=>h.id===pet.id)));
    for(let turn=1;turn<12&&!s.finished;turn++) {
        const {tell,events}=play(s);
        if (tell.includes('both posts')) {
            assert.ok(events.some(e=>e.t==='action' && e.actorSide==='enemy' && [a,b].every(p=>e.targets.some(h=>h.id===p.id&&h.damage>0))));
            assert.match(s.keeperMoment!.line,/guarded against .* when Valeh signaled across both posts/);
            return;
        }
    }
    assert.fail('the crew did not charge and release its signal');
});

test('Corre calls a counter from the current bench, or her first reserve if there is none',()=>{
    for(const [lead,incoming] of [[0,'Arc Buzzard'],[1,'Storm Roc'],[2,'Arc Buzzard']] as const){
        const s=enter('skyweir-keeper',32,[lead,...[0,1,2,3].filter(i=>i!==lead)]);
        play(s);play(s);
        assert.equal(s.enemy.find(p=>p.id===s.journeyIncomingId)?.name,incoming,s.player[0].name);
    }
});

test('Corre remembers the pet who hits the incoming reserve, even after reloading its formation',()=>{
    for(const shielded of [true,false]){
        // Silver Owl leads with Lightning, so Corre calls Storm Roc to counter it.
        const s=enter('skyweir-keeper',32,[1,0,2,3]);
        play(s);play(s);
        const resumed=JSON.parse(JSON.stringify(s)) as ShowdownSession;
        const [lead,other]=resumed.player, newcomer=resumed.enemy.find(p=>p.id===resumed.journeyIncomingId)!;
        assert.equal(newcomer.name,'Storm Roc');
        if(shielded)newcomer.statuses.push({kind:'shield',rounds:2,magnitude:newcomer.maxHp*9,bornRound:s.round,expiresAfterRound:s.round+1});
        const moveIndex=lead.moves.findIndex(m=>m.kind==='damage'&&lead.level>=(m.unlockLevel??1));
        const turn=resolveJourneyRound(resumed,[{kind:'move',petId:lead.id,moveIndex,targetId:newcomer.id},{kind:'guard',petId:other.id}]);
        const landed=turn.some(e=>e.t==='action'&&e.actorId===lead.id&&e.targets.some(t=>t.id===newcomer.id&&t.damage>0));
        assert.equal(landed,!shielded);
        assert.equal(resumed.keeperMoment?.line.includes('after Corre brought it in'),landed);
        if(landed)assert.equal(resumed.keeperMoment?.petId,lead.id);
    }
});

for(const id of ['embervault-handler','embervault-keeper']) test(id+' lets the marked lead withdraw on the warning and reload into the same empty lane',()=>{
    const s=enter(id);
    const [out,other,reserve]=s.player;
    resolveJourneyRound(s,[{kind:'switch',petId:out.id,benchPetId:reserve.id},{kind:'guard',petId:other.id}]);
    const resumed=JSON.parse(JSON.stringify(s)) as ShowdownSession;
    assert.equal(resumed.journeyLampTarget,out.id);
    const reply=play(resumed);
    assert.match(reply.tell,/left the lane/);
    assert.ok(reply.events.some(e=>e.t==='action' && e.actorId===s.enemy[0].id && e.targets.some(h=>h.applied==='rest')));
});

for(const id of ['skyweir-keeper','sitting-4']) test(id+' guards, rotates, then strikes from the incoming formation',()=>{
    const s=enter(id);
    if(id==='sitting-4') assert.deepEqual(s.enemy.map(p=>p.role),s.player.map(p=>p.role));
    assert.match(play(s).tell,/guards the approach/);
    const change=play(s);
    const swap=change.events.find(e=>e.t==='switch' && e.side==='enemy');
    assert.ok(swap && swap.t==='switch');
    const incoming=s.enemy.find(p=>p.id===swap.inId)!;
    assert.ok(change.tell.includes(incoming.name+' ('+incoming.element+')'));
    const hit=play(s);
    assert.match(hit.tell,/heavy/);
    assert.ok(hit.events.some(e=>e.t==='action' && e.actorId===swap.inId && e.weight==='heavy'));
});

test('the Avatar guards with the mirrored Defender in the second lane and falls back to the first lead if needed',()=>{
    const s=enter('sitting-4',32,[1,0,2,3]);
    const [striker,defender]=s.enemy;
    assert.notEqual(striker.role,'defender');
    assert.equal(defender.role,'defender');
    const preview=journeyOrderPlan(s)!;
    assert.deepEqual(preview.orders[1],{kind:'guard',petId:defender.id});
    assert.ok(preview.tell.includes(defender.name+' guards the approach.'));
    assert.ok(play(s).events.some(event=>event.t==='action' && event.actorId===defender.id && event.targets.some(hit=>hit.applied==='guard')));

    const resumed=enter('sitting-4',32,[1,0,2,3]);
    resumed.enemy[1].winded=true;
    const fallback=play(resumed);
    assert.equal(fallback.tell,striker.name+' guards the approach. '+defender.name+' is winded.');
    assert.ok(fallback.events.some(event=>event.t==='skip' && event.actorId===defender.id && event.reason==='winded'));

    // Each pair of traveling companions can be sent out in either order.
    const slots=[0,1,2,3];
    for(const near of slots) for(const far of slots.filter(i=>i!==near)) {
        const bench=slots.filter(i=>i!==near && i!==far);
        for(const reserves of [bench,[...bench].reverse()]) {
            const fight=enter('sitting-4',32,[near,far,...reserves]);
            const pair=fight.enemy.slice(0,2),expected=pair.find(p=>p.role==='defender')??pair[0];
            assert.deepEqual(pair.map(p=>p.role),fight.player.slice(0,2).map(p=>p.role));
            const guards=journeyOrderPlan(fight)!.orders.filter(o=>o.kind==='guard');
            assert.deepEqual(guards,[{kind:'guard',petId:expected.id}]);
        }
    }
});

test('Skyweir calls the actionable threats after a skipped order, a blocked rotation and a spent front pair',()=>{
    const s=enter('skyweir-keeper');
    const [first,second]=s.enemy;
    second.winded=true;
    const opening=play(s);
    assert.equal(opening.tell,first.name+' guards the approach. '+second.name+' is winded.');
    assert.ok(opening.events.some(e=>e.t==='skip' && e.actorId===second.id && e.reason==='winded'));
    first.statuses.push({kind:'movelock',rounds:2,magnitude:1,bornRound:s.round});
    const planned=journeyOrderPlan(s)!;
    assert.ok(planned.orders.every(o=>o.kind==='move' && o.targetId===s.player[0].id));
    assert.equal(planned.tell.split('your '+s.player[0].name+'.').length,2);
    assert.deepEqual(journeyOrderPlan(JSON.parse(JSON.stringify(s))),planned);
    const rotated=play(s);
    assert.ok(!rotated.events.some(e=>e.t==='switch' && e.side==='enemy'));
    first.stamina=0;
    second.statuses.push({kind:'stun',rounds:1,magnitude:1,bornRound:s.round});
    const recovery=play(s);
    assert.equal(recovery.tell,first.name+' rests. '+second.name+' is stunned.');
    assert.ok(recovery.events.some(e=>e.t==='action' && e.actorId===first.id && e.targets.some(t=>t.applied==='rest')));
    assert.ok(recovery.events.some(e=>e.t==='skip' && e.actorId===second.id && e.reason==='stun'));
});

const KEEPERS=JOURNEY_ENCOUNTERS.filter(e=>e.kind==='keeper');
const build=(s:ShowdownSession)=>s.enemy.map(p=>[p.id,p.level,p.maxHp,p.attack,p.defense,p.speed]);

test('each keeper brings the same companions to every road and Hard fight, and the weekly draw still changes',()=>{
    const catalog=JSON.stringify(PET_CATALOG);
    const leads:Record<string,string[]>={
        floodbell:['Tide Otter','Glacier Marten'],lanternwood:['Blaze Caracal','Ember Ocelot'],reedglass:['Thunder Raiju','Steel Beetle'],
        embervault:['Granite Wombat','Terra Porcupine'],saltwake:['Frost Hare','Tidal Mink'],skyweir:['Zephyr Osprey','Pearl Crane'],
    };
    for(const e of KEEPERS){
        const road=enter(e.id,1);
        assert.deepEqual(names(road).slice(0,2),leads[e.id.replace('-keeper','')]);
        assert.deepEqual(build(enter(e.id,987654)),build(road));
        const hard=enter(e.id,1,undefined,'hard');
        assert.deepEqual(names(hard),names(road));
        assert.ok(hard.enemy.every(p=>p.level===100));
        assert.deepEqual(build(enter(e.id,987654,undefined,'hard')),build(hard));
        const weeks=[1,2,3,4,5,6].map(week=>enter(e.id,week,undefined,'weekly'));
        assert.ok(weeks.every(s=>s.enemy.length===4));
        assert.ok(new Set(weeks.map(s=>names(s).join())).size>1,e.id);
    }
    assert.equal(JSON.stringify(PET_CATALOG),catalog,'the catalog is never written to');
});

test('a keeper matches a party of six, and other replays stay at four',()=>{
    const character={pets:Array.from({length:6},(_,i)=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'six-'+i}))};
    const keys=character.pets.map(pet=>'owned:'+pet.id);
    const six=(level:number)=>journeyTeam({...newJourney(),party:keys,members:keys.map(key=>({key,level}))},keys,character);
    for(const e of KEEPERS){
        for(const replay of [undefined,'hard','unbroken'] as const){
            const s=createJourneyShowdown(e,six(replay?100:e.level),'six','six',5,replay);
            assert.deepEqual([s.player.length,s.enemy.length,new Set(s.enemy.map(p=>p.templateId)).size],[6,6,6],e.id);
        }
        assert.equal(createJourneyShowdown(e,six(100),'six','six',5,'weekly').enemy.length,4);
    }
    assert.ok(JOURNEY_REPLAYS.includes('sitting-4'));
    assert.equal(createJourneyShowdown(journeyEncounter('sitting-4')!,six(100),'six','six',5,'hard').enemy.length,4);
});

test('a keeper battle opened with the old drawn team still reads its lesson and finishes',()=>{
    for(const e of KEEPERS){
        // The weekly draw is built exactly as every keeper team was before.
        const s=JSON.parse(JSON.stringify(enter(e.id,103,undefined,'weekly'))) as ShowdownSession;
        const team=s.enemy.map(p=>p.id);
        assert.ok(journeyOrderPlan(s)?.tell,e.id);
        while(!s.finished)resolveJourneyRound(s,s.player.filter(p=>!p.benched&&!p.ko).map(p=>({kind:'guard' as const,petId:p.id})));
        assert.deepEqual(new Set(s.enemy.map(p=>p.id)),new Set(team));
        assert.ok(s.outcome,e.id);
    }
});

const ELEMENTS:FieldElement[]=['Fire','Wind','Lightning','Earth','Water'];
test('Fen brings his named team to every bout, with his first companion last',()=>{
    // First companion, then grown, for each element.
    const own:Record<FieldElement,[string,string]>={Fire:['standard-0','rare-0'],Wind:['standard-3','rare-35'],
        Lightning:['standard-40','rare-40'],Earth:['standard-23','rare-23'],Water:['standard-4','rare-4']};
    const teams:Record<string,[string,number][]>={
        'fen-first':[['first',1]],
        'floodbell-spur-b':[['standard-17',12],['first',13]],
        'lanternwood-spur-b':[['standard-17',20],['standard-8',21],['first',22]],
        'reedglass-spur-b':[['standard-17',33],['standard-8',33],['grown',35]],
        'embervault-spur-b':[['rare-17',50],['standard-8',50],['standard-7',51],['grown',52]],
        'saltwake-spur-b':[['rare-17',63],['rare-8',63],['standard-7',64],['grown',65]],
        'skyweir-spur-b':[['rare-17',80],['rare-8',80],['rare-7',81],['grown',82]],
    };
    assert.deepEqual(Object.keys(teams),Object.keys(FEN_TEAMS));
    for(const element of ELEMENTS)for(const [id,team] of Object.entries(teams)){
        const s=enter(id,32,undefined,undefined,element);
        assert.deepEqual(s.enemy.map(p=>[p.templateId,p.level]),
            team.map(([species,level])=>[species==='first'?own[element][0]:species==='grown'?own[element][1]:species,level]),element+' '+id);
        assert.equal(s.enemy.at(-1)!.element,element);
        assert.equal(new Set(s.enemy.map(p=>p.id)).size,team.length);
        assert.equal(s.format,'1v1');
        assert.deepEqual(build(enter(id,777,[2,3,0,1],undefined,element)),build(s),'the same team on every attempt');
    }
});

test('Fen’s first companion takes one place at the Court and at Stilt Row at the strength it replaces',()=>{
    const sum=(pet:ShowdownSession['enemy'][number])=>pet.maxHp+pet.attack+pet.defense+pet.speed;
    for(const [id,slot] of Object.entries(FEN_FIRST_SLOT))for(const element of ELEMENTS){
        const s=enter(id,1,undefined,undefined,element);
        assert.equal(s.enemy[slot].templateId,fenFirstForm(element,id));
        assert.equal(s.enemy.length,id==='sitting-1'?4:6);
        assert.equal(new Set(s.enemy.map(p=>p.templateId)).size,s.enemy.length);
        assert.deepEqual(build(enter(id,5555,undefined,undefined,element)),build(s));
        // Put him in another place to see who was drawn for this one.
        FEN_FIRST_SLOT[id]=1;
        try{
            const drawn=enter(id,1,undefined,undefined,element);
            for(const i of drawn.enemy.keys())if(i!==slot&&i!==1)assert.deepEqual(build(drawn)[i],build(s)[i]);
            const ratio=sum(s.enemy[slot])/sum(drawn.enemy[slot]);
            // His base stats match the champion he replaces. Its trait and gear still move the sealed totals a little.
            assert.ok(ratio>.88&&ratio<1.08,id+' '+element+' '+ratio);
        }finally{FEN_FIRST_SLOT[id]=slot;}
    }
});

test('Fen’s first bout is weighed against each starter',()=>{
    const strength=(element:FieldElement)=>{
        const [young]=enter('fen-first',32,undefined,undefined,element).enemy;
        const species=PET_CATALOG[young.templateId!];
        return young.attack/Number(species.attack);
    };
    // A sturdy starter meets a stronger companion than a fragile one does.
    for(const starter of ['Earth','Water'])for(const fragile of ['Fire','Wind','Lightning'])
        assert.ok(strength(fenElement(starter))>strength(fenElement(fragile)),starter+' and '+fragile);
});

test('every six-companion trainer fields all six with less health and more attack, and the others keep their number',()=>{
    const sixes=FRONTIER_ENCOUNTERS.filter(e=>e.size===6);
    assert.equal(sixes.length,25);
    assert.ok(sixes.some(e=>e.id==='stilt-row-fen'));
    for(const e of FRONTIER_ENCOUNTERS){
        const s=enter(e);
        assert.equal(s.enemy.length,journeyOpponentCount(e),e.id);
        assert.equal(s.format,journeyBattleFormat(e));
        assert.equal(s.enemy.filter(p=>!p.benched).length,s.format==='1v1'?1:2);
    }
    for(const e of sixes){
        if(e.id==='stilt-row-fen')continue;
        // Five of the same trainer's six come out of the same draw at full strength.
        const five=enter({...e,size:5}).enemy,six=enter(e).enemy;
        for(const pet of five){
            const eased=six.find(p=>p.id===pet.id);
            if(!eased||eased.level!==pet.level)continue;
            assert.ok(Math.abs(eased.attack/pet.attack-1.2)<.05,e.id+' attack '+eased.attack/pet.attack);
            assert.ok(Math.abs(eased.maxHp/pet.maxHp-.475)<.02,e.id+' hp '+eased.maxHp/pet.maxHp);
        }
        assert.ok(six.some(p=>five.some(other=>other.id===p.id)),e.id);
    }
});

// The start of a real battle, against the in-memory store.
let kv: typeof import('../_storage.js').kv;
let battle: typeof import('./_journey-battle.js');
let sanctuary: typeof import('../pet/_sanctuary.js');
before(async()=>{
    process.env.NODE_ENV='test';
    process.env.SHINOBIX_QA_MEMORY_KV='1';
    process.env.SESSION_SECRET='first-pact-battle-test-signing-key';
    ({kv}=await import('../_storage.js'));
    battle=await import('./_journey-battle.js');
    sanctuary=await import('../pet/_sanctuary.js');
});
async function travel(name:string,pets:ReturnType<typeof createOwnedPet>[],patch:Partial<JourneyProgress>){
    const party=patch.party??pets.map(pet=>'owned:'+pet.id);
    const j={...newJourney(),scene:null,party,members:party.map(key=>({key,level:2})),...patch};
    await kv.set('save:'+name,{character:{name,level:50,pets},_saveVersion:1});
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:j});
}
const stored=async(name:string)=>normalizeFirstPactProgress(await kv.get('first-pact:'+name)).journey!;
/** Stand beside a site, wherever the road puts it. */
function beside(area:string,site:string){
    const [x,y]=journeyArea(area)!.sites.find(s=>s.id===site)!.tile;
    return {area,x,y};
}
const begin=async(name:string,site:string,encounterId:string)=>{
    const j=await stored(name);
    return battle.beginJourneyFight(name,{site,encounterId,petIds:j.party,revision:j.revision},3600);
};

test('Fen’s element is settled by the first bout, and a party swap cannot change it',async()=>{
    const name='fensettles',starter=createOwnedPet('starter-fire',{origin:'starter',instanceId:'spark'});
    const other=createOwnedPet('starter-water',{origin:'wild',instanceId:'brook'});
    const element=fenElement(String(PET_CATALOG['starter-fire'].element));
    assert.notEqual(element,fenElement(String(PET_CATALOG['starter-water'].element)));
    await travel(name,[starter],{scenes:['wake','doorstep'],position:beside('home-bank','fen')});
    const first=await begin(name,'fen','fen-first');
    assert.equal(first.enemy[0].templateId,fenFirstForm(element,'fen-first'));
    const j=await stored(name);
    assert.deepEqual(j.rival,{firstBout:'due',element});
    // The bout ends and the traveler leaves the starter at home.
    const swapped={...j,fight:null,party:['owned:brook'],members:[...j.members,{key:'owned:brook',level:2}]};
    await kv.set('save:'+name,{character:{name,level:50,pets:[other]},_saveVersion:2});
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey:swapped});
    const again=await begin(name,'fen','fen-first');
    assert.deepEqual(build(again),build(first));
    assert.equal((await stored(name)).rival?.element,element);
});

test('a companion resting in the Sanctuary can fight, and leaving it during the start refuses cleanly',async()=>{
    const name='fenstored',resting=createOwnedPet('starter-earth',{origin:'starter',instanceId:'pebble'});
    await travel(name,[],{party:['owned:pebble'],scenes:['wake','doorstep'],position:beside('home-bank','fen')});
    await sanctuary.storePetInSanctuary(name,resting,'roster',1);
    const progress=await kv.get('first-pact:'+name),save=await kv.get('save:'+name);
    const real=kv.compareSetMany!;
    kv.compareSetMany=(async(ops:Parameters<typeof real>[0])=>{
        kv.compareSetMany=real;
        await sanctuary.removePetFromSanctuary(name,'pebble');
        return real.call(kv,ops);
    }) as typeof real;
    try{await assert.rejects(begin(name,'fen','fen-first'),/Your party was updated/);}
    finally{kv.compareSetMany=real;}
    assert.deepEqual(await kv.get('first-pact:'+name),progress,'no fight and no element was written');
    assert.deepEqual(await kv.keys('pet:showdown:'+name+':*'),[]);
    await sanctuary.storePetInSanctuary(name,resting,'roster',1);
    const fight=await begin(name,'fen','fen-first');
    assert.deepEqual(fight.player.map(p=>p.id),['owned:pebble']);
    assert.equal((await stored(name)).fight?.sessionId,fight.sessionId);
    assert.deepEqual(await kv.get('save:'+name),save,'the save was not touched');
});
