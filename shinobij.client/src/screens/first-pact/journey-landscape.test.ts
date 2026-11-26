import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { entersWalkingExit, journeyArea, journeyAreas, journeySiteDistance, journeyWalkMask, siteAvailable, siteLockText, traceJourneyTrail, visibleJourneySite, type Tile } from '../../../../shared/first-pact-journey-world';
import { newJourney } from '../../../../shared/first-pact-journey';
import { journeySitePlan } from '../../../../shared/first-pact-site-tiles';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { landscape, materialFrame } from './journey-landscape';

import { journeyFigure } from './journey-figures';
import { FIRST_PACT_DRILLS } from '../../../../shared/first-pact-drills';
import { journeyPath } from '../../../../shared/first-pact-path';
import { passageSizes } from './journey-sites';
import { hollowTile, hollowWalkable, WICK_LAMPS, WICK_ROCK_LEDGES } from '../../../../shared/wick-hollow';
import { ROAD_WALKS } from '../../../../shared/first-pact-road-walks';

test('feeding runs keep the turtle in the shallows, the heron in brine, the fox beside the racks and the rabbit on snow',()=>{
    for(const district of ['reedglass','saltwake','embervault','skyweir']){
        const h=HABITATS[district],area=journeyArea(h.area)!;
        const end:Tile=[h.paint[0]+h.forage[0]-h.approach[0],h.paint[1]+h.forage[1]-h.approach[1]];
        for(const restored of [false,true]){
            const plan=journeySitePlan(area.id,restored),field=landscape(area,restored);
            for(const [x,y] of traceJourneyTrail([h.paint,end])){
                if(district==='reedglass')assert.equal(plan!.rows[y][x],'~');
                if(district==='skyweir')assert.equal(plan!.rows[y][x],'n');
                if(district==='saltwake')assert.equal(field.material[y*area.width+x],'brine');
                for(const p of field.props.filter(prop=>prop.building||prop.art==='road-landmarks')){
                    const foot=p.y+.88;
                    assert.ok(Math.abs(x-p.x)>p.width/2+.25 || y<foot-p.height || y>foot,
                        h.partner+' behind '+p.art+' at '+[x,y]);
                }
            }
        }
    }
});

test('the lamp hooks and mooring rope can be inspected at their own fittings from the road',()=>{
    for(const [areaId,name,frame] of [['lanternwood-road','Lamp hooks',1],['saltwake-road','Mooring steps',0]] as const){
        const area=journeyArea(areaId)!,site=area.sites.find(s=>s.name===name)!;
        assert.equal(site.kind,'sign');
        assert.equal(site.style,'fixture');
        assert.equal(journeyFigure(site),undefined);
        const [x,y]=site.paint!, [ax,ay]=site.approach!;
        for(const restored of [false,true]){
            const mask=journeyWalkMask(area,restored), props=landscape(area,restored).props;
            assert.equal(mask[y*area.width+x],0);
            assert.equal(mask[ay*area.width+ax],1);
            assert.ok(journeySiteDistance(site,site.approach!)<=1);
            assert.ok(props.some(p=>p.art==='road-landmarks'&&p.frame===frame&&Math.round(p.x)===x&&p.y===y));
            if(name==='Lamp hooks')assert.equal(props.filter(p=>p.frame===1 && Math.hypot(p.x-x,p.y-y)<2).length,restored?1:2);
            if(name==='Mooring steps'){
                const floor=landscape(area,restored).material;
                assert.equal(floor[(y+1)*area.width+x],'water');
                assert.equal(floor[(ay+1)*area.width+ax],'deck');
                assert.deepEqual(site.tile,site.approach);
            }
        }
    }
});

test('the bait sign leads down to a deckhand on dry ground and a heron in the water',()=>{
    const area=journeyArea('saltwake-road')!;
    const sign=area.sites.find(s=>s.id==='bait-sign')!,hand=area.sites.find(s=>s.id==='bait-hand')!;
    const heron=area.sites.find(s=>s.kind==='animal')!;
    assert.equal(journeyFigure(hand),'angler');
    assert.ok(sign.approach![1]<hand.approach![1]);
    assert.ok(journeySiteDistance(heron,sign.tile)>1);
    for(const restored of [false,true]){
        const mask=journeyWalkMask(area,restored),floor=landscape(area,restored).material;
        const at=([x,y]:Tile)=>floor[y*area.width+x];
        assert.equal(at(hand.paint!),'bank');
        assert.equal(at(heron.paint!),'water');
        assert.equal(at(heron.forage!),'water');
        assert.equal(at(heron.approach!),'deck');
        for(const x of [23,24,25]){
            assert.equal(at([x,65]),'deck','the inland end spans the full width of the walk');
            assert.equal(mask[65*area.width+x],1);
        }
        assert.equal(at([29,68]),'water','the open slip separates the two shore walks');
        assert.equal(at([29,69]),'deck');
        assert.equal(at([29,72]),'water','the head stands over the tide');
        assert.ok(journeyPath(area,mask,sign.approach!,hand.approach!).length);
        assert.ok(journeyPath(area,mask,hand.approach!,heron.approach!).length);
    }
});

test('every habitat leaves a reachable place beside the resident in both shrine states',()=>{
    for(const [district,walk] of Object.entries(ROAD_WALKS)){
        const area=journeyArea(walk.id)!;
        const resident=area.sites.find(site=>site.id===HABITATS[district].resident)!;
        const [x,y]=resident.paint!,sill=resident.approach!;
        assert.equal(Math.abs(x-sill[0])+Math.abs(y-sill[1]),1,area.name);
        for(const restored of [false,true]){
            const mask=journeyWalkMask(area,restored);
            assert.equal(mask[y*area.width+x],0,area.name);
            assert.deepEqual(journeyPath(area,mask,walk.entrance,sill).at(-1),sill,area.name);
            if(resident.id==='spinner')assert.equal(mask[y*area.width+x+1],0);
        }
    }
});

