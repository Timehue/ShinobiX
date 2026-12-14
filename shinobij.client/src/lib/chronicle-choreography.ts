import { chronicleElement, chronicleTechnique } from "./chronicle-techniques";
import { signatureImpact, telegraph, traceTechnique } from "./chronicle-signatures";
import { cleaveRows, drawField, type FieldBounds } from "./chronicle-field-fx";
import type { ChronicleBrush } from "./chronicle-particles";
import type { ChronicleGesture } from "./chronicle-effects";
import type { ChronicleBeat, ChronicleEffectTarget, chronicleBeatTiming } from "./chronicle-presentation";

type Point = { x: number; y: number };
type Target = Point & ChronicleEffectTarget & { width: number; height: number };
export type ChronicleFrame = {
  source?: Point;
  intercepted?: Point;
  field?: FieldBounds;
  ground?: Array<FieldBounds & { row: string }>;
  targets: Target[];
  portrait?: Point & { radius: number; direction: number; destination: Point };
};
type Timing = ReturnType<typeof chronicleBeatTiming>;
const tau = 2 * Math.PI;
const white = 0xfff7de;
const gold = 0xffcc66;
const clamp = (n: number) => Math.min(1, Math.max(n, 0));
const ease = (n: number) => 1 - (1 - clamp(n)) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// Stateless samples keep the same particles when frames drop or the mat rotates.
function sample(i: number) {
  const n = Math.sin(i * 74.73 + 5.21) * 14732.2;
  return n - Math.floor(n);
}

const signatures: Readonly<Record<string, string>> = {
  "legacy-first-flame": "sunburst",
  "legacy-gate-opener": "gates",
  "legacy-hundred-storms": "firestorm",
  "legacy-duel-sovereign": "crown",
  "legacy-silent-empire": "eclipse",
  "legacy-last-bastion": "rampart",
  "legacy-founders-shadow": "afterimage",
  "legacy-world-awakener": "tides",
  "legacy-horizons-end": "horizon",
  "legacy-deathless-ember": "rekindle",
  "story-story-ai-stormveil-village-100": "thunderhead",
  "story-story-ai-ashen-leaf-village-100": "wings",
  "story-story-ai-frostfang-village-100": "glacier",
  "story-story-ai-moonshadow-village-100": "crescent",
  "summon-cinderhorn-qilin": "Fire",
  "summon-rimetide-leviathan": "tides",
  "summon-ironroot-tortoise": "rampart",
  "summon-galewing-tengu": "wings",
  "summon-stormcrown-raiju": "crown",
  "tc-125": "wings", "tc-132": "tides", "tc-133": "wings", "tc-149": "wings", "tc-127": "glacier", "tc-126": "eclipse",
  "tc-122": "thunderhead", "tc-136": "glacier", "tc-145": "glacier", "tc-142": "sunburst",
  "tc-123": "tides", "tc-144": "crescent", "tc-135": "eclipse",
  "legacy-frostbound-shield": "glacier", "legacy-ashen-will": "rekindle",
  "legacy-moonlit-oath": "crescent", "legacy-gatebreaker": "gates",
  "legacy-thousand-cuts": "horizon", "legacy-void-whisper": "eclipse",
  "chronicle-five-seal-denial": "fiveSeals",
  "chronicle-guardians-reversal": "shield",
  "chronicle-returning-cylinder-seal": "mirror",
  "chronicle-executioners-mandate": "cleave",
  "chronicle-torrential-tag-field": "deluge",
  "chronicle-reanimation-jutsu": "spirit",
  "chronicle-thunder-cage": "cage",
  "chronicle-field-lightning-storm": "cage",
  "chronicle-heavenfall-verdict": "cage",
} as const;

const elements: Record<string, number> = {
  Fire: 0xff6326, Lightning: 0xa793ff, Earth: 0xf4ae48, Wind: 0x6cf7cc, Water: 0x43bcff,
};
const colors: Record<NonNullable<ChronicleGesture>, number> = {
  draw: gold, heal: 0x49ffaf, empower: 0xffb63b, break: 0xff5443, sweep: 0xff7061,
  field: 0x73cfff, smoke: 0xbeaeff, reflect: 0xff639f, redirect: 0x73ddff, stance: gold,
  weaken: 0xd381ff, bind: 0xff729b, return: 0x6eefff, recover: 0xa6eeff, revive: 0x73f5da,
  counter: 0xc281ff, summon: gold, split: 0x7bb8ff,
};

