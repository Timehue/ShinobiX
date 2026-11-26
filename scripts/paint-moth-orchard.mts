import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea,fieldScenery} from '../shared/first-pact-journey-world';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {clamp,fieldMasks} from './paint-journey-field-masks.mts';
import {sample} from './project-journey-room.mts';

const [studies,figures,out]=process.argv.slice(2),a=journeyArea('moth-orchard')!;
await quiltJourneyStudies(studies,join(out,a.id+'-soil.webp'));
const {data,info}=await sharp(figures).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const divide=[[0,.37],[.30,.36],[.40,.365],[.51,.37],[.61,.385],[.78,.371],[1,.373]];
for(const [index,name] of ['orchard-old-pear','orchard-propped-pear','orchard-hampers'].entries()){
    const pixels=Buffer.from(data);
    for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
        const u=x/info.width,group=u<sample(divide,y/info.height)?0:u<.736?1:2;
        if(index!==group)pixels[(y*info.width+x)*4+3]=0;
    }
    const isolated=await sharp(pixels,{raw:info}).png().toBuffer();
    await sharp(isolated).trim({threshold:22}).resize(index===2?200:360).webp({quality:80,alphaQuality:92}).toFile(join(out,name+'.webp'));
}
const trees=fieldScenery[a.id]!.props.filter(([name])=>name.endsWith('-pear'));
for(const won of [false,true])await fieldMasks(a,out,[[114,129,68],[157,126,84],[99,92,58],[177,152,96],[69,70,49]],(x,y,wear)=>{
    const grain=.17*Math.cos(x*2.6-y*1.76)+.12*Math.cos(y*4.3+x*.9);
    const soil=Math.min(...trees.map(([,cx,cy])=>Math.hypot((x-cx-.44)/2.24,(y-cy-.5)/1.22)));
    const shade=Math.min(...trees.map(([,cx,cy])=>Math.hypot((x-cx-.91)/1.72,(y-cy-.69)/.77)));
    const gate=Math.hypot((x-3.5)/1.05,(y-22.7)/2.3);
    const path=Math.max(clamp(.68-wear+grain),clamp(1.3-gate));
    const straw=clamp(1.4-Math.hypot((x-28)/3.8,(y-26)/2.1)+grain);
    return [path,clamp(2-soil+grain)*(1-path),straw*(1-path*.8),clamp(1.2-shade+grain)*.60];
},won,()=>.47,8);
