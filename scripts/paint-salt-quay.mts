import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {sample,color,readPlate} from './project-journey-room.mts';

const [studies,coast,out]=process.argv.slice(2),area=journeyArea('saltwake-town')!;
await quiltJourneyStudies(studies,join(out,area.id+'-soil.webp'));
const apron=(x:number)=>4.9*Math.exp(-((x-56)**2)/56);
const shore=(x:number)=>56.85+apron(x)+1.35*Math.sin(x*.16)*clamp((39-x)/12)+.65*Math.cos(x*.28)*clamp((x-83)/9);
await fieldMasks(area,out,[[120,128,80],[147,137,115],[131,128,105],[43,96,107],[72,76,59]],(x,y,wear)=>{
    const grain=.19*Math.sin(x*4.6+y*2.2)+.13*Math.cos(x*1.9-y*3.6),edge=y-shore(x)-grain;
    const water=clamp(.48+edge*.87),ledge=clamp(1-Math.abs(edge+.35)*.38);
    const quay=clamp((y-50+grain)*.44)*clamp((14+x)*.25);
    const path=Math.max(clamp(.82-(wear+grain)*.91),quay)*(1-water);
    return [path,ledge,water,clamp(1-Math.abs(edge-.18)*1.7)];
});

const ground=await readPlate(coast),left=36,top=49,across=59,down=18,w=across*64,h=Math.round(down*64*.77);
const columns=[[36,0],[47,.09],[67,.48],[76.8,.684],[79.4,.779],[94,.997],[95,1]];
// Stretch the market apron across the whole wall profile without collapsing the dirt at its head.
const rows=Array.from({length:w},(_,i)=>{
    const drop=apron(left+(i+.5)*across/w);
    return [[49,0],[52+drop*.28,.08],[54.4+drop*.67,.22],[56.85+drop,.35],
        [58+drop,.55],[60+drop*.72,.80],[67,1]];
});
const rgba=Buffer.alloc(w*h*4);
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=left+(i+.5)*across/w,y=top+(j+.5)*down/h;
    const u=sample(columns,x),v=sample(rows[i],y);
    const hem=.37*Math.sin(x*.9)+.27*Math.cos(x*.29+y*.63);
    const alpha=clamp((x-left+hem)/4)*clamp((95-x+hem)/4)*clamp((y-49.4+hem)/2.8)*clamp((67-y+hem)/3.2);
    const k=(j*w+i)*4;
    for(let c=0;c<3;c++)rgba[k+c]=Math.round(color(ground,u,v,c));
    rgba[k+3]=Math.round(255*alpha);
}
await sharp(rgba,{raw:{width:w,height:h,channels:4}}).webp({quality:78,alphaQuality:90,effort:6}).toFile(join(out,'salt-quay-bulkhead.webp'));
