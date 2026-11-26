// Compile the four original painted material studies onto the actual field.
// Usage: node --import tsx scripts/paint-floodbell-road.mts <four-panel painting> <asset directory>
import sharp from 'sharp';
import { join } from 'node:path';
import { journeyArea } from '../shared/first-pact-journey-world';
import { landscape } from '../shinobij.client/src/screens/first-pact/journey-landscape';

const [source, output] = process.argv.slice(2);
const area = journeyArea('floodbell-road')!;
const pixels = 17, width = area.width * pixels, height = area.height * pixels;
const { width: sw, height: sh } = await sharp(source).metadata();
const side = 256, materials = await Promise.all([0,1,2,3].map(i => sharp(source)
    .extract({left:Math.floor(sw! / 2)*(i%2)+2,top:Math.floor(sh!/2)*Math.floor(i/2)+2,width:Math.floor(sw!/2)-4,height:Math.floor(sh!/2)-4})
    .resize(side,side,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer()));
const clamp = (v:number) => Math.max(0,Math.min(1,v));
function mirror(v:number) {
    const n=((Math.floor(v)%(side*2))+side*2)%(side*2);
    return n<side?n:side*2-1-n;
}
async function plate(won:boolean) {
    const material=landscape(area,won).material;
    const weights=Buffer.alloc(area.width*area.height*3);
    material.forEach((kind,i)=>{
        weights[i*3]=kind==='path'?255:0;
        weights[i*3+1]=kind==='water'?255:0;
        weights[i*3+2]=kind==='bank'?255:0;
    });
    const mask=await sharp(weights,{raw:{width:area.width,height:area.height,channels:3}})
        .resize(width,height,{kernel:'cubic',fit:'fill'}).blur(pixels*.53).raw().toBuffer();
    const rgb=Buffer.alloc(width*height*3);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const u=x/pixels,v=y/pixels,i=(y*width+x)*3;
        // Disturb the shoulder inside the collision corridor, including through bends.
        const xx=Math.max(0,Math.min(width-1,Math.round(x+pixels*(.65*Math.sin(v*.37+u*.15)+.19*Math.cos(v*1.1)))));
        const yy=Math.max(0,Math.min(height-1,Math.round(y+pixels*(.7*Math.sin(u*.32+v*.11)+.16*Math.sin(u*1.25)))));
        const j=(yy*width+xx)*3;
        const grass=materials[0],dirt=materials[1],bank=materials[2],water=materials[3];
        const tx=x*.97+18*Math.sin(v*.57)+26*Math.cos(u*.27+v*.16),ty=y*.83+22*Math.cos(u*.33);
        const sample=(mirror(tx)+side*mirror(ty))*3;
        const second=(mirror(tx*.67-ty*.32+87)+side*mirror(ty*.74+tx*.23))*3;
        const path=clamp((mask[j]/255-.12)*1.35);
        const river=clamp((mask[j+1]/255-.37)*3.6);
        const verge=clamp(mask[j+2]/255*.78+1.2*Math.sin(Math.PI*mask[j+1]/255));
        const slope=1-.24*Math.sin(Math.PI*mask[j+1]/255)**2;
        const sunlight=1+.034*Math.sin(u*.27+v*.22)+.023*Math.cos(u*.16-v*.31);
        for(let c=0;c<3;c++){
            const green=grass[sample+c]*.59+grass[second+c]*.41;
            const earth=dirt[sample+c]*.72+dirt[second+c]*.28;
            let color=green+(bank[sample+c]-green)*verge;
            color+= (earth-color)*path;
            color+= (water[second+c]-color)*river;
            rgb[i+c]=Math.max(0,Math.min(255,Math.round(color*slope*sunlight)));
        }
    }
    let image=sharp(rgb,{raw:{width,height,channels:3}});
    // Only this headland changes after the bell seal. Share the whole remaining plate.
    if(won)image=image.extract({left:130*pixels,top:19*pixels,width:17*pixels,height:32*pixels});
    await image.avif({quality:36,effort:5}).toFile(join(output,won?'slipway-headland.avif':'slipway-meadow.avif'));
}
await plate(false);
await plate(true);
