import type { ChronicleBrush } from "./chronicle-particles";
import type { ChronicleFrame } from "./chronicle-choreography";
import type { chronicleTechnique } from "./chronicle-techniques";

type Point = { x: number; y: number; width?: number };
type Target = ChronicleFrame["targets"][number];
type Tech = NonNullable<ReturnType<typeof chronicleTechnique>>;
const tau = Math.PI * 2;
const pearl = 0xfff7de, bronze = 0xffbd60;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => 1 - (1 - clamp(n)) ** 3;
function noise(i: number) {
  const a = Math.sin(167.2 * i + .81) * 1928.34;
  return a - Math.floor(a);
}

// The source reveals the mechanism. Impact and consequences are drawn
// separately, using only the public outcome on each target.
export function telegraph(b: ChronicleBrush, tech: Tech, source: Point, ink: number, t: number, snare: boolean, drawn = 1) {
  if (t < 0 || t >= 1.14) return;
  const { x, y } = source;
  const { family, variant: v } = tech;
  const draw = ease(t * 2.2), snap = ease((t - .59) * 2.4);
  const w = Math.min(52, Math.max(26, (source.width ?? 64) * .56));
  const size = snare ? w * (1.36 - .58 * draw + .53 * snap) : w * (.48 + .51 * draw);
  b.opacity = clamp(t * 8) * clamp((1.14 - t) * 2.8);
  const mist = (color: number) => b.mark("mist", x, y, 1.42 * size, .93 * size, 0, color, .34);
  const seal = family === "lock" || family === "veto";
  if (family === "scroll" || family === "ferry" || family === "spirit") {
    const archive = family === "scroll";
    const d = w * (.2 + .72 * draw);
    const count = archive ? Math.max(1, Math.min(4, drawn)) : family === "spirit" && v === 3 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const side = i - (count - 1) / 2;
      const px = x + d * side * .72;
      const py = y - d * (.38 + .72 * t) + 7 * Math.abs(side);
      b.mark("paper", px, py, w * .32, d * .66, side * .33 - .12 * snap, ink, .98, t);
      if (!archive) b.mark("flame", px, py - d * .73, w * .21, w * .38, 0, ink, .8, t);
    }
    return;
  }
  if (seal || family === "fuse" || family === "bind") {
    const n = family === "lock" && v === 5 ? 5 : seal ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const a = i * tau / n + (seal ? -1.57 + .54 * draw : -.33 * draw);
      const sx = Math.cos(a) * size, sy = Math.sin(a) * size;
      const color = family === "fuse" && v !== 3 ? 0xff5024 : ink;
      b.line(x + sx, y + sy, x + .48 * sx, y + .48 * sy, 1.58, color, .87);
      b.mark("paper", x + sx, y + sy, w * .172, w * .298, a + 1.47, color, .94, draw);
      if (family === "fuse") b.mark("spark", x + sx, y + sy, 16 * t, 1.91, a + t, pearl, .95);
    }
    return;
  }
  if (family === "mirror" || family === "decoy" || family === "armor" || family === "bulwark") {
    const mirror = family === "mirror";
    for (const side of [-1,1]) {
      const px = x + side * size * .77;
      const py = y - 9 * draw;
      b.mark(mirror ? "glass" : "plate", px, py, size * (.17 + .19 * draw), size * .71, side * (.39 - .18 * draw), ink, .88, draw);
      b.mark("spark", px, py - size * .32, w * .42, 1.3, -.4 * side, pearl, .86);
    }
    return;
  }
  if (family === "pit" || family === "smoke" || family === "bolt") {
    for (let i = 0; i < 6; i++) {
      const u = i / 5 - .5, px = x + size * 2 * u;
      const py = y + w * (.26 - .62 * Math.sin(t * 4 + i) * t);
      if (family === "bolt") {
        const j = Math.floor(7 * t);
        const tip = x + size * 2.28 * u;
        const raised = y - w * (.45 + .6 * noise(i + j));
        b.line(x + size * u, y + .36 * w, px, py, 2.6, ink, .85);
        b.line(px, py, tip, raised, 1.41, pearl, .94);
        b.mark("star", tip, raised, 10, 10, .51, ink, .93);
      } else if (family === "smoke") b.mark("vapor", px, py - t * w, .53 * w, .61 * w, i, ink, .49, noise(i));
      else b.mark("stone", px, py, .26 * w, .38 * w, u + t, ink, .91, noise(i));
    }
    return;
  }
  // A palm opening for restoration and calls, an upward cut for buffs
  // and an inward pull for a recall.
  const soft = family === "mend" || family === "portal";
  const pull = family === "recall" || family === "expel";
  const edge = family === "sever" || family === "purge" || family === "forge";
  const n = soft ? 5 + v : edge ? 3 : 4;
  mist(ink);
  for (let i = 0; i < n; i++) {
    const a = tau * i / n + (pull ? 1.17 * draw : -.68 * draw);
    const dx = Math.cos(a), dy = .65 * Math.sin(a);
    const d = pull ? size * (1.55 - .89 * draw) : size;
    const px = x + d * dx, py = y + d * dy - snap * w * .46;
    b.mark(soft ? "petal" : edge ? "stroke" : "curl", px, py, w * (soft ? .26 : .77),
      w * (edge ? .14 : .21), edge ? -1.18 - .17 * i : a + (soft ? 0 : 1.57), i ? ink : pearl, .88, t);
  }
}

