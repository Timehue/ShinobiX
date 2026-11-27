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
const meadowSpecies:Record<string,string>={
    'standard-0':'slipway-fox', 'standard-1':'slipway-rabbit', 'standard-3':'slipway-hawk',
    'standard-4':'slipway-otter', 'standard-5':'slipway-turtle', 'standard-7':'slipway-crow',
    'standard-33':'slipway-heron',
};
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
// The visible animal's longest dimension, in standing traveler heights.
export const scaleByName:Record<string,number>={
    'Red Fox':.72,'Snow Rabbit':.49,'Forest Hawk':.68,'River Otter':.55,'Stone Turtle':.52,
    'Desert Lizard':.34,'Ashen Crow':.50,'Blue Frog':.31,'Wild Boar':.97,'Pine Owl':.59,
    'Mist Ferret':.39,'Iron Beetle':.28,'White Crane':.96,'Cinder Rat':.34,'Meadow Deer':1.04,
    'Storm Gull':.62,'Shadow Bat':.42,'Mud Toad':.34,'Leaf Monkey':.68,'Frost Cub':.80,
    'Rock Badger':.58,'Tiny Wolf':.73,'Flint Jackal':.78,'Cinder Moth':.31,'Brook Newt':.35,
    'Pebble Crab':.32,'Tide Minnow':.29,'Reed Heron':.88,'Marsh Eel':.50,'Breeze Finch':.31,
    'Dust Swift':.36,'Cliff Swallow':.42,'Kite Magpie':.43,'Glide Sparrow':.32,'Spark Shrew':.29,
    'Bolt Mouse':.28,'Arc Vole':.30,'Storm Shrike':.37,'Zap Quail':.39,'Clay Tortoise':.55,
    'Moss Hedgehog':.36,'Gravel Pangolin':.59,'Loam Marmot':.48,
    'Crimson Fox':.72,'Frost Hare':.53,'Night Panther':1.03,'Sky Falcon':.75,'Tide Otter':.55,
    'Ironback Turtle':.52,'Ashwing Raven':.59,'Azure Toad':.35,'Bristle Boar':1.02,'Silver Owl':.65,
    'Glass Serpent':.59,'Mist Lynx':.85,'Steel Beetle':.30,'Pearl Crane':.96,'Cinder Weasel':.36,
    'Thorn Stag':1.17,'Stormfin Gull':.65,'Duskwings Bat':.47,'Mossback Toad':.38,'Bamboo Ape':1.13,
    'Frostbite Cub':.82,'Granite Badger':.60,'Young Direwolf':1.02,'Ember Ocelot':.78,'Pyre Kestrel':.55,
    'Blaze Caracal':.80,'Tidal Mink':.41,'Brine Cormorant':.74,'Cyclone Harrier':.74,'Zephyr Osprey':.81,
    'Gust Tern':.49,'Squall Plover':.35,'Drift Albatross':1.04,'Volt Polecat':.43,'Surge Stoat':.34,
    'Thunder Jerboa':.31,'Arc Buzzard':.84,'Granite Wombat':.70,'Stoneback Tapir':1.09,'Quartz Aardvark':.74,
    'Terra Porcupine':.62,'Bramble Capybara':.84,
};
const nameByTemplate = new Map(PET_TACTICS_IDENTITIES.map(([id,name])=>[id,name]));
export const wildSpeciesName=(template:string)=>nameByTemplate.get(template);
const templateByName = new Map(PET_TACTICS_IDENTITIES.map(([id,name])=>[name,id]));
export const wildSheetName=(template:string)=>meadowSpecies[template]??'wild-'+template;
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
    return {slot,group,home,center,terrain:habitat.terrain,sheet:wildSheetName(template),wades:waders.has(name),
        name,template,scale:scaleByName[name],rarity,
        disposition:group===1?'territorial':group===0?'wary':'calm'};
}
export function inMeadow(home:Point,x:number,y:number,radius:number) {
    return Math.hypot(x-home[0],y-home[1]) <= radius;
}
export function canApproachWild(animal:NonNullable<ReturnType<typeof meadowSlot>>,x:number,y:number) {
    return inMeadow(animal.home,x,y,animal.terrain==='water'?1:3.5);
}
