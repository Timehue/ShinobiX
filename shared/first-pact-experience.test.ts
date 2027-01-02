import assert from 'node:assert/strict';
import test from 'node:test';
import {
    applyJourneyExperience, earnJourneyExperience, journeyLevelXp, journeyMemberXp,
    journeyNextXp, journeyTrainingLimit, WILD_XP_SHARE, wildJourneyExperience, wildLevelForecast,
} from './first-pact-experience.js';
import {
    earnedJourneyLevel, journeyEncounter, JOURNEY_ENCOUNTERS, newJourney, recordJourneyResult, winningJourneyExperience,
    type JourneyProgress,
} from './first-pact-journey.js';

const party = ['left', 'right', 'reserve'];
function setup():JourneyProgress {
    return { ...newJourney(), scene: null, party,
        members: [...party, 'resting'].map(key=>({key,level:1})),
        fight: { party, encounter:'floodbell-handler', sessionId:'road-1' } };
}

test('travel XP is conserved across every threshold, including a multi-level catch-up', () => {
    for (let level = 1; level < 100; level++) {
        const before = journeyNextXp(level) - 1;
        assert.equal(journeyLevelXp(level) + before + 1, journeyLevelXp(level + 1));
        const member = { key: 'reed', level, xp: before, allocation: { power: 1 } };
        const gain = earnJourneyExperience(member, 100, 1, 0)!;
        assert.equal(gain.to, level + 1);
        assert.equal(gain.after, 0);
        assert.deepEqual(applyJourneyExperience([member], [gain]), [{key:'reed', level:level+1, allocation:{power:1}}]);
        assert.equal(member.xp, before);
    }
    assert.equal(journeyMemberXp({level: 3}), 0);
    assert.equal(journeyMemberXp({level: 3, xp: NaN}), 0);
    assert.equal(journeyMemberXp({level: 3, xp: -1}), 0);
    const gain = earnJourneyExperience({key:'reed',level:2,xp:30},99,10000,120)!;
    assert.equal(journeyLevelXp(gain.to) + gain.after, journeyLevelXp(2) + 30 + 10120);
});

test('sealed participants earn extra XP once, waiting party members share the first clear and resting members stay unchanged', () => {
    const j=setup();
    const win=recordJourneyResult(j,'road-1',true,undefined,['left','left','reserve','resting']);
    assert.deepEqual(win.members.map(m=>[m.level, m.xp??0]),[[4,30],[4,0],[4,30],[1,0]]);
    assert.deepEqual(win.lastResult?.experience?.map(m=>m.gained),[630,600,630]);
    assert.equal(recordJourneyResult(win,'road-1',true,undefined,party),win);
    assert.equal(recordJourneyResult(j,'another-bout',true,undefined,party),j);
    assert.deepEqual(recordJourneyResult(j,'road-1',false,undefined,party).members,j.members);
    assert.deepEqual(recordJourneyResult({...j,fight:{...j.fight!,replay:'hard'}},'road-1',true,undefined,party).members,j.members);
});

test('a switched-in companion can learn an art through practice without advancing the story', () => {
    const j=recordJourneyResult(setup(),'road-1',true);
    const fight={...setup().fight!,sessionId:'again'};
    const once=recordJourneyResult({...j,fight},'again',true,undefined,['reserve']);
    assert.equal(once.members[2].xp,260);
    assert.equal(once.lastResult?.levels.length,0);
    assert.equal(once.lastResult?.experience?.[0].after,260);
    const art={name:'Bell',effect:'Rings once.',level:5,mastery:false,signature:false};
    const twice=recordJourneyResult({...once,fight:{...fight,sessionId:'third',activeArts:{reserve:{learned:[art]}}}},
        'third',true,undefined,['reserve']);
    assert.deepEqual(twice.members.map(m=>m.level),[4,4,5,1]);
    assert.deepEqual(twice.lastResult?.levels[0].learned,[art]);
    assert.equal(twice.members[2].xp,120);
    assert.deepEqual(twice.cleared,j.cleared);
    assert.deepEqual(winningJourneyExperience(twice,journeyEncounter('floodbell-handler')!,party,[]),[]);
});

test('wild training pays for overcoming the same opponent by either path and respects route limits', () => {
    const member={key:'reed',level:1};
    assert.equal(wildJourneyExperience(member,4,1,false)?.after,60);
    assert.equal(wildJourneyExperience(member,4,1,true)?.after,85);
    const gain=wildJourneyExperience({...member,xp:60},4,1,false)!;
    assert.equal(gain.to,2);
    assert.equal(gain.after,20);
    assert.equal(journeyTrainingLimit(98,false),99);
    assert.equal(journeyTrainingLimit(100,true),100);
    assert.equal(wildJourneyExperience({...member,level:4},4,4,true),undefined);
});

