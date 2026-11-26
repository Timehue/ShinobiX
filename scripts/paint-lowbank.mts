// Bake Lowbank's continuous terrain from the same streets and thresholds used by movement.
// Pass the original waterfront painting and the transparent two-building sheet as arguments.
import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea} from '../shared/first-pact-journey-world';

const area=journeyArea('floodbell-town')!;
const [waterfront,frontages]=process.argv.slice(2);
const out='shinobij.client/src/assets/first-pact/journey';
const density=8,width=area.width*density,height=area.height*density;
const wear=new Float32Array(width*height).fill(-4);
const clamp=(v:number)=>Math.min(1,Math.max(0,v));
const ease=(v:number)=>{const t=clamp(v);return t*t*(3-2*t);};
const pins=area.sites.map(s=>s.tile);
// Short dirt aprons continue the village paths out from the two working thresholds.
const aprons=[{radius:0,tiles:[[47,50.7],[47.3,52],[48,54]]},{radius:0,tiles:[[62.7,50],[63,52],[64,54]]}];
for(const street of [...area.trails,...aprons]){
    let points=street.tiles.map(([x,y])=>[x+.5,y+.5]);
    for(let pass=0;pass<2;pass++){
        const next=[points[0]];
        for(let i=1;i<points.length;i++){
            const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.min(.25,2/(Math.hypot(dx,dy)||1));
            next.push([a[0]+dx*t,a[1]+dy*t],[b[0]-dx*t,b[1]-dy*t]);
        }
        next.push(points.at(-1)!);points=next;
    }
    for(let i=1;i<points.length;i++){
        const [ax,ay]=points[i-1],[bx,by]=points[i],dx=bx-ax,dy=by-ay,span=Math.hypot(dx,dy);
        const steps=Math.max(1,Math.ceil(span*density));
        for(let k=0;k<=steps;k++){
            const t=k/steps,x=ax+dx*t,y=ay+dy*t;
            const near=Math.min(...pins.map(([px,py])=>Math.hypot(px+.5-x,py+.5-y)));
            const drift=ease(near/5)*(.9*Math.sin(x*.19+y*.23)+.36*Math.cos(x*.41-y*.31));
            const cx=x-dy/(span||1)*drift,cy=y+dx/(span||1)*drift;
            const r=(street.radius>=2?1.52:1.02)+.30*Math.cos(x*.32-y*.16)+.20*Math.sin(x*.10+y*.37);
            for(let v=Math.max(0,Math.floor((cy-r-1)*density));v<Math.min(height,(cy+r+1)*density);v++)
                for(let u=Math.max(0,Math.floor((cx-r-1)*density));u<Math.min(width,(cx+r+1)*density);u++){
                    const idx=v*width+u;wear[idx]=Math.max(wear[idx],r-Math.hypot((u+.5)/density-cx,(v+.5)/density-cy));
                }
        }
    }
}
const packed=Buffer.alloc(width*height*16),preview=Buffer.alloc(width*height*3);
const swatches=[[117,117,72],[165,135,94],[128,123,84],[58,99,96],[68,65,49]];
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(x+.5)/density,v=(y+.5)/density,i=y*width+x;
    // The beach opens west of the market, then curls around the ferry headland.
    const rim=58.2+2.1*Math.sin(u*.127-.7)+1.29*Math.cos(u*.31)+.36*Math.sin(u*.88);
    const edge=v-rim-.13*Math.sin(u*2.37+v);
    const dirt=ease((wear[i]+.74)/1.24);
    const stone=ease((edge+1.85)/1.3)*(1-ease((edge-1.05)/1.10));
    const water=ease((edge-.36)/1.36);
    const face=ease((edge+.05)/.48)*(1-ease((edge-.51)/.86))*(.64+.17*Math.sin(u*.52));
    const masks=[dirt,stone,water,face];
    for(let j=0;j<4;j++)packed[(j*width*height+i)*4+3]=Math.round(Math.round(clamp(masks[j])*63)*255/63);
    for(let c=0;c<3;c++){
        let color=swatches[0][c];
        for(const j of [1,0,2,3])color+=(swatches[j+1][c]-color)*masks[j];
        preview[3*i+c]=color;
    }
}
await sharp(packed,{raw:{width,height:height*4,channels:4}}).webp({lossless:true,effort:6}).toFile(join(out,'lowbank-groundmask.webp'));
await sharp(preview,{raw:{width,height,channels:3}}).resize(336,240).webp({quality:55}).toFile(join(out,'lowbank-overview.webp'));

