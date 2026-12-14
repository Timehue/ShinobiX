import type { ChronicleBrush } from "./chronicle-particles";

export type FieldBounds = { x: number; y: number; width: number; height: number };
const white = 0xf3fcff;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function seed(i: number) {
  const n = 18474 * Math.sin(19.12 * i + .427);
  return n - Math.floor(n);
}

// Grow a stable trunk from cloud to ground. Each lateral leader starts
// exactly at a trunk vertex and dies out before it reaches the ground.
function leader(b: ChronicleBrush, x: number, y: number, dx: number, dy: number,
  id: number, progress: number, thickness: number, branch = false) {
  const steps = branch ? 9 : 28;
  let px = x, py = y;
  for (let i = 1; i <= steps && i <= progress * steps; i++) {
    const u = i / steps;
    const bend = Math.sin(Math.PI * u) * (.071 * Math.sin(14 * u + id) + .104 * (seed(id + i) - .5));
    const nx = x + dx * u + dy * bend;
    const ny = y + dy * u - dx * bend;
    const w = thickness * (1 - u * (branch ? .92 : .53));
    b.line(px, py, nx, ny, 8 * w, 0x574bff, .21);
    b.line(px, py, nx, ny, w * 2.6, 0x8eacff, .61);
    b.line(px, py, nx, ny, w, white, .98);
    if (!branch && i % 6 === 3) {
      const spread = dy * (.13 + .21 * seed(id - i));
      leader(b, nx, ny, i % 12 === 3 ? spread : -spread, dy * (.14 + seed(i) * .21),
        id + 113 * i, (progress - u) * 3.6, w * .48, true);
    }
    px = nx;
    py = ny;
  }
}

function storm(b: ChronicleBrush, box: FieldBounds, ms: number, hits: Hit[]) {
  const { width: w, height: h } = box;
  const unit = Math.min(w, h * 1.9);
  for (let i = 0; i < 3; i++) {
    const age = ms - [0, 176, 405][i];
    if (age < -160 || age > 700) continue;
    const hit = hits.find(p => fieldContactAt("Lightning", (p.x - box.x) / w, 0) === [0, 176, 405][i]);
    const x = hit?.x ?? box.x + w * [.46, .22, .79][i];
    const y = hit ? hit.y + hit.height * .31 : box.y + h * [.86, .62, .77][i];
    const top = box.y + .04 * h;
    const offset = unit * [.108, -.08, -.139][i];
    const reach = clamp(1 + age / 160);
    const power = Math.exp(-Math.max(0, age) / 204);
    b.opacity = reach * power;
    b.mark("mist", x + offset, top + .09 * h, unit * .32, h * .3, 0, 0x6965ff, .64);
    leader(b, x + offset, top, -offset, y - top, 310 * i, reach, Math.max(2, unit * (i ? .004 : .006)));
    if (age < 0) continue;
    b.mark("mist", x, y, unit * .26, unit * .14, 0, 0x7153ff, .94);
    b.mark("star", x, y, unit * .26, unit * .08, 0, white, power);
    const radius = unit * (.022 + .21 * (1 - Math.exp(-age / 179)));
    b.mark("rift", x, y, radius * 1.29, radius * .29, .22 * (i - 1), 0xa9caff, .84, clamp(age / 143));
    for (let k = 0; k < 34 * b.density; k++) {
      const v = age / 600;
      const dx = (seed(k) - .5) * .51 * v;
      const dy = (.3 * v - .32 * seed(k + 80)) * v;
      b.mark("spark", x + dx * unit, y + dy * unit, 8, 1.7, Math.atan2(dy, dx), white, .87);
    }
  }
}

// A narrow shear follows each cleared row. Its footprint comes from the
// actual losses so the surviving Monster row does not appear to be hit.
function shear(b: ChronicleBrush, hits: Hit[], ink: number, ms: number) {
  for (const side of ["p1", "p2"]) {
    const row = hits.filter(p => p.side === side);
    if (!row.length) continue;
    const dir = side === "p1" ? 1 : -1;
    const left = Math.min(...row.map(p => p.x - p.width * .85));
    const right = Math.max(...row.map(p => p.x + p.width * .85));
    const y = row.reduce((sum, p) => sum + p.y, 0) / row.length;
    const h = row[0].height;
    for (let j = 0; j < 4; j++) {
      const f = (ms + 290 - j * 86) / 780;
      if (f <= 0 || f >= 1) continue;
      b.opacity = clamp(f * 4) * clamp((1 - f) * 2.6);
      let px = 0, py = 0;
      for (let i = 0; i <= 38; i++) {
        const q = i / 38;
        const u = clamp(f * 1.73 - (1 - q) * .89);
        const a = 9 * u - f * 7 + j * 1.9;
        const x = left + (right - left) * (dir > 0 ? u : 1 - u);
        const ny = y + h * (.38 * Math.sin(a) + .15 * Math.cos(a * 2.4) + .07 * (j - 1.5));
        if (i && u > 0 && x !== px) {
          b.line(px, py, x, ny, 4 * q, ink, .64);
          b.line(px, py, x, ny, .95 * q, white, .83);
          if (i % 5 === 0) b.mark("leaf", x, ny + Math.sin(a) * h * .25, 7 * q, 2.8 * q, a + q, ink, .91);
        }
        px = x;
        py = ny;
      }
    }
  }
}

