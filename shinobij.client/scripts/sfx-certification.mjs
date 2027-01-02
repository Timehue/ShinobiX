import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const productionDir = path.join(root, "public", "sfx", "production");
const enginePath = path.join(root, "src", "lib", "game-audio.ts");
const battleMusicPath = path.join(root, "src", "lib", "pet-music.ts");
const vnScorePath = path.join(root, "src", "lib", "vn-cinematic-score.ts");

const oneShotMax = {
  "arena-gust": 0.42,
  "arena-draw": 0.78,
  "arena-land": 0.73,
  "arena-brace": 0.33,
  "arena-restore": 0.74,
  "arena-bite": 0.28,
  "arena-wing": 0.44,
  "arena-claw": 0.32,
  "arena-ram": 0.4,
  "arena-snarl": 0.68,
  "impact-light": 0.51,
  "impact-heavy": 0.81,
  guard: 0.81,
  evade: 0.61,
  "chakra-positive": 1.41,
  "chakra-negative": 1.51,
  knockout: 1.41,
  "victory-seal": 2.01,
  command: 0.36,
  crowd: 2.41,
  paper: 0.91,
  "foil-tear": 0.91,
  "card-place": 1.11,
  "pack-pop": 0.56,
  reveal: 1.41,
  mythic: 1.81,
  "chapter-seal": 1.21,
  floodbell: 2.31,
  "refuge-bowl": 0.48,
  "quarry-knocks": 1.30,
  omen: 1.31,
  decision: 0.86,
  "battle-transition": 1.61,
};

const ambience = [
  "ambience-shrine",
  "ambience-village",
  "ambience-road",
  "ambience-interior",
  "ambience-hollow",
];

const legacyFiles = [
  "absorb.ogg",
  "buff.ogg",
  "crit.ogg",
  "debuff.ogg",
  "dodge.mp3",
  "dot.ogg",
  "heal.ogg",
  "hit_1.ogg",
  "hit_2.ogg",
  "hit_3.ogg",
  "hit_4.ogg",
  "ko.mp3",
  "shield.mp3",
  "victory.ogg",
];

// The pet attacks share these short air sounds across many moves. Check for
// a stationary whistle without rejecting the brief overtones of a real hit.
// A 50 ms Goertzel window resolves 20 Hz. Three half-overlapping windows
// require the same pitch to dominate for 100 ms at an audible level.
function sustainedWhistle(data, { sampleRate, blockAlign }) {
  if (sampleRate < 8_000 || blockAlign < 2) throw new Error("invalid arena master");
  const n = Math.round(sampleRate / 20);
  const powerFloor = n * (32768 * 0.01) ** 2;
  const samples = new Float64Array(n);
  const streak = new Uint8Array(201);
  for (let start = 0; start + n <= data.length / blockAlign; start += Math.round(n / 2)) {
    let energy = 0;
    for (let i = 0; i < n; i++) {
      samples[i] = data.readInt16LE((start + i) * blockAlign);
      energy += samples[i] ** 2;
    }
    for (let bin = 25; bin < streak.length; bin++) {
      const coefficient = 2 * Math.cos(2 * Math.PI * bin / n);
      let last = 0, prev = 0;
      for (let i = 0; i < n; i++) {
        const next = samples[i] + coefficient * last - prev;
        prev = last;
        last = next;
      }
      const tone = 2 * (last * last + prev * prev - coefficient * last * prev) / n;
      streak[bin] = tone > Math.max(powerFloor, energy * 0.22) ? streak[bin] + 1 : 0;
      if (streak[bin] >= 3) return bin * 20;
    }
  }
  return 0;
}

