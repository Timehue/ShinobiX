/** Keeper, then two visitor stops, authored against the full painted floors.
 * Keep the shrine lamps visible and leave room between portrait/name stacks.
 * Heartwood retains its established lamp-tending interaction positions. */
export const SHRINE_STANDING_SPOTS:Readonly<Record<number,readonly[number,number,number]>>={
    4:[58,67,69],31:[109,120,124],23:[85,122,125],56:[13,38,43],
    // 2026-12-28: 4:82, 31:121, 23:97 and 56:42 stood behind the world painting's trees; one step clear
// (4's went to 69, since 81 is the red pillar shrine's solid base).
    // Watchruin (2026-12 world painting): the keeper at the foot of the shrine stair, visitors either
    // side of it, clear of the south wall and the hut they used to stand on.
    44:[114,112,128],
};
export const shrineStandingSpots=(sector:number):readonly number[]=>SHRINE_STANDING_SPOTS[sector]??[];
/** Name stacks need horizontal space too. Other resting routines wait beyond
 * the ceremony group; walking across its public approach remains allowed. */
export const clearOfShrinePosts=(sector:number,tile:number)=>shrineStandingSpots(sector).every(post=>Math.abs(tile%12-post%12)>=3||Math.abs(Math.floor(tile/12)-Math.floor(post/12))>=2);