// Coordinates are proportions of the visible mat. The shader front, the
// local response and the receiver's pose all use the same arrival time.
export function fieldContactAt(element: string | undefined, x: number, y: number) {
  const side = Math.abs(x - .5) * 2;
  switch (element) {
    case "Water": return clamp((.93 - y) / .79 - .276) * 1068;
    case "Wind": return clamp(.76 * x + .14 * y - .11) * 635;
    case "Fire": return side * 205;
    case "Earth": return side * 337;
    case "Lightning": return x < .39 ? 176 : x > .65 ? 405 : 0;
    default: return 0;
  }
}

function surface(b: ChronicleBrush, box: FieldBounds, hits: Hit[], element: string, ink: number, ms: number) {
  if (ms <= 0) return;
  for (const p of hits) {
    const x = p.x, y = p.y + p.height * .34;
    const delay = fieldContactAt(element, (x - box.x) / box.width, (y - box.y) / box.height);
    const u = clamp((ms - delay) / 680);
    if (u <= 0 || u >= 1) continue;
    const r = Math.min(83, p.width);
    const lean = seed(p.x) - .5;
    const lift = Math.sin(Math.PI * u);
    b.opacity = Math.min(1, u * 9) * (1 - u) * .97;
    if (element === "Water") {
      const d = r * (.39 + u * 1.35);
      b.mark("pool", x, y, d, d * .29, .06 * lean, 0x32b5fd, .93, u);
      for (const sign of [-1,1]) {
        const tip = x + sign * d * .52;
        b.mark("curl", tip, y - .24 * lift * r, r * .37, r * .088, sign * .76, white, .88, u);
        for (let k = 0; k < 3; k++) {
          const height = (.21 + .47 * seed(k + x)) * lift;
          b.mark("spark", tip + sign * .12 * k * d, y - r * height, .08 * r, 1.6,
            sign * (2.34 - u * 1.52), k ? ink : white, .92);
        }
      }
    } else if (element === "Wind") {
      const a = 9.1 * u + x * .043;
      b.mark("curl", x + .41 * u * r, y - u * r * .99, 1.14 * r, .23 * r, -.21, ink, .74, u);
      for (let i = 0; i < 8; i++) {
        const q = a - i * .48;
        b.mark(i && i !== 4 ? "stroke" : "leaf", x + Math.cos(q) * r, y + Math.sin(q) * r * .36 - r * u * 1.32,
          .28 * r, .066 * r, q + 1.57, i ? ink : white, 1 - i / 9);
      }
    } else if (element === "Lightning") {
      b.mark("mist", x, y, .98 * r, .36 * r, 0, ink, .71);
      for (const sign of [-1,1]) {
        let px = x, py = y;
        for (let i = 1; i < 6; i++) {
          const nx = x + sign * r * i * .192, ny = y + .32 * r * (seed(x + sign * i) - .5);
          b.line(px, py, nx, ny, (6 - i) * .58, i < 3 ? white : ink, clamp(2 - u * 4.9));
          px = nx;
          py = ny;
        }
      }
    } else if (element === "Earth" || element === "Fire") {
      const hot = element === "Fire";
      b.mark("rift", x, y, 1.22 * r, .26 * r, lean * .32, hot ? 0xff4a08 : ink, 1, clamp(u * 3.4));
      for (let k = 0; k < 4; k++) {
        const side = k % 2 ? 1 : -1;
        const kick = seed(x + k);
        const px = x + side * r * (.31 + .37 * kick + .16 * u);
        const size = r * (.064 + kick * .089);
        const py = y - r * lift * (hot ? .5 : .31) * kick;
        if (hot) b.mark("jet", px, py - size, size * 1.31, size * 2.37, side * .34, ink, .9, u);
        else b.mark("stone", px, py, size, size * .8, side * 4 * u, ink, .98, kick);
        b.mark("mist", px, y, size * 2.41, size * .94, 0, hot ? 0xff6722 : ink, .47);
      }
    }
  }
}