test('every town witness has a different silhouette from the worker standing beside them',()=>{
    for(const area of journeyAreas()){
        if(area.kind!=='town')continue;
        const model=(id:string)=>journeyFigure(area.sites.find(site=>site.id===id)!);
        const witness=model('witness'),worker=model('worker');
        assert.ok(witness&&worker);
        assert.notEqual(witness,worker,area.name);
        for(const figure of [witness,worker]){
            assert.ok(existsSync(new URL('../../data/sector-models/'+figure+'.json',import.meta.url)),figure);
            assert.ok(existsSync(new URL('../../../public/world-figures/v1/'+figure+'.webp',import.meta.url)),figure);
        }
    }
    for(const id of ['lanternwood-town','siv-kitchen']){
        assert.equal(journeyFigure(journeyArea(id)!.sites.find(s=>s.name==='Siv')!),'lantern-warden-mei');
    }
});

test('the Echo Cut wall backs the boarded opening and leaves the drum keeper off the trail',()=>{
    const road=journeyArea('embervault-road')!;
    const note=road.sites.find(s=>s.id==='field-note')!, drummer=road.sites.find(s=>s.id==='spur-0')!;
    for(const restored of [false,true]){
        const mask=journeyWalkMask(road,restored);
        const wall=landscape(road,restored).props.find(p=>p.art==='echo-cut-bench')!;
        const toe=wall.y+.88, left=wall.x+.5-wall.width/2, right=left+wall.width;
        for(let row=Math.floor(toe-wall.height);row<toe;row++){
            for(let col=Math.floor(left);col<right;col++)assert.equal(mask[row*road.width+col],0);
        }
        const [x,y]=note.paint!;
        assert.ok(x>left&&x<right&&toe<=y&&toe>y-.5,'the opening must meet the wall at road level');
        const [dx,dy]=drummer.paint!;
        assert.equal(mask[dy*road.width+dx],0);
        assert.ok(journeyPath(road,mask,drummer.approach!,note.approach!).length);
    }
});

test('the mooring post and coil at Spare Berth stand on continuous planks beside the quay',()=>{
    const area=journeyArea('saltwake-road')!;
    const note=area.sites.find(site=>site.id==='field-note')!;
    const [x,y]=note.paint!, [readerX,readerY]=note.approach!;
    for(const restored of [false,true]){
        const field=landscape(area,restored);
        for(const row of [y-1,y])for(const column of [x-1,x]){
            assert.equal(field.material[row*area.width+column],'deck');
        }
        assert.equal(field.material[readerY*area.width+readerX],'deck');
    }
});

test('town workers can work the length of their frontage without crossing the player lane or a prop',()=>{
    for(const town of journeyAreas()){
        if(town.kind!=='town')continue;
        const worker=town.sites.find(site=>site.id==='worker')!;
        for(const restored of [false,true]){
            const mask=journeyWalkMask(town,restored),field=landscape(town,restored);
            const end=(!restored&&worker.workBefore)||worker.workTo!;
            const steps=traceJourneyTrail([worker.paint!,end]);
            assert.ok(steps.length>1,worker.name);
            for(const [x,y] of steps){
                const tile=y*town.width+x;
                assert.equal(mask[tile],0,worker.name+' crosses the player lane');
                assert.doesNotMatch(field.material[tile],/^(water|brine|path)$/);
                assert.ok(!field.props.some(p=>Math.abs(x-p.x)<p.width/2 && y<=p.y && y>p.y-p.height),worker.name+' crosses a prop');
                assert.ok(!town.sites.some(s=>s!==worker&&(s.paint??s.tile)[0]===x&&(s.paint??s.tile)[1]===y),worker.name+' crosses another site');
            }
        }
    }
});

test('town witnesses and drill instructors leave their old meeting tiles open and receive visitors beside the road',()=>{
    for(const town of journeyAreas()){
        if(town.kind!=='town')continue;
        for(const resident of town.sites.filter(s=>s.id==='witness'||s.kind==='drill')){
            const [x,y]=resident.paint!, approach=resident.approach!;
            for(const won of [false,true]){
                const floor=journeyWalkMask(town,won),ground=landscape(town,won).material;
                const spread=resident.name==='Adra and Penn'?1:0;
                for(let col=x-spread;col<=x+spread;col++){
                    assert.equal(floor[y*town.width+col],0,resident.name);
                    assert.doesNotMatch(ground[y*town.width+col],/^(water|brine|path)$/,resident.name);
                }
                assert.equal(floor[resident.tile[1]*town.width+resident.tile[0]],1);
                if(resident.style==='practice-post')assert.deepEqual(resident.tile,approach);
                else assert.ok(journeyPath(town,floor,resident.tile,approach).length,resident.name);
                assert.equal(journeySiteDistance(resident,approach),0);
            }
        }
    }
});

test('each instructor has one body on the map and a clear approach from the practice yard',()=>{
    for(const [id,drill] of Object.entries(FIRST_PACT_DRILLS)){
        const area=journeyArea(id)!,host=area.sites.find(s=>s.id===drill.host)!;
        const kind=journeyFigure(host);
        assert.ok(kind,drill.name);
        assert.deepEqual(area.sites.filter(s=>journeyFigure(s)===kind),[host],drill.name);
        if(!('board' in drill))continue;
        const post=area.sites.find(s=>s.id==='drill')!;
        assert.equal(journeyFigure(post),undefined);
        const [x,y]=post.paint!;
        for(const won of [false,true]){
            const floor=journeyWalkMask(area,won);
            // The wide windsocks replace the waypost when the mountain pass opens.
            const windsocks=id==='skyweir-town' && won;
            const halfWidth = windsocks ? .775 : .415;
            const height = windsocks ? 1.8 : 1.5;
            for(let row=Math.floor(y+.85-height);row<=y;row++){
                for(let col=Math.floor(x+.5-halfWidth);col<x+.5+halfWidth;col++){
                    assert.equal(floor[row*area.width+col],0,post.name+' overhangs '+[col,row]);
                }
            }
            assert.ok(journeyPath(area,floor,post.approach!,host.approach!).length,drill.name);
        }
    }
});

