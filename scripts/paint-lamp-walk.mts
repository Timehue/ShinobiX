import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';
import {roadWear} from './journey-road-paint.mts';

const [bridge,out]=process.argv.slice(2);
const area=journeyArea('lanternwood-road')!,density=5,width=area.width*density,height=area.height*density;
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const creek=(x:number)=>46.5+1.35*Math.sin(x*.15)+.75*Math.cos(x*.37);
const lock=(x:number,y:number)=>clamp((Math.min(Math.abs(x-62.5),Math.abs(x-108.5))+Math.max(0,Math.abs(y-creek(x))-4))/5);
await sharp(bridge).trim({threshold:18}).resize({height:395}).webp({quality:75,alphaQuality:85}).toFile(join(out,'lamp-walk-bridge.webp'));

for(const won of [false,true]){
    const wear=roadWear(area,won,density,lock);
    const region=won?{x:106,y:17,w:40,h:25}:{x:0,y:0,w:area.width,h:area.height};
    const w=region.w*density,h=region.h*density,mask=Buffer.alloc(w*h*16),preview=Buffer.alloc(w*h*3);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const x=region.x+(i+.5)/density,y=region.y+(j+.5)/density;
        const grain=.14*Math.sin(x*4.8+y*2.1)+.09*Math.sin(x*8.12-y*5.5);
        const offset=y-creek(x)-grain;
        const streamRadius=.92+.37*Math.sin(x*.49)+.18*Math.cos(x*.96);
        const edge=Math.abs(offset)-streamRadius;
        const channel=clamp(.5-edge*2.5);
        const upper=3.1+.65*Math.cos(x*.41),lower=2.65+.55*Math.sin(x*.64);
        const bank=clamp(offset+upper+.5)*clamp(lower+.5-offset);
        // Occasional groups of stones continue upstream into the banks, with bare moss between them.
        const rock=bank*clamp(.76+.3*Math.cos(x*1.2+offset)+grain);
        const face=bank*clamp((offset+upper)*1.4)*clamp((-streamRadius+.25-offset)*1.3)*.85;
        const crust=wear[(j+region.y*density)*width+i+region.x*density];
        const path=clamp(.73-(crust+grain)*.93)*(1-bank);
        const cover=[path,rock,channel,face],idx=j*w+i;
        for(let k=0;k<4;k++)mask[(k*w*h+idx)*4+3]=Math.round(cover[k]*15)*17;
        if(!won){
            const tones=[[111,117,69],[160,134,91],[107,102,76],[64,98,94],[78,73,58]];
            for(let c=0;c<3;c++){
                let v=tones[0][c];for(const k of [2,1,3,4])v+=(tones[k][c]-v)*cover[k-1];
                preview[idx*3+c]=v;
            }
        }
    }
    await sharp(mask,{raw:{width:w,height:h*4,channels:4}}).webp({lossless:true,effort:6}).toFile(join(out,won?'lamp-walk-side-trail.webp':'lamp-walk-groundmask.webp'));
    if(!won)await sharp(preview,{raw:{width:w,height:h,channels:3}}).resize(400).webp({quality:50}).toFile(join(out,'lamp-walk-overview.webp'));
}
