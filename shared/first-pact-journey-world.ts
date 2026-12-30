import { JOURNEY_ROADS, JOURNEY_ROUNDS, WICK_HOLLOW_COPY, fenBoutDue, fenFirstOpen, fenShrineText, fenWaitsText, journeyEncounter, journeyHasSeal, nameFenAce, type JourneyEncounter, type JourneyPoint, type JourneyProgress } from './first-pact-journey.js';
import { healJourney } from './first-pact-health.js';
import { TOWN_ERRANDS, TOWN_WORKERS } from './first-pact-town-errands.js';
import { ROAD_WALKS } from './first-pact-road-walks.js';
import { journeyDrill } from './first-pact-drills.js';
import { hollowTile, hollowWalkable, WICK_HOLLOW_ROWS } from './wick-hollow.js';
import { journeySitePlan, siteFloor } from './first-pact-site-tiles.js';
import { insideJourneyBuilding, placeJourneyBuildings, type JourneyBuilding } from './first-pact-buildings.js';

import {GROVE_AREA, GROVE_CLEARING} from './first-pact-grove.js';
import { HABITATS } from './first-pact-wildlife.js';
import scenery from './first-pact-scenery.json';
import { FRONTIER, FRONTIER_AREAS, type RoadSpot, frontierLinkId, frontierMeets, frontierPlan, type FrontierNeed, type FrontierObstacle } from './first-pact-frontier.js';

export type Tile = readonly [number, number];
type SceneFurniture = {
    alignments?: Tile[][];
    groundPieces?: [art:string,x:number,y:number,width:number,height:number][];
    groundInset?: [art:string,x:number,y:number,width:number,height:number];
    stops?: JourneySite[];
    /** Object feet followed by the walk-up tile used when its art is tapped. */
    sites: Record<string, readonly [number, number, number, number]>;
    /** Floor occupied by fixed fittings or set aside for a resident at work. */
    beds: Tile[];
    props: readonly [art:string,x:number,y:number,width:number,height:number,frame?:number|null,state?:'before'|'won'][];
};
export const fieldScenery = scenery as unknown as Record<string, SceneFurniture | undefined>;
export type Trail = { tiles: readonly Tile[]; radius: number; seal?: number };
export type JourneySite = {
    id: string; name: string; tile: Tile; kind: 'door' | 'battle' | 'person' | 'animal' | 'note' | 'refuge' | 'party' | 'window' | 'tower' | 'job' | 'desk' | 'drill' | 'sign';
    text?: string; after?: string; beforeRestoration?: string; encounter?: string; target?: JourneyPoint; seal?: number; forced?: boolean;
    watch?: Tile; forage?: Tile;
    paint?: Tile; approach?: Tile; workTo?: Tile; workBefore?: Tile; scene?: string; style?: string; errandStep?: number;
    passage?: keyof NonNullable<JourneyProgress['passages']>; workSide?: boolean; requiresScene?: string;
    /** A later visit can have its own first conversation. Replays keep the one the player saw. */
    laterScene?: [after: string, scene: string]; returnLine?: [after: string, text: string];
    /** Frontier sites. `key` is the area and site id, used for finds and opened ways. */
    key?: string; needs?: FrontierNeed; gone?: FrontierNeed; stock?: string[]; find?: 'meal' | 'charm' | 'thing';
    obstacle?: FrontierObstacle;
};
export type JourneyArea = {
    id: string; name: string; district: number; width: number; height: number;
    kind: 'home' | 'bank' | 'road' | 'town' | 'rest' | 'shrine' | 'city' | 'visit' | 'wayside'; trails: Trail[]; sites: JourneySite[];
    arrivalScene?: string; buildings: JourneyBuilding[];
    /** A byway, cave or hamlet built from the frontier data. */
    frontier?: boolean;
    /** Ledges: a tile index and the one step that enters and leaves it. */
    oneWay?: Map<number, Tile>;
};
const areas = new Map<string, JourneyArea>();
const point = (area: string, [x, y]: Tile): JourneyPoint => ({ area, x, y });
const trail = (tiles: readonly Tile[], radius = 1, seal?: number): Trail => ({ tiles, radius, seal });
function area(id: string, name: string, kind: JourneyArea['kind'], district: number, width: number, height: number, trails: Trail[]) {
    const value: JourneyArea = { id, name, kind, district, width, height, trails, sites: [], buildings: [] };
    areas.set(id, value);
    return value;
}
function door(from: JourneyArea, tile: Tile, to: JourneyArea, arrival: Tile, name: string, seal?: number, beforeRestoration?: string) {
    const site:JourneySite={ id: 'to-' + to.id, name, tile, kind: 'door', target: point(to.id, arrival), seal, beforeRestoration };
    from.sites.push(site);
    return site;
}
function pair(a: JourneyArea, at: Tile, b: JourneyArea, bt: Tile, forward: string, back: string, seal?: number, beforeRestoration?:string) {
    return [door(a, at, b, bt, forward, seal,beforeRestoration),door(b, bt, a, at, back, seal)];
}
function addPracticeSite(area:JourneyArea,tile:Tile,seal?:number){
    const drill=journeyDrill(area.id);
    if(!drill)return;
    const board='board' in drill;
    area.sites.push({id:'drill',kind:'drill',tile,seal,name:board?drill.board:drill.name,
        style:board?'practice-post':undefined,text:'closed' in drill?drill.closed:board?drill.notice:'Would you like a field drill?',
        after:board?drill.notice:undefined});
}
function addVisitStops(area:JourneyArea){
    for(const stop of fieldScenery[area.id]?.stops??journeySitePlan(area.id,false)?.stops??[])area.sites.push({...stop});
}
export function traceJourneyTrail(vertices: readonly Tile[]): Tile[] {
    const result: Tile[] = [vertices[0]];
    for (const [x, y] of vertices.slice(1)) {
        const [sx, sy] = result[result.length - 1];
        const dx=x-sx,dy=y-sy,distance=Math.abs(dx)+Math.abs(dy);
        // Survey lines can run obliquely. Each sample is still one legal cardinal step.
        for(let n=1;n<=distance;n++){
            const horizontal=Math.round(n*Math.abs(dx)/distance);
            result.push([sx+horizontal*Math.sign(dx),sy+(n-horizontal)*Math.sign(dy)]);
        }
    }
    return result;
}
const home = area('home', 'The slipway house', 'home', 0, 12, 10, []);
const bank = area('home-bank','Home Bank','bank',0,96,64,[
    trail([[20,32],[95,32]],2), trail([[30,32],[30,21],[72,21],[72,32]],2),
    trail([[24,32],[24,38]],2),trail([[24,38],[24,43]],1),
]);
export const COURT_LOBBY = {area:'tournament-lobby',x:6,y:8};
const lobby=area(COURT_LOBBY.area,'Tournament lobby','shrine',6,14,12,[]);
addVisitStops(lobby);
pair(home,[6,8],bank,[20,32],'Open the front door','Enter the house');
addVisitStops(home);
addVisitStops(bank);

