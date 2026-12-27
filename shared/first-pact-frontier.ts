// The frontier is everything off the six shrine roads: byways, caves, hamlets
// and the people in them. Each district has one data file. This module turns
// that data into walkable plans, sites, trainers and requests. It imports no
// values from the journey modules, so both of them can read it at load time.
import type { JourneyEncounter, JourneyProgress, JourneyTier } from './first-pact-journey.js';
import type { JourneySite, Tile } from './first-pact-journey-world.js';
import type { SiteFixture } from './first-pact-site-tiles.js';
import floodbell from './first-pact-frontier/floodbell.json';
import lanternwood from './first-pact-frontier/lanternwood.json';
import reedglass from './first-pact-frontier/reedglass.json';
import embervault from './first-pact-frontier/embervault.json';
import saltwake from './first-pact-frontier/saltwake.json';
import skyweir from './first-pact-frontier/skyweir.json';
import crown from './first-pact-frontier/crown.json';

export type FrontierElement = 'Fire' | 'Water' | 'Earth' | 'Wind' | 'Lightning';
export const FRONTIER_ART: Record<FrontierElement, string> = {
    Fire: 'Kindle', Water: 'Undertow', Earth: 'Excavate', Wind: 'Gust', Lightning: 'Spark',
};
/** Every listed condition must hold. `seal` is a restored shrine by district. */
export type FrontierNeed = {
    cleared?: string[]; scenes?: string[]; done?: string[]; opened?: string[]; started?: string[];
    seal?: number; champion?: boolean;
};
export type FrontierLook = 'cave' | 'mine' | 'wood' | 'marsh' | 'shore' | 'ridge' | 'ruin' | 'hamlet' | 'house' | 'fen' | 'heath';
type Carve =
    | ['room' | 'water' | 'rock' | 'meadow', number, number, number, number]
    | ['rect' | 'block' | 'grass' | 'foot', number, number, number, number]
    | ['ledge', number[][], 's' | 'e' | 'w']
    | ['fence', number[][]]
    | ['path' | 'trail' | 'boards', number[][], number?];
export type FrontierPerson = {
    id: string; name: string; at: number[]; face?: number[];
    /** A cast figure, or 'beast:' and a species id for an animal. */
    text: string; after?: string; figure?: string; needs?: FrontierNeed; gone?: FrontierNeed; scene?: string;
    /** A bedroll or porch: talking here saves the rest point. */
    refuge?: boolean;
    /** Sells road supplies. The stock is a list of item ids from the main shop. */
    stock?: string[];
};
export type FrontierTrainer = {
    id: string; name: string; at: number[]; face?: number[];
    /** Looks along this bearing and stops a traveler who crosses it. */
    watch?: 'n' | 's' | 'e' | 'w';
    level: number; tier?: JourneyTier; format?: '1v1' | '2v2'; size?: number; award?: number;
    elements?: FrontierElement[]; roles?: string[]; lead?: string; growth?: number;
    intro: string; win: string; loss: string; figure?: string;
    needs?: FrontierNeed; gone?: FrontierNeed; scene?: string; winScene?: string;
};
export type FrontierFind = {
    id: string; name: string; at: number[]; face?: number[]; text: string;
    /** What the traveler takes: a supply for the camp book, or a named thing a request asks for. */
    gives?: 'meal' | 'charm'; needs?: FrontierNeed; art?: string;
};
/** A board to read. It stands on its tile like a person does. */
export type FrontierSign = { id: string; name?: string; at: number[]; face?: number[]; text: string; art?: string };
export type FrontierObstacle = { element: FrontierElement; name: string; text: string; opened: string };
export type FrontierLink = {
    a: [area: string, x: number, y: number]; b: [area: string, x: number, y: number];
    out: string; back: string; needs?: FrontierNeed; lock?: string; obstacle?: FrontierObstacle;
    /** Where the trail cairn stands when that end is in a town or shrine road built before the frontier. */
    markA?: [x: number, y: number]; markB?: [x: number, y: number];
};
export type FrontierWild = {
    /** Companion names from the catalog. Three feeding grounds share the two lists. */
    standard: string[]; rare: string[]; meadows: number[][];
    terrain?: 'meadow' | 'forest' | 'scree';
    /** A sanctum: when the day's one great visitor settles here, it takes the last feeding ground. */
    sanctum?: { legendary: string[]; mythic?: string[] };
};
export type FrontierArea = {
    id: string; name: string; look: FrontierLook; size: [number, number];
    carve?: Carve[]; rows?: string[]; marks?: string[]; props?: SiteFixture[]; signs?: FrontierSign[];
    people?: FrontierPerson[]; trainers?: FrontierTrainer[]; finds?: FrontierFind[];
    wild?: FrontierWild; arrivalScene?: string; indoors?: boolean;
    /** Painted ground fitted over the plan: art name and its extent in tiles. */
    plate?: [art: string, x: number, y: number, width: number, height: number];
    blurb: string;
    /** A shrine road cut like a byway. Its story stops keep their ids and lines; only their tiles are written here.
     *  `ends` names the door you come in by and the door to the shrine town. */
    road?: { ends: string[]; sites: Record<string, RoadSpot> };
};
/** Where a road's story stop or door stands: the tile to stand on, the figure's own tile, its bearing. */
export type RoadSpot = { tile: number[]; paint?: number[]; watch?: number[]; forage?: number[] };
export type RequestStep = {
    kind: 'talk' | 'find' | 'win' | 'art';
    at: [area: string, site: string];
    hint: string; text: string; element?: FrontierElement; say?: string;
};
export type FrontierRequest = {
    id: string; name: string; giver: [area: string, site: string];
    needs?: FrontierNeed; offer: string; steps: RequestStep[]; thanks: string; log: string;
    reward: { meals?: number; charms?: number; xp?: number; keepsake?: string };
    /** Part of the Severed Hand story. Shown under its own heading in the journal. */
    hand?: boolean;
};
export type FrontierDistrict = { district: number; areas: FrontierArea[]; links: FrontierLink[]; requests: FrontierRequest[] };
export type FrontierState = {
    requests?: Record<string, number>; done?: string[]; finds?: string[]; opened?: string[];
    visited?: string[]; keepsakes?: string[];
};