function parseWav(buffer, checkWhistle = false) {
  if (
    buffer.toString("ascii", 0, 4) !== "RIFF"
    || buffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("not RIFF/WAVE");
  }
  let offset = 12;
  let format;
  let data;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === "fmt ") {
      format = {
        audioFormat: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        blockAlign: buffer.readUInt16LE(start + 12),
        bitsPerSample: buffer.readUInt16LE(start + 14),
      };
    } else if (id === "data") {
      data = buffer.subarray(start, start + size);
    }
    offset = start + size + (size % 2);
  }
  if (!format || !data) throw new Error("missing fmt/data chunk");
  let peak = 0;
  let clipped = 0;
  for (let index = 0; index + 1 < data.length; index += 2) {
    const value = Math.abs(data.readInt16LE(index));
    peak = Math.max(peak, value);
    if (value >= 32767) clipped += 1;
  }
  let edgePeak = 0;
  let seamJump = 0;
  for (let channel = 0; channel < format.channels; channel += 1) {
    const first = data.readInt16LE(channel * 2) / 32768;
    const lastOffset = data.length - format.blockAlign + channel * 2;
    const last = data.readInt16LE(lastOffset) / 32768;
    edgePeak = Math.max(edgePeak, Math.abs(first), Math.abs(last));
    seamJump = Math.max(seamJump, Math.abs(first - last));
  }
  return {
    ...format,
    whistle: checkWhistle ? sustainedWhistle(data, format) : 0,
    duration: data.length / format.blockAlign / format.sampleRate,
    peak: peak / 32768,
    clipped,
    edgePeak,
    seamJump,
  };
}

const failures = [];
const rows = [];
const engine = await fs.readFile(enginePath, "utf8");

for (const [cue, maxDuration] of Object.entries(oneShotMax)) {
  const fileName = `${cue}.wav`;
  const filePath = path.join(productionDir, fileName);
  try {
    const parsed = parseWav(await fs.readFile(filePath), cue.startsWith("arena-"));
    if (parsed.whistle) failures.push(`${cue}: sustained tone near ${parsed.whistle} Hz`);
    rows.push({ cue, kind: "one-shot", ...parsed });
    if (parsed.duration > maxDuration) {
      failures.push(`${cue}: ${parsed.duration.toFixed(3)}s exceeds ${maxDuration}s`);
    }
    if (parsed.channels > 2) failures.push(`${cue}: more than two channels`);
    if (parsed.edgePeak > 0.01) {
      failures.push(`${cue}: fade edge is too hot (${parsed.edgePeak.toFixed(4)})`);
    }
    if (!engine.includes(`/sfx/production/${fileName}`)) {
      failures.push(`${cue}: not referenced by game-audio.ts`);
    }
  } catch (error) {
    failures.push(`${cue}: ${error instanceof Error ? error.message : error}`);
  }
}

for (const cue of ambience) {
  const fileName = `${cue}.wav`;
  const filePath = path.join(productionDir, fileName);
  try {
    const parsed = parseWav(await fs.readFile(filePath));
    rows.push({ cue, kind: "loop", ...parsed });
    if (parsed.duration < 6 || parsed.duration > 14) {
      failures.push(`${cue}: loop duration must be 6–14 seconds`);
    }
    if (parsed.channels !== 2) failures.push(`${cue}: ambience must be stereo`);
    if (parsed.seamJump > 0.05) {
      failures.push(`${cue}: loop seam jump ${parsed.seamJump.toFixed(4)} is too large`);
    }
    if (!engine.includes(`/sfx/production/${fileName}`)) {
      failures.push(`${cue}: not referenced by game-audio.ts`);
    }
  } catch (error) {
    failures.push(`${cue}: ${error instanceof Error ? error.message : error}`);
  }
}

for (const row of rows) {
  if (row.audioFormat !== 1 || row.bitsPerSample !== 16) {
    failures.push(`${row.cue}: expected 16-bit PCM`);
  }
  if (row.sampleRate !== 48_000) {
    failures.push(`${row.cue}: expected 48 kHz, got ${row.sampleRate}`);
  }
  if (row.peak < 0.68 || row.peak > 0.72) {
    failures.push(`${row.cue}: unexpected master peak ${row.peak.toFixed(3)}`);
  }
  if (row.clipped > 0) failures.push(`${row.cue}: contains clipped samples`);
}