// Door, healer, market and exit coordinates describe the different street plans.
const towns: { healer: Tile; shrine: Tile; market: Tile; exit: Tile }[] = [
    {healer:[46,32],shrine:[54,24],market:[54,54],exit:[80,62]},
    {healer:[36,44],shrine:[68,20],market:[54,32],exit:[95,16]},
    {healer:[40,44],shrine:[66,28],market:[52,52],exit:[95,24]},
    {healer:[32,32],shrine:[74,18],market:[60,50],exit:[95,52]},
    {healer:[40,28],shrine:[78,44],market:[56,54],exit:[95,18]},
    {healer:[30,44],shrine:[72,18],market:[53,32],exit:[95,36]},
];
// A main road's stops and doors are named here. standRoadStops puts them on the road's own plan.
const UNPLACED: Tile = [0,0];
const sealNames = ['Bell','Wick','Sluice','Lamp','Chain','Pass'];
const roads: JourneyArea[] = [], settlements: JourneyArea[] = [];
for (const [i, data] of JOURNEY_ROADS.entries()) {
    const layout = towns[i], cut = FRONTIER_AREAS.get(data.id + '-road')!;
    const way = area(cut.id,data.road,'road',i,cut.size[0],cut.size[1],[]);
    const town = area(data.id + '-town',data.town,'town',i,i === 0 ? 112 : 96,i === 0 ? 80 : i === 4 ? 72 : i === 2 ? 68 : 64,[
        trail([[0,40],[layout.shrine[0],40],[layout.shrine[0],layout.shrine[1]]],2),
        trail([layout.healer,[layout.healer[0],40]],2),
        trail([[layout.shrine[0],40],[layout.shrine[0],layout.market[1]],layout.market,[layout.exit[0],layout.market[1]],layout.exit],2),
        trail([[18,40],[18,layout.market[1]],[layout.shrine[0],layout.market[1]]],2),
        trail([layout.healer,[layout.shrine[0],layout.healer[1]],layout.shrine],1),
    ]);
    const refuge = area(data.id+'-rest',data.town+' healer house','rest',i,13,9,[]);
    const shrine = area(data.id+'-shrine',data.id[0].toUpperCase()+data.id.slice(1),'shrine',i,i===0?20:18,18,[]);
    pair(way,UNPLACED,town,[0,40],'Enter '+town.name,'Take '+way.name);
    const [porch,threshold]=pair(town,layout.healer,refuge,[4,7],'Healer house','Return to '+town.name);
    porch.style='shelter-door';
    threshold.style='house-door';
    pair(town,layout.shrine,shrine,[8,16],'Enter '+shrine.name,'Return to '+town.name);
    data.stops.forEach((stop,n) => {
        const fixture = 'fixture' in stop && stop.fixture;
        way.sites.push({id:'stop-'+n,name:n===2?data.handlers[0].name:stop.name,tile:UNPLACED,kind:n===2?'battle':n===1?'animal':fixture?'sign':'person',
            style:fixture?'fixture':undefined,
            text:stop.text,after:n===2?data.handlers[0].win:stop.after,encounter:n===2?data.id+'-handler':undefined,forced:n===2});
    });
    for (const n of [0,1]) {
        const handler = data.handlers[n+1];
        way.sites.push({ id:'spur-'+n,kind:'battle',tile:UNPLACED, name:handler.name,
            text:nameFenAce(handler.intro,i),encounter:data.id+(n===0?'-spur-a':'-spur-b'),
            seal:data.paths[i===0?n+1:n].afterSeal?i:undefined });
    }
    // Fen's required bouts. He looks up the trail that comes down from the road handler.
    if(cut.road!.sites['fen-road'])way.sites.push({id:'fen-road',kind:'battle',name:'Fen',tile:UNPLACED,
        text:nameFenAce(data.handlers[2].intro,i),encounter:data.id+'-spur-b'});
    way.sites.push({id:'field-note',name:data.fieldNote,kind:'note',tile:UNPLACED,text:data.fieldObservation,after:data.returnObservation});
    const worker=TOWN_WORKERS[data.id];
    town.sites.push({id:'witness',name:data.witness,kind:'person',tile:layout.market,text:data.witnessBefore,after:data.witnessAfter},
        {id:'worker',name:worker.name,kind:'person',tile:worker.approach,paint:worker.paint,approach:worker.approach,
            workTo:worker.workTo,workBefore:worker.workBefore,text:worker.before,after:worker.after});
    const healer=data.healer;
    refuge.sites.push({id:'healer',name:healer.name,kind:'refuge',tile:[4,5],approach:[4,5],
        paint:[healer.foot[0],healer.foot[1]],text:healer.welcome,after:healer.saved},
        {id:'bowls',name:'Change companions',kind:'party',tile:[5,5],approach:[5,5],paint:[healer.bowls[0],healer.bowls[1]]});
    const posts: {lower:Tile; upper:Tile; lowerWatch:Tile; upperWatch:Tile} = i===0
        ? {lower:[6,12],upper:[10,9],lowerWatch:[1,0],upperWatch:[-1,0]}
        : i===1 ? {lower:[11,12],upper:[5,9],lowerWatch:[-1,0],upperWatch:[1,0]}
        : {lower:[8,12],upper:[8,9],lowerWatch:[0,1],upperWatch:[0,1]};
    shrine.sites.push({id:'lower',name:data.handlers[3].name,kind:'battle',tile:posts.lower,encounter:data.id+'-acolyte-a',forced:true,watch:posts.lowerWatch},
        {id:'upper',name:data.handlers[4].name,kind:'battle',tile:posts.upper,encounter:data.id+'-acolyte-b',forced:true,watch:posts.upperWatch},
        {id:'keeper',name:data.keeper,kind:'battle',tile:[8,5],encounter:data.id+'-keeper',scene:data.id+'-challenge',after:data.keeperAfter});
    addVisitStops(shrine);
    addPracticeSite(town,[layout.healer[0]+2,layout.healer[1]],i===0?1:i);
    roads.push(way); settlements.push(town);
}
pair(bank,[95,32],roads[0],UNPLACED,'Slipway Road','Home Bank');
const kitchen = area('siv-kitchen','Siv’s kitchen','visit',1,14,10,[]);
kitchen.arrivalScene = 'siv-kitchen';
const pearYard=area('siv-yard','Siv’s pear yard','wayside',1,64,32,[
    trail([[13,19],[13,13]],1),trail([[13,15],[17,15],[17,14]],0),
    trail([[15,15],[24,15],[24,19],[34,19],[34,14],[40,14]],1,1),
    trail([[40,14],[40,12]],0,1),
    trail([[29,19],[29,23],[27,23]],0,1),
]);
const lampLane=pair(areas.get('lanternwood-shrine')!,[1,6],pearYard,[40,12],
    'Take the lamp lane to Siv’s house','Return to Leth’s lamp gallery',1);
