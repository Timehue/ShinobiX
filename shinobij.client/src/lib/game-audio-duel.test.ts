import assert from "node:assert/strict";
import test from "node:test";
import { resetAudioDeliveryProbe } from "./audio-delivery";
import { playGameSfx, primeGameAudio } from "./game-audio";
import { setAudioMuted, setAudioVolume } from "./pet-music";

test("duel media on browsers without Web Audio stays quiet until impact and respects the player", async t => {
  const players: Player[] = [];
  const settings = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const requests: string[] = [];
  let fixedVolume = false;
  class Player {
    file = "";
    muted = false;
    volume = 1;
    oncanplay?: () => void;
    set src(file: string) {
      this.file = file;
      this.oncanplay?.();
    }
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
      this.paused = false;
      this.onplaying?.();
      return Promise.resolve();
    }
    pause() { this.paused = true; }
  }

  const mocks = {
    Audio: Player,
    fetch: async (url: string) => {
      requests.push(url);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    },
    document: Object.assign(new EventTarget(), { hidden: false, createElement: () => ({ canPlayType: () => "" }) }),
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
  playGameSfx("duel-water", { gain: .8, playbackRate: .92 });
  playGameSfx("duel-water");
  assert.equal(active(), 1);
  assert.equal(players.length, 1, "cooldown protects the mix");
  const [water] = players;
  assert.match(water.file, /duel-water\.wav$/);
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
  assert.equal(players[1].file, "");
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
  fixedVolume = true;
  playGameSfx("duel-renew");
  assert.equal(players.at(-1)?.plays, 0, "a full-volume-only device stays silent");
});
