import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { playGameSfx, primeGameAudio } from "./game-audio";
import { setAudioMuted } from "./pet-music";

test("a delayed story bell still belongs to its caption, while departed scenes and late impacts stay silent", async t => {
  let now = 0;
  const starts: string[] = [];
  const requests: string[] = [];
  const param = () => ({ value: 0, cancelScheduledValues() {}, setValueAtTime() {} });
  class Context {
    currentTime = 0;
    createDynamicsCompressor() {
      return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} };
    }
    createGain() { return { gain: param(), connect() {} }; }
    async decodeAudioData(bytes: ArrayBuffer) { return { path: new TextDecoder().decode(bytes), duration: 1 }; }
    createBufferSource() {
      return {
        buffer: { path: "" }, playbackRate: param(), connect() {}, addEventListener() {},
        start() { starts.push(this.buffer.path); }, stop() {},
      };
    }
  }
  const globals = {
    window: Object.assign(new EventTarget(), { AudioContext: Context }),
    document: Object.assign(new EventTarget(), { hidden: false, createElement: () => ({ canPlayType: () => "" }) }),
    performance: { now: () => now },
    fetch: async (url: string) => {
      requests.push(url);
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer };
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  setAudioMuted(false);
  const page = new AbortController();
  const closed = new AbortController();
  primeGameAudio(["floodbell"]);
  playGameSfx("floodbell", { signal: page.signal });
  playGameSfx("floodbell", { signal: page.signal });
  playGameSfx("impact-light", { signal: page.signal });
  now += 900;
  await nextTurn();
  assert.equal(requests.filter(url => url.includes("floodbell")).length, 1);
  assert.deepEqual(starts, ["/sfx/production/floodbell.wav"]);

  now += 2000;
  playGameSfx("refuge-bowl", { signal: closed.signal });
  closed.abort();
  await nextTurn();
  assert.equal(starts.length, 1, "leaving a page cancels its pending sound");

  playGameSfx("quarry-knocks", { signal: page.signal });
  setAudioMuted(true);
  setAudioMuted(false);
  await nextTurn();
  assert.equal(starts.length, 1, "unmuting must not revive a pending sound");
});
