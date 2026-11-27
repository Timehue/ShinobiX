import {PET_CATALOG} from '../pet/_catalog.js';
import {rollRareSlots,slotGroup,WILD_SLOTS} from '../../shared/first-pact-meadows.js';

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
const templateByName=new Map(Object.entries(PET_CATALOG).map(([id,pet])=>[pet.name,id]));

/** Draw rarity once per slot, then choose uniformly within that habitat and tier. */
export function rollMeadowVisit(area:string, pick:(upperExclusive:number)=>number){
    const rareSlots=rollRareSlots(()=>pick(100));
    const templates=Array.from({length:WILD_SLOTS},(_,slot)=>{
        const habitat=pools[area][slotGroup(slot)];
        const pool=rareSlots.includes(slot)?habitat.rare:habitat.standard;
        return templateByName.get(pool[pick(pool.length)])!;
    });
    return {rareSlots,templates};
}
