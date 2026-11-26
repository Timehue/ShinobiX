import sharp from 'sharp';
import { registerGallery } from './project-journey-room.mts';

const [room, trestles, out] = process.argv.slice(2);
// Register the lift, workbench and cutaway floor edge against the playable loft.
const columns = [[0,0],[3,.035],[4.5,.13],[6.5,.174],[20.5,.808],[23,.965],[26,1]];
const rows = [[-5,0],[3.9,.36],[5.9,.446],[10.5,.665],[14,.834],[17,1]];
await registerGallery(room, out+'/sheet-loft-room.webp', columns, rows, 73);

const {width,height} = await sharp(trestles).metadata();
const stages = ['wet','pressed','dry'];
for (const [i,stage] of stages.entries()) {
    const left = Math.round(width*i/3), right = Math.round(width*(i+1)/3);
    const cell = await sharp(trestles).extract({left,top:0,width:right-left,height}).png().toBuffer();
    await sharp(cell).trim({threshold:28}).resize(208).webp({quality:80,alphaQuality:92})
        .toFile(out+'/kozo-'+stage+'.webp');
}
