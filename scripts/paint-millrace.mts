import sharp from 'sharp';
import {readPlate,color,sample} from './project-journey-room.mts';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {roadWear} from './journey-road-paint.mts';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';

const [studies,wheel,headrace,out]=process.argv.slice(2),area=journeyArea('reedglass-road')!;
await quiltJourneyStudies(studies,join(out,area.id+'-soil.webp'));
await sharp(wheel).trim({threshold:22}).resize(320).webp({quality:79,alphaQuality:92}).toFile(join(out,'millrace-bucket-wheel.webp'));
const spans=[36.5,74.5,100.5,116.5,138.5];
const north=(x:number)=>36+Math.cos((x-36.5)/13)-Math.min(6,Math.max(0,(x-119.5)/2));
const loose=(x:number)=>clamp((Math.min(...spans.map(s=>Math.abs(x-s)))-2.9)/5);
const lock=(x:number,y:number)=>clamp(loose(x)+Math.max(0,Math.abs(y-north(x)-2)-5)/4);
for(const restored of [false,true])await fieldMasks(area,out,[[122,140,69],[162,142,109],[123,117,87],[103,139,112],[65,73,53]],(x,y,wear)=>{
    const grain=.18*Math.sin(x*3.5-y*1.9)+.08*Math.cos(x*5.1+y*.88);
    const n=north(x),sway=loose(x)*(.66*Math.sin(x*.72)+.52*Math.cos(x*.29)+grain);
    const bank=n+loose(x)*sway+(1-loose(x))*(Math.round(n)-n);
    const dist=Math.min(y-bank,bank+4+.38*Math.sin(x*.51)*loose(x)-y);
    const water=clamp(.4+dist*1.6),edge=clamp(1-Math.abs(dist+.16)/1.9);
    const path=clamp(.74-(wear+grain)*.95)*(1-water);
    // The low walls follow the hillside contours. Planted plots break at the cartways.
    const terrace=y-19.5-3.4*Math.sin(x*.07)-1.25*Math.sin(x*.31);
    const ridge=clamp(1-Math.abs(terrace+grain)/1.7)*clamp(.75+.55*Math.sin(x*.21));
    const step=Math.max(clamp(1-Math.abs(y-bank+.23)*2.5)*.87,ridge*.68);
    return [path,Math.max(edge,ridge)*(1-water),water,step*(1-path)*(1-water)];
},restored,lock,8);

// Register the surveyed banks, thresholds and cartway before feathering the painting into the field.
const plate=await readPlate(headrace),pixelsPerTile=96,width=29*pixelsPerTile,height=Math.round(26*pixelsPerTile*.77);
const pixels=Buffer.alloc(width*height*4);
const wear=roadWear(area,false,8,lock),stride=area.width*8;
const soil=await readPlate(join(out,area.id+'-soil.webp')),side=soil.info.width/2;
const studyPath=[[0,.85],[.15,.73],[.3,.648],[.48,.615],[.665,.625],[.8,.685],[.91,.78],[1,.91]];
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=61+(i+.5)/pixelsPerTile,y=24+(j+.5)*26/height;
    const bank=north(x),v=sample([[24,0],[bank-2,.37],[bank,.51],[bank+4,.66],[50,1]],y);
    const u=.62-(x-74.5)/29,offset=(j*width+i)*4;
    const ripple=.27*Math.sin(x*1.17+y*.52)+.12*Math.sin(y*2.3-x);
    const edge=clamp(Math.min(x-61,90-x,y-24,50-y)/2.4+ripple*.36);
    const coverage=clamp(Math.min(u,1-u)*10)*edge;
    const dx=x*8-.5,dy=y*8-.5,k=Math.floor(dy)*stride+Math.floor(dx),fx=dx%1,fy=dy%1;
    const d=(wear[k]*(1-fx)+wear[k+1]*fx)*(1-fy)+(wear[k+stride]*(1-fx)+wear[k+stride+1]*fx)*fy;
    const paved=clamp(.78-d+ripple*.42),land=clamp(Math.max(bank-y-.65,y-bank-4.65)*.65);
    const oldTrack=clamp((.10-Math.abs(u-sample(studyPath,v)))*24)*land*(1-paved);
    const roadSample=((j%side)*soil.info.width+side+(i%side))*3;
    for(let c=0;c<3;c++){
        const original=color(plate,u,v,c),border=color(plate,u-.17,v,c);
        const ground=original+(border-original)*oldTrack;
        pixels[offset+c]=ground+(soil.data[roadSample+c]-ground)*land*paved;
    }
    pixels[offset+3]=Math.round(255*coverage);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:81,alphaQuality:90,effort:6}).toFile(join(out,'millrace-headrace.webp'));
