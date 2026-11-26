import { shoreGround } from './journey-shore-ground';
import type { JourneyArea } from '../../../../shared/first-pact-journey-world';

type Point=[number,number];
type Pattern=(frame:number)=>CanvasPattern;

function span(c:CanvasRenderingContext2D,rows:string[],wood:CanvasPattern,mail:boolean){
    const deck:Point[]=[];
    for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++)if(row[x]==='b')deck.push([x,y]);
    if(!deck.length)return;
    const left=(Math.min(...deck.map(p=>p[0]))+(mail?.68:0))*32,right=(1+Math.max(...deck.map(p=>p[0]))-(mail?.5:0))*32;
    const top=(Math.min(...deck.map(p=>p[1]))+(mail?.2:0))*32,bottom=(1+Math.max(...deck.map(p=>p[1]))-(mail?.2:0))*32;
    const w=right-left,h=bottom-top;
    c.fillStyle='#172c2ba6';c.fillRect(left+3,top+8,w,h);
    c.fillStyle='#443422';c.fillRect(left,top,w,h+5);
    c.save();c.translate(left,top);c.rotate(Math.PI/2);c.fillStyle=wood;c.fillRect(0,-w,h,w);c.restore();
    for(let x=left+2;x<right;x+=9){
        c.fillStyle='#372d2287';c.fillRect(x,top,1,h);
    }
    for(const y of [top+2,bottom-3]){
        c.fillStyle='#493b2c';c.fillRect(left,y,w,4);c.fillStyle='#b8a281';c.fillRect(left,y,w,1);
        for(let x=left+5;x<=right-3;x+=Math.max(1,(w-10)/Math.ceil(w/79))){
            c.fillStyle='#44372b';c.fillRect(x-3,y-5,6,9);
            c.fillStyle='#c0ab83';c.fillRect(x-3,y-5,6,3);
        }
    }
}

export function shoreTerrain(c:CanvasRenderingContext2D,area:JourneyArea,rows:string[],pattern:Pattern,restored:boolean){
    shoreGround(c,rows,pattern,area.id==='fry-pools');
    // Reeds grow out of the silt at the waterline, clear of landings and doors.
    for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++){
        if(row[x]!=='g'||(x*13+y*7)%4!==0||rows[y+1]?.[x]!=='~')continue;
        for(let k=0;k<6;k++){
            const px=x*32+9+k*2.7,py=(y+1)*32-4+Math.sin(k)*2;
            c.strokeStyle=k%2?'#6a693b':'#929255';c.lineWidth=1.3;c.beginPath();c.moveTo(px,py);
            c.quadraticCurveTo(px+2,py-7,px+(k-2)*2,py-10-k%3*2);c.stroke();
        }
    }
    for(const [y,row] of rows.entries())for(let x=0;x<row.length;x++){
        if(row[x]===':'){
            const px=x*32,py=y*32;c.fillStyle=pattern(12);c.fillRect(px,py,32,32);
            for(let k=0;k<3;k++){c.fillStyle='#574d3e';c.fillRect(px,py+k*11+8,32,3);c.fillStyle='#bcb294';c.fillRect(px,py+k*11+6,32,2);}
        }
    }
    if(area.id!=='fry-pools')span(c,rows,pattern(3),area.id==='letter-steps');
}

// Units are world tiles. The hatchery screen opens onto the headrace.
export function drawFingerlings(c:CanvasRenderingContext2D,restored:boolean,time:number){
    const cx=restored?20.8:12.7,cy=restored?7.3:6.7;
    c.save();
    for(const [i,[dx,dy]] of [[0,0],[.36,-.19],[.61,.13],[-.24,.31],[.17,.47],[.79,.42],[-.42,-.24]].entries()){
        const phase=time*.0012+i*1.9;
        c.save();c.translate(cx+dx+.065*Math.sin(phase),cy+dy+.045*Math.cos(phase));
        c.rotate((restored?-1.88:-.48)+.06*Math.sin(phase));
        c.fillStyle='#254e49ce';c.beginPath();c.ellipse(0,0,.13,.037,0,0,Math.PI*2);c.fill();
        c.beginPath();c.moveTo(-.086,0);c.lineTo(-.19,-.044);c.lineTo(-.16,.048);c.fill();
        c.fillStyle='#b3caafab';c.fillRect(.015,-.024,.061,.015);c.restore();
    }
    c.restore();
}
