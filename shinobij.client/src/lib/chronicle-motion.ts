/**
 * Chronicle Showdown's bone motion layer. A rigged Monster's own painted
 * figure is laid on a fine mesh and bent by a few soft bones (head, limbs,
 * wings, tail, cape). On destruction the same mesh separates along lit
 * fractures. The spell plates take the colour of the cast. The shards take
 * the printed element of the defeated card. Rigs load when a duel opens.
 *
 * Grandeur follows printed ATK: a 300 ATK Monster casts a quick, small
 * spell; a 3800 ATK one winds up longer, throws bigger and freezes the frame
 * harder on contact.
 *
 * It draws on one fixed WebGL overlay above the board, and only while
 * something plays. The figures stand upright facing the camera on every
 * board (the raked desktop mat counter-rotates them), so the flat overlay
 * matches them, and it never repaints the raked layer underneath.
 */
import { lightAt } from "./chronicle-light";
import { prepareChronicleBatch } from "./chronicle-particles";
import { chronicleCastTiming } from "./chronicle-clash";
import { drawShardLight, fractureSites, MASK_SIZE, shardFlight, shatterStyle, SHARD_FLIGHT_SECONDS, type ShatterStyle } from "./chronicle-shatter";

type Pt = [number, number];
type Role = "head" | "tail" | "cape" | "limbL" | "limbR" | "wingL" | "wingR";
type Bone = { r: Role; a: Pt; b: Pt; s: number; p: Pt; g?: ["x" | "y", "<" | ">", number] };
/** `k`: how far this figure's bones may bend (0-1, default 1). The rigger
 *  lowers it for art whose shape would tear at full strength; whole-body
 *  moves (lunge, recoil, squash) are not scaled. */
type View = { size: Pt; root: Pt; cast: Pt; bones: Bone[]; k?: number };
type Spell = "orb" | "rain" | "beam" | "slash" | "blades" | "pebble";
type Death = "shatter" | "ash" | "implode" | "crumble" | "scatter" | "poof";
/**
 * A generated attack clip for the front view, on a flat green key the shader
 * removes. `box` is where the still figure sits inside the clip's `size`,
 * so the clip lines up with the figure on the board; `release` is the
 * second the spell leaves. `from` tracks the limb that throws it, as
 * [second, x, y] in clip pixels, so the spell gathers on it and leaves from it.
 */
type Clip = { src: string; size: Pt; box: [number, number, number, number]; release: number; from?: [number, number, number][] };

/** Where a point of the clip is on screen, for this figure. */
function clipToScreen(fig: ChronicleMotionFigure, clip: Clip, x: number, y: number): Pt {
  const { rect, mirrored } = fig;
  const [bx, by, bw] = clip.box;
  const k = rect.width / bw;
  return [mirrored ? rect.left + rect.width - (x - bx) * k : rect.left + (x - bx) * k, rect.top + (y - by) * k];
}

/** The throwing limb at second `t` of the clip, on screen (or null when untracked). */
function clipFrom(fig: ChronicleMotionFigure, clip: Clip, t: number): Pt | null {
  const track = clip.from;
  if (!track?.length) return null;
  let i = 0;
  while (i < track.length - 1 && track[i + 1][0] <= t) i++;
  const [ta, xa, ya] = track[i], [tb, xb, yb] = track[Math.min(i + 1, track.length - 1)];
  const k = tb > ta ? clamp01((t - ta) / (tb - ta)) : 0;
  return clipToScreen(fig, clip, xa + (xb - xa) * k, ya + (yb - ya) * k);
}
/** `art`: where the Monster's main part sits in its card art, as percent of
 *  the art (centre x, centre y, height), so the summon cut-in can frame it. */
type Rig = { spell: Spell; death: Death; front: View; back: View; clip?: Clip; art?: [number, number, number] };
type Box = { left: number; top: number; width: number; height: number };

/** A figure as it stood on the board: its art, where, and which way it faced. */
export type ChronicleMotionFigure = {
  key: string;
  cardId: string;
  src: string;
  rect: Box;
  mirrored: boolean;
  attack?: number;
  element?: string;
  /** The live figure image, hidden while the overlay draws it. */
  img?: HTMLImageElement | null;
  standIn?: HTMLElement;
};

const PLATE = (name: string) => `/combat-vfx/${name}.webp`;
const CORE: Record<string, string> = {
  Fire: PLATE("fire60-smart"), Water: PLATE("water60"), Earth: PLATE("earth60"),
  Wind: PLATE("wind60"), Lightning: PLATE("lightning60"),
};
const SMALL: Record<string, string> = {
  Fire: PLATE("fire"), Water: PLATE("water"), Earth: PLATE("earth"), Wind: PLATE("wind"), Lightning: PLATE("lightning"),
};
const HIT_EXTRA: Record<string, string> = {
  Fire: PLATE("impact"), Water: PLATE("coast-rime-lock-break-v1"), Earth: PLATE("earth"), Wind: PLATE("wind"), Lightning: PLATE("lightning"),
};
const PLAIN = "/chronicle/fx/direct-impact-v1.webp";
const PLATES = [...new Set([...Object.values(CORE), ...Object.values(SMALL), ...Object.values(HIT_EXTRA), PLAIN,
  PLATE("coast-rime-lock-v1"), PLATE("slash"), PLATE("spark-status-smart")])];

type PackedBone = [Role, Pt, Pt, number, Pt, Bone["g"]?];
type JointRole = [Role] | [Role, "x" | "y", "<" | ">"];
type JointData = [number, number, number, number, number, number, number, number, number?];
type PackedView = [Pt, Pt, Pt, (PackedBone | JointData)[], number?];
type PackedRig = Omit<Rig, "front" | "back"> & { front: PackedView; back: PackedView };

// Local source, cached tuple rigs and current builds share the same pose code.
export function readChronicleRigs(data: { cards?: Record<string, Rig>; roles?: JointRole[]; rigs?: Record<string, PackedRig> } | null) {
  if (!data?.rigs) return data?.cards ?? {};
  const legacy = (values: PackedBone | JointData): values is PackedBone => typeof values[0] === "string";
  const joint = (values: PackedBone | JointData): Bone => {
    if (legacy(values)) {
      const [r, a, b, s, p, g] = values;
      return g ? { r, a, b, s, p, g } : { r, a, b, s, p };
    }
    const [index, x, y, endX, endY, s, px, py, threshold] = values;
    const role = data.roles?.[index];
    if (!role || (role.length === 3) !== (threshold !== undefined)) throw new Error("Missing joint role or gate");
    const bone: Bone = { r: role[0], a: [x, y], b: [endX, endY], s, p: [px, py] };
    if (role.length === 3 && threshold !== undefined) bone.g = [role[1], role[2], threshold];
    return bone;
  };
  const view = ([size, root, cast, joints, k]: PackedView): View => ({
    size, root, cast, ...(k === undefined ? {} : { k }),
    bones: joints.map(joint),
  });
  const result: Record<string, Rig> = {};
  for (const [id, rig] of Object.entries(data.rigs)) {
    result[id] = { ...rig, front: view(rig.front), back: view(rig.back) };
  }
  return result;
}

let rigs: Record<string, Rig> | null = null;
let loading: Promise<void> | null = null;
let host: HTMLElement | null = null;
let motionSession = 0;

/** Fetches the rigs once; the board calls it when a duel opens, naming the
 *  table so the layer stacks just under its damage numbers. */
export function primeChronicleMotion(table?: HTMLElement | null): Promise<void> {
  if (table) host = table;
  if (typeof fetch !== "function") return Promise.resolve();
  const session = motionSession;
  loading ??= fetch("/chronicle/motion/rigs.json?v=5")
    .then(response => (response.ok ? response.json() : null))
    .then(data => { rigs = readChronicleRigs(data); })
    .catch(() => { rigs = {}; });
  return loading.then(() => {
    if (session === motionSession && motionAllowed()) gl();
  });
}

function motionAllowed(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    && !document.documentElement.classList.contains("lite-fx");
}

/** The card art's framing for the summon cut-in, when the rigs know it. */
export function chronicleArtFocus(cardId: string): [number, number, number] | undefined {
  return rigs?.[cardId]?.art;
}

/** True when this Monster has a rig and the overlay can run here. */
export function chronicleMotionRigged(cardId: string | undefined): boolean {
  return Boolean(cardId && rigs?.[cardId]) && motionAllowed() && Boolean(gl());
}

// ── Mesh ─────────────────────────────────────────────────────────────────
/** Per-vertex weights for the life layer (breath, fur ripple, follow-through). */
type Life = { swell: Float32Array; flutter: Float32Array; drag: Float32Array; phase: Float32Array; cx: number; cy: number };
type Mesh = { view: View; fractureSeed: number; rest: Float32Array; uv: Float32Array; weights: Float32Array[]; index: Uint16Array; pieces: Map<number, Pieces>; life?: Life };
type Pieces = { rest: Float32Array; uv: Float32Array; piece: Uint16Array; edge: Float32Array; seeds: Pt[]; rand: Float32Array };
const meshes = new Map<string, Mesh>();

function segDist(x: number, y: number, a: Pt, b: Pt): number {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby) / (abx * abx + aby * aby || 1)));
  return Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t);
}

export function chronicleFrontRig(id: string) {
  return rigs?.[id]?.front;
}

// Both the close-up and the board use the same soft joint boundaries.
export function chronicleBoneWeight(bone: Bone, x: number, y: number) {
  let gate = 1;
  if (bone.g) {
    const v = bone.g[0] === "x" ? x : y;
    gate = clamp01((bone.g[1] === "<" ? bone.g[2] - v : v - bone.g[2]) / bone.s);
    gate = gate * gate * (3 - 2 * gate);
  }
  const d = segDist(x, y, bone.a, bone.b);
  return gate * Math.exp(-(d * d) / (2 * bone.s * bone.s));
}

function meshKey(cardId: string, back: boolean) {
  return `${cardId}:${back ? "b" : "f"}`;
}

function meshFor(cardId: string, back: boolean): Mesh | null {
  const rig = rigs?.[cardId];
  if (!rig) return null;
  const key = meshKey(cardId, back);
  const cached = meshes.get(key);
  if (cached) return cached;
  const view = back ? rig.back : rig.front;
  const [w, h] = view.size;
  const step = Math.max(w, h) / 96;
  const cols = Math.ceil(w / step) + 1, rows = Math.ceil(h / step) + 1;
  const rest = new Float32Array(cols * rows * 2), uv = new Float32Array(cols * rows * 2);
  const weights = view.bones.map(() => new Float32Array(cols * rows));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, x = Math.min(w, c * step), y = Math.min(h, r * step);
    rest[i * 2] = x; rest[i * 2 + 1] = y; uv[i * 2] = x / w; uv[i * 2 + 1] = y / h;
    let total = 0;
    view.bones.forEach((bone, j) => {
      weights[j][i] = chronicleBoneWeight(bone, x, y);
      total += weights[j][i];
    });
    if (total > 1) for (const weight of weights) weight[i] /= total;
  }
  const index = new Uint16Array((cols - 1) * (rows - 1) * 6);
  let n = 0;
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const i = r * cols + c;
    index.set([i, i + 1, i + cols, i + 1, i + cols + 1, i + cols], n);
    n += 6;
  }
  // Keep one stable fracture pattern per view. A mixed row should not
  // open along identical seams or throw identical pieces in lockstep.
  let fractureSeed = 17;
  for (const ch of key) fractureSeed = (fractureSeed * 131 + ch.charCodeAt(0)) % 2147483647;
  const mesh = { view, fractureSeed, rest, uv, weights, index, pieces: new Map() };
  meshes.set(key, mesh);
  return mesh;
}

