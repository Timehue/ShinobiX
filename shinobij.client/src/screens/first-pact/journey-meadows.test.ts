import assert from 'node:assert/strict';
import {it} from 'node:test';
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';
import {existsSync,readFileSync} from 'node:fs';
import {PET_CATALOG} from '../../../../api/pet/_catalog';
import {journeyAreas,journeyWalkMask} from '../../../../shared/first-pact-journey-world';
import {journeyPath} from '../../../../shared/first-pact-path';
import {canApproachWild,meadowSlot,inMeadow,scaleByName,rollRareSlots,WILD_RARE_PERCENT} from '../../../../shared/first-pact-meadows';
import {rollMeadowVisit} from '../../../../api/first-pact/_wild-roster';
import {floodbellFlock,paintPet} from './journey-floodbell';
import {landscape} from './journey-landscape';

it('draws two animals from one sheet with independent headings, actions and grounded body size',()=>{
    const draws:number[][]=[];
    const mirrors:number[]=[],feet:number[][]=[];
    const ctx={save(){},restore(){},translate:(x:number,y:number)=>feet.push([x,y]),scale:(x:number)=>mirrors.push(x),drawImage:(_image:unknown,...args:number[])=>draws.push(args)} as unknown as CanvasRenderingContext2D;
    const atlas={naturalWidth:192} as HTMLImageElement;
    paintPet(ctx,atlas,30,50,44,Math.PI/2,true,155);
    paintPet(ctx,atlas,70,90,44,-Math.PI/2,false,0);
    assert.deepEqual(feet,[[30,48.9],[70,90]]);
    assert.deepEqual(mirrors,[-1]);
    assert.deepEqual(draws,[[48,96,48,48,-24,-46,48,48],[0,0,48,48,-24,-46,48,48]]);
});

it('rolls each slot independently with four rare outcomes out of a hundred',()=>{
    assert.equal(WILD_RARE_PERCENT,4);
    const rolls=[3,4,99,0,72];
    assert.deepEqual(rollRareSlots(()=>rolls.shift()!),[0,3]);
    assert.deepEqual(rolls,[]);
    for(let roll=0;roll<100;roll++)assert.equal(rollRareSlots(()=>roll).length,roll<4?5:0);
});

it('every local pool rolls its exact catalog identity with calibrated directional art',async()=>{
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
                    assert.ok(Object.hasOwn(scaleByName,pet.name)&&Number.isFinite(pet.scale),pet.name);
                    const file=new URL('../../assets/first-pact/journey/'+pet.sheet+'.webp',import.meta.url);
                    const {data,info}=await sharp(fileURLToPath(file)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
                    const cell=info.width/4;
                    assert.ok(Number.isInteger(cell)&&info.height===info.width,pet.name);
                    let span=0;
                    for(let row=0;row<4;row++)for(let col=0;col<4;col++){
                        let left=cell,top=cell,right=-1,bottom=-1;
                        for(let y=0;y<cell;y++)for(let x=0;x<cell;x++){
                            if(data[((row*cell+y)*info.width+col*cell+x)*4+3]<24)continue;
                            left=Math.min(left,x);right=Math.max(right,x);
                            top=Math.min(top,y);bottom=Math.max(bottom,y);
                        }
                        assert.ok(right>=left&&bottom>=top,pet.name+' missing pose '+col+'/'+row);
                        span=Math.max(span,right-left+1,bottom-top+1);
                    }
                    assert.ok(span>=.88*(cell-4)&&span<=cell,pet.name+' visible span '+span+'/'+cell);

                    for(const asset of ['pet-models/roster/'+id+'.glb','pet-rally/'+id+'.webp']){
                        assert.ok(existsSync(new URL('../../../public/'+asset,import.meta.url)),asset);
                    }
                }
            }
        }
    }
    assert.equal(scaleByName['Tide Otter'],scaleByName['River Otter']);
    assert.equal(scaleByName['Ironback Turtle'],scaleByName['Stone Turtle']);
    assert.equal(found.size,Object.keys(scaleByName).length);
    // These catalog animals need terrain or buildings outside the authored road habitats.
    const outside=new Set(['Black Cat','Sand Snake','Temple Gecko','Ember Mole','Scorch Skink','Magma Pup','Dune Armadillo',
        'Dune Viper','Shrine Salamander','Magma Hyena','Scoria Mongoose','Frost Seal','Coral Serval','Glacier Marten','Static Meerkat']);
    for(const pet of Object.values(PET_CATALOG).filter(p=>/^(standard|rare)-\d+$/.test(p.id))){
        assert.equal(found.has(pet.id),!outside.has(pet.name),pet.name);
    }
});

it('a tap on a far-off animal walks the traveler into reach instead of freezing them',()=>{
    for(const area of journeyAreas())if(area.kind==='road'){
        const walk=journeyWalkMask(area,false),start=area.trails[0].tiles[0];
        for(let slot=0;slot<5;slot++){
            const pet=meadowSlot(area.id,slot)!;
            if(canApproachWild(pet,...start))continue;
            const route=journeyPath(area,walk,start,([x,y])=>canApproachWild(pet,x,y));
            assert.ok(route.length,area.id+' slot '+slot+' has no walk into reach');
            assert.ok(canApproachWild(pet,...route.at(-1)!),area.id+' slot '+slot);
        }
    }
    // The old answer was a notice that never cleared, and a notice disables taps, keys and the pad.
    const map=readFileSync(new URL('./JourneyMap.tsx',import.meta.url),'utf8');
    assert.doesNotMatch(map,/Walk into the clearing to approach/);
    assert.match(map,/\(\[x,y\]\)=>canApproachWild\(pet,x,y\),localWalkBarrier\(a,j\)\);/);
    assert.match(map,/if\(pending\.current\.length\|\|walking\.current\)\{wildGoal\.current=pet\.slot;void step\(\);\}/);
    // Steering by key or pad drops the goal, so a later stop inside the clearing starts nothing.
    assert.equal(map.match(/wildGoal\.current=undefined;pressedSteps\.current\.push\(dir\)/g)?.length,2);
    assert.match(map,/pending\.current=\[\];wildGoal\.current=undefined;\s*pressedSteps\.current\.push\(dir\);held\.current=dir;/);
    assert.match(map,/canApproachWild\(animal,j\.position\.x,j\.position\.y\)\)live\.current\.onWild\(animal\.slot\);/);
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
