import {copyFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {fitCourtyard} from './fit-journey-courtyard.mts';

const [area,study,directory]=process.argv.slice(2);
const scenery=JSON.parse(await readFile(new URL('../shared/first-pact-scenery.json',import.meta.url),'utf8'));
const [art,,top,width,height]=scenery[area].groundInset;
// Each pair pins the walking row to its matching fraction of the source painting.
const anchors:Record<string,number[][]>={
    'siv-yard':[[12.6,.16],[15.5,.56],[19.5,.87]],
};
if(!anchors[area])throw Error('Missing ground survey for '+area);
await fitCourtyard(study,join(directory,art+'.webp'),width,[[top,0],...anchors[area],[top+height,1]],area==='siv-yard'?2.6:1.45);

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