for(const end of lampLane){
    end.style='lamp-lane';
    end.beforeRestoration='The west shutter is latched. Through the slats you can see the empty lamp hooks.';
}
addVisitStops(pearYard);
const hollow = area('wick-hollow','Wick Hollow','visit',1,39,WICK_HOLLOW_ROWS.length,[]);
door(roads[1],UNPLACED,hollow,[1,15],'Enter Wick Hollow');
addVisitStops(hollow);
pair(roads[1],UNPLACED,kitchen,[1,8],'Knock at Siv’s back door','Take the lamp trail',1);
pair(settlements[1],[43,44],kitchen,[12,8],'Open Siv’s kitchen door','Step out into Wickbridge',1);
addVisitStops(kitchen);

const quarry = area('west-shaft','West shaft','visit',3,26,18,[]);
quarry.arrivalScene = 'west-shaft';
pair(roads[3],UNPLACED,quarry,[23,2],'Enter the west shaft','Climb out onto Echo Cut',3);
pair(settlements[3],[77,50],quarry,[2,16],'Take the quarry steps','Return to the lunch shed',3,
    'A rope runs between the posts. Dav shakes his head. “They’re still down there. Leave this way clear.”');
addVisitStops(quarry);

const skiff = area('rescue-skiff','The rescue skiff','visit',4,16,12,[]);
skiff.arrivalScene = 'rescue-skiff';
settlements[4].trails.push(trail([[77,56],[77,59],[78,59],[78,56]],0));
pair(settlements[4],[78,58],skiff,[1,8],'Board the rescue skiff','Step back onto Salt Quay',4,
    'The skiff is still out past the chain. A man in the bow waves his shoe. Someone on the quay waves back.');
addVisitStops(skiff);

const city=area('tournament','Tournament City','city',6,128,96,[
    trail([[0,48],[118,48]],3),trail([[28,48],[28,26],[92,26],[92,64],[28,64],[28,48]],3),
    trail([[62,48],[62,24]],3),trail([[18,48],[18,72],[96,72],[96,48]],2),
]);
const landing = area('letter-steps','Letter Steps','visit',0,30,18,[]);
const island = area('gull-rock','Gull Rock','visit',0,34,20,[]);
island.arrivalScene = 'gull-rock';
pair(settlements[0],[62,54],landing,[1,11],'Go down the Letter Steps','Climb to the fish market');
const mailWalk=pair(areas.get('floodbell-shrine')!,[19,6],landing,[10,0],
    'Follow the mail walk to Letter Steps','Climb the mail walk to Floodbell',0);
for(const end of mailWalk){
    end.style='mail-walk';
    end.beforeRestoration='The gangway is up. The post clerk has left the bags by the stairs.';
}
pair(landing,[25,9],island,[1,10],'Take the mail boat to Gull Rock','Take the mail boat to Lowbank',0);
addVisitStops(landing);
addVisitStops(island);

const mill = area('rag-mill','Rag Mill','visit',2,26,16,[]);
const loft = area('sheet-loft','Sheet Loft','visit',2,26,16,[]);
loft.arrivalScene = 'sheet-loft';
// Follow the west bank past the wheel and turn onto the mill doorstep.
settlements[2].trails.push(trail([[30,52],[30,60],[35,60]],1));
settlements[2].trails.push(trail([[35,60],[38,60],[38,63]],0));
pair(settlements[2],[35,60],mill,[1,9],'Enter the rag mill','Walk back to Two Wells');
pair(mill,[22,9],loft,[4,10],'Ride the paper lift','Lower the lift to the mill',2);
addVisitStops(mill);
addVisitStops(loft);