export function chronicleProfile(card: { id: string; rarity?: string; element?: string; effect?: { kind: string; boostElement?: string } }, gesture?: ChronicleGesture) {
  const element = chronicleElement(card) ?? "";
  const special = signatures[card.id];
  const premium = card.rarity === "mythic" || card.rarity === "legendary";
  const defense = card.effect?.kind === "modifyDefenseUntilEndTurn" || card.effect?.kind === "battleShieldEquip";
  const action = special ?? (defense ? "shield" : card.effect?.kind === "destroyActiveField" ? "purge" : gesture ?? element);
  const ink = action === "deluge" ? elements.Water : action === "cage" ? elements.Lightning
    : gesture && elements[element] ? elements[element] : defense ? 0x78dcff : action === "purge" ? 0xff876b
    : action === "rekindle" ? elements.Fire : gesture ? colors[gesture] : elements[element] ?? gold;
  return { action, ink, premium, element };
}

function arc(b: ChronicleBrush, x: number, y: number, radius: number, aspect: number, start: number,
  sweep: number, width: number, color: number, alpha: number, tilt = 0) {
  const steps = Math.ceil(Math.abs(sweep) * 6);
  const c = Math.cos(tilt), s = Math.sin(tilt);
  let px = x, py = y;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = start + sweep * t, dx = Math.cos(a) * radius, dy = Math.sin(a) * radius * aspect;
    const nx = x + dx * c - dy * s, ny = y + dy * c + dx * s;
    if (i) b.line(px, py, nx, ny, width * (.14 + t * t), color, alpha);
    px = nx;
    py = ny;
  }
  b.mark("star", px, py, width * 5, width * 3, tilt, white, alpha);
}

function bolt(b: ChronicleBrush, from: Point, to: Point, seed: number, ink: number, alpha: number) {
  let x = from.x, y = from.y;
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    const kink = (sample(seed + i) - .5) * Math.sin(t * Math.PI) * .26;
    const nx = mix(from.x, to.x, t) + (to.y - from.y) * kink;
    const ny = mix(from.y, to.y, t) - (to.x - from.x) * kink;
    b.line(x, y, nx, ny, 7, ink, alpha * .47);
    b.line(x, y, nx, ny, 1.6, white, alpha);
    if (i === 5 || i === 8) b.line(nx, ny, nx + (nx - x) * 2, ny + (ny - y) * 2, 1, ink, alpha);
    x = nx;
    y = ny;
  }
}