test('the registrar’s directions lead straight along flagstones to the tournament rail',()=>{
    const city=journeyArea('tournament')!,floor=journeyWalkMask(city,true);
    const desk=city.sites.find(s=>s.id==='desk')!.approach!,rail=city.sites.find(s=>s.id==='rail')!.approach!;
    const route=journeyPath(city,floor,desk,rail);
    assert.equal(route.length,Math.abs(desk[0]-rail[0])+Math.abs(desk[1]-rail[1]));
    const field=landscape(city,true);
    for(const [x,y] of [desk,...route])assert.equal(materialFrame(field.material[y*city.width+x],city),15);
    assert.notEqual(materialFrame('ground',city),15);
    assert.notEqual(materialFrame('bank',city),15);
});

test('both city entrances reach the signed arena avenue and the open end of the ferry rope',()=>{
    const city=journeyArea('tournament')!,mask=journeyWalkMask(city,true);
    const board=city.sites.find(s=>s.id==='gate-board')!,rail=city.sites.find(s=>s.id==='rail')!;
    const open=([x,y]:Tile)=>mask[y*city.width+x]===1;
    for(const door of city.sites.filter(s=>s.kind==='door')){
        assert.ok(journeyPath(city,mask,door.tile,board.approach!).length,door.name);
    }
    assert.ok(!open(board.paint!));
    assert.ok(journeyPath(city,mask,board.approach!,rail.approach!).length);
    const [x,y]=rail.paint!;
    for(const column of [x-2,x-1,x]){
        assert.ok(!open([column,y]),'the rope occupies the curb');
        assert.ok(open([column,y+1]),'the street runs beside the whole rope');
    }
    assert.ok(open(rail.approach!));
    assert.equal(journeySiteDistance(rail,rail.approach!),0);
});

test('the east market has one paved approach from the street to the Saltwake stall',()=>{
    const city=journeyArea('tournament')!,field=landscape(city,true);
    const floor=(x:number,y:number)=>field.material[y*city.width+x];
    assert.ok(field.props.some(p=>p.art==='saltwake-market'&&p.building));
    for(let x=18;x<=96;x++)assert.equal(floor(x,72),'path');
    for(let y=68;y<=72;y++)assert.equal(floor(99,y),'path');
    assert.equal(floor(99,84),'water');
});

test('Wickbridge keeps both posts in place as the trimmer switches to the relit side trail',()=>{
    const town=journeyArea('lanternwood-town')!;
    const worker=town.sites.find(site=>site.id==='worker')!;
    for(const restored of [false,true]){
        const lamps=landscape(town,restored).props.filter(p=>p.art==='lamp'||p.art==='shuttered-lamp');
        assert.equal(lamps.length,2);
        assert.deepEqual(lamps.map(p=>[p.x,p.y]),[[52,25],[57,25]]);
        assert.equal(lamps[1].art,restored?'lamp':'shuttered-lamp');
        const tended=lamps[restored?1:0],feet=restored?worker.workTo!:worker.workBefore!;
        assert.equal(Math.abs(tended.x-feet[0])+Math.abs(tended.y-feet[1]),1);
    }
});

test('Wick Hollow lamps and rock ledges stand above the corridor and leave the pool crossing guarded', () => {
    for (const [x,y] of [...WICK_ROCK_LEDGES, ...WICK_LAMPS]) {
        assert.equal(hollowTile(x,y),' ',`fixture needs wall footing at ${x},${y}`);
        assert.equal(hollowTile(x,y-1),' ');
        assert.ok(hollowWalkable(hollowTile(x,y+1)),`fixture should face a walking lane at ${x},${y}`);
    }
    const cave = journeyArea('wick-hollow')!;
    const stones = journeyPath(cave,journeyWalkMask(cave,false),[13,29],[23,29]);
    const guard = cave.sites.find(site => site.forced)!;
    assert.equal(stones.length,10);
    assert.ok(stones.some(([x,y]) => x===guard.tile[0] && y===guard.tile[1]));
    for (const [x,y] of stones.slice(0,-1)) {
        assert.equal(hollowTile(x,y),'o');
        assert.equal(hollowTile(x,y-1),'~');
        assert.equal(hollowTile(x,y+1),x===guard.tile[0]?'o':'~');
    }
});

test('the Wick Hollow mouth sits uphill of the path with a walkable turnoff to the opening',()=>{
    const road=journeyArea('lanternwood-road')!,cave=journeyArea('wick-hollow')!;
    const entrance=road.sites.find(s=>s.target?.area===cave.id)!,mouth=road.buildings.find(b=>b.art==='wick-mouth')!;
    const returnTile=cave.sites.find(s=>s.target?.area===road.id)!.target!;
    for(const restored of [false,true]){
        const floor=journeyWalkMask(road,restored);
        const here=(x:number,y:number)=>floor[y*road.width+x];
        assert.ok(entrance.approach![1]-mouth.y>=1);
        assert.equal(here(...entrance.paint!),0);
        assert.equal(here(returnTile.x,returnTile.y),1);
        for(let x=35;x<=41;x++)for(let y=21;y<=23;y++)assert.equal(here(x,y),1);
        assert.deepEqual(journeyPath(road,floor,[38,22],entrance.approach!),[[38,21],[38,20]]);
        assert.ok(journeySiteDistance(entrance,[38,22])<=1,'the former arrival still reaches the entrance');
    }
});