export const FRONTIER: FrontierDistrict[] = [floodbell, lanternwood, reedglass, embervault, saltwake, skyweir, crown] as unknown as FrontierDistrict[];
export const FRONTIER_AREAS = new Map<string, FrontierArea & { district: number }>();
export const FRONTIER_REQUESTS = new Map<string, FrontierRequest & { district: number }>();
for (const file of FRONTIER) {
    for (const area of file.areas) FRONTIER_AREAS.set(area.id, { ...area, district: file.district });
    for (const request of file.requests) FRONTIER_REQUESTS.set(request.id, { ...request, district: file.district });
}
export const frontierArea = (id: string) => FRONTIER_AREAS.get(id);
/** Shrine roads already cut to the current plan. */
export const RECUT_ROADS = [...FRONTIER_AREAS.values()].filter(area => area.road).map(area => area.id);

type Growth = [art: string, width: number, height: number];
const LOOKS: Record<FrontierLook, { wall: string; floor: string; path: string; trees?: Growth[]; low?: Growth[] }> = {
    cave: { wall: '#', floor: 'r', path: 'e' },
    mine: { wall: '#', floor: 'r', path: 'e' },
    ruin: { wall: '#', floor: 's', path: 'e' },
    wood: { wall: 'G', floor: 'g', path: 'e', trees: [['cedar', 3.7, 4.5], ['broadleaf', 3.9, 4.6], ['hatchery-alder', 3.6, 4.4]], low: [['kit:bush', 1.7, 1.5], ['kit:bush', 1.4, 1.25], ['echo-gorse', 1.6, 1.3]] },
    hamlet: { wall: 'G', floor: 'g', path: 'e', trees: [['broadleaf', 3.9, 4.6], ['cedar', 3.7, 4.5]], low: [['kit:bush', 1.7, 1.5], ['kit:bush', 1.4, 1.25]] },
    house: { wall: '|', floor: 'w', path: 't' },
    marsh: { wall: '~', floor: 'g', path: 'e' },
    fen: { wall: '~', floor: 'g', path: 'e' },
    shore: { wall: '~', floor: 'e', path: 'g' },
    // Dry quarry upland: spoil banks, ash and gorse. No timber grows on it.
    heath: { wall: 'G', floor: 'g', path: 'e', low: [['kit:boulder', 1.5, 1.2], ['echo-gorse', 1.6, 1.3], ['echo-cut-blocks', 1.7, 1.3]] },
    ridge: { wall: '*', floor: 'n', path: 'e', trees: [['snow-pine', 2.7, 3.8]], low: [['kit:boulder', 1.5, 1.2], ['snow-pine', 1.5, 2.1]] },
};
export const frontierLook = (look: FrontierLook) => LOOKS[look];
/** A stable value in [0,1) for a cell. Plans, trees and wild rolls all read it. */
export function frontierNoise(x: number, y: number, salt = 0) {
    let n = Math.imul(x * 374761393 + y * 668265263 + salt * 2147483647, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function cardinal(vertices: number[][]): Tile[] {
    const out: Tile[] = [[vertices[0][0], vertices[0][1]]];
    for (const [x, y] of vertices.slice(1)) {
        let [cx, cy] = out[out.length - 1];
        const dx = x - cx, dy = y - cy, total = Math.abs(dx) + Math.abs(dy);
        let ex = 0;
        for (let i = 0; i < total; i++) {
            // Spread the two axes evenly, one cardinal step at a time.
            const wantX = Math.round((i + 1) * Math.abs(dx) / total);
            if (wantX > ex) { cx += Math.sign(dx); ex++; } else cy += Math.sign(dy);
            out.push([cx, cy]);
        }
    }
    return out;
}
type Plan = { rows: string[]; marks: string[]; props: SiteFixture[]; stops: JourneySite[]; beds: Tile[]; look: FrontierLook };
const plans = new Map<string, Plan>();
const LAND = 'rgsnewt';
/**
 * Cut the plan. `rows` is what the ground is; `marks` is what stands on it:
 * g tall grass, s e w a ledge that drops that way, f a fence.
 */
function carveRows(area: FrontierArea): { rows: string[]; marks: string[]; feet: Tile[] } {
    const [w, h] = area.rows ? [area.rows[0].length, area.rows.length] : area.size, look = LOOKS[area.look];
    const grid = area.rows ? area.rows.map(row => [...row]) : Array.from({ length: h }, () => Array<string>(w).fill(look.wall));
    const marks = Array.from({ length: h }, (_, y) => [...(area.marks?.[y] ?? '').padEnd(w, ' ')]);
    const feet: Tile[] = [];
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
    const set = (x: number, y: number, cell: string) => { if (inside(x, y)) { grid[y][x] = cell;marks[y][x] = ' '; } };
    const land = (x: number, y: number) => inside(x, y) && LAND.includes(grid[y][x]);
    const oval = (cx: number, cy: number, rx: number, ry: number, rough: number, paint: (x: number, y: number) => void) => {
        for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
            const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
            if (d <= 1 + (frontierNoise(x, y, w) - .5) * rough) paint(x, y);
        }
    };
    for (const op of area.carve ?? []) {
        if (op[0] === 'rect' || op[0] === 'block' || op[0] === 'grass' || op[0] === 'foot') {
            for (let y = op[2]; y < op[2] + op[4]; y++) for (let x = op[1]; x < op[1] + op[3]; x++) {
                if (op[0] === 'rect') set(x, y, look.floor);
                else if (op[0] === 'block') set(x, y, look.wall);
                else if (op[0] === 'foot') { if (land(x, y) || inside(x, y) && grid[y][x] === 'b') feet.push([x, y]); }
                else if (land(x, y)) marks[y][x] = 'g';
            }
            continue;
        }
        if (op[0] === 'room' || op[0] === 'water' || op[0] === 'rock' || op[0] === 'meadow') {
            const kind = op[0];
            oval(op[1], op[2], op[3], op[4], kind === 'rock' ? .2 : .36, (x, y) => {
                set(x, y, kind === 'room' ? look.floor : kind === 'water' ? '~' : kind === 'meadow' ? 'g' : look.wall);
                if (kind === 'meadow' && inside(x, y)) marks[y][x] = 'g';
            });
            continue;
        }
        if (op[0] === 'ledge') {
            // A ledge is ground you can only step onto, and off, the way it drops.
            for (const [x, y] of cardinal(op[1])) if (inside(x, y)) { grid[y][x] = look.floor;marks[y][x] = op[2]; }
            continue;
        }
        if (op[0] === 'fence') {
            for (const [x, y] of cardinal(op[1])) if (land(x, y)) { marks[y][x] = 'f';feet.push([x, y]); }
            continue;
        }
        const [kind, line, width] = op as ['path' | 'trail' | 'boards', number[][], number?];
        const cell = kind === 'path' ? look.floor : kind === 'trail' ? look.path : 'b', radius = width ?? (kind === 'path' ? 1 : 0);
        for (const [x, y] of cardinal(line)) for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy > radius * radius + 1) continue;
            // A footpath is laid on ground that is already there. It does not cut new ground.
            if (kind === 'trail' && !land(x + dx, y + dy)) continue;
            set(x + dx, y + dy, cell);
        }
    }
    return { rows: grid.map(row => row.join('')), marks: marks.map(row => row.join('')), feet };
}
const floorCell = (cell: string | undefined) => !!cell && cell.length === 1 && 'wtsbgnerpd:'.includes(cell);
const bearings: Record<string, Tile> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

