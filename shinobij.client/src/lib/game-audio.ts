import {
  isAudioMuted,
  getAudioVolume,
  subscribeAudioMute,
} from "./pet-music";
import { sfxDeliveryPath } from "./audio-delivery";
import { isAudioBackgrounded, subscribeAudioLifecycle } from "./audio-lifecycle";

export type GameSfxCue =
  | "arena-gust"
  | "arena-draw"
  | "arena-land"
  | "arena-brace"
  | "arena-restore"
  | "arena-bite"
  | "arena-wing"
  | "arena-claw"
  | "arena-ram"
  | "arena-snarl"
  | "duel-flourish"
  | "duel-fracture"
  | "duel-collapse"
  | "duel-fire"
  | "duel-water"
  | "duel-wind"
  | "duel-earth"
  | "duel-lightning"
  | "duel-strike"
  | "duel-ward"
  | "duel-vanish"
  | "duel-renew"
  | "impact-light"
  | "impact-heavy"
  | "guard"
  | "evade"
  | "chakra-positive"
  | "chakra-negative"
  | "knockout"
  | "victory-seal"
  | "command"
  | "crowd"
  | "paper"
  | "foil-tear"
  | "card-place"
  | "pack-pop"
  | "reveal"
  | "mythic"
  | "chapter-seal"
  | "floodbell"
  | "refuge-bowl"
  | "quarry-knocks"
  | "omen"
  | "decision"
  | "battle-transition";

export type GameAmbienceCue =
  | "ambience-shrine"
  | "ambience-village"
  | "ambience-road"
  | "ambience-interior"
  | "ambience-hollow";

type AudioCueDefinition = {
  path: string;
  gain: number;
  group: "impact" | "movement" | "status" | "terminal" | "ritual" | "story" | "duel";
  cooldownMs: number;
  voiceLimit: number;
  rateJitter?: number;
};

