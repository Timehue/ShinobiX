import sharp from 'sharp';
import {WICK_HOLLOW_ROWS,WICK_LAMPS,hollowTile} from '../shared/wick-hollow';
import {readPlate,color} from './project-journey-room.mts';
import {clamp} from './paint-journey-field-masks.mts';

const [study,master]=process.argv.slice(2),stone=await readPlate(study);
const pad=3,across=39+pad*2,down=WICK_HOLLOW_ROWS.length+pad*2,scale=62;
const width=across*scale,height=down*scale,mat=Buffer.alloc(across*down*3);
for(let j=0;j<down;j++)for(let i=0;i<across;i++){
    const t=hollowTile(i-pad,j-pad),k=(j*across+i)*3;
    mat[k]=t===' '?0:255;mat[k+1]='~o'.includes(t)?255:0;mat[k+2]=t===':'?255:0;
}
const mask=await sharp(mat,{raw:{width:across,height:down,channels:3}}).resize(width,height,{fit:'fill',kernel:'cubic'}).blur(scale*.16).raw().toBuffer();
function channel(x:number,y:number,k:number){
    const i=Math.min(width-1,Math.max(0,Math.floor((x+pad)*scale)));
    const j=Math.min(height-1,Math.max(0,Math.floor((y+pad)*scale)));
    return mask[(j*width+i)*3+k]/255;
}
const mirror=(v:number)=>Math.abs(((v%2+2)%2)-1);
const lights=[...WICK_LAMPS.map(([x,y])=>[x+.5,y+.45,3.1,1]),[1.5,15.2,3.5,.7],[22.5,32.5,2.2,.8]];
const pixels=Buffer.alloc(width*height*3);
// Measure the visible height above each north wall's footing, including narrow
// partitions. A wall ends at the next passage even when two tunnels run close.
const wallDepth=new Float32Array(width*height);
for(let i=0;i<width;i++){
    let dy=8;
    for(let j=height-1;j>=0;j--){
        dy=mask[(j*width+i)*3]>125?0:dy+1/scale;
        wallDepth[j*width+i]=dy;
    }
}
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=(i+.5)/scale-pad,y=(j+.5)/scale-pad;
    const wiggle=.16*Math.sin(x*1.6+y*1.15)+.08*Math.cos(x*4.3-y*3.2)+.032*Math.sin(x*11-y*7);
    const shift=.12*Math.cos(x*1.3-y*1.7)+.05*Math.sin(y*5+x*2);
    const floor=clamp((channel(x+shift,y+wiggle,0)-.42)*6),water=clamp((channel(x+shift,y+wiggle,1)-.39)*4.3);
    const sx=Math.max(0,Math.min(width-1,i+Math.round(shift*scale))),sy=Math.max(0,Math.min(height-1,j+Math.round(wiggle*scale)));
    const z=wallDepth[sy*width+sx],wallHeight=2.25+.43*Math.sin(x*.64+y*.13)+.20*Math.cos(x*1.8-y*.36);
    const wall=(1-floor)*clamp((wallHeight-z)*8),cap=1-floor-wall;
    const cx=Math.floor(x),cy=Math.floor(y),t=hollowTile(cx,cy);
    const steps=channel(x,y,2),riser=steps>.52?((y+wiggle*.14)*3.2%1+1)%1:0;
    const rx=x-cx-.5-.055*Math.sin(cy*2.7),ry=y-cy-.55-.039*Math.sin(cx*2.1);
    const oval=(rx/.475)**2+(ry/.345)**2+.13*Math.sin(rx*9+ry*7+cx);
    const rock=t==='o'?clamp((1-oval)*8):0;
    let glow=0;
    for(const [lx,ly,r,strength] of lights)glow+=strength*Math.exp(-((x-lx)**2+(y-ly)**2)/r**2);
    const sky=.68*Math.exp(-((x-30.5)**2+(y-6.5)**2)/17)+.34*Math.exp(-((x-19)**2+(y-28)**2)/32);
    const fU=mirror(x*.116+y*.026+.11*Math.cos(y*.52)),fV=mirror(y*.133-x*.048);
    const wU=mirror(x*.164+.052*Math.sin(x*1.7)+y*.028),wV=clamp(1-z/wallHeight);
    const rU=mirror(x*.14+y*.059+.09*Math.sin(y*.51)),rV=mirror(y*.133-x*.034);
    const pU=mirror(x*.119+y*.084),pV=mirror(y*.139-x*.049);
    const rim=clamp(1-Math.abs(z-wallHeight)*5);
    const wallShadow=(1-channel(x+.18,y-.58,0))*.24;
    const inner=channel(x+.58,y,0)*channel(x-.62,y,0)*channel(x,y-.80,0);
    const ambient=.84+.115*Math.sin(x*.32-y*.43)-wallShadow;
    const wetLip=clamp((.87-channel(x+shift,y+wiggle,1))*1.22)*water;
    for(let c=0;c<3;c++){
        const tex=(q:number,u:number,v:number)=>color(stone,(q%2+.008+.984*u)*.5,(Math.floor(q/2)+.008+.984*v)*.5,c);
        const light=[.63,.35,.105][c]*glow+[.21,.29,.38][c]*sky;
        const bed=(tex(0,fU,fV)*(1-.14*inner)+[133,122,104][c]*.14*inner)*(ambient+light)*(riser>.77?.6:riser>.70?1.21:1);
        const pool=tex(3,pU,pV)*(.74+light*.76)+wetLip*[21,29,24][c];
        const stepping=tex(2,mirror(x*.25),mirror(y*.34))*(.91+light)*(ry>.18?.59:1.1);
        const face=tex(1,wU,wV)*(.60+.16*wV+light+.10*rim);
        const crown=tex(2,rU,rV)*(.37+.12*Math.sin(x*.52+y*.27)+light*.49+.22*rim);
        pixels[(j*width+i)*3+c]=Math.min(255,crown*cap+face*wall+((bed*(1-water)+pool*water)*(1-rock)+stepping*rock)*floor);
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:83,effort:6}).toFile(master);