export function frontierEncounterId(area: string, trainer: string) { return area + '-' + trainer; }

/** The walkable plan of a frontier area, with its fittings and the people who stand in it. */
export function frontierPlan(id: string): Plan | undefined {
    const saved = plans.get(id);
    if (saved) return saved;
    const area = FRONTIER_AREAS.get(id);
    if (!area) return;
    const { rows, marks, feet } = carveRows(area), look = LOOKS[area.look];
    const props: SiteFixture[] = [...(area.props ?? [])], stops: JourneySite[] = [], beds: Tile[] = [...feet];
    const open = (x: number, y: number) => floorCell(rows[y]?.[x]);
    const taken = new Set<string>();
    const stand = (at: number[], face: number[] | undefined, what: string): { paint: Tile; approach: Tile } => {
        const paint: Tile = [at[0], at[1]];
        const approach = face ? [face[0], face[1]] as const
            : ([[0, 1], [-1, 0], [1, 0], [0, -1]] as const).map(([dx, dy]) => [at[0] + dx, at[1] + dy] as const)
                .find(([x, y]) => open(x, y) && !taken.has(x + ',' + y));
        if (!approach) throw new Error(area.id + ': nowhere to stand beside ' + what);
        taken.add(paint.join(','));beds.push(paint);
        return { paint, approach };
    };
    for (const person of area.people ?? []) taken.add(person.at.join(','));
    for (const trainer of area.trainers ?? []) taken.add(trainer.at.join(','));
    for (const find of area.finds ?? []) taken.add(find.at.join(','));
    for (const sign of area.signs ?? []) taken.add(sign.at.join(','));
    for (const person of area.people ?? []) {
        const { paint, approach } = stand(person.at, person.face, person.name);
        stops.push({
            id: person.id, kind: person.refuge ? 'refuge' : 'person', name: person.name, tile: approach, paint, approach,
            text: person.text, after: person.after, scene: person.scene,
            style: person.figure?.startsWith('beast:') ? person.figure : person.figure ? 'cast:' + person.figure : undefined,
            needs: person.needs, gone: person.gone, stock: person.stock,
        });
    }
    for (const trainer of area.trainers ?? []) {
        const watch = trainer.watch && bearings[trainer.watch];
        const face = trainer.face ?? (watch ? [trainer.at[0] + watch[0], trainer.at[1] + watch[1]] : undefined);
        const { paint, approach } = stand(trainer.at, face, trainer.name);
        stops.push({
            id: trainer.id, kind: 'battle', name: trainer.name, tile: approach, paint, approach,
            encounter: frontierEncounterId(area.id, trainer.id), text: trainer.intro, after: trainer.win,
            scene: trainer.scene, style: trainer.figure ? 'cast:' + trainer.figure : undefined,
            needs: trainer.needs, gone: trainer.gone, ...(watch ? { watch } : {}),
        });
    }
    for (const find of area.finds ?? []) {
        const { paint, approach } = stand(find.at, find.face, find.name);
        stops.push({ id: find.id, kind: 'sign', name: find.name, tile: approach, paint, approach, text: find.text,
            style: 'find:' + (find.art ?? 'mail'), needs: find.needs, find: find.gives ?? 'thing' });
    }
    for (const sign of area.signs ?? []) {
        const { paint, approach } = stand(sign.at, sign.face, sign.name ?? 'a signpost');
        stops.push({ id: sign.id, kind: 'sign', name: sign.name ?? (sign.art === 'frontier-marks#5' ? 'Tally board' : 'Signpost'), tile: approach, paint, approach, text: sign.text,
            style: 'find:' + (sign.art ?? 'kit:sign') });
    }
    for (const [y, row] of marks.entries()) for (let x = 0; x < row.length; x++) {
        if (row[x] !== 'f') continue;
        // Rails run along a row. Up a column only the posts show.
        props.push(row[x - 1] === 'f' || row[x + 1] === 'f' ? ['kit:fence', x, y, 1.16, 1.16] : ['kit:post', x, y, 1.05, 1.05]);
    }
    if (look.trees) {
        // Stand timber on the blocked ground near the open ground, thick enough to read as a wall.
        const authored = props.length;
        const near = (x: number, y: number, r: number) => {
            for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (open(x + dx, y + dy)) return true;
            return false;
        };
        for (let y = 1; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
            if (rows[y][x] !== look.wall || (x + y) % 2 || !near(x, y, 5)) continue;
            if (frontierNoise(x, y, 7) > (near(x, y, 2) ? .86 : .58)) continue;
            if (props.slice(0, authored).some(([, px, py, pw, ph]) => Math.abs(px - x) < pw / 2 + 1 && y <= py + 1 && y > py - ph)) continue;
            // Timber just south of open ground would hide it. Low growth stands there instead.
            let hides = false;
            for (let dy = 1; dy <= 3 && !hides; dy++) for (let dx = -1; dx <= 1; dx++) if (open(x + dx, y - dy)) hides = true;
            const kinds = hides ? look.low ?? look.trees : look.trees;
            const [art, width, height] = kinds[Math.floor(frontierNoise(x, y, 11) * kinds.length)];
            const scale = .82 + frontierNoise(x, y, 13) * .36;
            props.push([art, x, y, width * scale, height * scale]);
        }
        props.sort((a, b) => a[2] - b[2]);
    }
    const plan = { rows, marks, props, stops, beds, look: area.look };
    plans.set(id, plan);
    return plan;
}