function upheaval(b: ChronicleBrush, box: FieldBounds, fire: boolean, t: number, ink: number) {
  const { x, y, width: w, height: h } = box;
  const unit = Math.min(h * 1.74, w);
  const n = Math.floor(16 + 12 * b.density);
  for (let i = 0; i < n; i++) {
    const phase = i / n;
    // A flame races along the fault. Stone rises in a slower ridge.
    const age = clamp((t - Math.abs(.5 - phase) * (fire ? .32 : .49)) * (fire ? 1.48 : 1.36));
    const rise = Math.sin(Math.PI * Math.sqrt(age));
    if (rise < .01) continue;
    const px = x + w * (.066 + phase * .89 + (seed(i + 75) - .5) * .052);
    const py = y + h * (i % 2 ? .81 : .32) + .21 * h * (seed(i) - .5);
    const size = unit * (.027 + .042 * seed(i + 13));
    const lean = phase - .5;
    b.opacity = rise;
    const step = size * (.6 + rise);
    const top = py - step * rise;
    const tilt = lean * .64 + .64 * (seed(i + 413) - .5);
    b.mark("mist", px, py, size * 2.2, size * (fire ? 1.1 : .61), 0, ink, .47);
    b.mark("stone", px, py - .39 * rise * step, size * .86, step * .66 * rise, tilt, fire ? 0xbe4116 : ink, .92, seed(i));
    if (!fire) {
      b.mark("vapor", px + tilt * 24, py - .16 * size, size * 1.48, size * .69, tilt, ink, .61, seed(i + 13));
      b.mark("stone", px + size * .57, py, size * .59, size * .31, -.5 * tilt, 0xd8a56d, .86, seed(i + 7));
    }
    if (fire) {
      b.mark("jet", px + .3 * size * Math.sin(t * 12 + i), top, size * .94, rise * size * 1.68, tilt, 0xff5d1a, .96, age);
      b.mark("flame", px, top + size * .2, size * .35, size * .75 * rise, tilt, 0xffdb6f, .9);
    }
    let a = px, c = py;
    for (let j = 1; j <= 4; j++) {
      const nx = a + (seed(i + j) - .45 + lean) * size * .58;
      const ny = c + size * (seed(11 * i - j) - .3) * .38;
      b.line(a, c, nx, ny, (5 - j) * .57, j === 1 ? white : ink, .88);
      a = nx;
      c = ny;
    }
  }
}

// Centre the timing on the confirmed change of field. The motion reads
// across the playmat without covering the hands or the health tracks.
export function drawField(b: ChronicleBrush, box: FieldBounds, element: string, ink: number, ms: number, targets: Hit[] = []) {
  const { x, y, width: w, height: h } = box;
  const hits = targets.filter(p => p.row === "monster" || p.row === "backrow");
  if (element === "Lightning") {
    storm(b, box, ms, hits);
    surface(b, box, hits, element, ink, ms);
    return;
  }
  if (element === "Wind" && hits.length && hits.every(p => p.row === "backrow" && p.motif === "shatter")) {
    return shear(b, hits, ink, ms);
  }
  surface(b, box, hits, element, ink, ms);
  const t = clamp((ms + 295) / 1420);
  const unit = Math.min(w, h * 1.9);
  const fade = Math.sin(t * Math.PI);
  if (!fade) return;
  if (element === "Water" || element === "Wind") {
    // Carry a coherent crest across the board. Spray and leaves inherit
    // the tangent along each front, then peel off at different speeds.
    const water = element === "Water";
    const steps = hits.length > 4 || b.density < .6 ? 30 : 54;
    if (water) {
      b.opacity = fade;
      b.mark("surf", x + w * .5, y + h * .5, w * .5, h * .5, 0, 0x147bd8, .81, t * 1.33);
    }
    for (let row = 0; row < (water ? 1 : 3); row++) {
      const time = t * 1.33 - row * .165;
      if (time <= 0 || time >= 1) continue;
      const age = Math.sin(time * Math.PI);
      b.opacity = age * fade;
      let px = 0, py = 0;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const phase = u * 13 - time * 8 + row * 2;
        const swell = .052 * Math.sin(phase) + .029 * Math.sin(phase * 2.6);
        const nx = x + w * (water ? .02 + .96 * u : time * 1.55 - .56 + .6 * u);
        const ny = y + h * (water ? .89 - .79 * time + swell + .08 * Math.sin(u * Math.PI)
          : .24 + row * .245 + .106 * Math.sin(phase * .72) - .18 * (u - .5));
        const a = Math.sin(u * Math.PI);
        if (i && nx > x && nx < x + w) {
          const width = unit * .04 * a;
          if (water) {
            // Flecks peel off the leading edge at uneven intervals.
            const kick = 9 + 13 * seed(i + 7);
            b.mark("vapor", nx, ny + width * .24, kick * 1.35, kick, phase * .41, 0x81d6ff, .23);
            b.mark("mist", nx, ny, 2 * kick, .64 * kick, -.15, white, .14);
          } else {
            b.line(px, py + width * .59, nx, ny + width * .59, width * 1.6, ink, .22);
            b.line(px, py, nx, ny, width * .22, ink, .64);
            b.line(px, py, nx, ny, 1.1 * a, white, .83);
          }
          const life = (seed(i * 2 + row) + time * 3) % 1;
          const size = Math.sin(life * Math.PI) * a;
          const rise = h * (water ? .076 : .105) * size * (water ? 1 : Math.sin(phase));
          b.mark(water ? "spark" : "leaf", nx - unit * .032 * life, ny - rise,
            size * (water ? 4 : 11), size * 2.2, water ? -1.2 : phase, i % 3 ? white : ink, .9);
        }
        px = nx;
        py = ny;
      }
    }
    return;
  }
  if (element === "Fire" || element === "Earth") upheaval(b, box, element === "Fire", t, ink);
  for (let i = 0; i < 96 * b.density; i++) {
    const s = seed(i), d = seed(i + 213);
    const phase = t * 8 + 17 * s;
    const u = clamp((t - .25 * d) / .75);
    const glow = Math.sin(u * Math.PI);
    const px = x + (.05 + .9 * s) * w;
    b.opacity = glow * fade;
    if (element === "Fire") {
      const py = y + h * (.93 - u * (.22 + .78 * seed(i + 67)));
      const size = unit * (.009 + .017 * d);
      const sway = Math.sin(phase) * size;
      b.mark("mist", px + sway, py, size * 2.2, size * 4, sway * .016, 0xff4212, .28);
      b.mark("leaf", px + sway, py, size, size * .29, -1.57 + .44 * Math.cos(phase), i % 3 ? ink : 0xffca57, .9);
    } else if (element === "Earth") {
      const py = y + h * (.68 + .24 * seed(i + 80) - 1.95 * d * u * (1 - u));
      const size = unit * (.004 + .022 * seed(i + 14));
      b.mark("stone", px, py, size, .69 * size, phase, ink, .83, seed(i + 7));
      b.mark("mist", px, y + h * .85, size * 5, size * 2, 0, ink, .13);
    }
  }
}

