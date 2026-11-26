// Fit the original waterfront painting to the bellhouse's fixed walking grid.
// The control rows mark the back wall, keeper's terrace and two landings.
import sharp from 'sharp';
const [source, destination]=process.argv.slice(2);
const {data,info}=await sharp(source).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
function interpolate(stops, value){
    const i=stops.findIndex(([at])=>at>=value);
    if(i<=0)return stops[i<0?stops.length-1:0][1];
    const [a,u]=stops[i-1],[b,v]=stops[i];
    return u+(v-u)*(value-a)/(b-a);
}
const width=1640,height=900;
const rows=[[-8,0],[-1,.155],[3,.435],[8.9,.727],[10.2,.815],[17.9,.875],[25,1]];
const pixels=Buffer.alloc(width*height*3);
for(let y=0;y<height;y++){
    const ty=-8+33*y/(height-1), v=interpolate(rows,ty);
    const canal=.674+.096*v*v, far=canal+.153;
    const cols=[[-13,0],[2.9,.204-.043*v],[8,.333],[11,.516],[13.6,canal-.025],[14,canal],[18,far],[32,1]];
    for(let x=0;x<width;x++){
        const u=interpolate(cols,-13+45*x/(width-1)),sx=Math.min(info.width-1,u*(info.width-1)),sy=v*(info.height-1);
        const ix=Math.floor(sx),iy=Math.floor(sy),dx=sx-ix,dy=sy-iy;
        const i=(iy*info.width+ix)*3,j=(Math.min(info.height-1,iy+1)*info.width+ix)*3;
        const offset=ix+1<info.width?3:0;
        for(let c=0;c<3;c++)pixels[(y*width+x)*3+c]=Math.round(
            (data[i+c]*(1-dx)+data[i+c+offset]*dx)*(1-dy)+(data[j+c]*(1-dx)+data[j+c+offset]*dx)*dy);
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).avif({quality:44,effort:5}).toFile(destination);
