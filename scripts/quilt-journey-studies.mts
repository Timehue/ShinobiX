import sharp from 'sharp';
// Quilt small overlapping pieces of each original study on a torus. The identical
// opposite borders wrap naturally; stones and flowers never form mirrored pairs.
export async function quiltJourneyStudies(source:string,output:string,grade?:(material:number,channel:number,value:number)=>number){
    const {data,info}=await sharp(source).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const side=640,halfW=Math.floor(info.width/2),halfH=Math.floor(info.height/2);
    const atlas=Buffer.alloc(side*side*12);
    const random=(n:number)=>{const x=Math.sin(n*49.31+8.25)*15731.173;return x-Math.floor(x);};
    for(let m=0;m<4;m++){
        const color=new Float32Array(side*side*3),weights=new Float32Array(side*side);
        for(let row=0;row<4;row++)for(let col=0;col<4;col++){
            const n=row*4+col+1+m*17,extent=228;
            const left=Math.floor(random(n)*(halfW-extent-4))+2+(m%2)*halfW;
            const top=Math.floor(random(n+17)*(halfH-extent-4))+2+Math.floor(m/2)*halfH;
            for(let y=0;y<extent;y++)for(let x=0;x<extent;x++){
                const to=((row*160+y)%side)*side+(col*160+x)%side,from=((top+y)*info.width+left+x)*3;
                const weight=Math.min(1,(Math.min(x,y,extent-1-x,extent-1-y)+.5)/28);
                weights[to]+=weight;for(let c=0;c<3;c++)color[to*3+c]+=data[from+c]*weight;
            }
        }
        for(let y=0;y<side;y++)for(let x=0;x<side;x++){
            const t=y*side+x,i=((y+Math.floor(m/2)*side)*side*2+x+(m%2)*side)*3;
            for(let c=0;c<3;c++){
                const value=color[t*3+c]/weights[t];
                atlas[i+c]=Math.round(Math.max(0,Math.min(255,grade?grade(m,c,value):value)));
            }
        }
    }
    await sharp(atlas,{raw:{width:side*2,height:side*2,channels:3}}).resize(1024,1024)
        .webp({quality:68,alphaQuality:88}).toFile(output);
}
