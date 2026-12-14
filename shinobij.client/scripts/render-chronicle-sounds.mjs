// Render compact one-shots from the licensed recordings
// listed in docs/card-clash-audio.md. Source packs stay outside public/.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const encoder = process.env.FFMPEG || "ffmpeg";
const source = process.argv[2];
if (!source) throw new Error("Supply the folder containing the licensed source recordings");
const inputs = new Map();
const receipt = JSON.parse(readFileSync(new URL("./chronicle-foley.json", import.meta.url), "utf8"));
function samples(name, rate) {
  const key = name + ":" + rate;
  if (inputs.has(key)) return inputs.get(key);
  const path = resolve(source, /\.(flac|mp3|wav)$/.test(name) ? name : name + ".ogg");
  const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (receipt[name] !== digest) throw new Error("Unverified recording " + name);
  const bytes = execFileSync(encoder, ["-loglevel", "error", "-i", path, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"]);
  const input = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  let peak = 0;
  for (const value of input) peak = Math.max(peak, Math.abs(value));
  if (!peak) throw new Error("Silent recording " + name);
  const start = Math.max(0, input.findIndex(v => Math.abs(v) > .022 * peak) - 75);
  const clip = input.slice(start).map(v => v / peak);
  inputs.set(key, clip);
  return clip;
}

// Start, speed, amplitude and low-pass cutoff are independent per layer.
// Negative speeds turn a short fabric release into a gathering breath.
function render(name, seconds, layers) {
  // Preserve the extra high end of fracture debris and lightning.
  const rate = /^(fracture|lightning)$/.test(name) ? 22050
    : /^(ward|collapse|earth|wind|flourish)/.test(name) ? 12000 : 16000;
  const fade = { water: .54, renew: .69, collapse: .48, fracture: .25,
    earth: .36, wind: .38, fire: .41, lightning: .32, flourish: .31,
    ward: .48, strike: .3, vanish: .39 }[name] ?? .068;
  const n = Math.round(seconds * rate);
  const mix = new Float32Array(n);
  for (const [sample, start, speed, amplitude, hz, trim = 0] of layers) {
    const recording = samples(sample, rate);
    const offset = Math.round(start * rate);
    let low = 0, smooth = 0;
    const alpha = 1 - Math.exp(-2 * Math.PI * hz / rate);
    for (let i = 0; i + offset < n; i++) {
      const p = speed < 0 ? recording.length - 2 + speed * i : i * speed + trim * rate;
      if (p < 0 || p >= recording.length - 1) break;
      const a = Math.floor(p);
      const x = recording[a] + (recording[a + 1] - recording[a]) * (p - a);
      low += alpha * (x - low);
      smooth += alpha * (low - smooth);
      mix[offset + i] += amplitude * smooth * Math.min(1, i / 80, p / 80, (recording.length - p) / 80);
    }
  }
  let previous = 0, hp = 0, peak = 0, power = 0;
  for (let i = 0; i < n; i++) {
    hp = Math.exp(-265 / rate) * hp + mix[i] - previous;
    previous = mix[i];
    const wet = hp + .105 * (mix[i - Math.round(.034 * rate)] || 0) + .072 * (mix[i - Math.round(.065 * rate)] || 0);
    mix[i] = Math.tanh(wet * 1.8) * Math.min(1, (n - i - 1) / (rate * fade));
    peak = Math.max(peak, Math.abs(mix[i]));
    power += mix[i] ** 2;
  }
  const gain = Math.min(.76 / peak, .118 / Math.sqrt(power / n));
  const wav = Buffer.alloc(44 + 2 * n);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(mix[i] * gain * 32767), 44 + i * 2);
  const base = fileURLToPath(new URL("../public/sfx/production/duel-" + name, import.meta.url));
  writeFileSync(base + ".wav", wav);
  const bitrate = rate === 12000 ? "40k" : rate === 22050 ? "80k" : seconds < .5 ? "56k" : "64k";
  for (const [ext, ...args] of [["ogg", "libvorbis", "-q:a", "4"], ["m4a", "aac", "-b:a", bitrate, "-fflags", "+bitexact"]])
    execFileSync(encoder, ["-hide_banner", "-loglevel", "error", "-y", "-i", base + ".wav", "-c:a", ...args, base + "." + ext]);
}

// The single strike comes after the repeated percussion in the take.
render("strike", .64, [["suno-strike.mp3", 0, 1.08, .69, 4100, 2.46]]);
render("ward", .91, [["suno-ward.mp3", 0, 1.01, .72, 3450, .04]]);
render("vanish", .74, [["suno-ink.mp3", 0, 1.14, .69, 4350, .24]]);
render("renew", 1.13, [["suno-heal.mp3",0,1.08,.69,4200],["cloth3",.01,-.95,.19,1850]]);
render("fire", .82, [["suno-fire.mp3", 0, .98, .73, 4750, 7.98]]);
// Pull the wash inward, then break the crest over a low, slower undertow.
render("water", 1.52, [
  ["suno-tidal-wave.mp3", 0, .96, .67, 5200, .54],
  ["wave_03_cc0-11505__transitking__wavesound.flac", 0, .49, .40, 2400],
  ["wave_02_cc0-11505__transitking__wavesound.flac", .015, .77, .66, 5500],
  ["wave_04_cc0-11505__transitking__wavesound.flac", .36, .77, .43, 4500],
]);
// Keep the air movement after the whistle and before the accent.
render("wind", .77, [["suno-gale.mp3", 0, .86, .34, 2100, 2.65], ["suno-ink.mp3", 0, 1.12, .52, 5500, .09]]);
render("earth", .8, [["suno-collapse.mp3", 0, .83, .7, 1520, .88]]);
render("lightning", .75, [["suno-bolt.mp3", 0, 1.12, .72, 6200, .08]]);
render("flourish", .83, [["suno-win.mp3", 0, 1.06, .65, 5100, 1.622]]);
render("fracture", .53, [["suno-shatter.mp3", 0, .93, .72, 4850]]);
render("collapse", .98, [["suno-collapse.mp3", 0, 1.08, .77, 4400]]);
