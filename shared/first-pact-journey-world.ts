import { JOURNEY_ROADS, JOURNEY_ROUNDS, WICK_HOLLOW_COPY, journeyHasSeal, type JourneyPoint, type JourneyProgress } from './first-pact-journey.js';
import { TOWN_ERRANDS, TOWN_WORKERS } from './first-pact-town-errands.js';
import { ROAD_WALKS } from './first-pact-road-walks.js';
import { journeyDrill } from './first-pact-drills.js';
import { hollowTile, hollowWalkable, WICK_HOLLOW_ROWS } from './wick-hollow.js';
import { journeySitePlan, siteFloor } from './first-pact-site-tiles.js';
import { insideJourneyBuilding, placeJourneyBuildings, type JourneyBuilding } from './first-pact-buildings.js';

import {roadMeadows} from './first-pact-meadows.js';
import {GROVE_AREA, GROVE_CLEARING} from './first-pact-grove.js';
import { HABITATS } from './first-pact-wildlife.js';
import scenery from './first-pact-scenery.json';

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
};
export type JourneyArea = {
    id: string; name: string; district: number; width: number; height: number;
    kind: 'home' | 'bank' | 'road' | 'town' | 'rest' | 'shrine' | 'city' | 'visit' | 'wayside'; trails: Trail[]; sites: JourneySite[];
    arrivalScene?: string; buildings: JourneyBuilding[];
};
const areas = new Map<string, JourneyArea>();
const point = (area: string, [x, y]: Tile): JourneyPoint => ({ area, x, y });
const tileList = (vertices: number[][]): Tile[] => vertices.map(([x, y]) => [x, y]);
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
const sealNames = ['Bell','Wick','Sluice','Lamp','Chain','Pass'];
const roads: JourneyArea[] = [], settlements: JourneyArea[] = [];
for (const [i, data] of JOURNEY_ROADS.entries()) {
    const vertices = tileList(data.main), main = traceJourneyTrail(vertices), layout = towns[i];
    // Keep the packet's bow and open sea in frame at the eastern landing.
    const way = area(data.id + '-road',data.road,'road',i,data.id==='saltwake'?164:160,96,[trail(vertices,2), ...data.paths.map(p =>
        trail(tileList(p.tiles),1,p.afterSeal ? i : undefined))]);
    const town = area(data.id + '-town',data.town,'town',i,i === 0 ? 112 : 96,i === 0 ? 80 : i === 4 ? 72 : i === 2 ? 68 : 64,[
        trail([[0,40],[layout.shrine[0],40],[layout.shrine[0],layout.shrine[1]]],2),
        trail([layout.healer,[layout.healer[0],40]],2),
        trail([[layout.shrine[0],40],[layout.shrine[0],layout.market[1]],layout.market,[layout.exit[0],layout.market[1]],layout.exit],2),
        trail([[18,40],[18,layout.market[1]],[layout.shrine[0],layout.market[1]]],2),
        trail([layout.healer,[layout.shrine[0],layout.healer[1]],layout.shrine],1),
    ]);
    const refuge = area(data.id+'-rest',data.town+' healer house','rest',i,13,9,[]);
    const shrine = area(data.id+'-shrine',data.id[0].toUpperCase()+data.id.slice(1),'shrine',i,i===0?20:18,18,[]);
    pair(way,main[main.length-1],town,[0,40],'Enter '+town.name,'Take '+way.name);
    const [porch,threshold]=pair(town,layout.healer,refuge,[4,7],'Healer house','Return to '+town.name);
    porch.style='shelter-door';
    threshold.style='house-door';
    pair(town,layout.shrine,shrine,[8,16],'Enter '+shrine.name,'Return to '+town.name);
    const fractions=[.05,.22,.40,.58,.76,.94];
    data.stops.forEach((stop,n) => {
        const choke: Tile | undefined = i===0 ? [64,32] : i===1 ? [59,38] : undefined;
        const tile: Tile = n===2 && choke ? choke : main[Math.round((main.length-1)*fractions[n])];
        way.sites.push({id:'stop-'+n,name:n===2?data.handlers[0].name:stop.name,tile,kind:n===2?'battle':n===1?'animal':stop.fixture?'sign':'person',
            style:stop.fixture?'fixture':undefined,
            text:stop.text,after:n===2?data.handlers[0].win:stop.after,encounter:n===2?data.id+'-handler':undefined,forced:n===2,watch:n===2?[-1,0]:undefined,
            forage:n===1?HABITATS[data.id].roadForage:undefined});
    });
    const spurs = i === 0 ? [1,2] : [0,1];
    spurs.forEach((spur,n) => {
        const p = data.paths[spur], tiles = traceJourneyTrail(tileList(p.tiles)), handler = data.handlers[n+1];
        // A watch records the handler's feet, then the direction along their side of the trail.
        const watch = handler.watch;
        const tile: Tile = watch ? [watch[0],watch[1]] : i===0 ? [138,24] : tiles[Math.floor(tiles.length/2)];
        way.sites.push({ id:'spur-'+n,kind:'battle',tile, name:handler.name,
            text:handler.intro,encounter:data.id+(n===0?'-spur-a':'-spur-b'),seal:p.afterSeal?i:undefined,
            watch:watch ? [watch[2],watch[3]] : undefined });
    });
    const noteTile = i===0 ? [24,26] as Tile : tileList(data.paths[0].tiles)[1];
    way.sites.push({id:'field-note',name:data.fieldNote,kind:'note',tile:noteTile,text:data.fieldObservation,after:data.returnObservation});
    addVisitStops(way);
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
pair(bank,[95,32],roads[0],[0,48],'Slipway Road','Home Bank');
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
roads[1].trails.push(trail([[38,22],[38,20]],0));
door(roads[1],[38,21],hollow,[1,15],'Enter Wick Hollow');
addVisitStops(hollow);
pair(roads[1],[111,22],kitchen,[1,8],'Knock at Siv’s back door','Take the lamp trail',1);
pair(settlements[1],[43,44],kitchen,[12,8],'Open Siv’s kitchen door','Step out into Wickbridge',1);
addVisitStops(kitchen);

const quarry = area('west-shaft','West shaft','visit',3,26,18,[]);
quarry.arrivalScene = 'west-shaft';
pair(roads[3],[125,63],quarry,[23,2],'Enter the west shaft','Climb out onto Echo Cut',3);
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
    road.trails.push(trail(walk.fork));
    road.sites.push(walk.cue);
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
    pair(road,walk.threshold,stop,walk.entrance,walk.name,'Return to '+road.name);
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
    const first=next===city?[0,48] as Tile:tileList(JOURNEY_ROADS[i+1].main)[0];
    pair(settlements[i],towns[i].exit,next,first,i===0?'Cross to Lamp Walk':'Continue to '+next.name,
        i===0?'Ferry to Lowbank':'Back to '+settlements[i].name,i);
}
// The return routes land at the same signed access point when traveled in either direction.
settlements[0].trails.push(trail([[68,54],[68,59]],1));
for(const [district,tile] of [[2,[40,54]],[4,[68,60]]] as const){
    const spur=JOURNEY_ROADS[district].paths[2].tiles;
    const ends=pair(settlements[0],tile,roads[district],tileList(spur).at(-1)!,district===2?'Mill towpath':'Coastal packet','Return to Lowbank',district);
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
for(const a of areas.values()){
    fieldScenery[a.id]?.alignments?.forEach((tiles,i)=>{a.trails[i]={...a.trails[i],tiles};});
    a.buildings=placeJourneyBuildings(a);
    for(const site of a.sites){
        const placement=fieldScenery[a.id]?.sites[site.id];
        if(placement){
            const [x,y,ax,ay]=placement;
            site.paint=[x,y];
            site.approach=[ax,ay];
            if(site.kind==='refuge'||site.style==='practice-post'||site.style==='fixture'||a.kind==='road'&&site.kind==='animal')site.tile=site.approach;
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
    return site.id==='rail' ? JOURNEY_ROUNDS[j.round]?.id : site.encounter;
}
export function visibleJourneySite(site: JourneySite,j: JourneyProgress) {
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
export function siteAvailable(site: JourneySite,j: JourneyProgress) {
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
export function siteLockText(site: JourneySite, j: JourneyProgress) {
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
export function journeyEncounterTiles(area: JourneyArea,j: JourneyProgress,site: JourneySite): Tile[] {
    if((!site.forced&&!site.watch)||!site.encounter||j.cleared.includes(site.encounter)||!siteAvailable(site,j))return [];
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
// The headrace runs beneath the two road bridges, two footbridges on the
// hatchery detour and the restored towpath. Each span lands on both banks.
export function millraceRoadSurface(x:number,y:number,restored:boolean) {
    const eastBend=Math.min(6,Math.max(0,Math.floor((x-119)/2)));
    const north=Math.round(36+Math.cos((x-36)/13))-eastBend;
    if(y<north||y>=north+4)return;
    const road=Math.abs(x-36)<=2||Math.abs(x-74)<=2;
    const footbridge=Math.abs(x-100)<=1||Math.abs(x-116)<=1||restored&&Math.abs(x-138)<=1;
    return road||footbridge?'deck':'water';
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
    // Terraces, market squares and river meadows have room to circle a landmark.
    // Keep open ground clear of the approach to each mandatory crossing.
    function clearing(x: number, y: number, rx: number, ry: number) {
        for(let dy=-ry;dy<=ry;dy++)for(let dx=-rx;dx<=rx;dx++){
            const tx=x+dx,ty=y+dy;
            if(tx<0||ty<0||tx>=a.width||ty>=a.height||dx*dx/(rx*rx)+dy*dy/(ry*ry)>1)continue;
            mask[ty*a.width+tx]=1;
        }
    }
    if(a.kind==='road'){
        for(const [x,y] of roadMeadows(a.id)) clearing(x,y,6,6);
        const route=traceJourneyTrail(a.trails[0].tiles);
        for(const [n,rx,ry] of [[.09,9,5],[.24,7,5],[.62,10,6],[.86,8,5]]){
            const [x,y]=route[Math.round((route.length-1)*n)];
            clearing(x,y,rx,ry);
        }
    }else if(a.kind==='wayside'){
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
    if(a.id==='saltwake-road'){
        // The four tiles beyond the town threshold are scenery.
        for(let y=0;y<a.height;y++)mask.fill(0,y*a.width+160,(y+1)*a.width);
    }
    if(a.id==='reedglass-road'){
        for(let y=29;y<=40;y++)for(let x=0;x<a.width;x++){
            if(millraceRoadSurface(x,y,restored)==='water')mask[y*a.width+x]=0;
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
    // Narrow each mandatory crossing to its exact trigger tile.
    for(const site of a.sites.filter(s=>s.forced)){
        const [x,y]=site.tile;
        const line=a.trails[0].tiles;
        const vertical=a.kind==='shrine'||line.some(([sx,sy],i)=>i>0&&sx===x&&line[i-1][0]===x&&y>=Math.min(sy,line[i-1][1])&&y<=Math.max(sy,line[i-1][1]));
        for(let off=-2;off<=2;off++)if(off)mask[(y+(vertical?0:off))*a.width+x+(vertical?off:0)]=0;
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
