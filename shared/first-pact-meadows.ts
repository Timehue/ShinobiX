import { PET_TACTICS_IDENTITIES } from './pet-tactics-catalog.js';
/** The original walkable clearings remain part of each region's terrain. */
type Point = readonly [number, number];
const meadows: Record<string, readonly Point[]> = {
    'floodbell-road': [[37,21],[79,31],[125,41]],
    'lanternwood-road': [[37,32],[75,72],[125,30]],
    'reedglass-road': [[37,25],[80,28],[121,60]],
    'embervault-road': [[37,22],[81,52],[115,29]],
    'saltwake-road': [[38,31],[84,33],[128,42]],
    'skyweir-road': [[37,33],[77,8],[125,69]],
};
export const roadMeadows = (area: string) => meadows[area] ?? [];
export const meadowSpecies = {
    rabbit:{name:'Snow Rabbit',template:'standard-1',scale:.76},
    heron:{name:'Reed Heron',template:'standard-33',scale:.82},
    fox:{name:'Red Fox',template:'standard-0',scale:.79},
    hawk:{name:'Forest Hawk',template:'standard-3',scale:.82},
    otter:{name:'River Otter',template:'standard-4',scale:.68},
    turtle:{name:'Stone Turtle',template:'standard-5',scale:.67},
    crow:{name:'Ashen Crow',template:'standard-7',scale:.68},
} as const;
type Habitat = {
    terrain:'meadow'|'forest'|'scree'|'water';
    /** The pair shown by a visit saved before individual species were rolled. */
    legacy:readonly [string,string];
    bank?:Point;
    water?:Point;
};
const habitats:Record<string, readonly Habitat[]> = {
    'floodbell-road': [
        {terrain:'meadow',legacy:['Snow Rabbit','Frost Hare']},
        {terrain:'forest',legacy:['Red Fox','Crimson Fox']},
        {terrain:'meadow',legacy:['Snow Rabbit','Frost Hare']},
    ],
    'lanternwood-road': [
        {terrain:'meadow',legacy:['Snow Rabbit','Frost Hare']},
        {terrain:'forest',legacy:['Forest Hawk','Silver Owl']},
        {terrain:'forest',legacy:['Red Fox','Crimson Fox']},
    ],
    'reedglass-road': [
        {terrain:'water',legacy:['River Otter','Tide Otter'],bank:[80,34],water:[80,36]},
        {terrain:'water',legacy:['Reed Heron','Pearl Crane'],bank:[18,41],water:[18,39]},
        {terrain:'water',legacy:['Stone Turtle','Ironback Turtle'],bank:[125,38],water:[125,36]},
    ],
    'embervault-road': [
        {terrain:'forest',legacy:['Red Fox','Crimson Fox']},
        {terrain:'scree',legacy:['Ashen Crow','Ashwing Raven']},
        {terrain:'scree',legacy:['Stone Turtle','Granite Badger']},
    ],
    'saltwake-road': [
        {terrain:'water',legacy:['River Otter','Tidal Mink'],bank:[85,63],water:[85,66]},
        {terrain:'scree',legacy:['Ashen Crow','Ashwing Raven']},
        {terrain:'meadow',legacy:['Snow Rabbit','Frost Hare']},
    ],
    'skyweir-road': [
        {terrain:'meadow',legacy:['Snow Rabbit','Frost Hare']},
        {terrain:'forest',legacy:['Red Fox','Crimson Fox']},
        {terrain:'meadow',legacy:['Snow Rabbit','Frost Hare']},
    ],
};
const scaleByName:Record<string,number>={
    'Bramble Capybara':.94,'Thorn Stag':1.17,'Meadow Deer':1.04,'Wild Boar':.98,'Bristle Boar':1.07,
    'Night Panther':1.03,'Bamboo Ape':1.13,'Stoneback Tapir':1.08,'Young Direwolf':1.02,'Frostbite Cub':.95,
    'Tide Minnow':.48,'Brook Newt':.52,'Pebble Crab':.54,'Blue Frog':.54,'Iron Beetle':.53,'Steel Beetle':.62,
    'Cinder Moth':.55,'Arc Vole':.52,'Spark Shrew':.54,'Bolt Mouse':.52,'Cinder Rat':.58,'Breeze Finch':.56,
    'Glide Sparrow':.58,'Cliff Swallow':.61,'Dust Swift':.6,'White Crane':.96,'Pearl Crane':.96,'Drift Albatross':1.04,
};
const nameByTemplate = new Map(PET_TACTICS_IDENTITIES.map(([id,name])=>[id,name]));
const templateByName = new Map(PET_TACTICS_IDENTITIES.map(([id,name])=>[name,id]));
const sheetByName = new Map(Object.entries(meadowSpecies).map(([sheet,pet])=>[pet.name as string,{sheet,scale:pet.scale}]));
const waders = new Set(['White Crane','Reed Heron','Pearl Crane']);
export const WILD_ARRIVAL_GRACE_MS = 3200;
export const WILD_RARE_PERCENT = 4;
export const WILD_SLOTS = 5;
export const wildRespawnMs = null; // Re-entering the area starts a new visit.
export function rollRareSlots(rollPercent:()=>number): number[] {
    return Array.from({length:WILD_SLOTS},(_,slot)=>slot).filter(()=>rollPercent()<WILD_RARE_PERCENT);
}
export function slotGroup(slot:number){ return slot<2?0:slot<4?1:2; }

export function meadowSlot(area:string,slot:number,rareSlots:readonly number[]=[],templates?:readonly string[]){
    if(!Number.isInteger(slot)||slot<0||slot>=WILD_SLOTS)return;
    const group=slotGroup(slot), habitat=habitats[area]?.[group];
    if(!habitat)return;
    const home=habitat.bank??meadows[area][group], center=habitat.water??home;
    const rare=rareSlots.includes(slot);
    const rarity:'rare'|'standard'=rare?'rare':'standard';
    const template=templates?.[slot]??templateByName.get(habitat.legacy[rare?1:0])!;
    const name=nameByTemplate.get(template)!;
    const sheet=sheetByName.get(name);
    return {slot,group,home,center,terrain:habitat.terrain,sheet:sheet?.sheet,wades:waders.has(name),
        name,template,scale:sheet?.scale??scaleByName[name]??.78,rarity,
        disposition:group===1?'territorial':group===0?'wary':'calm'};
}
export function inMeadow(home:Point,x:number,y:number,radius:number) {
    return Math.hypot(x-home[0],y-home[1]) <= radius;
}
export function canApproachWild(animal:NonNullable<ReturnType<typeof meadowSlot>>,x:number,y:number) {
    return inMeadow(animal.home,x,y,animal.terrain==='water'?1:3.5);
}