// Prepare the material on the receiving side before the hit. All distances
// are measured from the actual target. The closing seal, fuse and fissure
// reach their final positions on the sound transient.
function prepareTarget(b: ChronicleBrush, tech: Tech, to: Target, t: number, ink: number, busy: boolean) {
  if (t < .25 || t >= 1 || to.row === "health" || to.row === "hand" || to.row === "grave") return;
  const { x, y } = to;
  const { family, variant: v } = tech;
  const u = clamp((t - .25) / .75);
  const catchUp = u * u * (3 - 2 * u);
  const pull = Math.sin(Math.PI * u);
  const r = Math.min(83, Math.max(32, to.width * (busy ? .58 : .86)));
  const ground = y + r * .46;
  b.opacity = Math.min(1, u * 6) * (busy ? .8 : .96);
  if (family === "fuse" && v < 3) {
    const count = 1 + v;
    for (let i = 0; i < count; i++) {
      const a = i * tau / count - .28;
      const px = x + (count === 1 ? 0 : .68 * r * Math.cos(a));
      const py = ground + (count === 1 ? 0 : .26 * r * Math.sin(a));
      const end = py - r * .26;
      const knot = end - r * .49 * (1 - catchUp);
      b.mark("paper", px, py, r * .17, r * .32, -.12, 0xff5426, 1, u);
      b.line(px, end, px + .08 * r, knot, 1.7, bronze, .98);
      b.mark("jet", px + .08 * r, knot - r * .06, .116 * r, .22 * r, -.23, 0xff6218, 1, u);
      b.mark("star", px + .08 * r, knot, .38 * r, .38 * r, u * 2.4, pearl, 1);
      for (let j = 0; j < 5; j++) {
        const theta = j * 2.78 + i;
        const d = r * .29 * ((u * 2 + j * .24) % 1);
        b.mark("spark", px + d * Math.cos(theta), knot + d * Math.sin(theta), .07 * r, 1.3, theta, bronze, .98);
      }
    }
  } else if (family === "pit" || (family === "sever" && v === 1)) {
    const plane = family === "pit";
    const deep = v < 4 || !plane;
    b.mark("rift", x, plane ? ground : y, r * (deep ? 1.32 : .9), r * (deep ? .42 : .21),
      plane ? .04 : -1.01, ink, 1, catchUp);
    if (plane && (v === 0 || v === 4)) {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + .6;
        b.mark("paper", x + r * Math.cos(a), ground + r * .37 * Math.sin(a), .11 * r, .23 * r, a, ink, catchUp, u);
      }
    }
  } else if (family === "veto" || family === "lock") {
    const n = family === "lock" && v === 5 ? 5 : 4 + v % 4;
    const turn = v % 2 === 1 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const a = i * tau / n - 1.57 + turn * (.58 + (1 - catchUp) * .92);
      const d = r * (1.38 + (1 - catchUp) * .53);
      const px = x + d * Math.cos(a), py = y + d * Math.sin(a);
      b.mark("paper", px, py, r * (.07 + .114 * catchUp), r * .34, a + 1.57, ink, 1, u);
      b.line(px, py, x + d * .61 * Math.cos(a), y + d * .61 * Math.sin(a), 1.74, ink, catchUp);
    }
  } else if (family === "bind" || family === "expel" || family === "bulwark") {
    // Two strands sag, pull taut and catch. The two shutters have
    // different pivots so their outer edges sweep the zone in sequence.
    for (const s of [-1, 1]) {
      const width = r * (1.58 - .57 * catchUp);
      const hinge = x + s * width;
      const py = y + r * (.54 - .31 * catchUp);
      if (family === "bulwark") {
        b.mark("plate", hinge, py, r * (.13 + .26 * catchUp), r * .74 * catchUp,
          s * (.84 - catchUp * .61), ink, .83);
      } else {
        const sag = r * (.37 * (1 - catchUp) - s * u * .21);
        b.line(hinge, py - s * .79 * r, x, py + sag, 1.94, ink, .94);
        b.line(x, py + sag, x - s * width, py + s * .24 * r, 1.61, pearl, .92);
        b.mark("paper", hinge, py - s * .79 * r, r * .109, r * .223, -.46 * s, ink, .95, u);
      }
    }
  } else if (family === "mirror") {
    const shield = v === 3;
    const n = v === 1 ? 6 : shield ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n - .25) * tau;
      const d = shield ? 0 : r * (2.01 - .27 * catchUp);
      b.mark("glass", x + Math.cos(a) * d, y + Math.sin(a) * d * .64,
        r * (shield ? .59 : .42) * catchUp, r * .73, shield ? .22 : .16 * a, ink, .93, u);
    }
  } else if (family === "smoke") {
    const n = v === 3 ? 5 : 3;
    for (let i = 0; i < n; i++) {
      b.mark("vapor", x + (i - (n - 1) / 2) * (v === 3 ? .58 : .32) * r, ground - u * r * .49,
        r * .54 * u, r * .43 * u, 1.57 * i, v === 2 ? 0xff7c43 : ink, .68, .21 * i);
    }
  } else if (family === "sever" && v !== 4 || family === "purge" && v < 2 || family === "fuse") {
    const a = family === "sever" ? -.53 - .35 * v : -.24;
    b.mark("stroke", x, y, r * 1.38 * catchUp, .081 * r, a, ink, .81);
    const edge = r * 1.22 * (2 * catchUp - 1);
    b.mark("spark", x + Math.cos(a) * edge, y + Math.sin(a) * edge, r * .44, 2.4, a, pearl, .95);
  } else if (family === "portal" || family === "spirit" || family === "recall") {
    for (const s of [-1,1]) {
      const angle = s * (.42 - u * .51);
      b.mark("curl", x + s * .59 * r, ground - r * (family === "spirit" ? .4 : .17) * u,
        .91 * r * catchUp, (.15 + .11 * pull) * r, angle, ink, .88, u);
    }
  }
}