// Every WAV master must keep its compressed delivery siblings. game-audio.ts
// fetches .ogg (Vorbis, gapless — the looping ambience beds need that) and falls
// back to .m4a on Safari/iOS, which decodes no Ogg. A missing sibling is not
// fatal at runtime (the loader falls back to the master) but it silently costs a
// player ~12x the bytes, so treat it as a certification failure. Regenerate with
// `node scripts/encode-audio.mjs`.
// A checkout can create the WAV after its siblings. Check the actual
// master and both deliveries against the same fingerprints as check:audio.
const digests = JSON.parse(await fs.readFile(path.join(root, "scripts", "audio-delivery.json"), "utf8"));
for (const row of rows) {
  let masterSize = 0;
  for (const ext of [".wav", ".ogg", ".m4a"]) {
    const name = row.cue + ext;
    try {
      const file = await fs.readFile(path.join(productionDir, name));
      if (createHash("sha256").update(file).digest("hex") !== digests["public/sfx/production/" + name]) {
        failures.push(`${name} has changed since the last encode`);
      }
      if (ext === ".wav") masterSize = file.length;
      else if (file.length >= masterSize) {
        failures.push(`${row.cue}: ${ext} delivery file is not smaller than the .wav master`);
      }
    } catch {
      failures.push(`Missing ${name} (run scripts/encode-audio.mjs)`);
    }
  }
}

for (const file of legacyFiles) {
  try {
    await fs.access(path.join(root, "public", "sfx", file));
    failures.push(`legacy asset still present: public/sfx/${file}`);
  } catch {
    // Expected.
  }
}

const proceduralFiles = [
  "src/lib/pet-sfx.ts",
  "src/lib/chronicle-sfx.ts",
  "src/lib/story-sfx.ts",
  "src/lib/vn-cinematic-sfx.ts",
  "src/lib/pet-music.ts",
  "src/features/intro-cinematic/introCinematicSfx.ts",
];
for (const relative of proceduralFiles) {
  const source = await fs.readFile(path.join(root, relative), "utf8");
  if (/createOscillator|createBuffer\(|noiseBurst|filteredNoise|resonantTone/.test(source)) {
    failures.push(`${relative}: procedural audio generator reintroduced`);
  }
}

// The visible speaker control is a true master switch, not merely an SFX
// preference. Keep hard-stop guards on all three playback owners so a pending
// play() promise or an ambience crossfade cannot leak audio after mute.
const battleMusic = await fs.readFile(battleMusicPath, "utf8");
const vnScore = await fs.readFile(vnScorePath, "utf8");
const battlePlaybackStart = battleMusic.indexOf("function syncBattlePlayback");
const battlePlaybackEnd = battleMusic.indexOf("\n}", battlePlaybackStart);
const battlePlayback = battlePlaybackStart >= 0 && battlePlaybackEnd > battlePlaybackStart
  ? battleMusic.slice(battlePlaybackStart, battlePlaybackEnd) : "";
if (
  !/const blocked = isAudioMuted\(\) \|\| isAudioBackgrounded\(\)/.test(battlePlayback)
  || !/audioEl\.muted = blocked/.test(battlePlayback)
  || !/if \(blocked\) \{[\s\S]*?audioEl\.pause\(\)/.test(battlePlayback)
) {
  failures.push("pet-music.ts: battle music is not hard-muted and paused by the master switch");
}
if (!/currentTheme !== null && audioEl\.src/.test(battlePlayback)) {
  failures.push("pet-music.ts: unmute can revive a stopped/stale battle track");
}
if (!/deck\.muted = muted/.test(vnScore) || !/decks\.forEach\(\(deck\) => deck\.pause\(\)\)/.test(vnScore)) {
  failures.push("vn-cinematic-score.ts: story score is not hard-muted and paused");
}
if (
  !/master\.gain\.setValueAtTime\(0, context\.currentTime\)/.test(engine)
  || !/stopAllVoices\(\)/.test(engine)
  || !/stopAmbienceImmediately\(active\)/.test(engine)
) {
  failures.push("game-audio.ts: SFX/ambience bus is not silenced immediately by master mute");
}

console.table(
  rows.map((row) => ({
    cue: row.cue,
    kind: row.kind,
    channels: row.channels,
    seconds: row.duration.toFixed(2),
    peak: row.peak.toFixed(3),
  })),
);

if (failures.length) {
  console.error(`\nSFX certification failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`\nSFX certification passed: ${rows.length} mastered cues.`);
