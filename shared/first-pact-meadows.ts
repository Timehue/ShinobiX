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
export const roadMeadows = (area: string) => meadows[area] ?? [];
export const WILD_ARRIVAL_GRACE_MS = 3200;
export const wildRespawnMs = null; // Re-entering the area starts a new visit.
export function meadowSlot(area: string, slot: number) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= 5) return;
    const group = slot < 2 ? 0 : slot < 4 ? 1 : 2;
    const home = roadMeadows(area)[group];
    if (!home) return;
    const bird = group === 1;
    return {slot, group, home, bird, template:bird?'standard-33':'standard-1',
        rarity:'standard' as const, disposition:bird?'territorial':group===0?'wary':'calm'};
}
export function inMeadow(home:Point,x:number,y:number,radius:number) {
    return Math.hypot(x-home[0],y-home[1]) <= radius;
}
