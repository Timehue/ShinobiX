import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_LOANS, journeyEncounter, newJourney, recordJourneyResult } from '../../shared/first-pact-journey.js';
import { chooseJourneyParty, journeyOptions, journeyTeam } from './_journey-party.js';
import { createJourneyShowdown, journeyCompanionRecords, journeyOrderPlan, journeyTrainingNews, resolveJourneyRound } from './_journey-battle.js';
import { showdownStateView, type ShowdownSession } from '../_pet-showdown/engine.js';
import { sivKitchenGreeting } from '../../shared/first-pact-town-errands.js';
import { createOwnedPet } from '../pet/_owned-pet.js';

function enter(id:string, seed=32, formation=[0,1,2,3]) {
    const encounter=journeyEncounter(id)!;
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const members=party.map(key=>({key,level:encounter.level}));
    return createJourneyShowdown(encounter,journeyTeam({...newJourney(),party,members},formation.map(i=>party[i]),{}),'journeytest',id,seed);
}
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
        for(const [id,leads] of [['reedglass-spur-a',1],['floodbell-handler',2],['sitting-4',2]] as const){
            const fight=createJourneyShowdown(journeyEncounter(id)!,team,'traveler',id,103);
            assert.equal(fight.format,leads===1?'1v1':'2v2');
            assert.deepEqual(fight.player.map(p=>p.id),keys);
            assert.deepEqual(fight.player.filter(p=>p.benched).map(p=>p.id),keys.slice(leads));
            assert.equal(fight.enemy.length,4);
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

test('Tovin opens with a legal guard and partner attack against the first lead at level one',()=>{
    for(const seed of [1,32,103,225]){
        const fight=enter('floodbell-handler',seed);
        const [near,far]=fight.enemy.filter(p=>!p.benched);
        assert.deepEqual([near.role,far.role],['defender','tracker']);
        const plan=journeyOrderPlan(fight)!;
        assert.deepEqual(plan.orders[0],{kind:'guard',petId:near.id});
        const attack=plan.orders[1];
        assert.ok(attack.kind==='move'&&attack.petId===far.id&&attack.targetId===fight.player[0].id);
        play(fight);
        assert.equal(journeyOrderPlan(fight),null);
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
        ['lanternwood','Magma Pup','Ember Mole'],['reedglass','Gravel Pangolin','Stone Turtle'],
        ['embervault','Blue Frog','Black Cat'],['saltwake','Iron Beetle','Cinder Rat'],['skyweir','Tide Minnow','Black Cat'],
    ]){
        const fight=enter(id+'-handler',27),returning=enter(id+'-handler',309,[3,1,0,2]);
        assert.deepEqual(fight.enemy.map(p=>p.templateId),returning.enemy.map(p=>p.templateId));
        assert.deepEqual(fight.enemy.slice(0,2).map(p=>p.name),[first,second]);
        const [lead,partner]=fight.player;
        const opening=journeyOrderPlan(fight)!;
        const {events}=play(fight);
        const hits=(target:string)=>events.filter(e=>e.t==='action'&&e.actorSide==='enemy'&&e.targets.some(t=>t.id===target));
        if(id==='lanternwood')assert.equal(hits(lead.id).length,2);
        if(id==='reedglass')assert.ok(events.some(e=>e.t==='switch'&&e.side==='enemy'&&e.outId===fight.enemy[0].id&&!e.reinforcement));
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

test('Eda calls the fallback when one lead needs rest and drops the pattern when the pair breaks',()=>{
    const s=enter('floodbell-keeper');
    s.enemy[1].winded=true;
    const plan=journeyOrderPlan(s)!;
    assert.deepEqual(plan.orders.map(order=>order.kind),['guard','rest']);
    assert.equal(plan.tell,'Eda’s Young Direwolf braces. Ember Ocelot takes a breather.');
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
    assert.match(tell,/Tidelord Leviathan lines up a mark/);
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
    assert.match(tell,/Ironfang Tiger.*hook/);
    assert.ok(events.some(e=>e.t==='switch' && e.side==='player' && e.inId===weakest.id && e.outId===s.player[0].id));
    assert.equal(s.keeperMoment?.petId,weakest.id);
    assert.equal(s.keeperMoment?.priority,4);
    const tiger=s.enemy[0];
    tiger.moves.find(m=>m.kind==='pull')!.availableAtRound=99;
    assert.equal(journeyOrderPlan(s)!.orders[0].kind,'switch');
    tiger.statuses.push({kind:'movelock',rounds:1,magnitude:1,bornRound:s.round});
    assert.notEqual(journeyOrderPlan(s)!.orders[0].kind,'switch');
});

test('Embervault calls one turn early, resolves a guarded heavy hit, and rests the same attacker while its partner acts',()=>{
    const s=enter('embervault-keeper');
    const attacker=s.enemy[0],target=s.player[0];
    assert.match(play(s).tell,/heavy strike for next turn/);
    const hit=play(s);
    assert.match(hit.tell,/Storm Lion Maul/);
    assert.ok(hit.events.some(e=>e.t==='action' && e.actorId===attacker.id && e.weight==='heavy' && e.targets.some(h=>h.id===target.id && h.guarded)));
    assert.equal(s.keeperMoment?.petId,target.id);
    assert.match(s.keeperMoment!.line,/guarded against Storm Lion Maul when Oss lowered the lamp/);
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

test('Corre remembers the pet who hits the incoming reserve, even after reloading its formation',()=>{
    for(const shieldIntact of [true,false]){
        const s=enter('skyweir-keeper');
        play(s);play(s);
        const resumed=JSON.parse(JSON.stringify(s)) as ShowdownSession;
        const [lead,other]=resumed.player, newcomer=resumed.enemy.find(p=>p.id===resumed.journeyIncomingId)!;
        assert.ok(newcomer.statuses.some(status=>status.kind==='shield'));
        if(!shieldIntact)newcomer.statuses=newcomer.statuses.filter(status=>status.kind!=='shield');
        const moveIndex=lead.moves.findIndex(m=>m.kind==='damage'&&lead.level>=(m.unlockLevel??1));
        const turn=resolveJourneyRound(resumed,[{kind:'move',petId:lead.id,moveIndex,targetId:newcomer.id},{kind:'guard',petId:other.id}]);
        const landed=turn.some(e=>e.t==='action'&&e.actorId===lead.id&&e.targets.some(t=>t.id===newcomer.id&&t.damage>0));
        assert.equal(landed,!shieldIntact);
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
