import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {color,readPlate,sample} from './project-journey-room.mts';

const [studies,yard,props,flags,gantry,out,native]=process.argv.slice(2),area=journeyArea('embervault-town')!;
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

// Cutout boundaries are the gaps between the three studies. Discard the translucent studio matte.
const strips=[['chalkstep-trough',0,.35,370],['chalkstep-dressed-blocks',.35,.67,270],['chalkstep-verge',.67,1,215]] as const;
const meta=await sharp(props).metadata();
for(const [id,start,end,width] of strips){
    const left=Math.round(meta.width*start),right=Math.round(meta.width*end);
    const {data,info}=await sharp(props).extract({left,top:0,width:right-left,height:meta.height}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    for(let i=3;i<data.length;i+=4)data[i]=Math.round(255*clamp((data[i]-191)/60));
    const cell=await sharp(data,{raw:info}).png().toBuffer();
    await sharp(cell).trim({threshold:24}).resize(width).webp({quality:82,alphaQuality:93}).toFile(join(out,id+'.webp'));
}

await sharp(gantry).trim({threshold:25}).resize(470).webp({quality:81,alphaQuality:92}).toFile(join(out,'chalkstep-lintel-frame.webp'));
const pavement=await readPlate(flags);

// Follow the traffic from the market apron to the open shaft. A second set turns out beside the block stacks.
const cartRoutes=[
    [[41,48.6],[48,49.2],[54,50.3],[60,50.8],[66,51.2],[70.5,51.4],[74.9,50.6],[77.2,49.9],[78,49.5]],
    [[48,55],[52,54.9],[56,53.9],[58,52.5],[60,50.8]],
];
function trackDistance(x:number,y:number,route:number[][]){
    let nearest=Infinity;
    for(let n=1;n<route.length;n++){
        const [ax,ay]=route[n-1],[bx,by]=route[n],dx=bx-ax,dy=by-ay;
        const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy));
        nearest=Math.min(nearest,Math.hypot(x-ax-t*dx,y-ay-t*dy));
    }
    return nearest;
}

// The north face sits between the healer lane and the cart road. The level cutting floor
// continues south behind the lunch shed and to the foot of the existing shaft steps.
const plate=await readPlate(yard),across=42,down=40,left=41,top=20,density=96;
const width=across*density,height=Math.round(down*density*.77),pixels=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=left+(i+.5)/density,y=top+(j+.5)*down/height,u=(x-left)/across;
    const v=sample([[top,0],[26,.235],[32.8,.565],[38,.72],[43,.86],[47,1],[60,.745]],y);
    const noise=.41*Math.sin(x*.89-y*.63)+.18*Math.sin(y*2.73+x*1.5);
    // The north-south shrine path crosses the high street at the right-hand end of the cut.
    const ramp=clamp((73-x+noise)/5),ledge=clamp((y-34)*.3);
    const cover=clamp((x-left+noise)/4)*clamp((83-x+noise)/3)*clamp((y-top+noise)/2.6)*clamp((60-y+noise)/3.2)
        *Math.max(ramp,ledge);
    const k=(j*width+i)*4;
    const pathOffset=.075*Math.sin(x*1.43)+.045*Math.sin(y*3.6-x*.78);
    const tracks=Math.min(...cartRoutes.map(route=>Math.abs(trackDistance(x,y+pathOffset,route)-.57)));
    const fleck=Math.sin(x*21.7+y*18.11)*Math.cos(x*34.6-y*12.1);
    const wear=clamp(1-tracks/.15)*clamp(.64+.34*Math.sin(x*.74+y*.81)+fleck*.34);
    const chalk=clamp(1-Math.abs(y-33.5-.67*Math.sin(x*.6))/.94)*clamp(.64+.56*Math.sin(x*.94)+fleck*.3);
    const wash=Math.exp(-(((x-69.8)/3.4)**2+((y-55.0)/1.52)**2));
    const sideLight=.07*Math.cos(x*.30+y*.22)+.032*Math.sin(x*.72-y*.23);
    const shedShade=.21*Math.exp(-(((x-68.6)/4.1)**2+((y-48.4)/2.4)**2));
    const marketShade=.18*Math.exp(-(((x-53.2)/3.7)**2+((y-46.4)/2.15)**2));
    for(let c=0;c<3;c++){
        const foreground=color(plate,u,v,c);
        // The scored flagstones continue below the quarry face. A second ground study blends
        // into the first below the high street, with the trough beside the drain.
        const second=color(pavement,sample([[41,0],[51,.16],[61,.49],[70,.81],[83,1]],x),sample([[37,0],[42,.12],[49,.42],[51.2,.54],[55.7,.85],[60,1]],y),c);
        const stone=foreground+(second-foreground)*clamp((y-38.1+noise)/5.2);
        const lit=stone*(1+sideLight-shedShade-marketShade-.23*wash);
        pixels[k+c]=Math.min(255,Math.max(0,lit+(242-lit)*chalk*.47-wear*(31-4*c)+wash*(c===2?7:0)));
    }
    pixels[k+3]=Math.round(255*cover);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:77,alphaQuality:90,effort:6}).toFile(native);
