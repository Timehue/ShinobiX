// Replay Eda's two openings against the same sealed party used on the road.
import assert from 'node:assert/strict';
import { JOURNEY_LOANS, newJourney, journeyEncounter } from '../shared/first-pact-journey.ts';
import { createJourneyShowdown, resolveJourneyRound } from '../api/first-pact/_journey-battle.ts';
import { journeyTeam } from '../api/first-pact/_journey-party.ts';
import { buildShowdownAiTeam, chooseShowdownAiCommands } from '../api/_pet-showdown/ai.ts';
import { createShowdownSession } from '../api/_pet-showdown/engine.ts';

const encounter=journeyEncounter('floodbell-keeper');
const party=JOURNEY_LOANS.map(id=>'loan:'+id);
const loans=journeyTeam({...newJourney(),party,members:party.map(key=>({key,level:10}))},party,{});
assert.ok(loans.every(pet=>pet.level===10 && pet.growthPoints===27));
// Preserve an unadjusted comparator without adding a balance override to admission.
const roster=buildShowdownAiTeam(loans,4,encounter.tier,103,{mirrorLevels:true,
    roster:{roles:encounter.roles,growthShareBonus:encounter.growthShareBonus}}).pets;
const active = side => side.filter(pet => !pet.ko && !pet.benched);
function attackOrRest(session, actor, target) {
    const moves = actor.moves.map((move, index) => ({ move, index })).filter(({ move }) =>
        move.kind === 'damage' && move.cost <= actor.stamina && move.hold <= actor.readiness &&
        actor.level >= (move.unlockLevel ?? 1) && (move.availableAtRound ?? 0) <= session.round + 1);
    moves.sort((first, second) => first.move.cost - second.move.cost);
    if (!moves.length) return { kind: 'rest', petId: actor.id };
    return { kind: 'move', petId: actor.id, moveIndex: moves[0].index, targetId: target.id };
}
function battle(seed, tactic, scale) {
    const session=scale===1 ? createShowdownSession({sessionId:'baseline',playerName:'Guest',format:'2v2',
        tier:encounter.tier,seed,playerPets:loans,enemyPets:roster,enemyTeamName:encounter.name,
        rewardEligible:false,rulesetVersion:'progression-v3',partnerRules:true})
        : createJourneyShowdown(encounter,loans,'Guest','slice',seed);
    session.journeyEncounterId=encounter.id;
    assert.deepEqual(session.enemy.map(pet=>pet.role),encounter.roles);
    const [defender,assassin]=session.enemy;
    const lead=session.player[0];
    let opening;
    while (!session.finished && session.round < 100) {
        const player = active(session.player), enemy = active(session.enemy);
        const playerOrders = session.round >= 2 ? chooseShowdownAiCommands(session, 'player')
            : player.map((actor, slot) => {
                if (tactic === 'Brace' && session.round === 0 && slot === 0) return { kind: 'guard', petId: actor.id };
                const targetDefender = tactic === 'Brace' && session.round === 1;
                const partner = enemy.find(p => p.id === assassin.id);
                return attackOrRest(session, actor, targetDefender ? enemy[0] : (partner ?? enemy[0]));
            });
        const events=resolveJourneyRound(session,playerOrders);
        if (session.round===1) {
            opening={leadHpLost:lead.maxHp-lead.hp, assassinHpLost:assassin.maxHp-assassin.hp};
            assert.ok(events.some(event=>event.t==='action' && event.actorId===assassin.id &&
                event.targets.some(hit=>hit.id===lead.id && hit.damage>0 && !!hit.guarded===(tactic==='Brace'))));
            assert.equal(defender.hp,defender.maxHp);
        }
    }
    assert.ok(session.finished, 'Fixture exceeded 100 rounds');
    return { outcome: session.outcome, rounds: session.round, opening };
}
for (const scale of [1, 0.84]) {
    for (const tactic of ['Press', 'Brace']) {
        let wins = 0;
        for (let seed = 100; seed < 132; seed++) {
            const result = battle(seed, tactic, scale);
            if (result.outcome === 'win') wins++;
            if (seed === 103) {
                console.log({ scale, tactic, seed, ...result });
                if (scale === 0.84) assert.equal(result.outcome, 'win', tactic);
            }
        }
        console.log({ scale, tactic, wins, battles: 32 });
    }
}
