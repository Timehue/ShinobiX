/**
 * Chronicle Showdown's bone motion layer. A rigged Monster's own painted
 * figure is laid on a fine mesh and bent by a few soft bones (head, limbs,
 * wings, tail, cape), so it casts, flinches and dies as one piece of art
 * instead of a slideshow of separate paintings. Every effect it throws is
 * one of the game's painted plates, which this layer only moves, scales and
 * fades. The rigs and each Monster's spell and death live in
 * public/chronicle/motion/rigs.json, fetched when a duel opens.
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
  PLATE("coast-rime-lock-v1"), PLATE("slash"), PLATE("spark-status-smart"), PLATE("burn-status-smart")])];

let rigs: Record<string, Rig> | null = null;
let loading: Promise<void> | null = null;
let host: HTMLElement | null = null;

/** Fetches the rigs once; the board calls it when a duel opens, naming the
 *  table so the layer stacks just under its damage numbers. */
export function primeChronicleMotion(table?: HTMLElement | null): Promise<void> {
  if (table) host = table;
  if (rigs || typeof fetch !== "function") return Promise.resolve();
  loading ??= fetch("/chronicle/motion/rigs.json")
    .then(response => (response.ok ? response.json() : null))
    .then((data: { cards?: Record<string, Rig> } | null) => {
      rigs = data?.cards ?? {};
      if (motionAllowed()) for (const src of PLATES) void texture(src);
    })
    .catch(() => { rigs = {}; });
  return loading;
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
type Mesh = { view: View; rest: Float32Array; uv: Float32Array; weights: Float32Array[]; index: Uint16Array; pieces: Map<number, Pieces>; life?: Life };
type Pieces = { rest: Float32Array; uv: Float32Array; piece: Uint16Array; seeds: Pt[]; rand: Float32Array };
const meshes = new Map<string, Mesh>();

function segDist(x: number, y: number, a: Pt, b: Pt): number {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby) / (abx * abx + aby * aby || 1)));
  return Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t);
}