// Four pylons hold an attacker, a seal closes over a face-down card,
// or a single stroke descends on a destroyed arrival. Only the last
// one receives the full impact and shedding fragments.
function lightningSnare(b: ChronicleBrush, target: Target,
  variant: number, t: number, ink: number) {
  if (t < -.18 || t > .93) return;
  const { x, y } = target;
  const r = Math.min(83, Math.max(27, target.width * .72));
  const gather = ease((t + .18) / .18);
  const strike = ease(t * 4.8);
  const age = Math.max(0, t);
  const charge = Math.floor(age * 6);
  const pulse = Math.sin(Math.PI * clamp(age * 2.2));
  const h = y + r * .58;
  b.opacity = gather * clamp((.93 - t) * 1.8);
  if (variant === 0) {
    const d = r * (1.42 - .39 * gather - .28 * strike);
    for (let i = 0; i < 4; i++) {
      const dx = i === 0 || i === 3 ? -d : d;
      const foot = h + (i < 2 ? -.31 : .22) * r;
      const px = x + dx * (i < 2 ? .78 : 1);
      const py = foot - r * (1.18 * gather + .6 * strike);
      b.mark("plate", px, foot, r * .13, r * .27, dx * .002, ink, .89);
      b.mark("spark", px, (foot + py) / 2, (foot - py) / 2, 2.4, 1.57, white, .85);
      bolt(b, { x: px, y: py }, { x: px, y: foot }, 22 * i + charge, ink, .83);
      if (i === 0 || i === 2) {
        bolt(b, { x: px, y: py }, { x: x - (px - x), y: py }, i + charge, ink, .85);
      }
      b.mark("star", px, py, r * (.18 + .35 * pulse), r * .42, 0, white, .96);
    }
    b.mark("ring", x, h, 1.39 * d, .38 * r, 0, ink, .83);
  } else if (variant === 1) {
    const tip = { x, y: y - 3.6 * r * (1 - gather) };
    const top = { x: x - .34 * r, y: y - 3.93 * r };
    b.opacity *= clamp((.59 - t) * 3.6);
    b.mark("mist", x, y - r * 1.1, r * (.48 + .86 * pulse), 2.92 * r, 0, ink, .6);
    b.mark("spark", x, y - r * 1.83, 2.18 * r, r * (.037 + .22 * (1 - strike)), 1.57, ink, .93);
    bolt(b, top, tip, charge + 12, white, .98);
    for (const side of [-1, 1]) {
      const fork = { x: x + side * r * (.84 + age), y: tip.y - .83 * r };
      bolt(b, { x, y: tip.y - 2.21 * r }, fork, 64 + side * 9 + charge, ink, .8);
      bolt(b, tip, { x: x + side * r * 1.44 * strike, y: h }, 10 + side * 12 + charge, ink, .89);
    }
    b.mark("star", x, tip.y, 2.41 * r * (1 - strike), .97 * r, -.15, white, .96);
    b.mark("ring", x, h, r * 1.67 * strike, r * .38 * strike, 0, ink, .86);
  } else {
    const d = r * (1.35 - .83 * strike);
    for (let i = 0; i < 3; i++) {
      const a = tau * i / 3 + .43 + strike * .71;
      const end = { x: x + d * Math.cos(a), y: y + d * Math.sin(a) * .64 };
      bolt(b, { x, y: h }, end, i + charge, ink, .78);
      b.mark("paper", end.x, end.y, 8, 14, a + 1.57, ink, .95, strike);
    }
    b.mark("ring", x, h - .57 * r * strike, d * 1.32, d * .64, -.08, ink, .98);
    for (const side of [-1, 1]) {
      const slide = r * (.97 - .76 * strike);
      b.mark("paper", x + slide * side, y, r * .24, r * .46, side * (.56 - strike * .47), ink, .98 * gather, strike);
      b.line(x + slide * side, y - .41 * r, x + slide * side, y + .41 * r, 2, white, 1 - strike);
    }
    b.mark("paper", x, y, r * .23 * strike, r * .52 * strike, -.13, white, .95, strike);
    b.mark("star", x, h, 1.93 * r * (1 - strike), r * .48, -.06, white, .87);
  }
}