/**
 * Where the life layer acts. The chest swells around a point half way up the
 * body; loose parts (tails, capes, scarves, wings) flutter and trail the most,
 * the head a little, the rest of the coat a touch at its sides; feet stay
 * planted so the figure never slides off its ground line.
 */
function lifeFor(mesh: Mesh): Life {
  if (mesh.life) return mesh.life;
  const { view, rest, weights } = mesh;
  const [w, h] = view.size, [rx, ry] = view.root;
  const n = rest.length / 2;
  const cx = rx, cy = ry - h * 0.5, sigma = h * 0.2;
  const swell = new Float32Array(n), flutter = new Float32Array(n), drag = new Float32Array(n), phase = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = rest[i * 2], y = rest[i * 2 + 1];
    let limb = 0, head = 0, loose = 0;
    view.bones.forEach((b, j) => {
      const wt = weights[j][i];
      if (b.r === "limbL" || b.r === "limbR") limb += wt;
      else if (b.r === "head") head += wt;
      else loose += wt;
    });
    // Squared, so the trail stays on the scarf or tail itself and does not
    // drag the coat it lies on.
    loose = Math.min(1, loose) ** 2;
    const planted = clamp01((ry - y) / (h * 0.18)) * (1 - 0.8 * Math.min(1, limb));
    const edge = clamp01(Math.abs(x - cx) / (w * 0.5));
    const d2 = (x - cx) ** 2 + (y - cy) ** 2;
    swell[i] = Math.exp(-d2 / (2 * sigma * sigma)) * planted * (1 - 0.7 * head);
    flutter[i] = Math.min(1, loose + 0.35 * edge * edge) * planted;
    drag[i] = Math.min(1, loose + 0.15 * head + 0.1) * planted;
    phase[i] = (y / (h * 0.16)) * 2 * Math.PI + (x / (w * 0.3)) * Math.PI;
  }
  return (mesh.life = { swell, flutter, drag, phase, cx, cy });
}

// A tiny coverage map read once from the decoded image. This never reads
// the GPU framebuffer. Discard it with the corresponding texture.
const masks = new WeakMap<WebGLTexture, Uint16Array>();
let maskCanvas: CanvasRenderingContext2D | null | undefined;
function cacheCoverage(tex: WebGLTexture, img: HTMLImageElement) {
  try {
    if (maskCanvas === undefined) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = MASK_SIZE;
      maskCanvas = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!maskCanvas) return;
    maskCanvas.clearRect(0, 0, MASK_SIZE, MASK_SIZE);
    maskCanvas.drawImage(img, 0, 0, MASK_SIZE, MASK_SIZE);
    const pixels = maskCanvas.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data;
    const filled: number[] = [];
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 112) filled.push(i >> 2);
    masks.set(tex, Uint16Array.from(filled));
  } catch {
    // Restrictive image readback settings still allow a full mesh break.
    maskCanvas = undefined;
  }
}

/** The figure split into `count` pieces along a Voronoi break. */
function piecesFor(mesh: Mesh, count: number, tex: WebGLTexture): Pieces {
  const cached = mesh.pieces.get(count);
  if (cached) return cached;
  let seed = (count * 7919 + mesh.fractureSeed) % 2147483647 || 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const [w, h] = mesh.view.size;
  const seeds = fractureSites(w, h, count, rnd, masks.get(tex));
  const tris = mesh.index.length / 3;
  const first = new Int16Array(mesh.rest.length / 2).fill(-1);
  const edge = new Float32Array(tris * 3);
  const rest = new Float32Array(tris * 6), uv = new Float32Array(tris * 6), piece = new Uint16Array(tris * 3);
  for (let t = 0; t < tris; t++) {
    const ids = [mesh.index[t * 3], mesh.index[t * 3 + 1], mesh.index[t * 3 + 2]];
    const cx = (mesh.rest[ids[0] * 2] + mesh.rest[ids[1] * 2] + mesh.rest[ids[2] * 2]) / 3;
    const cy = (mesh.rest[ids[0] * 2 + 1] + mesh.rest[ids[1] * 2 + 1] + mesh.rest[ids[2] * 2 + 1]) / 3;
    let best = 0, bestD = Infinity;
    for (let k = 0; k < count; k++) {
      const d = (seeds[k][0] - cx) ** 2 + (seeds[k][1] - cy) ** 2;
      if (d < bestD) { bestD = d; best = k; }
    }
    ids.forEach((id, v) => {
      rest[(t * 3 + v) * 2] = mesh.rest[id * 2]; rest[(t * 3 + v) * 2 + 1] = mesh.rest[id * 2 + 1];
      uv[(t * 3 + v) * 2] = mesh.uv[id * 2]; uv[(t * 3 + v) * 2 + 1] = mesh.uv[id * 2 + 1];
      piece[t * 3 + v] = best;
      if (first[id] === -1) first[id] = best;
      else if (first[id] !== best) first[id] = -2;
    });
  }
  const rand = new Float32Array(count * 4).map(() => rnd());
  for (let i = 0; i < mesh.index.length; i++) edge[i] = first[mesh.index[i]] === -2 ? 1 : 0;
  const out = { rest, uv, piece, edge, seeds, rand };
  mesh.pieces.set(count, out);
  return out;
}

/** How many pieces each death breaks the figure into. */
// Share topology across materials. Only the ballistic and erosion profiles
// change on impact, including when a sweep hits an entire board at once.
const PIECES = 56;
const warmed = new Map<string, { mesh: string }>();

function prepareWhenIdle(work: () => void, timeout: number) {
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(work, { timeout });
  else window.setTimeout(work, timeout);
}

/** Builds a figure's mesh, death pieces and texture while the board is idle,
 *  so its first spell or death does not stall a frame. */
export function warmChronicleMotion(cardId: string, src: string): void {
  if (!chronicleMotionRigged(cardId)) return;
  const known = warmed.get(src);
  if (known) {
    warmed.delete(src);
    warmed.set(src, known);
    return;
  }
  const back = src.endsWith("-back.webp");
  const entry = { mesh: meshKey(cardId, back) };
  warmed.set(src, entry);
  // A full animated row can consume every idle period. Spread the fallback
  // deadlines across the ten slots and prioritize the first strike over debris.
  const slot = (warmed.size - 1) % 10;
  prepareWhenIdle(() => {
    if (warmed.get(src) !== entry) return;
    const clip = rigs![cardId].clip;
    if (clip && !back) video(clip.src);
    const mesh = meshFor(cardId, back);
    void texture(src).then(tex => {
      if (!tex || !mesh || warmed.get(src) !== entry) return;
      prepareWhenIdle(() => {
        if (warmed.get(src) === entry) piecesFor(mesh, PIECES, tex);
      }, 480 + slot * 65);
    });
  }, 120 + slot * 22);
}

// ── Poses ────────────────────────────────────────────────────────────────
type Xf = { r: number; tx: number; ty: number };
type Pose = {
  bones: Partial<Record<Role, Xf>>;
  root: { r: number; sx: number; sy: number; tx: number; ty: number };
  push: Pt; flash: number; tint: number; tintColor: [number, number, number]; alpha: number;
  /** Chest swell, a fraction of the body's size (breath). */
  swell: number;
};
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const seg = (u: number, a: number, b: number) => clamp01((u - a) / (b - a));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeIn = (t: number) => t * t * t;
const deg = (d: number) => (d * Math.PI) / 180;
/** 1 → 0 like a return to rest, but it swings about 16% past rest and
 *  settles there, the way a body carries through a blow. */
const settle = (x: number) => (x >= 1 ? 0 : (1 - x) ** 2 * Math.cos(1.45 * Math.PI * x));

function blankPose(): Pose {
  return { bones: {}, root: { r: 0, sx: 1, sy: 1, tx: 0, ty: 0 }, push: [0, 0], flash: 0, tint: 0, tintColor: [1, 1, 1], alpha: 1, swell: 0 };
}
function bone(p: Pose, role: Role): Xf {
  return (p.bones[role] ??= { r: 0, tx: 0, ty: 0 });
}
function breathe(p: Pose, t: number): void {
  // Inhale quickly, hold, then let the head and tips follow the rib cage.
  // The small glance has a longer period and never moves the planted feet.
  const b = 2 * Math.PI * t / 2.83;
  const chest = Math.sin(b) + .16 * Math.sin(b * 2 + .88);
  const glance = Math.sin(.77 * t) * Math.max(0, Math.cos(t * 1.22)) ** 4;
  const head = bone(p, "head");
  p.swell += .024 * chest;
  head.r += deg(1.65) * Math.sin(b - .47) + deg(1.28) * glance;
  head.ty -= 1.23 * Math.sin(b - .22);
  head.tx += 1.8 * glance;
  bone(p, "tail").r += deg(5.1) * Math.sin(t * 2.9 - .44) + deg(1.35) * Math.sin(b - 1);
  bone(p, "cape").r += deg(2.9) * Math.sin(t * 3.67 + .4 * chest);
  bone(p, "wingL").r += deg(2.9) * Math.sin(b - .55) + deg(.73) * Math.sin(t * 4.9);
  bone(p, "wingR").r -= deg(2.9) * Math.sin(b - .68) + deg(.73) * Math.sin(t * 4.9 - .3);
}

/** Which way the blow goes: on screen (`dir`, unit), in the figure's own
 *  pixels (`fdir`, unit), how far a full lunge carries (`reach`, screen px),
 *  and `depth`, +1 straight at the camera (down the board) to -1 away. */
type Aim = { dir: Pt; fdir: Pt; reach: number; depth: number };

/**
 * The caster's body through its spell. The figures face the camera, so a
 * rotation in the picture plane only reads as tipping over: the body works
 * through squash, stretch, the lunge itself and its size as it comes toward
 * or away from the camera. Bones still turn where a real joint would (wings
 * beating, tails, capes, a short arm cut).
 */