test('standing scenery leaves the walking tiles free throughout the journey', () => {
    for (const area of journeyAreas()) {
        for (const restored of [false, true]) {
            const mask = journeyWalkMask(area, restored);
            const walk = (x: number, y: number) => mask[y * area.width + x];
            const { props, material } = landscape(area, restored);
            for (const prop of props) {
                if (prop.building || prop.art==='hatchery-bridge' || prop.art==='millrace-bridge' || prop.art==='lamp-walk-bridge') continue;
                for(const building of area.buildings){
                    const overlap=Math.abs(prop.x-building.x)<(prop.width+building.width)/2 &&
                        prop.y>building.y-building.height && prop.y-prop.height<building.y;
                    assert.equal(overlap,false,`${area.name}: ${prop.art} overlaps the ${building.art}`);
                }
                if(area.id==='tile-yard')assert.notEqual(material[prop.y*area.width+prop.x],'ledge','drying racks need level ground');
                const feet = prop.y + .88;
                for (let y = Math.floor(feet - prop.height); y < feet; y++) {
                    for (let x = Math.floor(prop.x + .5 - prop.width / 2); x < prop.x + .5 + prop.width / 2; x++) {
                        assert.equal(walk(x, y), 0, `${area.name}: ${prop.art} covers ${x},${y}`);
                    }
                }
            }
            const plan=journeySitePlan(area.id,restored);
            const earthPaths=plan?.rows.some(row=>row.toLowerCase().includes('e'));
            for (const [art, x, y, , , state] of plan?.props ?? []) {
                if (art === 'hatchery-bridge' || state && (state === 'won') !== restored) continue;
                assert.equal(walk(x, y), 0, `${area.name}: ${art} has walkable footing`);
                if (earthPaths) assert.doesNotMatch(plan!.rows[y][x], /[ed:]/i,
                    `${area.name}: ${art} stands in the painted path, doorway or steps`);
            }
            for (const site of area.sites) {
                if (!site.paint || !site.approach || site.kind === 'job' && !restored) continue;
                if(area.kind==='rest'&&site.style==='house-door'){
                    assert.deepEqual(site.approach,site.paint);
                    assert.equal(walk(...site.paint),1,area.name+' must have a walkable exit sill');
                    continue;
                }
                assert.equal(walk(...site.paint), 0, `${area.name}: ${site.name} stands on the path`);
                if ((site.kind === 'door' && !site.workSide || site.kind === 'note') && site.paint[1] > 0) {
                    const [x,y] = site.paint;
                    assert.equal(walk(x,y-1), 0, `${area.name}: the top of ${site.name} hangs over the path`);
                }
                const [ax, ay] = site.approach;
                if(site.workSide&&site.passage){
                    const [width,height]=passageSizes[site.passage],[px,py]=site.paint;
                    for (const [x,y] of [site.tile,site.approach,site.paint]) {
                        assert.equal(material[y*area.width+x], 'path', area.name+' has a break in the worn approach');
                    }
                    for(let row=Math.floor(py+.85-height);row<py+.85;row++){
                        for(let col=Math.floor(px+.5-width/2);col<px+.5+width/2;col++){
                            assert.equal(walk(col,row),0,area.name+' passage covers the walking lane at '+[col,row]);
                        }
                    }
                }
                const dx=Math.abs(site.paint[0]-ax),dy=Math.abs(site.paint[1]-ay);
                // A moving animal can be watched across the corner of its bank.
                // A stationary landmark still has a face directly against the walking lane.
                assert.equal(site.kind==='animal'&&site.forage?Math.max(dx,dy):dx+dy,1,area.name+' '+site.name);
                if (!walk(...site.tile)) continue; // A restored route can still be closed.
                assert.equal(walk(ax, ay), 1);
                const safe = mask.slice();
                for (const guard of area.sites.filter(other => other.forced)) {
                    safe[guard.tile[1] * area.width + guard.tile[0]] = 0;
                }
                if (site.tile[0] !== ax || site.tile[1] !== ay) {
                    assert.ok(journeyPath(area, safe, site.tile, site.approach).length, `${area.name}: ${site.name} reader stranded`);
                }
                const [x,y]=site.paint;
                for(const neighbor of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]] as Tile[]){
                    const [nx,ny]=neighbor;
                    if(nx<0||ny<0||nx>=area.width||ny>=area.height||!walk(nx,ny)||nx===ax&&ny===ay)continue;
                    assert.ok(journeySiteDistance(site,neighbor)<=1);
                    assert.ok(journeyPath(area,safe,site.approach,neighbor).length, `${site.name} reaches across a guarded crossing`);
                }
            }
        }
    }
});

test('each field shelter opens at its painted doorway when approached from the front',()=>{
    for(const id of ['moth-orchard','tile-yard']){
        const yard=journeyArea(id)!,door=yard.sites.find(s=>s.style==='shelter-door')!;
        const building=yard.buildings.find(b=>b.entrance===door)!;
        const [x,y]=door.tile;
        assert.ok(Math.abs(building.x-building.width*.14-x)<.25);
        assert.ok(y>=building.y && y-building.y<=1.25);
        assert.equal(entersWalkingExit(yard,door,[x,y+1],[x,y]),true);
        assert.equal(entersWalkingExit(yard,door,[x-1,y],[x,y]),false);
        const room=journeyArea(door.target!.area)!,cot=room.sites.find(s=>s.style==='cot')!;
        const bed=journeySitePlan(room.id,false)!.props.find(([art])=>art==='bed')!;
        assert.deepEqual(cot.paint,bed.slice(1,3));
        for(const restored of [false,true]){
            assert.equal(journeyWalkMask(yard,restored)[(y+1)*yard.width+x],1);
            const start:Tile=[door.target!.x,door.target!.y];
            assert.ok(journeyPath(room,journeyWalkMask(room,restored),start,cot.tile).length);
        }
    }
});

test('both service entrances take a step toward the sill but let travelers walk past the turning',()=>{
    for (const id of ['moth-orchard','tile-yard']) {
        const area=journeyArea(id)!, door=area.sites.find(s=>s.workSide)!;
        const sill=door.approach!, [x,y]=sill;
        assert.equal(entersWalkingExit(area,door,door.tile,sill),true);
        assert.equal(entersWalkingExit(area,door,sill,door.paint!),true);
        for (const from of [[x-1,y],[x+1,y],door.paint!] as Tile[]) {
            assert.equal(entersWalkingExit(area,door,from,sill),false);
        }
    }
});

test('Lanternwood lamps stand clear of the entire walking lane before and after restoration',()=>{
    for(const id of ['lanternwood-road','lanternwood-town','moth-orchard']){
        const area=journeyArea(id)!;
        for(const restored of [false,true]){
            const mask=journeyWalkMask(area,restored);
            const {props,material}=landscape(area,restored);
            const lamps=props.filter(p=>p.art==='lamp'||p.art==='road-landmarks'&&p.frame===1);
            assert.ok(lamps.length>0);
            for(const lamp of lamps){
                const where=`${id} lamp at ${lamp.x},${lamp.y}`;
                assert.ok(['ground','bank'].includes(material[lamp.y*area.width+lamp.x]),where);
                // Match the tile-centred sprite and its .38-tile foot offset.
                const feet=lamp.y+.88;
                for(let y=Math.floor(feet-lamp.height);y<feet;y++){
                    for(let x=Math.floor(lamp.x+.5-lamp.width/2);x<lamp.x+.5+lamp.width/2;x++){
                        assert.equal(mask[y*area.width+x],0,where);
                    }
                }
            }
        }
    }
});