const yard = area('cart-yard','Cart Yard','visit',5,30,18,[]);
const steps = area('shepherd-steps','Shepherd’s Steps','visit',5,32,18,[]);
steps.arrivalScene = 'shepherd-steps';
pair(settlements[5],[65,32],yard,[1,15],'Enter the cart yard','Return to North Sill');
pair(yard,[26,3],steps,[5,2],'Take the shepherd’s steps','Return to the cart yard',5);
pair(steps,[30,17],city,[18,67],'Walk down to Tournament City','Climb the shepherd’s steps',5);
addVisitStops(yard);
addVisitStops(steps);

for (const road of roads) {
    const walk = ROAD_WALKS[JOURNEY_ROADS[road.district].id];
    road.sites.push({...walk.cue,tile:UNPLACED});
    const stop = area(walk.id,walk.name,journeySitePlan(walk.id,false)?'visit':'wayside',road.district,walk.width,walk.height,
        walk.paths.map(path=>trail(path)));
    const habitat=HABITATS[JOURNEY_ROADS[road.district].id];
    stop.sites.push(...walk.sites.map(site=>({...site})));
    let animal=stop.sites.find(site=>site.kind==='animal');
    if(!animal){
        animal={id:'habitat',kind:'animal',name:habitat.species,tile:habitat.approach,text:habitat.glimpse};
        stop.sites.push(animal);
    }
    animal.tile=habitat.approach;
    animal.paint=habitat.paint;
    animal.approach=habitat.approach;
    animal.forage=habitat.forage;
    animal.encounter=JOURNEY_ROADS[road.district].id+'-habitat';
    stop.arrivalScene = walk.id;
    pair(road,UNPLACED,stop,walk.entrance,walk.name,'Return to '+road.name);
    if (walk.onward) {
        const {area:destination,tile,arrival,out,back} = walk.onward;
        pair(stop,tile,areas.get(destination)!,arrival,out,back,road.district);
    }
    addVisitStops(stop);
}
// These service lanes open from the work side. Each return arrives by the same gate.
const orchard=areas.get('moth-orchard')!, kiln=areas.get('tile-yard')!;
for(const [yard,id,name,sill] of [
    [orchard,'picking-shed','Picking shed',[28,29]],
    [kiln,'kiln-hut','Kiln watch hut',[31,20]],
] as const){
    const room=area(id,name,'visit',yard.district,13,10,[]);
    const [front,back]=pair(yard,sill,room,[6,8],'Enter the '+name.toLowerCase(),'Step outside');
    front.style='shelter-door';
    back.style='house-door';
    addVisitStops(room);
}
orchard.trails.push(trail([[7,24],[3,24]],1));
kiln.trails.push(trail([[11,24],[5,24]],1));
for(let i=0;i<settlements.length;i++){
    const next=roads[i+1]??city;
    pair(settlements[i],towns[i].exit,next,next===city?[0,48]:UNPLACED,i===0?'Cross to Lamp Walk':'Continue to '+next.name,
        i===0?'Ferry to Lowbank':'Back to '+settlements[i].name,i);
}
// The return routes land at the same signed access point when traveled in either direction.
settlements[0].trails.push(trail([[68,54],[68,59]],1));
for(const [district,tile] of [[2,[40,54]],[4,[68,60]]] as const){
    const ends=pair(settlements[0],tile,roads[district],UNPLACED,district===2?'Mill towpath':'Coastal packet','Return to Lowbank',district);
    if(district===4){
        for(const site of ends)site.style='packet-berth';
        ends[0].text='The deckhand shifts a sack of rice off the bench. “Chain Coast next. Sit up here and you’ll see the herons.”';
        ends[1].text='The deckhand holds the rope against the post. “Lowbank? Mind the gap. I’ve got you.”';
    }
}
addVisitStops(city);
const grove = area(GROVE_AREA, 'Cedar House', 'wayside', 6, 36, 29, [
    trail([[12,23],[12,20],[15,18],[15,16],[18,14],[19,12]], 1),
]);
const [groveGate] = pair(city,[111,47],grove,[12,23],'Enter Cedar House','Return to the east lane');
groveGate.style='grove-keeper';
groveGate.text='“I heard the last bell from here. Well fought. Come in quietly. There’s a clearing just past the cedars.”';
grove.sites.push({id:'visitor',name:'Forest clearing',kind:'sign',tile:GROVE_CLEARING,
    text:'There are fresh tracks in the moss.'});
