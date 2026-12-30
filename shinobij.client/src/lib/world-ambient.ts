/*
 * Ambient life over the painted mainland: lamps and fires that glow at night, water that moves,
 * and trees whose leaves stir in the wind. Everything drawn here is the painting's own pixels or
 * assets cut from it offline (public/world-ambient/, written by the world-canvas pipeline); no
 * shape, gradient or circle is drawn as a glow.
 *
 * Two canvases sit over the terrain: the motion canvas (water glints and tree interiors) under the
 * day/night veil, and the lights canvas above it. The controller calls `frame()` once per tick
 * after the terrain is drawn; there is no animation loop of its own. A missing or broken
 * ambient.json leaves both canvases hidden and the game exactly as it was.
 *
 * Cost control: one layer runs per frame (frame % 4 stagger; a free slot goes to the most overdue
 * layer), each at its own rate. A governor
 * watches the time spent here and sheds work in order (halve the rate, drop wind, drop water);
 * lights always stay. Reduced Motion, lite-fx, weak phones and the controller's
 * world-light-effects fallback get tier C: still lights only, redrawn when the camera moves.
 *
 * The overlays are drawn with a 64 px margin and slid with a CSS translate while the camera
 * walks, so a walk redraws them only every 48 px or so instead of every frame.
 */
import { currentHour, dayCycleDisabled, skyAtHour, type SkyState } from './day-cycle';
import { isLowEndMobile, prefersReducedMotion } from './device-tier';
import { WORLD_CANVAS_ROW_TILES, worldCanvasCutouts, worldCanvasPiece } from './world-canvas';

export type AmbientEmitterKind = 'fire' | 'lamp' | 'window';
/** [centreX, centreY (world tiles), kind, seed 0..999] */
export type AmbientEmitter = [number, number, AmbientEmitterKind, number];
export type AmbientWaterKind = 'river' | 'pond' | 'sea';
export type AmbientLightRow = [number, number, string, AmbientEmitter[]];
export type AmbientWaterRow = [number, number, string, number, number, AmbientWaterKind];
export type AmbientData = { version: 1; tileSize: number; lightPx: number; waterPx: number;
    lights: AmbientLightRow[]; water: AmbientWaterRow[]; trees: number[] };

/** The renderer's view, as `draw()` returns it: device px of the snapped ground. */
export type AmbientView = { tilePx: number; originX: number; originY: number; scale: number; dpr: number };

export const AMBIENT_ROOT = '/world-ambient/';
/** CSS px the overlays reach past each edge of the map (matches continuous-world.css). */
export const AMBIENT_MARGIN = 64;
/** CSS px of camera travel a slid overlay may lag before it is redrawn at the new origin. */
const SLIDE_LIMIT = 48;
const EMITTER_RADIUS: Record<AmbientEmitterKind, number> = { fire: .9, lamp: .6, window: .6 };
const FLICKER_LOW = .85;

const clamp01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;
const smoothstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const frac = (x: number) => x - Math.floor(x);

// ---------------------------------------------------------------- pure parts

export type AmbientTierInput = {
    reducedMotion?: boolean; lowEnd?: boolean; liteFx?: boolean;
    /** The controller's `world-light-effects` fallback class is on the map. */
    lightEffects?: boolean;
    /** A touch-primary phone that is not low-end. */
    midPhone?: boolean;
    dayCycleOff?: boolean;
    /** Governor level: 1 halves the rates, 2 drops wind, 3 drops water. */
    governor?: number;
};
export type AmbientTier = {
    tier: 'A' | 'B' | 'C';
    lights: boolean; water: boolean; wind: boolean;
    /** False in tier C: nothing changes with time, lights redraw only when the camera moves. */
    animate: boolean;
    lightFps: number; waterFps: number; windFps: number;
    /** Trees allowed to stir at once. */
    windK: number;
    /** Motion canvas pixel ratio when wind is off (tier B draws water at DPR 1). */
    waterDpr: number;
};

export function ambientTier(o: AmbientTierInput): AmbientTier {
    const lights = !o.dayCycleOff, governor = o.governor ?? 0;
    if (o.reducedMotion || o.lowEnd || o.liteFx || o.lightEffects || governor >= 3)
        return { tier: 'C', lights, water: false, wind: false, animate: false, lightFps: 0, waterFps: 0, windFps: 0, windK: 0, waterDpr: 1 };
    const rate = governor >= 1 ? .5 : 1, wind = governor < 2;
    if (o.midPhone) return { tier: 'B', lights, water: true, wind, animate: true, lightFps: 10 * rate, waterFps: 12 * rate, windFps: 15 * rate, windK: 12, waterDpr: 1 };
    return { tier: 'A', lights, water: true, wind, animate: true, lightFps: 10 * rate, waterFps: 30 * rate, windFps: 30 * rate, windK: 40, waterDpr: 2 };
}

/** How strongly lamps show: 0 by day, 1 deep in the night, smooth across dusk and dawn. */
export function nightLight(sky: Pick<SkyState, 'night'> | undefined): number {
    return sky ? smoothstep(.15, .85, sky.night) : 0;
}

/** A fire's flicker, in [.85, 1]: three incommensurate waves, seeded per emitter. */
export function flicker(seed: number, t: number): number {
    const s = seed * 1.618;
    const wave = .5 * Math.sin(t * 7.3 + s) + .3 * Math.sin(t * 13.1 + s * 1.7) + .2 * Math.sin(t * 3.7 + s * .3);
    return FLICKER_LOW + (1 - FLICKER_LOW) * (wave + 1) / 2;
}

/** An emitter's brightness: fires flicker, lamps waver gently, windows hold steady; still in tier C. */
export function emitterLevel(kind: AmbientEmitterKind, seed: number, t: number, animate: boolean): number {
    if (!animate || kind === 'window') return 1;
    if (kind === 'lamp') return 1 - (1 - flicker(seed, t * .35)) * .5;
    return flicker(seed, t);
}

/** One flicker region of a light sheet, in world tiles, clipped to the sheet. */
export type FlickerCluster = { l: number; t: number; r: number; b: number; kind: AmbientEmitterKind; seed: number };