function meshFor(cardId: string, back: boolean): Mesh | null {
  const rig = rigs?.[cardId];
  if (!rig) return null;
  const key = `${cardId}:${back ? "b" : "f"}`;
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
      // The gate fades the bone out over one falloff width up to its line, so
      // the paint shears smoothly there instead of tearing along a hard cut.
      let gate = 1;
      if (bone.g) {
        const v = bone.g[0] === "x" ? x : y;
        gate = clamp01((bone.g[1] === "<" ? bone.g[2] - v : v - bone.g[2]) / bone.s);
        gate = gate * gate * (3 - 2 * gate);
      }
      const d = segDist(x, y, bone.a, bone.b);
      weights[j][i] = gate * Math.exp(-(d * d) / (2 * bone.s * bone.s));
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
  const mesh = { view, rest, uv, weights, index, pieces: new Map() };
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

/** The figure split into `count` pieces along a Voronoi break. */
function piecesFor(mesh: Mesh, count: number): Pieces {
  const cached = mesh.pieces.get(count);
  if (cached) return cached;
  let seed = count * 7919 + 17;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const [w, h] = mesh.view.size;
  const seeds: Pt[] = Array.from({ length: count }, () => [rnd() * w, rnd() * h]);
  const tris = mesh.index.length / 3;
  const rest = new Float32Array(tris * 6), uv = new Float32Array(tris * 6), piece = new Uint16Array(tris * 3);
  for (let t = 0; t < tris; t++) {
    const ids = [mesh.index[t * 3], mesh.index[t * 3 + 1], mesh.index[t * 3 + 2]];
    const cx = (mesh.rest[ids[0] * 2] + mesh.rest[ids[1] * 2] + mesh.rest[ids[2] * 2]) / 3;
    const cy = (mesh.rest[ids[0] * 2 + 1] + mesh.rest[ids[1] * 2 + 1] + mesh.rest[ids[2] * 2 + 1]) / 3;
    let best = 0, bestD = Infinity;
    seeds.forEach(([sx, sy], k) => { const d = (sx - cx) ** 2 + (sy - cy) ** 2; if (d < bestD) { bestD = d; best = k; } });
    ids.forEach((id, v) => {
      rest[(t * 3 + v) * 2] = mesh.rest[id * 2]; rest[(t * 3 + v) * 2 + 1] = mesh.rest[id * 2 + 1];
      uv[(t * 3 + v) * 2] = mesh.uv[id * 2]; uv[(t * 3 + v) * 2 + 1] = mesh.uv[id * 2 + 1];
      piece[t * 3 + v] = best;
    });
  }
  const rand = new Float32Array(count * 4).map(() => rnd());
  const out = { rest, uv, piece, seeds, rand };
  mesh.pieces.set(count, out);
  return out;
}

/** How many pieces each death breaks the figure into. */
const PIECES: Record<Death, number> = { shatter: 46, ash: 260, implode: 80, crumble: 24, scatter: 140, poof: 0 };
const warmed = new Set<string>();

/** Builds a figure's mesh, death pieces and texture while the board is idle,
 *  so its first spell or death does not stall a frame. */
export function warmChronicleMotion(cardId: string, src: string): void {
  if (warmed.has(src) || !chronicleMotionRigged(cardId)) return;
  warmed.add(src);
  const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 200));
  idle(() => {
    const clip = rigs![cardId].clip;
    if (clip && !src.endsWith("-back.webp")) video(clip.src);
    const mesh = meshFor(cardId, src.endsWith("-back.webp"));
    const count = PIECES[rigs![cardId].death];
    if (mesh && count) idle(() => piecesFor(mesh, count));
    void texture(src);
  });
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
  const b = (2 * Math.PI * t) / 2.6;
  p.swell += 0.022 * Math.sin(b);
  bone(p, "head").r += deg(1.8) * Math.sin(b);
  p.root.ty += 1.2 * Math.sin(b);
  bone(p, "tail").r += deg(6) * Math.sin((2 * Math.PI * t) / 1.9);
  bone(p, "cape").r += deg(3) * Math.sin((2 * Math.PI * t) / 1.4);
  bone(p, "wingL").r += deg(3) * Math.sin(b);
  bone(p, "wingR").r -= deg(3) * Math.sin(b);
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
  ctx: WebGLRenderingContext; canvas: HTMLCanvasElement;
  loc: { pos: number; uv: number; va: number };
  u: Record<string, WebGLUniformLocation | null>;
  buf: { pos: WebGLBuffer; uv: WebGLBuffer; va: WebGLBuffer; idx: WebGLBuffer; quadUv: WebGLBuffer };
  /** Textures belong to one context, so each keeps its own. */
  textures: Map<string, Promise<WebGLTexture | null>>;
  ready: Map<string, WebGLTexture>;
};
let glState: Gl | null | undefined;

/** The overlay: one fixed canvas above the board. */
function gl(): Gl | null {
  if (glState !== undefined) return glState;
  glState = null;
  glState = makeGl("chronicle-motion-layer");
  return glState;
}

