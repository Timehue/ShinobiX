import type { WorldChunk, WorldRoad } from '../../../shared/continuous-world-space';
import type { WorldTerrain } from '../../../shared/world-frontier';
import { sectorFloorLayout } from './sector-floor-layout';

import { HEARTWOOD, heartwoodGrovePainting, heartwoodKit, heartwoodMaterials, heartwoodWoodlandEdge, heartwoodRoadWear } from './heartwood-trial-assets';
import { heartwoodPropAnchors, heartwoodShadowPlate, heartwoodToriiPosts } from './heartwood-prop-anchors';
import { plantHeartwoodForest } from './heartwood-forest';
import { heartwoodCanopy } from './heartwood-canopy';
import { forestWangCode, heartwoodSurface } from './heartwood-surface';
import { createSceneryLayer } from './painted-scenery';
import type { Scenery } from './painted-districts';
import type { ArrivalView } from './world-floor-warm';
const clamp = (n: number) => Math.min(1, Math.max(0, n));
function random(x: number, y: number) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    let u = x - i, v = y - j;
    u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
    return (random(i,j) * (1-u) + random(i+1,j)*u)*(1-v) + (random(i,j+1)*(1-u) + random(i+1,j+1)*u)*v;
}
type ObjectName = keyof typeof heartwoodPropAnchors;
type Prop = { art: ObjectName; x: number; y: number; height: number; width?: number };
type RoadSegment = { x: number; y: number; dx: number; dy: number; squared: number };
function makeCanvas(size: number) {
    const surface = document.createElement('canvas');
    surface.width = surface.height = size;
    return surface;
}

