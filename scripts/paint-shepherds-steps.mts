import sharp from 'sharp';
import {join} from 'node:path';
import plans from '../shared/first-pact-site-tiles.json' with {type:'json'};
import {color,readPlate} from './project-journey-room.mts';

const [study,out]=process.argv.slice(2),hillside=await readPlate(study);
const soil=await readPlate(join(out,'skyweir-road-soil.webp')),cell=soil.info.width/2;
// Carry the actual mountainside six tiles past each side and four above and below.
const scale=44,width=44*scale,height=26*scale;
const route=plans['shepherd-steps'].cartRoute+' Q21.3 14.4 24.7 16 Q29 17.5 34 18.8 Q37 20 40 19.8';
const stroke='<path d="M-8 -2.1 Q2 1.8 5.45 2.5 '+route.slice(route.indexOf('Q'))+'"/><path d="M6.85 10.6 Q5.3 10.4 4.6 9.8"/>';
const cut=await sharp(Buffer.from('<svg width="'+width+'" height="'+height+'" viewBox="-6 -4 44 26"><g fill="none" stroke="white" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round">'+stroke+'</g></svg>'))
    .blur(3).ensureAlpha().raw().toBuffer();
const pixels=Buffer.alloc(width*height*3);
const cover=(x:number,y:number)=>cut[4*(Math.max(0,Math.min(height-1,y))*width+Math.max(0,Math.min(width-1,x)))+3]/255;
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=i/scale-6,y=j/scale-4;
    const grit=.075*Math.sin(2.4*x+1.7*y)+.05*Math.cos(4.1*x-2.8*y)+.028*Math.sin(x*8+y*4);
    const row=j+Math.round(grit*scale),cov=cover(i,row),toe=cover(i,row-Math.round(.28*scale))*(1-cov);
    const offset=(j*width+i)*3,rockU=(i+.5)/width,rockV=(j+.5)/height;
    const stone=((j%cell)*soil.info.width+cell+i%cell)*3;
    for(let k=0;k<3;k++){
        const rough=color(hillside,rockU,rockV,k);
        const gritColor=soil.data[stone+k]*(k===0?1.12:k===1?1.02:.92);
        const packed=gritColor*.83+rough*.17;
        pixels[offset+k]=Math.min(255,rough*(1-cov)*(1-.35*toe)+packed*cov);
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:78,effort:6}).toFile(join(out,'shepherds-cut-benches.webp'));
