import sharp from 'sharp';
import {join} from 'node:path';
import {copyFile} from 'node:fs/promises';
import {journeyArea,millraceWestBank} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [study,out]=process.argv.slice(2),town=journeyArea('reedglass-town')!;
await copyFile(join(out,'reedglass-road-soil.webp'),join(out,town.id+'-soil.webp'));
for(const restored of [false,true])await fieldMasks(town,out,[[104,111,65],[141,114,77],[137,129,100],[52,90,84],[66,64,54]],(x,y,wear)=>{
    const west=millraceWestBank(y-.5);
    const grit=.12*Math.sin(x*1.8-y*2.4)+.12*Math.cos(y*3.8);
    const dist=Math.max(west-x,x-west-5)+grit;
    const water=clamp(.5-dist*2.5),apron=clamp(1-Math.abs(dist-.8)/1.8);
    const track=clamp(.76-wear+grit)*(1-water);
    return [track,apron*(1-water),water,clamp(1-Math.abs(dist+.08)*2)*.72];
},restored,(x,y)=>Math.min(1,Math.abs(x-millraceWestBank(y)-2.5)/10),8);

// The south bridge is already built at row 52. The masonry on each bank follows
// the same cut as the walk mask, even where the channel turns upstream.
const plate=await readPlate(study),width=1800,height=740,data=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++){
    const v=(j+.5)/height,y=48+v*16,bank=millraceWestBank(y-.5);
    const columns=[[27,0],[bank,.415],[bank+5,.552],[57,1]];
    for(let i=0;i<width;i++){
        const x=27+30*(i+.5)/width,u=sample(columns,x);
        const row=sample([[48,0],[52.35,.482],[64,1]],y);
        const margin=Math.min(x-27,57-x,(y-48)*.85,(64-y)*.85);
        const edge=clamp(margin/2.4+.14*Math.sin(x*1.32+y*.74)+.07*Math.cos(y*3.7));
        const offset=(j*width+i)*4;
        for(let k=0;k<3;k++)data[offset+k]=color(plate,u,row,k);
        data[offset+3]=Math.round(255*edge*edge*(3-2*edge));
    }
}
await sharp(data,{raw:{width,height,channels:4}}).webp({quality:77,alphaQuality:92,effort:6}).toFile(join(out,'two-wells-paper-bank.webp'));
