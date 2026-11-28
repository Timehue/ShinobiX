import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [studies,shelf,out,masters]=process.argv.slice(2),a=journeyArea('skyweir-road')!;
await quiltJourneyStudies(studies,join(out,a.id+'-soil.webp'));
const footing=(x:number,y:number)=>clamp(Math.max(37-x,x-68,29-y,y-51)/4);
// Snow survives on the leeward side of rock shelves. Keep the exposed road bare.
const drifts=[[13,57,5,1.4],[25,67,7,1.7],[32,33,6,1.4],[48,24,8,2.1],
    [61,55,5,1.6],[73,17,8,1.8],[84,30,5,1.5],[98,14,8,2],[110,34,4,1.2],
    [126,53,7,1.6],[140,26,6,1.4],[151,40,4,1.3]];
for(const won of [false,true])await fieldMasks(a,out,[[136,114,79],[140,128,108],[125,120,115],[202,209,217],[86,79,68]],(x,y,wear)=>{
    const grit=.17*Math.sin(x*3.8-y*1.4)+.12*Math.cos(y*4.3+x*.9);
    const fold=y+4*Math.sin(x*.095)+1.4*Math.cos(x*.37+y*.09);
    const outcrop=Math.min(Math.abs(fold-33),Math.abs(fold-58.5));
    const margin=Math.min(...drifts.map(([cx,cy,rx,ry])=>Math.hypot((x-cx)/rx,(y-cy+.24*(x-cx))/ry)-1));
    const lip=margin+.045*Math.sin(1.9*x+y*.6)+grit*.13;
    const snow=clamp(.48-lip*20),toe=clamp(1-Math.abs(lip-.085)*13);
    const lane=clamp(.8-wear+grit);
    return [lane,clamp(1-outcrop/4.1)*(1-lane),snow*(1-lane*.96),Math.max(clamp(1-outcrop/.86)*.55,toe*.64)*(1-lane)*(1-snow)];
},won,footing,8);
const plate=await readPlate(shelf),width=31*96,height=Math.round(22*96*.77),pixels=Buffer.alloc(width*height*4);
const ridge=a.trails[0].tiles.filter(([x])=>x>=36&&x<=69).map(([x,y])=>[x+.5,y+.5]);
const track=[[0,.42],[.15,.51],[.29,.56],[.42,.59],[.56,.58],[.72,.52],[.87,.45],[1,.39]];
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=37+31*(i+.5)/width,y=29+22*(j+.5)/height,u=(x-37)/31;
    const road=sample(ridge,x),v=sample([[29,0],[road,sample(track,u)],[51,1]],y);
    const edge=clamp(Math.min(x-37,68-x,y-29,51-y)/2.5+.11*Math.sin(x*1.5+y));
    const k=4*(j*width+i);
    for(let c=0;c<3;c++)pixels[k+c]=color(plate,u,v,c);
    pixels[k+3]=Math.round(255*edge);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:83,alphaQuality:90,effort:6}).toFile(join(masters,'switchback-sun-shelf.webp'));
