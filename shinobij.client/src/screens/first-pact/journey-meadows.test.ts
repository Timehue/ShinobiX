import assert from 'node:assert/strict';
import {it} from 'node:test';
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';
import {existsSync,readFileSync} from 'node:fs';
import {PET_CATALOG} from '../../../../api/pet/_catalog';
import {journeyAreas,journeyWalkMask,type JourneyArea} from '../../../../shared/first-pact-journey-world';
import {journeyPath} from '../../../../shared/first-pact-path';
import {FRONTIER_AREAS} from '../../../../shared/first-pact-frontier';
import {canApproachWild,grassPatch,meadowSlot,inMeadow,scaleByName,tallGrass,rollRareSlots,WILD_RARE_PERCENT} from '../../../../shared/first-pact-meadows';
import {rollGreatVisitor,rollMeadowVisit} from '../../../../api/first-pact/_wild-roster';
import {floodbellFlock,paintPet} from './journey-floodbell';
import {landscape} from './journey-landscape';

const roadStart=(area:JourneyArea)=>area.sites.find(site=>site.id===FRONTIER_AREAS.get(area.id)!.road!.ends[0])!.tile;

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

it('a resting place holds a great companion on one day in a hundred, and nowhere else does',()=>{
    const pick=(limit:number)=>limit===100?50:limit===2000?1:0;
    const roll=(area:string,ticket:number)=>rollMeadowVisit(area,pick,undefined,rollGreatVisitor(()=>ticket));
    const greatDay=roll('bellfoot-pit',100),last=greatDay.templates.length-1;
    assert.match(greatDay.templates[last],/^legendary-\d+$/);
    assert.equal(meadowSlot('bellfoot-pit',last,greatDay.rareSlots,greatDay.templates)!.rarity,'legendary');
    assert.equal(PET_CATALOG[greatDay.templates[last]].wildSpawnable===false,false);
    greatDay.templates.slice(0,last).forEach(id=>assert.match(id,/^(standard|rare)-/));
    roll('bellfoot-pit',101).templates.forEach(id=>assert.match(id,/^(standard|rare)-/));
    // A place without a resting ground never draws the ticket at all.
    let drew=false;
    rollMeadowVisit('bellfoot-sump',limit=>{drew||=limit===10_000;return 0;}).templates.forEach(id=>assert.match(id,/^(standard|rare)-/));
    assert.equal(drew,false);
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
                    const cell=96;
                    assert.deepEqual([info.width,info.height],[8*cell,24*cell],pet.name);
                    let span=0;
                    for(let row=0;row<24;row++)for(let col=0;col<8;col++){
                        let left=cell,top=cell,right=-1,bottom=-1;
                        for(let y=0;y<cell;y++)for(let x=0;x<cell;x++){
                            if(data[((row*cell+y)*info.width+col*cell+x)*4+3]<24)continue;
                            left=Math.min(left,x);right=Math.max(right,x);
                            top=Math.min(top,y);bottom=Math.max(bottom,y);
                        }
                        assert.ok(right>=left&&bottom>=top,pet.name+' missing pose '+col+'/'+row);
                        span=Math.max(span,right-left+1,bottom-top+1);
                    }
                    // The meadow renderer scales modern sheets by their visible
                    // area. Measure the sprite at its requested size in whole
                    // screen pixels, including the inset used by paintPet.
                    const atlas={naturalWidth:info.width,naturalHeight:info.height} as HTMLImageElement;
                    const draws:number[][]=[];
                    const ctx={drawImage:(_image:unknown,...args:number[])=>draws.push(args)} as unknown as CanvasRenderingContext2D;
                    paintPet(ctx,atlas,0,0,cell,0,false,0,id);
                    assert.equal(draws.length,1,pet.name);
                    const [,,sourceWidth,sourceHeight,,,width,height]=draws[0];
                    assert.deepEqual([sourceWidth,sourceHeight],[cell,cell],pet.name);
                    assert.equal(width,height,pet.name);
                    const visible=Math.round(span*width/sourceWidth);
                    // Rasterization can cover half a pixel beyond each edge.
                    assert.ok(visible>=Math.round(.88*cell)&&visible<=cell+1,pet.name+' drawn span '+visible+'/'+cell);
                    const minSource=Math.floor(.88*.93*cell);
                    assert.ok(span>=minSource&&span<=cell,pet.name+' source span '+span+'/'+cell);

                    for(const asset of ['pet-models/roster/'+id+'.glb','pet-rally/'+id+'.webp']){
                        assert.ok(existsSync(new URL('../../../public/'+asset,import.meta.url)),asset);
                    }
                }
            }
        }
    }
    assert.equal(scaleByName['Tide Otter'],scaleByName['River Otter']);
    assert.equal(scaleByName['Ironback Turtle'],scaleByName['Stone Turtle']);
    // These catalog animals live off the six shrine roads, in the frontier areas.
    const outside=new Set(['Black Cat','Sand Snake','Temple Gecko','Ember Mole','Scorch Skink','Magma Pup','Dune Armadillo',
        'Dune Viper','Shrine Salamander','Magma Hyena','Scoria Mongoose','Frost Seal','Coral Serval','Glacier Marten','Static Meerkat']);
    assert.equal(found.size,Object.keys(scaleByName).filter(name=>!outside.has(name)).length);
    for(const pet of Object.values(PET_CATALOG).filter(p=>/^(standard|rare)-\d+$/.test(p.id))){
        assert.equal(found.has(pet.id),!outside.has(pet.name),pet.name);
    }
});

