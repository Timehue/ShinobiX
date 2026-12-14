import type { ChronicleBrush } from "./chronicle-particles";

// Time from the hit to the first open seam, in seconds. The incoming spell
// has its own colour and point of contact. The broken body owns everything
// after that, even if several elements are lost in the same action.
const styles = {
  Fire:      { element: "Fire",      split: .168, rim: 0xff6322, light: 0xffdd7c, tint: [1, .30, .055] },
  Water:     { element: "Water",     split: .224, rim: 0x29bdff, light: 0xd4ffff, tint: [.27, .81, 1] },
  Lightning: { element: "Lightning", split: .136, rim: 0x9366ff, light: 0xe6e0ff, tint: [.57, .45, 1] },
  Earth:     { element: "Earth",     split: .196, rim: 0xc88a48, light: 0xffda86, tint: [.72, .49, .23] },
  Wind:      { element: "Wind",      split: .156, rim: 0x38daa5, light: 0xceffed, tint: [.23, .94, .71] },
  Neutral:   { element: "Neutral",   split: .128, rim: 0xe59561, light: 0xffebba, tint: [1, .7, .43] },
} as const;

export const SHARD_FLIGHT_SECONDS = .82;
export const MAX_SHATTER_MS = Math.ceil(1000 * (SHARD_FLIGHT_SECONDS + Math.max(...Object.values(styles).map(s => s.split))));

export function shatterStyle(element?: string) {
  return element && Object.hasOwn(styles, element) ? styles[element as keyof typeof styles] : styles.Neutral;
}
export type ShatterStyle = ReturnType<typeof shatterStyle>;
export type Shard = { x: number; y: number; a: number; wet?: number };
type Pen = Pick<ChronicleBrush, "line" | "mark">;
const unit = (t: number) => Math.min(1, Math.max(0, t));
const fade = (t: number, from: number, to: number) => 1 - unit((t - from) / (to - from));

// Generate fracture sites on the painted silhouette. Four candidates per
// site keep thin tails and outstretched wings in play without regular rows.
// Use a stable generator supplied by the rig so a replay has the same cut.
export const MASK_SIZE = 48;
export function fractureSites(w: number, h: number, count: number, rnd: () => number, mask?: Uint16Array) {
  const sites: [number, number][] = [];
  const ink = mask && mask.length >= count ? mask : undefined;
  for (let i = 0; i < count; i++) {
    let best = -1, x = 0, y = 0;
    for (let j = 0; j < 4; j++) {
      const index = ink?.[Math.floor(rnd() * ink.length)];
      const sx = w * (index === undefined ? rnd() : ((index % MASK_SIZE) + .5) / MASK_SIZE);
      const sy = h * (index === undefined ? rnd() : (Math.floor(index / MASK_SIZE) + .5) / MASK_SIZE);
      let distance = Infinity;
      for (const [ax, ay] of sites) {
        distance = Math.min(distance, (ax - sx) ** 2 + (ay - sy) ** 2);
        if (distance <= best) break;
      }
      if (distance > best) { best = distance; x = sx; y = sy; }
    }
    if (best === 0 && ink) {
      // A thin silhouette can exhaust the random candidates. Never
      // emit a duplicate site, which would own no triangles at all.
      for (const index of ink) {
        x = w * ((index % MASK_SIZE) + .5) / MASK_SIZE;
        y = h * (Math.floor(index / MASK_SIZE) + .5) / MASK_SIZE;
        if (!sites.some(site => site[0] === x && site[1] === y)) break;
      }
    }
    sites.push([x, y]);
  }
  return sites;
}

