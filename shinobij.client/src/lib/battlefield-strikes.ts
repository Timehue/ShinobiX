import { ARENA_IMPACT_LAG_MS } from "./combat-presentation";
import brushUrl from "../assets/combat-strokes.webp";
import liteBrushUrl from "../assets/combat-strokes-lite.webp";
import { prefersLiteCombatFx, prefersReducedMotion } from "./device-tier";
import type { BattleCue } from "./battlefield-cues";
import type { ModelWeapon } from "../../../shared/model-medallions";
import { dashEnd, dashRelease, dashReturn, dashStart, formRelease, meleeApproach, throwRelease } from "./battlefield-poses";

// The existing painted plate describes what landed. These shorter strokes
// connect the fighter's hands to that impact, in the board's own coordinates.
const inks = {
    flame: ["#ff5322", "#ffcc4c"], tide: ["#288ce2", "#75efff"],
    frost: ["#67b9ff", "#cdffff"], storm: ["#6f68ff", "#86ddff"],
    gale: ["#48cfa7", "#cbffe9"], stone: ["#a66c40", "#fbd497"],
    shade: ["#742fc4", "#e095ff"], venom: ["#82b636", "#e2ff74"],
    wound: ["#cf2738", "#ff8a72"], steel: ["#8cb6de", "#ecf7ff"],
    gold: ["#f78a31", "#ffe697"], life: ["#17b77a", "#99ffd3"],
    ward: ["#3585dc", "#b5f3ff"], magma: ["#a52b14", "#ff9a31"],
} as const;

type Ink = keyof typeof inks;

// Pick the strongest inlay color, ignoring transparent borders, deep shadows
// and the white specular highlights on a blade. Neutral metal stays silver.
export function weaponInk(pixels: Uint8ClampedArray): Ink {
    const hues: Ink[] = [
        "wound", "flame", "gold", "storm", "storm", "life", "life", "life",
        "life", "life", "gale", "gale", "gale", "frost", "tide", "ward",
        "ward", "shade", "shade", "shade", "shade", "shade", "wound", "wound",
    ];
    const weights = new Float32Array(hues.length);
    let best = 0, ink: Ink = "steel";
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 160) continue;
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        const value = Math.max(r, g, b), color = value - Math.min(r, g, b);
        if (color < 30 || value < 60) continue;
        const hue = value === r ? (g - b) / color : value === g ? (b - r) / color + 2 : (r - g) / color + 4;
        const bin = (Math.round(hue * 4) + hues.length) % hues.length;
        // Leather, brass and skin otherwise drown out darker jade or enamel.
        weights[bin] += color * color * (bin > 3 && bin < 23 ? 5 : 1);
        if (weights[bin] > best) {
            best = weights[bin];
            ink = hues[bin];
        }
    }
    return ink;
}

type Painter = CanvasRenderingContext2D;
type ModelStrike = ModelWeapon | "unarmed";
type Stroke = { cue: BattleCue; x: number; y: number; angle: number; distance: number; facing: number; size: number; approach: number;
    form?: ModelStrike;
    ink: Ink; weight: number; life: number; lite: boolean; featured: boolean };
type Stage = { canvas: HTMLCanvasElement; strokes: Stroke[] };
const boards = new WeakMap<Element, Stage>();
const shotLifetime = (cue: BattleCue) => (cue.flight?.impact ?? ARENA_IMPACT_LAG_MS) + 135;
const tau = Math.PI * 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (n: number) => 1 - (1 - clamp(n)) ** 3;