test('scenery leaves marked paths, snow shelves, quarry trails and doorways visible', () => {
    for (const area of journeyAreas()) {
        for (const restored of [false,true]) {
            const plan=journeySitePlan(area.id,restored);
            if (!plan) continue;
            // On open terrain these surfaces are routes. Inside, boards can also
            // be the furnished floor of an entire room or ship.
            const outdoors = plan.rows.some(row=>/[egnr]/i.test(row));
            const route = outdoors ? /[bBeEnrpPdD:]/ : /[pPdD:]/;
            const openTrack = outdoors ? /[benrpd:]/ : /[pd:]/;
            for (const [art,x,y,width,height,state] of plan.props) {
                if (art==='hatchery-bridge' || state && (state==='won')!==restored) continue;
                // The renderer anchors the full sprite at (x + .5, y + .9).
                // Even the outer strip of a tree crown must clear a marked walking tile.
                for (let row = Math.floor(y + .9 - height); row <= y; row++) {
                    const right = Math.ceil(x + .5 + width / 2);
                    for (let col = Math.floor(x + .5 - width / 2); col < right; col++) {
                        assert.doesNotMatch(plan.rows[row]?.[col] ?? ' ', openTrack,
                            `${area.name}: ${art} overlaps the walking surface at ${col},${row}`);
                    }
                }
                // Fixtures draw upwards from .4 tiles below their tile centre.
                // Keep a little clearance around the centreline of each painted track cell.
                // Broad low objects need the whole tile so wheels and net frames clear its edge.
                const margin = art === 'net' || art === 'cart' ? .5 : .15;
                for (let row=Math.ceil(y+.4-height-margin);row<=y;row++) {
                    for (let col=Math.ceil(x-width/2-margin);col<=x+width/2+margin;col++) {
                        assert.doesNotMatch(plan.rows[row]?.[col]??' ', route,
                            area.name+' '+art+' covers the track at '+[col,row]);
                    }
                }
            }
        }
    }
});

test('a wild tree cannot grow across an open field path', () => {
    for (const area of journeyAreas()) {
        if (journeySitePlan(area.id,false) || area.id === 'wick-hollow') continue;
        for (const restored of [false,true]) {
            const { material }=landscape(area,restored);
            const mask=journeyWalkMask(area,restored);
            for (let i=0;i<mask.length;i++) {
                if (!mask[i]) continue;
                const x=i%area.width,y=Math.floor(i/area.width);
                // A full-grown alder spans almost six tiles. Its canopy rises
                // north of the root, so check south of the traveler as well.
                for (let row=y;row<=Math.min(area.height-1,y+5);row++) {
                    for(let col=Math.max(0,x-3);col<=Math.min(area.width-1,x+3);col++){
                        const index=row*area.width+col;
                        // The renderer plants trees only on impassable ground. Open meadow grass carries walking feet.
                        if(!mask[index])assert.notEqual(material[index],'ground',area.name);
                    }
                }
            }
        }
    }
});

test('the snowy cart road stays continuous through the yard and both mountain bends',()=>{
    // These strips are on a continuous grade. A deck or stair painted here
    // cuts across the tracks even though collision would still let the cart pass.
    for(const [id,x,y,width,height] of [
        ['cart-yard',18,7,7,3],['cart-yard',25,4,2,3],
        ['shepherd-steps',12,2,5,2],['shepherd-steps',22,7,4,2],['shepherd-steps',10,12,5,2],
    ] as const){
        for(const restored of [false,true]){
            const plan=journeySitePlan(id,restored)!;
            for(let row=y;row<y+height;row++){
                assert.match(plan.rows[row].slice(x,x+width),/^[en]+$/,id+' shelf on row '+row);
            }
        }
    }
});

test('the shaft and mountain lamps stand on rock beside the walking tiles',()=>{
    for(const id of ['west-shaft','shepherd-steps']){
        const area=journeyArea(id)!;
        for(const restored of [false,true]){
            const mask=journeyWalkMask(area,restored);
            const plan=journeySitePlan(id,restored)!;
            const lamps=plan.props.filter(([art])=>art==='lamp'||art==='shaft-lamp');
            assert.ok(lamps.length>0);
            for(const [,x,y] of lamps){
                assert.equal(mask[y*area.width+x],0,id);
                assert.equal(mask[(y+1)*area.width+x],1,id);
                assert.notEqual(plan.rows[y+1][x],':',id+' lamp appears to block the top step');
            }
        }
    }
});

test('the notch crosses a cleft and the miner receives visitors on the quarry floor',()=>{
    for(const restored of [false,true]){
        const notch=journeySitePlan('signal-notch',restored)!;
        const bridge=notch.props.find(([art])=>art==='hatchery-bridge')!;
        const centre=bridge[1]+1;
        assert.ok(centre-bridge[3]/2<14 && centre+bridge[3]/2>21,'both stone ends reach the snow');
        for(let row=12;row<=14;row++){
            assert.equal(notch.rows[row].slice(13,22),'nbbbbbbbn');
        }
        assert.equal(notch.rows[11].slice(14,21),'*******');
        assert.equal(notch.rows[15].slice(14,21),'*******');
        for(const x of [13,21])assert.equal(notch.rows[15][x],'N','stone footing reaches solid bank below the deck');
        for(const [,x,y] of notch.props.filter(([art])=>art==='snow-pine'))assert.equal(notch.rows[y][x],'N');
        const shaft=journeyArea('west-shaft')!,miner=shaft.sites.find(s=>s.id==='miner')!;
        const plan=journeySitePlan(shaft.id,restored)!;
        for(let row=7;row<=9;row++)assert.equal(plan.rows[row].slice(17,22),'rrrrr');
        const [,wx,wy]=plan.props.find(([art])=>art==='hoist')!;
        for(const y of [wy,wy+1])assert.equal(plan.rows[y].slice(wx-1,wx+2),'RRR','winch sits on its own rock shelf');
        assert.ok(journeyPath(shaft,journeyWalkMask(shaft,restored),[2,16],[wx,wy+2]).length);
        const [x,y]=miner.paint!;
        assert.equal(plan.rows[y][x],'R');
        assert.equal(journeySiteDistance(miner,[x-1,y]),0);
        assert.ok(journeyPath(shaft,journeyWalkMask(shaft,restored),[2,16],miner.approach!).length);
    }
});

