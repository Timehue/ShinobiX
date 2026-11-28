import sharp from 'sharp';
import {join} from 'node:path';
import type {JourneyArea} from '../shared/first-pact-journey-world';
import {roadWear} from './journey-road-paint.mts';

export const clamp=(v:number)=>Math.max(0,Math.min(1,v));
type Layers=(x:number,y:number,wear:number)=>number[];
// Write the color study for initial entry and a lossless coverage atlas for the native ground.
export async function fieldMasks(area:JourneyArea,out:string,colors:number[][],layers:Layers,restored=false,lock?:(x:number,y:number)=>number,density=6){
    const w=area.width*density,h=area.height*density,wear=roadWear(area,restored,density,lock);
    const mask=Buffer.alloc(w*h*16),map=Buffer.alloc(w*h*3);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const index=j*w+i,cover=layers((i+.5)/density,(j+.5)/density,wear[index]);
        for(let k=0;k<4;k++)mask[(k*w*h+index)*4+3]=Math.round(clamp(cover[k])*15)*17;
        if(!restored)for(let k=0;k<3;k++){
            let v=colors[0][k];for(const pass of [2,1,3,4])v+=(colors[pass][k]-v)*clamp(cover[pass-1]);
            map[index*3+k]=v;
        }
    }
    await sharp(mask,{raw:{width:w,height:h*4,channels:4}}).webp({lossless:true,effort:6}).toFile(join(out,area.id+(restored?'-open':'-wear')+'.webp'));
    if(!restored)await sharp(map,{raw:{width:w,height:h,channels:3}}).resize(480).webp({quality:61}).toFile(join(out,area.id+'-map.webp'));
}
