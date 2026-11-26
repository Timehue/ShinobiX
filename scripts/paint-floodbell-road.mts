// The shipped plate is separated into native-resolution paint and soft coverage masks.
import sharp from 'sharp';
import { join } from 'node:path';
import { journeyArea } from '../shared/first-pact-journey-world';
import { landscape } from '../shinobij.client/src/screens/first-pact/journey-landscape';

const [source,output]=process.argv.slice(2);
const area=journeyArea('floodbell-road')!;
await sharp(source).avif({quality:40,effort:5}).toFile(join(output,'slipway-studies.avif'));
const pixels=8,width=area.width*pixels,height=area.height*pixels;
for(const won of [false,true]){
    const material=landscape(area,won).material;
    const weights=Buffer.alloc(area.width*area.height*3);
    material.forEach((kind,i)=>{
        weights[i*3]=kind==='path'?255:0;
        weights[i*3+1]=kind==='bank'?255:0;
        weights[i*3+2]=kind==='water'?255:0;
    });
    const soft=await sharp(weights,{raw:{width:area.width,height:area.height,channels:3}})
        .resize(width,height,{kernel:'cubic',fit:'fill'}).blur(pixels*.48).raw().toBuffer();
    const rgb=Buffer.alloc(soft.length);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const u=x/pixels,v=y/pixels,i=(y*width+x)*3;
        const xx=Math.max(0,Math.min(width-1,Math.round(x+pixels*(.64*Math.sin(v*.37+u*.15)+.2*Math.cos(v*1.1)))));
        const yy=Math.max(0,Math.min(height-1,Math.round(y+pixels*(.7*Math.sin(u*.32+v*.11)+.16*Math.sin(u*1.25)))));
        const j=(yy*width+xx)*3,water=soft[j+2]/255;
        rgb[i]=Math.max(0,Math.min(255,(soft[j]-28)*1.35));
        rgb[i+1]=Math.min(255,(145+soft[j+1]*.25)*Math.sin(Math.PI*water));
        rgb[i+2]=Math.max(0,Math.min(255,(water-.49)*850));
    }
    let image=sharp(rgb,{raw:{width,height,channels:3}});
    if(won)image=image.extract({left:130*pixels,top:19*pixels,width:17*pixels,height:32*pixels});
    await image.avif({quality:85,chromaSubsampling:'4:4:4',effort:4}).toFile(join(output,won?'slipway-headland.avif':'slipway-meadow.avif'));
}

