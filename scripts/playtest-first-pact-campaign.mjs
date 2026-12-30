/** Run with node --import tsx scripts/playtest-first-pact-campaign.mjs [owned|detours|newcomer|field-partners|postgame].
 * Each run starts a fresh party. The order driver spends only earned points
 * and settles every defeat, including the four-round tournament reset.
 */
import assert from 'node:assert/strict';
import { JOURNEY_LOANS, JOURNEY_REPLAYS, JOURNEY_ROADS, JOURNEY_ROUNDS, earnedJourneyLevel, fenBoutDue, journeyEncounter, journeyMayFight, newJourney, recordJourneyResult } from '../shared/first-pact-journey.ts';
import { healJourney, journeyHealthShare, sealJourneyHealth, startAtJourneyHealth, usesJourneyHealth } from '../shared/first-pact-health.ts';
import { HABITATS } from '../shared/first-pact-wildlife.ts';
import { journeyPerformance } from '../api/first-pact/_journey-world.ts';
import { chooseJourneyParty, courtTeam, journeyOptions, journeyTeam, allocateJourneyGrowth, withRivalElement } from '../api/first-pact/_journey-party.ts';
import { applyJourneyCourtBudget, createJourneyShowdown, resolveJourneyRound } from '../api/first-pact/_journey-battle.ts';
import { createFirstPactProgress, expectedFirstPactStandingCourtRound, firstPactMirrorRoster, firstPactRosterOf, settleFirstPactStandingCourtRound } from '../shared/first-pact-contract.ts';
import { settleJourneyTraining } from '../api/first-pact/_journey-training.ts';
import { buildShowdownAiTeam, chooseShowdownAiCommands } from '../api/_pet-showdown/ai.ts';
import { createShowdownSession, resolveShowdownRound } from '../api/_pet-showdown/engine.ts';
import { createOwnedPet } from '../api/pet/_owned-pet.ts';
import { gainServerPetXp } from '../api/pet/_progress.ts';

// Trainers who watch the only way along each road, before and after its handler.
const WAYSIDE={floodbell:[['linnet'],['maud','rafe']],lanternwood:[['wilm'],['corby','tace']],reedglass:[['hale'],['dunstan','merle']],
    embervault:[['kip'],['stig','alda','bartle']],saltwake:[['moll'],['petra','swain','idony']],skyweir:[['osric','signe'],['runa','ketil']]};

function routeFor(name) {
    const route=JOURNEY_ROADS.flatMap((road,i)=>{
        // Fen stands on two of the roads until he is beaten.
        const waits=fenBoutDue(newJourney(),road.id);
        const [before,after]=WAYSIDE[road.id].map(names=>names.map(trainer=>'road-'+trainer));
        const stops=[...before,'handler',...after,...(waits?['spur-b']:[]),'acolyte-a','acolyte-b','keeper'].map(suffix=>journeyEncounter(road.id+'-'+suffix));
        if(name==='detours'){
            if(i===1)stops.push(journeyEncounter('wick-hollow-guardian'));
            stops.push(...['spur-a',...(waits?[]:['spur-b']),'habitat'].map(suffix=>journeyEncounter(road.id+'-'+suffix)));
        }
        if(name==='newcomer' && i===2)stops.push(journeyEncounter('reedglass-handler'));
        if(name==='field-partners')stops.splice(before.length+1,0,journeyEncounter(road.id+'-habitat'),journeyEncounter(road.id+'-handler'));
        return stops;
    });
    return [journeyEncounter('fen-first'),...route,...JOURNEY_ROUNDS];
}
const runs = 16;
const pairs = [[0,1],[2,3],[0,2],[1,3],[0,3],[1,2]];

function formationAfter(party, defeats) {
    const leads = pairs[defeats%pairs.length].filter(i=>i<party.length).map(i=>party[i]);
    return [...leads,...party.filter(key=>!leads.includes(key))];
}

function finishFight(fight, onRound) {
    while (!fight.finished && fight.round<150) {
        const commands = chooseShowdownAiCommands({...fight,tier:'champion'},'player');
        if (fight.journeyEncounterId) {
            const events=resolveJourneyRound(fight,commands);
            onRound?.(events);
        }
        else resolveShowdownRound(fight,commands,chooseShowdownAiCommands(fight));
    }
    assert.ok(fight.finished,fight.journeyEncounterId+' did not settle');
    return fight.outcome==='win';
}

