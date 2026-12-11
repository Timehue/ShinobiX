import type { WorldChunk, WorldRoad } from '../../../shared/continuous-world-space';
import type { WorldTerrain } from '../../../shared/world-frontier';
import { heartwoodPropAnchors } from './heartwood-prop-anchors';
import { heartwoodKit } from './heartwood-trial-assets';
import { sectorFloorLayout } from './sector-floor-layout';

const grove = '/sector-map/blossom-grove/';
export const blossomMeadowDetail = grove+'keeper-meadow.avif?v=53d57dea';
export const blossomRoadSlices = [
    { source: grove+'east-bank.avif?v=46b6326c', x:15, y:6, width:22, height:13 },
    { source: grove+'south-bank.avif?v=ce7a7669', x:23, y:19, width:14, height:17 },
] as const;
const species = {
    'cedar':[174/253, ...heartwoodPropAnchors.cedar],
    'lean-cedar':[204/253, ...heartwoodPropAnchors['lean-cedar']],
    'grove-cedar':[242/213, ...heartwoodPropAnchors['grove-cedar']],
    'dome-cedar':[274/235, ...heartwoodPropAnchors['dome-cedar']],
    'cedar-sapling':[135/156, ...heartwoodPropAnchors['cedar-sapling']],
    'wood-ferns':[178/155, ...heartwoodPropAnchors['wood-ferns']],
    'huckleberry':[178/123, ...heartwoodPropAnchors.huckleberry],
    'fork-cherry':[317/288, .4483,.9346],
} as const;
type Plant = readonly [keyof typeof species, number, number, number];
// The bend looks onto a closed forest shelf. Root collars follow its recesses;
// the crowns of the older trees reach the open meadow above the bank.
export const blossomMouthPlantings: readonly Plant[] = [
    ['lean-cedar',2.42,16.46,3.34],
    ['grove-cedar',3.30,17.88,3.82],
    ['cedar-sapling',3.92,16.32,1.56],
    ['wood-ferns',2.16,16.08,.61],
    ['huckleberry',3.72,16.18,.72],
    ['dome-cedar',5.40,18.62,3.73],
    ['cedar',6.72,16.77,3.22],
    ['lean-cedar',8.13,17.69,3.77],
    ['wood-ferns',6.22,16.14,.56],
    ['cedar-sapling',9.48,18.23,1.66],
    ['grove-cedar',10.24,16.35,3.29],
    ['huckleberry',10.92,16.21,.67],
    ['cedar',11.58,18.35,3.92],
    ['dome-cedar',13.47,16.83,3.58],
    ['wood-ferns',13.08,16.32,.58],
];
// Local feet and height in cells. Cedar families follow the two banks of the trail.
export const blossomRoadPlantings: readonly Plant[] = [
    ...blossomMouthPlantings,
    ['cedar',11.53,11.51,1.91],
    ['wood-ferns',12.33,11.86,0.57],
    ['huckleberry',11.26,11.8,0.48],
    ['lean-cedar',16.51,8.46,2.86],
    ['dome-cedar',17.94,9.58,2.44],
    ['cedar-sapling',18.64,9.62,1.36],
    ['wood-ferns',16.38,9.83,0.57],
    ['huckleberry',17.24,9.76,0.67],
    ['grove-cedar',20.36,8.31,2.74],
    ['lean-cedar',21.45,9.44,2.37],
    ['wood-ferns',21.91,9.79,0.61],
    ['cedar-sapling',22.19,9.24,1.32],
    ['cedar',23.68,7.92,2.78],
    ['dome-cedar',24.78,9.64,2.43],
    ['wood-ferns',25.72,9.8,0.56],
    ['grove-cedar',27.64,8.4,2.67],
    ['lean-cedar',29.58,9.52,2.35],
    ['cedar-sapling',30.55,9.78,1.31],
    ['wood-ferns',28.8,9.86,0.61],
    ['grove-cedar',15.89,15.53,2.2],
    ['wood-ferns',15.19,15.31,0.51],
    ['lean-cedar',17.22,16.22,2.63],
    ['cedar-sapling',18.23,15.45,1.34],
    ['huckleberry',17.75,15.15,0.57],
    ['dome-cedar',20.65,16.12,2.42],
    ['cedar',22.2,15.65,2.17],
    ['wood-ferns',21.82,15.21,0.55],
    ['lean-cedar',24.57,16.43,2.7],
    ['fork-cherry',26.23,15.75,2.06],
    ['wood-ferns',25.46,15.23,0.61],
    ['cedar',32.49,11.44,2.68],
    ['dome-cedar',33.39,12.48,2.45],
    ['wood-ferns',32.28,12.75,0.6],
    ['lean-cedar',32.63,14.74,2.59],
    ['grove-cedar',33.43,15.46,2.57],
    ['wood-ferns',32.18,14.07,0.56],
    ['cedar-sapling',32.4,16.26,1.32],
    ['cedar',25.1,18.42,2.58],
    ['grove-cedar',26.45,19.04,2.35],
    ['wood-ferns',26.8,18.73,0.59],
    ['lean-cedar',33.43,18.79,2.68],
    ['cedar',32.47,20.13,2.5],
    ['huckleberry',32.29,19.37,0.58],
    ['dome-cedar',25.4,21.4,2.63],
    ['cedar-sapling',26.51,22.09,1.55],
    ['wood-ferns',26.67,21.71,0.6],
    ['grove-cedar',33.3,22.9,2.64],
    ['lean-cedar',32.54,23.53,2.4],
    ['wood-ferns',32.14,22.9,0.62],
    ['cedar',25.95,25,2.4],
    ['huckleberry',26.77,24.61,0.65],
    ['cedar-sapling',32.34,25.68,1.58],
    ['wood-ferns',32.29,25.32,0.61],
];
type Art = (url:string) => HTMLImageElement | undefined;
export function blossomHeartwoodRoad(blossom:WorldChunk, heartwood:WorldChunk, roads:readonly WorldRoad[], terrain:WorldTerrain, art:Art) {
    const road=roads.find(r=>r.a.sector===11 && r.b.sector===15 || r.a.sector===15 && r.b.sector===11);
    if(blossom.floor || heartwood.floor || heartwood.x-blossom.x!==24 || heartwood.y-blossom.y!==32 || !road) return;
    const points=road.a.sector===11?road.points:[...road.points].reverse();
    const expected=[[5.5,11.5],[5.5,12.5],[29.5,12.5],[29.5,32.5]];
    if(points.length!==expected.length || points.some((p,i)=>p.x-blossom.x!==expected[i][0] || p.y-blossom.y!==expected[i][1])) return;
    const pieces=blossomRoadPlantings.flatMap(([kind,u,v,height])=>{
        const x=blossom.x+u,y=blossom.y+v;
        const onGrove=u>=0&&v>=0&&u<12&&v<12;
        const cell=onGrove?sectorFloorLayout(11)?.mask[Math.floor(v)]?.[Math.floor(u)]:undefined;
        if(onGrove ? cell!=='T'&&cell!=='#' : terrain.kind(Math.floor(x),Math.floor(y))!==0) return [];
        const [aspect,anchorX,anchorY]=species[kind],width=height*aspect;
        return [{foot:y,x:x-width*anchorX,y:y-height*anchorY,width,height,
            source:kind==='fork-cherry'?grove+'fork-cherry-v1.webp?v=fa853371':heartwoodKit+kind+'.webp?v=5'}];
    }).sort((a,b)=>a.foot-b.foot);
    const leftmost=Math.min(...pieces.map(p=>p.x)),topmost=Math.min(...pieces.map(p=>p.y));
    const rightmost=Math.max(...pieces.map(p=>p.x+p.width)),bottommost=Math.max(...pieces.map(p=>p.y+p.height));
    function ground(ctx:CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number) {
        for(const s of blossomRoadSlices) {
            const x=blossom.x+s.x,y=blossom.y+s.y;
            if(right<=x || bottom<=y || left>=x+s.width || top>=y+s.height) continue;
            const im=art(s.source);
            // Adjacent exports share four source pixels outside their displayed rectangles.
            const gutter=4;
            if(im) ctx.drawImage(im,gutter,gutter,im.naturalWidth-2*gutter,im.naturalHeight-2*gutter,x,y,s.width,s.height);
        }
    }
    // Distance to the road center remains continuous around the elbow and across ownership.
    function blendAt(x:number,y:number) {
        const u=x-blossom.x,v=y-blossom.y;
        if(u<5 || v<6 || u>37 || v>35) return 0;
        const horizontal=Math.hypot(Math.max(5.5-u,0,u-29.5),v-12.5);
        const vertical=Math.hypot(u-29.5,Math.max(12.5-v,0,v-32.5));
        return Math.max(0,Math.min(1,(5.4-Math.min(horizontal,vertical))/2.2));
    }
    function objects(target:CanvasRenderingContext2D|(()=>CanvasRenderingContext2D),left:number,top:number,right:number,bottom:number,frontOf=-Infinity) {
        if(right<=leftmost || left>=rightmost || bottom<=topmost || top>=bottommost) return;
        for(const p of pieces) {
            if(p.foot<frontOf || p.x+p.width<=left || p.x>=right || p.y+p.height<=top || p.y>=bottom) continue;
            const im=art(p.source);
            if(im) (typeof target==='function'?target():target).drawImage(im,p.x,p.y,p.width,p.height);
        }
    }
    const contains=(x:number,y:number)=>blendAt(x,y)>.24;
    function replacesMouthConifer(x:number,y:number) {
        const u=x-blossom.x,v=y-blossom.y;
        return u>=1.5 && u<15.35 && v>=15 && v<21.65-.16*Math.max(0,u-3);
    }
    function foregroundAt(x:number,y:number) {
        const u=x-blossom.x,v=y-blossom.y;
        return contains(x,y) || (u>=.1 && u<15.8 && v>=12.45 && v<19.65);
    }
    // The meadow carries its own contact shade and ends below the original shrine court.
    function keeperMeadow(ctx:CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number) {
        const x=blossom.x,y=blossom.y+6;
        if(right<=x || left>=x+16 || bottom<=y || top>=y+16) return;
        const meadow=art(blossomMeadowDetail);
        if(meadow) ctx.drawImage(meadow,x,y,16,16);
    }
    const groundBounds = blossomRoadSlices.map(s => [blossom.x+s.x, blossom.y+s.y,
        blossom.x+s.x+s.width, blossom.y+s.y+s.height] as const);
    return {groundBounds:[...groundBounds, [blossom.x,blossom.y+6,blossom.x+16,blossom.y+22] as const],
        ground,keeperMeadow,objects,blendAt,contains,foregroundAt,replacesMouthConifer};
}
