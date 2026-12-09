import type { heartwoodPropAnchors } from './heartwood-prop-anchors';

type Plant = keyof typeof heartwoodPropAnchors;
type Point = { x: number; y: number };
type Site = {
    closed(x:number,y:number): boolean;
    roadDistance(x:number,y:number): number;
    clearings: (Point & { radius:number })[];
    random(x:number,y:number): number;
    noise(x:number,y:number): number;
    push(art:Plant,x:number,y:number,height:number,width?:number): void;
};

const mature = ['pillar-cedar','dome-cedar','grove-cedar','lean-cedar','storm-cedar','cedar'] as const;

/** Growth tapers over the outer three cells as the high forest gives way
 * to the smaller, lighter woods. The stand edge bends with its local site. */
export function heartwoodForestMargin(x:number,y:number,noise:Site['noise']) {
    const distance=Math.hypot(Math.max(0,-x,x-12),Math.max(0,-y,y-12));
    if(distance<5.65) return 0;
    const bend=1.04*(noise(x*.39+38,y*.41-17)-.5);
    const t=Math.max(0,Math.min(1,(distance-6.15+bend)/3));
    return t*t*(3-2*t);
}

/** Back stands show interlocking needle masses. The southern lip of each stand
 * opens to the camera, exposing the occasional ordered silhouette of a whole tree. */
