import { randomInt, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { firstPactStateKey, updateFirstPactProgress } from './_state.js';
import { firstPactMirrorRoster, normalizeFirstPactProgress } from '../../shared/first-pact-contract.js';
import { JOURNEY_REPLAYS, journeyBattleFormat, journeyEncounter, journeyMayFight, recordJourneyResult, winningJourneyLevels, type JourneyArtGain, type JourneyEncounter, type JourneyFight, type JourneyProgress, type JourneyTrainingNews, type WickMoment } from '../../shared/first-pact-journey.js';
import { PET_ABILITY_MILESTONES } from '../../shared/pet-ability-progression.js';
import { siteEncounter } from '../../shared/first-pact-journey-world.js';
import { HABITATS } from '../../shared/first-pact-wildlife.js';
import { WICK_GUARDIAN_TEMPLATE } from '../../shared/wick-hollow.js';
import { FIRST_PACT_MIN_LEVEL } from '../../shared/first-pact-entry.js';
import { createShowdownSession, resolveShowdownRound, sealShowdownPet, showdownPetView, elementCounteredBy, KIND_FX, type ShowdownPet, type ShowdownSession } from '../_pet-showdown/engine.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { buildShowdownAiTeam, chooseShowdownAiCommands } from '../_pet-showdown/ai.js';
import { SHOWDOWN_GUARD_COST, SHOWDOWN_METER_MAX, SHOWDOWN_PRIORITY_HEAVY, type ShowdownCommand, type ShowdownEvent } from '../../shared/pet-showdown-contract.js';
import { buildJourneyMember, courtTeam, JourneyError, journeyOptions, journeyTeam } from './_journey-party.js';
import type { JourneyCompanionRecord } from '../../shared/first-pact-journey.js';
import { nearbyJourneySite } from './_journey-world.js';
import {readActivePetEncounter} from '../pet/_active-encounter.js';
import {petEncounterActiveKey,petEncounterRequestKey,petEncounterPointerIsResolved} from '../pet/_encounter-pointer.js';

// Keep a keeper's formation reproducible while combat rolls vary on each visit.
const keeperFormations: Record<string, {seed:number; hardScale:number}> = {
    'floodbell-keeper': {seed:103,hardScale:.32}, 'lanternwood-keeper': {seed:1,hardScale:.385},
    'reedglass-keeper': {seed:2,hardScale:.34}, 'embervault-keeper': {seed:1,hardScale:.38},
    'saltwake-keeper': {seed:1,hardScale:.32}, 'skyweir-keeper': {seed:1,hardScale:.35},
};
const coreStats = ['hp','attack','defense','speed'] as const;
const storyEncounterFactors: Record<string, number> = {
    'saltwake-keeper': 0.94,
    'skyweir-keeper': 0.95,
    'sitting-3': 0.82,
    'sitting-4': 0.78,
};
const standingCourtFactors = [0.32, 0.276, 0.281, 0.273, 0.272];

function scalePetStats(pet: Pet, scale: number) {
    for (const stat of coreStats) pet[stat] = Math.max(1, Math.round(pet[stat] * scale));
}

/** The Standing Court matches each opponent's level to its opposing journey
 * member. Keep the low-level end of that curve intact for new party members. */
export function applyJourneyCourtBudget(pets: Pet[], round: number) {
    const atCap = standingCourtFactors[round];
    if (!atCap) throw new Error('Unknown Standing Court sitting.');
    for (const pet of pets) {
        const levelFraction = (pet.level - 1) / 99;
        scalePetStats(pet, 1 / (1 + (1 / atCap - 1) * levelFraction));
    }
}

function journeyOpponents(encounter:JourneyEncounter, entrants:Pet[], seed:number, replay?:JourneyFight['replay']) {
    const tier = replay ? 'champion' : encounter.tier;
    const roster = encounter.id === 'sitting-4' ? firstPactMirrorRoster(entrants, encounter.growthShareBonus)
        : {roles:encounter.roles, growthShareBonus:encounter.growthShareBonus};
    const level = replay ? 100 : encounter.level;
    const habitat=encounter.habitat ? HABITATS[encounter.habitat] : undefined;
    const opponentCount=habitat?1:4;
    const built = buildShowdownAiTeam(entrants.map(p=>({...p,level})), opponentCount, tier,
        encounter.kind==='road' ? encounter.district+1 : keeperFormations[encounter.id]?.seed ?? seed, {mirrorLevels:true, leadTemplateId:habitat?.template??(encounter.id==='wick-hollow-guardian'?WICK_GUARDIAN_TEMPLATE:undefined),
            roster:replay ? {...roster,growthShareBonus:(roster.growthShareBonus??0)+.18} : roster});
    if (built.pets.length !== opponentCount) throw new JourneyError('The opponent is still getting ready.',503);
    // Journey companions fight without modern equipment. Scale the opponents'
    // native Arena budgets to the authored encounter across all party choices.
    const curves = {scrapper:[1,.004], warrior:[1,.0065], champion:[.83,.0105]} as const;
    const [base,perLevel]=curves[tier];
    const storyFactor = storyEncounterFactors[encounter.id] ?? 1;
    const scale=replay ? (keeperFormations[encounter.id]?.hardScale??.33)
        : encounter.id==='floodbell-keeper' ? .84 : storyFactor*base/(1+(level-1)*perLevel);
    for (const p of built.pets) scalePetStats(p,scale);
    return built.pets;
}

export function createJourneyShowdown(encounter:JourneyEncounter, team:Pet[], playerName:string, sessionId:string, seed:number, replay?:JourneyFight['replay']) {
    const habitat=encounter.habitat;
    const entrants=habitat?team.slice(0,1):team;
    const host=habitat?team.find(p=>p.id==='loan:habitat-'+habitat):undefined;
    if(host && host===entrants[0])throw new JourneyError('Choose another companion to spar with '+host.name+'.');
    const opponents=host?[host]:journeyOpponents(encounter,entrants,seed,replay);
    const tier=replay?'champion':encounter.tier;
    const format=journeyBattleFormat(encounter);
    const session = createShowdownSession({sessionId,playerName,format,tier,seed,playerPets:entrants,enemyPets:opponents,
        enemyTeamName:encounter.name,rewardEligible:false,rulesetVersion:'progression-v3',partnerRules:format==='2v2'});
    session.bindingKind='journey';
    session.journeyEncounterId=encounter.id;
    return session;
}

function learnedArts(kit:ReturnType<typeof showdownPetView>,from:number,to:number):JourneyArtGain[] {
    return kit.moves
        .filter(move=>move.abilityId!=='universal:tackle' && move.abilityId!=='unavailable:signature' && move.unlockLevel!==undefined && move.unlockLevel>from && move.unlockLevel<=to)
        .map(move=>({name:move.name,level:move.unlockLevel!,mastery:!!move.upgrade,signature:move.signature,
            effect:move.effect}));
}
function artsInLevelRange(pet:Pet,from:number,to:number): JourneyArtGain[] {
    if(!PET_ABILITY_MILESTONES.some(level=>level>from && level<=to))return [];
    return learnedArts(showdownPetView(sealShowdownPet({...pet,level:to},'progression-v3')),from,to);
}

export function journeyTrainingNews(j:JourneyProgress,encounter:JourneyEncounter,entrants:Pet[]): Record<string,JourneyTrainingNews> {
    const news:Record<string,JourneyTrainingNews>={};
    for(const {key,from,to} of winningJourneyLevels(j,encounter,entrants.map(p=>p.id))){
        const pet=entrants.find(p=>p.id===key)!;
        const before=sealShowdownPet(pet,'progression-v3'),after=sealShowdownPet({...pet,level:to},'progression-v3');
        const view=showdownPetView(after);
        const statGains={hp:after.maxHp-before.maxHp,attack:after.attack-before.attack,
            defense:after.defense-before.defense,speed:view.speed-showdownPetView(before).speed};
        const learned=learnedArts(view,from,to);
        const nextLevel=encounter.id==='floodbell-handler' && from===1 && !j.cleared.includes(encounter.id)
            ? PET_ABILITY_MILESTONES.find(level=>level>to) : undefined;
        const upcoming=nextLevel && artsInLevelRange(pet,to,nextLevel)[0];
        news[key]={statGains,...(learned.length && {learned}),...(upcoming && {upcoming})};
    }
    return news;
}

export function journeyCompanionRecords(j:JourneyProgress,character:Record<string,unknown>):JourneyCompanionRecord[] {
    const choices=journeyOptions(character,j);
    return j.party.flatMap(key=>{
        const member=j.members.find(m=>m.key===key),choice=choices.find(c=>c.key===key&&!c.disabled);
        if(!member||!choice)return [];
        const pet=buildJourneyMember(choice,member,character);
        const sealed=sealShowdownPet(pet,'progression-v3'), view=showdownPetView(sealed);
        const nextLevel=PET_ABILITY_MILESTONES.find(level=>level>view.level);
        return [{key,name:view.name,level:view.level,role:view.role,element:view.element,hp:view.maxHp,
            attack:sealed.attack,defense:sealed.defense,speed:view.speed,arts:learnedArts(view,0,view.level),
            next:nextLevel?artsInLevelRange(pet,view.level,nextLevel)[0]:undefined}];
    });
}

export async function beginJourneyFight(playerName: string, body: Record<string,unknown>, ttl: number) {
    const key=firstPactStateKey(playerName);
    return withKvLock(key,async()=>{
        const raw=await kv.get(key);
        const progress=normalizeFirstPactProgress(raw);
        const j=progress.journey;
        if(!j)throw new JourneyError('Enter the crossing first.');
        const saveKey='save:'+playerName;
        const save=await kv.get<{character:Record<string,unknown>}>(saveKey);
        if(isIncapacitated(save?.character))throw new JourneyError('Recover at the hospital before starting a battle.');
        const replay=body.replayMode==='hard'||body.replayMode==='unbroken'?body.replayMode:undefined;
        if(j.drill||j.spar||(j.lobbyReturn&&!replay))throw new JourneyError('Return to the journey before challenging this handler.');
        if(j.fight){
            const existing=await kv.get<ShowdownSession>('pet:showdown:'+playerName+':'+j.fight.sessionId);
            if(existing && existing.journeyEncounterId===body.encounterId)return existing;
            throw new JourneyError('Restore your current battle first.');
        }
        if(j.spar)throw new JourneyError('Finish your companion challenge first.');
        const active=await readActivePetEncounter(playerName);
        if(active?.outcome==='hit' && !petEncounterPointerIsResolved(active,await kv.get(petEncounterRequestKey(playerName,active.requestId))))
            throw new JourneyError('Finish the wild encounter first.');
        if(j.revision!==body.revision)throw new JourneyError('Your formation has changed. Open it again.');
        const veteran=j.veteran||progress.mainStep==='complete';
        const site=replay?undefined:nearbyJourneySite(j,body.site);
        const encounter=journeyEncounter(replay?String(body.encounterId):siteEncounter(site!,j)??'');
        if(!encounter||body.encounterId!==encounter.id||j.scene)throw new JourneyError('This opponent is not ready to fight.');
        if(replay){
            if(!(j.closed||veteran)||!JOURNEY_REPLAYS.includes(encounter.id))throw new JourneyError('Speak with the tournament registrar first.');
            if(replay==='unbroken'&&JOURNEY_REPLAYS[j.unbrokenRound??0]!==encounter.id)throw new JourneyError('Finish your current Unbroken round first.');
        }else if(!journeyMayFight(j,encounter))throw new JourneyError('This opponent is not ready to fight.');
        if(site?.scene&&!j.scenes.includes(site.scene))throw new JourneyError('Speak with the keeper first.');
        if(!save || !(Number(save.character.level)>=FIRST_PACT_MIN_LEVEL))throw new JourneyError('The crossing opens at level 50.',403);
        const team=replay?courtTeam(j,body.petIds,save.character):journeyTeam(j,body.petIds,save.character);
        const sessionId=randomUUID().replaceAll('-','');
        const session=createJourneyShowdown(encounter,team,playerName,sessionId,randomInt(1,0x7fffffff),replay);
        const party=session.player.map(p=>p.id);
        const fight:JourneyFight={sessionId,encounter:encounter.id,party,...(replay?{replay}:{
            partyNames:Object.fromEntries(session.player.map(p=>[p.id,p.name])),
            arts:journeyTrainingNews(j,encounter,team.filter(p=>party.includes(p.id))),
        })};
        const next={...progress,journey:{...j,revision:j.revision+1,fight}};
        if(!kv.compareSetMany)throw new JourneyError('Battle admission is temporarily unavailable.',503);
        if(!await kv.compareSetMany([{op:'assert',key:petEncounterActiveKey(playerName),expected:active},{op:'assert',key:saveKey,expected:save},{op:'cas',key,expected:raw,value:next,ex:5*365*86400},
            {op:'cas',key:'pet:showdown:'+playerName+':'+sessionId,expected:null,value:session,ex:ttl}]))throw new JourneyError('Your party was updated. Check it before fighting.');
        return session;
    },{failClosed:true});
}
export function settleJourneyFight(playerName:string,session:ShowdownSession){
    if(!session.finished || !session.outcome)throw new JourneyError('The fight is still in progress.');
    return updateFirstPactProgress(playerName,p=>p.journey?{...p,journey:recordJourneyResult(p.journey,session.sessionId,session.outcome==='win',session.keeperMoment??session.wickMoment)}:p);
}
function ready(p:ShowdownPet,move:ShowdownPet['moves'][number],round:number){
    return p.level>=(move.unlockLevel??1) && p.readiness>=move.hold && (move.availableAtRound??0)<=round+1 && p.stamina>=move.cost;
}
type JourneyMove = ShowdownPet['moves'][number];
const damaging = (m:JourneyMove) => (KIND_FX[m.kind]?.mult ?? 0) > 0;
const heavy = (m:JourneyMove) => damaging(m) && (m.hold > 0 || m.priority <= SHOWDOWN_PRIORITY_HEAVY);
const canAct = (p:ShowdownPet) => !p.winded && !p.statuses.some(st=>st.kind==='stun');

function selectStrike(p:ShowdownPet, target:ShowdownPet, round:number, accepts:(m:JourneyMove)=>boolean) {
    if (!canAct(p)) return undefined;
    const legal = p.moves.map((move,index)=>({move,index})).filter(({move})=>accepts(move) && ready(p,move,round));
    legal.sort((a,b)=>a.move.cost-b.move.cost || b.move.power-a.move.power);
    if (!legal.length) return undefined;
    return {kind:'move' as const,petId:p.id,moveIndex:legal[0].index,targetId:target.id};
}

function ordinary(p:ShowdownPet, target:ShowdownPet, round:number):ShowdownCommand {
    return selectStrike(p,target,round,m=>m.kind==='damage') ?? selectStrike(p,target,round,damaging) ?? {kind:'rest',petId:p.id};
}

function approachCall(leads:ShowdownPet[], orders:ShowdownCommand[], target:ShowdownPet, reserve:ShowdownPet[]) {
    const aim='your '+target.name;
    if (leads.length===2 && orders.every(o=>o.kind==='move' && o.targetId===target.id)) {
        const hitters=leads.filter((p,i)=>{
            const order=orders[i];
            return order.kind==='move' && heavy(p.moves[order.moveIndex]);
        });
        if (hitters.length===1) return 'Both aim at '+aim+'. '+hitters[0].name+' winds up for a heavy hit.';
        const pair=leads[0].name+' and '+leads[1].name;
        return pair+(hitters.length?' line up heavy hits on ':' aim at ')+aim+'.';
    }
    return orders.map((order,i)=>{
        const p=leads[i];
        if (order.kind==='guard') return p.name+' guards the approach.';
        if (order.kind==='switch') {
            const incoming=reserve.find(r=>r.id===order.benchPetId)!;
            return incoming.name+' ('+incoming.element+') takes '+p.name+'’s place.';
        }
        if (order.kind==='move') return p.name+(heavy(p.moves[order.moveIndex])?' lines up a heavy hit on ':' aims at ')+aim+'.';
        if (p.winded) return p.name+' is winded.';
        if (!canAct(p)) return p.name+' is stunned.';
        return p.name+' rests.';
    }).join(' ');
}

// A visitor can recognize the animal's first move from its feeding ground.
// A partner brought home to spar uses its own trained kit and ordinary AI.
const habitatOpenings:Record<string,{kind:JourneyMove['kind']|'guard';cue:string}> = {
    floodbell:{kind:'damage', cue:'The rabbit thumps twice and crouches to spring.'},
    lanternwood:{kind:'confuse', cue:'The hawk circles low, turning tighter each time.'},
    reedglass:{kind:'guard', cue:'The turtle tucks its head and feet inside its shell. It will guard.'},
    embervault:{kind:'barrier', cue:'The fox plants all four paws and lowers its shoulders.'},
    saltwake:{kind:'freeze', cue:'The heron holds still. Frost gathers on its beak.'},
    skyweir:{kind:'debuff', cue:'The rabbit turns its back and paws at the loose snow.'},
};

function wildOpening(s:ShowdownSession, district:string) {
    const host=s.enemy[0], visitor=s.player[0];
    const opening=habitatOpenings[district];
    if (!opening || s.round!==0 || !host || !visitor || host.id==='loan:habitat-'+district || !canAct(host)) return null;
    if (opening.kind==='guard') return host.stamina>=SHOWDOWN_GUARD_COST
        ? {tell:opening.cue,orders:[{kind:'guard' as const,petId:host.id}]} : null;
    const target=opening.kind==='barrier'?host:visitor;
    const move=selectStrike(host,target,s.round,m=>m.kind===opening.kind);
    if (!move) return null;
    return {tell:opening.cue+' It’s readying '+host.moves[move.moveIndex].name+'.',orders:[move]};
}

/** Preview and execution read the same sealed formation and legal orders. */
export function journeyOrderPlan(s:ShowdownSession):{tell:string;orders:ShowdownCommand[];lampTarget?:string}|null {
    const e=journeyEncounter(s.journeyEncounterId??'');
    if (!e || s.finished) return null;
    if (e.habitat) return wildOpening(s,e.habitat);
    // On the road, teach the opening once, then let the regular opponent AI take over.
    // The quarry needs the windup, strike and recovery. The pass needs the switch.
    if (e.kind==='road') {
        const teachingRounds=e.district===3?3:e.district===5?2:1;
        if(s.round>=teachingRounds)return null;
    } else if (!['keeper','round','acolyte'].includes(e.kind)) return null;
    const foes=s.player.filter(p=>!p.ko&&!p.benched), leads=s.enemy.filter(p=>!p.ko&&!p.benched);
    if (!foes.length || !leads.length) return null;
    if (e.id==='floodbell-keeper' && !s.enemy.slice(0,2).every(p=>leads.includes(p))) return null;
    const [a,b]=leads,[target,second=target]=foes;
    const orders=leads.map(p=>ordinary(p,target,s.round));
    const phase=s.round%3;
    const lesson=e.kind==='round'?[0,1,4,5][Number(e.id.slice(-1))-1]:e.district;
    const reserve=s.enemy.filter(p=>p.benched&&!p.ko);
    function changeLead(p:ShowdownPet, incoming?:ShowdownPet) {
        if (!incoming || p.winded || p.statuses.some(st=>st.kind==='movelock')) return false;
        orders[leads.indexOf(p)]={kind:'switch',petId:p.id,benchPetId:incoming.id};
        return true;
    }
    function brace(p = a) {
        if (!canAct(p) || p.stamina<SHOWDOWN_GUARD_COST) return false;
        orders[leads.indexOf(p)]={kind:'guard',petId:p.id};
        return true;
    }
    let tell:string, lampTarget:string|undefined;
    if (lesson===0) {
        const guarding=(s.round+(e.id==='sitting-1'?1:0))%2===0 && brace();
        if (!guarding && b && orders.every(order=>order.kind==='move')) {
            tell=e.name+'’s '+a.name+' and '+b.name+' aim at your '+target.name+'.';
        } else {
            tell=leads.map((pet,i)=>{
                const who=i===0?e.name+'’s '+pet.name:pet.name;
                if (orders[i].kind==='guard') return who+' braces.';
                if (orders[i].kind==='move') return who+' aims at your '+target.name+'.';
                return who+' takes a breather.';
            }).join(' ');
        }
    } else if (lesson===1) {
        let marking='';
        if (!target.statuses.some(st=>st.kind==='mark')) {
            for (const [i,p] of leads.entries()) {
                const mark=selectStrike(p,target,s.round,m=>m.kind==='mark');
                if (mark) {orders[i]=mark; marking=' '+p.name+' lines up a mark.'; break;}
            }
        }
        tell=approachCall(leads,orders,target,reserve)+marking;
    } else if (lesson===2) {
        const pull=e.kind!=='road' && s.player.some(p=>p.benched&&!p.ko) && selectStrike(a,target,s.round,m=>m.kind==='pull');
        if (pull) {orders[0]=pull; tell=a.name+' takes aim at '+target.name+' with the hook.';}
        else tell=changeLead(a,reserve[0])?reserve[0].name+' is coming forward.':a.name+' holds the front position.';
    } else if (lesson===3) {
        const caller=s.enemy[0];
        const threatened=s.journeyLampTarget ? foes.find(p=>p.id===s.journeyLampTarget) : target;
        const hit=threatened && selectStrike(caller,threatened,s.round,heavy);
        if (!leads.includes(caller)) tell=a.name+' takes over the lamp lane.';
        else if (phase===0 && caller.moves.some(m=>heavy(m)&&caller.level>=(m.unlockLevel??1))) {
            orders[0]={kind:'rest',petId:caller.id};
            lampTarget=target.id;
            tell='The lamp rises over '+target.name+'’s lane. '+caller.name+' prepares a heavy strike for next turn.';
        } else if (phase===1 && !threatened) {
            orders[0]={kind:'rest',petId:caller.id};
            tell='The marked companion has left the lane. '+caller.name+' holds the strike.';
        } else if (phase===1 && hit && threatened) {
            orders[0]=hit; tell='The lamp falls. '+caller.name+' aims '+caller.moves[hit.moveIndex].name+' at '+threatened.name+'.';
        } else if (phase===2) {
            orders[0]={kind:'rest',petId:caller.id}; tell=caller.name+' lowers the lamp and rests.';
        } else tell='The lamp stays low. '+caller.name+' holds the lane.';
    } else if (lesson===4) {
        const caster=leads.find(p=>canAct(p) && p.meter>=SHOWDOWN_METER_MAX && p.signatureMove.abilityId!=='unavailable:signature'
            && damaging(p.signatureMove) && ready(p,p.signatureMove,s.round));
        if (caster) {
            orders[leads.indexOf(caster)]={kind:'super',petId:caster.id,targetId:target.id};
            tell=(foes.length>1?'The flag crosses both posts. ':'The flag points to '+target.name+'. ')+caster.name+' readies '+caster.signatureMove.name+'.';
        } else {
            if (b) orders[1]=ordinary(b,second,s.round);
            const targets=foes.filter(p=>orders.some(o=>o.kind==='move' && o.targetId===p.id));
            tell=targets.length?'The flag points to '+targets.map(p=>p.name).join(' and ')+'.':'The flag drops while the crew recovers.';
        }
    } else {
        if (phase===0) {
            const guard = e.id==='sitting-4' ? leads.find(p=>p.role==='defender') ?? a : a;
            if (!brace(guard) && guard!==a) brace(a);
        } else if (phase===1) {
            const incoming=reserve.find(p=>p.element===elementCounteredBy(target.element)) ?? reserve[0];
            changeLead(a,incoming);
        } else {
            for (const p of [...leads].sort((x,y)=>Number(y.id===s.journeyIncomingId)-Number(x.id===s.journeyIncomingId))) {
                const hit=selectStrike(p,target,s.round,heavy);
                if (hit) {orders[leads.indexOf(p)]=hit; break;}
            }
        }
        // A lock, an empty bench or a skipped turn can break the three-round pattern.
        // Call the two orders the party will face in its current formation.
        tell=approachCall(leads,orders,target,reserve);
    }
    return {tell,orders,...(lampTarget?{lampTarget}:{})};
}

function rememberKeeperTurn(s:ShowdownSession, keeper:JourneyEncounter, events:ShowdownEvent[], calledReserve?:string) {
    function save(id:string,priority:number,detail:string,reply:(name:string)=>string){
        if((s.keeperMoment?.priority??0)>=priority)return;
        const pet=s.player.find(p=>p.id===id);
        if(pet)s.keeperMoment={petId:id,name:pet.name,priority,line:pet.name+' '+detail,
            reply:reply(pet.name)};
    }
    const guards=new Set<string>();
    let newLead=s.journeyIncomingId;
    for(const [index,event] of events.entries()){
        if(event.t==='switch' && event.side==='enemy' && !event.reinforcement && event.inId===calledReserve)newLead=event.inId;
        if(event.t!=='action')continue;
        if(event.actorSide==='enemy'){
            if(event.targets.some(t=>t.id===event.actorId&&t.applied==='guard'))guards.add(event.actorId);
            const hit=event.targets.find(t=>t.guarded&&t.damage>0);
            if(keeper.district===3&&hit&&event.actorId===s.enemy[0].id&&s.journeyLampTarget===hit.id&&event.weight==='heavy')
                save(hit.id,4,'guarded against '+event.moveName+' when Oss lowered the lamp.',
                    name=>'You had '+name+' ready when I lowered the lamp. I thought that hit would do more.');
            if(keeper.district===4&&hit&&event.super&&event.targets.filter(t=>t.damage>0).length>=2)
                save(hit.id,4,'guarded against '+event.moveName+' when Valeh signaled across both posts.',
                    name=>'I waved across both posts. You still had time to call a guard for '+name+'.');
            if(keeper.district===2&&event.moveKind==='pull'){
                // Pull emits its switch immediately before the action. A knockout
                // reinforcement or an earlier voluntary switch is a different beat.
                const swap=events[index-1];
                if(swap?.t==='switch'&&swap.side==='player'&&!swap.reinforcement&&event.targets.some(t=>t.id===swap.outId&&t.damage>0)){
                    const out=s.player.find(p=>p.id===swap.outId);
                    if(out)save(swap.inId,4,'came off the bench when Renn’s hook pulled '+out.name+' out.',
                        name=>'I meant to pull '+out.name+' out. Then I looked up and there was '+name+'.');
                }
            }
            continue;
        }
        const hit=event.targets.find(t=>t.damage>0&&s.enemy.some(p=>p.id===t.id));
        const foe=hit&&s.enemy.find(p=>p.id===hit.id);
        if(hit&&foe){
            if(keeper.district===0&&guards.has(s.enemy[0].id)&&foe.id===s.enemy[1].id)
                save(event.actorId,4,'hit '+foe.name+' while Eda’s '+s.enemy[0].name+' guarded.',
                    name=>'I had '+s.enemy[0].name+' guarding. Your '+name+' went straight for '+foe.name+'.');
            if(keeper.district===5&&foe.id===newLead)
                save(event.actorId,4,'caught '+foe.name+' with '+event.moveName+' after Corre brought it in.',
                    name=>'I brought '+foe.name+' in, and '+name+' caught it with '+event.moveName+'. That switch cost me.');
            save(event.actorId,hit.ko?3:2,(hit.ko?'knocked out ':'hit ')+foe.name+' with '+event.moveName+'.',
                name=>name+' got my '+foe.name+' with '+event.moveName+'.'+(hit.ko?' I had to call it back.':' I remember that one.'));
        }else {
            const action=event.moveKind==='guard'?'held its guard':event.moveKind==='rest'?'stopped to catch its breath':'used '+event.moveName;
            save(event.actorId,1,action+' in the match with '+keeper.name+'.',name=>'I remember when '+name+' '+action+'.');
        }
    }
}

export function resolveJourneyRound(s:ShowdownSession, playerOrders:ShowdownCommand[]) {
    const plan=journeyOrderPlan(s);
    const orders=plan?.orders ?? chooseShowdownAiCommands(s);
    const wick=s.journeyEncounterId==='lanternwood-keeper';
    const focus=wick?s.player.find(p=>!p.benched&&!p.ko):undefined;
    const pair=wick?s.enemy.filter(p=>!p.benched&&!p.ko):[];
    const doubleFocus=focus && pair.length===2 && orders.length===2 &&
        orders.every(o=>o.kind==='move' && o.targetId===focus.id);
    const events=resolveShowdownRound(s,playerOrders,orders);
    if(wick){
        function remember(petId:string,kind:NonNullable<WickMoment['kind']>,words:(name:string)=>string){
            const priority={withdraw:4,guard:4,knockout:3,hit:2,order:1}[kind];
            if((s.wickMoment?.priority??0)>=priority)return;
            const pet=s.player.find(p=>p.id===petId);
            if(pet)s.wickMoment={petId,name:pet.name,kind,priority,line:words(pet.name),reply:
                kind==='withdraw'?'I had both leads watching '+pet.name+'. Then you called it back.':
                kind==='guard'?pet.name+' took both hits. I should have split my pair.':
                kind==='knockout'?'I lost my pair when '+pet.name+' got through. I remember that.':
                'I remember '+pet.name+' from the lamp trail.'};
        }
        const guarded=new Set<string>();
        for(const event of events){
            if(event.t==='switch' && event.side==='player' && event.outId===focus?.id && doubleFocus &&
                playerOrders.some(o=>o.kind==='switch'&&o.petId===event.outId&&o.benchPetId===event.inId)){
                remember(event.outId,'withdraw',n=>'Both of Leth’s leads were watching '+n+' when you called for the switch.');
            }
            if(event.t!=='action')continue;
            if(event.actorSide==='enemy' && focus && pair.some(p=>p.id===event.actorId) &&
                event.targets.some(t=>t.id===focus.id&&t.guarded&&t.damage>0)){
                guarded.add(event.actorId);
                if(guarded.size===2)remember(focus.id,'guard',n=>n+' guarded through hits from both of Leth’s leads in one turn.');
            }
            if(event.actorSide!=='player')continue;
            const fallen=pair.find(p=>event.targets.some(t=>t.id===p.id&&t.ko&&t.damage>0));
            if(fallen && pair.length===2)remember(event.actorId,'knockout',n=>n+' broke up Leth’s pair by dropping '+fallen.name+'.');
            if(event.targets.some(t=>t.damage>0))remember(event.actorId,'hit',n=>n+' landed '+event.moveName+' at Lanternwood.');
            remember(event.actorId,'order',n=>n+' used '+event.moveName+' at Lanternwood.');
        }
    }
    const encounter=journeyEncounter(s.journeyEncounterId??'');
    const swap=orders.find(o=>o.kind==='switch');
    if(!wick&&encounter?.kind==='keeper')rememberKeeperTurn(s,encounter,events,swap?.benchPetId);
    s.journeyLampTarget=plan?.lampTarget;
    s.journeyIncomingId=swap && events.some(e=>e.t==='switch' && e.side==='enemy' && e.inId===swap.benchPetId)
        ? swap.benchPetId : undefined;
    return events;
}