// Four distinct standard species, covering the four native roles. Vary their
// permanent levels and include an unselected fifth pet in the fully owned save.
function makeCharacter(count) {
    const pets = [23, 96, 100, 1, 42].slice(0, count).map((level, i) => {
        const pet = createOwnedPet('standard-' + i, {
            origin:'wild', instanceId:'field-pet-' + i, secureInt:min => min,
        });
        return gainServerPetXp(pet, 50 * level * (level - 1) + 35);
    });
    return {level:50, pets};
}

function verifyTraining(character, journey) {
    const proof = {proof:journey.finalProof, finalists:journey.finalists};
    assert.ok(proof.proof);
    const paid = settleJourneyTraining(character, proof);
    assert.deepEqual(paid.firstPactJourneyTraining.owed, []);
    assert.deepEqual(paid.firstPactJourneyTraining.receipts.map(r => 'owned:' + r.petId).sort(),
        journey.finalists.filter(key => key.startsWith('owned:')).sort());
    for (const [index, before] of character.pets.entries()) {
        const after = paid.pets[index];
        const delta = journey.finalists.includes('owned:' + before.id) ? Math.min(10,100-before.level) : 0;
        assert.equal(after.level, before.level + delta);
        const expected = delta ? gainServerPetXp(before, 50 * delta * (2*before.level + delta - 1)) : before;
        assert.deepEqual(after, expected);
    }
    assert.equal(settleJourneyTraining(paid, proof), paid);
}

