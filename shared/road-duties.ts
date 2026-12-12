import { sectorRegionKey } from "./sector-geo.js";

type Duty = { routes: Record<string, number[]>; titles: string[] };

/** Named travelers are available to fill a matching encounter at one stop per
 * shift. Other encounters are locals. Titles run coast, woodland, mountain,
 * settlement, frontier and two relief jobs for a second worker on one board. */
export const roadDuties: Record<string, Duty> = {
    merchant: {
        routes: { "Miko of the Pack": [2,8,7], "Suri Lantern-Hands": [64,56], "Jin the Mule": [61,40,41], "Tama Roadstall": [45] },
        titles: ["Pier Chandler", "Herb Trader", "Pass Outfitter", "Market Trader", "Caravan Supplier", "Charm Seller", "Mule Trader"],
    },
    medic: {
        routes: { "Nurse Enka": [2], "Field Medic Ren": [34,35], "Old Stitch": [60], "Sister Koma": [15] },
        titles: ["Harbor Medic", "Herbalist", "Rescue Medic", "Ward Nurse", "Field Surgeon", "Relief Medic", "Bandage Keeper"],
    },
    tracker: {
        routes: { "Ibo the Tracker": [10,11], "Kana Reed-Eyes": [5,6], "Old Pawprint": [27], "Shin of the Bent Grass": [63,25] },
        titles: ["Reed Scout", "Forest Tracker", "Snow Tracker", "Trail Guide", "Ridge Scout", "Sign Reader", "Path Surveyor"],
    },
    pilgrim: {
        routes: { "Brother Yuki": [31], "Brother Mibu": [56], "Wandering Aki": [17,23], "Old Doteki": [15] },
        titles: ["Tide Watcher", "Grove Visitor", "Pass Traveler", "Shrine Visitor", "Vigil Keeper", "Offering Bearer", "Lamp Lighter"],
    },
    sage: {
        routes: { "Hermit Kaede": [12], "The Grey Ascetic": [32], "Master Tobei": [44], "Sister Uzune": [64] },
        titles: ["Harbor Sage", "Grove Sage", "Mountain Sage", "Road Sage", "Border Sage", "Traveling Sage", "Shrine Sage"],
    },
    gambler: {
        routes: { "Miraa the Sly": [24], "Old Tatsu": [8], "Kael of Sixes": [52] },
        titles: ["Dock Dealer", "Woodland Player", "Pass Dealer", "Tea Table Regular", "Camp Dealer", "Card Sharp", "Traveling Dealer"],
    },
    patrol: {
        routes: { "Storm Road Patrol": [1,8], "Ashen Border Patrol": [9,10], "Frostfang Scout": [26,35], "Moonshadow Sentry": [17] },
        titles: ["Harbor Patrol", "Forest Sentry", "Pass Sentry", "Road Patrol", "Border Watch", "Relief Sentry", "Watch Captain"],
    },
    bandit: {
        routes: { "Kano Two-Blades": [38], "Genta Red-Sash": [45], "Saito the Cinder": [58], "Renga of the Waste": [53], "Hibiki the Restless": [59] },
        titles: ["Cargo Thief", "Woodland Raider", "Pass Raider", "Highway Thief", "Caravan Raider", "Toll Bandit", "Road Brigand"],
    },
    nightblade: {
        routes: { "Sumi of the Unlit Road": [55], "Hollow-Moon Kaito": [23], "Nightjar Reiko": [20], "Oboro Three-Shadows": [19], "Tsukika the Quiet Blade": [64] },
        titles: ["Low Tide Stalker", "Canopy Stalker", "Snow Stalker", "Night Prowler", "Ash Stalker", "Night Runner", "Night Stalker"],
    },
    angler: {
        routes: { "Nao of the Long Line": [18], "Reed-Hat Sora": [6], "Old Net Kiyo": [2], "Tide-Reader Mio": [22] },
        titles: ["Net Mender", "Stream Angler", "Ice Angler", "Local Angler", "Bank Angler"],
    },
    rivalMiner: {
        routes: { "Old Ganzo Ironhand": [29], "Gravel-Tooth Benzo": [38], "Seam-Boss Tetsu": [58], "Pickaxe Hiru": [10] },
        titles: ["Cliff Miner", "Vein Scout", "Glacier Miner", "Quarry Hand", "Ash Prospector"],
    },
};

export function dutyNames(role: string): string[] {
    const duty = roadDuties[role];
    return [...Object.keys(duty.routes), ...duty.titles];
}

export function routeStop(route: number[], bucket: number): number {
    if (route.length === 1) return route[0];
    const last = route.length - 1;
    return route[last - Math.abs(last - (bucket % (last * 2)))];
}

const district: Record<string, number> = {
    stormveil: 0, ashenleaf: 1, moonshadow: 1, frostfang: 2, frostborder: 2, midlands: 3, castle: 3, festival: 3,
};

export function onDutyName(role: string, sector: number, bucket: number, drawn: string, earlier: readonly { name: string }[] = []): string {
    const duty = roadDuties[role];
    if (!duty) return drawn;
    const free = (name: string) => !earlier.some(w => w.name === name);
    const worker = Object.keys(duty.routes).find(name => routeStop(duty.routes[name], bucket) === sector && free(name));
    if (worker) return worker;
    const local = duty.titles[district[sectorRegionKey(sector) ?? ""] ?? 4];
    return free(local) ? local : duty.titles.slice(5).find(free) ?? local;
}
