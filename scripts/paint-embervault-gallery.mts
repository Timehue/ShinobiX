import sharp from 'sharp';

// Register each landing and wall to the server's walk grid before encoding.
// The normalized source coordinates refer to the original quarry painting.
const [source,foreground,output]=process.argv.slice(2);
const columns=[[-3,0],[1,.117],[3,.205],[8.5,.477],[15.8,.818],[21,1]];
const rows=[[-4,0],[1,.338],[4.7,.413],[8.8,.475],[10.1,.537],[11.92,.613],[13.12,.671],[16.8,.855],[18,.903],[21,1]];
function sample(knots:number[][],at:number){
    const i=knots.findIndex(([world])=>world>=at);
    if(i<1)return knots[i===0?0:knots.length-1][1];
    const [a,u]=knots[i-1],[b,v]=knots[i];
    return u+(v-u)*(at-a)/(b-a);
}
const readPlate=(file:string)=>sharp(file).removeAlpha().raw().toBuffer({resolveWithObject:true});
const [gallery,apron]=await Promise.all([readPlate(source),readPlate(foreground)]);
function color(plate:typeof gallery,u:number,v:number,k:number){
    const {data,info}=plate,x=Math.max(0,Math.min(1,u))*(info.width-1),y=Math.max(0,Math.min(1,v))*(info.height-1);
    const ix=Math.min(info.width-2,Math.floor(x)),iy=Math.min(info.height-2,Math.floor(y)),fx=x-ix,fy=y-iy;
    const n=(iy*info.width+ix)*3+k,row=3*info.width;
    return (data[n]*(1-fx)+data[n+3]*fx)*(1-fy)+(data[n+row]*(1-fx)+data[n+row+3]*fx)*fy;
}
const w=24*64,h=Math.round(w*25*.76/24),rgb=Buffer.alloc(w*h*3);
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
await sharp(rgb,{raw:{width:w,height:h,channels:3}}).webp({quality:73,effort:6,smartSubsample:true}).toFile(output);