export function strikeInk(cue: BattleCue, id = ""): Ink {
    const key = cue.key?.toLowerCase() ?? "";
    if (cue.kind === "transform") {
        switch (key) {
            case "storm": return "storm";
            case "flame": return "flame";
            case "steam": return "tide";
            case "moon": return "frost";
            case "obsidian": return "stone";
            case "eclipse": return "shade";
            case "tempest": return "gale";
        }
    }
    if (cue.kind === "guard") return "ward";
    if (cue.kind === "heal") return "life";
    if (/^(shield|reflect|absorb|guard)$/.test(key)) return "ward";
    if (/^(heal|buff|cleanse)$/.test(key)) return "life";
    if (/poison/.test(key)) return "venom";
    if (/magma/.test(key)) return "magma";
    if (/fire|burn/.test(key)) return "flame";
    if (/lightning|spark/.test(key)) return "storm";
    if (/water/.test(key)) return "tide";
    if (/earth/.test(key)) return "stone";
    if (/wind/.test(key)) return "gale";
    if (/shadow|seal|debuff|drain/.test(key)) return "shade";
    if (/blood|wound/.test(key)) return "wound";
    if (/metal|throwable/.test(key)) return "steel";
    if (/frost|rime|glacier|whitefang/.test(id)) return "frost";
    if (/tempest|thunder|storm|raiko|lightning|raiju/.test(id)) return "storm";
    if (/fire|flame|ember|ashmane|ashbound|hoshina|oni|donkaku/.test(id)) return "flame";
    if (/tide|water|leviathan|mirewing|skyriver|ink-drifter/.test(id)) return "tide";
    if (/shade|shadow|hollow-gate-bull|eclipse|gloomcoil|wraith|rift-|warren|spectral|sable|tower-caster/.test(id)) return "shade";
    if (/wind|gale|briar|jade|hollow-beast/.test(id)) return "gale";
    if (/stone|earth|golem|ironpelt|templeshell|root-guardian/.test(id)) return "stone";
    if (/slash|weapon|pierce/.test(key)) return "steel";
    return "gold";
}

// Carry a projectile's color through contact. A cold spell striking a fire
// boss should still scatter ice. Ground hits carry their own effect key.
export function impactInk(cue: BattleCue, actor: Element, active: readonly Pick<Stroke, "cue" | "ink">[]): Ink {
    for (let i = active.length - 1; i >= 0; i--) {
        const shot = active[i];
        if (shot.cue.target !== actor || (shot.cue.kind !== "cast" && shot.cue.kind !== "lunge")) continue;
        if (cue.at < shot.cue.at || cue.at - shot.cue.at > shotLifetime(shot.cue)) continue;
        if (!cue.key || cue.key === "ko" || cue.key === shot.cue.key) return shot.ink;
    }
    return strikeInk(cue);
}

function glow(c: Painter, x: number, y: number, radius: number, color: string) {
    const light = c.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, "#fffef0ec");
    light.addColorStop(0.24, color + "bb");
    light.addColorStop(1, color + "00");
    c.fillStyle = light;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function stroke(c: Painter, color: string | CanvasGradient, width: number) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
}

function shard(c: Painter, x: number, y: number, angle: number, r: number, w: number, tint: string) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(-r, 0);
    c.lineTo(0, -w);
    c.lineTo(r * 0.52, 0);
    c.lineTo(0, w);
    c.closePath();
    c.fillStyle = tint;
    c.fill();
    c.restore();
}

// A tapered, curved brush mark with the brightest edge on the leading side.
function cut(c: Painter, x: number, y: number, slant: number, length: number, width: number, tint: string) {
    c.save();
    c.translate(x, y);
    c.rotate(slant);
    c.beginPath();
    c.moveTo(0, -length);
    c.quadraticCurveTo(length * 0.94, -length * 0.18, 0, length);
    c.quadraticCurveTo(length * 0.94 - width * 2, length * 0.06, 0, -length);
    c.fillStyle = tint;
    c.fill();
    c.restore();
}