function castPose(p: Pose, spell: Spell, u: number, w: number, end: number, a: number, aim: Aim): void {
  const load = w * 0.72;
  const crouch = easeOut(seg(u, 0, load)) * (1 - easeIn(seg(u, load, w)));
  const out = easeOut(seg(u, load, w)) * settle(seg(u, w + 0.16, end));
  const whip = Math.sin(Math.PI * seg(u, load, w + 0.12));   // stretch while moving fast
  // A breath drawn in through the wind-up and let go on the strike.
  p.swell += 0.05 * easeOut(seg(u, 0, w * 0.8)) * (1 - easeIn(seg(u, w * 0.8, w + 0.05))) - 0.025 * Math.max(0, out);
  const head = bone(p, "head");
  const lunge = (k: number, share: number) => {
    p.push[0] += aim.dir[0] * aim.reach * share * k;
    p.push[1] += aim.dir[1] * aim.reach * share * k;
    const grow = 1 + 0.16 * aim.depth * share * k;
    p.root.sx *= grow; p.root.sy *= grow;
  };
  const squash = (k: number) => { p.root.sy *= 1 - 0.13 * k; p.root.sx *= 1 + 0.07 * k; };
  const stretch = (k: number) => { p.root.sy *= 1 + 0.09 * k; p.root.sx *= 1 - 0.05 * k; };
  const headAt = (k: number, px: number) => { head.tx += aim.fdir[0] * px * k; head.ty += aim.fdir[1] * px * k; };
  switch (spell) {
    case "rain": {
      // Climbs on beating wings, then stoops at the target as the fire falls.
      const rise = easeOut(seg(u, 0, w)) * settle(seg(u, w + 0.25, end));
      const beat = Math.sin(u * (16 + 8 * a)) * (1 - seg(u, w + 0.3, end));
      p.push[1] -= aim.reach * 0.45 * rise;
      const grow = 1 + 0.08 * rise; p.root.sx *= grow; p.root.sy *= grow;
      bone(p, "wingL").r += deg(16 * a) * beat + deg(10 * a) * rise;
      bone(p, "wingR").r -= deg(16 * a) * beat + deg(10 * a) * rise;
      lunge(out, 0.25);
      stretch(whip);
      headAt(out, 26 * a);
      bone(p, "tail").r += deg(10 * a) * beat;
      break;
    }
    case "beam":
      // Gathers low, then the beam's force throws it back on its heels.
      squash(crouch);
      head.ty -= 22 * a * crouch;
      lunge(out, -0.16);
      stretch(whip);
      headAt(out, 30 * a);
      if (out > 0.2) { p.push[0] += Math.sin(u * 90) * 2.5 * out; p.push[1] += Math.cos(u * 77) * 2 * out; }
      bone(p, "wingL").r += deg(-14 * a) * (crouch + out);
      bone(p, "wingR").r += deg(14 * a) * (crouch + out);
      bone(p, "tail").r += deg(16 * a) * out;
      break;
    case "slash":
      // Drops low, then dashes in to cut and springs home.
      squash(crouch * 1.2);
      lunge(out, 0.75);
      stretch(whip * 1.3);
      bone(p, "limbR").r += deg(-18 * a) * crouch + deg(24 * a) * out;
      bone(p, "limbL").r += deg(8 * a) * crouch;
      bone(p, "cape").r += deg(-14 * a) * whip;
      headAt(out, 10 * a);
      break;
    case "blades": {
      // Two quick hops forward, a cut on each.
      const hop1 = Math.sin(Math.PI * seg(u, load * 0.5, w)), hop2 = Math.sin(Math.PI * seg(u, w, w + 0.22));
      squash(crouch * 0.8);
      lunge(hop1 + hop2 * 1.2, 0.18);
      p.push[1] -= aim.reach * 0.08 * (hop1 + hop2);
      bone(p, "limbL").r += deg(34 * a) * (hop1 + hop2) - deg(20 * a) * crouch;
      bone(p, "limbR").r -= deg(34 * a) * (hop1 + hop2) - deg(20 * a) * crouch;
      headAt(hop1 + hop2, 8 * a);
      break;
    }
    case "pebble": {
      // A crouch, a bounce up and a little forward lob.
      const hop = Math.sin(Math.PI * seg(u, load, w + 0.18));
      squash(crouch * 1.3);
      p.push[1] -= aim.reach * 0.3 * hop;
      lunge(hop, 0.12);
      stretch(hop);
      bone(p, "limbL").r += deg(-22 * a) * hop;
      bone(p, "limbR").r += deg(22 * a) * hop;
      break;
    }
    default: { // orb: pulls back and rears up, coils, then drives forward behind the throw.
      // Rear 0 → 55% of the wind-up, coil 55 → 85%, then the drive.
      const rear = easeOut(seg(u, 0, w * 0.55)) * (1 - ease(seg(u, w * 0.55, w * 0.85)));
      const back = easeOut(seg(u, 0, w * 0.55)) * (1 - easeIn(seg(u, w * 0.85, w)));
      const coil = Math.sin(Math.PI * seg(u, w * 0.5, w));
      const drive = easeOut(seg(u, w * 0.85, w + 0.05)) * settle(seg(u, w + 0.16, end));
      lunge(back, -0.4);                         // backs away from the target
      p.push[1] -= aim.reach * 0.17 * rear;      // and rears up
      // Shape changes stay small (a long neck or a stumpy body reads as broken
      // art); the energy comes from the travel, the afterimage and the recoil.
      stretch(rear * 0.8);
      squash(coil * 0.8);
      head.ty -= 22 * a * rear;
      lunge(drive, 0.5);
      stretch(drive * 0.6);
      headAt(drive, 22 * a);
      bone(p, "limbL").r += deg(10 * a) * drive;
      bone(p, "limbR").r -= deg(10 * a) * drive;
      bone(p, "tail").r += deg(18 * a) * rear - deg(12 * a) * drive;
      bone(p, "cape").r += deg(-10 * a) * rear + deg(14 * a) * whip;
      bone(p, "wingL").r += deg(-12 * a) * rear;
      bone(p, "wingR").r += deg(12 * a) * rear;
      break;
    }
  }
}

// ── GL ───────────────────────────────────────────────────────────────────
type Gl = {
  program: WebGLProgram;
  batch?: ReturnType<typeof prepareChronicleBatch>;
  ctx: WebGLRenderingContext; canvas: HTMLCanvasElement;
  loc: { pos: number; uv: number; va: number };
  u: Record<string, WebGLUniformLocation | null>;
  buf: { pos: WebGLBuffer; uv: WebGLBuffer; va: WebGLBuffer; idx: WebGLBuffer; quadUv: WebGLBuffer };
  /** Textures belong to one context, so each keeps its own. */
  textures: Map<string, Promise<WebGLTexture | null>>;
  ready: Map<string, WebGLTexture>;
};
let glState: Gl | null | undefined;
let platesPrimed = false;

function fitOverlay(canvas: HTMLCanvasElement, preparing = false) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
  // Allocate ordinary viewports before the first hit. Very large AA
  // surfaces should only consume that memory once an action needs them.
  if (!preparing || w * h <= 2_400_000) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }
  return dpr;
}

/** The overlay: one fixed canvas above the board. */
function gl(): Gl | null {
  if (glState === undefined) glState = makeGl("chronicle-motion-layer");
  if (glState && rigs && !platesPrimed) {
    platesPrimed = true;
    fitOverlay(glState.canvas, true);
    for (const src of PLATES) void texture(src, glState);
  }
  return glState;
}

function makeGl(className: string): Gl | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: true });
  if (!ctx) return null;
  // A context reset invalidates the programs and textures backing the
  // hidden images. Show the original artwork now. Recreate only the lost
  // renderer when the board next requests motion, even on a rematch.
  canvas.addEventListener("webglcontextlost", () => {
    if (glState?.canvas !== canvas && idleGlState?.canvas !== canvas) return;
    const table = host;
    releaseChronicleMotion(table);
    if (glState?.canvas === canvas) glState = undefined;
    if (idleGlState?.canvas === canvas) idleGlState = undefined;
    if (table?.isConnected) host = table;
  });
  const compile = (type: number, src: string) => { const s = ctx.createShader(type)!; ctx.shaderSource(s, src); ctx.compileShader(s); return s; };
  const prog = ctx.createProgram()!;
  ctx.attachShader(prog, compile(ctx.VERTEX_SHADER, `
    attribute vec2 pos; attribute vec2 uv; attribute vec3 va; uniform vec2 res; uniform vec2 shift;
    varying vec2 vuv; varying float vva; varying float edge; varying float facet;
    void main() { vuv = uv; vva = va.x; edge = va.y; facet = va.z; gl_Position = vec4((pos + shift) / res * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0); }`));
  ctx.attachShader(prog, compile(ctx.FRAGMENT_SHADER, `
    precision mediump float; varying vec2 vuv; varying float vva; varying float edge; varying float facet;
    uniform sampler2D tex; uniform float flash; uniform float alpha; uniform float tint; uniform float grade;
    uniform vec3 tintColor; uniform vec4 sil; uniform float key; uniform vec3 fracture;
    uniform vec3 spill; uniform vec4 beam;
    void main() {
      vec4 c = texture2D(tex, vuv);
      if (key > 0.0) {
        // A clip on a green key: alpha from how much greener than red/blue, then no green spill.
        float other = max(c.r, c.b), a = 1.0 - clamp((c.g - other - 0.12) / 0.24, 0.0, 1.0);
        c = vec4(c.r, min(c.g, other + 0.05), c.b, 1.0) * a;
      }
      if (sil.a > 0.0) { gl_FragColor = vec4(sil.rgb, 1.0) * c.a * sil.a * vva * alpha; return; }
      if (grade > 0.0 && c.a > 0.0) {
        vec3 u = (c.rgb / c.a * 1.2 - 0.5) * 1.05 + 0.5;
        u = mix(vec3(dot(u, vec3(0.3, 0.59, 0.11))), u, 1.07);
        c.rgb = clamp(u, 0.0, 1.0) * c.a;
      }
      float l = dot(c.rgb, vec3(0.3, 0.55, 0.15));
      c.rgb = mix(c.rgb, tintColor * (0.35 * c.a + 0.75 * l), tint);
      c.rgb = mix(c.rgb, vec3(c.a), flash * 0.85);
      if (dot(spill,spill) > .00001 && c.a > .0) {
        // Occlusion and colour changes along the incident direction pick
        // out lit edges in the fur and armour. Leave clear pixels clear.
        vec2 d = beam.xy;
        vec4 adjacent = texture2D(tex, vuv + d * .023);
        float rim = clamp((c.a - adjacent.a) * 1.36,0.,1.);
        float detail = max(0.,l - dot(adjacent.rgb,vec3(.3,.55,.15)));
        float grazing = smoothstep(-.28,.54, dot(vuv - .5,d) + .16 * beam.z);
        float ripple = sin(37. * vuv.y + 3. * sin(vuv.x*11. + 7.*beam.z) + 21. * beam.z);
        float pool = beam.w * smoothstep(.16,.97,ripple);
        float diffuse = (.12 + .82 * l + detail) * (.51 + .64 * pool);
        c.rgb += spill * c.a * grazing * (.76 * rim + diffuse);
        c.rgb = min(c.rgb, vec3(c.a));
      }
      if (fracture.x > 0.0) {
        float age = fracture.y;
        float flight = age - fracture.z;
        float rough = sin(39.0*vuv.x + cos(vuv.y*43.0))*.041 + sin(75.0*vuv.y + vuv.x*47.0)*.029;
        float radius = length((vuv-vec2(.47,.52))*vec2(.88,1.0));
        float wave = smoothstep(radius+rough,radius+rough+.12,age*.9/fracture.z);
        float seam = smoothstep(.52,.95,edge) * wave;
        float flare = 1.0 - smoothstep(.015,.31,abs(flight));
        vec3 light = mix(tintColor,vec3(1.0),.48 * smoothstep(.85,1.0,edge) * flare);
        // Light follows the shared edges of the real triangle groups. Keep
        // the interior paint legible until the pieces have flown apart.
        float separated = smoothstep(.0,.092,flight);
        c.rgb *= 1.0 + separated * min(0.,facet);
        c.rgb += light * c.a * separated * max(0.,facet) * (.58 + .42 * flare);
        c.rgb = mix(c.rgb,light*c.a,seam*(.41+.59*flare));
        c.rgb += tintColor*c.a*.32*wave*flare*smoothstep(.16,.85,edge);
        if (fracture.x < 2.5 && flight > .11) {
          float grain = fract(sin(dot(floor(vuv*115.),vec2(11.71,17.83)))*173.34);
          bool burn = fracture.x < 1.5;
          float depth = (burn ? 1.0-vuv.y : vuv.y) + rough + grain*.112;
          float front = depth - (flight - .14) * (burn ? 2.13 : 1.84);
          float rim = 1.0 - smoothstep(.018,.15,abs(front));
          if (burn) {
            c.rgb *= .28 + .72*smoothstep(.02,.25,front);
            light = mix(vec3(1.,.11,.008),vec3(1.,.88,.36),rim*grain);
          }
          c.rgb = mix(c.rgb,light*c.a,rim);
          c *= smoothstep(-.06,.01,front);
        }
      }
      gl_FragColor = c * alpha * vva;
    }`));
  ctx.linkProgram(prog);
  if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) return null;
  // The overlay shares its context with one batch of travelling embers,
  // arcs and spray. Idle thumbnails never allocate the second program.
  const batch = className === "chronicle-motion-layer" ? prepareChronicleBatch(ctx) : undefined;
  ctx.useProgram(prog);
  ctx.enable(ctx.BLEND);
  const u: Gl["u"] = {};
  for (const name of ["res", "shift", "flash", "alpha", "tint", "grade", "tintColor", "sil", "key", "fracture", "spill", "beam"]) u[name] = ctx.getUniformLocation(prog, name);
  const make = () => ctx.createBuffer()!;
  const buf = { pos: make(), uv: make(), va: make(), idx: make(), quadUv: make() };
  ctx.bindBuffer(ctx.ARRAY_BUFFER, buf.quadUv);
  ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]), ctx.STATIC_DRAW);
  return {
    ctx, canvas, u, buf, batch, program: prog, textures: new Map(), ready: new Map(),
    loc: { pos: ctx.getAttribLocation(prog, "pos"), uv: ctx.getAttribLocation(prog, "uv"), va: ctx.getAttribLocation(prog, "va") },
  };
}

