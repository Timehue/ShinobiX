import sharp from 'sharp';
import {copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [study,fittings,out,masters]=process.argv.slice(2),a=journeyArea('skyweir-town')!;
await copyFile(join(out,'skyweir-road-soil.webp'),join(out,a.id+'-soil.webp'));
const both=await sharp(fittings).metadata(),half=Math.floor(both.width!/2);
for(const [column,name] of ['sill-brake-bench','sill-kettle'].entries()){
    const crop=await sharp(fittings).extract({left:column*half,top:0,width:half,height:both.height!}).png().toBuffer();
    await sharp(crop).trim({threshold:18}).resize(250).webp({quality:80,alphaQuality:92}).toFile(join(out,name+'.webp'));
}
for(const won of [false,true])await fieldMasks(a,out,[[139,117,80],[150,134,104],[117,117,116],[196,201,213],[80,74,71]],(x,y,wear)=>{
    const fleck=.18*Math.sin(2.7*x+y*1.1)+.13*Math.sin(2.2*y-x*.81);
    const track=clamp(.81-wear+fleck);
    const north=y-20-.9*Math.sin(x*.23),south=y-45-1.8*Math.sin(x*.16);
    // Ploughing leaves small drifts against the uphill shoulders, with a shaded toe.
    // Keep the exposed sides of the market on bare grit and slate.
    const slips=[[12,26,6,2.4],[21,51,8,2.6],[49,16,8,2.2],[76,48,6,2.5],[85,23,7,2.8],[90,53,7,2.4]];
    const margin=Math.min(...slips.map(([cx,cy,rx,ry])=>Math.hypot((x-cx)/rx,(y-cy+.19*(x-cx))/ry)-1));
    const boundary=margin+.045*Math.sin(x*1.65+y*.55)+fleck*.13;
    const drift=clamp(.5-boundary*19);
    const toe=clamp(1-Math.abs(boundary-.09)*11);
    const stone=clamp(1-Math.min(Math.abs(north),Math.abs(south))/4);
    const edge=clamp(1-Math.abs(north+.8)/.9);
    return [track,stone*(1-track),drift*(1-track),Math.max(edge*.62,toe*.68)*(1-track)*(1-drift)];
},won,()=>.48,8);
// The channel is behind the stalls. The south wheel track meets the main street at row 40.
const plate=await readPlate(study),width=34*96,height=Math.round(25*96*.77),pixels=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const u=(i+.5)/width,x=36+34*u,y=19+25*(j+.5)/height;
    const v=sample([[19,0],[24,.24],[26,.34],[35,.71],[40.5,.89],[44,1]],y);
    const edge=clamp(Math.min(x-36,70-x,y-19,44-y)/2.6+.13*Math.sin(x*1.32+y*.61));
    const k=4*(j*width+i);
    const apronEdge=clamp(Math.max(.20-u,u-.77)*8)*clamp((v-.67)*8);
    for(let c=0;c<3;c++){
        const original=color(plate,u,v,c);
        pixels[k+c]=original+(color(plate,.47+.16*Math.sin(u*12.5),v,c)-original)*apronEdge;
    }
    pixels[k+3]=Math.round(255*edge);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:82,alphaQuality:90,effort:6}).toFile(join(masters,'north-sill-apron.webp'));
