import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [studies,station,out,masters]=process.argv.slice(2),area=journeyArea('saltwake-road')!;
await quiltJourneyStudies(studies,join(out,area.id+'-soil.webp'));
const shore=(x:number)=>{
    const mouth=clamp(1-Math.abs(x-138)/9),inlet=clamp((x-139)/12);
    let bank=65-12*inlet;
    for(let i=0;i<4;i++)bank=65+(2*Math.sin(x/9+bank/19)+3*Math.sin(x/23-bank/15))*(1-mouth)-12*inlet;
    return bank+.7;
};
const lock=(x:number,y:number)=>clamp((Math.abs(y-shore(x))-1)/4);
for(const won of [false,true])await fieldMasks(area,out,[[107,117,72],[146,134,106],[131,121,95],[48,101,103],[69,65,48]],(x,y,wear)=>{
    const grit=.19*Math.sin(x*4.1+y*2.7)+.1*Math.cos(x*.9-y*6.8);
    const distance=y-shore(x)+grit;
    const sea=clamp(.5+distance*1.5);
    const shelves=clamp(1-Math.abs(distance+1)/3.1);
    const trail=clamp(.74-wear+grit)*(1-sea);
    const cuts=clamp(1-Math.abs(distance+.3+grit)*2);
    return [trail,shelves*(1-sea),sea,cuts*.76*(1-sea)*(1-trail)];
},won,lock,8);
const plate=await readPlate(station),width=31*96,height=Math.round(26*96*.77),pixels=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=16+31*(i+.5)/width,y=53+26*(j+.5)/height,u=(x-16)/31,bank=shore(x);
    const waterline=sample([[0,.634],[.16,.6],[.35,.51],[.51,.486],[.70,.52],[.85,.60],[1,.62]],u);
    const v=sample([[53,0],[bank-3,waterline-.17],[bank,waterline],[bank+3,waterline+.20],[79,1]],y);
    const grain=.25*Math.sin(x*1.6+y*.9)+.14*Math.cos(x*.7-y*2.2);
    const edge=clamp(Math.min(x-16,47-x,y-53,79-y)/2.7+grain*.42);
    const k=4*(j*width+i);
    for(let c=0;c<3;c++)pixels[k+c]=color(plate,u,v,c);
    pixels[k+3]=Math.round(255*edge);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:82,alphaQuality:90,effort:6}).toFile(join(masters,'chain-shell-bank.webp'));
