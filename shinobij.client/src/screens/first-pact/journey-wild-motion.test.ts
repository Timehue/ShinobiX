import test from 'node:test';
import assert from 'node:assert/strict';
import { HABITATS } from '../../../../shared/first-pact-wildlife.js';
import { journeyArea, journeyDistance, journeySiteDistance, journeyWalkMask } from '../../../../shared/first-pact-journey-world.js';
import { foragingAnimal, wildPose } from './journey-wild-motion.js';

test('a close visitor gets a different response from a wary animal and a familiar one',()=>{
    for(const home of Object.values(HABITATS)){
        const [x,y]=home.approach;
        const beside={x:home.paint[0]+Number(y!==home.forage[1]),y:home.paint[1]+Number(x!==home.forage[0])};
        const end=[home.paint[0]+home.forage[0]-x,home.paint[1]+home.forage[1]-y];
        for(const familiar of [false,true]){
            const run=foragingAnimal();
            let pose=wildPose(run,home,beside,0,familiar);
            assert.deepEqual([pose.x,pose.y],home.paint);
            for(let i=0;i<60;i++)pose=wildPose(run,home,beside,100,familiar);
            assert.deepEqual([pose.x,pose.y],home.wary&&!familiar?end:home.paint,home.partner);
            assert.equal(pose.moving,false);
            assert.equal(pose.facing,Math.atan2(beside.x-pose.x,beside.y-pose.y));
            assert.equal(run.alert,true);
            const resting=run.at;
            for(let i=0;i<home.restMs/100+10;i++)wildPose(run,home,{x:x+10,y:y+10},100,familiar);
            assert.equal(run.alert,false);
            assert.notEqual(run.at,resting);
        }
    }
});

test('a rabbit gives ground without crossing the visitor or leaving the feeding run',()=>{
    const home=HABITATS.floodbell,run={...foragingAnimal(),at:.5,facing:-Math.PI/2};
    // The visitor approaches from the east. The rabbit hops west towards the winch.
    let pose=wildPose(run,home,{x:33,y:19},70,false);
    assert.ok(pose.x<32.5 && pose.x>32);
    const stoppedAt=pose.x;
    for(let i=0;i<20;i++)pose=wildPose(run,home,{x:33,y:19},0,false);
    assert.equal(pose.x,stoppedAt,'reduced motion or an open sheet freezes its feet');
    for(let i=0;i<20;i++)pose=wildPose(run,home,{x:33,y:19},70,false);
    assert.deepEqual([pose.x,pose.y],home.paint);
});

test('every animal rests facing the way it arrived and plants its feet to turn back',()=>{
    for(const home of Object.values(HABITATS)){
        const run=foragingAnimal(),visitor={x:0,y:0};
        for(let i=0;i<2000 && run.at<1;i++)wildPose(run,home,visitor,16,false);
        assert.equal(run.at,1,home.partner);
        const arrival=run.facing!;
        for(let i=0;i<Math.floor(home.restMs/16);i++){
            const pose=wildPose(run,home,visitor,16,false);
            assert.equal(pose.facing,arrival,home.partner);
            assert.equal(pose.moving,false);
        }
        for(let i=0;i<4;i++)wildPose(run,home,visitor,16,false);
        assert.equal(run.at,1);
        assert.ok(Math.abs(run.facing!-arrival)>.01);
        const midTurn=run.facing;
        for(let i=0;i<20;i++)wildPose(run,home,visitor,0,false);
        assert.equal(run.facing,midTurn);
        for(let i=0;i<60 && run.at===1;i++)wildPose(run,home,visitor,16,false);
        assert.ok(run.at<1 && Math.cos(run.facing!-arrival)<-.999,home.partner);
    }
});

test('a familiar fox follows a visitor across its shoulder without spinning the long way round',()=>{
    const home=HABITATS.embervault, [x,y]=home.paint;
    const run={...foragingAnimal(),facing:Math.PI-.06,alert:true,target:0};
    const visitor={x:x-.06,y:y-1};
    const pose=wildPose(run,home,visitor,10,true);
    assert.ok(Math.cos(pose.facing)<-.99);
    assert.ok(pose.facing>Math.PI-.06);
    assert.equal(pose.moving,false);
    const settled=wildPose(run,home,visitor,90,true);
    assert.equal(settled.facing,Math.atan2(visitor.x-x,-1));
    assert.deepEqual([settled.x,settled.y],home.paint);
});

test('each feeding animal stays on its own side of the observation path',()=>{
    for(const home of Object.values(HABITATS)){
        const a=journeyArea(home.area)!,run=foragingAnimal();
        const visitor={x:0,y:0},offX=home.approach[0]-home.paint[0],offY=home.approach[1]-home.paint[1];
        for(const restored of [false,true]){
            const ground=journeyWalkMask(a,restored);
            for(let t=0;t<180;t++){
                const pose=wildPose(run,home,visitor,100,false),x=Math.round(pose.x),y=Math.round(pose.y);
                assert.equal(ground[y*a.width+x],0,home.partner+' feeding ground '+[x,y]);
                assert.equal(ground[(y+offY)*a.width+x+offX],1,home.partner+' observer at '+[x+offX,y+offY]);
            }
        }
    }
});

test('roads keep waiting animals at their perch and foraging animals beside a reachable lookout',()=>{
    for(const [district,home] of Object.entries(HABITATS)){
        const area=journeyArea(district+'-road')!,site=area.sites.find(s=>s.kind==='animal')!;
        const perch=site.paint!, end=site.forage??perch;
        // The map swaps in the road's own spot and run, read from the plan.
        const roadside={...home,paint:perch,approach:perch,forage:end};
        assert.deepEqual(site.tile,site.approach,'the map mark and the walk-up use the visible animal');
        assert.equal(journeyDistance(perch,site.approach!),1,'the traveler stands beside the animal');
        assert.equal(!!site.forage,['floodbell','saltwake','skyweir'].includes(district));
        assert.equal(site.encounter,undefined);
        const run=foragingAnimal(),traveler={x:0,y:0};
        let reached=false,walked=false;
        for(let i=0;i<600;i++){
            const pose=wildPose(run,roadside,traveler,25,false);
            if(pose.moving)walked=true;
            if(pose.x===end[0] && pose.y===end[1])reached=true;
        }
        assert.equal(walked,!!site.forage,district);
        assert.ok(reached,district);
        for(const restored of [false,true]){
            const mask=journeyWalkMask(area,restored);
            for(const [x,y] of [perch,end]){
                assert.equal(mask[y*area.width+x],0,'keep the animal off the walking lane');
                assert.ok([[x+1,y],[x-1,y],[x,y+1],[x,y-1]].some(([i,j])=>
                    mask[j*area.width+i] && journeySiteDistance(site,[i,j])<=1),district);
            }
        }
    }
});
