import type { WorldChunk, WorldRoad } from '../../../shared/continuous-world-space';
import { sceneryInView, sceneryLayer, type DistrictPainting, type Scenery, type DistrictArt } from './painted-districts';

type Rect = readonly [x: number, y: number, width: number, height: number];
export interface PaintedBorder {
    neighbor: number;
    /** World displacement to the other sector's origin at the time of painting. */
    neighborOffset: readonly [number, number];
    /** Cuts of one road painting, positioned in the owning sector's local cells. */
    slices: readonly {source: string; rect: Rect; gutter?: number}[];
    scenery?: readonly Scenery[];
}

function intersects([x,y,w,h]:Rect,left:number,top:number,right:number,bottom:number) {
    return x<right && x+w>left && y<bottom && y+h>top;
}

export function paintedBorder(chunk:WorldChunk,neighbor:WorldChunk,road:WorldRoad,plan:PaintedBorder,
    getArt: DistrictArt) {
    if(chunk.floor || neighbor.floor || neighbor.sector!==plan.neighbor ||
        neighbor.x-chunk.x!==plan.neighborOffset[0] || neighbor.y-chunk.y!==plan.neighborOffset[1]) return;
    if(!(road.a.sector===chunk.sector && road.b.sector===neighbor.sector ||
         road.b.sector===chunk.sector && road.a.sector===neighbor.sector)) return;
    const strips=plan.slices.map(s=>{
        const [x,y,w,h]=s.rect;
        const left=chunk.x+x, top=chunk.y+y;
        return {...s, rect:[left,top,w,h] as const, bounds:[left,top,left+w,top+h] as const};
    });
    const segments=road.points.slice(1).map((p,i)=>{
        const q=road.points[i]!;
        return [Math.min(q.x,p.x),Math.min(q.y,p.y),Math.max(q.x,p.x),Math.max(q.y,p.y)] as const;
    });
    const objects=sceneryLayer(chunk,plan.scenery??[],getArt);
    function blendAt(x:number,y:number) {
        if(!strips.some(s=>intersects(s.rect,x-.001,y-.001,x+.001,y+.001))) return 0;
        let distance=Infinity;
        for(const [l,t,r,b] of segments) {
            distance=Math.min(distance,Math.hypot(Math.max(l-x,0,x-r),Math.max(t-y,0,y-b)));
        }
        return Math.max(0,Math.min(1,(6-distance)/2));
    }
    function ground(ctx:CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number) {
        for(const slice of strips) {
            if(!intersects(slice.rect,left,top,right,bottom)) continue;
            const image=getArt(slice.source,slice.bounds);
            if(!image) continue;
            const [x,y,w,h]=slice.rect, g=slice.gutter??0;
            if (!g) { ctx.drawImage(image,x,y,w,h); continue; }
            // Allocate every destination pixel to exactly one cut, even at fractional zoom.
            // Its resampling filter can still read the master's pixels across that cut.
            const t=ctx.getTransform();
            const snapX=(u:number)=>(Math.round(t.a*u+t.e)-t.e)/t.a;
            const snapY=(v:number)=>(Math.round(t.d*v+t.f)-t.f)/t.d;
            const gx=w*g/(image.naturalWidth-2*g),gy=h*g/(image.naturalHeight-2*g);
            ctx.save(); ctx.beginPath();
            ctx.rect(snapX(x),snapY(y),snapX(x+w)-snapX(x),snapY(y+h)-snapY(y));
            ctx.clip(); ctx.drawImage(image,x-gx,y-gy,w+2*gx,h+2*gy); ctx.restore();
        }
    }
    function leadingGround(left:number,top:number,right:number,bottom:number,request:(url:string)=>boolean) {
        for (const strip of strips) {
            if (intersects(strip.rect,left,top,right,bottom) && !request(strip.source)) return false;
        }
        return true;
    }
    return {ground,objects,blendAt,leadingGround,owner:chunk.sector,groundBounds:strips.map(s=>s.bounds),
        contains:(x:number,y:number)=>blendAt(x,y)>.2,neighbor:neighbor.sector};
}

/** The arrival camera is local to its destination, which can be either end of a border. */
export function visibleBorderArt(sector:number,view:readonly [number,number,number,number],
    districts:readonly DistrictPainting[],heartwood:number) {
    const urls=new Set<string>();
    for(const owner of districts) for(const border of owner.borders??[]) {
        if(sector!==owner.sector && sector!==border.neighbor) continue;
        if(border.neighbor!==heartwood && !districts.some(d=>d.sector===border.neighbor)) continue;
        const dx=sector===owner.sector?0:border.neighborOffset[0],dy=sector===owner.sector?0:border.neighborOffset[1];
        const bounds=[view[0]+dx,view[1]+dy,view[2]+dx,view[3]+dy] as const;
        for(const slice of border.slices) if(intersects(slice.rect,...bounds)) urls.add(slice.source);
        for(const piece of border.scenery??[]) if(sceneryInView(piece,...bounds)) urls.add(piece.source);
    }
    return [...urls];
}