/** Emitters whose dim rectangles touch are merged into one region that dims as one, with the level
 *  of its lowest seed. Otherwise one emitter's rectangle runs through a neighbour's bright core and
 *  leaves a hard line across it. Merging repeats until no two regions touch, so no rectangle edge
 *  falls inside another emitter's glow. A region of windows alone holds still and is left out. */
export function flickerClusters(emitters: readonly AmbientEmitter[], sheetX: number, sheetY: number, size: number): FlickerCluster[] {
    type Group = { l: number; t: number; r: number; b: number; lead?: AmbientEmitter };
    const lower = (a: AmbientEmitter | undefined, e: AmbientEmitter) => e[2] !== 'window' && (!a || e[3] < a[3]) ? e : a;
    let groups: Group[] = emitters.map(e => {
        const r = EMITTER_RADIUS[e[2]];
        return { l: Math.max(sheetX, e[0] - r), t: Math.max(sheetY, e[1] - r), r: Math.min(sheetX + size, e[0] + r),
            b: Math.min(sheetY + size, e[1] + r), lead: lower(undefined, e) };
    }).filter(g => g.r > g.l && g.b > g.t);
    for (let merged = true; merged;) {
        merged = false;
        const next: Group[] = [];
        for (const g of groups) {
            const into = next.find(o => o.l <= g.r && g.l <= o.r && o.t <= g.b && g.t <= o.b);
            if (!into) { next.push({ ...g }); continue; }
            into.l = Math.min(into.l, g.l); into.t = Math.min(into.t, g.t); into.r = Math.max(into.r, g.r); into.b = Math.max(into.b, g.b);
            if (g.lead) into.lead = lower(into.lead, g.lead);
            merged = true;
        }
        groups = next;
    }
    return groups.filter(g => g.lead).map(g => ({ l: g.l, t: g.t, r: g.r, b: g.b, kind: g.lead![2], seed: g.lead![3] }));
}

/** A travelling gust, in [-1, 1], at a world point. */
export function gust(x: number, y: number, t: number): number {
    return .6 * Math.sin(t * 1.7 - x * .45 - y * .2) + .25 * Math.sin(t * 2.9 + x * .8 + y * .35) + .15 * Math.sin(t * .6 - x * .12);
}

/** Wind strength by weather: calm (no weather or still ash) is off, a storm stirs the most. */
export function windStrength(weather: string | undefined): number {
    switch (weather) {
        case 'thunderstorm': case 'tornado': return 1;
        case 'rain': return .75;
        case 'clear': return .45;
        case 'desertHaze': return .3;
        default: return 0;
    }
}

export type AmbientLayer = 'lights' | 'water' | 'wind';
const SLOTS: readonly (AmbientLayer | null)[] = ['lights', 'water', 'wind', null];
const URGENT_ORDER: readonly AmbientLayer[] = ['lights', 'water', 'wind'];

/** The one layer this frame may run. A layer whose canvas must be re-origined (zoom, or a long
 *  slide) jumps the queue; otherwise each layer has its own slot of four. A slot that is free (the
 *  rest slot, or its layer is not due) goes to the most overdue due layer, so a layer can reach the
 *  rate its tier asks for (a 30 fps layer would be capped at 15 by its own slot alone). Never two at once.
 *  `overdue` is how many of its own intervals each layer has waited; ties go in URGENT_ORDER. */
export function pickAmbientLayer(frame: number, due: Partial<Record<AmbientLayer, boolean>>,
    urgent: Partial<Record<AmbientLayer, boolean>> = {}, overdue: Partial<Record<AmbientLayer, number>> = {}): AmbientLayer | null {
    for (const layer of URGENT_ORDER) if (urgent[layer]) return layer;
    const slot = SLOTS[((frame % 4) + 4) % 4];
    if (slot && due[slot]) return slot;
    let best: AmbientLayer | null = null;
    for (const layer of URGENT_ORDER) if (due[layer] && (best === null || (overdue[layer] ?? 0) > (overdue[best] ?? 0))) best = layer;
    return best;
}

/** Averages the time spent per run over 30 runs. Above the limit it steps up one level: 1 halves
 *  the rates, 2 drops wind, 3 drops water. It never steps back within one mount. */
export function createAmbientGovernor(limitMs = 1.5, window = 30) {
    let sum = 0, count = 0, level = 0, average = 0;
    return {
        sample(ms: number) {
            sum += ms; count++;
            if (count >= window) {
                average = sum / count; sum = 0; count = 0;
                if (average > limitMs && level < 3) level++;
            }
            return level;
        },
        get level() { return level; },
        get average() { return average; },
        /** True right after a full window was averaged. */
        get fresh() { return count === 0; },
    };
}

/** Sheets and trees indexed by tileSize cell of their top-left, for view queries. */
export type AmbientIndex = { tileSize: number; lights: Map<string, AmbientLightRow>; water: Map<string, AmbientWaterRow> };
export function indexAmbient(data: AmbientData): AmbientIndex {
    const key = (x: number, y: number) => `${x},${y}`;
    return { tileSize: data.tileSize,
        lights: new Map(data.lights.map(row => [key(row[0], row[1]), row])),
        water: new Map(data.water.map(row => [key(row[0], row[1]), row])) };
}

export type AmbientBounds = { left: number; top: number; right: number; bottom: number };
/** The light and water sheets overlapping the view grown by `margin` tiles. Sheets sit on the
 *  canvas.json grid, so only the grid cells under the view are looked up. */
export function planAmbient(index: AmbientIndex, view: AmbientBounds, margin = 0) {
    const T = index.tileSize, lights: AmbientLightRow[] = [], water: AmbientWaterRow[] = [];
    const l = view.left - margin, t = view.top - margin, r = view.right + margin, b = view.bottom + margin;
    for (let y = Math.floor(t / T) * T; y < b; y += T) for (let x = Math.floor(l / T) * T; x < r; x += T) {
        const k = `${x},${y}`, light = index.lights.get(k), wet = index.water.get(k);
        if (light) lights.push(light);
        if (wet) water.push(wet);
    }
    return { lights, water };
}