function seal(c: Painter, ink: Ink, t: number, lite: boolean) {
    const [outer, edge] = inks[ink];
    const healing = ink === "life";
    c.globalAlpha = clamp((1 - t) * 2.1);
    // Let the leaves circle the hands and feet without crossing the eyes.
    c.save();
    if (healing) {
        c.scale(1, 0.64);
        c.globalAlpha *= 0.66;
    }
    const painted = healing ? brush(c, "life", t * 1.55, 1.15 + 0.21 * ease(t * 4), 0, 0.4)
        : brush(c, "ward", t * 1.55, 1.43 + 0.31 * ease(t * 4));
    c.restore();
    if (!healing && !painted) {
        // Two interlocking, rotating wards. Keep the fighter visible inside.
        const r = 0.38 + 0.25 * ease(t * 4);
        for (const sign of lite ? [1] : [-1, 1]) {
            c.beginPath();
            for (let i = 0; i <= 6; i++) {
                const a = i * tau / 6 + sign * (0.8 - ease(t * 3) * 0.6);
                c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            stroke(c, outer + "94", 0.085);
            stroke(c, edge, 0.023);
        }
    }
    const n = lite ? 2 : 5;
    for (let i = 0; healing && i < n; i++) {
        const a = tau * i / n + 2.1 * t;
        const x = Math.cos(a) * 0.52;
        const y = 0.48 + Math.sin(a) * 0.14 - t * 1.18;
        const r = Math.sin(t * Math.PI) * 0.13;
        shard(c, x, y, Math.PI / 2 + a, r, r * 0.38, edge);
        if (i % 2 === 0) glow(c, x, y, 0.11, outer);
    }
    c.beginPath();
    c.ellipse(0, 0.5, 0.52 * ease(t * 5), 0.15, 0, 0, tau);
    stroke(c, edge, 0.025);
}

// Four frames per row in combat-strokes.webp. The same canvas handles
// every actor, but each draw samples its own action clock.
const brushes = {
    flame: 0, tide: 1, storm: 2, gale: 3,
    stone: 4, venom: 5, shade: 6, magma: 7,
    steel: 8, frost: 9, wound: 10, knife: 11,
    slash: 12, claws: 13, ward: 14, life: 15,
} as const;
// The final rows open outwards to leave room for the hit pose.
const impacts: Record<Ink, number> = {
    flame: 16, tide: 17, storm: 18, gale: 19,
    stone: 20, venom: 21, shade: 22, frost: 23,
    gold: 24, steel: 25, wound: 26, magma: 27,
    ward: 25, life: 19,
};
let atlas: HTMLImageElement | undefined;

export function warmBattleStrokes() {
    if (atlas || prefersReducedMotion() || typeof Image === "undefined") return;
    atlas = new Image();
    atlas.decoding = "async";
    // Decode one atlas per session. Lite uses one quarter of the pixels.
    atlas.src = prefersLiteCombatFx() ? liteBrushUrl : brushUrl;
}

function brush(c: Painter, name: keyof typeof brushes | number, t: number, size: number, x = 0, y = 0) {
    if (!atlas?.complete) return false;
    const step = atlas.naturalWidth / 4;
    if ((step !== 128 && step !== 64) || atlas.naturalHeight !== 28 * step) return false;
    const row = typeof name === "number" ? name : brushes[name];
    const column = Math.min(3, Math.floor(clamp(t) * 4));
    // Leave a texel around each sampling rect to prevent cross-frame bleed.
    c.drawImage(atlas, column * step + 1, row * step + 1, step - 2, step - 2,
        x - size / 2, y - size / 2, size, size);
    return true;
}

function sparks(c: Painter, x: number, y: number, phase: number, edge: string) {
    for (const side of [-1, 1]) {
        const a = side * (0.38 + Math.sin(phase + side) * 0.12);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + 0.065, y + a * 0.42);
        c.lineTo(x + 0.24, y + a * 0.41);
        c.lineTo(x + 0.32, y + a);
        stroke(c, edge, 0.026);
    }
}

// Ground contact stays vertical regardless of which way the blow travelled.
// Leave a gap in the middle for the fighter and the floating damage number.
function eruption(c: Painter, fx: Stroke, t: number) {
    const [outer, edge] = inks[fx.ink];
    const p = ease(t * 2.6);
    c.save();
    // Leave the silhouette clear on impact. Transformations open a full circle.
    const front = fx.cue.kind !== "transform";
    c.translate(0, front ? 0.56 : 0.48);
    c.globalAlpha *= Math.min(1, t * 13);
    c.beginPath();
    c.ellipse(0, 0, 1.12 * p, 0.32 * p, 0, front ? -0.32 : 0, front ? Math.PI + 0.32 : tau);
    stroke(c, outer + "af", (front ? 0.074 : 0.13) * (1 - t));
    stroke(c, edge, (front ? 0.027 : 0.05) * (1 - t));
    if (!fx.lite && !front) for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
            const x = (0.23 + p * 0.34 + i * 0.12) * side;
            const y = -p * (0.44 - 0.09 * i) + 0.32 * t * t;
            const a = Math.PI / 2 + side * (0.23 + i * 0.33);
            const length = (0.59 - 0.11 * i) * (1 - t) * p;
            shard(c, x, y, a, length, 0.11 * (1 - t), outer);
            shard(c, x, y, a, length, 0.052 * (1 - t), edge);
        }
    }
    c.restore();
}