function playParty(name, count) {
    const character = makeCharacter(count);
    const choices = journeyOptions(character);
    const owned = choices.filter(p => p.owned && !p.disabled).slice(0,4).map(p => p.key);
    const original = owned;
    assert.equal(owned.length, Math.min(4,count));
    const route=routeFor(name),tournamentStart=route.findIndex(e=>e.kind==='round');
    assert.equal(route.length,name==='detours'?69:name==='newcomer'?53:name==='field-partners'?64:52);
    const ledger = route.map(()=>({minLead:Infinity,maxLead:0,wins:0,losses:0}));
    const recruitActions = new Map();
    for (let run=1; run<=runs; run++) {
        let party=original;
        let journey = withRivalElement(chooseJourneyParty({...newJourney(),scenes:['wake','doorstep']},party,choices),character);
        const fen=journey.rival.element;
        const defeats = new Map();
        let index = 0, restedAt;
        for (let attempt=1; index<route.length && attempt<=250; attempt++) {
            const e = route[index];
            const practice=name==='newcomer' && e.id==='reedglass-handler' && journey.cleared.includes('reedglass-keeper');
            if(practice && party===original){
                const recruit=choices.find(p=>p.owned&&!original.includes(p.key)).key;
                // Reedglass ends at 46, and the bout with Fen there can add one more.
                restedAt=journey.members.find(p=>p.key===original[3]).level;
                assert.ok(restedAt===46 || restedAt===47);
                party=[...original.slice(0,3),recruit];
                journey=chooseJourneyParty(journey,party,choices);
                assert.equal(journey.members.find(p=>p.key===recruit).level,1);
            }
            // Field travel and dialogue are covered by the walking suite. Supply
            // the prerequisites for a witnessed solo bout, then use its real gate.
            journey={...journey,scene:null};
            if(e.habitat){
                const home=HABITATS[e.habitat].area;
                journey={...journey,position:{area:home,x:0,y:0},wildlife:{...journey.wildlife,
                    [home]:party[0],[e.habitat+'-road']:party[0]}};
            }
            assert.ok(journeyMayFight(journey,e),e.id+' must be available at this point');
            if (e.kind==='road' || e.id==='sitting-1') for (const member of journey.members.filter(m=>party.includes(m.key))) {
                const n = member.level-1, agility=Math.floor(n/2);
                journey = allocateJourneyGrowth(journey,member.key,{power:n,vitality:n,agility,guard:n-agility},character);
            }
            const seed = run*3917+attempt*137;
            const id = name+'-'+run+'-'+attempt;
            // Try each distinct opening pair after a defeat. Keep the last
            // successful formation when the bracket sends us back through it.
            const losses=defeats.get(e.id)??0;
            const visitor=(run-1+losses)%party.length;
            const formation=name==='field-partners' && e.habitat
                ? [party[visitor],...party.filter(key=>key!==party[visitor])]
                : formationAfter(party,losses);
            const fight = createJourneyShowdown(e,journeyTeam(journey,formation,character),'playtest',id,seed,
                undefined,0,undefined,journey.rival.element,50021+run*4001+attempt*211);
            const entrants=e.habitat?formation.slice(0,1):formation;
            // Walk back to a bed when the party is worn down, as a careful traveler would.
            if(entrants.reduce((sum,key)=>sum+journeyHealthShare(journey,key),0)<700*entrants.length)journey=healJourney(journey);
            const health=usesJourneyHealth(journey,e)?sealJourneyHealth(journey,entrants):undefined;
            if(health)startAtJourneyHealth(fight.player,health);
            // Count one first shrine fight per new recruit. Settling a team
            // victory alone cannot show whether the recruit helped in battle.
            const firstShrineTest=name==='field-partners' && e.id.endsWith('-acolyte-a') && !losses;
            const recruitKey=firstShrineTest ? party[0] : undefined;
            let landedHit=false;
            function watchRecruit(events){
                landedHit ||= events.some(event=>event.t==='action' && event.actorId===recruitKey &&
                    event.targets.some(t=>t.damage>0 && fight.enemy.some(foe=>foe.id===t.id)));
            }
            const won=finishFight(fight,recruitKey ? watchRecruit : undefined);
            const row=ledger[index];
            if(recruitKey)recruitActions.set(recruitKey,(recruitActions.get(recruitKey)??0)+Number(landedHit));
            row.minLead=Math.min(row.minLead,fight.player[0].level);
            row.maxLead=Math.max(row.maxLead,fight.player[0].level);
            row[won?'wins':'losses']++;
            const before = journey.members;
            journey = recordJourneyResult({...journey,fight:{sessionId:id,encounter:e.id,party:entrants,health}},id,won,
                undefined, fight.participationIds, journeyPerformance(fight));
            const rewards = journey.lastResult.experience ?? [];
            if (!won) assert.deepEqual(journey.members,before);
            for (const gain of rewards) {
                assert.ok(entrants.includes(gain.key));
                if (gain.bonus) assert.ok(fight.participationIds.includes(gain.key));
                const member = journey.members.find(m=>m.key===gain.key);
                assert.equal(member.level,gain.to);
                assert.equal(member.xp??0,gain.after);
            }
            if (won && e.id==='floodbell-handler') assert.ok(rewards.some(g=>g.bonus>0));
            if(won && e.habitat)assert.ok(journey.lastResult.levels.every(row=>row.key===entrants[0]));
            if(won && name==='field-partners'){
                if(e.habitat){
                    const recruit='loan:habitat-'+e.habitat;
                    party=[recruit,original[1],original[0],original[3]];
                    journey=chooseJourneyParty(journey,party,journeyOptions(character,journey));
                    assert.equal(journey.members.find(m=>m.key===recruit).level,1);
                }else if(e.kind==='road'&&route[index-1]?.habitat){
                    assert.deepEqual(journey.lastResult.levels.find(gain=>gain.key===party[0]),
                        {key:party[0],from:1,to:earnedJourneyLevel(journey)});
                }
            }
            if (won && practice) {
                // The recruit catches up. Returning companions can cross a level
                // in this same match, but only a fighter earns more practice XP.
                assert.deepEqual(journey.lastResult.levels.find(g=>g.key===party[3]),{key:party[3],from:1,to:46});
                for (const key of party.slice(0,3)) {
                    const reward=rewards.find(g=>g.key===key);
                    if (fight.participationIds.includes(key)) assert.ok(reward && reward.bonus===reward.gained && reward.gained>0);
                    else assert.equal(reward,undefined);
                }
            }
            if (won) index++;
            else {
                defeats.set(e.id,(defeats.get(e.id)??0)+1);
                if (e.kind==='round') index=tournamentStart;
            }
        }
        if (index<route.length) console.table(ledger);
        assert.equal(index,route.length,name+' run '+run+' stopped at '+route[index]?.id);
        assert.equal(journey.rival.element,fen,'a new party must not change Fen’s companion');
        assert.deepEqual([...journey.finalists].sort(),[...party].sort());
        assert.deepEqual(journey.members.filter(m=>party.includes(m.key)).map(m=>m.level),party.map(()=>100));
        if(name==='newcomer')assert.equal(journey.members.find(m=>m.key===original[3]).level,restedAt);
        verifyTraining(character,journey);
    }
    console.log(name+' · '+original.map(key=>choices.find(c=>c.key===key).name).join(', '));
    console.table(ledger.map((row,i)=>({stop:route[i].id,...row})));
    if(name==='field-partners'){
        assert.equal(recruitActions.size,JOURNEY_ROADS.length);
        for(const [key,hits] of recruitActions)assert.ok(hits>0,key+' never landed a hit at the shrine');
        console.log('First shrine battles in which each recruit landed a hit (out of '+runs+')');
        console.table(Object.fromEntries(recruitActions));
    }
    console.log(runs+' complete journeys, level-100 finalists and correct permanent training for each.');
}

