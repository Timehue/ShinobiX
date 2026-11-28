import sharp from 'sharp';
import { sample, readPlate, color } from './project-journey-room.mts';

const [source,output]=process.argv.slice(2),plate=await readPlate(source);
const width=16*64,height=Math.round(16*64*.76),pixels=Buffer.alloc(width*height*3);
const rows=[[-5,0],[2.5,.423],[3.6,.467],[7.1,.70],[8,.757],[8.8,.855],[10,.922],[11,1]];
for(let y=0;y<height;y++){
    const worldY=-5+(y+.5)/height*16,v=sample(rows,worldY);
    const front=Math.min(1,Math.max(0,(worldY-3.5)/5.1));
    const xs=[[-1,0],[1.5,.18-.113*front],[4.5,.372],[7,.495],[12.5,.855+.081*front],[15,1]];
    for(let x=0;x<width;x++){
        const u=sample(xs,-1+(x+.5)*16/width);
        for(let k=0;k<3;k++)pixels[(y*width+x)*3+k]=Math.round(color(plate,u,v,k));
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:74,effort:6,smartSubsample:true}).toFile(output);
