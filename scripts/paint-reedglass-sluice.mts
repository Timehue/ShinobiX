import sharp from 'sharp';
import { color, readPlate, registerGallery, sample } from './project-journey-room.mts';

const [source,lowered,out]=process.argv.slice(2);
const columns=[[-3,0],[3,.19],[8.5,.471],[13.9,.748],[17,.909],[21,1]];
const rows=[[-4,0],[2,.33],[3.8,.371],[5.1,.389],[7.9,.446],[8.93,.463],[10.15,.539],[11.9,.589],[13.15,.674],[16.9,.82],[18,.87],[21,1]];
await registerGallery(source,out+'/reedglass-sluice-house.webp',columns,rows,73);

// Match the lip of the working deck. The original current runs below its timbers.
const bridge=await readPlate(lowered),width=7*64,height=Math.round(11*64*.76),rgba=Buffer.alloc(width*height*4);
const deckRows=[[0,0],[3,.23],[4.85,.48],[7.96,.695],[8.38,.744],[9.7,.875],[11,1]];
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(sample(columns,12+(x+.5)*7/width)*1402-920)/440;
    const v=sample(deckRows,(y+.5)*11/height);
    const deck=Math.min((u-.23)*15,(.95-u)*15,(v-.365)*23,(.85-v)*22);
    const board=Math.min((u-.705)*33,(.887-u)*34,(v-.207)*38,(.49-v)*60);
    const alpha=Math.max(0,Math.min(1,Math.max(deck,board)));
    if(!alpha)continue;
    const i=(y*width+x)*4;
    for(let k=0;k<3;k++)rgba[i+k]=Math.round(color(bridge,u,v,k));
    rgba[i+3]=Math.round(255*alpha);
}
await sharp(rgba,{raw:{width,height,channels:4}}).webp({quality:76,alphaQuality:96,effort:6}).toFile(out+'/reedglass-inspection-deck.webp');