const trainerLevel = (district: number, level: number) => Math.min(99, 1 + district * 15 + level);
/** Every frontier trainer as a road encounter. They never lift the training limit. */
export const FRONTIER_ENCOUNTERS: (JourneyEncounter & { area: string })[] = FRONTIER.flatMap(file => file.areas.flatMap(area =>
    (area.trainers ?? []).map(trainer => ({
        id: frontierEncounterId(area.id, trainer.id), area: area.id, district: file.district, kind: 'trail' as const,
        name: trainer.name, tier: trainer.tier ?? (trainer.level >= 9 ? 'warrior' : 'scrapper'),
        // Someone who waits for the champion fights at the champion's level, wherever they stand.
        level: trainerLevel(trainer.needs?.champion ? FRONTIER.length - 1 : file.district, trainer.level), award: trainer.award ?? 1,
        roles: trainer.roles ?? [], growthShareBonus: trainer.growth ?? 0,
        intro: trainer.intro, win: trainer.win, loss: trainer.loss,
        format: trainer.format ?? '1v1', size: trainer.size ?? 3, elements: trainer.elements, lead: trainer.lead,
        after: trainer.needs?.cleared, winScene: trainer.winScene,
    }))));

function sealed(j: JourneyProgress, district: number, roads: readonly { id: string }[]) {
    return Boolean(roads[district] && j.cleared.includes(roads[district].id + '-keeper'));
}
export function frontierMeets(j: JourneyProgress, need: FrontierNeed | undefined, roads: readonly { id: string }[]) {
    if (!need) return true;
    const f = j.frontier ?? {};
    return (need.cleared ?? []).every(id => j.cleared.includes(id))
        && (need.scenes ?? []).every(id => j.scenes.includes(id))
        && (need.done ?? []).every(id => f.done?.includes(id))
        && (need.started ?? []).every(id => f.done?.includes(id) || f.requests?.[id] !== undefined)
        && (need.opened ?? []).every(id => f.opened?.includes(id))
        && (need.seal === undefined || sealed(j, need.seal, roads))
        && (!need.champion || !!j.finalists?.length);
}
export const frontierLinkId = (link: FrontierLink) => link.a[0] + ':' + link.a[1] + ',' + link.a[2] + '>' + link.b[0];
