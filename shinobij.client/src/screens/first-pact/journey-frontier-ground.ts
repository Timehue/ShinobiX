import { naturalPattern, terrainCanvas } from './journey-materials';
import { frontierNoise, type FrontierLook } from '../../../../shared/first-pact-frontier';

/** Tiles of blocked ground painted past each edge, so a wide screen never shows a bare band. */
export const FRONTIER_MARGIN = 8;
const UNIT = 8;
/** The road kit sheet: sixteen painted pieces, four to a row. */
export const KIT = ['grass', 'dry-grass', 'frost-grass', 'reeds', 'fence', 'post', 'sign', 'gate',
    'ladder-down', 'ladder-up', 'steps', 'cave', 'daisies', 'violets', 'bush', 'boulder'];
// A painted ground sheet, the frame on it, and a wash that sets the light of the place.
type Material = [sheet: string, frame: number, wash?: string];
type Paint = {
    wall: Material; face?: Material; floor: Material; path: Material; water: Material; shallows?: Material;
    grass: Material; ledge: Material; rim: string; foam?: string; shade: string; dark?: number;
    /** The kit tuft that tall grass is planted with, and what is strewn on open ground. */
    tuft?: string; strewn?: [piece: string, chance: number, size: number][]; bank?: string;
    /** Timber painted into the far ground, where nobody can walk behind it. */
    timber?: [art: string, width: number, height: number][];
};
const forest: Paint['timber'] = [['cedar', 3.7, 4.5], ['broadleaf', 3.9, 4.6]];
const paints: Record<FrontierLook, Paint> = {
    cave: { wall: ['wick-tiles', 3, '#0a0b1270'], face: ['wick-tiles', 3, '#1a1c2830'], floor: ['wick-tiles', 0, '#1b151428'], path: ['field-ground', 15, '#1b151460'], water: ['wick-tiles', 2],
        grass: ['field-ground', 5, '#0a110cb4'], ledge: ['wick-tiles', 3], rim: '#04050ac0', shade: '#04050a', dark: .8 },
    mine: { wall: ['quarry-ground', 3, '#0b0a0c88'], face: ['quarry-ground', 3, '#2a221a40'], floor: ['field-ground', 4, '#18110c48'], path: ['quarry-ground', 1, '#18110c50'], water: ['wick-tiles', 2],
        grass: ['field-ground', 12, '#0d100ca8'], ledge: ['quarry-ground', 3], rim: '#060505c0', shade: '#060505', dark: .78, strewn: [['boulder', .025, .6]] },
    ruin: { wall: ['wick-tiles', 1, '#0c0e1688'], face: ['wick-tiles', 1, '#1d202c40'], floor: ['wickbridge-ground', 0, '#1b1d2640'], path: ['field-ground', 9, '#1b1d2648'], water: ['wick-tiles', 2],
        grass: ['field-ground', 5, '#0c110eac'], ledge: ['wick-tiles', 1], rim: '#05060bc0', shade: '#05060b', dark: .76 },
    wood: { wall: ['field-ground', 5, '#0b150a70'], floor: ['hatchery-ground', 0], path: ['hatchery-ground', 1], water: ['hatchery-ground', 3], shallows: ['hatchery-ground', 2],
        grass: ['estuary-ground', 0, '#1c3a1430'], ledge: ['estuary-ground', 3], rim: '#0f180ba0', shade: '#0a1208', tuft: 'grass', timber: forest,
        strewn: [['daisies', .03, .62], ['violets', .022, .58], ['boulder', .008, .6]] },
    hamlet: { wall: ['field-ground', 5, '#0b150a60'], floor: ['hatchery-ground', 0], path: ['wickbridge-ground', 1, '#4a3a2420'], water: ['hatchery-ground', 3], shallows: ['hatchery-ground', 2],
        grass: ['estuary-ground', 0, '#1c3a1430'], ledge: ['estuary-ground', 3], rim: '#0f180b90', shade: '#0a1208', tuft: 'grass', timber: forest,
        strewn: [['daisies', .035, .62], ['violets', .02, .58]] },
    house: { wall: ['site-tiles', 3, '#140d0890'], face: ['site-tiles', 3], floor: ['site-tiles', 0], path: ['site-tiles', 1], water: ['wick-tiles', 2],
        grass: ['site-tiles', 1], ledge: ['site-tiles', 3], rim: '#0a0705c0', shade: '#0a0705' },
    marsh: { wall: ['estuary-ground', 2, '#12261f30'], floor: ['hatchery-ground', 0, '#3a3a1430'], path: ['estuary-ground', 1], water: ['estuary-ground', 2, '#12261f30'], shallows: ['hatchery-ground', 2],
        grass: ['estuary-ground', 0], ledge: ['estuary-ground', 3], rim: '#0b1a1690', foam: '#cfd6b02e', shade: '#0b1a16', tuft: 'reeds', bank: 'reeds',
        strewn: [['daisies', .02, .58], ['boulder', .008, .55]] },
    // Still water: a stilt hamlet or a reed fen, where no tide runs.
    fen: { wall: ['hatchery-ground', 3, '#0a1c1e66'], floor: ['hatchery-ground', 0, '#3a3a1430'], path: ['estuary-ground', 1], water: ['hatchery-ground', 3, '#0a1c1e66'], shallows: ['hatchery-ground', 2],
        grass: ['estuary-ground', 0], ledge: ['estuary-ground', 3], rim: '#0b1a1690', shade: '#0b1a16', tuft: 'reeds', bank: 'reeds',
        strewn: [['daisies', .02, .58]] },
    shore: { wall: ['estuary-ground', 2], floor: ['field-ground', 9], path: ['field-ground', 15, '#4a351c26'], water: ['estuary-ground', 2], shallows: ['hatchery-ground', 2],
        grass: ['quarry-ground', 0], ledge: ['quarry-ground', 3], rim: '#0c242b80', foam: '#eef4ea4a', shade: '#0c242b', tuft: 'dry-grass',
        strewn: [['boulder', .014, .6]] },
    heath: { wall: ['quarry-ground', 3, '#17120c58'], face: ['quarry-ground', 3, '#2a221a30'], floor: ['field-ground', 4, '#2a1f1430'], path: ['quarry-ground', 1], water: ['wick-tiles', 2],
        grass: ['quarry-ground', 0], ledge: ['quarry-ground', 3], rim: '#120d08a0', shade: '#120d08', tuft: 'dry-grass',
        strewn: [['boulder', .02, .6]] },
    ridge: { wall: ['pass-ground', 3, '#10152670'], face: ['pass-ground', 3, '#1b243e30'], floor: ['pass-ground', 1], path: ['field-ground', 4, '#e3e9f048'], water: ['pass-ground', 2],
        grass: ['pass-ground', 0], ledge: ['pass-ground', 3], rim: '#0b1022b0', shade: '#0b1022', dark: .45, tuft: 'frost-grass',
        strewn: [['boulder', .02, .6]] },
};
/** The tuft that closes over a traveler's feet in this kind of tall grass. */
export const frontierTuft = (look: FrontierLook) => paints[look].tuft;
const cache = new Map<string, HTMLCanvasElement>();
const floorCell = (cell: string | undefined) => !!cell && 'wtsbgnerpd:'.includes(cell);