function makeGl(className: string): Gl | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: true });
  if (!ctx) return null;
  const compile = (type: number, src: string) => { const s = ctx.createShader(type)!; ctx.shaderSource(s, src); ctx.compileShader(s); return s; };
  const prog = ctx.createProgram()!;
  ctx.attachShader(prog, compile(ctx.VERTEX_SHADER, `
    attribute vec2 pos; attribute vec2 uv; attribute float va; uniform vec2 res; uniform vec2 shift;
    varying vec2 vuv; varying float vva;
    void main() { vuv = uv; vva = va; gl_Position = vec4((pos + shift) / res * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0); }`));
  ctx.attachShader(prog, compile(ctx.FRAGMENT_SHADER, `
    precision mediump float; varying vec2 vuv; varying float vva;
    uniform sampler2D tex; uniform float flash; uniform float alpha; uniform float tint; uniform float grade;
    uniform vec3 tintColor; uniform vec4 sil; uniform float key;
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
      gl_FragColor = c * alpha * vva;
    }`));
  ctx.linkProgram(prog);
  if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) return null;
  ctx.useProgram(prog);
  ctx.enable(ctx.BLEND);
  const u: Gl["u"] = {};
  for (const name of ["res", "shift", "flash", "alpha", "tint", "grade", "tintColor", "sil", "key"]) u[name] = ctx.getUniformLocation(prog, name);
  const make = () => ctx.createBuffer()!;
  const buf = { pos: make(), uv: make(), va: make(), idx: make(), quadUv: make() };
  ctx.bindBuffer(ctx.ARRAY_BUFFER, buf.quadUv);
  ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]), ctx.STATIC_DRAW);
  return {
    ctx, canvas, u, buf, textures: new Map(), ready: new Map(),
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
    img.onload = () => {
      const { ctx } = g;
      const tex = ctx.createTexture()!;
      ctx.bindTexture(ctx.TEXTURE_2D, tex);
      ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, img);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ready.set(src, tex);
      resolve(tex);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  textures.set(src, pending);
  return pending;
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
  if (!actor.shown) { actor.shown = true; if (actor.fig.img) actor.fig.img.style.visibility = "hidden"; }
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
  /** Death by pieces: how the pieces move, from `breakAt` on. */
  shatter?: { count: number; breakAt: number; move: (t: number, i: number, cx: number, cy: number, r: Float32Array, h: number) => [number, number, number, number] };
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
let lastClip = "";
function cutPlateHoles(canvas: HTMLCanvasElement): void {
  // Measured every frame (a handful of reads, no writes before them), so a
  // pop-up is cut out the frame it appears; the clip is only rewritten when
  // it changes.
  const box = canvas.getBoundingClientRect();
  const holes: { x: number; y: number; w: number; h: number; rad: number }[] = [];
  const text = document.createRange();
  // The effect pop-up is read the same way: a Monster passes under it.
  for (const plate of document.querySelectorAll<HTMLElement>(".chronicle-playmat .chronicle-zone > small, .chronicle-effect-callout")) {
    const r = plate.getBoundingClientRect();
    const style = getComputedStyle(plate);
    if (r.width < 2 || r.height < 2 || style.visibility === "hidden" || parseFloat(style.opacity) < 0.15) continue;
    // A value too wide for its pill runs out sideways: cut that out with the
    // pill. Not above or below it, where the text has no backing and the hole
    // would only show the empty board through the figure.
    text.selectNodeContents(plate);
    const tr = text.getBoundingClientRect();
    const left = tr.width ? Math.min(r.left, tr.left) : r.left, right = tr.width ? Math.max(r.right, tr.right) : r.right;
    const w = right - left + 2, h = r.height + 2;
    const x = left - box.left - 1, y = r.top - box.top - 1;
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
  let path = `M0 0H${box.width}V${box.height}H0Z`;
  for (const { x, y, w, h, rad } of holes) {
    path += `M${f(x + rad)} ${f(y)}h${f(w - 2 * rad)}a${f(rad)} ${f(rad)} 0 0 1 ${f(rad)} ${f(rad)}v${f(h - 2 * rad)}`
      + `a${f(rad)} ${f(rad)} 0 0 1 ${f(-rad)} ${f(rad)}h${f(2 * rad - w)}a${f(rad)} ${f(rad)} 0 0 1 ${f(-rad)} ${f(-rad)}`
      + `v${f(2 * rad - h)}a${f(rad)} ${f(rad)} 0 0 1 ${f(rad)} ${f(-rad)}Z`;
  }
  const clip = holes.length ? `path(evenodd, "${path}")` : "";
  if (clip !== lastClip) { canvas.style.clipPath = clip; lastClip = clip; }
}

function tick(): void {
  frame = 0;
  const g = gl();
  if (!g) return;
  const t = now();
  const { ctx, canvas } = g;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  dprNow = dpr;
  const W = window.innerWidth, H = window.innerHeight;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  ctx.viewport(0, 0, canvas.width, canvas.height);
  ctx.uniform2f(g.u.res, W, H);
  ctx.clearColor(0, 0, 0, 0);
  ctx.clear(ctx.COLOR_BUFFER_BIT);
  cutPlateHoles(canvas);
  for (let i = actors.length - 1; i >= 0; i--) {
    const actor = actors[i];
    if (t >= actor.end) {
      actors.splice(i, 1);
      if (actor.fig.img && !actors.some(other => other.fig.img === actor.fig.img)) actor.fig.img.style.visibility = "";
      if (!actors.some(other => other.fig.key === actor.fig.key)) { idleHold(actor.fig.key, false); acting(actor.fig, false); }
    }
  }
  for (const actor of actors) if (t >= actor.start) drawActor(g, actor, t);
  for (let i = clipActors.length - 1; i >= 0; i--) {
    const c = clipActors[i];
    if (t >= c.end) {
      clipActors.splice(i, 1);
      c.video.pause();
      if (c.fig.img && !actors.some(other => other.fig.img === c.fig.img)) c.fig.img.style.visibility = "";
    } else if (t >= c.start) drawClip(g, c, t);
  }
  for (let i = fxs.length - 1; i >= 0; i--) if (t >= fxs[i].end) fxs.splice(i, 1);
  drawQuads(g, fxs.filter(fx => t >= fx.start).flatMap(fx => fx.draw(t - fx.start)));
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
  if (!tex) return;
  if (!actor.shown) {
    actor.shown = true;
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
  const shatterT = actor.shatter ? local - actor.shatter.breakAt : -1;
  if (actor.shatter && shatterT >= 0) {
    const pieces = piecesFor(mesh, actor.shatter.count);
    const n = pieces.piece.length;
    positions = new Float32Array(n * 2); alphas = new Float32Array(n);
    const centers = pieces.seeds.map(([x, y]) => place(actor, x, y));
    for (let v = 0; v < n; v++) {
      const id = pieces.piece[v], [cx, cy] = centers[id];
      const [sx, sy] = place(actor, pieces.rest[v * 2], pieces.rest[v * 2 + 1]);
      const [dx, dy, rot, a] = actor.shatter.move(shatterT, id, cx, cy, pieces.rand.subarray(id * 4, id * 4 + 4), heightPx);
      const c = Math.cos(rot), s = Math.sin(rot), ox = sx - cx, oy = sy - cy;
      positions[v * 2] = cx + ox * c - oy * s + dx;
      positions[v * 2 + 1] = cy + ox * s + oy * c + dy;
      alphas[v] = a;
    }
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
  if (alphas) attr(g, loc.va, buf.va, alphas, 1);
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
  draw();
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
  phase: number;
  started: number; live: boolean; layout: string;
};
const idles = new Map<string, Idle>();
let idleGlState: Gl | null | undefined;
let idleFrame = 0, idleLast = 0;

function idleGl(): Gl | null {
  if (idleGlState === undefined) idleGlState = makeGl("chronicle-motion-idle");
  return idleGlState;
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
      canvas, c2d, phase: (hash % 1000) / 1000 * 2.6, started: -1, live: false, layout: "",
    });
  }
  if (idles.size && !idleFrame) idleFrame = requestAnimationFrame(idleTick);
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
  const local = t - idle.started, clock = local + idle.phase;
  // Fades in from the still art over the first moment, so the swap never jumps.
  const ramp = easeOut(clamp01(local / 0.8));
  const p = blankPose();
  breathe(p, clock);
  for (const xf of Object.values(p.bones)) { xf.r *= ramp; xf.tx *= ramp; xf.ty *= ramp; }
  p.root.ty *= ramp; p.swell *= ramp;
  const amp = mesh.view.size[1] * 0.0035 * ramp;
  const k = (w / mesh.view.size[0]) * dpr, off = pad * dpr;
  const positions = new Float32Array(mesh.rest.length);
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
function grandeur(attack: number | undefined): number {
  return clamp01(((attack ?? 1800) - 300) / 3500);
}

/**
 * The attacker casts its spell at the target. Returns when the blow lands
 * (ms), or 0 when this Monster has no rig or motion is off. A target that
 * survives and has a rig flinches; one that dies is left to the caller.
 */
export function playChronicleMotionAttack(attacker: ChronicleMotionFigure, target: { rect: Box; figure?: ChronicleMotionFigure; survives: boolean }): number {
  const rig = rigs?.[attacker.cardId];
  if (!rig || !chronicleMotionRigged(attacker.cardId)) return 0;
  // A new action takes the figure over from anything still settling.
  for (let i = actors.length - 1; i >= 0; i--) if (actors[i].fig.key === attacker.key) actors.splice(i, 1);
  const g = grandeur(attacker.attack), G = 0.55 + 0.85 * g, a = 0.6 + 0.6 * g;
  const back = attacker.src.endsWith("-back.webp");
  const t0 = now();
  endClips(attacker.key, t0);
  // A Monster with a generated clip plays it (front view only); the spell leaves on its beat.
  const clip = !back && rig.clip && videos.get(rig.clip.src)?.readyState ? rig.clip : undefined;
  const W = clip ? clip.release : 0.22 + 0.42 * g, F = rig.spell === "beam" ? 0.06 : 0.16 + 0.12 * g;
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
    breathe(p, t);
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
  bloom(t0 + T, tx, ty - unit * 0.1, small, unit * 1.6 * scale, unit * 3.2 * scale, 0.7);
  bloom(t0 + T, tx, ty - unit * 0.2, HIT_EXTRA[el] ?? PLAIN, unit * 1.2 * scale, unit * 3.2 * scale, 0.55, 0.5);
  if (target.survives && target.figure && rigs?.[target.figure.cardId]) {
    const push: Pt = [tx - cx, ty - cy], len = Math.hypot(...push) || 1;
    const fig = target.figure;
    for (let i = actors.length - 1; i >= 0; i--) if (actors[i].fig.key === fig.key) actors.splice(i, 1);
    addActor(fig, t0, t0 + T + stop + 0.7, t => {
      const p = blankPose();
      breathe(p, t);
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
  return Math.round(T * 1000);
}

/**
 * The Monster's own death, `delayMs` from now (when the blow lands). `from`
 * is where the blow came from, on screen. Returns false when it has no rig.
 */
export function playChronicleMotionDeath(fig: ChronicleMotionFigure, delayMs = 0, from?: Pt): boolean {
  const rig = rigs?.[fig.cardId];
  if (!rig || !chronicleMotionRigged(fig.cardId)) return false;
  const g = grandeur(fig.attack), G = 0.6 + 0.6 * g;
  const t0 = now() + delayMs / 1000;
  const r = fig.rect, cxs = r.left + r.width / 2, cys = r.top + r.height * 0.55, H = r.height;
  const [bx, by] = from ?? [cxs - H, cys + H];
  // Until the blow lands the figure keeps standing: its own attack draws it if
  // one is playing, otherwise the death does, breathing, from now.
  let owned = false;
  for (const other of actors) if (other.fig.key === fig.key) { other.end = Math.min(other.end, t0); owned = true; }
  for (const other of clipActors) if (other.fig.key === fig.key) { other.end = Math.min(other.end, t0 + FADE); owned = true; }
  const wait = owned ? 0 : delayMs / 1000;
  const flashed = (p: Pose, t: number) => { p.flash = Math.max(0, 1 - t / 0.14); return p; };
  let pieces = 0, breakAt = 0.3, life: number;
  let move: NonNullable<Actor["shatter"]>["move"] = () => [0, 0, 0, 1];
  let pose: Actor["pose"] = t => flashed(blankPose(), t);
  switch (rig.death) {
    case "shatter":
      pieces = PIECES.shatter; breakAt = 0.36; life = 1.5;
      pose = t => { const p = flashed(blankPose(), t); p.tint = easeOut(seg(t, 0.08, 0.34)); p.tintColor = [0.55, 0.8, 1]; return p; };
      move = (t, _i, x, y, q, h) => {
        const dx = x - bx, dy = y - by, l = Math.hypot(dx, dy) || 1, sp = (0.9 + 1.1 * q[0]) * h * G;
        return [(dx / l) * sp * t, (dy / l) * sp * t - (0.6 + 0.6 * q[1]) * h * t + 2.6 * h * t * t, (q[2] - 0.5) * 9 * t, 1 - clamp01((t - 0.35 * q[3]) / 0.7)];
      };
      bloom(t0 + breakAt, cxs, cys, PLATE("coast-rime-lock-break-v1"), H * 0.6, H * 1.9 * G, 0.8, -0.5);
      bloom(t0 + breakAt, cxs, cys, PLATE("water"), H * 0.5, H * 1.2 * G, 0.6);
      break;
    case "ash":
      pieces = PIECES.ash; breakAt = 0.18; life = 1.9;
      pose = t => { const p = flashed(blankPose(), t); p.tint = easeOut(seg(t, 0.05, 0.3)) * 0.6; p.tintColor = [0.25, 0.14, 0.08]; return p; };
      move = (t, _i, x, y, q, h) => {
        // It burns from the feet up.
        const v = Math.max(0, t - (1 - clamp01((y - r.top) / h)) * 0.35 - q[0] * 0.1);
        return [Math.sin(v * 6 + q[1] * 6) * 0.08 * h * v + (x - cxs) * 0.2 * v, -(0.25 + 0.4 * q[2]) * h * v * G, (q[3] - 0.5) * 3 * v, v ? 1 - clamp01((v - 0.15) / 0.6) : 1];
      };
      bloom(t0 + 0.05, cxs, r.top + H * 0.92, PLATE("burn-status-smart"), H * 0.6, H * 1.4 * G, 1.2);
      bloom(t0 + 0.2, cxs, cys, PLATE("fire"), H * 0.6, H * 1.5 * G, 0.9);
      break;
    case "implode":
      pieces = PIECES.implode; breakAt = 0.12; life = 1.3;
      pose = t => { const p = flashed(blankPose(), t); p.tint = 0.5; p.tintColor = [0.8, 0.75, 1]; return p; };
      move = (t, _i, x, y, q) => {
        const pull = easeIn(clamp01(t / 0.3)) * 0.85, out = Math.max(0, t - 0.3) * (2.4 + 2 * q[0]);
        return [(cxs - x) * pull + (x - cxs) * out, (cys - y) * pull + (y - cys) * out, (q[1] - 0.5) * 12 * t, 1 - clamp01((t - 0.32) / 0.35)];
      };
      bloom(t0 + 0.42, cxs, cys, PLATE("lightning60"), H * 0.4, H * 2.2 * G, 0.6, 0.8);
      bloom(t0 + 0.4, cxs, cys, PLATE("spark-status-smart"), H * 0.3, H * 1.3 * G, 0.5);
      break;
    case "crumble":
      pieces = PIECES.crumble; breakAt = 0.28; life = 1.6;
      pose = t => { const p = flashed(blankPose(), t); p.tint = easeOut(seg(t, 0.06, 0.28)) * 0.85; p.tintColor = [0.6, 0.56, 0.5]; return p; };
      move = (t, _i, _x, y, q, h) => {
        const v = Math.max(0, t - (1 - clamp01((y - r.top) / h)) * 0.22);
        return [(q[0] - 0.5) * 0.2 * h * v, 2.4 * h * v * v, (q[1] - 0.5) * 2 * v, 1 - clamp01((v - 0.45) / 0.45)];
      };
      bloom(t0 + 0.4, cxs, r.top + H * 0.95, PLATE("earth60"), H * 0.5, H * 1.6 * G, 0.9);
      bloom(t0 + 0.3, cxs, r.top + H * 0.9, PLATE("earth"), H * 0.4, H * 1.2 * G, 0.8);
      break;
    case "scatter": {
      pieces = PIECES.scatter; breakAt = 0.15; life = 1.5;
      const side = cxs >= bx ? 1 : -1;
      move = (t, _i, x, _y, q, h) => {
        const lead = side > 0 ? clamp01((r.left + r.width - x) / r.width) : clamp01((x - r.left) / r.width);
        const v = Math.max(0, t - lead * 0.25);
        return [side * (0.8 + 1.2 * q[0]) * h * v * G, -(0.2 + 0.5 * q[1]) * h * v + Math.sin(v * 10 + q[2] * 6) * 0.05 * h, (q[3] - 0.5) * 14 * v, 1 - clamp01((v - 0.3) / 0.6)];
      };
      bloom(t0 + 0.12, cxs, cys, PLATE("wind60"), H * 0.5, H * 1.8 * G, 0.8, side * 2);
      break;
    }
    default: // poof
      life = 0.9;
      pose = t => {
        const p = flashed(blankPose(), t), k = easeIn(seg(t, 0.1, 0.45));
        p.root.sy = 1 - 0.85 * k; p.root.sx = 1 + 0.25 * k; p.alpha = 1 - seg(t, 0.3, 0.55);
        return p;
      };
      bloom(t0 + 0.2, cxs, r.top + H * 0.85, PLATE("earth"), H * 0.5, H * 1.4 * G, 0.6);
  }
  const dying = pose;
  addActor(fig, t0 - wait, t0 + life, t => {
    if (t >= wait) return dying(t - wait);
    const p = blankPose();
    breathe(p, t);
    return p;
  }, pieces ? { count: pieces, breakAt: breakAt + wait, move } : undefined);
  return true;
}