function validEmitter(e: unknown): e is AmbientEmitter {
    return Array.isArray(e) && Number.isFinite(e[0]) && Number.isFinite(e[1]) && (e[2] === 'fire' || e[2] === 'lamp' || e[2] === 'window') && Number.isFinite(e[3]);
}
/** ambient.json checked row by row; anything malformed is dropped, an unusable file is undefined. */
export function readAmbient(json: unknown): AmbientData | undefined {
    if (!json || typeof json !== 'object') return undefined;
    const d = json as Record<string, unknown>;
    const T = d.tileSize, lightPx = d.lightPx, waterPx = d.waterPx;
    if (d.version !== 1 || typeof T !== 'number' || !(T > 0) || T % 1) return undefined;
    const aligned = (x: unknown, y: unknown) => Number.isInteger(x) && Number.isInteger(y) && (x as number) % T === 0 && (y as number) % T === 0;
    const lights = (Array.isArray(d.lights) ? d.lights : []).filter((row): row is AmbientLightRow => Array.isArray(row)
        && aligned(row[0], row[1]) && typeof row[2] === 'string' && Array.isArray(row[3]))
        .map(row => [row[0], row[1], row[2], row[3].filter(validEmitter)] as AmbientLightRow);
    const water = (Array.isArray(d.water) ? d.water : []).filter((row): row is AmbientWaterRow => Array.isArray(row)
        && aligned(row[0], row[1]) && typeof row[2] === 'string' && Number.isFinite(row[3]) && Number.isFinite(row[4])
        && (row[5] === 'river' || row[5] === 'pond' || row[5] === 'sea'));
    const trees = (Array.isArray(d.trees) ? d.trees : []).filter((i): i is number => Number.isInteger(i) && i >= 0);
    if (!lights.length && !water.length && !trees.length) return undefined;
    return { version: 1, tileSize: T, lightPx: typeof lightPx === 'number' && lightPx > 0 ? lightPx : 172,
        waterPx: typeof waterPx === 'number' && waterPx > 0 ? waterPx : 344, lights, water, trees };
}

/** Fetches ambient.json; never throws. Undefined when it is missing, not JSON, or unusable. */
export async function loadAmbientData(fetcher: typeof fetch | undefined = globalThis.fetch): Promise<AmbientData | undefined> {
    if (typeof fetcher !== 'function') return undefined;
    try {
        const reply = await fetcher(`${AMBIENT_ROOT}ambient.json`, { cache: 'no-cache' });
        if (!reply.ok) return undefined;
        return readAmbient(await reply.json());
    } catch { return undefined; }
}

/** Two glint passes along the flow, phases p and p + .5, crossfaded so their weights sum to one. */
export function waterPasses(flowX: number, flowY: number, kind: AmbientWaterKind, t: number) {
    const still = kind === 'pond' || Math.hypot(flowX, flowY) < .05;
    const period = still ? 5 : 2.4, p = frac(t / period);
    return [p, frac(p + .5)].map(phase => {
        const weight = Math.sin(Math.PI * phase);
        // A pond only breathes a twentieth of a tile; a river slides its glints along the current.
        const dx = still ? .05 * Math.sin(2 * Math.PI * phase) : flowX * period * (phase - .5);
        const dy = still ? .05 * Math.cos(2 * Math.PI * phase) : flowY * period * (phase - .5);
        return { dx, dy, weight };
    }).map((pass, _, all) => ({ ...pass, weight: pass.weight / (all[0].weight + all[1].weight || 1) }));
}

// ---------------------------------------------------------------- runtime

type Surface = HTMLCanvasElement;
type Asset = { image?: CanvasImageSource; failed?: boolean; release?: () => void; used?: boolean };
type TreePiece = { index: number; url: string; l: number; t: number; w: number; h: number; fx: number; fy: number };
/** Cut-outs by foot row (WORLD_CANVAS_ROW_TILES): only indices and bounds until a query reaches the
 *  row, then its pieces are built once and bucketed by tileSize column. */
type TreeRow = { members: number[]; bounds: [number, number, number, number]; columns?: Map<number, TreePiece[]> };

export type WorldAmbientHost = {
    motion: HTMLCanvasElement; lights: HTMLCanvasElement;
    /** The terrain canvas: its backing size is the size of the view. */
    terrain: HTMLCanvasElement;
    /** The map element, to read the controller's world-light-effects fallback. */
    scene?: Element | null;
    weather?: () => string | undefined;
    /** Test seam: when to fetch ambient.json (default: browser idle time). */
    idle?: (run: () => void) => void;
    fetcher?: typeof fetch;
    /** Test seam: the sky (default: the shared world clock). */
    sky?: () => Pick<SkyState, 'night'>;
};

function makeCanvas(): Surface | undefined {
    try { return typeof document === 'undefined' ? undefined : document.createElement('canvas'); } catch { return undefined; }
}

function loadImage(url: string, ready: (image: HTMLImageElement) => void, failed: () => void) {
    if (typeof Image === 'undefined') { failed(); return undefined; }
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    // decode() resolves once the pixels are decoded, off the main thread. A plain onload would hand
    // over an image whose first drawImage decodes it synchronously inside a frame.
    if (typeof image.decode === 'function') image.decode().then(() => ready(image), failed);
    else { image.onload = () => ready(image); image.onerror = failed; }
    return image;
}

/** Light map: black means unlit. Its brightest channel becomes alpha, so the lights canvas lays
 *  light over the world without a CSS blend mode (one composite pass, cheap on WebKit). */
function lightToAlpha(image: HTMLImageElement) {
    return rewritePixels(image, d => {
        for (let i = 0; i < d.length; i += 4) {
            const m = Math.max(d[i], d[i + 1], d[i + 2]);
            if (!m) { d[i + 3] = 0; continue; }
            const gain = 255 / m;
            d[i] *= gain; d[i + 1] *= gain; d[i + 2] *= gain; d[i + 3] = m;
        }
    });
}

