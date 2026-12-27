import {PET_CATALOG} from '../pet/_catalog.js';
import {rollRareSlots,slotGroup,WILD_SLOTS} from '../../shared/first-pact-meadows.js';
import {FRONTIER_AREAS} from '../../shared/first-pact-frontier.js';
import {ELDER_PERCENT,speciesUnderSky,type JourneySky} from '../../shared/first-pact-sky.js';
import {rollWildLevels} from '../../shared/first-pact-wild-levels.js';
import {PET_CHROMATIC_DENOMINATOR,rollChromatic} from '../pet/_breeding.js';

/** The three pools on each road follow its authored feeding grounds in map order. */
const pools:Record<string,readonly {standard:readonly string[];rare:readonly string[]}[]>={
    'floodbell-road': [
        {standard:['Meadow Deer','Breeze Finch','Zap Quail','Bolt Mouse'],
            rare:['Thorn Stag','Squall Plover','Volt Polecat']},
        {standard:['Red Fox','Mist Ferret','Wild Boar','Forest Hawk'],
            rare:['Crimson Fox','Bristle Boar','Mist Lynx']},
        {standard:['Meadow Deer','Kite Magpie','Moss Hedgehog','Mist Ferret'],
            rare:['Bramble Capybara','Squall Plover','Thorn Stag']},
    ],
    'lanternwood-road': [
        {standard:['Meadow Deer','Loam Marmot','Arc Vole','Breeze Finch','Moss Hedgehog'],
            rare:['Thorn Stag','Bramble Capybara','Terra Porcupine']},
        {standard:['Forest Hawk','Pine Owl','Leaf Monkey','Storm Shrike','Kite Magpie'],
            rare:['Silver Owl','Bamboo Ape','Night Panther','Mist Lynx']},
        {standard:['Red Fox','Wild Boar','Tiny Wolf','Moss Hedgehog','Cinder Moth'],
            rare:['Crimson Fox','Young Direwolf','Bristle Boar','Stoneback Tapir']},
    ],
    'reedglass-road': [
        {standard:['River Otter','Brook Newt','Pebble Crab'],
            rare:['Tide Otter','Tidal Mink']},
        {standard:['Reed Heron','White Crane','Blue Frog','Marsh Eel'],
            rare:['Pearl Crane','Azure Toad','Mossback Toad']},
        {standard:['Stone Turtle','Mud Toad','Brook Newt','Pebble Crab'],
            rare:['Ironback Turtle','Mossback Toad']},
    ],
    'embervault-road': [
        {standard:['Red Fox','Ashen Crow','Cinder Moth','Spark Shrew','Storm Shrike'],
            rare:['Crimson Fox','Ember Ocelot','Pyre Kestrel','Ashwing Raven']},
        {standard:['Ashen Crow','Iron Beetle','Cinder Rat','Clay Tortoise','Desert Lizard','Dust Swift'],
            rare:['Ashwing Raven','Steel Beetle','Cinder Weasel','Blaze Caracal','Glass Serpent']},
        {standard:['Rock Badger','Flint Jackal','Gravel Pangolin','Shadow Bat','Cliff Swallow','Stone Turtle'],
            rare:['Granite Badger','Quartz Aardvark','Granite Wombat','Terra Porcupine','Duskwings Bat']},
    ],
    'saltwake-road': [
        {standard:['Tide Minnow','Pebble Crab','River Otter'],
            rare:['Tidal Mink','Brine Cormorant','Tide Otter']},
        {standard:['Storm Gull','Cliff Swallow','Gravel Pangolin'],
            rare:['Stormfin Gull','Zephyr Osprey','Gust Tern','Drift Albatross','Arc Buzzard']},
        {standard:['Dust Swift','Storm Gull','Zap Quail','Arc Vole','Spark Shrew'],
            rare:['Squall Plover','Thunder Jerboa','Volt Polecat']},
    ],
    'skyweir-road': [
        {standard:['Snow Rabbit','Frost Cub','Loam Marmot','Glide Sparrow'],
            rare:['Frost Hare','Frostbite Cub','Surge Stoat']},
        {standard:['Tiny Wolf','Pine Owl','Red Fox','Frost Cub'],
            rare:['Young Direwolf','Silver Owl','Crimson Fox','Frostbite Cub']},
        {standard:['Snow Rabbit','Breeze Finch','Glide Sparrow','Cliff Swallow'],
            rare:['Frost Hare','Sky Falcon','Cyclone Harrier','Surge Stoat']},
    ],
};
/** Every species that feeds in a district, on its road or beyond it. Great visitors are left out. */
export function districtSpecies(road:string,district:number):Set<string>{
    const names=[...(pools[road+'-road']??[]),...[...FRONTIER_AREAS.values()].flatMap(area=>area.district===district&&area.wild?[area.wild]:[])]
        .flatMap(pool=>[...pool.standard,...pool.rare]);
    return new Set(names.flatMap(name=>templateByName.get(name)??[]));
}
const templateByName=new Map(Object.entries(PET_CATALOG).map(([id,pet])=>[pet.name,id]));

