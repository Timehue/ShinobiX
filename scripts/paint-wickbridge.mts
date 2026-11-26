import sharp from 'sharp';
import {join} from 'node:path';
import {copyFile} from 'node:fs/promises';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';

const [study,out]=process.argv.slice(2);
const town=journeyArea('lanternwood-town')!;
await copyFile(join(out,'moth-orchard-soil.webp'),join(out,town.id+'-soil.webp'));
for(const restored of [false,true]){
    await fieldMasks(town,out,[[103,104,59],[153,119,77],[116,105,78],[115,114,78],[72,65,47]],(x,y,wear)=>{
        const grit=.16*Math.sin(2.8*x+y*.73)+.13*Math.cos(3.2*y-x*1.4);
        const road=clamp(.79-wear+grit);
        // A raised orchard bank follows the northern branch to the shrine.
        const bank=y-20.3-1.8*Math.sin(.16*x)-1.2*Math.sin(.33*x);
        const toe=clamp(1-Math.abs(bank-.55)/.68);
        const verge=clamp(1-Math.abs(bank)/2.6);
        return [road,verge*(1-road),0,toe*(1-road)*.72];
    },restored,()=>.55,8);
}
// Register the stone street with the east-west lane at row 32. Feather only the outer verge.
const {data,info}=await sharp(study).resize(1280,864,{fit:'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
    const u=(x+.5)/info.width,v=(y+.5)/info.height;
    const margin=Math.min(u*18,(1-u)*18,v*16,(1-v)*16);
    const blend=clamp((margin+.12*Math.sin(u*39+v*18)+.08*Math.sin(v*64-u*26))/.94);
    data[(y*info.width+x)*4+3]=Math.round(255*blend*blend*(3-2*blend));
}
await sharp(data,{raw:info}).webp({quality:79,alphaQuality:93,effort:6}).toFile(join(out,'wickbridge-wick-yard.webp'));
