import assert from "node:assert/strict";
import test from "node:test";
import { resetAudioDeliveryProbe } from "./audio-delivery";
import { playGameSfx, prepareDuelAction, primeGameAudio } from "./game-audio";
import { playArenaHit } from "./arena-sounds";
import { setAudioMuted, setAudioVolume } from "./pet-music";

test("duel media on browsers without Web Audio stays quiet until impact and respects the player", async t => {
  const players: Player[] = [];
  const settings = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const requests: string[] = [];
  let fixedVolume = false;
  let supportsAac = false;
  let deferredPlaying = false;
  class Player {
    src = "";
    readyState = 3;
    currentTime = 0;
    muted = false;
    volume = 1;
    plays = 0;
    paused = true;
    playbackRate = 1;
    preservesPitch = true;
    onplaying?: () => void;
    onended?: () => void;
    constructor() {
      if (fixedVolume) Object.defineProperty(this, "volume", { get: () => 1, set: () => {} });
      players.push(this);
    }
    play() {
      this.plays++;
      if (this.src.endsWith("collapse.m4a"))
        return Promise.reject(new DOMException("Missing", "NotSupportedError"));
      if (this.src.endsWith("vanish.m4a"))
        return Promise.reject(new DOMException("Blocked", "NotAllowedError"));
      this.paused = false;
      if (!deferredPlaying) this.onplaying?.();
      return Promise.resolve();
    }
    pause() { this.paused = true; }
  }

  const mocks = {
    Audio: Player,
    fetch: async (url: string) => {
      requests.push(url);
      return { ok: true, blob: async () => new Blob([url]) };
    },
    document: Object.assign(new EventTarget(), { hidden: false, createElement: () => ({ canPlayType: (type: string) => supportsAac && type.includes("mp4") ? "probably" : "" }) }),
    window: browser,
    localStorage: {
      getItem: (key: string) => settings.get(key) ?? null,
      setItem: (key: string, value: string) => settings.set(key, value),
    },
  };
  for (const [key, value] of Object.entries(mocks)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  resetAudioDeliveryProbe();
  t.after(resetAudioDeliveryProbe);
  const active = () => players.filter(p => !p.paused).length;
  setAudioMuted(false);
  setAudioVolume(.5);
  primeGameAudio(["duel-water", "duel-ward", "impact-light"]);
  primeGameAudio(["duel-ward"]);
  assert.equal(requests.length, 2);
  assert.match(requests[0], /duel-water\.wav$/);
  assert.equal(players.length, 0, "warming a file cannot start a decoder");
  // Native playback should start even when the browser is too busy to
  // deliver canplay and playing until after the 180 ms startup deadline.
  deferredPlaying = true;
  playGameSfx("duel-water", { gain: .8, playbackRate: .92 });
  playGameSfx("duel-water");
  assert.equal(active(), 1);
  assert.equal(players.length, 1, "cooldown protects the mix");
  const [water] = players;
  assert.equal(water.plays, 1);
  await new Promise(resolve => setTimeout(resolve, 220));
  assert.equal(water.paused, false);
  water.onplaying?.();
  deferredPlaying = false;
  assert.match(water.src, /duel-water\.wav$/);
  assert.equal(water.muted, false);
  assert.equal(water.preservesPitch, false);
  assert.ok(water.playbackRate > .9 && water.playbackRate < .94);
  assert.ok(water.volume > .05 && water.volume < .06);
  const volume = water.volume;
  setAudioVolume(.25);
  assert.equal(water.volume, volume / 2);

  const pending = new AbortController();
  playGameSfx("duel-ward", { delayMs: 15, signal: pending.signal });
  pending.abort();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(players[1].plays, 0);
  assert.equal(players[1].src, "");
  setAudioMuted(true);
  assert.equal(water.paused, true);
  assert.equal(water.muted, true);
  playGameSfx("duel-fire");
  assert.equal(players.length, 2);

  setAudioMuted(false);
  playGameSfx("duel-fire");
  assert.equal(active(), 1);
  browser.dispatchEvent(new Event("pagehide"));
  playGameSfx("duel-earth");
  assert.equal(active(), 0);
  browser.dispatchEvent(new Event("pageshow"));
  assert.equal(active(), 0, "no stale cue when the player returns");
  playGameSfx("duel-earth");
  playGameSfx("duel-lightning");
  playGameSfx("duel-strike");
  playGameSfx("duel-wind");
  assert.equal(active(), 3);
  players.find(p => !p.paused)?.onended?.();
  assert.equal(active(), 2);
  setAudioMuted(true);
  assert.equal(active(), 0);

  setAudioMuted(false);
  supportsAac = true;
  resetAudioDeliveryProbe();
  playGameSfx("duel-collapse");
  await Promise.resolve();
  assert.match(players.at(-1)!.src, /duel-collapse\.wav$/);
  assert.equal(players.at(-1)?.plays, 2);
  playGameSfx("duel-vanish");
  await Promise.resolve();
  assert.equal(players.at(-1)?.plays, 1, "a playback block cannot trigger a retry");
  assert.equal(active(), 1);
  setAudioMuted(true);
  assert.equal(active(), 0);
  setAudioMuted(false);
  // Keep the active breath until its real contact arrives. A tell from
  // another fighter cannot play over that contact on the native player.
  const channel = "warfront-combat";
  playGameSfx("arena-draw", { channel, priority: 45 });
  const charge = players.at(-1)!;
  assert.equal(active(), 1);
  playGameSfx("arena-restore", { channel, priority: 30 });
  assert.equal(active(), 1);
  assert.equal(charge.paused, false);
  playGameSfx("arena-land", { channel, priority: 90 });
  const landing = players.at(-1)!;
  assert.ok(charge.paused && charge.muted);
  assert.equal(active(), 1);
  assert.match(landing.src, /arena-land\.m4a$/);
  playGameSfx("arena-brace", { channel, priority: 60 });
  assert.equal(landing.paused, false);
  assert.equal(active(), 1);
  landing.onended?.();
  assert.equal(active(), 0);
  playGameSfx("arena-brace", { channel, priority: 64 });
  const shield = players.at(-1)!;
  assert.match(shield.src, /arena-brace\.m4a$/, "a displaced shield has not used its cooldown");
  assert.equal(active(), 1);
  playGameSfx("arena-brace", { channel, priority: 64 });
  assert.equal(shield.paused, false, "an audible shield still debounces repeats");
  shield.onended?.();
  playGameSfx("impact-light", { channel, priority: 60, nativeFallback: true });
  assert.equal(active(), 1);
  assert.match(players.at(-1)!.src, /impact-light\.m4a$/);
  setAudioMuted(true);
  assert.equal(active(), 0);
  setAudioMuted(false);
  // Native playback also hands the arena back to the following actor.
  let at = performance.now() + 1500;
  t.mock.method(performance, "now", () => at);
  const alarms = new Map<number, () => void>();
  let key = 0;
  t.mock.method(browser, "setTimeout", (fn: () => void) => {
    alarms.set(++key, fn);
    return key;
  });
  t.mock.method(browser, "clearTimeout", (id: number) => alarms.delete(id));
  const tick = (dt: number) => {
    at += dt;
    const queue = Array.from(alarms.values());
    alarms.clear();
    for (const alarm of queue) alarm();
  };
  playGameSfx("duel-water", { fadeBy: at + 400 });
  const wave = players.at(-1)!;
  const level = wave.volume;
  assert.ok(level > 0 && !wave.paused);
  tick(325);
  assert.ok(Math.abs(wave.volume - level / 2) < .00001);
  tick(75);
  assert.ok(wave.paused && wave.muted);
  assert.equal(alarms.size, 0);
  playGameSfx("duel-water", { fadeBy: at - 5 });
  assert.equal(players.at(-1)?.plays, 0, "a late contact cannot spill into another turn");

  // Warm shared impacts only when requested. Even with the HTTP cache
  // disabled the second hit should refer to the same local bytes.
  const count = players.length;
  primeGameAudio(["impact-heavy", "impact-heavy"], true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(players.length, count);
  assert.equal(requests.filter(url => url.endsWith("impact-heavy.m4a")).length, 1);
  const prepare = prepareDuelAction()!;
  prepare("impact-heavy");
  prepare("impact-heavy");
  assert.equal(players.length, count + 1);
  const local = players.at(-1)!;
  assert.ok(local.muted && local.paused && !local.plays, "no sound during windup");
  local.currentTime = .05;
  playGameSfx("impact-heavy", { nativeFallback: true });
  assert.equal(players.length, count + 1, "use the prepared decoder");
  assert.equal(local.plays, 1);
  assert.equal(local.currentTime, 0, "a native decoder that advanced still starts at the attack");
  assert.equal(local.muted, false);
  assert.match(local.src, /^blob:/);
  local.onended?.();
  at += 500;
  playGameSfx("impact-heavy", { nativeFallback: true });
  assert.equal(players.at(-1)?.src, local.src);
  players.at(-1)?.onended?.();
  assert.equal(active(), 0);

  prepare("impact-heavy");
  const cancelled = players.at(-1)!;
  setAudioMuted(true);
  assert.equal(prepareDuelAction(), undefined);
  setAudioMuted(false);
  at += 500;
  playGameSfx("impact-heavy", { nativeFallback: true });
  assert.equal(cancelled.plays, 0, "muting discards the pending decoder");
  assert.notEqual(players.at(-1), cancelled);
  players.at(-1)?.onended?.();

  // Two consecutive attacks can have the same material. The next
  // decoder must never displace, play over or borrow the current one.
  const current = {}, following = {};
  prepareDuelAction(current)!("impact-heavy");
  const first = players.at(-1)!;
  prepareDuelAction(following, true)!("impact-heavy");
  const second = players.at(-1)!;
  assert.notEqual(first, second);
  const preparedCount = players.length;
  prepareDuelAction(following, true)!("impact-heavy");
  assert.equal(players.length, preparedCount, "repeat preparation is idempotent");
  assert.ok(first.muted && second.muted && !first.plays && !second.plays);
  at += 500;
  playGameSfx("impact-heavy", { nativeFallback: true });
  assert.equal(first.plays, 1);
  assert.equal(second.plays, 0);
  first.onended?.();
  prepareDuelAction(following)!("impact-heavy");
  assert.equal(players.length, preparedCount, "keep the decoded element at handoff");
  at += 500;
  playGameSfx("impact-heavy", { nativeFallback: true });
  assert.equal(second.plays, 1);
  second.onended?.();

  const abandoned = {};
  prepareDuelAction(abandoned, true)!("impact-heavy");
  const muted = players.at(-1)!;
  setAudioMuted(true);
  setAudioMuted(false);
  prepareDuelAction(abandoned)!("impact-heavy");
  assert.notEqual(players.at(-1), muted);
  assert.ok(muted.muted && !muted.plays);
  prepareDuelAction();
  fixedVolume = true;
  playGameSfx("duel-renew");
  assert.equal(players.at(-1)?.plays, 0, "a full-volume-only device stays silent");
});

test("an exclusive channel fades through zero before a stronger action starts", async t => {
  const starts: number[] = [], stops: number[] = [], ramps: number[][] = [];
  let now = 10;
  let advanceOnStart = 0;
  t.mock.method(performance, "now", () => now * 1000);
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    cancelScheduledValues() {},
    linearRampToValueAtTime: (gain: number, end: number) => ramps.push([gain, end]),
  });
  class Context {
    get currentTime() { return now; }
    createGain() { return { gain: param(), connect() {} }; }
    createDynamicsCompressor() {
      return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} };
    }
    async decodeAudioData() { return { duration: .5 }; }
    createBufferSource() {
      return {
        playbackRate: param(), addEventListener() {}, connect() {},
        start: (at = now) => { starts.push(at); now += advanceOnStart; },
        stop: (at = now) => stops.push(at),
      };
    }
  }
  const settings = new Map<string, string>();
  const mocks = {
    window: Object.assign(new EventTarget(), { AudioContext: Context }),
    document: Object.assign(new EventTarget(), { hidden: false }),
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
    localStorage: {
      getItem: (key: string) => settings.get(key) ?? null,
      setItem: (key: string, value: string) => settings.set(key, value),
    },
  };
  for (const [key, value] of Object.entries(mocks)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  resetAudioDeliveryProbe();
  t.after(resetAudioDeliveryProbe);
  setAudioMuted(false);
  const channel = "warfront-combat";
  primeGameAudio(["arena-ram", "arena-wing", "arena-snarl", "duel-fracture", "arena-land", "arena-gust"]);
  await new Promise(resolve => setTimeout(resolve, 0));
  playGameSfx("arena-ram", { channel, priority: 60, playbackRate: .85 });
  now += .52;
  playGameSfx("arena-wing", { channel, priority: 30 });
  assert.deepEqual(starts, [10], "a slowed impact is still active beyond the nominal sample length");
  playGameSfx("duel-fracture", { channel, priority: 90 });
  assert.deepEqual(starts, [10, now + .006]);
  assert.deepEqual(stops, [starts[1]]);
  assert.deepEqual(ramps, [[0, starts[1]]]);
  now += 1;
  playGameSfx("arena-snarl", { channel, priority: 30 });
  assert.equal(starts.at(-1), now, "a natural decay needs no extra delay");
  setAudioMuted(true);
  assert.equal(stops.at(-1), now);

  setAudioMuted(false);
  now += 2;
  const due = now + .3;
  playGameSfx("duel-fracture", { fadeBy: due * 1000 });
  assert.equal(starts.at(-1), now);
  assert.ok(Math.abs(stops.at(-1)! - due) < 1e-6);
  assert.ok(Math.abs(ramps.at(-1)![1] - due) < 1e-6);
  assert.equal(ramps.at(-1)![0], 0);
  now += 1;
  playGameSfx("arena-wing", { fadeBy: due * 1000 });
  assert.equal(starts.at(-1), now - 1, "no playback after the deadline");
  playGameSfx("arena-ram", { fadeBy: (now + 2) * 1000 });
  assert.equal(starts.at(-1), now);
  assert.equal(ramps.length, 2, "preserve a short natural release");
  now += 1;
  playGameSfx("arena-ram", { channel, priority: 90 });
  const beforeFinish = starts.length;
  playGameSfx("duel-fracture", { channel, priority: 50 });
  assert.equal(starts.length, beforeFinish);
  now += 4 / 30;
  playGameSfx("duel-fracture", { channel, priority: 100 });
  assert.equal(starts.length, beforeFinish + 1, "a suppressed hit must not silence a knockout four ticks later");
  assert.equal(starts.at(-1), now + .006);
  playGameSfx("duel-fracture", { channel, priority: 100 });
  assert.equal(starts.length, beforeFinish + 1, "duplicate requests for a playing hit stay quiet");
  now += 2;
  const contact = now;
  const previous = starts.length;
  // The audio renderer can advance a whole buffer between two JS calls.
  advanceOnStart = 512 / 48000;
  playArenaHit({
    t: "action", actorId: "caster", actorSide: "player", targetId: "enemy",
    moveName: "Gale Render", moveKind: "damage", weight: "heavy", delivery: "ranged",
    element: "Wind", super: true, staminaAfter: 14, meterAfter: 0, overexerted: false,
    targets: [{ id: "enemy", damage: 120, heal: 0, effectiveness: "neutral", guarded: false, ko: false }],
  }, false);
  assert.equal(starts.length, previous + 2);
  assert.equal(starts[previous], starts[previous + 1], "the landing and its element share one start");
  assert.ok(starts[previous] >= contact && starts[previous] < contact + 1 / 60);
  setAudioMuted(true);
});