function crest(b: ChronicleBrush, profile: ReturnType<typeof chronicleProfile>, x: number, y: number,
  r: number, t: number, reveal: number, dir: number) {
  const { action, ink, element, premium } = profile;
  const phase = t * tau * dir;
  const rim = premium ? gold : white;
  if (premium) {
    b.mark("ring", x, y, r, r, 0, ink, .38);
    for (let i = 0; i < 48; i++) {
      const a = i * tau / 48 + phase * .06;
      const major = i % 6 === 0;
      b.mark(major ? "shard" : "spark", x + r * Math.cos(a), y + r * Math.sin(a),
        r * (major ? .095 : .024), major ? 4 : 1, a, rim, major ? .9 : .54);
    }
  }
  // Separate silhouettes for the entrance, sustained pose and release.
  switch (action) {
    case "rekindle": case "Fire": {
      const count = action === "rekindle" ? 18 : 10;
      for (let i = 0; i < count; i++) {
        const life = (sample(i) + t * 2) % 1;
        const sign = i % 2 ? 1 : -1;
        const flame = Math.sin(life * Math.PI);
        const px = x + sign * r * (.55 + sample(i + 60) * .5 + Math.sin(phase + i) * .1);
        const py = y + r * (1.1 - life * 1.8);
        b.mark("mist", px, py, r * .22, r * .42, sign * .28, ink, .48 * flame);
        b.mark("jet", px, py, r * .119 * flame, r * .34 * flame, sign * .27, ink, .89, life);
      }
      if (action === "rekindle") {
        for (let i = 0; i < 3; i++) {
          const life = (t * 2 + i / 3) % 1;
          b.mark("ring", x, y + r * (1 - life * 1.56), r * (.62 + life), r * .18, 0, gold, 1 - life);
        }
      }
      break;
    }
    case "sunburst": {
      const pulse = .5 + .5 * Math.sin(phase);
      for (let i = 0; i < 28; i++) {
        const a = i * tau / 28 + phase * .08;
        const size = r * (.13 + .19 * sample(i) + .15 * pulse);
        const d = r * .9 + size * .7;
        const dx = x + Math.cos(a) * d, dy = y + Math.sin(a) * d;
        b.mark("mist", dx, dy, size * 1.45, r * .12, a, ink, .43);
        b.mark("shard", dx, dy, size, r * .021, a, rim, .76);
      }
      break;
    }
    case "rampart": case "Earth": {
      // Dust hangs near the ground as heavier fragments fall through it.
      for (let i = 0; i < 46 * b.density; i++) {
        const side = i % 2 ? 1 : -1;
        const age = (sample(i) + t * 1.48) % 1;
        const lift = Math.sin(Math.PI * age);
        const dx = side * (.44 + sample(i + 31) * .57 + age * .42);
        const px = x + r * dx, py = y + r * (.9 - lift * (.35 + sample(i + 76)));
        const length = r * (.016 + .084 * sample(i + 17) ** 3) * lift;
        b.mark("mist", px, y + r * (.95 - lift * .42), r * .48, r * .32, side * .48, ink, .13 * lift);
        b.mark("shard", px, py, length, length * .75, i + age * 4, ink, .82);
        if (i < 9) b.mark("spark", px, py + length, 1, length, 0, white, .5 * lift);
      }
      if (action === "rampart") for (let i = 0; i < 3; i++)
        arc(b, x, y + r * .78, r * (1.27 - .14 * i), .26, phase + i, 4.8, 3, gold, .65);
      break;
    }
    case "gates": case "glacier": {
      const ice = action === "glacier";
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const gate = action === "gates";
          const dx = sign * r * (gate ? .82 * reveal + i * .065 : .48 + i * .16);
          const h = r * (gate ? 1 - i * .07 : .3 + sample(i) * .68) * ease(5 * t - i * .22);
          const py = gate ? y : y + r * .79 - h * .7;
          b.mark("shard", x + dx, py, h, r * (gate ? .044 : .14), 1.57 - (gate ? 0 : sign * .31), i % 2 ? ink : white, .79);
          if (ice) b.mark("shard", x + dx, 2 * y - py, h * .72, r * .09, 1.57 + sign * .31, ink, .68);
        }
      }
      break;
    }
    case "wings": {
      for (const side of [-1, 1]) for (let i = 0; i < 22 * b.density; i++) {
        const age = (sample(i) + t * 1.23) % 1;
        const length = r * (.08 + sample(i + 12) * .14) * Math.sin(Math.PI * age);
        const a = -1.3 + .96 * age;
        const px = x + side * r * (.46 + sample(i + 22) * .45 + age * .59);
        const py = y + r * (.65 - 1.84 * age + sample(i + 55) * .35);
        b.mark("mist", px, py, length * 2.3, length, side * a, ink, .43);
        b.mark("leaf", px, py, length, length * .19, side * a, i % 4 ? ink : rim, .68);
      }
      break;
    }
    case "crown": {
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 8; i++) {
          const a = -1.5 + i * .12 + .1 * Math.cos(phase);
          const distance = r * (1.13 - i * .034);
          const px = x + sign * Math.cos(a) * distance, py = y + Math.sin(a) * distance;
          b.mark("shard", px, py, r * (.48 - i * .032), r * .065, sign * a, i % 2 ? ink : white, .83);
          if (!(i % 3)) b.mark("star", px, py, r * .16, r * .25, a, gold, .9);
        }
      }
      break;
    }
    case "eclipse": case "crescent": case "afterimage": {
      for (let i = 0; i < 3; i++) {
        const offset = action === "afterimage" ? (i - 1) * .31 : .03 * i;
        arc(b, x + r * offset, y, r * (1.1 - i * .105), 1, phase * .18 + i * .23,
          action === "eclipse" ? 5.8 : 3.65, i ? 3 : 11, i ? white : ink, .87);
      }
      break;
    }
    case "tides": case "Water": {
      b.mark("mist", x, y + r * .32, r * 1.56, r * 1.74, 0, 0x097aff, .52);
      for (let i = 0; i < 36 * b.density; i++) {
        const life = (t * 1.55 + sample(i)) % 1;
        const dx = (sample(i + 50) - .5) * 2.66 + .093 * Math.sin(phase + 32 * i);
        const size = (1 + 5 * sample(i + 13)) * Math.sin(life * Math.PI);
        b.mark("ring", x + dx * r, y + (1.15 - life * 2.6) * r, size, size, 0, ink, .72);
      }
      break;
    }
    case "horizon": case "Wind": {
      for (let i = 0; i < 4; i++) {
        arc(b, x, y + (i - 1.5) * r * .24, r * (1.42 - i * .1), action === "horizon" ? .08 : .38,
          phase + i * 1.75, 4.5 * dir, 3 + i, i % 2 ? ink : white, .77, element === "Wind" ? -.43 * dir : .1);
      }
      break;
    }
    case "firestorm": case "thunderhead": case "Lightning": {
      for (let i = 0; i < 5; i++) {
        const a = i * tau / 5 + phase * .24;
        const p = { x: x + r * .78 * Math.cos(a), y: y + r * .78 * Math.sin(a) };
        const q = { x: x + r * 1.54 * Math.cos(a + .46), y: y + r * 1.54 * Math.sin(a + .46) };
        bolt(b, p, q, 20 * Math.floor(t * 8) + i * 157, ink, .58 + .31 * Math.sin(phase + i));
      }
    }
  }
}