test('building fronts have ground beneath them and leave every interaction tile visible', () => {
    for (const area of journeyAreas()) {
        for (const restored of [false, true]) {
            const {material, props} = landscape(area, restored);
            const walk=journeyWalkMask(area,restored);
            for (const front of props.filter(prop => prop.building)) {
                const left = front.x - front.width / 2, right = front.x + front.width / 2;
                const sill = Math.round(front.y);
                assert.equal(walk[Math.floor(front.y-.5)*area.width+Math.round(front.x)],0,
                    `${area.name}: a traveler can stand inside the ${front.art} foundation`);
                for (let x = Math.ceil(left); x <= Math.floor(right); x++) {
                    if (front.art === 'mill' && x >= Math.ceil(front.x + front.width * .3)) {
                        assert.equal(material[sill * area.width + x], 'water', 'the wheel dips into the mill channel');
                        continue;
                    }
                    assert.notEqual(material[sill * area.width + x], 'water', `${area.name}: ${front.art} at ${x},${sill}`);
                    assert.notEqual(material[sill * area.width + x], 'brine', `${area.name}: ${front.art} is standing in a salt pan`);
                }
                for (const site of area.sites) {
                    const [x,y] = site.tile;
                    const covered = x > left && x < right && y < front.y && y > front.y - front.height;
                    assert.ok(!covered, `${area.name}: ${front.art} covers ${site.name}`);
                }
            }
        }
    }
});

test('the slipway boat leaves the family in view before and after launch', () => {
    const bank = journeyArea('home-bank')!;
    for (const restored of [false, true]) {
        const boat = landscape(bank, restored).props.find(prop => prop.art === 'ferry-boat')!;
        for (const resident of bank.sites.filter(site => site.kind === 'person')) {
            const [x,y] = resident.tile;
            const behindHull = y <= boat.y && y > boat.y - boat.height;
            assert.ok(!behindHull || Math.abs(x - boat.x) > boat.width / 2 + .5, resident.name);
        }
    }
});

test('the low bank carries the rope lane on dry ground above a continuous shoreline',()=>{
    const road=journeyArea('floodbell-road')!;
    for(const restored of [false,true]){
        const {material}=landscape(road,restored), mask=journeyWalkMask(road,restored);
        for(let x=79;x<=123;x++){
            for(let y=67;y<=69;y++){
                assert.ok(mask[y*road.width+x]);
                const surface=material[y*road.width+x];
                if(y===68&&x>=80&&x<=122)assert.equal(surface,'path');
                else assert.ok(surface==='bank'||surface==='path');
            }
            assert.equal(material[82*road.width+x],'water');
        }
    }
});

test('both painted approaches enter the timber deck on the saved crossing row',async ()=>{
    const road=journeyArea('floodbell-road')!;
    const bridge=landscape(road,false).props.find(p=>p.art==='hatchery-bridge')!;
    const {default:sharp}=await import('sharp');
    const {fileURLToPath}=await import('node:url');
    const path=fileURLToPath(new URL('../../assets/first-pact/journey/slipway-meadow.webp',import.meta.url));
    const {data,info}=await sharp(path).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const scale=info.width/road.width;
    // In the trimmed bridge painting, the midway plank is 44% down from the rail top.
    const deck=bridge.y+.88-bridge.height*.56;
    const [x,row]=road.sites.find(s=>s.forced)!.tile;
    assert.ok(Math.abs(deck-(row+.92))<.15);
    for(const side of [-1,1]){
        for(const setback of [.15,.55]){
            const col=Math.round((x+.5+side*(bridge.width/2+setback))*scale);
            let total=0,center=0;
            for(let y=(row-3)*scale;y<=(row+4)*scale;y++){
                const weight=data[(y*info.width+col)*4+3];
                total+=weight;center+=weight*y/scale;
            }
            assert.ok(total>0&&Math.abs(center/total-deck)<.22,'dirt misses the open end on side '+side);
        }
    }
});

test('the field bridge spans the stream at Tovin and the upland roads stay on rock', () => {
    const road=journeyArea('floodbell-road')!;
    for(const restored of [false,true]){
        const {material,props}=landscape(road,restored);
        const bridge=props.find(p=>p.art==='hatchery-bridge')!;
        const [x,y]=road.sites.find(s=>s.forced)!.tile;
        assert.equal(bridge.x,x);
        assert.equal(material[y*road.width+x],'water');
        const verge=props.filter(p=>p.art==='slipway-verge');
        assert.deepEqual(verge.map(p=>p.frame).sort(),[0,1,2,2,3]);
        const mask=journeyWalkMask(road,restored);
        for(let column=x-7;column<=x+6;column++){
            assert.equal(mask[y*road.width+column],1,'both approaches and the deck stay open');
            for(const p of verge){
                const foot=p.y+.88;
                assert.ok(Math.abs(column-p.x)>p.width/2 || y<foot-p.height || y>foot,
                    'riverside scenery covers the crossing at '+[column,y]);
            }
        }
        for(const side of [-1,1]){
            const landing=x+side*Math.floor(bridge.width/2);
            assert.equal(material[y*road.width+landing],'path');
            assert.equal(journeyWalkMask(road,restored)[y*road.width+landing],1);
        }
        for(const id of ['embervault-road','skyweir-road']){
            assert.ok(!landscape(journeyArea(id)!,restored).material.includes('deck'),id);
        }
    }
});