// A redirect first touches the declared target. The moving decoy then
// draws the eye sideways to the defender chosen by the resolved battle.
function intercept(b: ChronicleBrush, from: Point, pivot: Point, to: Target, t: number, ink: number, v: number) {
  const approach = t <= .49;
  const u = clamp(approach ? t / .49 : (t - .49) / .51);
  const a = approach ? from : pivot, z = approach ? pivot : to;
  const dx = z.x - a.x, dy = z.y - a.y;
  const height = Math.min(69, Math.hypot(dx, dy) * .36);
  const point = (q: number) => ({
    x: a.x + q * dx, y: a.y + q * dy - height * Math.sin(Math.PI * q),
  });
  b.opacity = clamp((1.24 - t) * 4);
  let last = point(u);
  for (let i = 1; i <= 15; i++) {
    const p = point(clamp(u - i * .061));
    b.line(last.x, last.y, p.x, p.y, 5.4 - i * .27, ink, .74 - .041 * i);
    b.line(last.x, last.y, p.x, p.y, 1.31, pearl, .93 - .055 * i);
    last = p;
  }
  const p = point(u);
  if (v === 4) {
    b.mark("mist", p.x, p.y, 33, 37, 0, 0xff9335, .69);
    b.mark("paper", p.x, p.y, 9, 14, Math.sin(9 * t) * .25, bronze, .96, u);
    b.mark("star", p.x, p.y, 26, 34, .09, 0xffdd72, .77);
  } else if (v === 3) {
    b.line(p.x, p.y, p.x, p.y - 37, 1.88, pearl, .9);
    b.mark("curl", p.x, p.y, 16, 11, -.92, ink, .97, u);
  } else {
    b.mark("vapor", p.x, p.y, 22, 41, .12, ink, .69, u);
    b.mark("glass", p.x, p.y, 11, 19, .18, ink, .83, u);
  }
}

function scribe(b: ChronicleBrush, from: Point, to: Target, t: number, ink: number, tech: Tech, busy: boolean) {
  const { family, variant: v } = tech;
  const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
  const ascent = Math.min(78, length * .29);
  const charge = family === "lock" || family === "veto" || family === "fuse";
  const go = clamp((t - (charge ? .27 : .06)) / (charge ? .73 : .94));
  const u = go * go * (3 - 2 * go);
  const clips = busy ? 1 : family === "lock" && v === 5 ? 5 : family === "veto" ? 2 : 1;
  b.opacity = clamp((1.15 - t) * 6);
  for (let i = 0; i < clips; i++) {
    const side = i - (clips - 1) / 2;
    const warp = Math.sin(Math.PI * u);
    const offset = warp * (side * 36 + (v % 2 ? -17 : 17));
    const x = from.x + u * dx - offset * dy / length;
    const y = from.y + u * dy + offset * dx / length - warp * ascent;
    const pitch = Math.atan2(dy - Math.cos(Math.PI * u) * ascent * Math.PI, dx);
    const size = (busy ? 6 : 9) * (.69 + .56 * warp);
    const roll = pitch + 1.57 + warp * (side * .36 + .43);
    if (!busy) b.mark("curl", x - 18 * Math.cos(pitch), y - 18 * Math.sin(pitch), 31 * warp, 5, pitch, ink, .78, go);
    b.mark("paper", x, y, size * (.46 + .54 * Math.abs(Math.cos(u * 5 + i))), size * 1.76, roll, ink, .98, go);
    if (family === "fuse" && v < 3) b.mark("jet", x, y, size * .91, size * 1.7, pitch - 1.57, 0xff7019, .96, go);
  }
}

