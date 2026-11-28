import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea,fieldScenery} from '../shared/first-pact-journey-world';
import {roadWear} from './journey-road-paint.mts';
import {readPlate,color} from './project-journey-room.mts';
import {clamp} from './paint-journey-field-masks.mts';

const [study,trees,out,master]=process.argv.slice(2);
const sheet=await sharp(trees).metadata(),split=Math.round(sheet.width!*.504);
for(const [name,left,width] of [['siv-graft-pear',0,split],['siv-espalier',split,sheet.width!-split]] as const){
    const half=await sharp(trees).extract({left,top:0,width,height:sheet.height!}).png().toBuffer();
    await sharp(half).trim({threshold:16}).resize(450).webp({quality:81,alphaQuality:92}).toFile(join(out,name+'.webp'));
}
const a=journeyArea('siv-yard')!,yard=fieldScenery[a.id]!;
const [,left,top,across,down]=yard.groundInset!;
const width=across*40,height=Math.round(down*40*.77);
const floor=await readPlate(study),original={...floor,data:Buffer.from(floor.data)};
// Keep windfalls small enough to pick up, and retain the leaf litter underneath.
for(const [cx,cy] of [[.656,.214],[.606,.682]]){
    const rx=.031,ry=.034;
    for(let y=Math.floor((cy-ry)*floor.info.height);y<(cy+ry)*floor.info.height;y++){
        for(let x=Math.floor((cx-rx)*floor.info.width);x<(cx+rx)*floor.info.width;x++){
            const u=x/floor.info.width,v=y/floor.info.height,r=Math.hypot((u-cx)/rx,(v-cy)/ry);
            if(r>=1)continue;
            for(let c=0;c<3;c++){
                const leaf=color(original,u+rx*1.5,v+.012,c),fruit=color(original,cx+(u-cx)*3,cy+(v-cy)*3,c);
                const i=(y*floor.info.width+x)*3+c;
                floor.data[i]+=(leaf+(fruit-leaf)*clamp((.37-r)*15)-floor.data[i])*clamp((1-r)*5);
            }
        }
    }
}
const density=8,stride=a.width*density,dist=roadWear(a,true,density,()=>.40);
const pixels=Buffer.alloc(width*height*4);
const grove=yard.props.filter(([key])=>key.includes('pear')||key==='orchard-lean-return'||key==='siv-espalier');
for(let j=0;j<height;j++){
    const v=(j+.5)/height,y=top+v*down;
    for(let i=0;i<width;i++){
        const u=(i+.5)/width,x=left+u*across;
        const dx=Math.max(0,Math.min(stride-1.001,x*density-.5));
        const dy=Math.max(0,Math.min(a.height*density-1.001,y*density-.5));
        const k=Math.floor(dx)+Math.floor(dy)*stride,fx=dx%1,fy=dy%1;
        const d=(dist[k]*(1-fx)+dist[k+1]*fx)*(1-fy)+(dist[k+stride]*(1-fx)+dist[k+stride+1]*fx)*fy;
        const verge=clamp((d+.58+.16*Math.sin(x*3.1+y*2.9)+.08*Math.cos(x*4-y*3.2))*.91);
        const n=(j*width+i)*4;
        // The crown shade lands down-sun from each actual trunk. Open the wash along the lane.
        let shadow=0;
        for(const [,tx,ty,w] of grove){
            const du=(x-tx-.86)/(.52*w),dv=(y-ty-.35)/(.26*w),r=du*du+dv*dv;
            if(r<1)shadow=Math.max(shadow,(1-r)*(.12+.035*Math.cos(x*12+y*9)));
        }
        for(let c=0;c<3;c++)pixels[n+c]=color(floor,u,v,c)*(1-shadow);
        pixels[n+3]=Math.round(255*(.13+.87*verge));
    }
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:83,alphaQuality:93}).toFile(master);