function texture(src: string, g: Gl | null = gl()): Promise<WebGLTexture | null> {
  if (!g) return Promise.resolve(null);
  const { textures, ready } = g;
  let pending = textures.get(src);
  if (pending) return pending;
  pending = new Promise<WebGLTexture | null>(resolve => {
    const img = new Image();
    img.decoding = "async";
    const unavailable = () => {
      if (textures.get(src) === pending) textures.delete(src);
      resolve(null);
    };
    img.onerror = unavailable;
    img.onload = async () => {
      // A loaded image can still be waiting for its first decoded pixels.
      // Never hide the painted fallback behind an empty GPU texture.
      try { await img.decode?.(); } catch { return unavailable(); }
      // Decoding can finish after eviction or even in a different match.
      if (textures.get(src) !== pending) return resolve(null);
      const { ctx } = g;
      const tex = ctx.createTexture();
      if (!tex) return unavailable();
      ctx.bindTexture(ctx.TEXTURE_2D, tex);
      ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      try {
        ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, img);
        if (ctx.getError() !== ctx.NO_ERROR) {
          ctx.deleteTexture(tex);
          return unavailable();
        }
      } catch {
        ctx.deleteTexture(tex);
        return unavailable();
      }
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      if (g === glState && src.includes("/figures/")) cacheCoverage(tex, img);
      ready.set(src, tex);
      resolve(tex);
    };
    img.src = src;
  });
  textures.set(src, pending);
  return pending;
}

function releaseTexture(g: Gl | null | undefined, src: string) {
  if (!g) return;
  const tex = g.ready.get(src);
  if (tex) g.ctx.deleteTexture(tex);
  g.ready.delete(src);
  g.textures.delete(src);
}

// ── Clips ────────────────────────────────────────────────────────────────
const videos = new Map<string, HTMLVideoElement>();

function video(src: string): HTMLVideoElement {
  let v = videos.get(src);
  if (!v) {
    v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous";
    v.src = src;
    v.load();
    videos.set(src, v);
  }
  return v;
}

type ClipActor = { fig: ChronicleMotionFigure; clip: Clip; video: HTMLVideoElement; tex: WebGLTexture | null; start: number; end: number; shown: boolean };
const clipActors: ClipActor[] = [];
const FADE = 0.12;
let dprNow = 1;

/** The board's middle strip hides the feet of the figures on either side of
 *  it. A clip is held to the same side of the strip as its still figure, so
 *  nothing pops out over the strip and back under it when the clip ends. */
function holdToSide(g: Gl, fig: ChronicleMotionFigure): void {
  const { ctx, canvas } = g;
  const strip = (host ?? document).querySelector<HTMLElement>(".chronicle-field-divider")?.getBoundingClientRect();
  const mid = fig.rect.top + fig.rect.height / 2;
  if (!strip || !strip.height) return;
  ctx.enable(ctx.SCISSOR_TEST);
  if (mid < strip.top) ctx.scissor(0, Math.round(canvas.height - strip.top * dprNow), canvas.width, Math.round(strip.top * dprNow));
  else if (mid > strip.bottom) ctx.scissor(0, 0, canvas.width, Math.max(0, Math.round(canvas.height - strip.bottom * dprNow)));
  else ctx.disable(ctx.SCISSOR_TEST);
}

function addClip(fig: ChronicleMotionFigure, clip: Clip, start: number): ClipActor {
  const v = video(clip.src);
  v.currentTime = 0;
  void v.play().catch(() => undefined);
  const actor: ClipActor = { fig, clip, video: v, tex: null, start, end: start + (Number.isFinite(v.duration) && v.duration ? v.duration : 1.3), shown: false };
  clipActors.push(actor);
  run();
  return actor;
}

function endClips(key: string, at: number): void {
  for (const c of clipActors) if (c.fig.key === key) c.end = Math.min(c.end, at);
}

function drawClip(g: Gl, actor: ClipActor, t: number): void {
  const { ctx, u, loc, buf } = g;
  const v = actor.video;
  if (v.readyState < 2) return;
  actor.tex ??= ctx.createTexture();
  ctx.bindTexture(ctx.TEXTURE_2D, actor.tex);
  ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, v);
  ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
  // The last moments fade back to the still figure, which is shown again under it.
  const fade = clamp01((actor.end - t) / FADE);
  if (!actor.shown) { actor.shown = true; actor.fig.standIn?.remove(); if (actor.fig.img) actor.fig.img.style.visibility = "hidden"; }
  if (fade < 1 && actor.fig.img) actor.fig.img.style.visibility = "";
  const { rect, mirrored } = actor.fig;
  const [bx, by, bw] = actor.clip.box, [cw, ch] = actor.clip.size;
  const k = rect.width / bw;
  const left = mirrored ? rect.left + rect.width - (cw - bx) * k : rect.left - bx * k, top = rect.top - by * k;
  const r = left + cw * k, b = top + ch * k;
  const [u0, u1] = mirrored ? [1, 0] : [0, 1];
  attr(g, loc.uv, buf.uv, new Float32Array([u0, 0, u1, 0, u0, 1, u1, 0, u1, 1, u0, 1]), 2);
  attr(g, loc.pos, buf.pos, new Float32Array([left, top, r, top, left, b, r, top, r, b, left, b]), 2);
  ctx.disableVertexAttribArray(loc.va); ctx.vertexAttrib1f(loc.va, 1);
  ctx.blendFunc(ctx.ONE, ctx.ONE_MINUS_SRC_ALPHA);
  ctx.uniform4f(u.sil, 0, 0, 0, 0);
  ctx.uniform2f(u.shift, 0, 0);
  ctx.uniform1f(u.grade, 0); ctx.uniform1f(u.flash, 0); ctx.uniform1f(u.tint, 0);
  ctx.uniform1f(u.key, 1);
  ctx.uniform1f(u.alpha, fade);
  holdToSide(g, actor.fig);
  ctx.drawArrays(ctx.TRIANGLES, 0, 6);
  ctx.disable(ctx.SCISSOR_TEST);
  ctx.uniform1f(u.key, 0);
}

// ── Actors and plates ────────────────────────────────────────────────────
type Actor = {
  fig: ChronicleMotionFigure; mesh: Mesh; start: number; end: number;
  pose: (t: number) => Pose;
  shatter?: {
    contact: number; style: ShatterStyle; strength: number; side: number;
    vertices?: Float32Array; alphaEdge?: Float32Array; fallback?: () => void;
  };
  shown: boolean;
  /** Follow-through: a spring that chases the body's lunge, so loose parts
   *  trail it and swing past when it stops (screen px, px/s, last time). */
  lag: { x: number; y: number; vx: number; vy: number; t: number };
  /** The lunge's own speed (screen px/s), for the afterimage. */
  move: { x: number; y: number; t: number; vx: number; vy: number };
};
type Quad = { src: string; x: number; y: number; w: number; h?: number; rot?: number; alpha: number };
type Fx = { start: number; end: number; draw: (t: number) => Quad[] };
const actors: Actor[] = [];
const fxs: Fx[] = [];
let frame = 0;

function now(): number { return performance.now() / 1000; }

function place(actor: Actor, x: number, y: number): Pt {
  const { rect, mirrored } = actor.fig;
  const k = rect.width / actor.mesh.view.size[0];
  return [rect.left + (mirrored ? actor.mesh.view.size[0] - x : x) * k, rect.top + y * k];
}
function pointOf(fig: ChronicleMotionFigure, which: "cast" | "body", back: boolean): Pt {
  const mesh = meshFor(fig.cardId, back);
  const { rect } = fig;
  if (!mesh || which === "body") return [rect.left + rect.width / 2, rect.top + rect.height * 0.55];
  const k = rect.width / mesh.view.size[0], [x, y] = mesh.view.cast;
  return [rect.left + (fig.mirrored ? mesh.view.size[0] - x : x) * k, rect.top + y * k];
}

function addActor(fig: ChronicleMotionFigure, start: number, end: number, pose: Actor["pose"], shatter?: Actor["shatter"]): Actor | null {
  const mesh = meshFor(fig.cardId, fig.src.endsWith("-back.webp"));
  if (!mesh) return null;
  void texture(fig.src);
  const actor: Actor = { fig, mesh, start, end, pose, shatter, shown: false, lag: { x: 0, y: 0, vx: 0, vy: 0, t: -1 }, move: { x: 0, y: 0, t: -1, vx: 0, vy: 0 } };
  actors.push(actor);
  run();
  return actor;
}

function run(): void {
  const g = gl();
  if (!g || frame) return;
  const parent = host?.isConnected ? host : document.body;
  if (g.canvas.parentElement !== parent) parent.appendChild(g.canvas);
  g.canvas.style.display = "block";
  frame = requestAnimationFrame(tick);
}

/** While the overlay draws a figure, its zone hides what the still figure
 *  covered (the compact card and the element glow), or they show through
 *  once the figure moves off its spot. */
function acting(fig: ChronicleMotionFigure, on: boolean): void {
  fig.img?.closest(".chronicle-zone")?.classList.toggle("chronicle-zone--acting", on);
}

/** The ATK / DEF plates (and the effect pop-up) read above the overlay, as
 *  they do above the still figures: the overlay is cut out around each one.
 *  Refreshed a few times a second, since the plates ride the board's shakes
 *  and the pop-up comes and goes. */