// The release packer reads this table as data. Keep each cue a literal.
const SFX_DEFINITIONS: Record<GameSfxCue, AudioCueDefinition> = {
  "arena-gust": { path: "/sfx/production/arena-gust.wav", gain: 0.16, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "arena-draw": { path: "/sfx/production/arena-draw.wav", gain: 0.19, group: "duel", cooldownMs: 600, voiceLimit: 3 },
  "arena-land": { path: "/sfx/production/arena-land.wav", gain: 0.32, group: "duel", cooldownMs: 410, voiceLimit: 3 },
  "arena-brace": { path: "/sfx/production/arena-brace.wav", gain: 0.23, group: "duel", cooldownMs: 180, voiceLimit: 3 },
  "arena-restore": { path: "/sfx/production/arena-restore.wav", gain: 0.18, group: "duel", cooldownMs: 310, voiceLimit: 3 },
  "arena-bite": { path: "/sfx/production/arena-bite.wav", gain: 0.3, group: "duel", cooldownMs: 120, voiceLimit: 3, rateJitter: 0.02 },
  "arena-wing": { path: "/sfx/production/arena-wing.wav", gain: 0.2, group: "duel", cooldownMs: 180, voiceLimit: 3, rateJitter: 0.024 },
  "arena-claw": { path: "/sfx/production/arena-claw.wav", gain: 0.28, group: "duel", cooldownMs: 145, voiceLimit: 3, rateJitter: 0.018 },
  "arena-ram": { path: "/sfx/production/arena-ram.wav", gain: 0.295, group: "duel", cooldownMs: 160, voiceLimit: 3, rateJitter: 0.018 },
  "arena-snarl": { path: "/sfx/production/arena-snarl.wav", gain: 0.155, group: "duel", cooldownMs: 1700, voiceLimit: 3, rateJitter: 0.012 },
  "duel-flourish": { path: "/sfx/production/duel-flourish.wav", gain: 0.21, group: "duel", cooldownMs: 450, voiceLimit: 3 },
  "duel-fracture": { path: "/sfx/production/duel-fracture.wav", gain: 0.275, group: "duel", cooldownMs: 140, voiceLimit: 3, rateJitter: 0.016 },
  "duel-collapse": { path: "/sfx/production/duel-collapse.wav", gain: 0.31, group: "duel", cooldownMs: 360, voiceLimit: 3, rateJitter: 0.012 },
  "duel-fire": { path: "/sfx/production/duel-fire.wav", gain: 0.22, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "duel-water": { path: "/sfx/production/duel-water.wav", gain: 0.205, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "duel-wind": { path: "/sfx/production/duel-wind.wav", gain: 0.19, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "duel-earth": { path: "/sfx/production/duel-earth.wav", gain: 0.235, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "duel-lightning": { path: "/sfx/production/duel-lightning.wav", gain: 0.2, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "duel-strike": { path: "/sfx/production/duel-strike.wav", gain: 0.23, group: "duel", cooldownMs: 320, voiceLimit: 3, rateJitter: 0.014 },
  "duel-ward": { path: "/sfx/production/duel-ward.wav", gain: 0.15, group: "duel", cooldownMs: 580, voiceLimit: 3 },
  "duel-vanish": { path: "/sfx/production/duel-vanish.wav", gain: 0.16, group: "duel", cooldownMs: 360, voiceLimit: 3, rateJitter: 0.012 },
  "duel-renew": { path: "/sfx/production/duel-renew.wav", gain: 0.14, group: "duel", cooldownMs: 150, voiceLimit: 3, rateJitter: 0.017 },
  "impact-light": {
    path: "/sfx/production/impact-light.wav",
    gain: 0.34,
    group: "impact",
    cooldownMs: 72,
    voiceLimit: 2,
    rateJitter: 0.028,
  },
  "impact-heavy": {
    path: "/sfx/production/impact-heavy.wav",
    gain: 0.42,
    group: "impact",
    cooldownMs: 100,
    voiceLimit: 2,
    rateJitter: 0.018,
  },
  guard: {
    path: "/sfx/production/guard.wav",
    gain: 0.3,
    group: "impact",
    cooldownMs: 120,
    voiceLimit: 2,
    rateJitter: 0.012,
  },
  evade: {
    path: "/sfx/production/evade.wav",
    gain: 0.18,
    group: "movement",
    cooldownMs: 150,
    voiceLimit: 1,
    rateJitter: 0.025,
  },
  "chakra-positive": {
    path: "/sfx/production/chakra-positive.wav",
    gain: 0.15,
    group: "status",
    cooldownMs: 280,
    voiceLimit: 1,
  },
  "chakra-negative": {
    path: "/sfx/production/chakra-negative.wav",
    gain: 0.14,
    group: "status",
    cooldownMs: 280,
    voiceLimit: 1,
  },
  knockout: {
    path: "/sfx/production/knockout.wav",
    gain: 0.38,
    group: "terminal",
    cooldownMs: 900,
    voiceLimit: 1,
  },
  "victory-seal": {
    path: "/sfx/production/victory-seal.wav",
    gain: 0.2,
    group: "terminal",
    cooldownMs: 1_500,
    voiceLimit: 1,
  },
  command: {
    path: "/sfx/production/command.wav",
    gain: 0.12,
    group: "ritual",
    cooldownMs: 180,
    voiceLimit: 1,
    rateJitter: 0.012,
  },
  crowd: {
    path: "/sfx/production/crowd.wav",
    gain: 0.1,
    group: "terminal",
    cooldownMs: 5_000,
    voiceLimit: 1,
  },
  paper: {
    path: "/sfx/production/paper.wav",
    gain: 0.11,
    group: "ritual",
    cooldownMs: 220,
    voiceLimit: 1,
    rateJitter: 0.018,
  },
  "foil-tear": {
    path: "/sfx/production/foil-tear.wav",
    gain: 0.17,
    group: "ritual",
    cooldownMs: 500,
    voiceLimit: 1,
  },
  "card-place": {
    path: "/sfx/production/card-place.wav",
    gain: 0.12,
    group: "ritual",
    cooldownMs: 140,
    voiceLimit: 2,
    rateJitter: 0.02,
  },
  "pack-pop": {
    path: "/sfx/production/pack-pop.wav",
    gain: 0.14,
    group: "ritual",
    cooldownMs: 500,
    voiceLimit: 1,
  },
  reveal: {
    path: "/sfx/production/reveal.wav",
    gain: 0.15,
    group: "ritual",
    cooldownMs: 360,
    voiceLimit: 1,
  },
  mythic: {
    path: "/sfx/production/mythic.wav",
    gain: 0.13,
    group: "ritual",
    cooldownMs: 1_000,
    voiceLimit: 1,
  },
  "chapter-seal": {
    path: "/sfx/production/chapter-seal.wav",
    gain: 0.17,
    group: "story",
    cooldownMs: 700,
    voiceLimit: 1,
  },
  floodbell: {
    path: "/sfx/production/floodbell.wav",
    gain: 0.34,
    group: "story",
    cooldownMs: 1800,
    voiceLimit: 1,
  },
  "refuge-bowl": {
    path: "/sfx/production/refuge-bowl.wav",
    gain: 0.23,
    group: "story",
    cooldownMs: 400,
    voiceLimit: 1,
  },
  "quarry-knocks": {
    path: "/sfx/production/quarry-knocks.wav",
    gain: 0.30,
    group: "story",
    cooldownMs: 4500,
    voiceLimit: 1,
  },
  omen: {
    path: "/sfx/production/omen.wav",
    gain: 0.15,
    group: "story",
    cooldownMs: 650,
    voiceLimit: 1,
  },
  decision: {
    path: "/sfx/production/decision.wav",
    gain: 0.13,
    group: "story",
    cooldownMs: 300,
    voiceLimit: 1,
  },
  "battle-transition": {
    path: "/sfx/production/battle-transition.wav",
    gain: 0.24,
    group: "story",
    cooldownMs: 800,
    voiceLimit: 1,
  },
};

const AMBIENCE_PATHS: Record<GameAmbienceCue, string> = {
  "ambience-shrine": "/sfx/production/ambience-shrine.wav",
  "ambience-village": "/sfx/production/ambience-village.wav",
  "ambience-road": "/sfx/production/ambience-road.wav",
  "ambience-interior": "/sfx/production/ambience-interior.wav",
  "ambience-hollow": "/sfx/production/ambience-hollow.wav",
};

type Voice = {
  source: AudioBufferSourceNode;
  level: AudioParam;
  endsAt: number;
  channel?: string;
  priority: number;
};

type AmbienceVoice = {
  cue: GameAmbienceCue;
  source: AudioBufferSourceNode;
  gain: GainNode;
};

let context: AudioContext | null = null;
let master: GainNode | null = null;
let limiter: DynamicsCompressorNode | null = null;
let unsubscribeMute: (() => void) | null = null;
let unsubscribeLifecycle: (() => void) | null = null;
let playbackGeneration = 0;
let ambienceGeneration = 0;
let ambienceRequest: GameAmbienceCue | null = null;
let ambienceOptions: { gain?: number; fadeMs?: number } = {};
let ambienceVoice: AmbienceVoice | null = null;
const ambienceSources = new Set<AmbienceVoice>();

const MASTER_GAIN = 0.92;
const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<AudioBuffer | null>>();
const lastPlayedAt = new Map<GameSfxCue, number>();
const voicesByGroup = new Map<AudioCueDefinition["group"], Voice[]>();
const voicesByChannel = new Map<string, Voice>();

export function shouldPreemptGameSfxChannel(incomingPriority: number, incumbentPriority: number): boolean {
  return incomingPriority >= incumbentPriority;
}

type SfxOptions = {
  gain?: number;
  playbackRate?: number;
  pan?: number;
  channel?: string;
  priority?: number;
  /** Allow a shared impact sample to accompany a duel on media-only players. */
  nativeFallback?: boolean;
  /** Fade to silence by this performance.now() deadline, even after a late decode. */
  fadeBy?: number;
  /** Shared AudioContext time in seconds for layers of a single impact. */
  startAt?: number;
  delayMs?: number;
  signal?: AbortSignal;
};

/** Leave one output buffer for both layers to reach the audio renderer.
 * Native media uses its already prepared voices at the impact itself. */
export function duelImpactTime() {
  return context ? context.currentTime + .012 : undefined;
}

function contextClass() {
  return window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}
function cueRate(definition: AudioCueDefinition, rate = 1) {
  const jitter = definition.rateJitter ? (Math.random() * 2 - 1) * definition.rateJitter : 0;
  return Math.max(.85, Math.min(1.15, rate + jitter));
}

// Some embedded browsers can play media files but expose no Web Audio
// mixer. Use the same recordings and settings only on those browsers.
// Never start a second player over a suspended or muted audio context.
function mediaOnly() {
  return typeof window !== "undefined" && !context && !contextClass() && typeof Audio === "function";
}
export { mediaOnly as usesNativeDuelAudio };
const mediaVoices = new Map<() => void, () => void>();
const mediaChannels = new Map<string, { priority: number; stop: () => void }>();
function watchDuelMedia() {
  unsubscribeMute ??= subscribeAudioMute(syncDuelMedia);
  unsubscribeLifecycle ??= subscribeAudioLifecycle(syncDuelMedia);
}
function syncDuelMedia() {
  if (isAudioMuted() || isAudioBackgrounded()) discardPreparedDuelMedia();
  for (const sync of mediaVoices.values()) sync();
}
// Some embedded players request a second copy on assigning src and miss
// contact. Keep one local URL per prepared cue for the document's lifetime.
// Priming the file alone never creates a decoder.
const primedDuelMedia = new Map<string, string>();
function primeDuelMedia(path: string) {
  const url = sfxDeliveryPath(path);
  if (primedDuelMedia.has(url) || typeof fetch !== "function") return;
  primedDuelMedia.set(url, url);
  void fetch(url).then(async response => {
    if (!response.ok) { primedDuelMedia.delete(url); return; }
    const blob = await response.blob();
    if (primedDuelMedia.has(url)) primedDuelMedia.set(url, URL.createObjectURL(blob));
  }).catch(() => primedDuelMedia.delete(url));
}

// On fast playback even a local decoder can take longer than the windup.
// Keep the next resolved action separate, including when both use the
// same cue. Abandoning a transcript releases its unused muted players.
let nextDuelSounds = new Map<string, HTMLAudioElement>();
let upcomingDuelSounds = new WeakMap<object, typeof nextDuelSounds>();
function discardPreparedDuelMedia() {
  nextDuelSounds.clear();
  upcomingDuelSounds = new WeakMap();
}
function mutedPlayer() {
  const el = new Audio();
  el.muted = true;
  el.preload = "auto";
  return el;
}
export function prepareDuelAction(action?: object, ahead = false) {
  if (!mediaOnly()) return;
  if (isAudioMuted() || isAudioBackgrounded()) return;
  watchDuelMedia();
  const batch = (action && upcomingDuelSounds.get(action)) ?? new Map<string, HTMLAudioElement>();
  if (ahead && action) upcomingDuelSounds.set(action, batch);
  else {
    nextDuelSounds = batch;
    if (action) upcomingDuelSounds.delete(action);
  }
  return (cue: GameSfxCue) => {
    const path = SFX_DEFINITIONS[cue].path;
    const url = primedDuelMedia.get(sfxDeliveryPath(path));
    if (!url?.startsWith("blob:") || batch.has(path)) return;
    try {
      const el = mutedPlayer();
      el.src = url;
      batch.set(path, el);
    } catch { /* The contact can still request the delivered file directly. */ }
  };
}

// A rejected windup or hit must not silence a finishing blow that uses
// the same sample. Exclusive channels reserve it only after winning priority.
function reserveSfx(cue: GameSfxCue) {
  const now = performance.now();
  if (now - (lastPlayedAt.get(cue) ?? -Infinity) < SFX_DEFINITIONS[cue].cooldownMs) return false;
  lastPlayedAt.set(cue, now);
  return true;
}

function playDuelMedia(cue: GameSfxCue, options: SfxOptions) {
  const definition = SFX_DEFINITIONS[cue];
  const { signal, delayMs = 0, channel, priority = 0, fadeBy = Infinity } = options;
  const replacing = channel && mediaChannels.has(channel);
  if (mediaVoices.size - (replacing ? 1 : 0) >= definition.voiceLimit) return;
  const { path } = definition;
  let el: HTMLAudioElement;
  try {
    el = nextDuelSounds.get(path) ?? mutedPlayer();
    nextDuelSounds.delete(path);
  } catch { return; }
  const gain = definition.gain * Math.max(0, Math.min(2, options.gain ?? 1));
  const due = performance.now() + delayMs;
  let timer = 0, expiry = 0;
  const stop = () => {
    if (!mediaVoices.delete(stop)) return;
    if (channel && mediaChannels.get(channel)?.stop === stop) mediaChannels.delete(channel);
    window.clearTimeout(timer);
    window.clearTimeout(expiry);
    signal?.removeEventListener("abort", stop);
    el.onended = el.onplaying = null;
    el.muted = true;
    el.pause();
  };
  const sync = () => {
    if (isAudioMuted() || isAudioBackgrounded()) return stop();
    // Centre the mono sample at the same per-speaker level as the panner.
    const volume = MASTER_GAIN * getAudioVolume() * gain * Math.SQRT1_2
      * Math.max(0, Math.min(1, (fadeBy - performance.now()) / 150));
    try { el.volume = volume; } catch { return stop(); }
    // Fixed-volume players must never turn a soft cue into a full-volume hit.
    if (!Number.isFinite(el.volume) || el.volume > volume + .001) stop();
  };
  // Keep watching between cues so a pageshow after a stop restores sound.
  watchDuelMedia();
  mediaVoices.set(stop, sync);
  signal?.addEventListener("abort", stop, { once: true });
  const started = () => {
    if (!mediaVoices.has(stop)) return;
    signal?.removeEventListener("abort", stop);
    window.clearTimeout(expiry);
    // A disconnected media device may never deliver 'ended'.
    expiry = window.setTimeout(stop, 5000);
  };
  el.onplaying = started;
  el.onended = stop;
  const rate = cueRate(definition, options.playbackRate);
  const play = (url: string) => {
    if (!mediaVoices.has(stop)) return;
    if (signal?.aborted || performance.now() - due > 180) return stop();
    sync();
    if (!mediaVoices.has(stop)) return;
    try {
      // Request playback at contact. Waiting for a separate canplay event
      // can lose the entire cue when the main thread is rendering a summon.
      // Reassigning a prepared URL would discard the decoded attack.
      if (el.src !== url) el.src = url;
      else if (el.currentTime > 0) el.currentTime = 0;
      el.preservesPitch = false;
      el.defaultPlaybackRate = el.playbackRate = rate;
      el.muted = false;
      void el.play().catch(error => {
        // Only a failed recording can fall back to the WAV. Respect blocked
        // playback, cancellation and the original impact deadline.
        if (url !== path && error?.name !== "NotAllowedError" &&
            (el.error || error?.name === "NotSupportedError")) play(path);
        else stop();
      });
    } catch { stop(); }
  };
  const begin = () => {
    if (!mediaVoices.has(stop)) return;
    if (channel) {
      // Only pre-empt at playback time. Cancelling a pending cue keeps
      // the current sound intact, even with a delayed native decoder.
      const prior = mediaChannels.get(channel);
      if (prior && !shouldPreemptGameSfxChannel(priority, prior.priority)) return stop();
      if (!reserveSfx(cue)) return stop();
      prior?.stop();
      mediaChannels.set(channel, { priority, stop });
    }
    // Once the delayed start has fired, reuse its timer for the release.
    if (Number.isFinite(fadeBy)) {
      const settle = () => {
        const left = fadeBy - performance.now();
        if (left <= 0) return stop();
        if (left < 150) sync();
        if (mediaVoices.has(stop)) timer = window.setTimeout(settle, Math.max(12, left - 150));
      };
      settle();
    }
    const delivery = sfxDeliveryPath(path);
    play(primedDuelMedia.get(delivery) ?? delivery);
  };
  expiry = window.setTimeout(() => {
    // The native decoder can be playing before its event reaches JS.
    if (!el.paused && (el.currentTime > 0 || el.readyState >= 3)) started();
    else stop();
  }, delayMs + 180);
  if (delayMs) timer = window.setTimeout(begin, delayMs);
  else begin();
}

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!context) {
      const Context = contextClass();
      if (!Context) return null;
      context = new Context();

      master = context.createGain();
      master.gain.value = isAudioMuted() || isAudioBackgrounded() ? 0 : MASTER_GAIN * getAudioVolume();

      limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -5;
      limiter.knee.value = 8;
      limiter.ratio.value = 3;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.14;

      master.connect(limiter);
      limiter.connect(context.destination);

      const syncPlayback = () => {
        playbackGeneration += 1;
        ambienceGeneration += 1;
        if (isAudioMuted() || isAudioBackgrounded()) {
          // Zero the bus before stopping sources. This makes the master switch
          // instantaneous even when an ambience loop was mid-crossfade.
          if (master && context) {
            master.gain.cancelScheduledValues(context.currentTime);
            master.gain.setValueAtTime(0, context.currentTime);
          }
          ambienceVoice = null;
          for (const active of ambienceSources) stopAmbienceImmediately(active);
          stopAllVoices();
          if (isAudioBackgrounded()) void context?.suspend().catch(() => {});
        } else {
          if (master && context) {
            master.gain.cancelScheduledValues(context.currentTime);
            master.gain.setValueAtTime(MASTER_GAIN * getAudioVolume(), context.currentTime);
          }
          if (context?.state === "suspended") {
            void context.resume().catch(() => {});
          }
          if (ambienceRequest && !ambienceVoice) {
            startGameAmbience(ambienceRequest, ambienceOptions);
          }
        }
      };
      unsubscribeMute = subscribeAudioMute(syncPlayback);
      unsubscribeLifecycle = subscribeAudioLifecycle(syncPlayback);
    }
    if (context.state === "suspended" && !isAudioMuted() && !isAudioBackgrounded()) {
      void context.resume().catch(() => {});
    }
    return context;
  } catch {
    return null;
  }
}

/*
 * Delivery format. The authored masters under public/sfx/production are 48 kHz
 * 16-bit WAV. Positional creature sounds are mono so the battle can place
 * them at the attacker or target. scripts/encode-audio.mjs writes .ogg (Vorbis)
 * and .m4a (AAC) siblings for every master. sfxDeliveryPath picks whichever
 * this browser can decode. See lib/audio-delivery.ts for
 * why Vorbis wins where it is available (it is gapless, which the looping
 * ambience beds depend on) and why WebKit gets AAC.
 *
 * The .wav masters stay shipped and stay last in the chain, so a browser that
 * decodes neither codec — or a deploy where the siblings went missing — still
 * gets sound rather than silence.
 */
async function decodeFrom(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  return await ctx.decodeAudioData(await response.arrayBuffer());
}

async function loadBuffer(path: string): Promise<AudioBuffer | null> {
  const cached = buffers.get(path);
  if (cached) return cached;
  const pending = loading.get(path);
  if (pending) return pending;

  const ctx = audioContext();
  if (!ctx) return null;
  const request = (async () => {
    try {
      // Cache under the master path so the chosen delivery format stays an
      // implementation detail of this module.
      const delivery = sfxDeliveryPath(path);
      let buffer = await decodeFrom(ctx, delivery).catch(() => null);
      if (!buffer && delivery !== path) {
        buffer = await decodeFrom(ctx, path).catch(() => null);
      }
      if (!buffer) return null;
      buffers.set(path, buffer);
      return buffer;
    } finally {
      // Always clear the in-flight entry: a stuck one would pin this cue to a
      // resolved-null promise for the rest of the session.
      loading.delete(path);
    }
  })();
  loading.set(path, request);
  return request;
}

function output(c: AudioContext): AudioNode {
  return master ?? c.destination;
}

// A mounted street owns only its sources. The existing master, volume,
// limiter and page lifecycle continue to own all of the game's output.
export function villageAudioBus() {
  if (isAudioMuted() || isAudioBackgrounded()) return;
  const ctx = audioContext();
  if (!ctx) return;
  return {
    context: ctx,
    output: output(ctx),
    listen(listener: () => void) {
      const mute = subscribeAudioMute(listener);
      const visibility = subscribeAudioLifecycle(listener);
      return () => { mute(); visibility(); };
    },
  };
}

function activeVoices(definition: AudioCueDefinition, now: number): Voice[] {
  const voices = voicesByGroup.get(definition.group) ?? [];
  const connected = voices.filter(voice => voice.endsAt > now);
  voicesByGroup.set(definition.group, connected);
  return connected;
}

function stopAllVoices(): void {
  for (const voices of voicesByGroup.values()) {
    for (const voice of voices) {
      try {
        voice.source.stop();
      } catch {
        // Already stopped.
      }
    }
  }
  voicesByGroup.clear();
  voicesByChannel.clear();
}

function startSfx(
  cue: GameSfxCue,
  buffer: AudioBuffer,
  when: number,
  { gain: gainScale = 1, playbackRate, pan = 0, channel, priority = 0, signal, fadeBy = Infinity }: SfxOptions,
): void {
  const ctx = audioContext();
  if (!ctx || isAudioMuted() || isAudioBackgrounded()) return;
  const end = ctx.currentTime + (fadeBy - performance.now()) / 1000;
  if (end <= Math.max(ctx.currentTime, when)) return;
  const definition = SFX_DEFINITIONS[cue];
  const incumbent = channel ? voicesByChannel.get(channel) : undefined;
  const stillActive = incumbent && incumbent.endsAt > ctx.currentTime;
  if (stillActive && !shouldPreemptGameSfxChannel(priority, incumbent.priority)) return;
  if (channel && !reserveSfx(cue)) return;
  if (channel && incumbent) {
    try {
      // An instantaneous cut through a loud sample clicks. Hand the channel
      // over at silence, within one frame and without overlapping sources.
      if (stillActive) {
        const end = ctx.currentTime + .006;
        incumbent.level.setValueAtTime(incumbent.level.value, ctx.currentTime);
        incumbent.level.linearRampToValueAtTime(0, end);
        incumbent.source.stop(end);
        when = Math.max(when, end);
      } else incumbent.source.stop();
    } catch {
      // The ended handler may have won this race.
    }
    voicesByChannel.delete(channel);
    for (const [group, groupVoices] of voicesByGroup) {
      voicesByGroup.set(group, groupVoices.filter((voice) => voice !== incumbent));
    }
  }
  const voices = activeVoices(definition, ctx.currentTime);
  if (voices.length >= definition.voiceLimit) return;

  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.value = cueRate(definition, playbackRate);
  gain.gain.value = definition.gain * Math.max(0, Math.min(2, gainScale));
  source.connect(gain);
  const panner = typeof ctx.createStereoPanner === "function"
    ? ctx.createStereoPanner()
    : null;
  if (panner) {
    panner.pan.value = Math.max(-0.65, Math.min(0.65, pan));
    gain.connect(panner);
    panner.connect(output(ctx));
  } else {
    gain.connect(output(ctx));
  }

  const delay = Math.max(0, when - ctx.currentTime);
  const start = ctx.currentTime + delay;
  const naturalEnd = start + buffer.duration / source.playbackRate.value;
  if (naturalEnd > end) {
    gain.gain.setValueAtTime(gain.gain.value, Math.max(start, end - .15));
    gain.gain.linearRampToValueAtTime(0, end);
  }
  const voice = { source, level: gain.gain, channel, priority, endsAt: Math.min(naturalEnd, end) };
  voices.push(voice);
  voicesByGroup.set(definition.group, voices);
  if (channel) voicesByChannel.set(channel, voice);
  const cancelPending = () => {
    if (ctx.currentTime < when) source.stop();
  };
  if (delay) signal?.addEventListener("abort", cancelPending, { once: true });
  source.addEventListener("ended", () => {
    signal?.removeEventListener("abort", cancelPending);
    source.disconnect();
    gain.disconnect();
    panner?.disconnect();
    const groupVoices = voicesByGroup.get(definition.group);
    if (groupVoices) {
      voicesByGroup.set(
        definition.group,
        groupVoices.filter((candidate) => candidate !== voice),
      );
    }
    if (channel && voicesByChannel.get(channel) === voice) voicesByChannel.delete(channel);
  });
  if (delay) source.start(when);
  else source.start();
  if (naturalEnd > end) source.stop(end);
}

/** Play a short sound worked out in code instead of downloaded. The samples are kept after the first play. */
export function playSynthSfx(key: string, sampleRate: number, render: () => Float32Array, options: { gain?: number; playbackRate?: number } = {}): void {
  if (isAudioMuted() || isAudioBackgrounded() || mediaOnly()) return;
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
    return;
  }
  let buffer = buffers.get("synth:" + key);
  if (!buffer) {
    const samples = render();
    buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);
    buffers.set("synth:" + key, buffer);
  }
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.value = options.playbackRate ?? 1;
  gain.gain.value = options.gain ?? 1;
  source.connect(gain);
  gain.connect(output(ctx));
  source.addEventListener("ended", () => { source.disconnect(); gain.disconnect(); });
  source.start();
}

const DEFAULT_PRIME_CUES: Array<GameSfxCue | GameAmbienceCue> = [
  "impact-light",
  "command",
  "paper",
];

export function primeGameAudio(
  cues: Array<GameSfxCue | GameAmbienceCue> = DEFAULT_PRIME_CUES,
  includeNativeImpacts = false,
): void {
  if (isAudioMuted() || isAudioBackgrounded()) return;
  if (mediaOnly()) {
    for (const cue of cues) {
      if (cue.startsWith("ambience-")) continue;
      const definition = SFX_DEFINITIONS[cue as GameSfxCue];
      if (definition.group === "duel" || (includeNativeImpacts && definition.group === "impact")) primeDuelMedia(definition.path);
    }
    return;
  }
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  for (const cue of cues) {
    if (cue.startsWith("ambience-")) {
      void loadBuffer(AMBIENCE_PATHS[cue as GameAmbienceCue]);
      continue;
    }
    const definition = SFX_DEFINITIONS[cue as GameSfxCue];
    void loadBuffer(definition.path);
  }
  if (ambienceRequest && !ambienceVoice) {
    startGameAmbience(ambienceRequest, ambienceOptions);
  }
}

export function playGameSfx(
  cue: GameSfxCue,
  options: SfxOptions = {},
): void {
  if (isAudioMuted() || isAudioBackgrounded() || options.signal?.aborted) return;
  const definition = SFX_DEFINITIONS[cue];
  if (!options.channel && !reserveSfx(cue)) return;
  if ((definition.group === "duel" || options.nativeFallback) && mediaOnly()) return playDuelMedia(cue, options);

  // Anchor a layered impact to the audio clock. A slow render or an
  // asynchronous decode must not add another frame to the second transient.
  const when = options.startAt ?? (options.delayMs ? (audioContext()?.currentTime ?? 0) + options.delayMs / 1000 : 0);
  const path = definition.path;
  const cached = buffers.get(path);
  if (cached) {
    startSfx(cue, cached, when, options);
    return;
  }

  const requestedAt = performance.now();
  const generation = playbackGeneration;
  void loadBuffer(path).then((buffer) => {
    if (!buffer || options.signal?.aborted || generation !== playbackGeneration || performance.now() - requestedAt > 180) return;
    startSfx(cue, buffer, when, options);
  });
}

function fadeOutAmbience(active: AmbienceVoice, fadeMs: number): void {
  const ctx = context;
  if (!ctx) return;
  const now = ctx.currentTime;
  active.gain.gain.cancelScheduledValues(now);
  active.gain.gain.setValueAtTime(
    Math.max(0.0001, active.gain.gain.value),
    now,
  );
  active.gain.gain.exponentialRampToValueAtTime(
    0.0001,
    now + fadeMs / 1_000,
  );
  window.setTimeout(() => {
    stopAmbienceImmediately(active);
  }, fadeMs + 80);
}

function stopAmbienceImmediately(active: AmbienceVoice): void {
  if (!ambienceSources.delete(active)) return;
  try {
    active.source.stop();
  } catch {
    // Already stopped.
  }
  active.source.disconnect();
  active.gain.disconnect();
}

export function startGameAmbience(
  cue: GameAmbienceCue,
  options: { gain?: number; fadeMs?: number } = {},
): void {
  ambienceRequest = cue;
  ambienceOptions = options;
  const generation = ++ambienceGeneration;
  if (isAudioMuted() || isAudioBackgrounded()) return;
  const ctx = audioContext();
  if (!ctx) return;
  if (ambienceVoice?.cue === cue) return;
  const gainTarget = Math.max(0.01, Math.min(0.14, options.gain ?? 0.055));
  const fadeMs = Math.max(120, options.fadeMs ?? 900);
  void loadBuffer(AMBIENCE_PATHS[cue]).then((buffer) => {
    if (!buffer || generation !== ambienceGeneration || ambienceRequest !== cue || isAudioMuted() || isAudioBackgrounded()) return;
    if (ambienceVoice) fadeOutAmbience(ambienceVoice, fadeMs);

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      gainTarget,
      ctx.currentTime + fadeMs / 1_000,
    );
    source.connect(gain);
    gain.connect(output(ctx));
    source.start();
    ambienceVoice = { cue, source, gain };
    ambienceSources.add(ambienceVoice);
  });
}

export function stopGameAmbience(fadeMs = 700): void {
  ambienceGeneration += 1;
  ambienceRequest = null;
  ambienceOptions = {};
  const active = ambienceVoice;
  ambienceVoice = null;
  if (active) {
    if (isAudioMuted() || isAudioBackgrounded()) stopAmbienceImmediately(active);
    else fadeOutAmbience(active, Math.max(80, fadeMs));
  }
}

// Keep module teardown explicit for hot reload without adding duplicate mute
// listeners. Production bundles never call this path.
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    unsubscribeMute?.();
    unsubscribeMute = null;
    unsubscribeLifecycle?.();
    unsubscribeLifecycle = null;
    for (const stop of mediaVoices.keys()) stop();
    for (const url of primedDuelMedia.values()) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    primedDuelMedia.clear();
    discardPreparedDuelMedia();
    stopGameAmbience(80);
    for (const active of ambienceSources) stopAmbienceImmediately(active);
    stopAllVoices();
  });
}
