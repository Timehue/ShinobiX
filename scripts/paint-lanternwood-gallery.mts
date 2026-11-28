import sharp from 'sharp';
import { color, readPlate, registerGallery, sample } from './project-journey-room.mts';

const [source,shut,out]=process.argv.slice(2);
// The west shutter and the two staggered flights register independently to their walk rows.
const columns=[[-3,0],[1,.164],[3.5,.233],[5,.315],[8,.455],[9,.496],[12,.625],[15.8,.794],[21,1]];
const rows=[[-4,0],[2,.28],[3.3,.36],[6.6,.408],[8.9,.493],[10.12,.566],[11.9,.614],[13.12,.683],[16.85,.843],[18,.88],[21,1]];
await registerGallery(source,out+'/lanternwood-lamp-gallery.webp',columns,rows,73);

const closed=await readPlate(shut);
const width=6*64,height=Math.round(8*64*.76),rgba=Buffer.alloc(width*height*4);
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(sample(columns,(x+.5)*6/width)*1409-180)/306;
    const v=(sample(rows,(y+.5)*8/height)*1116-222)/305;
    const alpha=Math.max(0,Math.min(1,(u-.20)*18,(.65-u)*18,(v-.26)*18,(.86-v)*18));
    if(!alpha)continue;
    const i=(y*width+x)*4;
    for(let k=0;k<3;k++)rgba[i+k]=Math.round(color(closed,u,v,k));
    rgba[i+3]=Math.round(255*alpha);
}
await sharp(rgba,{raw:{width,height,channels:4}}).webp({quality:77,alphaQuality:95,effort:6}).toFile(out+'/lanternwood-west-shutter.webp');
