import sharp from 'sharp';
import {join} from 'node:path';
import {copyFile} from 'node:fs/promises';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [study,out]=process.argv.slice(2),area=journeyArea('home-bank')!;
await copyFile(join(out,'slipway-studies.webp'),join(out,area.id+'-soil.webp'));
await fieldMasks(area,out,[[110,117,66],[153,118,73],[128,123,93],[61,103,106],[74,65,50]],(x,y,wear)=>{
    const waterline=40+(x<36?Math.sin(x/6)*.8:Math.sin(x/9+y/19)*1.4+Math.cos(y/7-x/15)*.6);
    const d=y-waterline+.13*Math.cos(2.8*x+1.1*y);
    const water=clamp(.45+d*2.2),rock=clamp(1-Math.abs(d+.4)/1.65);
    const road=clamp(.8-wear+.14*Math.sin(x*2.4+y))*(1-water);
    return [road,rock*(1-water),water,clamp(1-Math.abs(d+.13)*2)*.73*(1-water)];
},false,(x,y)=>Math.min(1,Math.abs(x-24.5)/8),8);
const plate=await readPlate(study),width=1728,height=874,data=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++){
    const y=27+21*(j+.5)/height;
    const v=sample([[27,0],[33.5,.285],[37.6,.37],[40,.69],[44.5,.887],[48,1]],y);
    for(let i=0;i<width;i++){
        const u=(i+.5)/width,x=8.5+32*u;
        const d=Math.min(x-8.5,40.5-x,y-27,48-y);
        const edge=clamp(d/2.75+.11*Math.cos(2*x)+.12*Math.sin(.8*x+1.25*y));
        const k=(j*width+i)*4;
        for(let c=0;c<3;c++)data[k+c]=color(plate,u,v,c);
        data[k+3]=Math.round(255*edge*edge*(3-2*edge));
    }
}
await sharp(data,{raw:{width,height,channels:4}}).webp({quality:77,alphaQuality:92,effort:6}).toFile(join(out,'family-launch-slip.webp'));