export function traceTechnique(b: ChronicleBrush, tech: Tech, from: Point, to: Target,
  t: number, ink: number, snare: boolean, reflected: boolean, crowded: boolean, pivot?: Point) {
  const { family, variant: v } = tech;
  if (t <= 0 || t >= 1.38 || family === "terrain" || (family === "sever" && v === 3)) return;
  prepareTarget(b, tech, to, t, ink, crowded);
  const bolt = family === "bolt";
  if (bolt && v === 1) return;
  if (pivot && family === "decoy") return intercept(b, from, pivot, to, t, ink, v);
  const paper = family === "scroll" || family === "lock" || family === "veto" || family === "fuse" && v !== 3;
  const loose = family === "mend" || family === "smoke" || family === "spirit" || family === "ferry";
  const tendril = family === "bind" || family === "recall" || family === "expel";
  if (paper && to.row !== "health" && Math.hypot(to.x - from.x, to.y - from.y) > 12)
    return scribe(b, from, to, t, ink, tech, crowded);
  const tension = snare && !reflected ? bolt ? .64 : .32 : .04;
  const q = (t - tension) / (1 - tension);
  if (q <= 0) return;
  const dx = to.x - from.x, dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 12) return;
  const blade = family === "forge" || family === "sever" || family === "purge" || family === "fuse";
  const bend = (reflected ? -1 : v % 2 ? 1 : -1) * Math.min(74, distance * (blade ? .084 : .21));
  const count = crowded ? 7 : loose ? 18 : 13;
  const strands = crowded ? 1 : tendril ? 3 : loose || snare ? 2 : 1;
  b.opacity = clamp((1.38 - t) * 3) * (crowded ? .63 : .98);
  for (let j = 0; j < strands; j++) {
    let px = from.x, py = from.y;
    for (let i = 0; i <= count; i++) {
      const a = i / count;
      const sweep = blade ? q * q : reflected ? ease(q * .84) : q;
      const u = clamp((bolt ? q * 1.7 : sweep) - (1 - a) * (bolt ? 1.55 : blade ? .43 : .56) - j * .037);
      const s = Math.sin(Math.PI * u);
      const sway = Math.sin(10 * u + j * tau / strands + v);
      const shift = s * (bolt ? (noise(i + j) - .5) * 42 : bend + sway * (tendril ? 21 : 9));
      const x = from.x + u * dx - dy * shift / distance;
      const y = from.y + u * dy + dx * shift / distance - s * (blade ? 3 : 18);
      const angle = Math.atan2(y - py, x - px);
      if (i && u > 0 && (x !== px || y !== py)) {
        if (loose) {
          b.mark(family === "smoke" ? "vapor" : family === "mend" ? "petal" : "mist",
            x, y, 12 * a, 9 * a, angle + s * 3, j ? pearl : ink, a * .62);
          if (!j) b.line(px, py, x, y, 1.7, pearl, a * .64);
        } else {
          b.line(px, py, x, y, (bolt ? 8 : tendril ? 2 : 6) * a, ink, a * .72);
          if (bolt || !j) b.line(px, py, x, y, 1.56 * a, pearl, a);
          if (i === count && !j && blade) b.mark("stroke", x, y, 27, 6, angle, ink, .94);
          if (i === count && !j && reflected) b.mark("glass", x, y, 9, 13, angle, ink, .92, clamp(q));
          if (i === count && !j) b.mark("mist", x, y, 23, 23, 0, ink, .53);
        }
      }
      px = x;
      py = y;
    }
  }
}

// An interrupted cast loses its writing. Flame eats the script, water
// washes it off, a grounding rod drains it, and still air disperses it.
function cancelScript(b: ChronicleBrush, tech: Tech, x: number, y: number, r: number,
  t: number, ink: number, push: number, pulse: number) {
  const v = tech.variant, lock = tech.family === "lock";
  const d = r * (1.38 - .64 * push + .25 * t);
  const n = lock && v === 5 ? 5 : 4 + v % 4;
  const turn = (v % 2 ? 1 : -1) * .58 * (1 - ease(t * 1.3));
  for (let i = 0; i < n; i++) {
    const a = i * tau / n - 1.57 + turn;
    const next = a + tau * (n === 5 ? 2 : 1) / n;
    const px = x + d * Math.cos(a), py = y + d * Math.sin(a);
    const color = lock && v === 5 ? [0xff6137,0x62cdff,0xb492ff,0x63ffc6,0xedbc6d][i] : ink;
    b.line(px, py, x + d * Math.cos(next), y + d * Math.sin(next), 2.61, color, .96);
    b.mark("paper", px, py, r * .184, r * .34, a + 1.57, color, .98, push);
    b.mark("star", px, py, 18 * pulse, 14 * pulse, a, color, .78);
  }
  const close = ease(t * 3.1);
  const fold = 1 - ease((t - .23) * 1.87);
  if (lock && v === 0) {
    b.mark("paper", x, y - .24 * close * r, r * .36, r * .63 * fold, .17, ink, .9, close);
    for (let i = -1; i <= 1; i++)
      b.mark("jet", x + i * .23 * r, y + (.63 - t * 1.9) * r, r * .4, r * .84 * pulse, i * .28, ink, .95, t);
  } else if (lock && v === 1 || !lock && v === 4) {
    b.mark("pool", x, y + r * .51, r * 1.32 * push, r * .47 * push, -.09, ink, .97, t);
    b.mark("paper", x, y + .43 * r * push, r * .36, r * .59 * fold, -.28 * push, ink, .97, t);
    for (let i = 0; i < 4; i++)
      b.mark("curl", x, y + (.6 - t * .88 - i * .18) * r, .76 * r * push, .18 * r, .09 * i, ink, .78, t);
  } else if (lock && v === 2) {
    for (const s of [-1, 1]) {
      let px = x, py = y - r * .64;
      for (let i = 0; i < 9; i++) {
        const nx = x + s * r * (i * .065 + .32 * noise(i + Math.floor(t * 8)));
        const ny = y + r * (i * .15 - .48);
        b.line(px, py, nx, ny, 4.5, ink, .84);
        b.line(px, py, nx, ny, 1.42, pearl, .97);
        px = nx; py = ny;
      }
      b.mark("plate", px, py, .13 * r, .34 * r * pulse, .06 * s, 0x8093b9, .95);
    }
  } else if (lock && v === 3) {
    for (let i = 0; i < 5; i++) {
      const a = i * tau / 5 - push;
      b.mark("curl", x + Math.cos(a) * fold * r, y + Math.sin(a) * fold * r, .63 * r, .21 * r, a + 1.47, ink, .94, t);
    }
  } else if (lock && (v === 4 || v === 6)) {
    b.mark("glass", x, y, .67 * d * push, .83 * d, .19 - .38 * push, ink, .93, t);
    if (v === 6) b.mark("plate", x, y, .42 * d, .59 * d, 0, pearl, .79 * pulse);
  } else {
    // Two halves of a cancelled page crumple outwards. The five-script
    // variant leaves its interlocking coloured seals unobscured.
    const five = lock && v === 5;
    for (const s of [-1,1]) {
      const edge = .09 + .51 * (1 - fold);
      const width = (five ? .13 : .26) * d * (1 - .66 * push);
      b.mark("paper", x + s * edge * d, y + t * t * r * .28, width, d * .49 * fold, s * (1 - fold), ink, .85, t);
      if (!five) b.mark("plate", x + s * .26 * d, y, .39 * d * push, .76 * d * push, -.13 * s, ink, .75);
    }
    if (!lock && (v === 3 || v === 5)) b.mark("star", x, y, r * 1.5 * pulse, r * .69, 0, bronze, .97);
  }
}