// The seal gathers under the new form, then opens on the release pose.
// The ribbons sit to either side so the silhouette and HP stay visible.
function awaken(c: Painter, fx: Stroke, ms: number) {
    const [outer, edge] = inks[fx.ink];
    const gather = clamp(ms / formRelease), release = clamp((ms - formRelease) / (fx.life - formRelease));
    c.save();
    c.translate(0, 0.46);
    c.globalAlpha = ease(gather) * (1 - release * release);
    const radius = 0.86 - 0.42 * ease(gather) + 0.84 * ease(release);
    c.save();
    c.scale(1, 0.34);
    for (let side = 0; side < 2; side++) {
        const spin = ms * 0.006 + Math.PI * side;
        c.beginPath();
        c.arc(0, 0, radius, spin, spin + Math.PI * 0.84);
        stroke(c, outer + "a3", 0.13);
        stroke(c, edge, 0.032);
    }
    c.restore();
    const pieces = fx.lite ? 5 : 13;
    for (let i = 0; i < pieces; i++) {
        const a = i * tau / pieces + ms / 290;
        const h = (i % 4) / 5;
        const x = Math.cos(a) * (radius + h * 0.22);
        const y = Math.sin(a) * radius * 0.31 - (release ? (0.4 + h) * ease(release) : h * (1 - gather));
        shard(c, x, y, -Math.PI / 2 + Math.cos(a) * 0.35, (0.16 + h * 0.21) * (1 - release),
            0.032 * (1 - release), i % 3 ? edge : outer);
    }
    c.restore();
    if (release > 0) eruption(c, fx, release);
}

// Converging arcs follow the hands through the seal. On release the
// standing ring opens, leaving a brief pressure wave at the caster's feet.
function gather(c: Painter, fx: Stroke, ms: number, release: number, handX: number, handY: number) {
    const [outer, edge] = inks[fx.ink];
    const charge = clamp(ms / release);
    const opened = clamp((ms - release) / 132);
    const power = ease(charge) * (1 - opened);
    c.save();
    c.rotate(-fx.angle);
    c.translate(0, 0.49);
    c.scale(1, 0.3);
    c.globalAlpha = power * 0.64;
    const radius = 0.28 + 0.22 * charge + 0.26 * ease(opened);
    for (let i = 0; i < 3; i++) {
        const angle = i * tau / 3 + charge * 1.7;
        c.beginPath();
        c.arc(0, 0, radius, angle, angle + 1.7);
        stroke(c, outer, 0.055);
        stroke(c, edge, 0.02);
        if (!fx.lite) shard(c, radius * Math.cos(angle), radius * Math.sin(angle), angle, 0.085, 0.05, edge);
    }
    c.restore();
    c.save();
    c.globalAlpha = power;
    c.translate(handX * (0.4 + 0.6 * charge), handY * (0.4 + 0.6 * charge));
    glow(c, 0, 0, 0.12 + charge * 0.31, outer);
    const arcs = fx.lite ? 3 : 6;
    for (let i = 0; i < arcs; i++) {
        const angle = i * tau / arcs - 2.55 * charge + opened;
        const distance = 0.12 + (1 - charge) * (i % 2 ? 0.35 : 0.52) + opened * 0.35;
        c.save();
        c.rotate(angle);
        c.beginPath();
        c.moveTo(distance, -0.12);
        c.quadraticCurveTo(distance, 0.08, 0.025, 0.04);
        stroke(c, outer + "aa", 0.036);
        stroke(c, edge, 0.013);
        if (!fx.lite) shard(c, distance, -0.12, 1.15, 0.069, 0.024, edge);
        c.restore();
    }
    if (opened) {
        c.beginPath();
        c.ellipse(0, 0, 0.07 + opened * 0.12, 0.18 + ease(opened) * 0.38, 0, 0, tau);
        stroke(c, edge, 0.04 * (1 - opened));
    }
    c.restore();
}

