// The shipped plate is separated into native-resolution paint and soft coverage masks.
import sharp from 'sharp';
import { join } from 'node:path';
import { journeyArea } from '../shared/first-pact-journey-world';
import { landscape } from '../shinobij.client/src/screens/first-pact/journey-landscape';

const [source,output]=process.argv.slice(2);
const area=journeyArea('floodbell-road')!;
// Quilt small overlapping pieces of each original study on a torus. The identical
// opposite borders wrap naturally; stones and flowers never form mirrored pairs.
if(source!=='--masks-only'){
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
            for(let c=0;c<3;c++)atlas[i+c]=Math.round(color[t*3+c]/weights[t]);
        }
    }
    await sharp(atlas,{raw:{width:side*2,height:side*2,channels:3}}).resize(1024,1024)
        .webp({quality:68,alphaQuality:88}).toFile(join(output,'slipway-studies.webp'));
}
const pixels=8,width=area.width*pixels,height=area.height*pixels;
for(const won of [false,true]){
    const material=landscape(area,won).material;
    // Round bends before rasterizing. Limit the setback so the painted track
    // always passes through a turn in the existing walking corridor.
    const distance=new Float32Array(width*height).fill(99);
    for(const trail of area.trails){
        if(trail.seal!==undefined&&!won)continue;
        let points=trail.tiles.map(([x,y])=>[x+.5,y+.5]);
        for(let pass=0;pass<2;pass++){
            const next=[points[0]];
            for(let k=0;k<points.length-1;k++){
                const a=points[k],b=points[k+1],dx=b[0]-a[0],dy=b[1]-a[1],cut=Math.min(.25,2.5/(Math.hypot(dx,dy)||1));
                next.push([a[0]+dx*cut,a[1]+dy*cut],[b[0]-dx*cut,b[1]-dy*cut]);
            }
            next.push(points.at(-1)!);points=next;
        }
        for(let i=1;i<points.length;i++){
            const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
            for(let k=0;k<=Math.ceil(length*pixels);k++){
                const t=k/(Math.ceil(length*pixels)||1),u=a[0]+dx*t,v=a[1]+dy*t;
                const bend=Math.min(1.41,trail.radius*.69)*(Math.sin(u*.24+v*.23)+.25*Math.cos(u*.87-v*.57));
                const cx=(u-dy/(length||1)*bend)*pixels,cy=(v+dx/(length||1)*bend)*pixels;
                const radius=(trail.radius>=2?1.30:.86)+.33*Math.cos(u*.32+v*.19)+.12*Math.sin(u*.62-v*.21);
                for(let y=Math.max(0,Math.floor(cy-17));y<Math.min(height,cy+18);y++)for(let x=Math.max(0,Math.floor(cx-17));x<Math.min(width,cx+18);x++){
                    const j=y*width+x;distance[j]=Math.min(distance[j],Math.hypot(x-cx,y-cy)/pixels-radius);
                }
            }
        }
    }
    // The bridge deck follows the lone crossing at row 32. Both footfalls and
    // the painted centerline meet at world y=32.92. Keep the east turn on land.
    const landings=[[50,32.5],[54,32.85],[57,32.92],[70.4,32.92],[71.3,33.05],
        [72.1,33.48],[72.68,34.16],[72.96,35.12],[73.02,36.6],[72.65,38.7],[72.5,41]];
    for(let y=26*pixels;y<41*pixels;y++)for(let x=50*pixels;x<78*pixels;x++){
        const u=x/pixels,v=y/pixels,blend=Math.min(1,(u-50)/3,(41-v)/2);
        let nearest=99;
        for(let i=1;i<landings.length;i++){
            const [ax,ay]=landings[i-1],[bx,by]=landings[i],dx=bx-ax,dy=by-ay;
            const along=Math.min(1,Math.max(0,((u-ax)*dx+(v-ay)*dy)/(dx*dx+dy*dy)));
            nearest=Math.min(nearest,Math.hypot(u-ax-along*dx,v-ay-along*dy));
        }
        const radius=.73+.28*Math.min(1,Math.max(0,57-u,u-71)/4);
        const index=y*width+x;distance[index]+=(nearest-radius-distance[index])*blend;
    }
    const weights=Buffer.alloc(area.width*area.height*3);
    material.forEach((kind,i)=>{
        weights[i*3]=kind==='path'?255:0;
        weights[i*3+1]=kind==='bank'?255:0;
        weights[i*3+2]=kind==='water'?255:0;
    });
    const soft=await sharp(weights,{raw:{width:area.width,height:area.height,channels:3}})
        .resize(width,height,{kernel:'cubic',fit:'fill'}).blur(pixels*.48).raw().toBuffer();
    const rgb=Buffer.alloc(soft.length),face=Buffer.alloc(width*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const u=x/pixels,v=y/pixels,i=(y*width+x)*3;
        const xx=Math.max(0,Math.min(width-1,Math.round(x+pixels*(.64*Math.sin(v*.37+u*.15)+.2*Math.cos(v*1.1)))));
        const yy=Math.max(0,Math.min(height-1,Math.round(y+pixels*(.7*Math.sin(u*.32+v*.11)+.16*Math.sin(u*1.25)))));
        const j=(yy*width+xx)*3,water=soft[j+2]/255;
        rgb[i]=Math.max(0,Math.min(255,200-distance[y*width+x]*215));
        const above=(Math.max(0,yy-pixels)*width+Math.max(0,xx-3))*3;
        face[i/3]=Math.min(255,Math.max(0,(water-soft[above+2]/255)*440));

        rgb[i+1]=Math.min(255,(145+soft[j+1]*.25)*Math.sin(Math.PI*water));
        rgb[i+2]=Math.max(0,Math.min(255,(water-.49)*850));
    }
    if(!won){
        // A tiny immediate overview covers the viewport while detailed pages arrive.
        const preview=Buffer.alloc(width*height*3),tones=[[119,120,67],[157,128,90],[99,101,65],[58,98,96],[77,72,49]];
        for(let i=0;i<width*height;i++)for(let c=0;c<3;c++){
            let v=tones[0][c];
            for(const k of [2,1,3,4])v+=((tones[k][c]-v)*(k===4?face[i]:rgb[i*3+k-1]))/255;
            preview[i*3+c]=v;
        }
        await sharp(preview,{raw:{width,height,channels:3}}).resize(480,288).webp({quality:52}).toFile(join(output,'slipway-overview.webp'));
    }
    const region=won?{left:130*pixels,top:19*pixels,width:17*pixels,height:32*pixels}:{left:0,top:0,width,height};
    const packed=Buffer.alloc(region.width*region.height*4*4);
    for(let y=0;y<region.height;y++)for(let x=0;x<region.width;x++){
        const pixel=(region.top+y)*width+region.left+x,offset=y*region.width+x;
        for(let layer=0;layer<4;layer++){
            const j=(layer*region.width*region.height+offset)*4;
            const coverage=layer===3?face[pixel]:rgb[pixel*3+layer];
            packed[j+3]=Math.round(Math.round(coverage*63/255)*255/63);
        }
    }
    await sharp(packed,{raw:{width:region.width,height:region.height*4,channels:4}})
        .webp({lossless:true,effort:6}).toFile(join(output,won?'slipway-headland.webp':'slipway-meadow.webp'));
}
