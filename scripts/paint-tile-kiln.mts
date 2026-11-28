import sharp from 'sharp';
import {copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [yard,sheet,out,masters]=process.argv.slice(2),a=journeyArea('tile-yard')!;
await copyFile(join(out,'embervault-road-soil.webp'),join(out,a.id+'-soil.webp'));
const meta=await sharp(sheet).metadata(),half=Math.floor(meta.width!/2);
for(const [i,name] of ['tile-oven','kiln-drying-rack'].entries()){
    const piece=await sharp(sheet).extract({left:i*half,top:0,width:half,height:meta.height!}).png().toBuffer();
    await sharp(piece).trim({threshold:18}).resize(i?300:760).webp({quality:80,alphaQuality:91}).toFile(join(out,name+'.webp'));
}
for(const won of [false,true])await fieldMasks(a,out,[[133,125,83],[158,125,88],[145,131,110],[110,102,80],[76,62,49]],(x,y,wear)=>{
    const grit=.15*Math.sin(3.1*x+y*2.3)+.10*Math.sin(y*3.75-x*.87);
    const shed=Math.hypot((x-15.6)/8,(y-6.7)/4);
    const bank=Math.min(Math.abs(y-3.5-1.6*Math.sin(x*.23)),Math.abs(y-22.2+.23*x-.91*Math.cos(x*.82)));
    const footing=clamp(1.24-Math.hypot((x-5.5)/1.12,(y-22.9)/2));
    const p=Math.max(clamp(.80-wear+grit),footing);
    return [p,clamp(1.55-bank*.55+grit)*(1-p),0,Math.max(clamp(1.28-shed)*.68,clamp(1-bank)*.41)*(1-p*.77)];
},won,()=>.50,8);
const plate=await readPlate(yard),width=35*96,height=Math.round(24*96*.77),pixels=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const u=(i+.5)/width,x=u*35,y=(j+.5)*24/height;
    const northRoad=sample([[0,14.5],[7,14.5],[11,12],[14,8.5],[19,7.5],[23,7.5],[28,9.5],[35,12.5]],x);
    const v=sample([[0,0],[northRoad-2.5,.31],[northRoad,.44+.12*u],[24,1]],y);
    const edge=clamp(Math.min(x,35-x,y,24-y)/2+.14*Math.sin(x*1.23-y*.92));
    const k=4*(j*width+i);for(let c=0;c<3;c++)pixels[k+c]=color(plate,u,v,c);
    pixels[k+3]=Math.round(255*edge);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:81,alphaQuality:90,effort:6}).toFile(join(masters,'kiln-firing-yard.webp'));