export function cutPlateHoles(canvas: HTMLCanvasElement): void {
  // Measured every frame (a handful of reads, no writes before them), so a
  // pop-up is cut out the frame it appears; the clip is only rewritten when
  // it changes.
  const box = canvas.getBoundingClientRect();
  const scale = box.width / canvas.offsetWidth || 1;
  const holes: { x: number; y: number; w: number; h: number; rad: number }[] = [];
  const text = document.createRange();
  // The effect pop-up is read the same way: a Monster passes under it.
  for (const plate of document.querySelectorAll<HTMLElement>(".chronicle-playmat .chronicle-zone > small, .chronicle-effect-callout, .chronicle-effect-target.shatter b")) {
    const r = plate.getBoundingClientRect();
    const style = getComputedStyle(plate);
    if (r.width < 2 || r.height < 2 || style.visibility === "hidden" || parseFloat(style.opacity) < 0.15) continue;
    // A value too wide for its pill runs out sideways: cut that out with the
    // pill. Not above or below it, where the text has no backing and the hole
    // would only show the empty board through the figure.
    text.selectNodeContents(plate);
    const tr = text.getBoundingClientRect();
    const left = tr.width ? Math.min(r.left, tr.left) : r.left, right = tr.width ? Math.max(r.right, tr.right) : r.right;
    const w = (right - left) / scale + 2, h = r.height / scale + 2;
    const x = (left - box.left) / scale - 1, y = (r.top - box.top) / scale - 1;
    // The pill's own shape, so the figure is cut only where the plate is.
    holes.push({ x, y, w, h, rad: Math.min(parseFloat(style.borderTopLeftRadius) || 0, h / 2, w / 2) });
  }
  // Under evenodd two overlapping holes would fill each other back in (a
  // plate under the pop-up): overlapping holes merge into one.
  for (let i = 0; i < holes.length; i++) {
    for (let j = i + 1; j < holes.length; j++) {
      const a = holes[i], b = holes[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        holes[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, rad: Math.min(a.rad, b.rad) };
        holes.splice(j, 1);
        j = i;   // the grown hole may now meet ones already passed
      }
    }
  }
  const f = (v: number) => v.toFixed(1);
  let path = `M0 0H${box.width / scale}V${box.height / scale}H0Z`;
  for (const { x, y, w, h, rad } of holes) {
    path += `M${f(x + rad)} ${f(y)}h${f(w - 2 * rad)}a${f(rad)} ${f(rad)} 0 0 1 ${f(rad)} ${f(rad)}v${f(h - 2 * rad)}`
      + `a${f(rad)} ${f(rad)} 0 0 1 ${f(-rad)} ${f(rad)}h${f(2 * rad - w)}a${f(rad)} ${f(rad)} 0 0 1 ${f(-rad)} ${f(-rad)}`
      + `v${f(2 * rad - h)}a${f(rad)} ${f(rad)} 0 0 1 ${f(rad)} ${f(-rad)}Z`;
  }
  const clip = holes.length ? `path(evenodd, "${path}")` : "";
  if (clip !== canvas.style.clipPath) canvas.style.clipPath = clip;
}

function tick(): void {
  frame = 0;
  const g = gl();
  if (!g) return;
  const t = now();
  const { ctx, canvas } = g;
  dprNow = fitOverlay(canvas);
  const W = window.innerWidth, H = window.innerHeight;
  ctx.viewport(0, 0, canvas.width, canvas.height);
  ctx.uniform2f(g.u.res, W, H);
  ctx.clearColor(0, 0, 0, 0);
  ctx.clear(ctx.COLOR_BUFFER_BIT);
  cutPlateHoles(canvas);
  if (g.batch) g.batch.brush.count = 0;
  for (let i = actors.length - 1; i >= 0; i--) {
    const actor = actors[i];
    if (t >= actor.end) {
      actors.splice(i, 1);
      if (actor.fig.img && !actors.some(other => other.fig.img === actor.fig.img)) actor.fig.img.style.visibility = "";
      if (!actors.some(other => other.fig.key === actor.fig.key)) { idleHold(actor.fig.key, false); acting(actor.fig, false); }
    }
  }
  for (const actor of actors) if (actor.shatter && g.ready.has(actor.fig.src)) drawBreakWake(g, actor, t);
  for (const actor of actors) if (t >= actor.start) drawActor(g, actor, t);
  for (let i = clipActors.length - 1; i >= 0; i--) {
    const c = clipActors[i];
    if (t >= c.end) {
      clipActors.splice(i, 1);
      c.video.pause();
      if (c.tex) ctx.deleteTexture(c.tex);
      if (c.fig.img && !actors.some(other => other.fig.img === c.fig.img)) c.fig.img.style.visibility = "";
    } else if (t >= c.start) drawClip(g, c, t);
  }
  for (let i = fxs.length - 1; i >= 0; i--) if (t >= fxs[i].end) fxs.splice(i, 1);
  drawQuads(g, fxs.filter(fx => t >= fx.start).flatMap(fx => fx.draw(t - fx.start)));
  if (g.batch?.brush.count) {
    g.batch.render(W, H, true, false);
    ctx.useProgram(g.program);
  }
  if (actors.length || fxs.length || clipActors.length) frame = requestAnimationFrame(tick);
  else canvas.style.display = "none";
}

function attr(g: Gl, loc: number, buffer: WebGLBuffer, data: Float32Array | null, size: number): void {
  const { ctx } = g;
  ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
  if (data) ctx.bufferData(ctx.ARRAY_BUFFER, data, ctx.DYNAMIC_DRAW);
  ctx.enableVertexAttribArray(loc);
  ctx.vertexAttribPointer(loc, size, ctx.FLOAT, false, 0, 0);
}

/**
 * Bends the figure's mesh into pose `p` at `time`: the bones, then the life
 * layer (breath, fur ripple of `amp` figure px), then the whole body's
 * squash and turn about its root. Hands each vertex to `put` in the figure's
 * own pixels, with how much it trails the body (0 planted … 1 loose).
 */
function bend(mesh: Mesh, p: Pose, time: number, amp: number, put: (i: number, x: number, y: number, drag: number) => void): void {
  const { root } = p, [rx, ry] = mesh.view.root;
  const rc = Math.cos(root.r), rs = Math.sin(root.r);
  const k = mesh.view.k ?? 1;
  const bones = mesh.view.bones.map((b, j) => {
    const xf = p.bones[b.r];
    return xf ? { j, px: b.p[0], py: b.p[1], c: Math.cos(xf.r * k), s: Math.sin(xf.r * k), tx: xf.tx * k, ty: xf.ty * k } : null;
  }).filter(b => b !== null);
  const life = lifeFor(mesh), n = mesh.rest.length / 2;
  const s9 = time * 9, s7 = time * 7;
  for (let i = 0; i < n; i++) {
    const vx = mesh.rest[i * 2], vy = mesh.rest[i * 2 + 1];
    let x = 0, y = 0, left = 1;
    for (const b of bones) {
      const w = mesh.weights[b.j][i];
      if (!w) continue;
      const ox = vx - b.px, oy = vy - b.py;
      x += (b.px + ox * b.c - oy * b.s + b.tx) * w;
      y += (b.py + ox * b.s + oy * b.c + b.ty) * w;
      left -= w;
    }
    x += vx * left; y += vy * left;
    const sw = life.swell[i] * p.swell, fl = life.flutter[i] * amp, ph = life.phase[i];
    if (sw || fl) {
      x += (vx - life.cx) * sw + fl * Math.sin(ph - s9);
      y += (vy - life.cy) * sw + fl * 0.5 * Math.cos(ph * 0.7 - s7);
    }
    const ox = (x - rx) * root.sx, oy = (y - ry) * root.sy;
    put(i, rx + ox * rc - oy * rs + root.tx, ry + ox * rs + oy * rc + root.ty, life.drag[i]);
  }
}