/** Water mask: white = animate. Its brightness becomes alpha, for destination-in. */
function maskToAlpha(image: HTMLImageElement) {
    return rewritePixels(image, d => { for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 0; } });
}

/** One read and one write when a sheet arrives. Not `willReadFrequently`: the result is drawn every
 *  frame, so it should stay a GPU surface rather than be uploaded again on each draw. */
function rewritePixels(image: HTMLImageElement, rewrite: (data: Uint8ClampedArray) => void): Surface | undefined {
    const c = makeCanvas(), w = image.naturalWidth, h = image.naturalHeight, ctx = c?.getContext('2d');
    if (!c || !ctx || !w || !h) return undefined;
    c.width = w; c.height = h; ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h);
    rewrite(pixels.data);
    ctx.putImageData(pixels, 0, 0);
    return c;
}

const shrink = (c: Surface | undefined) => { if (c) { c.width = 0; c.height = 0; } };

/** Where an overlay was last drawn: device-px origin, scale and its own pixel ratio. */
type Drawn = { ox: number; oy: number; scale: number; viewDpr: number; ratio: number; width: number; height: number; tx: number; ty: number };

export function createWorldAmbient(host: WorldAmbientHost) {
    const { motion, lights, terrain } = host;
    let disposed = false, data: AmbientData | undefined, index: AmbientIndex | undefined;
    let frameNo = 0, sky: Pick<SkyState, 'night'> | undefined, skyAt = -Infinity, tierAt = -Infinity, night = 0;
    let tier = ambientTier({ reducedMotion: true });
    const governor = createAmbientGovernor();
    const assets = new Map<string, Asset>();
    const lastRun: Record<AmbientLayer, number> = { lights: -Infinity, water: -Infinity, wind: -Infinity };
    let lightsDrawn: Drawn | undefined, motionDrawn: Drawn | undefined, lightsDirty = true, nightKey = -1;
    let planKey = '', plan: ReturnType<typeof planAmbient> = { lights: [], water: [] }, planFlickers = false;
    /** Wind is allowed by the tier AND the weather stirs it; calm weather plans no trees at all. */
    let windy = false;
    let treeRows: TreeRow[] | undefined, treeSet: Set<number> | undefined;
    const pieceCache = new Map<number, TreePiece>();
    let swaying: TreePiece[] = [];
    /** The trees drawn shifted last time, with the image they were drawn from, so the erase never
     *  depends on an asset the next plan may already have let go. */
    let drawnTrees: { tree: TreePiece; image: CanvasImageSource }[] = [];
    let cameraKey = '', stillSince = 0, lastView: AmbientView | undefined, quiet = false, firstUse = false;
    let waterScratch: Surface | undefined, windScratch: Surface | undefined;

    function show(canvas: HTMLCanvasElement, on: boolean) {
        if (canvas.hidden !== !on) canvas.hidden = !on;
    }
    show(motion, false); show(lights, false);

    const schedule = host.idle ?? ((run: () => void) => {
        const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
        if (idle) idle(run, { timeout: 4000 }); else setTimeout(run, 1500);
    });
    schedule(() => {
        if (disposed) return;
        void loadAmbientData(host.fetcher).then(next => {
            if (disposed || !next) return;
            data = next; index = indexAmbient(next);
        });
    });

    function asset(url: string, prepare?: (image: HTMLImageElement) => Surface | undefined) {
        let entry = assets.get(url);
        if (entry) return entry;
        entry = {};
        assets.set(url, entry);
        const own = entry;
        loadImage(url, image => {
            if (disposed || assets.get(url) !== own) return;
            try {
                const surface = prepare ? prepare(image) : image;
                if (!surface) { own.failed = true; return; }
                own.image = surface;
                if (prepare) own.release = () => shrink(surface as Surface);
            } catch { own.failed = true; return; }
            if (url.includes('/l-')) lightsDirty = true;
        }, () => { own.failed = true; });
        return entry;
    }
    /** The asset's image once it is usable. Its first use marks the run, so the governor does not
     *  count a one-off upload spike as the steady cost of the layer. */
    const ready = (entry: Asset | undefined) => {
        if (entry?.image && !entry.used) { entry.used = true; firstUse = true; }
        return entry?.image;
    };
    const lightUrl = (row: AmbientLightRow) => `${AMBIENT_ROOT}l-${row[0]}-${row[1]}.webp?v=${row[2]}`;
    const glintUrl = (row: AmbientWaterRow) => `${AMBIENT_ROOT}w-${row[0]}-${row[1]}.webp?v=${row[2]}`;
    const maskUrl = (row: AmbientWaterRow) => `${AMBIENT_ROOT}m-${row[0]}-${row[1]}.webp?v=${row[2]}`;

    function readTier(now: number) {
        if (now - tierAt < 1000) return;
        tierAt = now;
        let liteFx = false, midPhone = false;
        try {
            liteFx = document.documentElement.classList.contains('lite-fx');
            midPhone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        } catch { /* no DOM: keep defaults */ }
        tier = ambientTier({ reducedMotion: prefersReducedMotion(), lowEnd: isLowEndMobile(), liteFx, midPhone,
            lightEffects: !!host.scene?.classList?.contains('world-light-effects'), dayCycleOff: dayCycleDisabled(), governor: governor.level });
        if (lights.dataset.ambientTier !== tier.tier) lights.dataset.ambientTier = tier.tier;
    }
    function readSky(now: number) {
        if (now - skyAt < 1000) return;
        skyAt = now;
        try { sky = host.sky ? host.sky() : skyAtHour(currentHour()); } catch { sky = undefined; }
        night = tier.lights ? nightLight(sky) : 0;
        const key = Math.round(night * 64);
        if (key !== nightKey) { nightKey = key; lightsDirty = true; }
    }

    function bounds(view: AmbientView): AmbientBounds {
        return { left: view.originX / view.scale, top: view.originY / view.scale,
            right: (view.originX + terrain.width) / view.scale, bottom: (view.originY + terrain.height) / view.scale };
    }

    /** Loads what is near the view and lets the far sheets go, when the view crosses a tile. */
    function replan(view: AmbientView, box: AmbientBounds) {
        if (!index) return;
        const key = `${Math.floor(box.left)}:${Math.floor(box.top)}:${Math.ceil(box.right)}:${Math.ceil(box.bottom)}:${night > .05}:${tier.water}:${windy}:${tier.windK}`;
        if (key === planKey) return;
        planKey = key;
        const T = index.tileSize, near = planAmbient(index, box, 4);
        plan = planAmbient(index, box, AMBIENT_MARGIN / view.tilePx + .01);
        planFlickers = plan.lights.some(row => row[3].some(e => e[2] !== 'window'));
        const keep = new Set<string>();
        if (night > .05) for (const row of near.lights) { const url = lightUrl(row); keep.add(url); asset(url, lightToAlpha); }
        if (tier.water) for (const row of near.water) {
            const g = glintUrl(row), m = maskUrl(row); keep.add(g); keep.add(m); asset(g); asset(m, maskToAlpha);
        }
        // Mirror the renderer's band eviction: keep a sheet's width around the view, free the rest.
        const far = planAmbient(index, box, T);
        for (const row of far.lights) if (night > .05) keep.add(lightUrl(row));
        if (tier.water) for (const row of far.water) { keep.add(glintUrl(row)); keep.add(maskUrl(row)); }
        for (const [url, entry] of assets) {
            if (!url.startsWith(AMBIENT_ROOT) || keep.has(url)) continue;
            entry.release?.(); assets.delete(url);
        }
        if (windy) planTrees(box);
        else {
            swaying = [];
            // Trees still drawn shifted keep their own image reference, so letting the assets go
            // here never leaves their pixels un-erased on the motion canvas.
            for (const [url, entry] of assets) if (!url.startsWith(AMBIENT_ROOT)) { entry.release?.(); assets.delete(url); }
        }
    }

    /** The cut-outs by foot row, built once in idle time from the raw rows: numbers only, no piece
     *  objects (building all twelve thousand pieces at once is a long task on a phone's WebKit). A
     *  row's pieces are made the first time a query reaches it. Until the rows exist no tree stirs. */
    let indexing = false;
    function treeIndex() {
        if (treeRows || !data) return treeRows;
        if (!indexing && data.trees.length) {
            indexing = true;
            schedule(() => { if (!disposed) { try { buildTreeIndex(); } catch { /* no wind */ } planKey = ''; } });
        }
        return undefined;
    }
    function buildTreeIndex() {
        if (!data) return;
        const cutouts = worldCanvasCutouts(), rows = new Map<number, TreeRow>();
        for (let i = 0; i < cutouts.length; i++) {
            const [l, t, w, h, , fy] = cutouts[i] as readonly number[];
            if (!(w > 0 && h > 0)) continue;
            const key = Math.floor(fy / WORLD_CANVAS_ROW_TILES);
            let row = rows.get(key);
            if (!row) rows.set(key, row = { members: [], bounds: [Infinity, Infinity, -Infinity, -Infinity] });
            row.members.push(i);
            const b = row.bounds;
            if (l < b[0]) b[0] = l;
            if (t < b[1]) b[1] = t;
            if (l + w > b[2]) b[2] = l + w;
            if (t + h > b[3]) b[3] = t + h;
        }
        treeSet = new Set(data.trees.filter(i => i < cutouts.length));
        treeRows = [...rows.values()];
    }
    function pieceAt(index: number) {
        let piece = pieceCache.get(index);
        if (piece) return piece;
        const p = worldCanvasPiece(index);
        if (!p) return undefined;
        piece = { index, url: p.source, w: p.width, h: p.height, fx: p.x, fy: p.y,
            l: p.x - (p.anchorX ?? .5) * p.width, t: p.y - (p.anchorY ?? 1) * p.height };
        pieceCache.set(index, piece);
        return piece;
    }
    function rowColumns(row: TreeRow) {
        if (row.columns) return row.columns;
        const columns = new Map<number, TreePiece[]>(), T = data!.tileSize;
        for (const i of row.members) {
            const piece = pieceAt(i);
            if (!piece) continue;
            for (let x = Math.floor(piece.l / T); x <= Math.floor((piece.l + piece.w) / T); x++) {
                const list = columns.get(x);
                if (list) list.push(piece); else columns.set(x, [piece]);
            }
        }
        return row.columns = columns;
    }
    const overlaps = (a: TreePiece, l: number, t: number, r: number, b: number) => a.l < r && a.l + a.w > l && a.t < b && a.t + a.h > t;
    function piecesIn(l: number, t: number, r: number, b: number) {
        const rows = treeIndex(), T = data!.tileSize, found = new Set<TreePiece>();
        if (!rows) return found;
        for (const row of rows) {
            const [x0, y0, x1, y1] = row.bounds;
            if (r <= x0 || b <= y0 || l >= x1 || t >= y1) continue;
            const columns = rowColumns(row);
            for (let x = Math.floor(l / T); x <= Math.floor(r / T); x++)
                for (const piece of columns.get(x) ?? []) if (overlaps(piece, l, t, r, b)) found.add(piece);
        }
        return found;
    }
    const isTree = (piece: TreePiece) => !!treeSet?.has(piece.index);
    /** Cut-outs standing in front of a tree (later in foot order) that overlap it. */
    function frontOf(tree: TreePiece) {
        const out: TreePiece[] = [];
        for (const piece of piecesIn(tree.l, tree.t, tree.l + tree.w, tree.t + tree.h))
            if (piece.fy > tree.fy || (piece.fy === tree.fy && piece.index > tree.index)) out.push(piece);
        return out;
    }
    const fronts = new Map<number, TreePiece[]>();
    function planTrees(box: AmbientBounds) {
        if (!data?.trees.length || !treeIndex() || !treeSet?.size) { swaying = []; return; }
        const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
        const inView = [...piecesIn(box.left, box.top, box.right, box.bottom)].filter(isTree)
            .sort((a, b) => Math.hypot(a.fx - cx, a.fy - cy) - Math.hypot(b.fx - cx, b.fy - cy)).slice(0, tier.windK);
        const wanted = new Set<string>();
        swaying = [];
        for (const tree of inView) {
            let front = fronts.get(tree.index);
            if (!front) fronts.set(tree.index, front = frontOf(tree));
            // A thicket with too many pieces in front costs more than its stir is worth.
            if (front.length > 6) continue;
            swaying.push(tree);
            wanted.add(tree.url); asset(tree.url);
            for (const piece of front) { wanted.add(piece.url); asset(piece.url); }
        }
        // Decoded cut-outs no longer near the view are let go (the terrain keeps its own copies). A
        // tree still drawn shifted holds its own image, so its erase does not need the asset kept.
        for (const [url, entry] of assets) if (!url.startsWith(AMBIENT_ROOT) && !wanted.has(url)) { entry.release?.(); assets.delete(url); }
        if (fronts.size > 400) fronts.clear();
    }

    /** Fits an overlay to the view; returns true when it must be redrawn at a new origin. */
    function fit(canvas: HTMLCanvasElement, drawn: Drawn | undefined, view: AmbientView, ratio: number) {
        const cssW = terrain.width / view.dpr + 2 * AMBIENT_MARGIN, cssH = terrain.height / view.dpr + 2 * AMBIENT_MARGIN;
        const width = Math.round(cssW * ratio), height = Math.round(cssH * ratio);
        if (!drawn || drawn.width !== width || drawn.height !== height || drawn.scale !== view.scale || drawn.viewDpr !== view.dpr || drawn.ratio !== ratio) {
            // A zoom cannot be slid into place: hide until redrawn (at most a frame or two).
            if (drawn && canvas.style.visibility !== 'hidden') canvas.style.visibility = 'hidden';
            return true;
        }
        const tx = (drawn.ox - view.originX) / view.dpr, ty = (drawn.oy - view.originY) / view.dpr;
        // Slide first, even past the limit: the redraw may wait a frame for its turn, and the content
        // reaches 64 px past each edge, so a slide just over 48 px still covers the view meanwhile.
        if (tx !== drawn.tx || ty !== drawn.ty) {
            drawn.tx = tx; drawn.ty = ty;
            canvas.style.transform = tx || ty ? `translate(${tx}px,${ty}px)` : '';
        }
        return Math.abs(tx) > SLIDE_LIMIT || Math.abs(ty) > SLIDE_LIMIT;
    }
    function reorigin(canvas: HTMLCanvasElement, view: AmbientView, ratio: number): Drawn {
        const width = Math.round((terrain.width / view.dpr + 2 * AMBIENT_MARGIN) * ratio);
        const height = Math.round((terrain.height / view.dpr + 2 * AMBIENT_MARGIN) * ratio);
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        else canvas.getContext('2d')?.clearRect(0, 0, width, height);
        if (canvas.style.transform) canvas.style.transform = '';
        if (canvas.style.visibility) canvas.style.visibility = '';
        return { ox: view.originX, oy: view.originY, scale: view.scale, viewDpr: view.dpr, ratio, width, height, tx: 0, ty: 0 };
    }
    /** World tile -> overlay pixel, at the origin the overlay was drawn at. */
    const px = (drawn: Drawn, wx: number, wy: number): [number, number] => [
        (wx * drawn.scale - drawn.ox) * drawn.ratio / drawn.viewDpr + AMBIENT_MARGIN * drawn.ratio,
        (wy * drawn.scale - drawn.oy) * drawn.ratio / drawn.viewDpr + AMBIENT_MARGIN * drawn.ratio];
    const tileOn = (drawn: Drawn) => drawn.scale * drawn.ratio / drawn.viewDpr;
    /** A sheet's rectangle on an overlay, each corner rounded on its own to a whole pixel, so two
     *  neighbouring sheets share an exact edge and no faint antialiased seam shows between them. */
    const sheetRect = (drawn: Drawn, wx: number, wy: number, T: number): [number, number, number, number] => {
        const [x0, y0] = px(drawn, wx, wy), [x1, y1] = px(drawn, wx + T, wy + T);
        const l = Math.round(x0), t = Math.round(y0);
        return [l, t, Math.round(x1) - l, Math.round(y1) - t];
    };
    const clusters = new WeakMap<AmbientLightRow, FlickerCluster[]>();

    function drawLights(view: AmbientView, t: number) {
        if (!data) return;
        const fresh = !lightsDrawn || fit(lights, lightsDrawn, view, 1);
        if (fresh) lightsDrawn = reorigin(lights, view, 1);
        const drawn = lightsDrawn!, ctx = lights.getContext('2d');
        if (!ctx) return;
        if (!fresh) ctx.clearRect(0, 0, drawn.width, drawn.height);
        const T = data.tileSize, perTile = data.lightPx / T;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = night;
        const lit: [AmbientLightRow, CanvasImageSource, [number, number, number, number]][] = [];
        for (const row of plan.lights) {
            const image = ready(assets.get(lightUrl(row)));
            if (!image) continue;
            const rect = sheetRect(drawn, row[0], row[1], T);
            ctx.drawImage(image, rect[0], rect[1], rect[2], rect[3]);
            lit.push([row, image, rect]);
        }
        // A fire dims from its own brightest pixels: destination-out with the light map itself takes
        // the most from the core and almost nothing from the faint spill, so no edge shows. Emitters
        // close enough that their rectangles touch dim together as one region.
        if (tier.animate) {
            ctx.globalCompositeOperation = 'destination-out';
            for (const [row, image, [rx, ry, rw, rh]] of lit) {
                let groups = clusters.get(row);
                if (!groups) clusters.set(row, groups = flickerClusters(row[3], row[0], row[1], T));
                for (const g of groups) {
                    const dim = 1 - emitterLevel(g.kind, g.seed, t, true);
                    if (dim <= .001) continue;
                    const sx = (g.l - row[0]) * perTile, sy = (g.t - row[1]) * perTile;
                    const sw = (g.r - g.l) * perTile, sh = (g.b - g.t) * perTile;
                    if (sw <= 0 || sh <= 0) continue;
                    // Placed by the sheet's own rounded rectangle, so the dim lines up with the light.
                    const kx = rw / data.lightPx, ky = rh / data.lightPx;
                    ctx.globalAlpha = dim;
                    ctx.drawImage(image, sx, sy, sw, sh, rx + sx * kx, ry + sy * ky, sw * kx, sh * ky);
                }
            }
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        lightsDirty = false;
    }
    const flickering = () => tier.animate && planFlickers;

    function motionRatio(view: AmbientView) {
        return tier.tier === 'B' && !windy ? Math.min(view.dpr, tier.waterDpr) : view.dpr;
    }
    /** Re-origins the motion canvas when it slid too far or zoomed; trees drawn there are gone. */
    function fitMotion(view: AmbientView) {
        const ratio = motionRatio(view);
        if (!motionDrawn || fit(motion, motionDrawn, view, ratio)) {
            motionDrawn = reorigin(motion, view, ratio);
            drawnTrees = [];
            return true;
        }
        return false;
    }

    // Each water image scaled once to the size it is drawn at. A scaled drawImage is most of a water
    // update's cost (eight a sheet, measured at 5 ms for three river sheets on a software canvas);
    // an unscaled copy of a cached canvas is a fraction of it. Rebuilt only when the zoom or the
    // whole-pixel rounding of a sheet changes; entries off the plan are dropped each update.
    const waterSized = new Map<string, { w: number; h: number; canvas: HTMLCanvasElement }>();
    const sized = (url: string, image: CanvasImageSource, w: number, h: number): CanvasImageSource => {
        let entry = waterSized.get(url);
        if (!entry || entry.w !== w || entry.h !== h) {
            const canvas = entry?.canvas ?? makeCanvas(), c = canvas?.getContext('2d');
            if (!canvas || !c) return image;
            canvas.width = w; canvas.height = h;
            c.drawImage(image, 0, 0, w, h);
            waterSized.set(url, entry = { w, h, canvas });
        }
        return entry.canvas;
    };

    function drawWater(view: AmbientView, t: number) {
        if (!data) return;
        const fresh = fitMotion(view), drawn = motionDrawn!, ctx = motion.getContext('2d');
        if (!ctx) return;
        const wanted = new Set<string>();
        for (const row of plan.water) { wanted.add(glintUrl(row)); wanted.add(maskUrl(row)); }
        for (const url of waterSized.keys()) if (!wanted.has(url)) waterSized.delete(url);
        const T = data.tileSize, side = Math.ceil(T * tileOn(drawn)) + 2;
        waterScratch ??= makeCanvas();
        const scratch = waterScratch?.getContext('2d');
        if (!waterScratch || !scratch) return;
        if (waterScratch.width < side || waterScratch.height < side) { waterScratch.width = side; waterScratch.height = side; }
        for (const row of plan.water) {
            const glint = ready(assets.get(glintUrl(row))), mask = ready(assets.get(maskUrl(row)));
            if (!glint || !mask) continue;
            // Whole-pixel corners, so the seam between two water sheets is not antialiased twice.
            const [x, y, w, h] = sheetRect(drawn, row[0], row[1], T);
            if (w <= 0 || h <= 0) continue;
            scratch.globalCompositeOperation = 'source-over';
            scratch.globalAlpha = 1;
            scratch.clearRect(0, 0, side, side);
            for (const pass of waterPasses(row[3], row[4], row[5], t)) {
                scratch.globalAlpha = pass.weight;
                const ox = pass.dx * w / T, oy = pass.dy * h / T;
                // A glint slid past the sheet edge is fed from the neighbour it slid away from.
                const nx = ox > 0 ? -T : ox < 0 ? T : 0, ny = oy > 0 ? -T : oy < 0 ? T : 0;
                const sources: [number, number][] = [[0, 0]];
                if (nx) sources.push([nx, 0]);
                if (ny) sources.push([0, ny]);
                if (nx && ny) sources.push([nx, ny]);
                for (const [sx, sy] of sources) {
                    const other = sx || sy ? index?.water.get(`${row[0] + sx},${row[1] + sy}`) : row;
                    const image = other === row ? glint : other && ready(assets.get(glintUrl(other)));
                    if (image && other) scratch.drawImage(sized(glintUrl(other), image, w, h), Math.round(sx / T * w + ox), Math.round(sy / T * h + oy));
                }
            }
            const maskAt = sized(maskUrl(row), mask, w, h);
            scratch.globalAlpha = 1;
            scratch.globalCompositeOperation = 'destination-in';
            scratch.drawImage(maskAt, 0, 0);
            scratch.globalCompositeOperation = 'source-over';
            // The mask never covers an upright cut-out, so erasing by it leaves the stirring trees alone.
            if (!fresh) { ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(maskAt, x, y); }
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(waterScratch, 0, 0, w, h, x, y, w, h);
        }
        ctx.globalCompositeOperation = 'source-over';
    }

    /** Erases the trees drawn last time, then, when `stir`, draws the K nearest again shifted. */
    function drawWind(view: AmbientView, t: number, stir: boolean) {
        if (!data) return;
        const fresh = fitMotion(view), drawn = motionDrawn!, ctx = motion.getContext('2d');
        if (!ctx) return;
        const strength = windStrength(host.weather?.()), tile = tileOn(drawn);
        // Erase only the trees' own pixels: the water around them stays as drawn.
        if (!fresh && drawnTrees.length) {
            ctx.globalCompositeOperation = 'destination-out';
            for (const { tree, image } of drawnTrees) {
                const [x, y] = px(drawn, tree.l, tree.t);
                ctx.drawImage(image, x, y, tree.w * tile, tree.h * tile);
            }
            ctx.globalCompositeOperation = 'source-over';
        }
        drawnTrees = [];
        if (!stir || !(strength > 0)) return;
        windScratch ??= makeCanvas();
        const scratch = windScratch?.getContext('2d');
        if (!windScratch || !scratch) return;
        const amplitude = strength;   // at most one pixel of this canvas
        for (const tree of swaying) {
            const image = ready(assets.get(tree.url));
            const front = fronts.get(tree.index) ?? [];
            if (!image || front.some(piece => !ready(assets.get(piece.url)))) continue;
            const w = tree.w * tile, h = tree.h * tile, cw = Math.ceil(w) + 2, ch = Math.ceil(h) + 2;
            if (cw > 2048 || ch > 2048) continue;
            if (windScratch.width < cw || windScratch.height < ch) { windScratch.width = Math.max(windScratch.width, cw); windScratch.height = Math.max(windScratch.height, ch); }
            const dx = gust(tree.fx, tree.fy, t) * amplitude, dy = gust(tree.fx + 31, tree.fy, t * .8) * amplitude * .35;
            scratch.globalCompositeOperation = 'source-over';
            scratch.clearRect(0, 0, cw, ch);
            scratch.drawImage(image, 1 + dx, 1 + dy, w, h);
            // The tree's own alpha, unshifted: only interior pixels move, the outline never changes.
            scratch.globalCompositeOperation = 'destination-in';
            scratch.drawImage(image, 1, 1, w, h);
            // Whatever stands in front keeps standing in front.
            scratch.globalCompositeOperation = 'destination-out';
            for (const piece of front) scratch.drawImage(ready(assets.get(piece.url))!, 1 + (piece.l - tree.l) * tile, 1 + (piece.t - tree.t) * tile, piece.w * tile, piece.h * tile);
            scratch.globalCompositeOperation = 'source-over';
            const [x, y] = px(drawn, tree.l, tree.t);
            ctx.drawImage(windScratch, 0, 0, cw, ch, x - 1, y - 1, cw, ch);
            drawnTrees.push({ tree, image });
        }
    }

    function frame(now: number, view: AmbientView) {
        if (disposed) return;
        try {
            frameNo++;
            if (!data || !index || !view || !(view.scale > 0) || !terrain.width) { show(lights, false); show(motion, false); return; }
            readTier(now);
            readSky(now);
            windy = tier.wind && windStrength(host.weather?.()) > 0;
            // An idle tick (by day, no water near, calm or stilled wind, the same view as last time)
            // allocates nothing: both canvases are already hidden and nothing in the plan could draw.
            if (view === lastView && quiet && !drawnTrees.length && !(tier.lights && night > 0 && plan.lights.length)
                && !(tier.water && plan.water.length) && !(windy && data.trees.length)) return;
            if (view !== lastView) {
                lastView = view;
                const camera = `${view.originX}:${view.originY}:${view.scale}`;
                if (camera !== cameraKey) { cameraKey = camera; stillSince = now; }
            }
            const box = bounds(view);
            replan(view, box);
            const still = now - stillSince > 300;

            const lightsOn = tier.lights && night > 0 && plan.lights.length > 0;
            show(lights, lightsOn);
            const motionOn = (tier.water && plan.water.length > 0) || (windy && swaying.length > 0) || drawnTrees.length > 0;
            if (!motionOn && motionDrawn) { motion.getContext('2d')?.clearRect(0, 0, motion.width, motion.height); motionDrawn = undefined; }
            show(motion, motionOn);
            quiet = !lightsOn && !motionOn;

            const t = now / 1000, gap = (layer: AmbientLayer, fps: number) => fps > 0 && now - lastRun[layer] >= 1000 / fps - 4;
            const lightsSlide = lightsOn && !!lightsDrawn && fit(lights, lightsDrawn, view, 1);
            const motionSlide = motionOn && !!motionDrawn && fit(motion, motionDrawn, view, motionRatio(view));
            // Trees stir while the camera holds still; walking, they rest as painted.
            const wantWind = windy && still && swaying.length > 0;
            const due: Partial<Record<AmbientLayer, boolean>> = {
                lights: lightsOn && (lightsDirty || !lightsDrawn || (flickering() && gap('lights', tier.lightFps))),
                water: tier.water && plan.water.length > 0 && gap('water', tier.waterFps),
                wind: (wantWind && gap('wind', tier.windFps)) || (!wantWind && drawnTrees.length > 0),
            };
            const urgent: Partial<Record<AmbientLayer, boolean>> = {
                lights: lightsOn && (lightsSlide || !lightsDrawn),
                water: motionOn && tier.water && (motionSlide || !motionDrawn),
                wind: motionOn && !tier.water && (motionSlide || !motionDrawn),
            };
            const waited = (layer: AmbientLayer, fps: number) => fps > 0 ? (now - lastRun[layer]) * fps / 1000 : 0;
            const overdue = { lights: waited('lights', tier.lightFps), water: waited('water', tier.waterFps), wind: waited('wind', tier.windFps) };
            const layer = pickAmbientLayer(frameNo, due, urgent, overdue);
            if (!layer) return;
            firstUse = false;
            const started = performance.now();
            if (layer === 'lights') drawLights(view, t);
            else if (layer === 'water') drawWater(view, t);
            else drawWind(view, t, wantWind);
            lastRun[layer] = now;
            const before = governor.level;
            // A run that drew an asset for the first time paid its upload; that one-off spike is not
            // the layer's steady cost, and the governor never steps back, so it is not counted.
            if (!firstUse) governor.sample(performance.now() - started);
            if (governor.fresh) lights.dataset.ambientMs = governor.average.toFixed(2);
            if (governor.level !== before) tierAt = -Infinity;
        } catch {
            // Decoration must never take the world down: switch the layer off for this mount.
            dispose();
        }
    }

    function dispose() {
        disposed = true;
        for (const entry of assets.values()) entry.release?.();
        assets.clear();
        shrink(waterScratch); shrink(windScratch); waterScratch = windScratch = undefined;
        for (const canvas of [motion, lights]) {
            try { canvas.hidden = true; canvas.width = 0; canvas.height = 0; canvas.style.transform = ''; } catch { /* already gone */ }
        }
        data = undefined; index = undefined; swaying = []; drawnTrees = []; fronts.clear(); treeRows = undefined; pieceCache.clear(); treeSet = undefined; lastView = undefined;
    }

    return { frame, dispose, get loaded() { return !!data; } };
}