/** One draw a day for the whole region, at the Cedar House clearing's odds. */
export function rollGreatVisitor(pick:(upperExclusive:number)=>number):'none'|'legendary'|'mythic'{
    const ticket=pick(GREAT_TICKETS);
    return ticket<MYTHIC_TICKETS?'mythic':ticket<LEGENDARY_TICKETS?'legendary':'none';
}
export const isRestingPlace=(area:string)=>!!FRONTIER_AREAS.get(area)?.wild?.sanctum;

/** Draw rarity once per slot, then choose within that habitat and tier. The sky decides which species are about,
 *  and the ground decides how strong they are. */
export function rollMeadowVisit(area:string, pick:(upperExclusive:number)=>number, sky?:JourneySky, great?:'none'|'legendary'|'mythic'|'met', champion=false){
    const look=FRONTIER_AREAS.get(area)?.look,cave=look==='cave'||look==='ruin';
    const rareSlots=rollRareSlots(()=>pick(100));
    const templates=Array.from({length:WILD_SLOTS},(_,slot)=>{
        const habitat=pools[area]?.[slotGroup(slot)]??FRONTIER_AREAS.get(area)!.wild!;
        const names=rareSlots.includes(slot)?habitat.rare:habitat.standard;
        if(!sky)return templateByName.get(names[pick(names.length)])!;
        const pool=speciesUnderSky(names.map(name=>{const id=templateByName.get(name)!;return {id,element:String(PET_CATALOG[id].element)};}),sky,cave);
        return pool[pick(pool.length)].id;
    });
    const all=templates.map((_,slot)=>slot);
    const elders=all.filter(()=>pick(100)<ELDER_PERCENT);
    const colors=all.filter(()=>rollChromatic(pick(PET_CHROMATIC_DENOMINATOR)));
    // A resting place: on a rare day one great companion takes the last feeding ground.
    // It waits for the first resting place that suits it, and is met only once that day.
    const sanctum=FRONTIER_AREAS.get(area)?.wild?.sanctum;
    const guests=great==='legendary'||great==='mythic'?sanctum?.[great]:undefined;
    let visit={rareSlots,templates,elders,colors};
    if(guests?.length){
        const last=WILD_SLOTS-1;
        templates[last]=templateByName.get(guests[pick(guests.length)])!;
        visit={rareSlots:rareSlots.filter(slot=>slot!==last),templates,elders:elders.filter(slot=>slot!==last),colors};
    }
    // Levels come last: they read the finished set, and every draw above keeps its place and its odds.
    return {...visit,levels:rollWildLevels(area,{...visit,night:sky?.night},pick,champion)};
}
const GREAT_TICKETS=10_000,MYTHIC_TICKETS=1,LEGENDARY_TICKETS=101;