// Share the flight model between the rig and the flat-card fallback. The
// painted facets stay rigid. Units are lengths of the figure, so the same
// impact reads on a phone and on the largest battlefield.
export function shardFlight(
  style: ShatterStyle, seconds: number, u: number, v: number,
  random: ArrayLike<number>, strength: number, side: number,
) {
  const t = Math.max(0, seconds - .038 * random[3]);
  const moving = 1 - Math.exp(-5.6 * t);
  const distance = Math.hypot(u, v);
  const angle = Math.atan2(v, u) + (random[0] - .5) * .86;
  const radius = (.16 + .26 * distance + .345 * random[1]) * strength * moving;
  const vx = Math.cos(angle) * radius, vy = Math.sin(angle) * radius;
  const lift = .44 + random[0] * .66;
  const spin = (random[2] - .5) * 9.6 * t;
  let tilt = (.96 + 6.7 * random[1]) * t;
  let x = vx + side * moving * .085;
  let y = vy * .72 + t * (1.78 * t - lift);
  let wet = 0;
  let a = fade(t, .20 + random[3] * .13, .55 + random[3] * .19);
  switch (style.element) {
    case "Fire":
      // The initial burst is radial. Hot edges catch the updraft later.
      x += Math.sin(12 * t + random[3] * 9) * t * t * .31;
      y = vy * .78 - t * (.18 + .44 * random[0] + .83 * t);
      break;
    case "Water": {
      // The first downward crossing pulls a shard flat into the pool.
      // Derive the spray from penetration, without keeping frame history.
      const surface = Math.max(.01, .45 - v + .052 * random[3]);
      y = vy * .67 + t * (3.86 * t - .32 - lift);
      const depth = Math.max(0, y - surface);
      wet = unit(depth * 8) * fade(depth, .146, .52);
      y = Math.min(y, surface);
      tilt += (Math.PI / 2 - tilt) * unit(depth * 7);
      a *= fade(depth, 0, .19);
      break;
    }
    case "Lightning": {
      const surge = 1 + .51 * Math.exp(-7 * t);
      x *= surge;
      y = vy * surge + t * (1.16 * t - .66 * lift);
      a *= fade(t, .245, .56 + .079 * random[3]);
      break;
    }
    case "Earth": {
      // Lose most of the energy on contact with the board. Each stone
      // has its own fall time, then one short bounce and a dusty slide.
      const floor = Math.max(.006, .42 - v + .09 * random[1]);
      const speed = .62 * lift - Math.sin(angle) * .39;
      const hit = (speed + Math.sqrt(speed * speed + 14 * Math.max(0, floor))) / 7;
      const bounce = Math.max(0, t - hit);
      x = vx * .76 + (.075 + bounce * .19) * Math.sign(vx) * moving;
      y = t < hit ? t * (3.5 * t - speed) : floor + Math.min(0, bounce * (5.1 * bounce - .81));
      a = fade(t, Math.min(.69, hit + .045), Math.min(.755, hit + .29));
      break;
    }
    case "Wind": {
      // A short pressure burst opens the cracks before the orbit pulls
      // the broken pieces into a rising helix.
      const turn = side * t * t * (4.1 + 3.4 * random[2]);
      const rx = u + vx, ry = v + vy;
      x = Math.cos(turn) * rx - Math.sin(turn) * ry - u + side * t * .37;
      y = (Math.sin(turn) * rx + Math.cos(turn) * ry - v) * .67 - t * .61;
      break;
    }
  }
  return { x, y, spin, tilt, a, wet };
}