type Hit = FieldBounds & { row: string; side?: string; motif?: string };
export function cleaveRows(b: ChronicleBrush, targets: Hit[], ms: number, ink: number) {
  for (const side of ["p1", "p2"]) {
    const hits = targets.filter(p => p.side === side && p.row === "monster" && p.motif === "shatter");
    if (!hits.length) continue;
    const left = Math.min(...hits.map(p => p.x - p.width * 1.24));
    const right = Math.max(...hits.map(p => p.x + p.width * 1.24));
    const dir = side === "p1" ? 1 : -1;
    const y = hits.reduce((sum, p) => sum + p.y - p.height * .18, 0) / hits.length;
    const size = Math.min(130, hits[0].height);
    // Sparse flecks keep travelling past the tip after the bright
    // blade has left. They never retrigger a broken card or its sound.
    if (ms > 38 && ms < 636) {
      for (let j = 0; j < 18 * b.density; j++) {
        const a = seed(j + 313);
        const t = clamp((ms - 38 - a * 123) / 475);
        const along = dir === 1 ? a : 1 - a;
        const px = left + (right - left) * along + dir * size * t * (.21 + seed(j) * .41);
        const py = y + size * (.36 - .63 * a - .21 * Math.sin(a * Math.PI) + t * (t * .67 - seed(j + 5) * .45));
        b.opacity = Math.sin(t * Math.PI) * .84;
        b.mark("spark", px, py, 2 + (1 - t) * 8, 1.24, dir * (t - .34), j % 3 ? ink : 0xffdb9a, .96);
      }
    }
    const head = clamp((ms + 138) / 208);
    const tail = clamp((ms - 55) / 366);
    if (head <= tail) continue;
    b.opacity = 1 - tail;
    let px = 0, py = 0;
    for (let i = 0; i <= 40; i++) {
      const u = tail + i / 40 * (head - tail);
      const nx = left + (right - left) * (dir === 1 ? u : 1 - u);
      const ny = y + size * (.36 - .63 * u - .21 * Math.sin(u * Math.PI));
      const w = size * .21 * Math.sin(Math.PI * u) * (1 - tail);
      if (i) {
        b.line(px, py, nx, ny, w * 2.2, 0xf62216, .24);
        b.line(px, py, nx, ny, w * .62, ink, .75);
        b.line(px, py, nx, ny, 1.2 + w * .17, 0xfff8d9, .98);
      }
      px = nx;
      py = ny;
    }
    b.mark("star", px, py, 72, 37, -.24 * dir, white, .92);
  }
}