function entrance(b: ChronicleBrush, frame: NonNullable<ChronicleFrame["portrait"]>, card: NonNullable<ChronicleBeat["arrivals"]>[number]["card"],
  ms: number, timing: Timing) {
  const { enter, hold, land, total } = timing.summon;
  if (ms >= total) return;
  const profile = chronicleProfile(card);
  const { ink, element, premium } = profile;
  const { radius, direction: dir, destination } = frame;
  if (ms < 0) {
    // Gather the element at the selected slot during the final approach.
    const progress = clamp(1 + ms / timing.contact);
    const q = progress ** 1.5, size = Math.min(74, radius * .68);
    const { x, y } = destination;
    b.opacity = q;
    b.mark("mist", x, y, size * 1.45, size * .77, 0, ink, .74);
    for (let i = 0; i < (premium ? 18 : 11); i++) {
      const a = i * 2.4 - q * .83 * dir;
      const d = size * (1.39 + sample(i) - q * 1.2);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * .53;
      b.mark(element === "Wind" ? "leaf" : element === "Earth" ? "shard" : "spark",
        px, py, 4 + 11 * q, 2.4, Math.atan2(py - y, px - x), i % 4 ? ink : white, .86);
    }
    return;
  }
  const reveal = ease(ms / enter);
  const t = ms / total;
  const exit = clamp((ms - enter - hold) / (land - enter - hold));
  const glide = exit * exit * (3 - 2 * exit);
  const x = mix(frame.x, destination.x, glide);
  const y = mix(frame.y, destination.y, glide) - .19 * radius * Math.sin(Math.PI * glide);
  const r = radius * (.53 + reveal * .47) * (1 - exit * .76);
  b.opacity = reveal * (1 - exit);
  crest(b, profile, x, y, r, t, reveal, dir);
  b.opacity = reveal * clamp((total - ms) / (total - land));
  const size = (premium ? 94 : 48) * b.density;
  for (let i = 0; i < size; i++) {
    const life = (sample(i) + t * (1 + sample(i + 200))) % 1;
    const a = sample(i + 100) * tau + t * dir;
    const d = r * (.78 + sample(i + 400) * .8);
    const wind = element === "Wind";
    const fall = element === "Earth" || element === "Water";
    const px = x + Math.cos(a) * d + (wind ? (life - .5) * r * 1.5 : 0);
    const py = y + Math.sin(a) * d + (fall ? 1 : -1) * (life - .5) * r * .93;
    const length = (2 + sample(i + 33) * 5) * Math.sin(life * Math.PI);
    const color = i % 3 ? ink : white;
    b.mark("mist", px, py, length * 2.6, length * 2.6, 0, ink, .32);
    b.mark(wind ? "leaf" : element === "Earth" ? "shard" : "spark", px, py,
      length * (wind ? 1.6 : 1), length * (wind ? .62 : .32), wind ? a + life * tau : 1.57 + Math.sin(a) * .54, color, .95);
  }
  if (exit > 0) {
    const wave = clamp((ms - land) / (total - land));
    // The last few streaks follow the falling body and stop at its feet.
    const dx = destination.x - frame.x, dy = destination.y - frame.y;
    const tangent = Math.atan2(dy, dx);
    const rush = Math.sin(exit * Math.PI);
    for (let i = 0; i < 9; i++) {
      const u = .04 + sample(i * 2) * .18;
      const offset = radius * (.62 + .21 * sample(i)) * (1 - .77 * glide) * (i % 2 ? -1 : 1);
      b.mark("stroke", x - dx * u * rush - offset * Math.sin(tangent), y - dy * u * rush + offset * Math.cos(tangent),
        Math.min(67, radius * .55) * rush, 1.4 + sample(i) * 3, tangent, i % 3 ? ink : white, .81 * rush);
    }
    const size = Math.min(78, radius * .57) * (.28 + wave);
    const floor = y + .46 * size;
    if (element === "Water") b.mark("pool", x, floor, size, size * .29, 0, ink, glide * .84, wave);
    else if (element === "Wind") b.mark("curl", x, floor, size, size * .32, -.27, ink, glide, wave);
    else if (element === "Lightning") b.mark("star", x, floor, size, .32 * size, -.1, white, glide * .88);
    else b.mark("rift", x, floor, size, size * .22, 0, ink, glide, wave);
  }
}