addPracticeSite(city,[92,48]);
for (const [i, road] of JOURNEY_ROADS.entries()) {
    TOWN_ERRANDS[road.id].forEach((stop, step) => {
        const host = stop.area ? areas.get(stop.area)! : settlements[i];
        host.sites.push({
            id:step === 0 ? 'job' : 'job-' + step, kind:'job', name:stop.name, tile:stop.tile,
            text:stop.text, after:road.returnLine, seal:i, errandStep:step,
            beforeRestoration:stop.beforeRestoration,
            ...(stop.paint ? {paint:stop.paint, approach:stop.tile} : {}),
        });
    });
}
// Byways, caves and hamlets. Each one hangs off a road, a town or another
// frontier area through the links in its district file.
/** Put a main road's story stops and doors on its plan, and bring every door that leads here to the same sill. */
function standRoadStops(road: JourneyArea, spots: Record<string, RoadSpot>) {
    const tile = (at: number[]): Tile => [at[0], at[1]];
    for (const site of road.sites) {
        const spot = spots[site.id];
        if (!spot || site.key) continue;
        site.tile = tile(spot.tile);
        site.paint = spot.paint && tile(spot.paint);
        site.approach = spot.paint && tile(spot.tile);
        site.watch = spot.watch && tile(spot.watch);
        site.forage = spot.forage && tile(spot.forage);
        if (spot.paint && site.kind !== 'door') fieldScenery[road.id]!.beds.push(tile(spot.paint));
        if (!site.target) continue;
        for (const back of areas.get(site.target.area)!.sites)
            if (back.target?.area === road.id) back.target = point(road.id, site.tile);
    }
}
/** Areas whose plan could not be built. The frontier test fails on any; the game simply leaves them out. */
export const frontierFaults: { district: number; fault: string }[] = [];
for (const file of FRONTIER) {
    for (const data of file.areas) {
        let plan: NonNullable<ReturnType<typeof frontierPlan>>;
        try { plan = frontierPlan(data.id)!; }
        catch (fault) { frontierFaults.push({ district: file.district, fault: String((fault as Error).message) });continue; }
        const made = data.road ? areas.get(data.id)! : area(data.id, data.name, 'visit', file.district, plan.rows[0].length, plan.rows.length, []);
        made.frontier = true;
        const drops: Record<string, Tile> = { s: [0, 1], e: [1, 0], w: [-1, 0] };
        for (const [y, row] of plan.marks.entries()) for (let x = 0; x < row.length; x++) {
            if (drops[row[x]]) (made.oneWay ??= new Map()).set(y * made.width + x, drops[row[x]]);
        }
        made.arrivalScene = data.arrivalScene;
        for (const stop of plan.stops) made.sites.push({ ...stop, key: data.id + '/' + stop.id });
        fieldScenery[data.id] = { sites: {}, beds: plan.beds, props: [], ...(data.plate ? { groundInset: data.plate } : {}) };
        if (data.road) standRoadStops(made, data.road.sites);
    }
}
for (const file of FRONTIER) for (const link of file.links) {
    const [from, to] = [areas.get(link.a[0]), areas.get(link.b[0])];
    if (!from || !to) continue; // The frontier test names the broken link.
    const key = frontierLinkId(link);
    const way = (host: JourneyArea, tile: Tile, other: JourneyArea, arrival: Tile, name: string) => {
        let id = 'to-' + other.id;
        while (host.sites.some(site => site.id === id)) id += '-2';
        host.sites.push({ id, name, tile, kind: 'door', target: point(other.id, arrival), key,
            needs: link.needs, obstacle: link.obstacle, text: link.lock });
    };
    way(from, [link.a[1], link.a[2]], to, [link.b[1], link.b[2]], link.out);
    way(to, [link.b[1], link.b[2]], from, [link.a[1], link.a[2]], link.back);
    // A frontier area paints its own gates. In an older town or road the map builds the opening:
    // stone steps, a cave mouth, or a gap in a rail fence with its signboard (see JourneyMap).
}
for(const a of areas.values()){
    fieldScenery[a.id]?.alignments?.forEach((tiles,i)=>{a.trails[i]={...a.trails[i],tiles};});
    a.buildings=placeJourneyBuildings(a);
    for(const site of a.sites){
        const placement=fieldScenery[a.id]?.sites[site.id];
        if(placement){
            const [x,y,ax,ay]=placement;
            site.paint=[x,y];
            site.approach=[ax,ay];
            if(site.kind==='refuge'||site.style==='practice-post')site.tile=site.approach;
        }
    }
}
export function journeyArea(id: string) { return areas.get(id); }
export function waitingFieldRecruit(j: JourneyProgress) {
    const result=j.lastResult;
    if(!result?.won||result.habitatRematch||j.scene||j.lobbyReturn||!j.cleared.includes(result.encounter))return;
    const area=journeyArea(j.position.area);
    const animal=area?.sites.find(s=>s.kind==='animal'&&s.encounter===result.encounter);
    if(!area||!animal||journeySiteDistance(animal,[j.position.x,j.position.y])>1)return;
    const district=JOURNEY_ROADS[area.district]?.id;
    if(district&&HABITATS[district]?.area===area.id)return 'loan:habitat-'+district;
}
export function fieldCompanionHome(key: string) {
    const prefix='loan:habitat-';
    if (!key.startsWith(prefix)) return;
    const habitat=HABITATS[key.slice(prefix.length)];
    return habitat && journeyArea(habitat.area)?.name;
}
export function journeyAreas() { return areas.values(); }
export function siteEncounter(site: JourneySite, j: JourneyProgress) {
    if(site.id==='fen' && j.position.area==='home-bank' && fenFirstOpen(j))return 'fen-first';
    return site.id==='rail' ? JOURNEY_ROUNDS[j.round]?.id : site.encounter;
}
/** Fen is in one place at a time: on the main road while his bout is due, at the lookout otherwise. */
function fenElsewhere(site: JourneySite, j: JourneyProgress) {
    const road=site.encounter?.endsWith('-spur-b') ? site.encounter.slice(0,-'-spur-b'.length) : '';
    const due=fenBoutDue(j,road);
    return site.id==='fen-road' ? !due || !j.cleared.includes(road+'-handler') : due;
}
/** The road whose shrine door stays shut until Fen has had his bout. Inside, the first acolyte's
 * lane would hold a player whose fight is refused. */