test('Ilen and the west well share one market crossing with an open channel below it', () => {
    const town = journeyArea('reedglass-town')!;
    const [east,y] = town.sites.find(s => s.id === 'witness')!.tile;
    const [west] = town.sites.find(s => s.name === 'West well')!.tile;
    for (const restored of [false,true]) {
        const {material,props} = landscape(town,restored);
        const mask = journeyWalkMask(town,restored);
        const crossing = material.slice(y*town.width+west,y*town.width+east+1);
        assert.match(crossing.map(m => m === 'deck' ? '=' : '.').join(''), /^\.+={3,}\.+$/);
        for(let x=west;x<=east;x++)assert.equal(mask[y*town.width+x],1);
        const middle = west + crossing.indexOf('deck') + 2;
        const bridges=props.filter(prop=>prop.art==='hatchery-bridge');
        assert.equal(bridges.length,2);
        for(const bridge of bridges){
            const row=Math.floor(bridge.y)-1;
            for(let dy=-1;dy<=2;dy++){
                const onPlanks=dy===0||dy===1;
                for(let x=bridge.x-2;x<=bridge.x+2;x++){
                    const i=(row+dy)*town.width+x;
                    assert.equal(mask[i],Number(onPlanks));
                    assert.equal(material[i],onPlanks?'deck':'water');
                }
            }
            for(const end of [-1,1]){
                const bank=bridge.x+end*3;
                assert.equal(mask[row*town.width+bank],1);
                assert.ok(Math.abs(bank-bridge.x)<bridge.width/2);
            }
        }
        for(let row=y+3;row<town.height;row++)assert.equal(material[row*town.width+middle],'water');
        for(let row=43;row<50;row++){
            const water=material.slice(row*town.width,(row+1)*town.width);
            assert.equal(water.filter(m=>m==='water').length,5,'the headrace is open between both bridges');
            assert.ok(!water.includes('deck'));
            assert.ok(water.every((m,x)=>m!=='water'||mask[row*town.width+x]===0));
        }
        const mill=props.find(p=>p.art==='mill')!;
        const door=town.sites.find(s=>s.target?.area==='rag-mill')!;
        assert.ok(Math.abs(door.tile[0]-mill.x)<=1 && door.tile[1]===Math.ceil(mill.y));
        assert.equal(mask[door.tile[1]*town.width+door.tile[0]],1);
        assert.ok(!props.some(p => p.art === 'landmarks' && (p.frame === 8 || p.frame === 9)));
    }
});

test('the west well can be inspected dry and the reopened mill has a reachable drying yard',()=>{
    const town=journeyArea('reedglass-town')!,well=town.sites.find(s=>s.name==='West well')!;
    const first=newJourney(),restored={...first,cleared:['reedglass-keeper']};
    assert.ok(visibleJourneySite(well,first));
    assert.equal(siteAvailable(well,first),false);
    assert.match(siteLockText(well,first),/sand caught in the seam/);
    assert.ok(visibleJourneySite(well,restored)&&siteAvailable(well,restored));
    for(const open of [false,true]){
        const mask=journeyWalkMask(town,open);
        assert.ok(journeyPath(town,mask,well.approach!,[38,63]).length);
        assert.equal(landscape(town,open).props.some(p=>p.art==='site-fixtures'&&p.frame===11),open);
    }
});

test('Chalkstep’s bench, serving hatch and cut steps share one clear lunch lane',()=>{
    const town=journeyArea('embervault-town')!;
    const bench=town.sites.find(s=>s.id==='job')!,hatch=town.sites.find(s=>s.id==='job-1')!;
    const steps=town.sites.find(s=>s.target?.area==='west-shaft')!;
    const first=newJourney(),returned={...first,cleared:['embervault-keeper']};
    for(const j of [first,returned]){
        const open=siteAvailable(steps,j),mask=journeyWalkMask(town,open);
        assert.equal(open,j===returned);
        for(const s of [bench,hatch,steps]){
            const [x,y]=s.paint!;
            assert.equal(mask[y*town.width+x],0,s.name);
            assert.ok(visibleJourneySite(s,j));
        }
        assert.ok(journeyPath(town,mask,bench.approach!,hatch.approach!).length);
        assert.ok(journeyPath(town,mask,hatch.approach!,steps.approach!).length);
        assert.ok(town.buildings.some(b=>b.art==='lunch-shed'&&Math.abs(b.x-hatch.paint![0])<b.width/2&&b.y===hatch.paint![1]));
    }
});

test('the packet has a dry boarding plank and open water around the hull at both ends',()=>{
    for(const id of ['saltwake-road','floodbell-town']){
        const area=journeyArea(id)!,berth=area.sites.find(s=>s.style==='packet-berth')!;
        const approach:Tile=id==='saltwake-road'?[138,49]:[68,54];
        for(const restored of [false,true]){
            const {props,material}=landscape(area,restored),mask=journeyWalkMask(area,restored);
            const boat=props.find(p=>p.boarding===berth)!;
            assert.ok(boat.x+.5+boat.width/2+1<=area.width,'leave water beyond the bow at the camera limit');
            assert.ok(journeyPath(area,mask,approach,berth.tile).length);
            const cell=(x:number,y:number)=>Math.round(y)*area.width+Math.round(x);
            const plank=cell(boat.x-2.88,boat.y-1.82);
            assert.equal(material[plank],'deck');
            assert.equal(mask[plank],1);
            for(const [dx,dy] of [[-1,-1],[0,-2],[1,-3]]){
                const hull=cell(boat.x+dx,boat.y+dy);
                assert.equal(material[hull],'water');
                assert.equal(mask[hull],0);
            }
        }
        const waiting={...newJourney(),cleared:['floodbell-keeper']};
        assert.equal(siteAvailable(berth,waiting),false);
        assert.match(siteLockText(berth,waiting),/Salt Quay/);
        assert.ok(siteAvailable(berth,{...waiting,cleared:[...waiting.cleared,'saltwake-keeper']}));
    }
});

