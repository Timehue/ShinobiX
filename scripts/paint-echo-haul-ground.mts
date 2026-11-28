import sharp from 'sharp';
import {join} from 'node:path';
import {readPlate,color} from './project-journey-room.mts';
import {journeyArea} from '../shared/first-pact-journey-world';
import {roadWear} from './journey-road-paint.mts';
import {clamp} from './paint-journey-field-masks.mts';

const [pitFile,cliff,cart,tools,out]=process.argv.slice(2);
for(const [source,name,width] of [[cliff,'echo-chalk-bench',1040],[cart,'echo-haul-cart',322]] as const){
    await sharp(source).trim({threshold:18}).resize(width).webp({quality:85,alphaQuality:92}).toFile(join(out,name+'.webp'));
}
const meta=await sharp(tools).metadata(),cuts=[0,.304,.664,1],names=['echo-cut-blocks','echo-spoil','echo-gorse'];
for(let i=0;i<3;i++){
    const left=Math.round(meta.width*cuts[i]),right=Math.round(meta.width*cuts[i+1]);
    const {data,info}=await sharp(tools).extract({left,top:0,width:right-left,height:meta.height}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    // The contact sheet carries a translucent studio matte. Keep the opaque stone and foliage silhouettes.
    for(let k=3;k<data.length;k+=4)data[k]=Math.round(255*clamp((data[k]-195)/54));
    const cell=await sharp(data,{raw:info}).png().toBuffer();
    await sharp(cell).trim({threshold:25}).resize(i===1?236:195).webp({quality:82,alphaQuality:89}).toFile(join(out,names[i]+'.webp'));
}
// At 64 px per tile the cart ruts, chalk chips and flooded cut hold up at the closest field zoom.
const area=journeyArea('embervault-road')!,pit=await readPlate(pitFile),study=await readPlate(join(out,area.id+'-soil.webp'));
const side=study.info.width/2,left=28,top=26,pixelsPerTile=96,width=42*pixelsPerTile,height=Math.round(32*pixelsPerTile*.77),density=8;
const wear=roadWear(area,false,density),stride=area.width*density;
const rgba=Buffer.alloc(width*height*4),route=area.trails[0].tiles;
function sampleWear(x:number,y:number){
    const u=x*density-.5,v=y*density-.5,i=Math.floor(u),j=Math.floor(v),fx=u-i,fy=v-j,k=j*stride+i;
    return (wear[k]*(1-fx)+wear[k+1]*fx)*(1-fy)+(wear[k+stride]*(1-fx)+wear[k+stride+1]*fx)*fy;
}
// Project both wheel marks onto the same surveyed curve as the road.
function wheelDistance(x:number,y:number){
    let best=1e6,signed=99;
    for(let n=1;n<route.length;n++){
        const [ax,ay]=route[n-1],[bx,by]=route[n],dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
        const u=x-ax-.5,v=y-ay-.5,t=clamp((u*dx+v*dy)/(len*len));
        const ex=u-t*dx,ey=v-t*dy,sq=ex*ex+ey*ey;
        if(sq<best){best=sq;signed=(ey*dx-ex*dy)/len;}
    }return signed;
}
const distances=new Float32Array(42*32*density*density);
for(let y=0;y<32*density;y++)for(let x=0;x<42*density;x++)distances[y*42*density+x]=wheelDistance(left+(x+.5)/density,top+(y+.5)/density);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=left+(i+.5)/pixelsPerTile,y=top+(j+.5)*32/height,k=(j*width+i)*4;
    const wav=.25*Math.sin(x*1.58+y)+.13*Math.sin(y*4.7-x*2.3),d=sampleWear(x,y);
    const traffic=clamp(.95-d+wav+.47*Math.sin(x*.37-y*.22)),grain=(Math.sin(x*71.7+y*39.8)*41587)%1;
    const mark=distances[Math.floor((y-top)*density)*42*density+Math.floor((x-left)*density)]+.11*Math.sin(x*1.38+y*.67);
    const rut=Math.exp(-((Math.abs(mark)-.55)**2)/.022)*traffic*clamp(.51+.66*Math.sin(x*.23+y*.19));
    const u=(x-46)/22,v=(y-37)/14;
    const rim=clamp(Math.min(u,1-u)*10+wav*.4)*clamp(Math.min(v,1-v)*8+wav*.32)*(1-traffic);
    const outer=clamp(Math.min(x-left,left+42-x)*.54+wav*.32)*clamp(Math.min(y-top,top+32-y)*.55+wav*.35);
    const px=(i+127)%side,py=(j+267)%side,field=(py*study.info.width+px)*3;
    const sun=1+.045*Math.sin(x*.29+y*.15)-.027*Math.cos(y*.64-x*.43);
    for(let c=0;c<3;c++){
        const valley=study.data[field+c],road=study.data[field+side*3+c];
        const base=((valley+(road-valley)*traffic)*sun-19*rut+grain*2.3);
        rgba[k+c]=Math.round(Math.max(0,Math.min(255,rim?base+(color(pit,u,v,c)-base)*rim:base)));
    }
    rgba[k+3]=Math.round(255*outer);
}
await sharp(rgba,{raw:{width,height,channels:4}}).webp({quality:79,alphaQuality:91,effort:6}).toFile(join(out,'echo-haul-ground.webp'));
