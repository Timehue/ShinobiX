import { shatterStyle } from "./chronicle-shatter";

// Light belongs to the painted surface, clipped to its alpha. A hidden
// card has neither a receiver nor any way to identify its element here.
export type TableLight = {
  slot: HTMLElement; element?: string; ink?: number;
  power: number; delay?: number; field?: boolean;
};
type Beam = {
  x: number; y: number; gain: number; ink: number; start: number; element?: string;
  signal?: AbortSignal;
};
const lamps = new WeakMap<HTMLImageElement, Beam[]>();
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function reflection(element: string | undefined, ms: number) {
  if (ms < 0 || ms >= 760) return 0;
  const t = ms / 760;
  const fade = (peak: number, length: number) => {
    const a = clamp((ms - peak) / length);
    return 1 - a * a * (3 - 2 * a);
  };
  switch (element) {
    case "Lightning": return clamp(ms / 18) * fade(18, 106) + .68 * clamp((ms - 122) / 42) * fade(164, 172);
    case "Water": return Math.sin(t * Math.PI) * (.78 + .21 * Math.sin(t * 12)) * (1 - .32 * t);
    case "Fire": return clamp(ms / 45) * fade(72, 630) * (.86 + .1 * Math.sin(t * 28) + .04 * Math.sin(t * 49));
    case "Wind": return Math.sin(Math.PI * Math.sqrt(t)) ** 2;
    case "Earth": return clamp(ms / 54) * (.71 * fade(54, 264) + .26 * fade(172, 440));
    default: return clamp(ms / 60) * fade(60, 432);
  }
}

// Measure once at the public contact, never inside the render loop. The
// range is measured in slots, so phone and desktop have the same falloff.
export function lightBoard(zones: Iterable<HTMLButtonElement>, lights: TableLight[], signal?: AbortSignal) {
  if (!lights.length || signal?.aborted) return;
  const now = performance.now();
  const sources = lights.flatMap(light => {
    const r = light.slot.getBoundingClientRect();
    return r.width && r.height ? [{ ...light, x: r.left + r.width / 2, y: r.top + r.height * .61, width: r.width }] : [];
  });
  if (!sources.length) return;
  for (const zone of zones) {
    if (zone.dataset.faceDown || !zone.dataset.instance || !zone.isConnected || zone.classList.contains("fx-awaiting")) continue;
    const img = zone.querySelector<HTMLImageElement>(".chronicle-figure-wrap.loaded img.chronicle-figure");
    if (!img) continue;
    const r = img.getBoundingClientRect();
    if (!r.height || !r.width) continue;
    const pending = (lamps.get(img) || []).filter(b => now - b.start < 760 && !b.signal?.aborted);
    for (const light of sources) {
      if (light.field && light.slot !== zone) continue;
      const dx = (light.x - r.left - r.width * .5) / light.width;
      const dy = (light.y - r.top - r.height * .46) / light.width;
      const distance = Math.hypot(dx, dy);
      const gain = light.power * clamp(1 - distance / 3.2) ** 1.65;
      if (gain < .026) continue;
      const length = Math.max(.08, distance);
      pending.push({
        x: dx / length, y: dy / length, gain,
        ink: light.ink ?? shatterStyle(light.element).rim,
        start: now + (light.delay ?? 0) + (light.element === "Lightning" ? 0 : distance * 27),
        element: light.element, signal,
      });
    }
    if (pending.length) lamps.set(img, pending.sort((a, b) => b.gain - a.gain).slice(0, 4));
  }
}

// Multiple hits in one clear share a single bounded exposure. Only the
// strongest direction produces the hard, moving edge on the silhouette.
export function lightAt(img: HTMLImageElement, now: number) {
  const beams = lamps.get(img);
  if (!beams) return;
  let top = 0, sum = 0, red = 0, green = 0, blue = 0;
  let axis: Beam | undefined;
  let live = false;
  for (const beam of beams) {
    const dt = now - beam.start;
    if (dt >= 760 || beam.signal?.aborted) continue;
    live = true;
    const a = reflection(beam.element, dt) * beam.gain;
    if (a > top) { top = a; axis = beam; }
    red += (beam.ink >> 16 & 255) * a;
    green += (beam.ink >> 8 & 255) * a;
    blue += (beam.ink & 255) * a;
    sum += a;
  }
  if (!live) lamps.delete(img);
  if (!axis || sum < .001) return;
  const k = Math.min(.88, top + (sum - top) * .26) / (sum * 255);
  return { x: axis.x, y: axis.y, red: red * k, green: green * k, blue: blue * k,
    phase: (now - axis.start) / 760, water: axis.element === "Water" };
}
