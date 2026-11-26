// Fit the original waterfront painting to the bellhouse's fixed walking grid.
// The control rows mark the back wall, keeper's terrace and two landings.
import sharp from 'sharp';
const [source, easternBank, destination]=process.argv.slice(2);
const {data,info}=await sharp(source).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
function interpolate(stops, value){
    const i=stops.findIndex(([at])=>at>=value);
    if(i<=0)return stops[i<0?stops.length-1:0][1];
    const [a,u]=stops[i-1],[b,v]=stops[i];
    return u+(v-u)*(value-a)/(b-a);
}
const width=1536,height=1024;
const rows=[[-4,0],[3,.285],[8.6,.405],[10,.49],[11.7,.577],[13,.66],[18,.855],[21,1]];
const pixels=Buffer.alloc(width*height*3);
const east=await sharp(easternBank).removeAlpha().resize(630,height,{fit:'fill'}).raw().toBuffer();
for(let y=0;y<height;y++){
    const ty=-4+25*y/(height-1), v=interpolate(rows,ty);
    const canal=.634+.077*v, far=Math.min(.975,.814+.19*v);
    const cols=[[-4,0],[2.9,.17],[6.6,.315],[8.3,.396],[10.7,.473],[14,canal],[18,far],[27,1]];
    for(let x=0;x<width;x++){
        const u=interpolate(cols,-4+31*x/(width-1)),sx=Math.min(info.width-1,u*(info.width-1)),sy=v*(info.height-1);
        const ix=Math.floor(sx),iy=Math.floor(sy),dx=sx-ix,dy=sy-iy;
        const i=(iy*info.width+ix)*3,j=(Math.min(info.height-1,iy+1)*info.width+ix)*3;
        const offset=ix+1<info.width?3:0;
        for(let c=0;c<3;c++)pixels[(y*width+x)*3+c]=Math.round(
            (data[i+c]*(1-dx)+data[i+c+offset]*dx)*(1-dy)+(data[j+c]*(1-dx)+data[j+c+offset]*dx)*dy);
        // Fit a second original street to the far quay. Crossfade only moving
        // water; the opposite wall and its paving keep their native proportions.
        const tx=-4+31*x/(width-1),mix=Math.max(0,Math.min(1,(tx-15.1)/1.1));
        if(mix){
            const shore=166+34*y/(height-1);
            const ex=Math.max(0,Math.min(629,Math.round(shore+(tx-18)*47)));
            for(let c=0;c<3;c++){
                const i=(y*width+x)*3+c;
                pixels[i]=Math.round((1-mix)*pixels[i]+mix*east[(y*630+ex)*3+c]);
            }
        }
    }
}
const fitted=await sharp(pixels,{raw:{width,height,channels:3}}).resize({width:1280}).webp({quality:40,effort:6}).toBuffer();
await sharp(fitted).resize({width:1250}).blur(.45).webp({quality:36,alphaQuality:33,effort:6}).toFile(destination);
