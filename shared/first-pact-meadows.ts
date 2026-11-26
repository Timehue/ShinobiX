/** Meadows accessible from the road. Each center is on the field side of a straight stretch. */
type Point = readonly [number, number];
const meadows: Record<string, readonly Point[]> = {
    'floodbell-road': [[37,21],[79,31],[125,41]],
    'lanternwood-road': [[37,32],[75,72],[125,30]],
    'reedglass-road': [[37,25],[80,28],[121,60]],
    'embervault-road': [[37,22],[81,52],[115,29]],
    'saltwake-road': [[38,30],[84,33],[128,42]],
    'skyweir-road': [[37,33],[77,8],[125,69]],
};
// The same template identifies the animal on the field and in the server-sealed binding.
export const meadowSpecies = {
    rabbit:{name:'Snow Rabbit',template:'standard-1',scale:.76},
    heron:{name:'Reed Heron',template:'standard-33',scale:.82},
    fox:{name:'Red Fox',template:'standard-0',scale:.79},
    hawk:{name:'Forest Hawk',template:'standard-3',scale:.82},
    otter:{name:'River Otter',template:'standard-4',scale:.68},
    turtle:{name:'Stone Turtle',template:'standard-5',scale:.67},
    crow:{name:'Ashen Crow',template:'standard-7',scale:.68},
} as const;
const groups:Record<string,readonly (keyof typeof meadowSpecies)[]>={
    'floodbell-road':['rabbit','heron','rabbit'],
    'lanternwood-road':['rabbit','hawk','fox'],
    'reedglass-road':['otter','heron','turtle'],
    'embervault-road':['fox','crow','turtle'],
    'saltwake-road':['otter','heron','otter'],
    'skyweir-road':['rabbit','fox','rabbit'],
};
export const roadMeadows = (area: string) => meadows[area] ?? [];
export const WILD_ARRIVAL_GRACE_MS = 3200;
export const wildRespawnMs = null; // Re-entering the area starts a new visit.
export function meadowSlot(area: string, slot: number) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= 5) return;
    const group = slot < 2 ? 0 : slot < 4 ? 1 : 2;
    const home = roadMeadows(area)[group];
    if (!home) return;
    const species=groups[area][group];
    return {slot,group,home,species,...meadowSpecies[species],rarity:'standard' as const,
        disposition:group===1?'territorial':group===0?'wary':'calm'};
}
export function inMeadow(home:Point,x:number,y:number,radius:number) {
    return Math.hypot(x-home[0],y-home[1]) <= radius;
}