function ribbon(b: ChronicleBrush, from: Point, to: Point, t: number, bend: number, color: number, steps: number) {
  if (t <= 0 || t >= 1.55) return;
  const head = Math.min(1, t);
  const tail = Math.max(0, t - .55);
  let x = from.x, y = from.y;
  for (let i = 0; i <= steps; i++) {
    const p = i / steps, u = mix(tail, head, p);
    const nx = mix(from.x, to.x, u) + 2 * bend * u * (1 - u);
    const ny = mix(from.y, to.y, u);
    if (i) {
      b.line(x, y, nx, ny, 10 * p, color, .5 * p);
      b.line(x, y, nx, ny, 2 * p, white, .95 * p);
      if (i % 2) b.mark("shard", nx + 24 * (sample(i) - .5), ny, 4, 1.5, Math.atan2(ny - y, nx - x), color, .83);
    }
    x = nx;
    y = ny;
  }
  b.mark("mist", x, y, 29, 29, 0, color, .75);
  b.mark("star", x, y, 23, 17, t, white, .94);
}

function impact(b: ChronicleBrush, target: Target, profile: ReturnType<typeof chronicleProfile>, t: number, crowded: boolean) {
  if (t < 0 || t >= 1) return;
  const { x, y, motif } = target;
  const { action } = profile;
  const health = target.row === "health";
  const heal = health && motif === "surge";
  const loss = target.label.includes("−") && !target.label.includes("+");
  const ink = heal ? colors.heal : motif === "impact" || loss ? 0xff5348 : profile.ink;
  const r = Math.min(88, Math.max(39, target.width * .72));
  const grow = ease(t * 2.7);
  const radius = r * (.35 + .65 * grow);
  b.opacity = (1 - t ** 1.5) * (crowded ? .76 : 1);
  b.mark("mist", x, y, radius * 1.6, radius * 1.6, 0, ink, .36 * (1 - t));
  if (!health) b.mark("star", x, y, r * 2, r, -.2, white, 1 - grow);
  const spiral = motif === "recall" || action === "redirect" || action === "stance";
  const vapor = action === "smoke" || action === "split";
  const lift = heal || action === "empower" || action === "revive" || action === "spirit" || action === "summon";
  const seal = action === "counter" || action === "fiveSeals" || action === "shield" || action === "bind";
  if (health) {
    b.mark("ring", x, y, radius * 1.48, radius * .48, 0, ink, .68);
  } else if (seal || action === "mirror") {
    const n = action === "fiveSeals" ? 5 : action === "shield" ? 6 : 4;
    const d = r * (1.48 - .54 * grow);
    for (let i = 0; i < n; i++) {
      const a = i * tau / n - 1.57 + (1 - grow) * .92;
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const next = a + tau * (n === 5 ? 2 : 1) / n;
      b.line(px, py, x + Math.cos(next) * d, y + Math.sin(next) * d, 3, ink, .93);
      b.mark("ring", px, py, r * .24, r * .24, 0, gold, .93);
      b.mark("shard", px, py, 9, 5, a, white, .94);
    }
    b.mark("ring", x, y, d * 1.18, d * 1.18, 0, ink, .88);
  } else if (spiral || lift || action === "deluge" || action === "field") {
    for (let i = 0; i < 2; i++) {
      const d = spiral ? r * (1.24 - .94 * t) : radius;
      arc(b, x, y + (lift ? r * (.43 - i * t) : 0), d, spiral ? .85 : .36,
        t * 7 + Math.PI * i, 3.9, 4, i ? white : ink, .94, spiral ? -.52 : 0);
    }
  } else if (motif === "shatter" || action === "purge") {
    // Cracks grow out from the contact before the pieces separate.
    for (let i = 0; i < (crowded ? 4 : 8); i++) {
      let px = x, py = y;
      for (let j = 1; j <= 4; j++) {
        const a = i * 2.4 + .34 * sample(i * 8 + j);
        const d = r * j * .35 * ease(t * 5);
        const nx = x + d * Math.cos(a), ny = y + d * Math.sin(a);
        b.line(px, py, nx, ny, (5 - j) * .7, j <= 2 ? white : ink, clamp(1 - t * 2.2));
        px = nx;
        py = ny;
      }
    }
  }
  const count = Math.floor((crowded ? 15 : 32) * b.density);
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + (spiral ? t * 6 : 0);
    const d = (.4 + sample(i + 1)) * r * (spiral ? 1 - t : ease(t));
    const px = x + d * Math.cos(a);
    const drop = action === "weaken" || action === "deluge" || target.row === "grave" || loss;
    const py = y + d * Math.sin(a) * (lift || drop ? .32 : .9)
      + r * (lift ? .48 - t * 2 : drop ? t * 2 - .84 : motif === "shatter" ? t * t : 0);
    const color = i % 3 ? ink : white;
    if (health && Math.abs(px - x) < 24) continue;
    if (vapor) {
      const size = r * (.22 + t * .54);
      b.mark("mist", px, py - t * r * .62, size * 1.25, size, a, color, .24);
    } else if (heal) {
      b.mark("spark", px, py, 5, 1.6, 0, color, .92);
      b.mark("spark", px, py, 5, 1.6, 1.57, color, .92);
    } else {
      b.mark(motif === "shatter" ? "shard" : "spark", px, py, 4 + sample(i) * 10, 2.8,
        lift || drop ? 1.57 : a + (spiral ? 1.57 : 0), color, .92);
    }
  }
}