function projectile(c: Painter, fx: Stroke, ms: number) {
    const { ink, distance, lite, weight } = fx;
    const [outer, edge] = inks[ink];
    const thrown = fx.cue.key === "throwable";
    const flight = fx.cue.flight;
    const release = flight?.release ?? (thrown ? throwRelease : 42);
    const impact = flight?.impact ?? ARENA_IMPACT_LAG_MS;
    // Work in the line of fire, placing the launch point at the outstretched
    // hand even on vertical shots. Finish at the target's center.
    const start = flight ? Math.abs(Math.cos(fx.angle)) * 0.31 : 0.34;
    const side = flight ? -Math.sin(fx.angle) * fx.facing * 0.31 : 0;
    if (flight && !thrown && ms < release + 132) gather(c, fx, ms, release, start, side);
    if ((flight || thrown) && ms < release) return;
    const t = clamp((ms - release) / (impact - release));
    const fade = clamp(1 - (ms - impact) / 132);
    const length = Math.max(distance - start, 0);
    const x = distance ? start + length * t : 0.24;
    const arc = ink === "storm" ? 0 : Math.min(0.58, length * 0.14) * Math.cos(fx.angle);
    const height = (f: number) => side * (1 - f) - Math.sin(f * Math.PI) * arc;
    const y = height(t);
    c.globalAlpha = fade;
    if (!flight && ms < 90 && !lite) {
        const r = 0.42 * (1 - ms / 100);
        for (let i = 0; i < 3; i++) cut(c, 0.34, 0, ms / 36 + i * tau / 3, r, 0.047, edge);
    }
    if (t && length > 0.02 && ms < impact + 62) {
        const back = flight ? clamp((ms - release - 105) / (impact - release)) : clamp((ms - 72) / 100);
        const segments = lite ? 6 : 15;
        const bolt = ink === "storm";
        c.beginPath();
        for (let i = 0; i <= segments; i++) {
            const u = i / segments, pos = back + u * (t - back);
            const ripple = Math.sin(Math.PI * u) * Math.sin(i * 8 + Math.floor(ms / 32) * 2);
            c.lineTo(start + length * pos, height(pos) + ripple * (bolt ? 0.2 : 0.028));
        }
        const light = c.createLinearGradient(start + length * back, height(back), x, y);
        light.addColorStop(0, outer + "00");
        light.addColorStop(0.52, outer + "9c");
        light.addColorStop(1, edge);
        stroke(c, light, (bolt ? 0.07 : 0.09) * weight);
        if (bolt) stroke(c, "#f9faff", 0.019);
        if (!lite && bolt) {
            for (const u of [0.32, 0.69]) {
                const p = back + u * (t - back);
                sparks(c, start + length * p, height(p), Math.floor(ms / 32) * 2 + u * 10, edge);
            }
        } else if (!lite) {
            for (let i = 0; i < 7; i++) {
                const u = i / 7, p = t - u * (t - back);
                const dx = start + length * p;
                const dy = height(p) + Math.sin(ms / 51 + i * 2) * (0.09 + u * 0.13);
                shard(c, dx, dy, i * 4 + ms / 120, (1 - u) * 0.105, ink === "stone" ? 0.049 : 0.022, i % 2 ? outer : edge);
            }
        }
    }
    if (fade) {
        const size = weight * (flight ? 0.76 + 0.52 * ease(t * 2.4) : 0.34 + 0.95 * ease((ms - 12) / 102));
        glow(c, x, y, size * 0.37, outer);
        if (ink !== "gold") {
            const name = thrown ? "knife" : ink;
            const offset = name === "ward" || name === "life" ? 0 : 0.255;
            brush(c, name, flight ? t : ms / 138, size, x - size * offset, y);
        } else if (flight) {
            // A neutral attack carries a braided core even without an element.
            for (let i = 0; i < 3; i++) {
                cut(c, x, y, i * tau / 3 + t * 5.4, size * 0.23, size * 0.047, i ? edge : "#fffef4");
            }
            shard(c, x, y, 0, size * 0.21, size * 0.065, "#fffef0");
        }
    }
}

