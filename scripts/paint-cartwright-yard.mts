import sharp from 'sharp';
import {join} from 'node:path';
import {color,readPlate,sample} from './project-journey-room.mts';

const [source,out]=process.argv.slice(2),art=await readPlate(source),width=1440,height=864;
const pixels=Buffer.alloc(width*height*3);
for(let i=0;i<width;i++){
    const x=30*(i+.5)/width,u=sample([[0,0],[8.5,.325],[19.5,.76],[26.5,.89],[30,1]],x);
    const route=sample([[0,15.8],[4,14],[8.5,10.2],[14.5,8.8],[20.5,7.4],[26.5,3.55],[30,1.9]],x);
    const original=sample([[0,.91],[.325,.64],[.76,.32],[.89,.19],[1,.091]],u);
    for(let j=0;j<height;j++){
        const y=18*(j+.5)/height,v=sample([[0,0],[route,original],[18,1]],y),k=3*(j*width+i);
        for(let c=0;c<3;c++)pixels[k+c]=color(art,u,v,c);
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:77,effort:6}).toFile(join(out,'cartwright-slate-yard.webp'));
