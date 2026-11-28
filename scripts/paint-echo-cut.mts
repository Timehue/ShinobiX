import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
const echoPool=(x:number,y:number)=>Math.min(Math.hypot((x-56.1)/5.6,(y-43.3)/3.1),Math.hypot((x-95)/8.3,(y-46)/4.3));
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';

const [studies,face,out]=process.argv.slice(2),a=journeyArea('embervault-road')!;
// Cool grass grows beyond the dust carried by the wheels. The worn chalk stays pale.
const tint=[[.82,.96,.86],[1.06,1.04,1.02],[1,1,1],[1,1,1]];
await quiltJourneyStudies(studies,join(out,a.id+'-soil.webp'),(m,c,v)=>v*tint[m][c]);
await sharp(face).trim({threshold:18}).resize(570).webp({quality:80,alphaQuality:92})
    .toFile(join(out,'echo-lamp-cut.webp'));
const colors=[[142,130,88],[176,148,112],[177,162,135],[87,112,100],[108,91,70]];
for(const restored of [false,true])await fieldMasks(a,out,colors,(x,y,wear)=>{
    const grain=.14*Math.sin(x*4.7+y*2.3)+.10*Math.cos(y*6.8-x*3.1);
    // The cut runs in two benches. Slumped edges turn from exposed stone into scree and grass.
    const bench=y-25-4.6*Math.sin(x*.087)-1.1*Math.sin(x*.39);
    const lower=y-51-3.4*Math.sin(x*.095+.3)-1.2*Math.cos(x*.34);
    const rim=Math.min(Math.abs(bench+.8),Math.abs(lower+1.3));
    const ponds=echoPool(x,y);
    const shore=(ponds-1)*3.2+grain+.18*Math.cos(x*1.5);
    const lane=clamp(.72-(wear+grain)*.95);
    const water=clamp(.48-shore*2.3);
    const exposure=clamp(.62+.52*Math.sin(x*.19)+.34*Math.cos(x*.38+y*.21));
    const rock=Math.max(clamp((4.4-rim+grain)*.52)*exposure,clamp(2.1-Math.abs(shore)))*(1-water);
    const face=Math.max(clamp(1-Math.abs(bench-.4+grain)*1.25),clamp(1-Math.abs(lower-.15+grain)*.87),clamp(1-Math.abs(shore-.32)*2.8)*.55);
    return [lane,rock,water,face*exposure*(1-lane)*(1-water)];
},restored,undefined,8);