test('a stronger animal pays more, up to five levels above the companion',()=>{
    const member={key:'reed',level:10};
    const pay=(wild:number,rare=false)=>wildJourneyExperience(member,99,wild,rare)!.gained;
    assert.deepEqual([4,10,13,15,16,60].map(wild=>pay(wild)),[240,600,780,900,900,900]);
    assert.equal(pay(15,true),1275);
    assert.equal(wildJourneyExperience({key:'reed',level:1},4,0,false)!.gained,60);
});

test('everyone who entered shares wild XP by the table, rounded, and no one passes the training limit',()=>{
    assert.deepEqual([...WILD_XP_SHARE],[1,.6,.45,.36,.3,.26]);
    const pay=(entered?:number,level=7)=>wildJourneyExperience({key:'reed',level},99,level,false,entered)!.gained;
    assert.equal(pay(),420);
    assert.deepEqual([1,2,3,4,5,6].map(entered=>pay(entered)),[420,252,189,151,126,109]);
    assert.equal(pay(7),pay(6));
    assert.equal(pay(0),pay(1));
    // One win can carry a new companion over several levels, but only as far as the route allows.
    const start={key:'reed',level:1,xp:90};
    const jump=wildJourneyExperience(start,4,6,true)!;
    assert.deepEqual([jump.gained,jump.to,jump.after],[510,4,0]);
    assert.equal(wildJourneyExperience(start,2,6,true)!.gained,10);
    assert.equal(wildJourneyExperience(start,1,6,true),undefined);
});

test('the forecast for a known animal is exactly what the win pays',()=>{
    for(const level of [1,6,52,98])for(const wild of [1,level,level+4,level+9])for(const rare of [false,true])for(const limit of [level,level+1,100]){
        const member={key:'reed',level,xp:journeyNextXp(level)-30};
        const gain=wildJourneyExperience(member,limit,wild,rare);
        assert.deepEqual(wildLevelForecast(member,limit,rare,wild),{level:wild,xp:gain?.gained??0,levelUp:limit>level,above:wild-level});
    }
    assert.equal(wildLevelForecast({key:'reed',level:6},9,false,4).levelUp,false);
});

test('the first habitat bout rewards an experienced guest once, even on a partial record',()=>{
    const j=setup();
    const member={key:'reserve', level:97};
    const habitat=journeyEncounter('floodbell-habitat')!;
    const visit={...j,members:[member],cleared:['floodbell-keeper']};
    const gain=winningJourneyExperience(visit,habitat,[member.key],[member.key]);
    assert.equal(gain[0].to,98);
    assert.equal(gain[0].after,0);
    assert.deepEqual(winningJourneyExperience({...visit,cleared:[...visit.cleared,habitat.id]},habitat,[member.key],[member.key]),[]);
});

test('a trained lead can earn wild XP again after the next story win', () => {
    let j=setup();
    for(const encounter of JOURNEY_ENCOUNTERS.filter(e=>!['spur','wild'].includes(e.kind))){
        const before = journeyTrainingLimit(earnedJourneyLevel(j),false);
        const leader = {key:party[0], level:before};
        j={...j, members:[leader,...j.members.slice(1)]};
        const sessionId='training-'+encounter.id;
        j=recordJourneyResult({...j,fight:{sessionId,party,encounter:encounter.id}},sessionId,true,undefined,[leader.key]);
        const next=journeyTrainingLimit(earnedJourneyLevel(j), !!j.finalists);
        const earned=j.members[0];
        assert.ok(earned.level >= before && earned.level <= next, encounter.id);
        assert.ok(earned.level >= j.members[1].level, encounter.id);
        if (next < 99) {
            assert.ok(wildJourneyExperience(earned,next,earned.level,false), encounter.id);
        }
    }
    assert.equal(j.members[0].level,100);
});

test('both the active and waiting party can reach 100 and only the final admits that level',()=>{
    let j=setup();
    for(const encounter of JOURNEY_ENCOUNTERS.filter(e=>!['spur','wild'].includes(e.kind))){
        const sessionId='bout-'+encounter.id;
        j=recordJourneyResult({...j,fight:{sessionId,party,encounter:encounter.id}},sessionId,true,undefined,['left']);
        for(const member of j.members) {
            assert.ok(member.level <= (j.finalists ? 100 : 99));
            assert.ok((member.xp??0) < journeyNextXp(member.level));
        }
    }
    assert.deepEqual(j.members.map(m=>m.level),[100,100,100,1]);
});