// Return false for outcomes that need the shared HP, impact or redirect
// vocabulary. The server's target list determines where each mark can land.
export function signatureImpact(b: ChronicleBrush, tech: Tech, target: Target, t: number, ink: number, busy: boolean) {
  const { x, y, row, motif } = target;
  const { family, variant: v } = tech;
  if (row === "health" && family !== "mend") return false;
  if (t < 0 || t >= 1.1) return true;
  const r = Math.min(83, Math.max(36, target.width * (busy ? .58 : .86)));
  const push = ease(t * 2.4), close = 1 - ease(t * 1.3);
  const pulse = Math.sin(Math.PI * clamp(t * 1.2));
  const radius = r * (.5 + .5 * push);
  const alpha = clamp(1.5 - t * 1.43) * (busy ? .84 : 1);
  const drift = v % 2 ? 1 : -1;
  const n = 3 + v;
  b.opacity = alpha;
  const ring = (cy: number, scale: number, color = ink, tilt = 0) =>
    b.mark("ring", x, cy, radius * scale, radius * scale * .37, tilt, color, .79);
  const spark = (px: number, py: number, size: number) =>
    b.mark("star", px, py, size, size * .53, -.24, pearl, .95);
  const slash = (a: number, distance: number, u: number) => {
    const cx = x + Math.cos(a) * r * u - Math.sin(a) * distance;
    const cy = y + Math.sin(a) * r * u + Math.cos(a) * distance;
    b.mark("stroke", cx, cy, 1.8 * radius, r * .23, a, ink, .99);
    b.mark("spark", cx, cy, 1.4 * radius, 2.1, a, pearl, .91);
    spark(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * .56 * (1 - t));
  };
  switch (family) {
    case "mend": {
      // Fold the petals up along the HP strip, leaving its numbers readable.
      if (v === 0) {
        for (const s of [-1,1]) {
          b.mark("curl", x, y + 12 * s, 1.41 * radius, .23 * r, s * .14, pearl, .79, push);
          b.mark("petal", x + .91 * r * s, y - 14 * push, 14 * pulse, 7 * pulse, s * .74, ink, .87);
        }
      } else if (v === 1 || v === 2) {
        for (const s of [-1,1]) {
          const px = x + r * 1.02 * s;
          b.mark("mist", px, y - 16 * push, .48 * r, .71 * r, 0, ink, .46);
          if (v === 2) b.mark("flame", px, y - 33 * push, .23 * r, .63 * r * pulse, .15 * s, ink, .91);
        }
      }
      const petals = 5 + v * 3;
      for (let i = 0; i < petals; i++) {
        const a = i * tau / petals + .27 * push;
        const d = r * (.65 + .73 * push);
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d * .48 - 19 * t * t;
        b.mark("petal", px, py, (8 + v * 2) * pulse, 6 * pulse, a - .34, i % 3 ? ink : pearl, .86);
        b.mark("mist", px, py, 18, 13, 0, ink, .17);
        if (!(i % 3)) spark(px, py - 6 - 17 * t, 9 * pulse);
      }
      if (v === 3) {
        ring(y - 32 * t, 1.45, bronze);
        ring(y - 60 * t, 1.13, pearl);
      }
      break;
    }
    case "scroll":
    case "ferry": {
      const back = row === "grave", recover = family === "ferry";
      const amount = Number(target.label.match(/\d+/)?.[0] ?? 1);
      const count = Math.min(4, amount);
      for (let i = 0; i < count; i++) {
        const side = i - (count - 1) * .5;
        const px = x + r * .73 * side * push;
        const py = y - r * (back ? .95 * close : .2 + .86 * pulse);
        const a = side * .36 + .22 * drift * close;
        b.mark("paper", px, py, r * .22, r * .34 * push, a, back ? 0xf38868 : recover ? ink : bronze, .93, t);
        for (let j = -1; j <= 1; j += 2) {
          b.mark("spark", px + j * .21 * r, py, r * .45 * push, 2, a + 1.57, pearl, .84);
        }
        if (recover) b.mark("flame", px, py - r * .42, 12, 27 * pulse, a, ink, .85);
        spark(px, py - r * .4, 16 * (1 - t));
      }
      if (v > 2) ring(y, 1.45 - .4 * t, v === 3 ? 0xe75653 : ink);
      break;
    }
    case "forge":
    case "sever":
    case "purge": {
      if (family === "sever" && v === 3) return true;
      if (family === "sever" && v === 4) {
        // A conditional reprisal marks the attacker. Only the later
        // confirmed casualty may break, after battle damage resolves.
        for (const side of [-1,1])
          b.mark("curl", x + .56 * r * side, y, r * (.81 + .18 * push), .24 * r, side * 1.57, ink, .91, t);
        return true;
      }
      if (family === "sever" && v === 2) {
        const fall = ease(t * 5);
        const py = y - 1.2 * r * (1 - fall);
        b.mark("stroke", x, py, 1.44 * r, r * .21, 1.57, ink, .9 * (1 - t));
        b.mark("rift", x, y + .42 * r, r * fall, .31 * r, .09, ink, .8 * (1 - t), fall);
        spark(x, py, r * .64 * close);
        return true;
      }
      if (family === "forge" && v === 2) {
        for (const side of [-1,1]) {
          b.mark("jet", x + .54 * r * side, y - .41 * r * push, r * .26, r * .65 * pulse, .16 * side, ink, .98, t);
          b.mark("plate", x + .37 * r * side, y + .33 * r, r * .34, r * .48 * push, .14 * side, bronze, .89);
        }
      }
      // A narrow split, a rising edge or an alternating fan of cuts.
      const count = family === "forge" && v === 3 ? 5 : v === 1 || v === 4 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const u = t - i * .084;
        if (u < 0) continue;
        b.opacity = alpha * clamp(1.4 - u * 2);
        const a = family === "purge" ? -.2 + v * .2 : family === "forge" ? -1.23 + .22 * (i - 1) : -.53 - .35 * v;
        slash(a, (i - (count - 1) * .5) * r * .31, (ease(u * 3.8) - .88) * .72);
      }
      if (family === "purge") {
        b.mark("paper", x, y + .61 * r * t, .21 * r * close, .52 * r, drift * (.2 + 2.4 * t), ink, .94, t);
        if (v === 1) b.mark("mist", x, y - r * push, 1.06 * r, .87 * r, 0, 0x89ffbf, .73 * pulse);
      }
      break;
    }
    case "rally": {
      if (v === 0) {
        b.mark("rift", x, y + .57 * r, r * push, .22 * r, .08, bronze, .91, push);
        for (let i = 0; i < 4; i++)
          b.mark("stone", x + (i - 1.5) * .46 * r, y + r * .52, .28 * r, .36 * r * pulse, -.19, bronze, .88, noise(i));
      } else if (v === 2) {
        for (const side of [-1,1]) {
          const px = x + side * .71 * r, py = y + (.47 - 1.36 * push) * r;
          b.line(px, y + .57 * r, px, py, 2.73, bronze, .95);
          b.mark("paper", px + side * .18 * r, py + .27 * r, r * .237, r * .48 * push, side * -.11, ink, .89, t);
        }
      }
      for (let i = 0; i < n; i++) {
        const a = tau * i / n + 3 * t * drift;
        const px = x + radius * Math.cos(a) * .72;
        const py = y + r * (.48 + Math.sin(a) * .28 - 1.56 * ((t + i / n) % 1));
        if (v === 3) b.mark("jet", px, py, 12, 22, a * .11, ink, .9, t);
        else b.mark("shard", px, py, 14 + v * 3, 8, -1.57, ink, .9);
      }
      break;
    }
    case "spirit": {
      // Loose motes climb out of the grave. Reanimation's two lanterns
      // part to leave the centre clear for the returned creature.
      const count = v === 3 ? 2 : 1 + v;
      for (let i = 0; i < count; i++) {
        const side = (i - .5 * (count - 1)) * (v === 3 ? 1.57 : .79);
        const px = x + r * side * (.6 + .42 * push);
        const py = y + r * (.43 - 1.42 * push + .15 * Math.cos(i + t * 8));
        if (v === 0 || v === 3) b.mark("paper", px, py, .2 * r, .29 * r, .1 * side, ink, .94, t);
        b.mark("flame", px, py - .22 * r, r * .22, r * .49, .21 * side, ink, .94);
        b.mark("mist", px, py, r * .74, r * .68, 0, ink, .63);
        for (let j = 0; j < 5; j++) {
          const u = (t + j * .2) % 1;
          b.mark("petal", px + Math.sin(u * 12 + i) * .27 * r, py + r * u, 8, 3, i + u * 4, pearl, .8 * (1 - u));
        }
      }
      ring(y + r * .51, 1.3 - .24 * t);
      break;
    }
    case "portal": {
      const ground = y + .52 * r;
      if (v === 5) {
        for (let i = 0; i < 11; i++) {
          const angle = i * 2.41;
          const size = r * (.36 + .47 * noise(i));
          const px = x + Math.cos(angle) * r * (.25 + .78 * push);
          const py = ground - r * (.59 + .82 * Math.sin(angle) + .61 * t);
          b.mark("vapor", px, py, size, size * 1.17, angle, ink, .62, noise(i + 15));
        }
        break;
      }
      if (v === 1) b.mark("pool", x, ground, r * 1.65, r * .51, 0, ink, .97, push);
      else if (v === 2 || v === 0) b.mark("rift", x, ground, r * 1.44, r * .36, -.12, ink, 1, push);
      else ring(ground, 1.31);
      for (let i = 0; i < 6; i++) {
        const a = tau * i / 6 + 3 * t;
        const side = Math.cos(a);
        const px = x + radius * side;
        const py = ground + r * (.21 * Math.sin(a) - 1.56 * ((t + i / 6) % 1));
        if (v === 0) b.mark("jet", px, py, r * .22, r * .53, side * .37, ink, .94, t);
        if (v === 1) b.mark("spark", px, py, .18 * r, .064 * r, 1.31 + .61 * side, pearl, .91);
        if (v === 2) b.mark("stone", px, py, r * .22, r * .35, a, ink, .93, noise(i));
        if (v === 3) b.mark("curl", px, py, .64 * r, .17 * r, a, ink, .92, t);
        if (v === 4) {
          const knee = px + .24 * r * side;
          b.line(px, ground, knee, py + .22 * r, 3, ink, .86);
          b.line(knee, py + .22 * r, px, py, 1.7, pearl, .98);
        }
      }
      break;
    }
    case "armor":
    case "bulwark":
    case "decoy": {
      const stone = family === "bulwark" && (v === 1 || v === 4);
      if (family === "armor" && v === 2) {
        for (let i = 0; i < 7; i++) {
          const px = x + .24 * r * (i - 3);
          const start = y + r * .47;
          b.line(px, start, px + .14 * r, start - 1.26 * r * push, .078 * r, i % 2 ? 0xbecf6e : bronze, .88);
          b.line(px - .11 * r, y + .16 * r, px + .15 * r, y + .09 * r,
            1.84, pearl, .92 * push);
        }
        break;
      }
      if (family === "armor" && v === 3)
        b.mark("pool", x, y + .6 * r, r * 1.37 * push, r * .51, .07, ink, .95, t);
      if (family === "decoy" && v !== 0) {
        b.mark("mist", x, y + .4 * r, .83 * r, r * .29, 0, ink, .66 * pulse);
        for (const side of [-1, 1])
          b.mark("curl", x + .49 * r * side, y - .14 * r, .94 * r, .2 * r, 1.57 * side, ink, .86 * pulse, t);
        return true;
      }
      const shift = family === "decoy" ? (1 - push) * .9 * r * drift : 0;
      const count = family === "armor" ? 5 : v === 3 ? 7 : 3;
      for (let i = 0; i < count; i++) {
        const a = i / (count - 1) * 2 - 1;
        const u = ease(t * 3.8 - Math.abs(a) * .43);
        const px = x + shift + a * r * (.86 + .34 * (1 - u));
        const py = y + r * (.82 - .93 * u + .22 * Math.abs(a));
        const size = r * (.27 + .13 * u);
        if (stone) {
          let prevX = px, prevY = y + .6 * r;
          for (let j = 1; j <= 11; j++) {
            const p = u * j / 11;
            const nx = px + size * (.46 * Math.sin(6 * p + i) + a * (1 - p));
            const ny = y + r * (.6 - 1.74 * p);
            b.line(prevX, prevY, nx, ny, size * .32 * (1.15 - p), 0x804626, .94);
            b.line(prevX, prevY, nx, ny, 1.65, bronze, .96);
            if (j % 3 === 1) b.mark("leaf", nx + a * 6, ny, 11 * u, 5, -a * .77 - p, 0xcee983, .84);
            prevX = nx;
            prevY = ny;
          }
          b.mark("stone", px, y + .55 * r, size, size * .83, a * .45, ink, .91, noise(i));
          continue;
        }
        const plate = family === "decoy" || (family === "armor" && v === 4) ? "stone"
          : family === "armor" && v === 3 ? "glass" : "plate";
        b.mark(plate, px, py, size, size * (family === "bulwark" ? 1.77 : 1.23),
          a * (.32 - u * .14), ink, .91 * u, plate === "glass" ? push : noise(i));
        b.mark("spark", px, py - .72 * size, size * .7, 1.7, .18 * a, pearl, .73 * u);
        if (v >= 2) spark(px, py + size * .5, size * .62 * pulse);
      }
      if (family === "decoy" || v === 3) ring(y + .6 * r, 1.31, pearl);
      break;
    }
    case "recall":
    case "expel": {
      if (family === "expel" && v === 0) {
        // A short-lived replacement stays behind as the card returns.
        const py = y + .61 * r * t * t;
        const tilt = .17 + t * .64;
        b.mark("vapor", x, py, r * 1.12, .61 * r, tilt, 0xcac8bd, .61, .72 * t);
        for (let i = -2; i <= 2; i++) {
          const px = x + r * i * .117;
          b.mark("stroke", px, py, .77 * r, .19 * r, 1.57 + tilt, i % 2 ? 0x915024 : 0xc4813a, .94);
        }
        b.mark("ring", x + .54 * r * Math.sin(tilt), py - .49 * r * Math.cos(tilt), .36 * r, .147 * r, tilt, bronze, .88);
        return true;
      }
      if (family === "expel" && v === 4)
        b.mark("pool", x, y + .56 * r, 1.25 * r * (1 - .42 * t), .51 * r, 0, ink, .97, t);
      if (family === "expel" && v === 5)
        for (let i = 0; i < 7; i++)
          b.mark("vapor", x + r * Math.cos(i * 1.7) * push, y + .5 * r - t * r, .47 * r, .62 * r, i, 0xb98d5c, .62, noise(i));
      for (let i = 0; i < n + 3; i++) {
        const a = tau * (i / (n + 3) + t * .39 * drift);
        const d = r * (1.42 - .86 * push);
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d - r * .56 * t;
        const carry = family === "recall" ? v === 1 ? "glass" : v === 2 ? "leaf" : "paper"
          : v === 2 ? "jet" : v === 4 ? "spark" : "leaf";
        b.mark(carry, px, py, 6, 13, a, i % 2 ? ink : pearl, .92, t);
        b.mark("curl", px, py, r * .47, 8, a + drift * 1.57, ink, .71, t);
      }
      break;
    }
    case "smoke": {
      const cloud = [0xd6e8f3, 0xb4b5d7, 0xce734a, 0xa8f5ff][v];
      const count = Math.ceil((busy ? 8 : 22) * b.density);
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + t * .68;
        const d = r * (.42 + .92 * noise(i)) * push;
        const px = x + Math.cos(a) * d + drift * t * t * r * .52;
        const py = y + Math.sin(a) * d * (v === 3 ? .39 : .74) - r * .96 * t;
        const size = r * (.58 + .75 * t);
        b.mark("vapor", px, py, size * 1.27, size, a, cloud, .55, .78 * noise(i) + .15 * t);
        if (v === 2 || i % 3 === 0) b.mark("spark", px, py, v === 2 ? 5 : 11, 1.8, a, v === 2 ? bronze : pearl, .75);
      }
      if (v === 3) ring(y, 2.4, 0x72f6ff);
      break;
    }
    case "bind":
    case "lock":
    case "veto": {
      if (family !== "bind") {
        cancelScript(b, tech, x, y, r, t, ink, push, pulse);
        break;
      }
      const count = 3 + v % 3;
      // Carry the pull into the knot and let the loose ends overshoot.
      for (let i = 0; i < count; i++) {
        const a = (i / count - .42) * (v === 3 ? 1.86 : 1.2);
        const d = r * (1.19 - .48 * push + .13 * Math.sin(14 * t) * close);
        const py = y + r * .28 * (i - count / 2);
        b.mark("ring", x, py, d, d * (.22 + .4 * close), a, ink, .97);
        const tip = x + Math.cos(a) * d;
        b.mark("paper", tip, py + Math.sin(a) * d, .1 * r, .23 * r, a + drift * .36 * pulse, pearl, .91, t);
        if (v === 4 || v === 5) b.mark("shard", tip, py + .31 * r + Math.sin(a) * d, 8, 5, 1.57 + pulse, bronze, .86);
      }
      if (v === 2) b.mark("plate", x, y, r * .51 * push, .71 * r, -.11, bronze, .92 * pulse);
      break;
    }
    case "pit": {
      const teeth = v === 3 ? 10 : 6 + v;
      const h = y + r * .46;
      const shallow = v >= 4;
      b.mark("rift", x, h, r * (shallow ? .89 : 1.32), r * (shallow ? .23 : .57) * (1 - t * .77), .04, ink, .97, 1);
      if (v === 2) for (const s of [-1, 1]) {
        b.mark("vapor", x + s * .66 * r * (1 - push), h - .81 * r * push, .59 * r, .96 * r, s * .31, 0xefbc75, .89, t);
      }
      b.mark("mist", x, h, r * 1.4, r * .67, 0, ink, .54);
      for (let i = 0; i < teeth; i++) {
        const a = tau * i / teeth;
        const d = radius * (1.2 - (v === 3 ? .65 : .23) * pulse);
        const px = x + Math.cos(a) * d;
        const py = h + Math.sin(a) * d * .43;
        const rise = Math.sin(Math.PI * clamp(t * 1.42 - i * .015));
        b.mark(v === 3 ? "shard" : "stone", px, py - .28 * rise * r, r * .21, r * rise * (shallow ? .24 : .43 + .26 * noise(i)),
          .38 * Math.cos(a), i % 3 ? ink : bronze, .95);
        b.line(px, py, x + (px - x) * 1.48, h + (py - h) * 1.46, 2, bronze, .61);
      }
      if (!shallow) ring(h, 1.4 - .9 * t);
      break;
    }
    case "fuse": {
      if (v === 3) {
        for (let i = -2; i <= 2; i++) slash(-.61, r * .26 * i, (push - 1) * 1.6);
        break;
      }
      const count = v === 2 ? 15 : 11;
      const d = radius * (1.4 - t * .7);
      for (let i = 0; i < count; i++) {
        const a = tau * i / count;
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d - 1.5 * r * t * t;
        b.mark("jet", px, py, 16 * (1 - t), 34 * (1 - t), a + 1.57, i % 2 ? ink : bronze, .95, t);
        b.mark("spark", px, py, 15, 2, a, pearl, .93);
      }
      if (v === 1) b.mark("ring", x, y, d * 1.25, d * 1.25, 0, bronze, .91);
      spark(x, y, r * 1.18 * close);
      break;
    }
    case "tide": {
      if (v === 3) return true;
      b.mark("pool", x, y + r * .64, radius * 1.32, r * .42, .08, ink, .89, t);
      for (let i = -2; i <= 2; i++) {
        const size = r * push * (1 - .23 * Math.abs(i));
        b.mark(v === 1 ? "shard" : v === 2 ? "glass" : "curl", x + i * r * .4, y + r * .65 - size, size * .33,
          size, .24 * i, i % 2 ? ink : 0xb7faff, .86, t);
      }
      ring(y + .66 * r, 1.27);
      break;
    }
    case "mirror": {
      if (v === 3) {
        // Swallow the incoming path, then expose the far lip just as
        // the return path leaves for the attacker's health track.
        const size = r * (1.02 - .38 * push);
        b.mark("glass", x, y, .61 * size, .86 * size, .22, ink, .98, t * .82);
        for (let i = 0; i < 4; i++) {
          const py = y + (.57 - .32 * i - .64 * push) * r;
          b.mark("ring", x, py, .86 * size, .29 * size, -.17, i % 2 ? pearl : 0xb5bcff, .96);
        }
        spark(x, y - .33 * r, .96 * r * pulse);
        return true;
      }
      const count = v === 1 ? 6 : 2;
      for (let i = 0; i < count; i++) {
        const a = (i / count - .25) * tau + t * 1.14;
        const d = r * (.75 + close);
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * .64;
        b.mark("glass", px, py, r * .42, r * .74, a * .16, ink, .9, t);
        b.mark("stroke", px, py, r * .57, 9, -1.08, pearl, .89);
        spark(px, py - r * .29, 18 * pulse);
      }
      break;
    }
    default: return false;
  }
  if (motif === "shatter") spark(x, y, r * .87 * close);
  return true;
}