// These marks ride the actual moving centres. A whole ten-Monster clear
// fits in one shared particle batch. No extra contexts or extra timers.
export function drawShardLight(
  pen: Pen, style: ShatterStyle, t: number, cx: number, cy: number,
  h: number, pieces: readonly Shard[], side: number,
) {
  if (!pieces.length || t < 0 || t > SHARD_FLIGHT_SECONDS || !h) return;
  const { element, rim, light } = style;
  const k = unit(t * 24) * fade(t, .27, .72);
  const px = Math.max(.9, h / 106);
  const seed = (i: number) => .5 + .5 * Math.sin(i * 23.19 + side * 6.7);
  const piece = (i: number) => pieces[(i * 13 + 5) % pieces.length];
  if (element === "Lightning") {
    // Re-strike between charged fragments. Preserve a jagged path over
    // several frames, then let its shorter branches discharge on their own.
    const pulse = Math.floor(t * 13);
    const power = fade(t, .21, .53) * (.83 + .17 * Math.sin(t * 51));
    const bolt = (x: number, y: number, end: Shard, n: number, width: number, strength: number) => {
      const dx = end.x - x, dy = end.y - y;
      let ax = x, ay = y;
      for (let j = 1; j <= n; j++) {
        const b = j === n ? 0 : (seed(j + pulse * 3 + width) - .5) * .235;
        const bx = x + dx * j / n - dy * b, by = y + dy * j / n + dx * b;
        const size = px * width * (1.2 - j / n * .5);
        pen.line(ax, ay, bx, by, size * 3.4, rim, strength * .64);
        pen.line(ax, ay, bx, by, size, light, strength);
        ax = bx;
        ay = by;
      }
    };
    for (let i = 0; i < 4; i++) {
      const tip = piece(3 * i + pulse);
      bolt(cx, cy, tip, 7, 1.5 + i * .095, power * tip.a);
      bolt(tip.x, tip.y, piece(3 * i + pulse + 1), 4, 1.06, power * tip.a * .68);
      pen.mark("star", tip.x, tip.y, .105 * h, .105 * h, .45, light, power * tip.a);
    }
    pen.mark("mist", cx, cy, .27 * h, .27 * h, 0, rim, power * .66);
  } else if (element === "Wind") {
    for (let i = 0; i < 3; i++) {
      const span = (.39 + .16 * i + .16 * t) * h;
      const cyWind = cy + (.29 - .27 * i - t * .65) * h;
      pen.mark("curl", cx + side * t * h * .27, cyWind, span * 1.07, span * .28, side * (.24 - t), rim, k * .46, unit(t * 1.22));
      let x = 0, y = 0;
      for (let j = 0; j <= 13; j++) {
        const phase = side * (t * 11 - j * .215) + 2.1 * i;
        const bx = cx + side * t * h * .27 + Math.cos(phase) * span;
        const by = cyWind + Math.sin(phase) * span * .39 - j * .004 * h;
        const w = Math.sin(Math.PI * j / 14) * px;
        if (j) {
          pen.line(x, y, bx, by, 4.4 * w, rim, k * .72);
          pen.line(x, y, bx, by, 1.55 * w, light, k * .97);
        }
        x = bx;
        y = by;
      }
    }
    for (let i = 0; i < 14; i++) {
      const p = piece(i);
      pen.mark("leaf", p.x, p.y, 4.8 * px, 1.8 * px, side * t * 12 + i, i % 3 ? rim : light, k * p.a);
    }
  } else if (element === "Fire") {
    for (let i = 0; i < 18; i++) {
      const p = piece(i);
      const a = p.a * k;
      const f = (.059 + .052 * seed(i) + .019 * Math.sin(i + t * 27)) * h;
      const tilt = Math.sin(16 * t + 4 * i) * .32;
      pen.mark("mist", p.x, p.y, f * 1.5, f * 1.7, 0, 0xff3306, a * .52);
      pen.mark("jet", p.x, p.y - f * .47, f * .84, f * 1.53, tilt, rim, a * .95, unit(t * 1.18));
      pen.mark("flame", p.x, p.y - f * .18, f * .35, f * .72, tilt, light, a);
      const x = p.x + Math.sin(i + t * 8) * .08 * h, y = p.y - (.05 + t * .35) * h;
      pen.mark("spark", x, y, px * (2 + seed(i) * 3), px, 1.5 + tilt, light, k * .93);
    }
  } else if (element === "Water") {
    const pool = unit((t - .19) / .54);
    pen.mark("pool", cx, cy + .43 * h, pool * .88 * h, pool * .19 * h, 0, rim, .95 * (1 - pool), pool);
    for (let i = 0; i < 20; i++) {
      const p = piece(i);
      const a = k * p.a, f = (3 + seed(i) * 5) * px;
      const dir = Math.atan2(p.y - cy + (t * t * 2 - .14) * h, p.x - cx);
      pen.mark("shard", p.x, p.y, f * 1.55, f * 1.08, dir + i, rim, a);
      pen.mark("spark", p.x, p.y, f, px, dir + i, light, a);
      const x = p.x + (seed(i + 2) - .5) * h * t, y = p.y + (1.9 * t - .86) * h * t;
      pen.mark("mist", x, y, 3.8 * px, 6.4 * px, dir + Math.PI / 2, rim, a);
      pen.mark("spark", x, y, 3.1 * px, 1.32 * px, dir, light, a);
      if (i % 2) pen.line(p.x, p.y, x, y, px * 1.12, rim, a * .69);
      if (p.wet && i % 3 === 0) {
        const lift = f * p.wet * 1.75;
        pen.mark("ring", p.x, p.y, 2.4 * f, .56 * f, 0, light, .82 * p.wet);
        for (const sign of [-1, 1]) {
          pen.mark("spark", p.x + sign * lift, p.y - lift, f * 1.1, px * 1.4, -sign * 1.03, light, p.wet);
        }
      }
    }
  } else if (element === "Earth") {
    for (let i = 0; i < 15; i++) {
      const p = piece(i);
      const size = px * (3.7 + 4.7 * seed(i));
      const floor = cy + .46 * h;
      const dust = unit((t - .16 - seed(i) * .24) * 8) * fade(t, .51, .8);
      pen.mark("vapor", p.x, floor - .06 * h, (.13 + t * .13) * h, .127 * h, 0, rim, dust * .68, seed(i));
      pen.mark("stone", p.x, p.y, size, size * .74, i + 5 * t, rim, p.a * k, seed(i));
      pen.mark("shard", p.x, p.y - size * .33, size, px * 1.3, i + 5 * t, light, k * .77);
    }
  }
}