// Register the three painted landing heads to their walkable endpoints. Fade only the
// outer ground margin; the stone face and the two timber gangways keep crisp edges.
const {data,info}=await sharp(waterfront).removeAlpha().raw().toBuffer({resolveWithObject:true});
const interpolate=(v:number,knots:number[][])=>{
    let i=1;while(i<knots.length-1&&v>knots[i][0])i++;
    const [a,x]=knots[i-1],[b,y]=knots[i];return x+(y-x)*(v-a)/(b-a);
};
const xKnots=[[32,0],[45,416],[62.7,977],[67,1131],[70,1241],[78,1485],[83,1686],[91,1949]];
const yKnots=[[43,0],[52,249],[54.2,314],[56,362],[60.93,502],[64.95,620],[71,807]];
const dw=1770,dh=680,rgba=Buffer.alloc(dw*dh*4);
for(let y=0;y<dh;y++)for(let x=0;x<dw;x++){
    const u=32+(x+.5)*59/dw,v=43+(y+.5)*28/dh;
    const sx=Math.min(info.width-1,interpolate(u,xKnots)*info.width/1949),sy=Math.min(info.height-1,interpolate(v,yKnots)*info.height/807);
    const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;
    const start=(iy*info.width+ix)*3,row=iy<info.height-1?3*info.width:0,col=ix<info.width-1?3:0;
    const off=(y*dw+x)*4;
    for(let c=0;c<3;c++)rgba[off+c]=Math.round((data[start+c]*(1-fx)+data[start+col+c]*fx)*(1-fy)+(data[start+row+c]*(1-fx)+data[start+row+col+c]*fx)*fy);
    const hem=.6*Math.sin(u*.51)+.31*Math.cos(v*.61+u*.28);
    // Open the top of the quay painting only where a worn approach joins it.
    // Let the dirt feather into the quay stones before reaching the river face.
    const street=wear[Math.floor(v*density)*width+Math.floor(u*density)];
    const junction=ease((street+.45)/1.18)*(1-ease((v-52.2)/2.3));
    rgba[off+3]=Math.round(255*(1-junction)*ease((u-32+hem)/6)*ease((91-u+hem)/5)*ease((v-45+hem)/5.8)*ease((71-v+hem)/4));
}
await sharp(rgba,{raw:{width:dw,height:dh,channels:4}}).webp({quality:82,alphaQuality:91}).toFile(join(out,'lowbank-quay.webp'));
// Offshore water is quilted out of the same estuary painting. The tide keeps
// its hue, brush scale and light direction as the camera clears the pier.
const side=384,tide=Buffer.alloc(side*side*3),weights=new Float32Array(side*side),colors=new Float32Array(side*side*3);
for(let j=0;j<4;j++)for(let k=0;k<4;k++){
    const seed=j*4+k,sx=Math.floor((.04+((seed*7)%13)*.028)*info.width),sy=Math.floor(info.height*.827+(seed%4)*3);
    for(let y=0;y<128;y++)for(let x=0;x<128;x++){
        const a=((j*96+y)%side)*side+(k*96+x)%side,b=(Math.min(info.height-1,sy+y)*info.width+sx+x)*3;
        const weight=Math.min(1,(Math.min(x,y,127-x,127-y)+.5)/16);weights[a]+=weight;
        for(let c=0;c<3;c++)colors[3*a+c]+=data[b+c]*weight;
    }
}
for(let i=0;i<side*side;i++)for(let c=0;c<3;c++)tide[3*i+c]=Math.round(colors[3*i+c]/weights[i]);
await sharp(tide,{raw:{width:side,height:side,channels:3}}).webp({quality:79}).toFile(join(out,'lowbank-tide.webp'));
const meta=await sharp(frontages).metadata();
for(const [id,left,right] of [['lowbank-weigh-house',0,.461],['lowbank-rope-loft',.463,1]] as const){
    const start=Math.floor(meta.width!*left),end=Math.floor(meta.width!*right);
    await sharp(frontages).extract({left:start,top:0,width:end-start,height:meta.height!}).resize({width:id==='lowbank-rope-loft'?540:400}).webp({quality:82,alphaQuality:91}).toFile(join(out,id+'.webp'));
}
