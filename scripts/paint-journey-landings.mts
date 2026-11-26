import {copyFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {fitCourtyard} from './fit-journey-courtyard.mts';

const [area,study,directory]=process.argv.slice(2);
const scenery=JSON.parse(await readFile(new URL('../shared/first-pact-scenery.json',import.meta.url),'utf8'));
const [art,,top,width,height]=area==='siv-yard'?scenery[area].groundPieces[0]:scenery[area].groundInset;
// Each pair pins the walking row to its matching fraction of the source painting.
const anchors:Record<string,number[][]>={
    'letter-steps':[[6.95,.37],[10.85,.78],[11.65,.89]],
    'ropewalk':[[8.5,.32],[11.5,.51],[16.5,.83]],
    'siv-yard':[[12.6,.16],[15.5,.56],[19.5,.87]],
};
if(!anchors[area])throw Error('Missing ground survey for '+area);
await fitCourtyard(study,join(directory,art+'.webp'),width,[[top,0],...anchors[area],[top+height,1]],area==='siv-yard'?2.6:1.45,
    area==='letter-steps'?x=>clamp((x-8.6)/4)*1.65:undefined);

if(area==='siv-yard'){
    const yard=journeyArea(area)!;
    await copyFile(join(directory,'moth-orchard-soil.webp'),join(directory,area+'-soil.webp'));
    for(const restored of [false,true])await fieldMasks(yard,directory,[[103,109,59],[149,113,74],[123,110,80],[110,108,70],[69,61,44]],(x,y,wear)=>{
        const lane=clamp(.78-wear+.14*Math.sin(x*2.3+y));
        const terraces=Math.min(Math.abs(y-9-.065*x-.8*Math.sin(x*.38)),Math.abs(y-25+.09*x+.5*Math.cos(x*.25)));
        const treeRing=Math.min(...[[7,12],[6.5,19],[19.4,21.6],[22,10]].map(([u,v])=>Math.abs(Math.hypot(x-u,y-v)-1.18)));
        const earth=clamp(1-terraces/1.4),mulch=clamp(1-treeRing/.57);
        return [lane,Math.max(earth*.7,mulch)*(1-lane),0,earth*.46*(1-lane)];
    },restored,()=>.40,8);
}

if(area==='ropewalk'){
    const yard=journeyArea(area)!;
    await copyFile(join(directory,'slipway-studies.webp'),join(directory,area+'-soil.webp'));
    await fieldMasks(yard,directory,[[109,116,69],[150,118,78],[129,124,95],[63,102,105],[70,62,50]],(x,y,wear)=>{
        const shore=23+Math.sin((x-5.5)/5)*.85-Math.max(0,x-36.5)*.45;
        const d=y-shore+.12*Math.sin(x*2.3+y);
        const water=clamp(.47+d*2),gravel=clamp(1-Math.abs(d+.5)/1.7);
        const lane=clamp(.78-wear+.12*Math.sin(x*2.3+y))*(1-water);
        return [lane,gravel*(1-water),water,clamp(1-Math.abs(d+.11)*2)*.63];
    },false,()=>.40,8);
}
