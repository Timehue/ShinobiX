import sharp from 'sharp';

export function sample(knots:number[][],at:number){
    const i=knots.findIndex(([world])=>world>=at);
    if(i<1)return knots[i===0?0:knots.length-1][1];
    const [a,u]=knots[i-1],[b,v]=knots[i];
    return u+(v-u)*(at-a)/(b-a);
}
export const readPlate=(file:string)=>sharp(file).removeAlpha().raw().toBuffer({resolveWithObject:true});
export function color(plate:Awaited<ReturnType<typeof readPlate>>,u:number,v:number,k:number){
    const {data,info}=plate,x=Math.max(0,Math.min(1,u))*(info.width-1),y=Math.max(0,Math.min(1,v))*(info.height-1);
    const ix=Math.min(info.width-2,Math.floor(x)),iy=Math.min(info.height-2,Math.floor(y)),fx=x-ix,fy=y-iy;
    const n=(iy*info.width+ix)*3+k,row=3*info.width;
    return (data[n]*(1-fx)+data[n+3]*fx)*(1-fy)+(data[n+row]*(1-fx)+data[n+row+3]*fx)*fy;
}

export async function registerGallery(source:string,output:string,columns:number[][],rows:number[][],quality:number,
    backgroundRow?:(worldX:number,worldY:number,v:number)=>number,pixelsPerTile=64){
    const plate=await readPlate(source);
    const [left]=columns[0],[top]=rows[0];
    const across=columns.at(-1)![0]-left,down=rows.at(-1)![0]-top;
    const width=across*pixelsPerTile,height=Math.round(down*pixelsPerTile*.76),pixels=Buffer.alloc(width*height*3);
    const u=Array.from({length:width},(_,x)=>sample(columns,left+(x+.5)*across/width));
    for(let y=0;y<height;y++){
        const v=sample(rows,top+(y+.5)*down/height);
        for(let x=0;x<width;x++){
            const sy=backgroundRow?backgroundRow(left+(x+.5)*across/width,top+(y+.5)*down/height,v):v;
            for(let k=0;k<3;k++)pixels[(y*width+x)*3+k]=Math.round(color(plate,u[x],sy,k));
        }
    }
    await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality,effort:6,smartSubsample:true}).toFile(output);
}
