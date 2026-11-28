import sharp from 'sharp';
import { sample, readPlate, color } from './project-journey-room.mts';

// Register each landing and wall to the server's walk grid before encoding.
// The normalized source coordinates refer to the original quarry painting.
const [source,foreground,output]=process.argv.slice(2);
const columns=[[-3,0],[1,.117],[3,.205],[8.5,.477],[15.8,.818],[21,1]];
const rows=[[-4,0],[1,.338],[4.7,.413],[8.8,.475],[10.1,.537],[11.92,.613],[13.12,.671],[16.8,.855],[18,.903],[21,1]];
const [gallery,apron]=await Promise.all([readPlate(source),readPlate(foreground)]);
const w=24*120,h=Math.round(w*25*.76/24),rgb=Buffer.alloc(w*h*3);
for(let y=0;y<h;y++){
    const wy=-4+(y+.5)/h*25,sy=sample(rows,wy);
    for(let x=0;x<w;x++){
        const sx=sample(columns,-3+(x+.5)/w*24);
        const u=(sx-.16)/.67,v=(sy-.58)/.42;
        // The second painting covers the whole near landing. Blend only along
        // its upper and side margins in the surrounding bedrock.
        const blend=Math.max(0,Math.min(1,u*18,(1-u)*18,v*20));
        for(let k=0;k<3;k++){
            const base=color(gallery,sx,sy,k);
            rgb[(y*w+x)*3+k]=Math.round(base+(blend?blend*(color(apron,u,v,k)-base):0));
        }
    }
}
await sharp(rgb,{raw:{width:w,height:h,channels:3}}).sharpen({sigma:.65}).webp({quality:79,effort:6,smartSubsample:true}).toFile(output);
