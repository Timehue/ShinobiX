import sharp from 'sharp';
import {color,readPlate,sample} from './project-journey-room.mts';

// Tie thresholds and the walking axis to rows in the painting. The alpha band
// is in world tiles so a large paved court does not dissolve across a whole street.
export async function fitCourtyard(source:string,destination:string,across:number,rows:number[][],feather:number,rise?:(x:number)=>number){
    const art=await readPlate(source),heightInTiles=rows.at(-1)![0]-rows[0][0];
    const width=Math.min(art.info.width,Math.round(across*96)),height=Math.round(width*heightInTiles/across);
    const pixels=Buffer.alloc(width*height*4);
    for(let j=0;j<height;j++){
        const y=(j+.5)/height*heightInTiles;
        const v=sample(rows,y+rows[0][0]);
        for(let i=0;i<width;i++){
            const u=(i+.5)/width,x=u*across;
            const border=Math.min(x,across-x,y,heightInTiles-y);
            const t=Math.min(1,Math.max(0,border/feather+.12*Math.sin(x*1.13+y*1.02)+.08*Math.cos(y*2.35-x*.5)));
            const k=(j*width+i)*4;
            // Keep both source borders fixed as the approach turns toward the pier.
            const falloff=Math.min(1,y/2.2,(heightInTiles-y)/2.2);
            const row=rise?sample(rows,y+rows[0][0]+rise(x)*falloff):v;
            for(let c=0;c<3;c++)pixels[k+c]=color(art,u,row,c);
            pixels[k+3]=Math.round(255*t*t*(3-2*t));
        }
    }
    await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:78,alphaQuality:92,effort:6}).toFile(destination);
}
