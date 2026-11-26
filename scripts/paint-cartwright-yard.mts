import sharp from 'sharp';
import {join} from 'node:path';
import {color,readPlate,sample} from './project-journey-room.mts';

const [source,surround,out]=process.argv.slice(2);
const art=await readPlate(source),cut=await readPlate(surround);
const density=48,width=46*density,height=30*density;
const pixels=Buffer.alloc(width*height*3);
for(let i=0;i<width;i++){
    const x=(i+.5)/density-8,u=sample([[0,0],[8.5,.325],[19.5,.76],[26.5,.89],[30,1]],x);
    const route=sample([[0,15.8],[4,14],[8.5,10.2],[14.5,8.8],[20.5,7.4],[26.5,3.55],[30,1.9]],x);
    const original=sample([[0,.91],[.325,.64],[.76,.32],[.89,.19],[1,.091]],u);
    for(let j=0;j<height;j++){
        const y=(j+.5)/density-6,v=sample([[0,0],[route,original],[18,1]],y),k=3*(j*width+i);
        // Register the new cut to the existing wheel hubs and straw crib.
        // Inside the yard the existing full-detail painting carries the floor.
        const outerU=sample([[-8,0],[0,.172],[30,.824],[38,1]],x);
        const outerV=sample([[-6,0],[0,.166],[18,.774],[24,1]],y);
        const distance=Math.min(x,30-x,y,18-y);
        const t=Math.min(1,Math.max(0,distance/1.7)),inner=t*t*(3-2*t);
        for(let c=0;c<3;c++){
            const outside=color(cut,outerU,outerV,c);
            pixels[k+c]=outside+(color(art,u,v,c)-outside)*inner;
        }
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:77,effort:6}).toFile(join(out,'cartwright-slate-yard.webp'));