export function plantHeartwoodForest({closed,roadDistance,clearings,random,noise,push}: Site) {
    const protectedRoot = (x:number,y:number,extra=0) =>
        clearings.some(p=>Math.hypot(p.x-x,p.y-y) < p.radius + extra);
    const thickets: {x:number;y:number;rank:number;seed:number}[] = [];
    for(let j=-11;j<23;j++) for(let i=-11;i<23;i++) {
        const x=i+.12+.76*random(i+21,j), y=j+.09+.82*random(i-6,j+17);
        if (!closed(x,y) || protectedRoot(x,y,.15)) continue;
        thickets.push({x,y,rank:random(i+86,j-129),seed:(i+16)*47+j+24});
    }
    // Ordering by a fixed world-space priority lets neighbouring cells compete
    // for room instead of laying down their stems one horizontal row at a time.
    thickets.sort((a,b)=>a.rank-b.rank);
    const trees: (Point & {art:Plant; visibleArt:Plant})[] = [];
    function choose(types: readonly Plant[],start:number,x:number,y:number) {
        for(let n=0;n<types.length;n++) {
            const art=types[(start+n)%types.length];
            if(!trees.some(t=>t.art===art && Math.abs(x-t.x)<10 && Math.abs(y-t.y)<9)) return art;
        }
    }
    function plant(art:Plant,x:number,y:number,height:number,width?:number) {
        const margin=heartwoodForestMargin(x,y,noise);
        const young=margin>.68 && (art==='pillar-cedar'||art==='storm-cedar') &&
            !trees.some(t=>t.visibleArt==='cedar-sapling' && Math.hypot(t.x-x,t.y-y)<3.1);
        const reduction=height>=3 ? .56 : .21;
        const visibleArt=young?'cedar-sapling':art;
        push(visibleArt,x,y,height*(1-reduction*margin),width);
        trees.push({art,visibleArt,x,y});
    }
    // The southern ridge frames the court while keeping its approach open.
    const ridge: [Plant, number, number, number][] = [
        ['dome-cedar',-.58,8.78,3.48], ['storm-cedar',-.83,11.58,3.34],
        ['cedar-sapling',2.65,12.71,1.60], ['snag',6.27,11.77,1.50],
        ['lean-cedar',7.16,12.79,3.24], ['stump',10.76,11.85,.65],
        ['grove-cedar',9.68,12.76,3.17], ['cedar-sapling',11.82,11.92,1.60],
    ];
    for (const [art,x,y,height] of ridge) {
        if (closed(x,y) && !protectedRoot(x,y) && !(x>10.35 && y-height<10.2)) plant(art,x,y,height);
    }
    for(const {x,y,seed} of thickets) {
        // Oblique sightlines and broad bays make the fringe read differently
        // from the rounded opaque crowns behind it, even along a narrow ridge.
        const bay=noise(x*.30+7,y*.25);
        const toCamera=!closed(x+.3,y+.84) || !closed(x-.42,y+1.22);
        // Where an apron pinches the woods to a single column the bank is
        // all edge; it needs an actual rooted silhouette, never a floating crown.
        const narrow=!closed(x-.90,y) && !closed(x+.90,y);
        const edge=narrow || toCamera && bay>.16;
        if (!edge) continue;
        // The entry beam is framed by the far cedar shoulders. A short gap
        // directly behind it keeps the silhouette clear from the court.
        if(x>3.2 && x<6.8 && y>3.72 && y<5.1) continue;
        const space=1.33+.69*bay;
        if(trees.some(t=>(x-t.x)**2+(y-t.y)**2<space*space)) continue;
        const vigor=random(seed,19);
        let height=3.20 + vigor*.80;
        // Keep both building faces and the great cedar visible from the court;
        // near the roads, lower boughs give way to the pilgrims' sightline.
        const acrossCourt = x>1 && x<9.1 && y>10.6 && y<12;
        const atLandmark = clearings.some(p => y>=p.y && y-height < p.y+.25 &&
            Math.abs(x-p.x)<p.radius+height*.18);
        const atPath = roadDistance(x,y-height*.52)<.78 || roadDistance(x,y-height*.78)<.62;
        if(acrossCourt || atLandmark || atPath) {
            if(vigor<.62 || protectedRoot(x,y,.65) || roadDistance(x,y-.8)<.85) continue;
            const sapling=choose(['cedar-sapling','snag'],Math.floor(vigor*9),x,y);
            if(sapling) plant(sapling,x,y,sapling==='snag'?1.36:1.60);
            continue;
        }
        const types = vigor<.19 ? ['cedar-sapling','snag'] as const : mature;
        const art=choose(types,Math.floor(random(seed,46)*types.length),x,y);
        if(!art) continue;
        if(art==='cedar-sapling') height=1.6;
        if(art==='snag') height=1.4+.38*bay;
        plant(art,x,y,height);
    }
    // Low shaded vegetation follows the foot of the woods in irregular islands.
    // Each island has its own gap to the next; stems do not fall one per cell.
    const patches: Point[]=[];
    for (const {x,y,seed} of thickets) {
        if(closed(x,y+1.15) || protectedRoot(x,y,.08) || roadDistance(x,y)<.73) continue;
        const distribution=noise(x*.41+11,y*.36);
        // The southern bank has two authored root-and-fern clumps below.
        if(y>10 && y<12.2 && x>1 && x<10.4) continue;
        if(x>8.6 && x<12 && y>8.1 && y<10.7) continue;
        if(!trees.some(t=>Math.hypot(t.x-x,t.y-y)<1.23)) continue;
        if(distribution<.40 || patches.some(p=>(x-p.x)**2+(y-p.y)**2<2.25)) continue;
        patches.push({x,y});
        const turn=random(seed,61)*Math.PI*2, n=distribution>.67 ? 5 : 3;
        const bunch: {art:Plant;px:number;py:number;height:number}[]=[];
        for(let i=0;i<n;i++) {
            const a=turn+i*2.4, distance=i===0?0:.23+.51*random(seed+i,67);
            const px=x+Math.cos(a)*distance,py=y+Math.sin(a)*distance;
            if(!closed(px,py)||protectedRoot(px,py)||roadDistance(px,py)<.69) continue;
            bunch.push({art:i===0 && distribution>.61?'huckleberry':i%2?'wood-ferns':'ferns',px,py,height:.34+.30*random(seed+i,43)});
        }
        if(bunch.length>=3) for(const plant of bunch.slice(0,bunch.length===5?5:3))
            push(plant.art,plant.px,plant.py,plant.height);
    }
    for(const [art,x,y,height] of [
        ['huckleberry',2.86,11.64,.38], ['ferns',3.10,11.67,.34], ['wood-ferns',3.20,11.78,.43],
        ['wood-ferns',5.82,11.77,.34], ['ferns',5.96,11.66,.41], ['huckleberry',6.16,11.74,.46],
    ] as const) if(closed(x,y)) push(art,x,y,height);
}