function fenShutsDoor(site: JourneySite, j: JourneyProgress) {
    if(site.kind!=='door' || !site.target?.area.endsWith('-shrine'))return;
    const road=site.target.area.slice(0,-'-shrine'.length);
    return fenBoutDue(j,road) ? road : undefined;
}
export function visibleJourneySite(site: JourneySite,j: JourneyProgress) {
    if(fenElsewhere(site,j))return false;
    if(site.gone&&frontierMeets(j,site.gone,JOURNEY_ROADS))return false;
    if(site.find&&site.key&&j.frontier?.finds?.includes(site.key))return false;
    if(site.needs&&site.kind!=='door'&&!frontierMeets(j,site.needs,JOURNEY_ROADS))return false;
    if(site.requiresScene&&!j.scenes.includes(site.requiresScene))return false;
    if(site.beforeRestoration)return true;
    if(site.style==='practice-post')return true;
    if(site.style==='turtle' && site.encounter && j.cleared.includes(site.encounter))return false;
    if (site.kind === 'job' && site.errandStep && site.seal !== undefined) {
        const town = JOURNEY_ROADS[site.seal].id + '-town';
        const last = TOWN_ERRANDS[JOURNEY_ROADS[site.seal].id].length - 1;
        if (j.seenJobs.includes(town)) return site.errandStep === last;
        return journeyHasSeal(j,site.seal) && j.townErrands?.[town] === site.errandStep;
    }
    return site.seal===undefined || site.kind==='door' || journeyHasSeal(j,site.seal);
}
export function journeyWindowScene(site: JourneySite, j: JourneyProgress) {
    const later = site.laterScene;
    if (later && site.scene && !j.scenes.includes(site.scene) && j.scenes.includes(later[0])) return later[1];
    return site.scene;
}
export function frontierWayOpen(site: JourneySite,j: JourneyProgress) {
    return !site.obstacle||!!site.key&&!!j.frontier?.opened?.includes(site.key);
}
export function siteAvailable(site: JourneySite,j: JourneyProgress) {
    if(fenElsewhere(site,j)||fenShutsDoor(site,j))return false;
    if(site.gone&&frontierMeets(j,site.gone,JOURNEY_ROADS))return false;
    if(!frontierMeets(j,site.needs,JOURNEY_ROADS)||!frontierWayOpen(site,j))return false;
    if(site.style==='grove-keeper')return !!j.finalists?.length;
    if(site.style==='cellar-hatch')return !!j.orchardCellarOpen;
    if(site.style==='cellar-stairs')return j.cleared.includes('wick-hollow-guardian');
    return (!site.requiresScene||j.scenes.includes(site.requiresScene)) && (site.seal===undefined || journeyHasSeal(j,site.seal)) && (!site.passage || !!j.passages?.[site.passage]);
}
export function offeredJourneyDrill(j:JourneyProgress, site:JourneySite){
    const area=journeyArea(j.position.area),drill=journeyDrill(j.position.area);
    if(j.lobbyReturn || !drill || (site.id!==drill.host && site.kind!=='drill'))return;
    const practice=area?.sites.find(s=>s.kind==='drill');
    if(practice&&siteAvailable(practice,j))return drill;
}
/** Doorsteps, service lanes and road boundaries. Interact crosses these without asking. */
export function openSill(a: JourneyArea, site: JourneySite): Tile | undefined {
    if (!site.target || site.kind !== 'door') return;
    if (site.passage || site.style==='mail-walk' || site.style==='lamp-lane' || site.style==='house-door' || site.style==='shelter-door' || site.target.area==='siv-kitchen') return site.approach ?? site.tile;
    const b = areas.get(site.target.area);
    const outside = (kind?: JourneyArea['kind']) => kind === 'road' || kind === 'town' || kind === 'bank' || kind === 'city';
    if (outside(a.kind) && outside(b?.kind) && !/ferry|cross to lamp|coastal packet/i.test(site.name)
        && !(a.id === 'saltwake-road' && b?.id === 'floodbell-town')) return site.tile;
}
/**
 * Shrine gates, room exits and trailheads open for a traveler who walks into the
 * wall behind them. A boat, a lift and a keeper at a gate still wait to be asked.
 */