function drawActor(g: Gl, actor: Actor, t: number): void {
  const tex = g.ready.get(actor.fig.src);
  if (!tex) {
    // If the texture missed contact, finish on the retained local image.
    // A late decode must never start a second defeat.
    const f = actor.shatter;
    if (f?.fallback && t >= actor.start + f.contact && actor.fig.standIn?.isConnected) {
      actor.end = 0;
      f.fallback();
    }
    return;
  }
  if (!actor.shown) {
    actor.shown = true;
    actor.fig.standIn?.remove();
    if (actor.fig.img) actor.fig.img.style.visibility = "hidden";
    idleHold(actor.fig.key, true);
    acting(actor.fig, true);
  }
  const { ctx, u, loc, buf } = g;
  const local = t - actor.start;
  const p = actor.pose(local);
  const { mesh } = actor;
  const heightPx = actor.fig.rect.height;
  let positions: Float32Array, alphas: Float32Array | null = null, count: number, indexed = true;
  // The lunge's speed, smoothed a little, for the afterimage.
  const mv = actor.move;
  if (mv.t >= 0 && local > mv.t) {
    const dt = local - mv.t, k = Math.min(1, dt / 0.03);
    mv.vx += ((p.push[0] - mv.x) / dt - mv.vx) * k;
    mv.vy += ((p.push[1] - mv.y) / dt - mv.vy) * k;
  }
  mv.x = p.push[0]; mv.y = p.push[1]; mv.t = local;
  const fracture = actor.shatter;
  if (fracture && local >= fracture.contact) {
    const { rect, mirrored } = actor.fig;
    const { style, strength, side } = fracture;
    const k = rect.width / mesh.view.size[0];
    const cx = rect.left + rect.width * .5, cy = rect.top + heightPx * .52;
    // Low, wide silhouettes still need a readable arc on the table.
    const span = Math.max(heightPx, rect.width * .87);
    const flight = local - fracture.contact - style.split;
    const rise = style.element === "Earth" || style.element === "Water" ? heightPx : span;
    // Compress into the blow while the cracks travel. The pieces are
    // back on their shared vertices at separation, with the feet pinned.
    const shock = Math.sin(Math.PI * clamp01(1 + flight / style.split)) * strength;
    const pieces = piecesFor(mesh, PIECES, tex);
    const n = pieces.piece.length;
    positions = fracture.vertices ??= new Float32Array(n * 2);
    alphas = fracture.alphaEdge ??= new Float32Array(n * 3);
    // Thousands of triangle corners share the same few dozen rigid pieces.
    // Compute their ballistic motion and two rotations once per piece.
    const transforms = pieces.seeds.map(([x, y], id) => {
      const [ox, oy] = place(actor, x, y);
      const q = pieces.rand.subarray(id * 4, id * 4 + 4);
      const p = shardFlight(style, flight, (ox - cx) / rect.width, (oy - cy) / heightPx, q, strength, side);
      // The cut face turns through a high side light. A full rotation
      // alternates a dark reverse face with a brief travelling reflection.
      const c = Math.cos(p.spin), s = Math.sin(p.spin);
      const tilt = Math.cos(p.tilt), nz = Math.sin(p.tilt);
      const half = Math.abs(.79 * tilt + nz * (.48 * c * side - .38 * s));
      const facet = .58 * half ** 14 - .11 * (1 - tilt) - .16 * nz * nz;
      return {
        x: ox + p.x * span, y: oy + p.y * rise, ox, oy, a: p.a, wet: p.wet,
        tilt, depth: nz * .7 / heightPx, c, s, facet,
      };
    });
    for (let v = 0; v < n; v++) {
      const p = transforms[pieces.piece[v]];
      const sx = rect.left + (mirrored ? rect.width - pieces.rest[v * 2] * k : pieces.rest[v * 2] * k);
      const sy = rect.top + pieces.rest[v * 2 + 1] * k;
      const dx = sx - p.ox, dy = sy - p.oy;
      const perspective = 1 / Math.max(.65, 1 + dx * p.depth);
      const pin = shock * (1 - pieces.uv[v * 2 + 1]);
      positions[v * 2] = p.x + (dx * p.tilt * p.c - dy * p.s) * perspective + pin * (.042 * rect.width * side + .045 * (sx - cx));
      positions[v * 2 + 1] = p.y + (dx * p.tilt * p.s + dy * p.c) * perspective + pin * .067 * heightPx;
      alphas[v * 3] = p.a;
      alphas[v * 3 + 1] = pieces.edge[v];
      alphas[v * 3 + 2] = p.facet;
    }
    if (g.batch) drawShardLight(g.batch.brush, style, flight, cx, cy, rise, transforms, side);
    count = n; indexed = false;
    attr(g, loc.uv, buf.uv, pieces.uv, 2);
  } else {
    const n = mesh.rest.length / 2;
    positions = new Float32Array(n * 2);
    // Follow-through spring (fixed small steps, so it does not depend on frame rate).
    const lag = actor.lag;
    if (lag.t < 0) { lag.x = p.push[0]; lag.y = p.push[1]; lag.t = local; }
    const omega = 13, zeta = 0.3;
    for (let steps = Math.min(48, Math.round((local - lag.t) * 240)); steps > 0; steps--) {
      const dt = 1 / 240;
      lag.vx += (omega * omega * (p.push[0] - lag.x) - 2 * zeta * omega * lag.vx) * dt;
      lag.vy += (omega * omega * (p.push[1] - lag.y) - 2 * zeta * omega * lag.vy) * dt;
      lag.x += lag.vx * dt; lag.y += lag.vy * dt;
      lag.t += dt;
    }
    if (local - lag.t > 0.2) lag.t = local;
    // Mostly sideways: a vertical trail with planted feet squashes the neck.
    const cap = heightPx * 0.07;
    const trailX = Math.max(-cap, Math.min(cap, lag.x - p.push[0])), trailY = 0.35 * Math.max(-cap, Math.min(cap, lag.y - p.push[1]));
    // Fur ripples gently at rest and harder the faster the body moves.
    const speed = Math.min(1, Math.hypot(lag.vx, lag.vy) / (heightPx * 3));
    // Eased in and out with the actor, so it meets the still card art with no jump.
    // A figure that idles on the board is never still art, so it starts full.
    const env = idles.has(actor.fig.key) ? 1 : clamp01(Math.min(local / 0.2, (actor.end - actor.start - local) / 0.25));
    const amp = mesh.view.size[1] * (0.0035 + 0.011 * speed) * env;
    p.swell *= env;
    bend(mesh, p, local, amp, (i, x, y, drag) => {
      const [sx, sy] = place(actor, x, y);
      positions[i * 2] = sx + p.push[0] + trailX * drag; positions[i * 2 + 1] = sy + p.push[1] + trailY * drag;
    });
    count = mesh.index.length;
    attr(g, loc.uv, buf.uv, mesh.uv, 2);
    ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, buf.idx);
    ctx.bufferData(ctx.ELEMENT_ARRAY_BUFFER, mesh.index, ctx.DYNAMIC_DRAW);
  }
  attr(g, loc.pos, buf.pos, positions, 2);
  if (alphas) attr(g, loc.va, buf.va, alphas, 3);
  else { ctx.disableVertexAttribArray(loc.va); ctx.vertexAttrib1f(loc.va, 1); }
  ctx.bindTexture(ctx.TEXTURE_2D, tex);
  ctx.uniform1f(u.alpha, p.alpha);
  const draw = () => (indexed ? ctx.drawElements(ctx.TRIANGLES, count, ctx.UNSIGNED_SHORT, 0) : ctx.drawArrays(ctx.TRIANGLES, 0, count));
  // Contact shadow, then the art. No element halo or coloured lunge trail:
  // the owner ruled the glow round a Monster out everywhere.
  ctx.blendFunc(ctx.ONE, ctx.ONE_MINUS_SRC_ALPHA);
  ctx.uniform4f(u.sil, 0, 0, 0, 0.45);
  ctx.uniform2f(u.shift, 0, Math.min(10, heightPx * 0.04));
  draw();
  ctx.uniform4f(u.sil, 0, 0, 0, 0);
  ctx.uniform2f(u.shift, 0, 0);
  ctx.uniform1f(u.grade, 1);
  ctx.uniform1f(u.flash, p.flash);
  ctx.uniform1f(u.tint, p.tint);
  ctx.uniform3f(u.tintColor, ...p.tintColor);
  if (fracture && alphas) {
    const { element, split } = fracture.style;
    ctx.uniform3f(u.fracture, element === "Fire" ? 1 : element === "Water" ? 2 : 3, local - fracture.contact, split);
  }
  draw();
  if (alphas) ctx.uniform3f(u.fracture, 0, 0, 0);
}

// Painted secondary motion underneath the separated pieces. Keep the water
// line fixed at the foot of the slot while the jet rises and falls. A gust
// narrows, pulls upward and leaves the foreground ribbons spinning freely.
function drawBreakWake(g: Gl, actor: Actor, t: number) {
  const f = actor.shatter;
  if (!f) return;
  const age = t - actor.start - f.contact - f.style.split;
  if (age < 0 || age > .77) return;
  const { rect } = actor.fig;
  const unit = Math.max(rect.height, rect.width * .87);
  const x = rect.left + rect.width / 2, base = rect.top + rect.height;
  if (f.style.element === "Water") {
    const burst = seg(age, 0, .42), splash = seg(age, .11, .77);
    const rise = Math.sin(Math.PI * Math.pow(splash, .66));
    const jet = unit * (1.2 * rise + .17);
    drawQuads(g, [
      { src: HIT_EXTRA.Water, x, y: base - .54 * rect.height,
        w: unit * (.53 + 1.18 * easeOut(burst)), rot: -.48 * f.side * burst,
        alpha: .81 * Math.sin(Math.PI * Math.sqrt(burst)) },
      { src: SMALL.Water, x, y: base - .32 * jet, w: unit * (.52 + 1.19 * easeOut(splash)), h: jet,
        alpha: .9 * rise },
    ]);
  } else if (f.style.element === "Wind") {
    const u = seg(age, 0, .71);
    const v = Math.sin(Math.PI * u);
    drawQuads(g, [{ src: CORE.Wind, x: x + f.side * u * .22 * unit, y: base - unit * (.37 + .68 * u),
      w: unit * (.46 + .7 * v), h: unit * (.7 + .8 * v), rot: f.side * (.14 - .28 * u), alpha: .47 * v }]);
  }
}

function drawQuads(g: Gl, quads: Quad[]): void {
  if (!quads.length) return;
  const { ctx, u, loc, buf } = g;
  // Painted plates blend like light (screen), as every combat renderer draws them.
  ctx.blendFunc(ctx.ONE, ctx.ONE_MINUS_SRC_COLOR);
  ctx.uniform4f(u.sil, 0, 0, 0, 0);
  ctx.uniform2f(u.shift, 0, 0);
  ctx.uniform1f(u.grade, 0); ctx.uniform1f(u.flash, 0); ctx.uniform1f(u.tint, 0);
  ctx.disableVertexAttribArray(loc.va); ctx.vertexAttrib1f(loc.va, 1);
  attr(g, loc.uv, buf.quadUv, null, 2);
  for (const q of quads) {
    const tex = g.ready.get(q.src);
    if (!tex || q.alpha <= 0) continue;
    const hw = q.w / 2, hh = (q.h ?? q.w) / 2, c = Math.cos(q.rot ?? 0), s = Math.sin(q.rot ?? 0);
    const pt = (x: number, y: number) => [q.x + x * hw * c - y * hh * s, q.y + x * hw * s + y * hh * c];
    const a = pt(-1, -1), b = pt(1, -1), d = pt(-1, 1), e = pt(1, 1);
    attr(g, loc.pos, buf.pos, new Float32Array([...a, ...b, ...d, ...b, ...e, ...d]), 2);
    ctx.bindTexture(ctx.TEXTURE_2D, tex);
    ctx.uniform1f(u.alpha, Math.min(1, q.alpha));
    ctx.drawArrays(ctx.TRIANGLES, 0, 6);
  }
}

// ── Idle ─────────────────────────────────────────────────────────────────
/**
 * A rigged Monster standing on the board breathes, and its coat and loose
 * parts stir, between its actions. Each is drawn into its own small canvas
 * laid exactly over its figure inside the figure's own wrap, so it keeps the
 * figure's stacking, rake, filter and facing, and never paints over the
 * board's text the way the fixed overlay would. One offscreen context draws
 * them all, at 30 fps. While the overlay plays an action for the figure, the
 * idle canvas steps aside and takes the figure back after.
 */
type Idle = {
  key: string; cardId: string; src: string; img: HTMLImageElement; back: boolean;
  canvas: HTMLCanvasElement; c2d: CanvasRenderingContext2D;
  /** Where in its breath this figure starts, so a row never breathes in step. */
  phase: number; tempo: number; positions?: Float32Array;
  started: number; live: boolean; layout: string;
};
const idles = new Map<string, Idle>();
let idleGlState: Gl | null | undefined;
let idleFrame = 0, idleLast = 0;

function idleGl(): Gl | null {
  if (idleGlState === undefined) idleGlState = makeGl("chronicle-motion-idle");
  return idleGlState;
}

// Opening an inspection panel shifts the board. Retain the actual slot
// even after React has removed its figure, so a defeat stays on the slot.
const figureSlots = new WeakMap<HTMLImageElement, { slot: HTMLElement; clearance: number }>();
function atCurrentSlot(fig: ChronicleMotionFigure): ChronicleMotionFigure {
  const anchor = fig.img && figureSlots.get(fig.img);
  if (!anchor?.slot.isConnected) return fig;
  const bounds = anchor.slot.getBoundingClientRect();
  if (!bounds.width) return fig;
  // Native DOMRect dimensions are getters and do not survive object spread.
  const { width, height } = fig.rect;
  const left = bounds.left + (bounds.width - width) / 2;
  const top = bounds.bottom - height - anchor.clearance * bounds.height;
  return { ...fig, rect: { left, top, width, height } };
}

/**
 * The figures standing on the board now. New rigged ones start idling once
 * their entrance has played; ones that left (or changed art) stop and give
 * the still figure back. Call with nothing when the board closes.
 */