function plantGrove(chunk: WorldChunk, roads: readonly WorldRoad[], terrain: WorldTerrain) {
    const layout = sectorFloorLayout(HEARTWOOD)!;
    // The planting plan sets the painted woodland and material boundaries. A
    // building's collision footprint can extend beyond its original parcel.
    const mask = [
        '#....=.....#', '.T...==.....', '.TT.TT=..T..', '.TTTTT=.....',
        '.T...T=.....', '============', '....==......', '..BB==BB...#',
        '#.BB==BB...#', '#..=====...#', '#..........#', '############',
    ];
    const props: Prop[] = [], segments: RoadSegment[] = [];
    const addRoad = (x: number,y: number,ex: number,ey: number) => {
        const dx = ex-x, dy = ey-y;
        segments.push({x,y,dx,dy,squared:dx*dx+dy*dy});
    };
    for (const road of roads) if (road.a.sector === HEARTWOOD || road.b.sector === HEARTWOOD) {
        for (let i=1; i<road.points.length; i++) {
            const a=road.points[i-1], b=road.points[i];
            addRoad(a.x-chunk.x,a.y-chunk.y,b.x-chunk.x,b.y-chunk.y);
        }
    }
    // Desire lines through the walkable court. The two-cell passage between the buildings
    // carries one footpath, branching to the two actual thresholds.
    const courtPaths = [
        [[.5,5.5],[2.6,5.57],[4.8,5.39],[6.45,5.55],[8.3,5.34],[11.5,5.5]],
        [[5.5,.5],[5.63,1.25],[6.42,1.72],[6.58,3.4],[6.45,5.55]],
        [[4.8,5.39],[4.72,6.52],[5.02,7.37],[4.85,8.51],[4.66,9.43]],
        [[3.5,9.5],[4.66,9.43],[5.9,9.65],[7.5,9.5]],
    ];
    for (const line of courtPaths) for (let i=1; i<line.length; i++) {
        const previous = line[i-1], next = line[i];
        addRoad(previous[0], previous[1], next[0], next[1]);
    }
    const codeAt = (x: number,y: number) => {
        const i=Math.floor(x), j=Math.floor(y);
        return mask[j]?.[i] ?? (terrain.kind(chunk.x+i,chunk.y+j) === 0 ? 'T' : '.');
    };
    const coverage = (x: number,y: number) => {
        const distance = Math.hypot(Math.max(0,-x,x-12),Math.max(0,-y,y-12));
        return clamp((10-distance + 1.7*(noise(x*.42,y*.42)-.5))/2.6);
    };
    const push = (art: ObjectName, x: number,y: number,height: number,width?: number) =>
        props.push({art,x:x+chunk.x,y:y+chunk.y,height,width});
    // The pilgrim road skirts the old rope cedar. At the crossroads the stone
    // branch leads to the shrine and the cart track serves the garrison gate.
    const player = .8;
    push('sacred-cedar',2.54,2.57,4.8*player);
    // The worked face sits directly under the mineral marker on target 136.
    // Both tapering ends run back into the forest along the same blocked bank.
    push('rootbound-ledge',4.5,11.97,1.20,5.52);
    for (const y of [7.98,8.96]) {
        push('lantern',3.94,y,player);
        push('lantern',6.06,y,player);
    }
    // Each door stays on its own building parcel. The near side of the
    // court has room for two facing pairs of lamps and a distinct service yard.
    const [shrineX,shrineY,shrineSize] = layout.sites.shrine!.footprint;
    const [garrisonX,garrisonY,garrisonSize] = layout.sites.stronghold!.footprint;
    push('shrine',shrineX+.46,shrineY+shrineSize-.11,3*player,2.88);
    push('watchhouse',garrisonX+1.92,garrisonY+garrisonSize-.11,3.5*player);
    // Footings on either side of the walkable neck. The inner faces of the bases
    // and the underside of the lintel frame a two-by-three-player opening.
    const gateWidth = 2.1 / (heartwoodToriiPosts[1]-heartwoodToriiPosts[0]);
    push('torii',5,7.12,3*player/(.9814-40/286),gateWidth);
    const clearings = props.map(p => ({
        x: p.x-chunk.x, y: p.y-chunk.y, radius: p.art === 'sacred-cedar' ? 1.68 : .7,
    }));
    clearings.push({x:3.95,y:7.12,radius:.65},{x:6.05,y:7.12,radius:.65});
    // Keep the established walking sightlines after clearing the shrine step,
    // garrison shoulder and southern verge. These are gaps in the forest.
    clearings.push({x:3.38,y:8.98,radius:.53},{x:11.43,y:9.47,radius:.7},
        {x:1.24,y:11.86,radius:1.05},{x:4.5,y:11.53,radius:1.55});
    const forestFloor = (x:number,y:number) => {
        const cell=codeAt(x,y);
        return (cell==='T' || cell==='#') && coverage(x,y) > .35;
    };
    const roadDistance=(x:number,y:number)=>{
        let nearest=Infinity;
        for(const s of segments) {
            const along=clamp(((x-s.x)*s.dx+(y-s.y)*s.dy) / s.squared);
            nearest=Math.min(nearest,Math.hypot(x-s.x-along*s.dx,y-s.y-along*s.dy));
        }
        return nearest;
    };
    plantHeartwoodForest({
        closed:forestFloor,
        clearings, random, noise, push, roadDistance,
    });
    // Bases, steps and trunks share one depth order with the walker's feet.
    props.sort((a,b)=>a.y-b.y);
    const depthBands = new Map<number, Prop[]>();
    for (const p of props) {
        const row = Math.floor(p.y), band = depthBands.get(row) ?? [];
        band.push(p); depthBands.set(row,band);
    }
    return {props, depthBands, segments, clearings, forestFloor, roadDistance, codeAt, coverage};
}

const groves = new WeakMap<WorldChunk, {roads: readonly WorldRoad[]; terrain: WorldTerrain; plan: ReturnType<typeof plantGrove>}>();
function grovePlan(chunk: WorldChunk, roads: readonly WorldRoad[], terrain: WorldTerrain) {
    const cached = groves.get(chunk);
    if (cached && cached.roads === roads && cached.terrain === terrain) return cached.plan;
    const plan = plantGrove(chunk, roads, terrain);
    groves.set(chunk, {roads, terrain, plan});
    return plan;
}

const propSource = (p: Prop) => heartwoodKit+p.art+'.webp?v=5';
function propInView(p: Prop, left: number, top: number, right: number, bottom: number) {
    return p.x+6 >= left && p.x-4 <= right && p.y+2 >= top && p.y-p.height <= bottom;
}

export function heartwoodArrivalProps(chunk: WorldChunk, roads: readonly WorldRoad[], terrain: WorldTerrain, view: ArrivalView) {
    const [left,top,right,bottom] = view;
    return grovePlan(chunk,roads,terrain).props
        .filter(p => propInView(p,chunk.x+left,chunk.y+top,chunk.x+right,chunk.y+bottom))
        .map(propSource);
}

