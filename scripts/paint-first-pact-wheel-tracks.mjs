// Bake the shallow impressions into transparent ground details at the tile renderer's resolution.
// Run from the repository root after changing a cartRoute in the site plans.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const plans=JSON.parse(await readFile('shared/first-pact-site-tiles.json','utf8'));
const pixels=32;
function hash(x,y){
    const n=Math.imul(x+13,2654435761)^Math.imul(y+19,1597334677);
    return ((Math.imul(n^(n>>>16),2246822519)>>>0)/4294967296);
}
function grain(x,y){
    const i=Math.floor(x),j=Math.floor(y);
    let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);
    return (hash(i,j)*(1-u)+hash(i+1,j)*u)*(1-v)+(hash(i,j+1)*(1-u)+hash(i+1,j+1)*u)*v;
}
function sampleRoute(path){
    const tokens=path.match(/[MLQ]|-?[\d.]+/g),points=[];
    for(let i=0;i<tokens.length;){
        const cmd=tokens[i++],cx=Number(tokens[i++]),cy=Number(tokens[i++]);
        if(cmd==='M'||cmd==='L'){points.push([cx,cy]);continue;}
        const [ax,ay]=points.at(-1),bx=Number(tokens[i++]),by=Number(tokens[i++]);
        for(let step=1;step<=24;step++){
            const t=step/24,s=1-t;
            points.push([s*s*ax+2*s*t*cx+t*t*bx,s*s*ay+2*s*t*cy+t*t*by]);
        }
    }
    return points;
}
for(const [id,plan] of Object.entries(plans)){
    if(!plan.cartRoute)continue;
    const width=plan.rows[0].length*pixels,height=plan.rows.length*pixels;
    const nearest=new Float32Array(width*height).fill(Infinity);
    const offset=new Float32Array(nearest.length),station=new Float32Array(nearest.length);
    const points=sampleRoute(plan.cartRoute);
    let length=0;
    for(let i=1;i<points.length;i++){
        const [ax,ay]=points[i-1],[bx,by]=points[i],dx=bx-ax,dy=by-ay,span=Math.hypot(dx,dy);
        for(let y=Math.max(0,Math.floor((Math.min(ay,by)-.66)*pixels));y<Math.min(height,(Math.max(ay,by)+.66)*pixels);y++){
            for(let x=Math.max(0,Math.floor((Math.min(ax,bx)-.66)*pixels));x<Math.min(width,(Math.max(ax,bx)+.66)*pixels);x++){
                const xx=(x+.5)/pixels-ax,yy=(y+.5)/pixels-ay;
                const t=Math.max(0,Math.min(1,(xx*dx+yy*dy)/(span*span)));
                const d=Math.hypot(xx-dx*t,yy-dy*t),k=y*width+x;
                if(d>=nearest[k])continue;
                nearest[k]=d;offset[k]=(dx*yy-dy*xx)/span;station[k]=length+span*t;
            }
        }
        length+=span;
    }
    const rgba=Buffer.alloc(nearest.length*4);
    for(let k=0;k<nearest.length;k++){
        if(nearest[k]>.62)continue;
        const x=k%width,y=Math.floor(k/width),s=station[k],side=Math.sign(offset[k]);
        const loose=grain(x*.07,y*.07),fleck=hash(x,y);
        const depth=.06+.70*grain(s*1.2,side+17)+.24*fleck;
        const end=Math.min(1,s*2,(length-s)*3);
        const rut=Math.abs(offset[k])-.36+(loose-.5)*.10+(fleck-.5)*.038;
        const halfWidth=.065+.09*depth,cut=Math.exp(-((rut/halfWidth)**2));
        const lip=Math.exp(-(((rut-halfWidth)/.057)**2));
        const shadow=cut*depth*(.49+.27*fleck),light=lip*depth*(.30+.28*fleck),alpha=(shadow+light)*end;
        if(alpha<.024)continue;
        // Broken blue-grey snow along the lip, with grit exposed in the deeper patches.
        const mix=light/(shadow+light),dirt=loose>.55;
        const base=dirt?[94,82,69]:[82,91,96],snow=[234,238,236];
        for(let ch=0;ch<3;ch++)rgba[k*4+ch]=Math.round(base[ch]+mix*(snow[ch]-base[ch]));
        rgba[k*4+3]=Math.round(Math.min(1,alpha)*255);
    }
    const dest='shinobij.client/src/assets/first-pact/journey/'+id+'-tracks.webp';
    const result=await sharp(rgba,{raw:{width,height,channels:4}}).webp({lossless:true,effort:6}).toFile(dest);
    console.log(id,result.size);
}
