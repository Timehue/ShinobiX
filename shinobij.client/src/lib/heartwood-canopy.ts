import type { WorldChunk } from '../../../shared/continuous-world-space';
import { heartwoodForestMargin } from './heartwood-forest';
import { heartwoodBoughs } from './heartwood-trial-assets';

type Clearance = { x:number; y:number; radius:number };
type Spray = { x:number; y:number; span:number; shape:number; aspect:number };

const start = -12;
const extent = 36;
const pixelsPerCell = 48;
const slot = 192;

function seed(x:number,y:number) {
    const n = Math.sin(x*127.1 + y*311.7)*43758.5453;
    return n-Math.floor(n);
}

/** Interior boughs knit the individual edge cedars together. Their painted
 * needle sprays and transparent gaps form the outline of the entire wood. */
export function heartwoodCanopy(chunk: WorldChunk, closed:(x:number,y:number)=>boolean,
    clearings: readonly Clearance[], noise:(x:number,y:number)=>number, roadDistance:(x:number,y:number)=>number,
    getArt: (url:string)=>HTMLImageElement|undefined) {
    const key=(x:number,y:number)=>(x-start)*64+y-start;
    function thickWood(x:number,y:number) {
        if(!closed(x+.5,y+.5)) return false;
        let count=0;
        for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++) {
            if(closed(x+i+.5,y+j+.5)) count++;
        }
        return count>=3;
    }
    function inClearing(x:number,y:number,span:number) {
        // The south opening narrows toward the back of the stand. Keep the
        // shrine door, lanterns and watchhouse approach visible from the court.
        if(y>9.2 && y<12.52 && Math.abs(x-4.5)<1.38-.37*Math.max(0,y-11.1)) return true;
        if(x>7.85 && x<12 && y>7.42 && y<10.34) return true;
        return clearings.some(site=>Math.hypot(site.x-x,site.y-y)<site.radius+span*.10);
    }
    function compose(art:HTMLImageElement) {
        const wood=new Map<number,{x:number;y:number}>();
        for(let y=start+1;y<start+extent-1;y++) for(let x=start+1;x<start+extent-1;x++) {
            if(thickWood(x,y)) wood.set(key(x,y),{x,y});
        }
        const sprays:Spray[]=[];
        for(const [index,first] of wood) {
            const group=[first];
            wood.delete(index);
            for(let k=0;k<group.length;k++) {
                const {x,y}=group[k];
                for(const [i,j] of [[1,0],[-1,0],[0,1],[0,-1]]) {
                    const next=key(x+i,y+j), cell=wood.get(next);
                    if(cell) {wood.delete(next);group.push(cell);}
                }
            }
            if(group.length<2) continue;
            for(const {x,y} of group) {
                // Rotate the offsets across the cell, interleaving two
                // differently proportioned sprays with the neighbouring pair.
                const turn=seed(x+4,y-7)*Math.PI*2;
                for(let k=0;k<2;k++) {
                    const angle=turn+k*Math.PI, spread=.27+.12*seed(x+k,y+4);
                    const cx=x+.50+Math.cos(angle)*spread;
                    const southern = x>=-1 && x<=12 && (y===11 || y===12);
                    const cy=y+.1+Math.sin(angle)*spread + (southern ? .23-.53*noise(x*.52+7,y*.65) : -.38);
                    const margin=heartwoodForestMargin(cx,cy,noise);
                    const span=(1.97+1.47*noise(cx*.57,cy*.38)+.88*seed(x+k+81,y*3+57))*(1-.62*margin);
                    // The young perimeter has visible rooted stems and gaps
                    // between boughs. The cart road remains clear below them.
                    if(margin && ((!closed(cx,cy) && margin>.45) ||
                        roadDistance(cx,cy)<.69+span*.25 ||
                        (k===1 && seed(x-16,y*2+53)<margin*.72))) continue;
                    if(inClearing(cx,cy,span)) continue;
                    const aspect=.70+.30*seed(x*2+49,y*4-k);
                    // The northern pilgrim path bends east of the sacred cedar.
                    // Edge branches can frame it, but must not lie under a walker.
                    if(cy>-1 && cy<3.7 && cx>3 && cx<7 &&
                        cx+span*.48>4.72+.30*Math.max(0,cy)) continue;
                    // The entry has a clear patch of ground behind its beam.
                    // Keep the cedar shoulders standing to either side.
                    if(cx+span*.47>3.42 && cx-span*.47<6.58 &&
                        cy+span*aspect*.50>3.79 && cy-span*aspect*.50<4.52) continue;
                    sprays.push({x:cx,y:cy,span,shape:Math.floor(seed(x*3+k,y+9)*6),aspect});
                }
            }
        }
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=extent*pixelsPerCell;
        const ctx=canvas.getContext('2d')!;
        ctx.scale(pixelsPerCell,pixelsPerCell);
        ctx.translate(-start,-start);
        sprays.sort((a,b)=>a.y-b.y || a.x-b.x);
        for(const {x,y,span,shape,aspect} of sprays) {
            const height=span*aspect;
            ctx.drawImage(art,(shape%3)*slot,Math.floor(shape/3)*slot,slot,slot,
                x-span*.5,y-height*.5,span,height);
        }
        return canvas;
    }
    let surface:HTMLCanvasElement|undefined;
    return (ctx:CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number)=>{
        const x=chunk.x+start,y=chunk.y+start;
        if(right<x||left>x+extent||bottom<y||top>y+extent) return;
        const art=getArt(heartwoodBoughs);
        if(!art) return;
        surface ??= compose(art);
        ctx.drawImage(surface,x,y,extent,extent);
    };
}