// The stroke follows the attack direction. All distances are in actor widths
// so zooming a mobile board does not change the apparent size of the cut.
function draw(c: Painter, fx: Stroke, ms: number) {
    const { x, y, cue, size, angle, ink, weight, lite } = fx;
    const t = clamp(ms / fx.life);
    const [outer, edge] = inks[ink];
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    if (cue.kind === "transform") {
        awaken(c, fx, ms);
    } else if (cue.kind === "heal" || cue.kind === "guard" || (cue.kind === "cast" && !fx.distance && (ink === "life" || ink === "ward"))) {
        seal(c, ink, t, lite);
    } else if (cue.kind === "cast" || ((cue.flight || cue.key === "throwable") && cue.kind === "lunge")) {
        c.rotate(angle);
        projectile(c, fx, ms);
    } else if (cue.kind === "lunge") {
        c.rotate(angle);
        const p = clamp((ms - 32) / 150);
        const r = (0.52 + 0.24 * ease(p)) * weight;
        const slant = (fx.form === "axe" ? p * 2.65 - 1.48 : p * 2.2 - 1.04) * (Math.cos(angle) < 0 ? -1 : 1);
        c.globalAlpha = Math.sin(p * Math.PI);
        const step = clamp((ms - dashStart) / (dashEnd - dashStart));
        const forward = fx.approach * step;
        if (!lite && forward > 0.34 && ms < dashRelease) {
            for (const side of [-1, 1]) {
                shard(c, forward * 0.65, side * 0.18, 0, forward * 0.55, 0.018, edge + "a0");
                shard(c, forward * 0.77, side * 0.32, 0, forward * 0.33, 0.012, outer + "cf");
            }
        }
        // A ranged weapon still lands at the marked tile on the impact beat.
        const reach = !fx.approach && fx.distance > 1.4 ? (fx.distance - 0.65) * step : forward;
        c.translate(reach + Math.min(0.22, 10 / size) * step, 0);
        if (fx.form === "unarmed") {
            // A tight contact ring expands out of the fist or palm.
            const pulse = clamp((ms - ARENA_IMPACT_LAG_MS + 34) / 92);
            c.translate(0.48 + 0.2 * ease(p), 0);
            glow(c, 0, 0, 0.17 + 0.17 * pulse, outer);
            c.beginPath();
            c.ellipse(0, 0, 0.06 + 0.14 * pulse, 0.12 + 0.36 * pulse, 0, 0, tau);
            stroke(c, edge, 0.065 - 0.046 * pulse);
            if (!lite) sparks(c, 0, 0, pulse, edge);
            c.restore();
            return;
        }
        if (fx.form === "spear" || (!fx.form && cue.key === "pierce")) {
            // Keep the point and its wake in line with the outstretched arm.
            const tip = 0.52 + 0.48 * ease(p);
            glow(c, tip, 0, 0.24, outer);
            shard(c, tip - 0.45, 0, 0, 0.55, 0.09, outer);
            shard(c, tip - 0.33, 0, 0, 0.47, 0.038, "#fff");
            if (!lite) for (const side of [-1, 1]) {
                shard(c, tip - 0.56, side * 0.135, 0, 0.4, 0.014, edge);
                shard(c, tip, 0, side * 0.96, 0.18 * p, 0.023, edge);
            }
            c.restore();
            return;
        }
        if (fx.form === "daggers") {
            // Cross the two edges in sequence without a second damage event.
            for (const side of [-1, 1]) {
                const beat = clamp(p * 1.6 - (side > 0 ? 0.56 : 0));
                c.globalAlpha = Math.sin(beat * Math.PI);
                const x = 0.12 + ease(beat) * 0.29;
                cut(c, x, 0, side * 0.82, 0.62, 0.14, outer + "bb");
                cut(c, x, 0, side * 0.82, 0.62, 0.043, edge);
                cut(c, x, 0, side * 0.82, 0.57, 0.019, "#fff");
            }
            c.restore();
            return;
        }
        if (fx.form === "fan") {
            // The open leaves make a widening series of pressure waves.
            for (let i = 0; i < (lite ? 2 : 3); i++) {
                const radius = 0.25 + ease(p) * (0.37 + i * 0.18);
                cut(c, radius * 0.44, 0, slant * 0.36, radius, 0.09, outer + "a0");
                cut(c, radius * 0.44, 0, slant * 0.36, radius, 0.035, edge);
            }
            c.restore();
            return;
        }
        if (fx.form === "staff") {
            // The blunt, weighted end carries across the ribs.
            const x = 0.37 + 0.41 * Math.sin(Math.PI * p);
            const y = (p - 0.5) * 0.83;
            cut(c, 0.37, 0, slant, r, 0.13, outer + "a0");
            cut(c, 0.37, 0, slant, r, 0.038, edge);
            glow(c, x, y, 0.31, outer);
            c.beginPath();
            c.arc(x, y, 0.07 + p * 0.14, 0, tau);
            stroke(c, edge, 0.038);
            c.restore();
            return;
        }
        if (fx.form === "axe") {
            // Follow the cleaving edge down to the planted foot.
            const drop = ease(p) * 1.16 - 0.75;
            const x = 0.49 + 0.28 * Math.sin(Math.PI * p);
            cut(c, 0.33, drop - 0.19, slant * 0.55, 0.73, 0.26, outer + "bd");
            cut(c, 0.33, drop - 0.19, slant * 0.55, 0.73, 0.083, edge);
            glow(c, x, drop, 0.35, outer);
            if (!lite && p > 0.38) sparks(c, x, drop, (p - 0.38) / 0.62, edge);
            c.restore();
            return;
        }
        if (fx.form) cut(c, 0.27, 0, slant, r, 0.17, outer + "ad");
        c.save();
        c.translate(0.36, 0);
        c.rotate(slant);
        const blade = fx.form || cue.key === "weapon" || cue.key === "namedWeapon" || cue.key === "slash";
        const painted = brush(c, !blade && weight > 1 ? "claws" : "slash", p, r * 2.13);
        c.restore();
        if (!painted) {
            cut(c, 0.27, 0, slant, r, 0.17, outer);
            cut(c, 0.28, 0, slant, r, 0.066, "#fffbe8");
        }
        if (!lite) {
            for (let i = -1; i <= 1; i++)
                shard(c, p * 0.94 - 0.35, i * 0.19, 0, 0.38 - 0.2 * Math.abs(i), 0.015, edge);
        }
    } else {
        const down = cue.kind === "ko";
        const scatter = clamp(ms / (down ? 357 : 269));
        const extent = (1.02 + 0.64 * ease(scatter * 1.7)) * weight;
        // Flash on contact, then clear the torso as the fighter reels.
        c.globalAlpha = clamp((1 - scatter) * 2.2) * (lite ? 0.72 : 0.8) * (1 - 0.48 * ease(scatter * 3));
        const painted = brush(c, impacts[ink], scatter, extent, 0, 0.06);
        c.globalAlpha = (1 - t) ** 1.5;
        if (!painted && ms < 168) glow(c, 0, 0, (0.56 - 0.26 * t) * weight, outer);
        const n = lite ? 3 : Math.round((painted ? 5 : 9) * weight);
        for (let i = 0; i < n; i++) {
            const a = angle + i * 2.4;
            const d = (0.15 + ease(t) * (0.48 + (i % 4) / 10)) * weight;
            const dy = Math.sin(a) * d + (down ? -0.67 : 0.63) * t * t;
            shard(c, Math.cos(a) * d + Math.cos(angle) * 0.29 * t, dy, a + t * t,
                (0.28 - t * 0.2) * weight, 0.028 + (i % 2) * 0.014, i % 3 ? edge : outer);
        }
        if (weight > 1) eruption(c, fx, t);
    }
    c.restore();
}