/** Smooth value noise in 0..1, so a shoreline wanders instead of following the grid. */
function drift(x: number, y: number, salt: number) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ease = (t: number) => t * t * (3 - 2 * t), u = ease(fx), v = ease(fy);
    const a = frontierNoise(ix, iy, salt), b = frontierNoise(ix + 1, iy, salt), c = frontierNoise(ix, iy + 1, salt), d = frontierNoise(ix + 1, iy + 1, salt);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * A soft-edged stencil of every cell that matches, eight samples to the tile. The cells are
 * blurred and cut again at a wandering level, which rounds the stair-steps of a tile map
 * into a bank a brush could have drawn.
 */
function stencil(rows: string[], match: (x: number, y: number) => boolean, salt: number, opts: { blur?: number; wobble?: number; grow?: number; feather?: number } = {}) {
    const { blur = 3, wobble = .3, grow = 0, feather = .1 } = opts;
    const w = (rows[0].length + 2 * FRONTIER_MARGIN) * UNIT, h = (rows.length + 2 * FRONTIER_MARGIN) * UNIT;
    let from = new Float32Array(w * h), to = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        const cy = Math.floor(y / UNIT) - FRONTIER_MARGIN;
        for (let x = 0; x < w; x++) if (match(Math.floor(x / UNIT) - FRONTIER_MARGIN, cy)) from[y * w + x] = 1;
    }
    // Three box passes are close to a Gaussian and cost one add and one subtract a sample.
    for (let pass = 0; pass < 3; pass++) {
        for (const [stride, line, count] of [[1, w, h], [w, 1, w]] as const) {
            const length = stride === 1 ? w : h;
            for (let row = 0; row < count; row++) {
                const start = row * line;
                let sum = 0;
                for (let k = -blur; k <= blur; k++) sum += from[start + Math.min(length - 1, Math.max(0, k)) * stride];
                for (let k = 0; k < length; k++) {
                    to[start + k * stride] = sum / (2 * blur + 1);
                    sum += from[start + Math.min(length - 1, k + blur + 1) * stride] - from[start + Math.max(0, k - blur) * stride];
                }
            }
            [from, to] = [to, from];
        }
    }
    const canvas = terrainCanvas(w, h), pen = canvas.getContext('2d')!, image = pen.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const level = .5 - grow + (drift(x / 11, y / 11, salt) - .5) * wobble + (drift(x / 3.1, y / 3.1, salt + 7) - .5) * wobble * .35;
        const t = Math.min(1, Math.max(0, (from[y * w + x] - level + feather) / (2 * feather)));
        const index = (y * w + x) * 4;
        image.data[index] = image.data[index + 1] = image.data[index + 2] = 255;
        image.data[index + 3] = Math.round(t * t * (3 - 2 * t) * 255);
    }
    pen.putImageData(image, 0, 0);
    return canvas;
}

