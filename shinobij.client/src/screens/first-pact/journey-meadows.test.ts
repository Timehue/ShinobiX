import assert from 'node:assert/strict';
import {it} from 'node:test';
import {existsSync} from 'node:fs';
import {PET_CATALOG} from '../../../../api/pet/_catalog';
import {journeyAreas,journeyWalkMask} from '../../../../shared/first-pact-journey-world';
import {journeyPath} from '../../../../shared/first-pact-path';
import {canApproachWild,meadowSlot,inMeadow,rollRareSlots,WILD_RARE_PERCENT} from '../../../../shared/first-pact-meadows';
import {rollMeadowVisit} from '../../../../api/first-pact/_wild-roster';
import {floodbellFlock} from './journey-floodbell';
import {landscape} from './journey-landscape';

it('rolls each slot independently with four rare outcomes out of a hundred',()=>{
    assert.equal(WILD_RARE_PERCENT,4);
    const rolls=[3,4,99,0,72];
    assert.deepEqual(rollRareSlots(()=>rolls.shift()!),[0,3]);
    assert.deepEqual(rolls,[]);
    for(let roll=0;roll<100;roll++)assert.equal(rollRareSlots(()=>roll).length,roll<4?5:0);
});

it('every local pool rolls its exact catalog identity, with an available model and atlas',()=>{
    const found=new Set<string>();
    for(const area of journeyAreas().filter(a=>a.kind==='road')){
        for(const percent of [3,4]){
            let widestPool=1;
            for(let index=0;index<widestPool;index++){
                const visit=rollMeadowVisit(area.id,limit=>{
                    if(limit===100)return percent;
                    widestPool=Math.max(widestPool,limit);
                    return index%limit;
                });
                const restored=JSON.parse(JSON.stringify(visit)) as typeof visit;
                for(const [slot,id] of restored.templates.entries()){
                    const pet=meadowSlot(area.id,slot,restored.rareSlots,restored.templates)!;
                    const definition=PET_CATALOG[id];
                    assert.ok(definition,area.id+' '+slot+' '+id);
                    assert.equal(pet.rarity,percent===3?'rare':'standard');
                    assert.equal(definition.rarity,pet.rarity);
                    assert.equal(definition.name,pet.name);
                    assert.notEqual(definition.wildSpawnable,false);
                    if(found.has(id))continue;
                    found.add(id);
                    for(const asset of ['pet-models/roster/'+id+'.glb','pet-rally/'+id+'.webp']){
                        assert.ok(existsSync(new URL('../../../public/'+asset,import.meta.url)),asset);
                    }
                }
            }
        }
    }
    // These catalog animals need terrain or buildings outside the authored road habitats.
    const outside=new Set(['Black Cat','Sand Snake','Temple Gecko','Ember Mole','Scorch Skink','Magma Pup','Dune Armadillo',
        'Dune Viper','Shrine Salamander','Magma Hyena','Scoria Mongoose','Frost Seal','Coral Serval','Glacier Marten','Static Meerkat']);
    for(const pet of Object.values(PET_CATALOG).filter(p=>/^(standard|rare)-\d+$/.test(p.id))){
        assert.equal(found.has(pet.id),!outside.has(pet.name),pet.name);
    }
});

it('keeps standard and rare foragers in their habitats with a reachable shore or clearing',()=>{
    for(const area of journeyAreas())if(area.kind==='road')for(const restored of [false,true]){
        const walk=journeyWalkMask(area,restored),field=landscape(area,restored);
        const tick=floodbellFlock(),[px,py]=meadowSlot(area.id,2)!.home;
        let contact=false;
        for(const slot of [0,2,4]){
            const patch=meadowSlot(area.id,slot)!;
            assert.ok(journeyPath(area,walk,area.trails[0].tiles[0],patch.home).length,area.id+' '+slot);
            if(patch.terrain==='forest'){
                assert.ok(field.props.some(p=>/cedar|alder|pine/.test(p.art)&&Math.hypot(p.x-patch.center[0],p.y-patch.center[1])<12));
            }
            if(patch.terrain==='water'){
                assert.ok(canApproachWild(patch,...patch.home));
                assert.ok(!canApproachWild(patch,...patch.center));
            }
        }
        for(let frame=0;frame<220;frame++){
            const herd=tick(px,py,90,walk,area,frame>=20,{},[1,3,4]);
            assert.equal(herd.length,5);
            for(const pet of herd){
                const x=Math.round(pet.x),y=Math.round(pet.y),i=y*area.width+x,wet=pet.terrain==='water';
                assert.equal(pet.rarity,[1,3,4].includes(pet.slot)?'rare':'standard');
                assert.ok(inMeadow(pet.center,pet.x,pet.y,2.01));
                assert.equal(walk[i],wet?0:1);
                assert.equal(field.material[i],wet?'water':'ground',area.id+' '+[x,y]);
                for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])
                    assert.ok(!['path','deck'].includes(field.material[(y+dy)*area.width+x+dx]),area.id+' '+[x,y]);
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