function playVeteran() {
    const initial=newJourney(), party=JOURNEY_LOANS.map(id=>'loan:'+id);
    let journey={...initial,scene:null,veteran:true,lobbyReturn:{position:initial.position,scene:initial.scene},
        position:{area:'tournament-lobby',x:6,y:4}};
    function challenge(id,mode,attempt,defeats) {
        const order=formationAfter(party,defeats);
        const team=courtTeam(journey,order,{});
        const sessionId=mode+'-'+id+'-'+attempt;
        const s=createJourneyShowdown(journeyEncounter(id),team,'registrar',sessionId,137*attempt+3917,mode);
        const won=finishFight(s);
        journey=recordJourneyResult({...journey,fight:{sessionId,encounter:id,party:order,replay:mode}},sessionId,won);
        return won;
    }
    const table={};
    for(const id of JOURNEY_REPLAYS) {
        let wins=0;
        for(let seed=1;seed<=runs;seed++) if(challenge(id,'hard',seed,seed-1)) wins++;
        table[id]={wins,losses:runs-wins};
    }
    console.table(table);
    assert.deepEqual(new Set(journey.hardWins),new Set(JOURNEY_REPLAYS));
    const losses=new Map();
    let attempts=0;
    while(!journey.unbrokenClears && attempts<400) {
        const round=journey.unbrokenRound??0,id=JOURNEY_REPLAYS[round];
        if(!challenge(id,'unbroken',++attempts,losses.get(id)??0)){
            losses.set(id,(losses.get(id)??0)+1);
            assert.equal(journey.unbrokenRound,0);
        }
    }
    assert.equal(journey.unbrokenClears,1,'the practice party never won seven consecutive rounds');
    assert.deepEqual(journey.party,[]);
    assert.deepEqual(journey.members,[]);
    console.log('Unbroken cleared with the registrar’s practice party in '+attempts+' battles.');
    playStandingCourt(journey, party);
}

function playStandingCourt(journey, party) {
    let progress = {...createFirstPactProgress(), journey};
    const defeats = new Map();
    let attempts = 0;
    while (!progress.standingCourt.clears && attempts < 400) {
        const round = expectedFirstPactStandingCourtRound(progress);
        assert.ok(round, 'the registrar did not admit the veteran');
        const order = formationAfter(party, defeats.get(round.id) ?? 0);
        const team = courtTeam(journey, order, {});
        const authored = firstPactRosterOf(round);
        const roster = authored.mirrorsPlayer ? firstPactMirrorRoster(team, authored.growthShareBonus) : authored;
        const seed = 3917 + 137 * ++attempts;
        const enemy = buildShowdownAiTeam(team, 4, round.tier, seed, {mirrorLevels:true, roster});
        applyJourneyCourtBudget(enemy.pets, round.round);
        const sessionId = 'court-' + attempts;
        const fight = createShowdownSession({sessionId, playerName:'registrar', format:'2v2', tier:round.tier,
            seed, playerPets:team, enemyPets:enemy.pets, enemyTeamName:round.opponent, rewardEligible:false, partnerRules:true});
        const won = finishFight(fight);
        const settled = settleFirstPactStandingCourtRound(progress, round.id, won ? 'win' : 'loss', sessionId);
        assert.ok(settled.advanced);
        progress = settled.progress;
        if (!won) {
            defeats.set(round.id, (defeats.get(round.id) ?? 0) + 1);
            assert.equal(progress.standingCourt.round, 0);
        }
    }
    assert.equal(progress.standingCourt.clears, 1, 'the practice party never won all five sittings');
    assert.equal(progress.standingCourt.best, 5);
    assert.equal(progress.standingCourt.round, 0);
    assert.ok(progress.flags.includes('answered-standing-court'));
    assert.deepEqual(progress.journey.party, []);
    console.log('Standing Court cleared with the registrar’s practice party in ' + attempts + ' battles.');
}

const cases = {owned:5, detours:4, newcomer:5, 'field-partners':4};
const requested = process.argv[2];
if (requested && requested!=='postgame' && !Object.hasOwn(cases,requested)) throw new Error('Choose '+Object.keys(cases).join(', ')+' or postgame.');
for (const [name,count] of Object.entries(cases)) if (!requested || requested===name) playParty(name,count);
if(!requested || requested==='postgame') playVeteran();