export function syncChronicleIdle(figures: Iterable<ChronicleMotionFigure>): void {
  const want = new Map<string, ChronicleMotionFigure>();
  if (motionAllowed()) {
    for (const fig of figures) {
      const slot = fig.img?.closest<HTMLElement>(".monster-zone");
      if (slot?.isConnected && fig.img?.isConnected) {
        // A swimming figure floats above the stat plate. Preserve that
        // height when the live image hands off to the defeat animation.
        const bounds = slot.getBoundingClientRect();
        if (bounds.height) figureSlots.set(fig.img, {
          slot, clearance: (bounds.bottom - fig.rect.top - fig.rect.height) / bounds.height,
        });
      }
      if (fig.img?.isConnected && fig.img.parentElement && meshFor(fig.cardId, fig.src.endsWith("-back.webp"))) want.set(fig.key, fig);
    }
  }
  for (const idle of [...idles.values()]) {
    const fig = want.get(idle.key);
    if (!fig || fig.img !== idle.img || fig.src !== idle.src) dropIdle(idle);
  }
  for (const [key, fig] of want) {
    const g = idles.has(key) ? null : idleGl();
    if (!g || !fig.img) continue;
    const canvas = document.createElement("canvas");
    canvas.className = "chronicle-figure-live";
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { position: "absolute", pointerEvents: "none", visibility: "hidden", maxWidth: "none", maxHeight: "none" });
    const c2d = canvas.getContext("2d");
    if (!c2d) continue;
    fig.img.after(canvas);
    void texture(fig.src, g);
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    idles.set(key, {
      key, cardId: fig.cardId, src: fig.src, img: fig.img, back: fig.src.endsWith("-back.webp"),
      canvas, c2d, phase: (hash % 1000) / 1000 * 2.83, tempo: .89 + (hash % 113) / 458, started: -1, live: false, layout: "",
    });
  }
  trimFigureCache();
  if (idles.size && !idleFrame) idleFrame = requestAnimationFrame(idleTick);
}

// Keep one full table of recent departures. Their React slots may disappear
// before the resolution queue reaches the blow. Never evict a live actor.
function trimFigureCache() {
  const spare = 10;
  if (warmed.size <= spare) return;
  const active = new Set([...idles.values()].map(fig => fig.src));
  for (const a of actors) active.add(a.fig.src);
  for (const c of clipActors) active.add(c.fig.src);
  const past = [...warmed.keys()].filter(src => !active.has(src));
  for (let i = 0; i < past.length - spare; i++) {
    const src = past[i];
    meshes.delete(warmed.get(src)!.mesh);
    warmed.delete(src);
    releaseTexture(glState, src);
    releaseTexture(idleGlState, src);
  }
}

/** End the table's ownership of the shared renderers, including any
 * unfinished load, lingering blow or hidden canvas. Retain the rig catalog
 * and shader programs so a rematch can start without compiling again. */
export function releaseChronicleMotion(table: HTMLElement | null) {
  if (host !== table) return;
  host = null;
  motionSession++;
  platesPrimed = false;
  if (idleFrame) cancelAnimationFrame(idleFrame);
  if (frame) cancelAnimationFrame(frame);
  frame = idleFrame = idleLast = 0;
  for (const idle of idles.values()) dropIdle(idle);
  for (const { fig } of [...actors, ...clipActors]) {
    if (fig.img) fig.img.style.visibility = "";
    fig.standIn?.remove();
    acting(fig, false);
  }
  for (const clip of clipActors) if (clip.tex) glState?.ctx.deleteTexture(clip.tex);
  actors.length = clipActors.length = fxs.length = 0;
  for (const v of videos.values()) {
    v.pause();
    v.removeAttribute("src");
    v.load();
  }
  videos.clear();
  warmed.clear();
  meshes.clear();
  for (const g of [glState, idleGlState]) {
    if (!g) continue;
    for (const src of g.textures.keys()) releaseTexture(g, src);
    g.canvas.remove();
    g.canvas.width = g.canvas.height = 1;
  }
}

function dropIdle(idle: Idle): void {
  idles.delete(idle.key);
  idle.canvas.remove();
  idle.img.style.opacity = "";
}

/** The overlay takes a figure over for an action, and hands it back after. */
function idleHold(key: string, held: boolean): void {
  const idle = idles.get(key);
  if (idle?.live) idle.canvas.style.visibility = held ? "hidden" : "";
}

function idleTick(ts: number): void {
  idleFrame = 0;
  if (!idles.size) return;
  idleFrame = requestAnimationFrame(idleTick);
  if (ts - idleLast < 30) return;
  idleLast = ts;
  const g = idleGl();
  if (!g) return;
  const t = now();
  for (const idle of [...idles.values()]) {
    if (!idle.img.isConnected) { dropIdle(idle); continue; }
    if (actors.some(actor => actor.fig.key === idle.key && actor.shown)) continue;
    drawIdle(g, idle, t);
  }
}

function breathClock(idle: Idle | undefined, absolute: number, local: number) {
  return idle && idle.started >= 0 ? (absolute - idle.started) * idle.tempo + idle.phase : local;
}

function drawIdle(g: Gl, idle: Idle, t: number): void {
  const tex = g.ready.get(idle.src), mesh = meshFor(idle.cardId, idle.back);
  const { img, canvas } = idle;
  if (!tex || !mesh || !img.complete || !img.naturalWidth) return;
  // A summon's entrance (or any one-shot beat) plays out on the still art first.
  if (!idle.live && img.parentElement?.getAnimations().some(a => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity)) return;
  const w = img.offsetWidth, h = img.offsetHeight;
  if (!w || !h) return;
  // Room around the art for the coat to move into.
  const pad = Math.round(h * 0.15), dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round((w + pad * 2) * dpr), ch = Math.round((h + pad * 2) * dpr);
  const layout = `${w}x${h}@${img.offsetLeft},${img.offsetTop}/${dpr}`;
  if (layout !== idle.layout) {
    idle.layout = layout;
    const style = getComputedStyle(img);
    Object.assign(canvas.style, {
      left: `${img.offsetLeft - pad}px`, top: `${img.offsetTop - pad}px`,
      width: `${w + pad * 2}px`, height: `${h + pad * 2}px`,
      filter: style.filter, transform: style.transform,
    });
    canvas.width = cw; canvas.height = ch;
  }
  if (idle.started < 0) idle.started = t;
  const local = t - idle.started, clock = breathClock(idle, t, local);
  // Fades in from the still art over the first moment, so the swap never jumps.
  const ramp = easeOut(clamp01(local / 0.8));
  const p = blankPose();
  breathe(p, clock);
  for (const xf of Object.values(p.bones)) { xf.r *= ramp; xf.tx *= ramp; xf.ty *= ramp; }
  p.root.ty *= ramp; p.swell *= ramp;
  const amp = mesh.view.size[1] * 0.0035 * ramp;
  const k = (w / mesh.view.size[0]) * dpr, off = pad * dpr;
  const positions = idle.positions ??= new Float32Array(mesh.rest.length);
  bend(mesh, p, clock, amp, (i, x, y) => { positions[i * 2] = off + x * k; positions[i * 2 + 1] = off + y * k; });
  const { ctx, u, loc, buf } = g, gc = g.canvas;
  if (gc.width < cw || gc.height < ch) { gc.width = Math.max(gc.width, cw); gc.height = Math.max(gc.height, ch); }
  ctx.viewport(0, gc.height - ch, cw, ch);
  ctx.enable(ctx.SCISSOR_TEST);
  ctx.scissor(0, gc.height - ch, cw, ch);
  ctx.clearColor(0, 0, 0, 0);
  ctx.clear(ctx.COLOR_BUFFER_BIT);
  ctx.disable(ctx.SCISSOR_TEST);
  ctx.uniform2f(u.res, cw, ch);
  attr(g, loc.uv, buf.uv, mesh.uv, 2);
  attr(g, loc.pos, buf.pos, positions, 2);
  ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, buf.idx);
  ctx.bufferData(ctx.ELEMENT_ARRAY_BUFFER, mesh.index, ctx.DYNAMIC_DRAW);
  ctx.disableVertexAttribArray(loc.va); ctx.vertexAttrib1f(loc.va, 1);
  ctx.bindTexture(ctx.TEXTURE_2D, tex);
  ctx.blendFunc(ctx.ONE, ctx.ONE_MINUS_SRC_ALPHA);
  const light = lightAt(img, t * 1000);
  if (light) {
    ctx.uniform3f(u.spill, light.red, light.green, light.blue);
    const flip = img.classList.contains("chronicle-figure--flip");
    ctx.uniform4f(u.beam, flip ? -light.x : light.x, light.y, light.phase, light.water ? 1 : 0);
  } else ctx.uniform3f(u.spill, 0, 0, 0);
  // The raw art: the canvas wears the figure's own CSS filter, as the image did.
  ctx.uniform1f(u.alpha, 1); ctx.uniform4f(u.sil, 0, 0, 0, 0); ctx.uniform2f(u.shift, 0, 0);
  ctx.uniform1f(u.grade, 0); ctx.uniform1f(u.flash, 0); ctx.uniform1f(u.tint, 0); ctx.uniform1f(u.key, 0);
  ctx.drawElements(ctx.TRIANGLES, mesh.index.length, ctx.UNSIGNED_SHORT, 0);
  idle.c2d.clearRect(0, 0, cw, ch);
  idle.c2d.drawImage(gc, 0, 0, cw, ch, 0, 0, cw, ch);
  if (!idle.live) {
    idle.live = true;
    canvas.style.visibility = "";
    img.style.opacity = "0";
  }
}

function addFx(start: number, duration: number, draw: Fx["draw"]): void {
  fxs.push({ start, end: start + duration, draw });
  run();
}

/** A plate that blooms at a point and fades. */
function bloom(at: number, x: number, y: number, src: string, from: number, to: number, duration: number, spin = 0): void {
  addFx(at, duration, t => {
    const k = t / duration;
    return [{ src, x, y, w: from + (to - from) * easeOut(k), rot: spin * k, alpha: 1 - easeIn(k) }];
  });
}

// ── Spells ───────────────────────────────────────────────────────────────
/**
 * The attacker casts its spell at the target. Returns when the blow lands
 * (ms), or 0 when this Monster has no rig or motion is off. A target that
 * survives and has a rig flinches; one that dies is left to the caller.
 */
