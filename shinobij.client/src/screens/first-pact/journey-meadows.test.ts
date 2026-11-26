import assert from 'node:assert/strict';
import {it} from 'node:test';
import {journeyAreas,journeyWalkMask} from '../../../../shared/first-pact-journey-world';
import {meadowSlot,inMeadow} from '../../../../shared/first-pact-meadows';
import {floodbellFlock} from './journey-floodbell';
import {landscape} from './journey-landscape';

it('five animals stay in reachable grass two tiles clear of paths, bridges and thresholds',()=>{
    for(const area of journeyAreas())if(area.kind==='road')for(const restored of [false,true]){
        const walk=journeyWalkMask(area,restored),surface=landscape(area,restored).material;
        const tick=floodbellFlock(),[px,py]=meadowSlot(area.id,2)!.home;
        let contact=false;
        for(let frame=0;frame<220;frame++){
            const herd=tick(px,py,90,walk,area,frame>=20,{});
            assert.equal(herd.length,5);
            for(const pet of herd){
                const x=Math.round(pet.x),y=Math.round(pet.y);
                assert.ok(inMeadow(meadowSlot(area.id,pet.slot)!.home,pet.x,pet.y,2.01));
                assert.equal(walk[y*area.width+x],1);
                assert.equal(surface[y*area.width+x],'ground',area.id+' '+[x,y]);
                for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])assert.ok(!['deck','path'].includes(surface[(y+dy)*area.width+x+dx]));
                assert.ok(area.sites.every(s=>s.kind!=='door'||Math.hypot(s.tile[0]-x,s.tile[1]-y)>=2));
                if(frame<26)assert.equal(pet.contact,false);
                contact ||= pet.contact;
            }
        }
        assert.ok(contact,area.id);
        assert.equal(tick(px+12,py,90,walk,area,true,{2:'used'}).length,4);
        assert.ok(tick(px+12,py,90,walk,area,true,{}).every(p=>!p.alert));
    }
});