type Art = (key: string) => HTMLImageElement | null;
/**
 * Paint a frontier plan from the painted ground sheets. People, fittings and near timber are
 * drawn over it each frame. Returns nothing until every sheet it needs has loaded.
 */
export function frontierGround(id: string, plan: { rows: string[]; marks: string[]; look: FrontierLook }, art: Art, CELL: number) {
    const key = id + '@' + CELL, saved = cache.get(key);
    if (saved) return saved;
    const { rows, marks, look } = plan, paint = paints[look], width = rows[0].length, height = rows.length, k = CELL / 32;
    const sheets = new Map<string, HTMLImageElement>();
    const wanted = [paint.wall, paint.face, paint.floor, paint.path, paint.water, paint.shallows, paint.grass, paint.ledge].flatMap(m => m ? [m[0]] : [])
        .concat(['field-ground', 'road-kit'], (paint.timber ?? []).map(t => t[0]));
    for (const name of wanted) {
        const image = art(name);
        if (!image) return null;
        sheets.set(name, image);
    }
    const layer = terrainCanvas((width + 2 * FRONTIER_MARGIN) * CELL, (height + 2 * FRONTIER_MARGIN) * CELL);
    layer.dataset.journeyTileMap = id;
    const c = layer.getContext('2d')!, scratch = terrainCanvas(layer.width, layer.height), s = scratch.getContext('2d')!;
    c.imageSmoothingQuality = s.imageSmoothingQuality = 'high';
    const cell = (x: number, y: number) => rows[y]?.[x], mark = (x: number, y: number) => marks[y]?.[x] ?? ' ';
    const wet = look === 'marsh' || look === 'fen' || look === 'shore';
    const fill = (pen: CanvasRenderingContext2D, [sheet, frame, wash]: Material, left = 0, top = 0, w = layer.width, h = layer.height) => {
        const image = sheets.get(sheet)!;
        const columns = sheet === 'field-ground' ? 4 : 2;
        pen.fillStyle = naturalPattern(pen, image, frame, columns, Math.round((columns === 2 ? 7.25 : 4.5) * CELL));pen.fillRect(left, top, w, h);
        if (wash) { pen.fillStyle = wash;pen.fillRect(left, top, w, h); }
    };
    // A plank over water keeps the water under it; a plank on dry ground is floor.
    const bridge = (x: number, y: number) => cell(x, y) === 'b' && (wet || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => cell(x + dx, y + dy) === '~'));
    const land = (x: number, y: number) => floorCell(cell(x, y)) && !bridge(x, y);
    const pool = (x: number, y: number) => cell(x, y) === '~' || bridge(x, y);
    const stamp = (mask: HTMLCanvasElement, material: Material | string, dx = 0, dy = 0, alpha = 1, within?: HTMLCanvasElement) => {
        s.globalCompositeOperation = 'source-over';s.clearRect(0, 0, scratch.width, scratch.height);
        if (typeof material === 'string') { s.fillStyle = material;s.fillRect(0, 0, scratch.width, scratch.height); }
        else fill(s, material);
        s.globalCompositeOperation = 'destination-in';s.drawImage(mask, dx * k, dy * k, scratch.width, scratch.height);
        if (within) s.drawImage(within, 0, 0, scratch.width, scratch.height);
        c.globalAlpha = alpha;c.drawImage(scratch, 0, 0);c.globalAlpha = 1;
    };
    const kit = (piece: string, cx: number, base: number, size: number, alpha = 1) => {
        const sheet = sheets.get('road-kit')!, frame = KIT.indexOf(piece), side = sheet.naturalWidth / 4;
        c.globalAlpha = alpha;
        c.drawImage(sheet, frame % 4 * side, Math.floor(frame / 4) * side, side, side, cx - size / 2, base - size, size, size);
        c.globalAlpha = 1;
    };
    const centre = (x: number) => (x + FRONTIER_MARGIN + .5) * CELL, foot = (y: number) => (y + FRONTIER_MARGIN + 1) * CELL;

    fill(c, paint.wall);
    const ground = stencil(rows, land, 1);
    if (paint.dark) {
        // Rock falls away into the dark a little way from where people can walk.
        const lit = stencil(rows, (x, y) => floorCell(cell(x, y)), 6, { blur: 12, wobble: .1, feather: .5, grow: .32 });
        s.globalCompositeOperation = 'source-over';s.clearRect(0, 0, scratch.width, scratch.height);
        s.fillStyle = paint.shade;s.fillRect(0, 0, scratch.width, scratch.height);
        s.globalCompositeOperation = 'destination-out';s.drawImage(lit, 0, 0, scratch.width, scratch.height);
        c.globalAlpha = paint.dark;c.drawImage(scratch, 0, 0);c.globalAlpha = 1;
    }
    if (paint.timber) {
        // Far timber is part of the ground: nobody can get near enough to stand behind it.
        const near = (x: number, y: number) => {
            for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) if (floorCell(cell(x + dx, y + dy))) return true;
            return false;
        };
        const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
        for (let y = -FRONTIER_MARGIN; y < height + FRONTIER_MARGIN + 3; y++) for (let x = -FRONTIER_MARGIN - 1; x <= width + FRONTIER_MARGIN; x++) {
            if ((x + y) % 2 || frontierNoise(x, y, 7) > .7 || inside(x, y) && cell(x, y) !== 'G' || near(x, y)) continue;
            const [name, w, h] = paint.timber[Math.floor(frontierNoise(x, y, 11) * paint.timber.length)], image = sheets.get(name)!;
            const scale = (.82 + frontierNoise(x, y, 13) * .36) * CELL;
            c.drawImage(image, centre(x) - w * scale / 2, foot(y) - h * scale, w * scale, h * scale);
        }
        // The far wood sits in its own shade.
        const deep = stencil(rows, (x, y) => !near(x, y), 9, { blur: 8, wobble: .1, feather: .5 });
        stamp(deep, paint.shade, 0, 0, .34);
    }
    // Rock stands up behind the floor: its lit face shows as a band along the far side of every room.
    if (paint.face) { stamp(ground, paint.face, 0, -22);stamp(ground, '#cfc7b4', 0, -22, .07); }
    if (paint.shallows) stamp(stencil(rows, land, 1, { grow: .3, feather: .2, blur: 5 }), paint.shallows, 0, 0, .9);
    if (paint.foam) stamp(stencil(rows, land, 1, { grow: .2, feather: .16 }), paint.foam);
    stamp(ground, paint.rim, 0, wet ? 6 : 4);
    stamp(ground, paint.floor);
    const patch = (match: (x: number, y: number) => boolean, material: Material | string, salt: number, alpha = 1, dx = 0, dy = 0) =>
        stamp(stencil(rows, (x, y) => match(x, y) && land(x, y), salt, { wobble: .34, feather: .22 }), material, dx, dy, alpha, ground);
    patch((x, y) => cell(x, y) === (look === 'shore' ? 'g' : look === 'house' ? 't' : 'e'), paint.path, 2);
    // Underground, what grows is moss on damp stone: dark, and thin enough for the floor to show through.
    const underground = !!paint.dark && look !== 'ridge';
    if (underground) patch((x, y) => cell(x, y) === 'g' && mark(x, y) !== 'g', paint.grass, 3, .8);
    if (!wet && rows.some(row => row.includes('~'))) {
        const water = stencil(rows, pool, 4);
        stamp(stencil(rows, pool, 4, { grow: .16 }), paint.rim);
        if (paint.shallows) stamp(water, paint.shallows);
        stamp(paint.shallows ? stencil(rows, pool, 4, { grow: -.22, feather: .2 }) : water, paint.water);
        // The near bank throws a little shade on the water.
        stamp(water, paint.shade, 0, 0, .22);stamp(water, paint.shallows ?? paint.water, 0, 7, .8, water);
    }
    if (!wet) {
        // Whatever stands round a room shades the ground at its foot.
        const walls = stencil(rows, (x, y) => !land(x, y) && !pool(x, y), 5, { wobble: .2, feather: .3, blur: 4 });
        stamp(walls, paint.shade, 0, 9, look === 'wood' || look === 'hamlet' ? .3 : .5, ground);
    }
    // Things strewn on open ground: flowers, stones, and reeds at the water's edge.
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!land(x, y) || mark(x, y) !== ' ' || cell(x, y) === (look === 'shore' ? 'g' : 'e') || cell(x, y) === 'b') continue;
        const waterside = paint.bank && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !floorCell(cell(x + dx, y + dy)));
        if (waterside && frontierNoise(x, y, 31) < .3) { kit(paint.bank!, centre(x) + (frontierNoise(x, y, 32) - .5) * CELL * .5, foot(y) - CELL * .1, CELL * 1.05);continue; }
        let roll = frontierNoise(x, y, 33);
        for (const [piece, chance, size] of paint.strewn ?? []) {
            if (roll < chance) { kit(piece, centre(x) + (frontierNoise(x, y, 34) - .5) * CELL * .6, foot(y) - CELL * frontierNoise(x, y, 35) * .4, CELL * size * (.85 + frontierNoise(x, y, 36) * .3));break; }
            roll -= chance;
        }
    }
    // Tall grass: a raised bed with its own shade, planted row by row so the far rows sit behind the near.
    const tall = (x: number, y: number) => mark(x, y) === 'g';
    if (marks.some(row => row.includes('g'))) {
        patch(tall, paint.shade, 11, .32, 0, 5);
        patch(tall, paint.grass, 11, underground ? .8 : 1);
        if (paint.tuft) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            if (!tall(x, y) || !land(x, y)) continue;
            // Three to a tile, far ones first, so the bed is thick enough to hide in.
            for (const [n, dx, dy] of [[0, -.26, .5], [1, .24, .58], [2, -.02, .96]] as const) {
                const sway = frontierNoise(x * 3 + n, y, 21) - .5;
                kit(paint.tuft, centre(x) + (dx + sway * .2) * CELL, foot(y) - CELL * (1 - dy), CELL * (.86 + frontierNoise(x, y * 3 + n, 22) * .26), .97);
            }
        }
    }
    // Ledges: a bank that slopes from a broken lip to its foot, with growth along the lip and shade on the low ground.
    const jag = (along: number, salt: number) => (frontierNoise(Math.round(along * 4), salt, 41) - .5) * CELL * .14;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const drop = mark(x, y);
        if (drop !== 's' && drop !== 'e' && drop !== 'w') continue;
        const left = (x + FRONTIER_MARGIN) * CELL, top = (y + FRONTIER_MARGIN) * CELL, lip: [number, number][] = [];
        // The lip runs along the high side. The face takes up most of the tile, so it reads as a slope.
        const reach = drop === 's' ? top + CELL * .14 : drop === 'w' ? left + CELL * .88 : left + CELL * .12;
        const base = drop === 's' ? top + CELL : drop === 'w' ? left + CELL * .04 : left + CELL * .96;
        for (let i = 0; i <= 4; i++) lip.push(drop === 's' ? [left + i * CELL / 4, reach + jag(x + i / 4, 1)] : [reach + jag(y + i / 4, 2), top + i * CELL / 4]);
        c.save();c.beginPath();
        lip.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py));
        if (drop === 's') { c.lineTo(left + CELL, base);c.lineTo(left, base); } else { c.lineTo(base, top + CELL);c.lineTo(base, top); }
        c.closePath();c.clip();
        fill(c, paint.ledge, left, top, CELL, CELL);
        const fall = drop === 's' ? c.createLinearGradient(0, reach, 0, base) : c.createLinearGradient(reach, 0, base, 0);
        // A bank that faces the light (west) stays brighter than one that faces away.
        fall.addColorStop(0, drop === 'w' ? '#ffe9b024' : '#00000036');fall.addColorStop(.55, drop === 'w' ? '#00000038' : '#00000074');fall.addColorStop(1, '#000000a8');
        c.fillStyle = fall;c.fillRect(left, top, CELL, CELL);
        c.restore();
        c.beginPath();lip.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py));
        c.lineWidth = Math.max(1.5, 2.6 * k);c.lineCap = 'round';c.strokeStyle = paint.dark ? '#d9d2c460' : '#fff1c980';c.stroke();
        // The shade falls on the low ground.
        const [sx0, sy0, sw, sh] = drop === 's' ? [left, base, CELL, CELL * .34] : drop === 'w' ? [left - CELL * .34, top, CELL * .38, CELL] : [base, top, CELL * .5, CELL];
        const shade = drop === 's' ? c.createLinearGradient(0, sy0, 0, sy0 + sh) : drop === 'w' ? c.createLinearGradient(sx0 + sw, 0, sx0, 0) : c.createLinearGradient(sx0, 0, sx0 + sw, 0);
        shade.addColorStop(0, '#00000070');shade.addColorStop(1, '#00000000');
        c.fillStyle = shade;c.fillRect(sx0, sy0, sw, sh);
        // Growth hangs over the lip, so the edge shows from above.
        if (paint.tuft) for (const n of [0]) {
            if (frontierNoise(x, y, 44) > .55) continue;
            const t = .5 + (frontierNoise(x * 2 + n, y, 43) - .5) * .5, [lx, ly] = drop === 's' ? [left + t * CELL, reach] : [reach, top + t * CELL];
            kit(paint.tuft, lx, ly + CELL * .16, CELL * .46);
        }
    }
    // Plank walks: the shade of the whole deck first, then the boards, so a wide deck reads as one floor.
    const board = (x: number, y: number) => rows[y]?.[x] === 'b';
    const run = (x: number, y: number, dx: number, dy: number) => { let n = 0;while (board(x + (n + 1) * dx, y + (n + 1) * dy)) n++;return n; };
    c.fillStyle = '#0a141878';
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (board(x, y)) c.fillRect((x + FRONTIER_MARGIN) * CELL + 3 * k, (y + FRONTIER_MARGIN) * CELL + 7 * k, CELL, CELL);
    c.fillStyle = naturalPattern(c, sheets.get('field-ground')!, 3, 4, Math.round(118 * k));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!board(x, y)) continue;
        const left = (x + FRONTIER_MARGIN) * CELL, top = (y + FRONTIER_MARGIN) * CELL;
        // Boards lie across the way the walk runs. The grain is painted in map space, so it carries from tile to tile.
        const across = run(x, y, 1, 0) + run(x, y, -1, 0) > run(x, y, 0, 1) + run(x, y, 0, -1);
        c.save();
        if (across) { c.rotate(Math.PI / 2);c.fillRect(top, -left - CELL, CELL, CELL); } else c.fillRect(left, top, CELL, CELL);
        c.restore();
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!board(x, y)) continue;
        const left = (x + FRONTIER_MARGIN) * CELL, top = (y + FRONTIER_MARGIN) * CELL;
        if (!board(x, y - 1)) { c.fillStyle = '#e4cfa680';c.fillRect(left, top, CELL, 1.6 * k); }
        if (!board(x, y + 1)) { c.fillStyle = '#231b14d0';c.fillRect(left, top + CELL - 4 * k, CELL, 4 * k); }
        c.fillStyle = '#231b1470';
        if (!board(x - 1, y)) c.fillRect(left, top, 1.4 * k, CELL);
        if (!board(x + 1, y)) c.fillRect(left + CELL - 1.4 * k, top, 1.4 * k, CELL);
    }
    if (paint.dark && look !== 'ridge') {
        // Lamplight pools where people can walk.
        const lit = stencil(rows, (x, y) => floorCell(cell(x, y)), 6, { blur: 7, wobble: 0, feather: .5 });
        c.save();c.globalCompositeOperation = 'soft-light';c.globalAlpha = .5;
        c.drawImage(lit, 0, 0, layer.width, layer.height);c.restore();
    }
    scratch.width = scratch.height = 0;
    if (cache.size === 2) { const [old, canvas] = cache.entries().next().value!;canvas.width = canvas.height = 0;cache.delete(old); }
    cache.set(key, layer);
    return layer;
}
