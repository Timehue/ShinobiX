import assert from 'node:assert/strict';
import test from 'node:test';
import { newJourney } from '../../../../shared/first-pact-journey';
import { meadowSlot } from '../../../../shared/first-pact-meadows';
import { journeySpecies } from './journey-follower';
import { agilityCritText, journeyPointsLeft, planJourneyTraining, trainingPlans, trainingTrail } from './journey-training-plan';

test('the Agility line gives the critical chance and when it stops growing', () => {
    assert.equal(agilityCritText(0), '0% chance of a critical hit.');
    assert.equal(agilityCritText(20), '20% chance of a critical hit.');
    assert.match(agilityCritText(109), /critical hit\.$/);
    for (const points of [110, 297])
        assert.equal(agilityCritText(points), '50% chance of a critical hit, the most possible.');
});

/** Beside the first clearing of the first road. */
const [x,y] = meadowSlot('floodbell-road',0,undefined,['standard-1'])!.home;

test('a missing companion has no training, and each committed point reduces the available budget', () => {
    assert.equal(journeyPointsLeft(undefined), 0);
    assert.equal(journeyPointsLeft({ key: 'owl', level: 1 }), 0);
    assert.equal(journeyPointsLeft({ key: 'owl', level: 6, allocation: { power: 3 } }), 12);
    assert.equal(journeyPointsLeft({ key: 'owl', level: 6, allocation: { power: 3, guard: 8, vitality: 2, agility: 2 } }), 0);
});

test('a suggested plan spends exactly the available points and never moves saved ones', () => {
    for (let level = 1; level <= 100; level++) {
        const earned = 3 * (level - 1);
        for (const plan of trainingPlans) {
            const saved = Object.freeze({ power: Math.floor(earned * .8), agility: Math.floor(earned * .12) });
            const member = { key: 'reed', level, allocation: saved };
            const draft = planJourneyTraining(member, plan);
            assert.ok(Object.values(draft).every(value => Number.isInteger(value) && value >= 0));
            assert.equal(draft.vitality + draft.power + draft.guard + draft.agility, earned);
            assert.ok(draft.power >= saved.power && draft.agility >= saved.agility);
            assert.deepEqual(planJourneyTraining({ ...member, allocation:draft }, trainingPlans[0]), draft);
        }
    }
});

test('each plan has a distinct priority and a fresh preview starts from the same save', () => {
    const fresh = { key: 'reed', level: 17 };
    const [even, strike, guard, swift] = trainingPlans.map(plan=>planJourneyTraining(fresh, plan));
    assert.deepEqual(even, { vitality:12, power:12, guard:12, agility:12 });
    assert.equal(strike.power,24);
    assert.equal(swift.agility,24);
    assert.ok(guard.guard > guard.vitality && guard.vitality > guard.power);
    assert.deepEqual(planJourneyTraining(fresh,trainingPlans[0]),even);
});

test('a wild training suggestion respects the current road, open tracks, party membership and the route limit', () => {
    const member = {key:'loan:guide',level:6,xp:480};
    const j = {...newJourney(), scene:null, party:[member.key], members:[member], position:{area:'floodbell-road',x,y},
        wildVisit:{enteredAt:1,slots:{2:'spent',3:'spent',4:'spent'},templates:['standard-1','standard-0','standard-2','standard-4','standard-5'],levels:[6,6,6,6,6]}};
    const desired = journeySpecies('standard-0')!.weakTo!;
    const target = trainingTrail(j, member, 7, desired)!;
    assert.equal(target.area.id,j.position.area);
    assert.equal(target.animal.template,'standard-0');
    assert.equal(target.affinity,1);
    assert.equal(target.forecast.levelUp,true);
    assert.equal(target.forecast.xp,120);
    assert.equal(trainingTrail({...j,party:[]},member,7,desired),undefined);
    assert.equal(trainingTrail(j,member,6,desired),undefined);
    const searched = {...j,wildVisit:{...j.wildVisit,slots:{...j.wildVisit.slots,1:'spent'}}};
    assert.equal(trainingTrail(searched,member,7,desired)?.slot,0);
    assert.equal(trainingTrail({...j,wildVisit:undefined},member,7,desired),undefined);
    assert.deepEqual(j.wildVisit.slots,{2:'spent',3:'spent',4:'spent'});
});

test('between even matchups a chance to level wins over a nearer clearing', () => {
    const member = {key:'loan:guide',level:6,xp:180};
    const j = {...newJourney(),scene:null,party:[member.key],members:[member],position:{area:'floodbell-road',x,y},
        wildVisit:{enteredAt:1,slots:{2:'spent',3:'spent',4:'spent'},templates:['standard-1','rare-1'],rareSlots:[1],levels:[6,6]}};
    const next = trainingTrail(j,member,7)!;
    assert.equal(next.animal.rarity,'rare');
    assert.equal(next.forecast.levelUp,true);
    assert.equal(trainingTrail(j,{...member,xp:0},7)?.slot,0);
});

test('an animal near the companion’s level comes before a closer or better matched one', () => {
    const member = {key:'loan:guide',level:20};
    const j = {...newJourney(),scene:null,party:[member.key],members:[member],position:{area:'floodbell-road',x,y},
        wildVisit:{enteredAt:1,slots:{3:'spent',4:'spent'},templates:['standard-1','standard-1','standard-1'],levels:[14,24,15]}};
    const next = trainingTrail(j,member,30)!;
    assert.deepEqual([next.slot,next.level,next.forecast.above],[2,15,-5]);
    assert.equal(trainingTrail({...j,wildVisit:{...j.wildVisit,levels:[14,23,24]}},member,30)?.slot,1);
    // Nothing suits a companion far above the road, so the nearest track is still offered.
    assert.equal(trainingTrail({...j,wildVisit:{...j.wildVisit,levels:[1,2,3]}},member,30)?.slot,0);
});