it('a tap on a far-off animal walks the traveler into reach instead of freezing them',()=>{
    for(const area of journeyAreas())if(area.kind==='road'){
        const walk=journeyWalkMask(area,false),start=roadStart(area);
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

it('keeps standard and rare foragers in their own grass or water, with a reachable shore',()=>{
    for(const area of journeyAreas())if(area.kind==='road')for(const restored of [false,true]){
        const walk=journeyWalkMask(area,restored),field=landscape(area,restored);
        const tick=floodbellFlock(),[px,py]=meadowSlot(area.id,2)!.home;
        let contact=false;
        for(const slot of [0,2,4]){
            const patch=meadowSlot(area.id,slot)!;
            assert.ok(journeyPath(area,walk,roadStart(area),patch.home).length,area.id+' '+slot);
            if(patch.terrain==='water'){
                assert.ok(canApproachWild(patch,...patch.home));
                assert.equal(walk[patch.center[1]*area.width+patch.center[0]],0,'nobody can stand where the animal swims');
            }
        }
        for(let frame=0;frame<220;frame++){
            const herd=tick(px,py,90,walk,area,frame>=20,{},[1,3,4]);
            assert.equal(herd.length,5);
            for(const pet of herd){
                const x=Math.round(pet.x),y=Math.round(pet.y),i=y*area.width+x,wet=pet.terrain==='water';
                assert.equal(pet.rarity,[1,3,4].includes(pet.slot)?'rare':'standard');
                if(wet)assert.ok(inMeadow(pet.center,pet.x,pet.y,2.01));
                else assert.ok(grassPatch(area.id,pet.home).has(x+','+y),area.id+' '+[x,y]);
                assert.equal(walk[i],wet?0:1);
                assert.equal(field.material[i]==='water',wet,area.id+' '+[x,y]);
                // The server takes every touch the map shows.
                if(pet.contact)assert.ok(canApproachWild(pet,px,py),area.id+' '+pet.slot);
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

it('a bold animal notices a traveler five tiles off in its grass, and two tiles off from the path',()=>{
    for(const area of journeyAreas())if(area.kind==='road'){
        const walk=journeyWalkMask(area,false),bold=meadowSlot(area.id,2)!;
        assert.equal(bold.disposition,'territorial');
        let hidden=0,open=0;
        for(let y=0;y<area.height;y++)for(let x=0;x<area.width;x++){
            if(!walk[y*area.width+x])continue;
            // A fresh flock has not moved yet, so the first look is from its own spot.
            const seen=floodbellFlock()(x,y,0,walk,area,true,{}).find(pet=>pet.slot===2)!;
            const away=Math.hypot(x-seen.x,y-seen.y),grass=tallGrass(area.id,x,y);
            assert.equal(seen.alert,away<=(grass?5:2),area.id+' '+[x,y]);
            if(away>2&&away<=5){if(grass)hidden++;else open++;}
        }
        assert.ok(hidden>0&&open>0,area.id+' '+hidden+' '+open);
    }
});
