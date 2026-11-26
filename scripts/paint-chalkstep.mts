import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {color,readPlate,sample} from './project-journey-room.mts';

const [studies,yard,out]=process.argv.slice(2),area=journeyArea('embervault-town')!;
const tints=[[.98,1.03,.89],[1.12,1.10,1.03],[1.06,1.08,1.04],[1,1,1]];
await quiltJourneyStudies(studies,join(out,area.id+'-soil.webp'),(material,ch,value)=>value*tints[material][ch]);
const upper=(x:number)=>34.2+1.35*Math.sin(x*.106)+.51*Math.sin(x*.33);
const apron=(x:number,y:number)=>clamp((x-29)/11)*clamp((87-x)/7)*clamp((54-y)/2)*clamp((y-39)/3);
await fieldMasks(area,out,[[145,137,96],[181,153,109],[181,166,137],[81,111,98],[112,92,66]],(x,y,wear)=>{
    const grain=.15*Math.sin(x*3.1-y*4.8)+.07*Math.cos(x*7.7+y*3.14);
    const boundary=y-upper(x),traffic=clamp(.86-wear+grain);
    const stone=clamp(1-Math.abs(boundary+grain)/3)*clamp(.71+.42*Math.sin(x*.14));
    const lip=clamp(1-Math.abs(boundary-.38+grain)*1.65);
    return [Math.max(traffic,apron(x,y)*.82),stone*(1-traffic),0,lip*(1-traffic)];
},false,undefined,8);

// The north face sits between the healer lane and the cart road. The level cutting floor
// continues south behind the lunch shed and to the foot of the existing shaft steps.
const plate=await readPlate(yard),across=42,down=37,left=41,top=20,density=96;
const width=across*density,height=Math.round(down*density*.77),pixels=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=left+(i+.5)/density,y=top+(j+.5)*down/height,u=(x-left)/across;
    const v=sample([[top,0],[26,.235],[32.8,.565],[38,.72],[43,.86],[47,1],[57,.745]],y);
    const noise=.41*Math.sin(x*.89-y*.63)+.18*Math.sin(y*2.73+x*1.5);
    // The north-south shrine path crosses the high street at the right-hand end of the cut.
    const ramp=clamp((73-x+noise)/5),ledge=clamp((y-34)*.3);
    const cover=clamp((x-left+noise)/4)*clamp((83-x+noise)/3)*clamp((y-top+noise)/2.6)*clamp((57-y+noise)/4)
        *Math.max(ramp,ledge);
    const k=(j*width+i)*4;
    for(let c=0;c<3;c++){
        const foreground=color(plate,u,v,c);
        // The cart court continues below the quarry painting. A second offset apron blends
        // into the first across the lower street, hiding the far end of the measured study.
        const second=color(plate,.97-u*.94,.73+(y-43)*.016,c);
        pixels[k+c]=foreground+(second-foreground)*clamp((y-43)/5);
    }
    pixels[k+3]=Math.round(255*cover);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:77,alphaQuality:90,effort:6}).toFile(join(out,'chalkstep-cut-yard.webp'));