export function playChronicleMotionAttack(attacker: ChronicleMotionFigure, target: { rect: Box; figure?: ChronicleMotionFigure; survives: boolean }, signal?: AbortSignal): number {
  const rig = rigs?.[attacker.cardId];
  if (!rig || signal?.aborted || !chronicleMotionRigged(attacker.cardId)) return 0;
  const firstFx = fxs.length;
  attacker = atCurrentSlot(attacker);
  if (target.figure) {
    const figure = atCurrentSlot(target.figure);
    target = { ...target, rect: figure.rect, figure };
  }
  // A new action takes the figure over from anything still settling.
  for (let i = actors.length - 1; i >= 0; i--) if (actors[i].fig.key === attacker.key) actors.splice(i, 1);
  const { power: g, windup, flight: travel } = chronicleCastTiming(attacker.attack);
  const G = 0.55 + 0.85 * g, a = 0.6 + 0.6 * g;
  const back = attacker.src.endsWith("-back.webp");
  const t0 = now();
  endClips(attacker.key, t0);
  // A Monster with a generated clip plays it (front view only); the spell leaves on its beat.
  const clip = !back && rig.clip && videos.get(rig.clip.src)?.readyState ? rig.clip : undefined;
  const W = clip ? clip.release : windup, F = rig.spell === "beam" ? 0.06 : travel;
  const T = W + F, stop = 0.03 + 0.07 * g, end = T + stop + 0.45 + 0.5 * g;
  const unit = Math.max(attacker.rect.height, target.rect.height) * 0.5 * G;
  const [sx, sy] = pointOf(attacker, "cast", back);
  const [tx, ty] = target.figure ? pointOf(target.figure, "body", false) : [target.rect.left + target.rect.width / 2, target.rect.top + target.rect.height / 2];
  const el = attacker.element ?? "";
  const core = CORE[el] ?? PLAIN, small = SMALL[el] ?? PLAIN;
  const dx = tx - sx, dy = ty - sy, dist = Math.hypot(dx, dy) || 1;
  const dir: Pt = [dx / dist, dy / dist];
  const aim: Aim = {
    dir, fdir: [attacker.mirrored ? -dir[0] : dir[0], dir[1]],
    reach: Math.min(dist * 0.4, attacker.rect.height * (0.55 + 0.5 * g)), depth: dir[1],
  };
  // The throw leaves from where the lunge has carried the caster.
  const share = { orb: 0.45, rain: 0.25, beam: -0.16, slash: 0.75, blades: 0.2, pebble: 0.12 }[rig.spell];
  // A clip's spell gathers on the limb that throws it and leaves from it on the
  // strike; untracked, it gathers clear in front of the body, off the face.
  const [bx, by] = pointOf(attacker, "body", back), ahead = attacker.rect.height * 0.62;
  const launch = clip ? clipFrom(attacker, clip, clip.release) : null;
  const cx = launch ? launch[0] : clip ? bx + dir[0] * ahead : sx + dir[0] * aim.reach * share;
  const cy = launch ? launch[1] : clip ? by + dir[1] * ahead : sy + dir[1] * aim.reach * share;
  const gather = (t: number): Pt => (clip ? clipFrom(attacker, clip, t) ?? [cx, cy] : [sx, sy]);
  const orb = clip ? 0.55 : 1;
  if (clip) addClip(attacker, clip, t0);
  else addActor(attacker, t0, t0 + end, t => {
    const p = blankPose();
    breathe(p, breathClock(idles.get(attacker.key), t0 + t, t));
    const u = t < T ? t : t < T + stop ? T : t - stop;   // the frame holds on contact
    castPose(p, rig.spell, u, W, end - stop, a, aim);
    // The blow landing kicks back through the caster: a short jolt away from
    // the target and a squash, gone in a quarter second.
    const hit = t - T;
    if (hit > 0) {
      const k = Math.exp(-hit * 13) * Math.min(1, hit / 0.025);
      p.push[0] -= aim.dir[0] * aim.reach * 0.07 * k;
      p.push[1] -= aim.dir[1] * aim.reach * 0.07 * k;
      p.root.sy *= 1 - 0.05 * a * k; p.root.sx *= 1 + 0.03 * a * k;
    }
    return p;
  });
  const flight = (k: number, arc: number): Pt => [cx + (tx - cx) * k, cy + (ty - cy) * k - arc * Math.sin(Math.PI * k)];
  const charge = (src: string, size: number) => addFx(t0 + 0.1, W - 0.1 + 0.02, t => {
    const k = easeOut(clamp01(t / (W - 0.1))), [x, y] = gather(t + 0.1);
    return [{ src, x, y, w: size * orb * (0.2 + 0.8 * k), rot: t * 8, alpha: Math.min(1, k * 1.6) }];
  });
  // The swipe itself throws a splash off the limb as the spell leaves it.
  if (launch) bloom(t0 + W - 0.03, cx, cy, small, unit * 0.4, unit * 1.3, 0.35, 1.2);
  const echoes = 1 + Math.round(3 * g);
  switch (rig.spell) {
    case "rain": {
      charge(small, unit * 0.9);
      const drops = 3 + Math.round(4 * g);
      for (let d = 0; d < drops; d++) {
        const lag = d * 0.08, ox = (((d * 37) % 11) / 10 - 0.5) * unit * 2.2, land = T + lag;
        addFx(t0 + W + lag * 0.5, F + lag * 0.5, t => {
          const k = easeIn(clamp01(t / (F + lag * 0.5)));
          const x = tx + ox - unit * 1.2 * (1 - k), y = ty - unit * 3.2 * (1 - k);
          return [{ src: core, x, y, w: unit * 0.8, rot: -0.6, alpha: 1 }];
        });
        bloom(t0 + land, tx + ox * 0.6, ty, PLATE("impact"), unit * 0.6, unit * 1.6, 0.45);
      }
      break;
    }
    case "beam": {
      charge(PLATE("spark-status-smart"), unit * 1.1);
      const length = Math.hypot(tx - cx, ty - cy), angle = Math.atan2(ty - cy, tx - cx), hold = 0.3 + 0.25 * g;
      addFx(t0 + W, hold, t => {
        const k = clamp01(t / hold), flicker = 0.75 + 0.25 * Math.sin(t * 70);
        const reach = easeOut(clamp01(t / 0.06));
        return [
          { src: core, x: cx + (tx - cx) * reach / 2, y: cy + (ty - cy) * reach / 2, w: length * reach, h: unit * 0.9, rot: angle, alpha: (1 - easeIn(k)) * flicker },
          { src: PLATE("spark-status-smart"), x: cx, y: cy, w: unit * 1.2, rot: t * 9, alpha: 1 - k },
        ];
      });
      break;
    }
    case "slash": {
      const angle = Math.atan2(ty - cy, tx - cx) + Math.PI / 2;
      addFx(t0 + W, F + 0.01, t => {
        const k = clamp01(t / F);
        return Array.from({ length: echoes }, (_, e) => {
          const ke = Math.max(0, k - e * 0.12), [x, y] = flight(ke, 0);
          return { src: PLATE("slash"), x, y, w: unit * (1.1 + 0.7 * ke), rot: angle, alpha: e ? 0.4 / e : 1 };
        });
      });
      break;
    }
    case "blades": {
      for (let b = 0; b < 3; b++) {
        const lag = b * 0.09;
        addFx(t0 + W - 0.05 + lag, F, t => {
          const [x, y] = flight(clamp01(t / F), unit * 0.4 * (b - 1));
          return [{ src: small, x, y, w: unit * 0.7, rot: t * 20, alpha: 1 }];
        });
        if (b) bloom(t0 + T + lag, tx, ty, core, unit * 0.5, unit * 1.3, 0.4, 1.5);
      }
      break;
    }
    case "pebble":
      addFx(t0 + W, F, t => {
        const [x, y] = flight(clamp01(t / F), unit * 1.4);
        return [{ src: small, x, y, w: unit * 0.55, rot: t * 12, alpha: 1 }];
      });
      break;
    default: { // orb
      charge(core, unit * 1.1);
      if (g > 0.5 && !clip) addFx(t0 + 0.05, W, t => {
        const k = clamp01(t / W), [ax, ay] = pointOf(attacker, "body", back);
        return [{ src: el === "Water" ? PLATE("coast-rime-lock-v1") : small, x: ax, y: ay, w: unit * (2.6 - 1.1 * easeOut(k)), rot: -2.4 * k, alpha: Math.min(1, Math.sin(Math.PI * k) * 1.4) }];
      });
      addFx(t0 + W, F, t => {
        const k = clamp01(t / F);
        return Array.from({ length: echoes }, (_, e) => {
          const ke = Math.max(0, k - e * 0.06), [x, y] = flight(ke * ke * 0.85 + ke * 0.15, unit * 0.6);
          return { src: core, x, y, w: unit * (1.1 * orb + (1.5 - 1.1 * orb) * ke) * (1 - e * 0.18), rot: t * 12, alpha: e ? 0.35 / e : 1 };
        });
      });
    }
  }
  // Impact: the element's plates burst on the target.
  const scale = rig.spell === "pebble" ? 0.6 : 1;
  // Clear the strike as the target's own glowing seams open.
  bloom(t0 + T, tx, ty - unit * 0.1, small, unit * 1.6 * scale, unit * 3.2 * scale, target.survives ? .7 : .205);
  bloom(t0 + T, tx, ty - unit * 0.2, HIT_EXTRA[el] ?? PLAIN, unit * 1.2 * scale, unit * 3.2 * scale, target.survives ? .55 : .155, .5);
  if (target.survives && target.figure && rigs?.[target.figure.cardId]) {
    const push: Pt = [tx - cx, ty - cy], len = Math.hypot(...push) || 1;
    const fig = target.figure;
    for (let i = actors.length - 1; i >= 0; i--) if (actors[i].fig.key === fig.key) actors.splice(i, 1);
    addActor(fig, t0, t0 + T + stop + 0.7, t => {
      const p = blankPose();
      breathe(p, breathClock(idles.get(fig.key), t0 + t, t));
      const v = t - T;
      if (v > 0) {
        const k = Math.exp(-Math.max(0, v - stop) * 7) * Math.min(1, v / 0.04);
        p.flash = Math.max(0, 1 - v / 0.16);
        p.push = [(push[0] / len) * unit * 0.25 * k, (push[1] / len) * unit * 0.25 * k];
        p.root.r += deg(-6) * k;
        bone(p, "head").r += deg(12) * k;
        bone(p, "tail").r += deg(12) * k;
      }
      return p;
    });
  }
  if (signal) {
    const owned = [
      ...actors.filter(actor => actor.start === t0 && (actor.fig === attacker || actor.fig === target.figure)),
      ...clipActors.filter(clip => clip.fig === attacker && clip.start === t0),
      ...fxs.slice(firstFx),
    ];
    signal.addEventListener("abort", () => {
      for (const layer of owned) layer.end = 0;
    }, { once: true });
  }
  return Math.round(T * 1000);
}

/**
 * The Monster's own death, `delayMs` from now (when the blow lands). `from`
 * is where the blow came from, on screen. Returns false when it has no rig.
 */
export function playChronicleMotionDeath(fig: ChronicleMotionFigure, delayMs = 0, from?: Pt, signal?: AbortSignal, fallback?: () => void): boolean {
  if (signal?.aborted || !chronicleMotionRigged(fig.cardId)) return false;
  fig = atCurrentSlot(fig);
  if (!fig.rect.width || !fig.rect.height) return false;
  const t0 = now() + delayMs / 1000;
  // An attacker lost in the exchange must finish casting before it breaks.
  let owned = false;
  for (const other of actors) if (other.fig.key === fig.key) { other.end = Math.min(other.end, t0); owned = true; }
  for (const other of clipActors) if (other.fig.key === fig.key) { other.end = Math.min(other.end, t0 + FADE); owned = true; }
  const wait = owned ? 0 : delayMs / 1000;
  const style = shatterStyle(fig.element);
  const { rect } = fig, cx = rect.left + rect.width * .5, cy = rect.top + rect.height * .52;
  const side = from && Math.abs(cx - from[0]) > 1 ? Math.sign(cx - from[0]) : Math.sin(cx * .076 + cy) < 0 ? -1 : 1;
  const strength = .88 + .26 * chronicleCastTiming(fig.attack).power;
  const actor = addActor(fig, t0 - wait, t0 + style.split + SHARD_FLIGHT_SECONDS, t => {
    const p = blankPose();
    const age = t - wait;
    if (age < 0) breathe(p, breathClock(idles.get(fig.key), t0 + age, t));
    else {
      p.flash = .51 * Math.max(0, 1 - age / .112);
      p.tint = .58 * easeOut(seg(age, .045, style.split + .08));
      p.tintColor = [...style.tint];
    }
    return p;
  }, { contact: wait, style, strength, side, fallback });
  if (actor && signal) signal.addEventListener("abort", () => { actor.end = 0; }, { once: true });
  return Boolean(actor);
}