/** Reuse the same planted grove that selected scenery during the atlas travel delay. */
export function heartwoodTrial(chunk: WorldChunk, roads: readonly WorldRoad[], terrain: WorldTerrain,
    getArt: (url: string) => HTMLImageElement | undefined,
    paintApproaches?: (ctx:CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number)=>void) {
    const {props, depthBands, segments, clearings, forestFloor, roadDistance, codeAt, coverage} = grovePlan(chunk,roads,terrain);
    const shrine = props.find(prop => prop.art === 'shrine')!;
    const [anchorX,anchorY] = heartwoodPropAnchors.shrine;
    const workplace: Scenery = {source: propSource(shrine), x: shrine.x-chunk.x, y: shrine.y-chunk.y,
        width: shrine.width!, height: shrine.height, anchorX, anchorY, workState: {
            retainPrevious:true, base:'heartwood-dormant-shrine-v1', active:'heartwood-supported-shrine-v1', activeSource:heartwoodKit+'shrine-supported.webp',
            variants:{'heartwood-left-lamp-v1':heartwoodKit+'shrine-left.webp','heartwood-radiant-shrine-v1':heartwoodKit+'shrine-radiant.webp'},
        }};
    const drawShrine = createSceneryLayer(chunk,[workplace],getArt);
    const forestCanopy = heartwoodCanopy(chunk,forestFloor,clearings,noise,roadDistance,getArt);
    const patches = new Map<string, HTMLCanvasElement>();
    const patchCells = 4, pixels = 340, grid = 80;

    // Each half of a shared edge asks for the same bit in absolute world coordinates.
    // Four edge choices select one of sixteen painted squares for this material.
    function texture(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, material: number, bx: number, by: number) {
        const cells = 2, stride = atlas.naturalWidth / 8, gutter = 2;
        const worldX = chunk.x + bx, worldY = chunk.y + by, scale = pixels / patchCells;
        for(let y=Math.floor(worldY/cells); y<Math.ceil((worldY+patchCells)/cells); y++) {
            for(let x=Math.floor(worldX/cells); x<Math.ceil((worldX+patchCells)/cells); x++) {
                const code = forestWangCode(x,y,random);
                const col = (material%2)*4 + (code%4), row = Math.floor(material/2)*4 + Math.floor(code/4);
                ctx.drawImage(atlas,col*stride+gutter,row*stride+gutter,stride-2*gutter,stride-2*gutter,
                    (x*cells-worldX)*scale,(y*cells-worldY)*scale,cells*scale,cells*scale);
            }
        }
    }

    // Distances to the edge of the entire grove, evaluated once per half-cell.
    // This keeps the soil dark between adjoining crowns and lets duff spread below them.
    const groveDistances = new Map<number,number>();
    function groveDistance(i: number, j: number) {
        const key = (i+100)*256+j+100;
        let distance = groveDistances.get(key);
        if(distance !== undefined) return distance;
        const x = i/2, y = j/2;
        distance = 4;
        for (let v=Math.floor(y)-4; v<=Math.floor(y)+4; v++) for (let u=Math.floor(x)-4; u<=Math.floor(x)+4; u++) {
            const kind = codeAt(u+.5,v+.5);
            if(kind !== 'T' && kind !== '#') continue;
            distance = Math.min(distance, Math.hypot(Math.max(0,u-x,x-u-1),Math.max(0,v-y,y-v-1)));
        }
        groveDistances.set(key,distance);
        return distance;
    }
    function forestEdge(x: number, y: number) {
        const i = Math.floor(x*2), j = Math.floor(y*2), u=x*2-i, v=y*2-j;
        return (groveDistance(i,j)*(1-u)+groveDistance(i+1,j)*u)*(1-v)
            + (groveDistance(i,j+1)*(1-u)+groveDistance(i+1,j+1)*u)*v;
    }

    function patch(ix: number,iy: number,atlas: HTMLImageElement) {
        const key = ix+','+iy, cached = patches.get(key);
        if(cached) return cached;
        const masks = Array.from({length:4},()=>new ImageData(grid,grid));
        const light = new ImageData(grid,grid);
        const bx = ix*patchCells, by = iy*patchCells;
        const nearby = segments.filter(s=>Math.max(s.x,s.x+s.dx)>=bx-2 && Math.min(s.x,s.x+s.dx)<=bx+6
            && Math.max(s.y,s.y+s.dy)>=by-2 && Math.min(s.y,s.y+s.dy)<=by+6);
        for(let v=0;v<grid;v++) for(let u=0;u<grid;u++) {
            const x=bx+(u+.5)*patchCells/grid, y=by+(v+.5)*patchCells/grid;
            const wet=noise(x*.28+29,y*.33), broad=noise(x*.69,y*.64-6), fleck=noise(x*5.7,y*4.8);
            const wx=x+.62*(noise(x*.54,y*.56)-.5), wy=y+.65*(noise(x*.68+7,y*.50)-.5);
            let road=10;
            for(const s of nearby) {
                const t=clamp(((wx-s.x)*s.dx+(wy-s.y)*s.dy)/s.squared);
                road=Math.min(road,Math.hypot(wx-s.x-s.dx*t,wy-s.y-s.dy*t));
            }
            const edge=forestEdge(wx,wy);
            const clearing=clamp(1.35-Math.hypot((x-5.9)/7.8,(y-6.9)/5.4));
            const grass=clamp((edge-.42)*.67 + clearing*.78 + (wet-.56)*1.5 + (broad-.5)*.85 + (fleck-.5)*.37);
            const rock=clamp((.30-wet)*2.9 + (.48-broad)*.8 - .21 + (fleck-.5)*.52);
            const halfWidth=.34+.24*broad+.19*(wet-.45);
            const track=clamp((halfWidth-road+(fleck-.5)*.23)*4.1);
            const a=(v*grid+u)*4;
            masks[0].data[a+3]=255*grass; masks[1].data[a+3]=255*rock;
            masks[2].data[a+3]=255*track;
            // Let the established approach paint carry its own fine grass and road through the boundary.
            const away=Math.hypot(Math.max(0,-x,x-12),Math.max(0,-y,y-12));
            const edgeWeight=clamp((7.6-away+(broad-.5)*.85)/3.5);
            masks[3].data[a+3]=255*coverage(x,y)*edgeWeight*edgeWeight*(3-2*edgeWeight);
            // Sun breaks through at several scales. A damp hollow stays cool even where
            // its material is grass; the warm, high-value pools belong to the clearing.
            const sun = (wet-.5)*1.0+(broad-.5)*.65+(noise(x*1.6+y*.57,y*1.64)-.5)*.50
                + (fleck-.5)*.17 - .14 + .19*clearing;
            light.data[a]=128+sun*151; light.data[a+1]=128+sun*119;
            light.data[a+2]=125+sun*63; light.data[a+3]=220;
        }
        const result=makeCanvas(pixels),ctx=result.getContext('2d')!;
        const layer=makeCanvas(pixels),lc=layer.getContext('2d')!, stencil=makeCanvas(grid), sc=stencil.getContext('2d')!;
        texture(ctx,atlas,0,bx,by);
        [1,3,2].forEach((id,i)=>{
            lc.clearRect(0,0,pixels,pixels); texture(lc,atlas,id,bx,by); sc.putImageData(masks[i],0,0);
            lc.globalCompositeOperation='destination-in'; lc.drawImage(stencil,0,0,pixels,pixels);
            lc.globalCompositeOperation='source-over'; ctx.drawImage(layer,0,0);
        });
        sc.putImageData(light,0,0); ctx.globalCompositeOperation='soft-light'; ctx.drawImage(stencil,0,0,pixels,pixels);
        sc.putImageData(masks[3],0,0); ctx.globalCompositeOperation='destination-in'; ctx.drawImage(stencil,0,0,pixels,pixels);
        patches.set(key,result);
        return result;
    }
    const blendAt=(x:number,y:number)=>coverage(x-chunk.x,y-chunk.y);
    const contains=(x:number,y:number)=>blendAt(x,y)>.65;
    const finishedSurface=heartwoodSurface(chunk.x,chunk.y,random,noise,forestEdge);
    function ground(ctx: CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number) {
        if(right<chunk.x-11 || left>chunk.x+23 || bottom<chunk.y-11 || top>chunk.y+23) {
            paintApproaches?.(ctx,left,top,right,bottom);
            return;
        }
        const px = chunk.x - 6, py = chunk.y - 7, extent = 24;
        const touchesGrove = right > px && left < px+extent && bottom > py && top < py+extent;
        const painting = touchesGrove ? getArt(heartwoodGrovePainting) : undefined;
        // The outer three cells of the painted grove dissolve back into the shared forest.
        // Fully covered tiles can use the precinct painting as soon as it decodes.
        const covered = painting && left>=px+3 && right<=px+extent-3 && top>=py+3 && bottom<=py+extent-3;
        const atlas=getArt(heartwoodMaterials);
        if (!covered) {
            if (atlas) for(let iy=Math.floor((top-chunk.y)/4);iy<Math.ceil((bottom-chunk.y)/4);iy++) {
                for(let ix=Math.floor((left-chunk.x)/4);ix<Math.ceil((right-chunk.x)/4);ix++)
                    if(ix>=-3 && iy>=-3 && ix<=5 && iy<=5) ctx.drawImage(patch(ix,iy,atlas),chunk.x+ix*4,chunk.y+iy*4,4,4);
            }
        }
        if (painting && atlas) finishedSurface(ctx,atlas,painting,left,top,right,bottom);
        else if (painting) ctx.drawImage(painting,px,py,extent,extent);
        if(left<chunk.x+15 && right>chunk.x-3 && top<chunk.y+13 && bottom>chunk.y-3) {
            const roadWear = getArt(heartwoodRoadWear);
            if(roadWear) ctx.drawImage(roadWear,px,py,extent,extent);
        }
        // The ring was painted with the established approach and the shrine floor held fixed.
        if(Math.hypot(Math.max(0,chunk.x-left,right-chunk.x-12),Math.max(0,chunk.y-top,bottom-chunk.y-12))>2.6) {
            const woodlandEdge = getArt(heartwoodWoodlandEdge);
            if (woodlandEdge) ctx.drawImage(woodlandEdge,chunk.x-11,chunk.y-11,34,34);
        }
        paintApproaches?.(ctx,left,top,right,bottom);
        forestCanopy(ctx,left,top,right,bottom);
        const shade=getArt(heartwoodKit+heartwoodShadowPlate.file);
        if(shade) {
            ctx.save();
            ctx.globalCompositeOperation='multiply';
            ctx.drawImage(shade,chunk.x+heartwoodShadowPlate.offset,chunk.y+heartwoodShadowPlate.offset,
                heartwoodShadowPlate.cells,heartwoodShadowPlate.cells);
            ctx.restore();
        }
    }
    function visitVisibleProps(left:number,top:number,right:number,bottom:number,frontOf:number,visit:(p:Prop)=>boolean|void) {
        if(right<chunk.x-14 || left>chunk.x+26 || bottom<chunk.y-14 || top>chunk.y+26) return;
        const first=Math.floor(Math.max(top-4,frontOf))-1, last=Math.ceil(bottom+5);
        for(let row=first;row<=last;row++) for(const p of depthBands.get(row) ?? []) {
            if(p.y<frontOf || !propInView(p,left,top,right,bottom)) continue;
            if(visit(p)===false)return;
        }
    }
    function leadingArt(left:number,top:number,right:number,bottom:number,request:(source:string)=>boolean) {
        visitVisibleProps(left,top,right,bottom,-Infinity,p=>request(propSource(p)));
    }
    function objects(target:CanvasRenderingContext2D|(()=>CanvasRenderingContext2D),left:number,top:number,right:number,bottom:number,frontOf=-Infinity) {
        visitVisibleProps(left,top,right,bottom,frontOf,p=>{
            if (p===shrine) { drawShrine.draw(target,left,top,right,bottom,frontOf); return; }
            const art=getArt(propSource(p));
            if(!art) return;
            const width=p.width ?? p.height*art.naturalWidth/art.naturalHeight;
            const [anchorX,anchorY] = heartwoodPropAnchors[p.art];
            const x=p.x-width*anchorX,y=p.y-p.height*anchorY;
            if(x+width<=left || x>=right || y+p.height<=top || y>=bottom)return;
            const ctx=typeof target==='function'?target():target;
            ctx.drawImage(art,x,y,width,p.height);
        });
    }
    const groundBounds = [[chunk.x-6, chunk.y-7, chunk.x+18, chunk.y+17] as const];
    return {groundBounds,contains,blendAt,ground,objects,leadingArt,workplace,displayedWork:drawShrine.displayedWork};
}
