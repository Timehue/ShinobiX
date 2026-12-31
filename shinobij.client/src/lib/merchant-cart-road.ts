import { sharedRoad, tracedLine, type RoadLine } from '../../../shared/merchant-road';
import { sectorExits } from '../../../shared/sector-links';
import { CASTLE_SECTORS, sectorArtKey } from '../../../shared/sector-geo';
import { SECTOR_FLOOR_LAYOUTS } from '../../../shared/sector-floor-layouts';

/** The middle of every painted road, traced from the world art by art-source/merchant-cart-v1/trace_roads.py. */
const ROADS = 'roads-aff7eb44df.json';
/** Sector, then "tile-tile" of the two exits, then column and row in hundredths of a tile. */
export type Traced = Record<string, Record<string, number[]>>;

let loading: Promise<Traced> | undefined;
export const tracedRoads = (): Promise<Traced> => loading ??= fetch(`/world-figures/cart/${ROADS}`)
    .then((reply) => { if (!reply.ok) throw new Error('No road lines'); return reply.json() as Promise<{ roads: Traced }>; })
    .then((file) => file.roads)
    .catch((error) => { loading = undefined; throw error; });

/** The painted road between two exits. Every road he can take is traced; without one he keeps to a straight line. */
function lineBetween(traced: Traced, sector: number, from: number, to: number): RoadLine {
    const ahead = traced[sector]?.[`${from}-${to}`], back = traced[sector]?.[`${to}-${from}`];
    return tracedLine(ahead ?? back ?? [from, to].flatMap((tile) => [tile % 12 * 100, Math.floor(tile / 12) * 100]), !ahead && !!back);
}

/** The road he is on in this sector, and how far along it the choice of the next one is still open. */
export function cartRoad(traced: Traced, sector: number, previous: number | null, next: number | null): { line: RoadLine; fork: number } {
    const exits = sectorExits(sector), gate = SECTOR_FLOOR_LAYOUTS[sectorArtKey(sector)]?.village?.approach;
    let out = exits.find((exit) => exit.destinationSector === next), into = exits.find((exit) => exit.destinationSector === previous);
    // A trip begins at a village's gate, or else on the road from Central. It ends in front of the gate, or else on any road out.
    const begins = !into && gate !== undefined ? gate : null;
    if (!into && begins === null) into = exits.find((exit) => exit !== out && CASTLE_SECTORS.includes(exit.destinationSector)) ?? exits.find((exit) => exit !== out);
    if (!out && gate === undefined) out = exits.find((exit) => exit !== into);
    const from = begins ?? into?.tile ?? 66;
    if (!out) return { line: lineBetween(traced, sector, from, gate ?? 66), fork: Infinity };
    const line = lineBetween(traced, sector, from, out.tile);
    const others = exits.filter((exit) => exit !== into && exit !== out && exit.tile !== from).map((exit) => lineBetween(traced, sector, from, exit.tile));
    return { line, fork: others.length ? sharedRoad([line, ...others]) : line.length / 2 };
}