test('Salt Quay keeps the pier walkable while the rescue skiff changes berths',()=>{
    const town=journeyArea('saltwake-town')!;
    const boarding=town.sites.find(s=>s.target?.area==='rescue-skiff')!;
    const fresh=newJourney(),returned={...fresh,cleared:['saltwake-keeper']};
    for(const j of [fresh,returned]){
        const open=siteAvailable(boarding,j),mask=journeyWalkMask(town,open);
        const {props,material}=landscape(town,open);
        assert.equal(open,j===returned);
        const boat=props.filter(p=>p.art==='ferry-boat');
        assert.equal(boat.length,1);
        assert.equal(boat[0].y>62,!open);
        const outerHarbor=65*town.width+81;
        assert.equal(material[outerHarbor],'water');
        assert.equal(mask[outerHarbor],0);
        assert.ok(journeyPath(town,mask,[72,55],boarding.approach!).length);
        for(let y=57;y<=59;y++)for(let x=76;x<=79;x++){
            const pier=x===77||x===78,index=y*town.width+x;
            assert.equal(!!mask[index],pier);
            assert.equal(material[index],pier?'deck':'water');
        }
    }
    assert.ok(journeySiteDistance(boarding,[78,56])>1);
    assert.equal(journeySiteDistance(boarding,[78,58]),0);
    assert.match(siteLockText(boarding,fresh),/past the chain/);
});

test('each open road and side trail can be walked along its center through every bend',()=>{
    for(const area of journeyAreas()){
        if(area.kind!=='road')continue;
        for(const restored of [false,true]){
            const mask=journeyWalkMask(area,restored);
            for(const trail of area.trails){
                if(trail.seal!==undefined&&!restored)continue;
                for(const [x,y] of traceJourneyTrail(trail.tiles))
                    assert.equal(mask[y*area.width+x],1,area.name+' at '+[x,y]);
            }
        }
    }
});

test('the Millrace road bridges cross open water and land on reachable banks',()=>{
    const a=journeyArea('reedglass-road')!;
    for(const restored of [false,true]){
        const {material,props}=landscape(a,restored),mask=journeyWalkMask(a,restored);
        const spans=[[36,2],[74,2],[100,1],[116,1],...(restored?[[138,1]]:[])];
        const bridges=props.filter(p=>p.art==='millrace-bridge');
        assert.deepEqual(bridges.map(p=>p.x),spans.map(([x])=>x));
        for(let x=0;x<a.width;x++){
            const channel=[];
            for(let y=25;y<46;y++){
                const i=y*a.width+x,surface=material[i];
                if(surface==='deck'||surface==='water')channel.push(y);
                if(surface==='water')assert.equal(mask[i],0,'open water at '+[x,y]);
                if(surface==='deck')assert.equal(mask[i],1,'unreachable boards at '+[x,y]);
            }
            assert.equal(channel.length,4,'continuous headrace at '+x);
            assert.equal(channel[3]-channel[0],3);
            const span=spans.find(([centre,radius])=>Math.abs(centre-x)<=radius);
            for(const y of channel)assert.equal(material[y*a.width+x],span?'deck':'water','bank edge at '+[x,y]);
            if(span && x===span[0]){
                const from:Tile=[x,channel[0]-1],to:Tile=[x,channel[3]+1];
                assert.equal(journeyPath(a,mask,from,to).length,5,'crossing at '+x);
                const bridge=bridges.find(p=>p.x===x)!;
                const south=bridge.y+.88,north=south-bridge.height;
                assert.ok(north<channel[0] && south>channel[3]+1,'both sills rest on dry land');
                assert.ok(bridge.width>2*span[1]+1 && bridge.width<2*span[1]+2,'rails flank the walkable deck');
            }
        }
        const turtle=a.sites.find(s=>s.id==='stop-1')!;
        assert.equal(mask[turtle.approach![1]*a.width+turtle.approach![0]],1,'watch the turtle from the bridge');
    }
});

test('the Ropewalk spinning lane stays on earth up to the Letter Steps landing',()=>{
    const area=journeyArea('ropewalk')!;
    for(const restored of [false,true]){
        const surface=landscape(area,restored).material;
        const mask=journeyWalkMask(area,restored);
        const at=(x:number,y:number)=>surface[y*area.width+x];
        for(let x=7;x<=35;x++)assert.equal(at(x,20),'path');
        // A traveler saved where the winch now stands can step straight out.
        for(const x of [28,29,30]){
            assert.deepEqual([16,17,18,19].map(y=>mask[y*area.width+x]),[1,0,0,1]);
        }
        for(let i=0;i<surface.length;i++){
            if(surface[i]==='deck'){
                const x=i%area.width,y=Math.floor(i/area.width);
                assert.ok(x>=44&&x<=48&&y>=17&&y<=19);
            }
        }
        assert.equal(at(47,18),'deck');
        assert.equal(at(47,20),'water');
        assert.equal(at(29,17),'bank');
    }
});

test('salt beds sit between walkable earth banks, with timber at the loading shed and outer berth',()=>{
    const area=journeyArea('salt-pans')!;
    for(const restored of [false,true]){
        const mask=journeyWalkMask(area,restored),surface=landscape(area,restored).material;
        for(const [x,y] of [[16,15],[28,15]]){
            assert.equal(surface[y*area.width+x],'brine');
            assert.equal(mask[y*area.width+x],0);
        }
        for(const [x,y] of [[11,15],[22,15],[16,8],[17,23]]){
            assert.equal(surface[y*area.width+x],'path');
            assert.equal(mask[y*area.width+x],1);
        }
        assert.notEqual(surface[9*area.width+33],'deck');
        for(const [x,y] of [[29,22],[43,23]])assert.equal(surface[y*area.width+x],'deck');
        assert.equal(surface[26*area.width+40],'water');
    }
});

test('cut-off water pockets along the road and salt works settle into the bank', () => {
    for (const [id,x,y] of [['reedglass-road',0,43],['reedglass-road',108,54],['saltwake-road',81,53],['salt-pans',9,10]] as const) {
        const area = journeyArea(id)!;
        for (const restored of [false,true]) {
            const {material} = landscape(area,restored);
            assert.equal(material[y*area.width+x],'bank',id);
            assert.ok(material.includes('water'),id);
        }
    }
});