function wallDoor(site: JourneySite) {
    // A way a field art opened is crossed on foot, whatever it is called.
    if (site.kind === 'door' && site.target && site.obstacle) return true;
    return site.kind === 'door' && !!site.target && site.style !== 'grove-keeper' && site.style !== 'packet-berth'
        && !/ferry|cross to lamp|coastal packet|boat|skiff|lift/i.test(site.name);
}
/** Doorsteps, service lanes, road boundaries and wall doors that the traveler can cross on foot. */
export function walkingExitTile(a: JourneyArea, site: JourneySite): Tile | undefined {
    return openSill(a, site) ?? (wallDoor(site) ? site.tile : undefined);
}
export function entersWalkingExit(area: JourneyArea, site: JourneySite, from: Tile, to: Tile) {
    const threshold = walkingExitTile(area, site);
    if (!threshold) return false;
    if (!openSill(area, site)) {
        // Crossing the sill sideways stays put. Only a step toward the wall behind it goes
        // through. A room's doormat lies one tile inside its wall, so the wall may be two away.
        if (journeyDistance(threshold,to) !== 0 || journeyDistance(from,to) !== 1) return false;
        const [dx, dy] = [to[0]-from[0], to[1]-from[1]];
        const wall = (paces: number) => !walkableJourneyTile(area,true,[to[0]+dx*paces,to[1]+dy*paces]);
        const outdoors = area.kind === 'road' || area.kind === 'town' || area.kind === 'bank' || area.kind === 'city';
        return wall(1) || !outdoors && wall(2);
    }
    // South-facing doorways can also be crossed sideways along the porch.
    if ((site.target?.area==='siv-kitchen'||site.style==='shelter-door') && to[1]>=from[1]) return false;
    if (area.kind==='rest' && to[1]<=from[1]) return false;
    if (site.workSide && site.paint) {
        const [dx, dy] = [site.paint[0] - threshold[0], site.paint[1] - threshold[1]];
        if (to[0] - from[0] !== dx || to[1] - from[1] !== dy) return false;
        // Players can unlatch the gate while already standing at its sill.
        if (journeyDistance(from,threshold) === 0 && journeyDistance(to,site.paint) === 0) return true;
    }
    return journeyDistance(threshold,to) === 0;
}
/** Fen only comes out once the road's handler is beaten. Until then his spot is empty, so name the handler. */
function fenAfterHandler(j: JourneyProgress, road: string) {
    const handler=road+'-handler';
    if(!j.cleared.includes(handler))return 'Win against '+journeyEncounter(handler)!.name+' on the road first. Fen will be waiting for you after that.';
}
export function siteLockText(site: JourneySite, j: JourneyProgress) {
    const shut=fenShutsDoor(site,j);
    if(shut)return fenAfterHandler(j,shut)??fenShrineText(shut);
    if(fenElsewhere(site,j)){
        if(site.id==='fen-road')return 'That spot is empty.';
        const road=site.encounter!.slice(0,-'-spur-b'.length);
        return 'Nobody is at the lookout today. '+(fenAfterHandler(j,road)??fenWaitsText(road));
    }
    if(site.obstacle&&frontierMeets(j,site.needs,JOURNEY_ROADS)&&!frontierWayOpen(site,j))return site.obstacle.text;
    if(site.needs&&!frontierMeets(j,site.needs,JOURNEY_ROADS))return site.text??'The way is shut for now.';
    if(site.style==='grove-keeper')return 'The keeper rests a hand on the latch. “This is where the animals come to rest. Come see me when you’ve beaten the Avatar in the final bout.”';
    if(site.style==='packet-berth')return 'The landing board says “Lowbank to Chain Coast.” Someone has chalked a line through the sailing time. The pilot is still holding ships at Salt Quay.';
    if(site.style==='cellar-hatch')return WICK_HOLLOW_COPY.hatch;
    if(site.style==='cellar-stairs')return WICK_HOLLOW_COPY.stairs;
    if(site.requiresScene&&!j.scenes.includes(site.requiresScene))return 'That spot is empty.';
    if(site.beforeRestoration && site.seal!==undefined && !journeyHasSeal(j,site.seal))return site.beforeRestoration;
    if(site.style==='practice-post')return site.text!;
    if(site.passage){
        if(site.seal!==undefined && !journeyHasSeal(j,site.seal))return site.passage==='pear-gate'
            ? 'The guide has tied the gate shut. The side trails are dark until the forest lamps are lit.'
            : 'Someone has roped off the steps. The rescue crew is still working below.';
        return site.text!;
    }
    return site.seal===undefined?'': 'Requires the '+sealNames[site.seal]+' seal.';
}
export function journeyDistance(a: Tile,b: Tile){return Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1]);}
/** The way a ledge drops, if this tile is one. */
export function journeyLedge(a: JourneyArea,[x,y]: Tile){return a.oneWay?.get(y*a.width+x);}
/** A ledge is stepped onto, and off, only the way it drops. */
export function journeyStepAllowed(a: JourneyArea,from: Tile,to: Tile){
    if(!a.oneWay)return true;
    const dx=to[0]-from[0],dy=to[1]-from[1],into=journeyLedge(a,to),out=journeyLedge(a,from);
    return (!into||into[0]===dx&&into[1]===dy)&&(!out||out[0]===dx&&out[1]===dy);
}
export function journeyEncounterTiles(area: JourneyArea,j: JourneyProgress,site: JourneySite): Tile[] {
    if((!site.forced&&!site.watch)||!site.encounter||j.cleared.includes(site.encounter)||!siteAvailable(site,j))return [];
    // A frontier trainer only stops a traveler who is allowed to fight them.
    if(area.frontier&&journeyEncounter(site.encounter)?.kind==='trail'&&(!journeyHasSeal(j,area.district-1)&&area.district>0
        ||!frontierMeets(j,{cleared:journeyEncounter(site.encounter)?.after},JOURNEY_ROADS)))return [];
    if(!site.watch||(!j.party.length&&area.kind!=='shrine'))return site.forced?[site.tile]:[];
    const tiles=[site.tile], [x,y]=site.tile, [dx,dy]=site.watch;
    const ground=journeyWalkMask(area,journeyHasSeal(j,area.district));
    // Leave room to step inside and regroup between the two shrine landings.
    const reach=area.kind==='shrine'?2:4;
    for(let step=1;step<=reach;step++){
        const cx=x+step*dx,cy=y+step*dy;
        if(cx<0||cy<0||cx>=area.width||cy>=area.height||!ground[cy*area.width+cx])break;
        tiles.push([cx,cy]);
    }
    return tiles;
}
export function waitingJourneyEncounter(area: JourneyArea, j: JourneyProgress, at: Tile) {
    return area.sites.find(s=>(s.forced||s.watch)&&journeyDistance(s.tile,at)<=4&&
        journeyEncounterTiles(area,j,s).some(([x,y])=>at[0]===x&&at[1]===y));
}
/** A trainer who caught the traveler in a lane. The fight opens with the saved party order. */
export function journeyAmbush(area: JourneyArea, j: JourneyProgress, site: JourneySite): JourneyEncounter | undefined {
    const e=site.encounter && j.party.length ? journeyEncounter(site.encounter) : undefined;
    if(!e || !['road','spur','acolyte','trail'].includes(e.kind) || e.kind==='trail'&&e.tier==='champion')return;
    return waitingJourneyEncounter(area,j,[j.position.x,j.position.y])?.id===site.id ? e : undefined;
}
// Taps walk to the authored approach. Keyboard interaction also works when
// a traveler reaches the same object from the other side of its footing.
export function journeySiteDistance(site: JourneySite, position: Tile) {
    const original=Math.min(journeyDistance(site.tile,position),journeyDistance(site.paint??site.tile,position));
    if(site.forage && site.approach){
        const [ax,ay]=site.encounter?site.approach:site.paint??site.approach,[bx,by]=site.forage;
        const nearest:Tile=[Math.max(Math.min(ax,bx),Math.min(Math.max(ax,bx),position[0])),
            Math.max(Math.min(ay,by),Math.min(Math.max(ay,by),position[1]))];
        return Math.min(original,journeyDistance(position,nearest));
    }
    if(site.approach && journeyDistance(site.approach,position)===0)return 0;
    return original;
}
const masks=new Map<string,Uint8Array>();
export function millraceWestBank(y:number) {
    return 31 + Math.min(8,Math.max(0,y-46)*2);
}
export function inMillrace(x:number,y:number) {
    const bank = millraceWestBank(y);
    return x>=bank && x<bank+5;
}
export function journeyWalkMask(a: JourneyArea, restored: boolean) {
    const key=a.id+(restored?'#open':'#closed');
    const cached=masks.get(key);
    if(cached)return cached;
    const mask=new Uint8Array(a.width*a.height);
    const plan=journeySitePlan(a.id,restored);
    if(plan || a.id==='wick-hollow'){
        if(plan){
            for(const [y,row] of plan.rows.entries())for(let x=0;x<row.length;x++)
                mask[y*a.width+x]=Number(siteFloor(row[x]));
        }else{
            for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++)
                mask[y*a.width+x]=Number(hollowWalkable(hollowTile(x,y)));
        }
        for(const [x,y] of fieldScenery[a.id]?.beds??[])mask[y*a.width+x]=0;
        masks.set(key,mask);
        return mask;
    }
    // Terraces and market squares have room to circle a landmark.
    function clearing(x: number, y: number, rx: number, ry: number) {
        for(let dy=-ry;dy<=ry;dy++)for(let dx=-rx;dx<=rx;dx++){
            const tx=x+dx,ty=y+dy;
            if(tx<0||ty<0||tx>=a.width||ty>=a.height||dx*dx/(rx*rx)+dy*dy/(ry*ry)>1)continue;
            mask[ty*a.width+tx]=1;
        }
    }
    if(a.kind==='wayside'){
        // Widen the actual walking mask where people work, so visitors can cross
        // the yard, circle the racks or stand alongside the signal keeper.
        switch(a.id){
            case GROVE_AREA: clearing(...GROVE_CLEARING,6,4);break;
            case 'ropewalk': clearing(27,13,18,5);break;
            case 'moth-orchard': clearing(27,21,5,4);clearing(26,28,5,3);break;
            case 'tile-yard': clearing(18,13,10,6);clearing(29,20,4,3);break;

        }
    }else if(a.kind==='town'){
        const town=towns[a.district];
        clearing(...town.market,10,6);
        clearing(18,40,8,5);
        clearing(town.healer[0],town.healer[1]+2,5,4);
        clearing(town.shrine[0],town.shrine[1]+3,6,4);
    }else if(a.kind==='city'){
        clearing(62,26,13,8);clearing(92,48,9,6);clearing(28,48,8,6);
    }else if(a.kind==='bank'){
        clearing(24,35,8,6);clearing(58,21,10,5);clearing(86,32,7,5);
    }else if(a.kind==='home'||a.kind==='rest'){
        for(let y=2;y<a.height-1;y++)mask.fill(1,y*a.width+1,(y+1)*a.width-1);
    }
    for(const t of a.trails){
        if(t.seal!==undefined&&!restored)continue;
        for(const [x,y] of traceJourneyTrail(t.tiles)){
            for(let dy=-t.radius;dy<=t.radius;dy++)for(let dx=-t.radius;dx<=t.radius;dx++){
                const tx=x+dx,ty=y+dy;
                if(tx>=0&&ty>=0&&tx<a.width&&ty<a.height) mask[ty*a.width+tx]=1;
            }
        }
    }
    // The main street and the market have bridges. Between them the water
    // remains open, even where the healer's broad yard meets the bank.
    if(a.id==='reedglass-town'){
        for(let y=38;y<=54;y++)for(let x=31;x<44;x++){
            if(y===39||y===40||y===52||y===53)continue;
            if(inMillrace(x,y))mask[y*a.width+x]=0;
        }
    }
    for(const b of a.buildings){
        for(let y=Math.floor(b.y-b.height/2);y<=b.y;y++)for(let x=Math.ceil(b.x-b.width/2);x<b.x+b.width/2;x++){
            if(insideJourneyBuilding(b,x,y))mask[y*a.width+x]=0;
        }
    }
    for(const site of a.sites)if(site.style==='cellar-hatch'&&site.paint){
        const [x,y]=site.paint;
        mask[y*a.width+x]=mask[(y-1)*a.width+x]=0;
    }
    if(a.kind==='town')for(const resident of a.sites){
        if(!resident.paint || (resident.id!=='witness'&&resident.kind!=='drill'))continue;
        const [x,y]=resident.paint, spread=resident.name==='Adra and Penn'?1:0;
        for(let column=x-spread;column<=x+spread;column++)mask[y*a.width+column]=0;
    }
    // The plaza stalls reserve their painted plots. Keep this in step with the
    // scenery footprint so moving a bench also moves its curb.
    if(a.id==='tournament')for(const [,cx,cy,width,height] of fieldScenery[a.id]!.props){
        const feet=cy+.88;
        for(let y=Math.floor(feet-height);y<feet;y++){
            for(let x=Math.floor(cx+.5-width/2);x<cx+.5+width/2;x++)mask[y*a.width+x]=0;
        }
    }
    if(a.kind!=='town'||restored||a.id==='embervault-town'){
        for(const [x,y] of fieldScenery[a.id]?.beds??[])mask[y*a.width+x]=0;
    }
    masks.set(key,mask);
    return mask;
}
export function walkableJourneyTile(a: JourneyArea,restored: boolean,[x,y]: Tile){
    return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<a.width&&y<a.height&&journeyWalkMask(a,restored)[y*a.width+x]===1;
}

/** Healer houses a courier carries the traveler between: the home town and every town whose road they have finished. */
export function courierStops(j: JourneyProgress): JourneyArea[] {
    return Array.from(areas.values()).filter(a => a.kind === 'rest' && !a.frontier && (a.district === 0 || journeyHasSeal(j, a.district - 1)));
}
/** The traveler after a courier ride, or the reason the courier will not take them. */
export function courierRide(j: JourneyProgress, to: unknown): JourneyProgress | string {
    if (journeyArea(j.position.area)?.kind !== 'rest') return 'The courier takes passengers from a healer house.';
    if (to === j.position.area) return 'You are already at this healer house.';
    const stop = courierStops(j).find(a => a.id === to);
    if (!stop) return 'No courier runs there until you have walked that road yourself.';
    const at = { area: stop.id, x: 4, y: 5 };
    // The ride ends in the healer's own room.
    return healJourney({ ...j, position: at, refuge: at });
}