function stageFor(board: HTMLElement, w: number, h: number, lite: boolean): Stage | undefined {
    const active = boards.get(board);
    if (active) return active;
    const canvas = document.createElement("canvas");
    canvas.className = "battlefield-strokes";
    canvas.setAttribute("aria-hidden", "true");
    const scale = Math.min(lite ? 1 : 1.75, window.devicePixelRatio || 1, 1536 / Math.max(w, h));
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const stage: Stage = { canvas, strokes: [] };
    board.appendChild(canvas);
    boards.set(board, stage);
    const tick = (now: number) => {
        stage.strokes = stage.strokes.filter(fx => now - fx.cue.at < fx.life);
        if (!stage.strokes.length || !canvas.isConnected || document.hidden || prefersReducedMotion()) {
            canvas.remove();
            boards.delete(board);
            return;
        }
        ctx.clearRect(0, 0, w, h);
        for (const fx of stage.strokes) draw(ctx, fx, Math.max(0, now - fx.cue.at));
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return stage;
}

export function paintBattleStrike(actor: HTMLElement, cue: BattleCue, id?: string, sprite?: HTMLCanvasElement,
    modelStrike?: ModelStrike, weaponColor?: Ink) {
    const board = actor.closest<HTMLElement>(".hex-grid-layer, .model-combat-stage");
    if (!board || document.hidden || prefersReducedMotion()) return;
    const lite = prefersLiteCombatFx();
    const hit = cue.kind === "hit" || cue.kind === "heavy" || cue.kind === "ko";
    const boss = actor.dataset.battlefieldBossPhase != null || actor.dataset.battlefieldSpriteKind === "boss";
    const form = cue.kind === "lunge" && !cue.flight && cue.key !== "throwable" ? modelStrike : undefined;
    const featured = cue.kind === "transform" || (boss && (cue.kind === "ko" || !!cue.burst));
    const weight = cue.kind === "ko" || cue.burst ? 1.4
        : form === "axe" || (!hit && boss) || cue.kind === "heavy" || cue.key === "heavy" || cue.key === "namedWeapon" || cue.key?.endsWith("60") ? 1.2 : 1;
    const life = cue.kind === "transform" ? 710 : cue.kind === "ko" ? 510 : cue.kind === "heal" ? 420 :
        cue.kind === "cast" || cue.kind === "lunge" ? shotLifetime(cue) : 330;
    if (performance.now() - cue.at >= life) return;
    const rect = board.getBoundingClientRect(), w = board.offsetWidth, h = board.offsetHeight;
    if (!w || !h || !rect.width || !rect.height) return;
    const point = (element: Element) => {
        const b = element.getBoundingClientRect();
        return { x: (b.left + b.width / 2 - rect.left) * w / rect.width,
            y: (b.top + b.height * 0.4 - rect.top) * h / rect.height, size: b.width * w / rect.width };
    };
    const { x, y, size } = point(actor);
    if (!size) return;
    const end = cue.target && board.contains(cue.target) ? point(cue.target)
        : cue.point ? { ...cue.point, size } : undefined;
    const dir = end ? { x: end.x - x, y: end.y - y } : cue.dir;
    const angle = dir ? Math.atan2(dir.y, dir.x) : actor.dataset.battlefieldFacing === "left" ? Math.PI : 0;
    const distance = end ? Math.hypot(end.x - x, end.y - y) / size : 0;
    const stage = stageFor(board, w, h, lite);
    if (!stage) return;
    const ink = hit ? impactInk(cue, actor, stage.strokes) : form && weaponColor ? weaponColor : strikeInk(cue, id);
    const facing = dir?.x ? Math.sign(dir.x) : actor.dataset.battlefieldFacing === "left" ? -1 : 1;
    const approach = !cue.flight && end && sprite && cue.kind === "lunge" && cue.key !== "throwable"
        ? meleeApproach(distance * size, size, end.size) : 0;
    stage.strokes.push({ cue, x, y, angle, distance, facing, size, ink, weight, life, lite, featured, form, approach: approach / size });
    // A full escort can fall on the same frame. Keep the boss's burst,
    // transformation or knockout within the same draw budget on phones.
    if (stage.strokes.length > (lite ? 4 : 12)) {
        const oldest = stage.strokes.findIndex(fx => !fx.featured);
        stage.strokes.splice(Math.max(0, oldest), 1);
    }
    if (sprite && approach) {
        const atTarget = `${Math.cos(angle) * approach}px ${Math.sin(angle) * approach}px`;
        return sprite.animate?.([
            { translate: "0 0" },
            { translate: "0 0", offset: dashStart / dashReturn },
            { translate: atTarget, offset: dashEnd / dashReturn },
            { translate: atTarget, offset: dashRelease / dashReturn, easing: "ease-in-out" },
            { translate: "0 0" },
        ], { duration: dashReturn, delay: -Math.max(0, performance.now() - cue.at) });
    }
}