export function drawChronicleFrame(b: ChronicleBrush, beat: ChronicleBeat, timing: Timing, frame: ChronicleFrame, ms: number) {
  b.count = 0;
  b.opacity = 1;
  if (timing.compact || beat.pending) return;
  const { source, targets, portrait } = frame;
  const arrival = beat.arrivals?.[0];
  const at = timing.contact;
  const exchange = portrait && arrival && beat.arrivals?.length === 1 && !beat.followThrough;
  if (beat.gesture && beat.card && ms < at + (exchange ? 195 : 1190)) {
    const profile = chronicleProfile(beat.card, beat.gesture);
    const tech = chronicleTechnique(beat.card.id);
    const { ink } = profile;
    const busy = targets.length > 4;
    const launch = ms / at;
    if (source && tech) telegraph(b, tech, source, ink, launch, beat.tone === "snare", beat.drawCount);
    else if (source && launch < 1.45) {
      b.opacity = clamp(1.45 - launch);
      const r = 24 + 34 * ease(launch);
      arc(b, source.x, source.y, r, .58, launch * tau, 5.3, 5, ink, .96);
      b.mark("star", source.x, source.y, r, r, launch, white, .88);
    }
    const wave = (profile.action === "deluge" || (tech?.family === "purge" && tech.variant >= 2)) &&
      targets.some(target => target.motif === "shatter");
    let field = (beat.fieldChange === "FIELD ACTIVE" || wave) && frame.field;
    // A compact host may not expose the full mat. Anchor the sweep to
    // the public casualties so even one lost card gets the moving front.
    if (wave && !field) {
      const row = targets.filter(target => target.motif === "shatter");
      const x = Math.min(...row.map(p => p.x - 1.32 * p.width));
      const y = Math.min(...row.map(p => p.y - 1.12 * p.height));
      field = { x, y, width: Math.max(...row.map(p => p.x + 1.32 * p.width)) - x,
        height: Math.max(...row.map(p => p.y + 1.12 * p.height)) - y };
    }
    if (field) drawField(b, field, profile.element, ink, ms - at, frame.ground?.length ? frame.ground : targets);
    const mirror = beat.gesture === "reflect" && targets.find(item => item.row === "monster");
    targets.forEach((target, i) => {
      if (field && target.row === "field") return;
      // A selected zone on its own is not a public result. Keep the
      // source gesture, without implying a broken or returned card.
      if (target.label === "TARGET" && !beat.followThrough) return;
      if (beat.gesture === "counter" && target.row === "grave") return;
      // Show the intervention on the combatant it modifies. Battle damage
      // and unrelated losses belong to the later clash.
      const next = beat.followThrough;
      if (next && beat.card?.cardClass === "trap") {
        if (target.row !== "monster") return;
        const kind = beat.card.effect.kind;
        const attacker = target.side === next.attacker && target.index === next.zoneIndex;
        const defender = target.side === next.defender && target.index === next.targetZoneIndex;
        if (kind === "modifyAttackUntilEndTurn" || kind === "destroyAttackerIfTargetDestroyed" ? !attacker
          : kind === "defensiveFeint" ? !attacker && !defender : !defender) return;
        // The intervention can change a stat or a stance. Only the
        // following combat contact may display a loss.
        if (target.motif === "shatter") target = { ...target, motif: "surge" };
      }
      const reflected = mirror && target.row === "health";
      const cycle = beat.card?.cardClass === "magic" && beat.card.effect.kind === "cycleBothHands";
      const delay = beat.gesture === "split" ? i * 80
        : target.row === "health" && !cycle && !reflected && beat.gesture !== "break" ? 0
        : target.motif === "shatter" || beat.gesture === "counter" || next ? 0
        : beat.gesture === "draw" && target.row === "grave" ? (cycle ? 0 : (beat.drawCount ?? 0) * 150 + 275)
        : beat.gesture === "draw" && target.row === "hand" ? (cycle ? 290 : 0)
        : beat.card?.cardClass === "magic" && beat.card.effect.kind === "destroyOneMagicTrapAndHeal" && target.row === "health" ? 220
        : Math.min(i * 55, 240);
      const end = mirror && target === mirror ? at * .57 : at + (reflected ? 0 : delay);
      const start = reflected ? at * .57 : delay;
      const t = (ms - start) / (end - start);
      const from = reflected ? mirror : source;
      const cost = target.row === "health" && target.motif === "impact" &&
        target.side === beat.source?.actor && !(beat.card?.cardClass === "trap" && beat.card.effect.kind === "destroyAttackerAndDamageBoth");
      if (cost) return;
      if (tech && from && !wave) {
        traceTechnique(b, tech, from, target, t, ink, beat.tone === "snare", Boolean(reflected), busy, frame.intercepted);
      } else if (!tech && profile.action !== "cleave" && from && t >= 0 && t < 1.55) {
        b.opacity = clamp((1.55 - t) * 2) * (target.row === "health" ? clamp((1 - t) * 7) : 1);
        ribbon(b, from, target, t, reflected ? -100 : 45, ink, busy ? 8 : 16);
        if (beat.tone === "snare" && !reflected && !busy) ribbon(b, from, target, t, -45, 0xe791ff, 12);
      }
      // A row-wide shear already follows the breaking cards.
      if (wave && target.row === "backrow" && target.motif === "shatter") return;
      // A confirmed Monster loss has its own painted fragments. Hand the
      // impact over to those seams once the technique lands. Keep the
      // intervention alive for battles that happen after a Snare.
      const loss = target.row === "monster" && target.motif === "shatter" && !next &&
        beat.events.some(e => e.kind === "card-destroyed" && e.side === target.side && e.sourceZoneIndex === target.index);
      const life = (ms - end) / (loss && ms >= end ? 330 : 920);
      if (tech?.family === "bolt" && target.row === "monster") {
        lightningSnare(b, target, tech.variant, life, ink);
      } else if (!tech || !signatureImpact(b, tech, target, life, ink, busy)) {
        if (!loss) impact(b, target, profile, life, busy);
      }
    });
    if (profile.action === "cleave") cleaveRows(b, targets, ms - at, ink);
  }
  if (!beat.followThrough && portrait && arrival && beat.arrivals?.length === 1) entrance(b, portrait, arrival.card, ms - timing.offset, timing);
}
