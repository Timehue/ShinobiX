import sharp from 'sharp';
import { sample, readPlate, color } from './project-journey-room.mts';

// The two flights, west loggia and front sill each have an authored walk row.
const [source,output]=process.argv.slice(2);
const plate=await readPlate(source);
const columns=[[-3,0],[1,.113],[3,.202],[8.5,.471],[15.8,.789],[21,1]];
const rows=[[-4,0],[.8,.336],[4.8,.413],[8.90,.473],[10.15,.556],[11.90,.615],[13.16,.7],[16.8,.85],[18,.892],[21,1]];
const width=24*64,height=Math.round(25*64*.76),pixels=Buffer.alloc(width*height*3);
for(let x=0;x<width;x++){
    const u=sample(columns,-3+(x+.5)*24/width);
    for(let y=0;y<height;y++){
        const v=sample(rows,-4+(y+.5)*25/height);
        for(let k=0;k<3;k++)pixels[(y*width+x)*3+k]=Math.round(color(plate,u,v,k));
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:78,effort:6,smartSubsample:true}).toFile(output);
