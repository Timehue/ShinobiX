import assert from "node:assert/strict";
import test from "node:test";
import { chronicleBeatTiming, CHRONICLE_EFFECT_IMPACT_MS } from "./chronicle-presentation";
import { projectedBeat, snareFixture, snares } from "./chronicle-score.fixture";
import { readChronicleRigs } from "./chronicle-motion";
import { roundedVolume } from "./chronicle-relief";
import { lightAt, lightBoard, reflection } from "./chronicle-light";
import { fieldContactAt, drawField } from "./chronicle-field-fx";
import { fractureSites, MASK_SIZE, shardFlight, shatterStyle, SHARD_FLIGHT_SECONDS } from "./chronicle-shatter";
import { cardBounds, cardPose, settleHand, turnOrigin } from "./chronicle-flight";
import { portraitCamera } from "./chronicle-portrait";
import { chronicleTechnique } from "./chronicle-techniques";
import { ChronicleBrush } from "./chronicle-particles";
import { telegraph, signatureImpact, traceTechnique } from "./chronicle-signatures";

const elements = ["Fire", "Water", "Earth", "Lightning", "Wind"];

test("cached views and flattened role gates restore the same rig including zero thresholds", () => {
  const decode = (joint: unknown[], roles?: unknown[]) => {
    const view = [[50, 91], [24, 81], [13, 32], [joint], .74];
    return readChronicleRigs(JSON.parse(JSON.stringify({ roles, rigs: {
      a: { front: view, back: view, spell: "rain", death: "shatter" },
    } }))).a;
  };
  const plain = decode(["tail", [11, 31], [15, 65], 7, [11, 31], ["y", ">", 0]]);
  const flat = [0, 11, 31, 15, 65, 7, 11, 31, 0];
  assert.deepEqual(decode(flat, [["tail","y",">"]]), plain);
  assert.throws(() => decode(flat), /role/);
  assert.throws(() => decode(flat, [["tail"]]), /gate/);
  assert.throws(() => decode(flat.slice(0, -1), [["tail","y",">"]]), /gate/);
});

test("a rounded torso has opposing normals at its edges, thin wings and a transparent cutout", () => {
  const w = 51, h = 55, pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x > 11 && x < 39 && y > 6 && y < 47) || (x > 1 && x < 49 && y > 24 && y < 29))
      pixels[(y * w + x) * 4 + 3] = 255;
  }
  const { data } = roundedVolume(pixels, w, h);
  const at = (x: number, y: number, ch: number) => data[4 * (w * y + x) + ch];
  assert.ok(at(25, 25, 2) > at(6, 26, 2));
  assert.ok(at(13, 15, 0) < 110 && at(37, 15, 0) > 145);
  assert.ok(at(24, 8, 1) < 110 && at(24, 45, 1) > 145);
  assert.equal(at(2, 4, 2), 0);
  pixels[(w * 19 + 26) * 4 + 3] = 0;
  assert.equal(roundedVolume(pixels, w, h).data[(w * 19 + 26) * 4 + 2], 0);
  for (const beat of [.24, .39, .57]) for (const hover of [true, false]) {
    for (const t of [0, 1]) assert.ok(Object.values(portraitCamera(t, beat, hover)).every(v => Math.abs(v) < 1e-6));
    assert.ok(portraitCamera(beat, beat, hover).push > 0);
  }
});

test("all 56 shards originate on painted cells even on a narrow hooked silhouette", () => {
  const indexes = new Uint16Array(Array.from({ length: 83 }, (_, i) =>
    MASK_SIZE * (2 + Math.floor(i / 2)) + 23 + i % 2 + Math.round(Math.sin(i / 7) * 9)));
  const sites = fractureSites(192, 96, 56, () => .23, indexes);
  assert.equal(new Set(sites.map(pair => pair.join())).size, 56);
  for (const [x,y] of sites) assert.ok(indexes.includes(Math.floor(x / 4) + MASK_SIZE * Math.floor(y / 2)));
  assert.deepEqual(fractureSites(192, 96, 56, () => .23, indexes), sites);
  assert.equal(fractureSites(40, 88, 56, () => .3).length, 56);
});

test("water makes contact at the surface and the heaviest earth shards finish in time", () => {
  const water = shatterStyle("Water");
  const samples = Array.from({ length: 82 }, (_, i) => shardFlight(water, i * .01, -.2, .14, [.7,.4,.5,.6], 1, 1));
  assert.ok(samples.some(p => p.wet > .5));
  assert.ok(samples.every(p => p.y <= .45 - .14 + .052 * .6 + .0001));
  for (const element of elements) for (const y of [-.52,.48]) for (const n of [0,.5,1]) {
    const at = (t: number) => shardFlight(shatterStyle(element), t, 0, y, [n,n,n,n], 1.14, -1);
    assert.ok(Math.abs(at(0).y) < 1e-6, element);
    assert.equal(at(SHARD_FLIGHT_SECONDS).a, 0, element);
  }
});

test("only visible neighbours catch spill and a full row cannot stack unbounded brightness", () => {
  const image = (x: number) => ({
    getBoundingClientRect: () => ({ left: x, top: 0, width: 74, height: 120 }),
  } as unknown as HTMLImageElement);
  const slot = (img: HTMLImageElement, hidden = false) => ({
    isConnected: true, dataset: { instance: "one", faceDown: hidden || undefined },
    classList: { contains: () => false },
    getBoundingClientRect: () => img.getBoundingClientRect(),
    querySelector: () => { assert.equal(hidden, false); return img; },
  } as unknown as HTMLButtonElement);
  const at = image(0), near = image(85), hidden = image(-85), far = image(704);
  const controller = new AbortController();
  const left = slot(at);
  const before = performance.now();
  lightBoard([left, slot(near), slot(hidden, true), slot(far)],
    Array.from({ length: 10 }, () => ({ slot: left, element: "Fire", power: 1.13, delay: 120 })), controller.signal);
  const now = performance.now();
  assert.equal(lightAt(near, before), undefined);
  const reflected = lightAt(near, now + 245);
  assert.ok(reflected && reflected.x < -.75 && reflected.red > reflected.blue && reflected.red <= .88);
  assert.equal(lightAt(hidden, now + 245), undefined);
  assert.equal(lightAt(far, now + 245), undefined);
  controller.abort();
  assert.equal(lightAt(near, now + 260), undefined);
  for (const element of elements) for (let ms = -32; ms <= 820; ms += 4) {
    const f = reflection(element, ms);
    assert.ok(f >= 0 && f <= 1, element);
    if (ms < 0 || ms >= 760) assert.equal(f, 0);
  }
  assert.ok(reflection("Lightning", 74) > reflection("Lightning", 119));
  assert.ok(reflection("Lightning", 119) < reflection("Lightning", 157));
});

test("field contact reaches the correct rank first and fits ten occupied slots", () => {
  assert.ok(fieldContactAt("Water", .4, .77) < fieldContactAt("Water", .4, .31));
  assert.ok(fieldContactAt("Wind", .25, .72) < fieldContactAt("Wind", .79, .72));
  assert.equal(fieldContactAt("Earth", .5, .64), 0);
  assert.deepEqual([.25,.5,.75].map(x => fieldContactAt("Lightning", x, .41)), [176,0,405]);
  const b = new ChronicleBrush();
  const bounds = { x: 10, y: 80, width: 925, height: 504 };
  const hits = Array.from({ length: 10 }, (_, i) => ({
    x: 211 + 130 * (i % 5), y: i >= 5 ? 241 : 412, width: 93, height: 125, row: "monster",
  }));
  for (const el of elements) for (let ms = -150; ms <= 1190; ms += 20) {
    b.count = 0;
    drawField(b, bounds, el, 0xd1ead2, ms, hits);
    assert.ok(b.count * 36 < b.data.length, el + " " + ms);
    assert.ok(b.data.subarray(0, b.count * 36).every(Number.isFinite));
  }
});

test("a resolved Snare can finish flipping before contact, with no extra wait in compact or lite play", () => {
  for (const card of snares) {
    const { pending, result } = snareFixture(card);
    for (const viewer of ["p1","p2"] as const) {
      const beat = projectedBeat(pending, result, viewer);
      const timing = chronicleBeatTiming(beat, 0);
      assert.equal(timing.contact, 510, card.id);
      assert.equal(timing.offset, timing.contact, card.id);
      assert.equal(chronicleBeatTiming(beat, 9).contact, CHRONICLE_EFFECT_IMPACT_MS);
      assert.equal(chronicleBeatTiming(beat, 0, true).contact, CHRONICLE_EFFECT_IMPACT_MS);
      assert.equal(chronicleBeatTiming({ ...beat, pending: true }, 0).compact, true);
      if (beat.intercepted) {
        assert.equal(beat.intercepted.side, beat.followThrough?.defender);
        assert.notEqual(beat.intercepted.index, beat.followThrough?.targetZoneIndex);
      }
    }
  }
});

test("draws fan into separate lanes, discards spin and the anonymous set ignores its lane", () => {
  const at = (mode: Parameters<typeof cardPose>[4], lane: number, t = .4) => cardPose(t, 120, -290, .79, mode, lane);
  assert.ok(at("draw", -1).x + 20 < at("draw", 1).x);
  assert.ok(Math.abs(at("discard", 0).turn) > Math.abs(at("play", 0).turn) + 10);
  assert.ok(at("return", 0).z > at("draw", 0).z);
  for (let i = 0; i <= 30; i++) assert.deepEqual(at("set", -1, i / 30), at("set", 1, i / 30));
  for (const lane of [-2,-1,1,2]) {
    const landed = at("draw", lane, 1);
    assert.ok(Math.hypot(landed.x - 120, landed.y + 290, landed.z) < 1e-5);
  }
});

test("every turn starts on the projected card back, independent of the socket and table scale", () => {
  for (const scale of [.78, 1, 1.2]) for (const snare of [true, false]) {
    const zone = { top: 80, left: 124, width: 134, height: snare ? 61 : 151 };
    const back = { top: snare ? 91 : 165, left: snare ? 175 : 154, width: snare ? 29 : 82, height: snare ? 40 : 58 };
    const { rect, x, y, across, along } = turnOrigin(zone, back, snare, scale);
    const width = snare ? rect.width * across : rect.height * along;
    const height = snare ? rect.height * along : rect.width * across;
    const left = rect.left + (rect.width - width) / 2 + x * scale;
    const top = rect.top + (rect.height - height) / 2 + y * scale;
    assert.ok(Math.hypot(back.left - left, back.top - top, back.width - width, back.height - height) < 1e-5);
  }
});

test("a landscape hand keeps the same card through a row change and a second interrupted draw", t => {
  const install = (key: string, value: unknown) => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved);
      else Reflect.deleteProperty(globalThis, key);
    });
  };
  install("window", { matchMedia: () => ({ matches: false }) });
  install("document", { documentElement: { classList: { contains: () => false } } });
  install("getComputedStyle", () => ({ translate: "-6px 22px" }));
  const shifts: Keyframe[][] = [];
  const slot = (offsetLeft: number, offsetTop: number) => ({
    offsetLeft, offsetTop, offsetWidth: 86, offsetHeight: 120,
    animate: (frames: Keyframe[]) => { shifts.push(frames); return { cancel() {} }; },
  });
  const children = [slot(0, 0), slot(94, 0), slot(188, 0), slot(94, 128)];
  const rail = { clientWidth: 290, clientHeight: 276, children } as unknown as HTMLElement;
  const before = settleHand(rail, ["leaf", "leaf", "cloud", "shell"]);
  children.shift();
  children.forEach((el, i) => { el.offsetLeft = i * 94; el.offsetTop = 0; });
  const after = settleHand(rail, ["leaf", "cloud", "shell"], before, 0);
  assert.equal(shifts[0][0].translate, "94px 0px");
  assert.equal(shifts[2][0].translate, "-94px 128px");
  assert.equal(shifts[2].at(-1)?.translate, "0px 0");
  children.push(slot(94, 128));
  settleHand(rail, ["leaf", "cloud", "shell", "stone"], after);
  assert.equal(shifts.at(-1)?.[0].translate, "-6px 22px");
  const offscreen = {
    getBoundingClientRect: () => ({ left: 210, top: 540, width: 86, height: 120 }),
    closest: () => ({ getBoundingClientRect: () => ({ left: 0, top: 100, right: 290, bottom: 376, width: 290 }) }),
  } as unknown as HTMLElement;
  assert.deepEqual(cardBounds(rail, offscreen, true), { left: 204, top: 256, width: 86, height: 120 });
});

test("the mechanism and its result use materials specific to the confirmed action", () => {
  class Recorder extends ChronicleBrush {
    marks: string[] = [];
    override mark(...args: Parameters<ChronicleBrush["mark"]>) {
      const before = this.count;
      super.mark(...args);
      if (before !== this.count) this.marks.push(args[0]);
    }
  }
  const tech = (name: string) => chronicleTechnique("chronicle-" + name)!;
  const source = { x: 300, y: 441 };
  const target = { side: "p1", row: "monster", index: 1, x: 160, y: 200, width: 70, height: 97,
    label: "DESTROYED", motif: "shatter" } as const;
  const origin = (name: string, count?: number) => {
    const b = new Recorder();
    telegraph(b, tech(name), source, 0xf58321, .44, !count, count);
    return b.marks;
  };
  const flight = (name: string) => {
    const b = new Recorder();
    traceTechnique(b, tech(name), source, target, .71, 0xff7a4b, true, false, false);
    return b.marks;
  };
  const result = (name: string) => {
    const b = new Recorder();
    signatureImpact(b, tech(name), target, .26, 0xff7a4b, false);
    return b.marks;
  };
  assert.equal(origin("five-seal-denial").filter(m => m === "paper").length, 5);
  assert.equal(origin("forbidden-archive", 3).filter(m => m === "paper").length, 3);
  assert.ok(flight("explosive-tag").includes("jet"));
  assert.ok(flight("abyssal-pitfall").includes("rift"));
  assert.ok(flight("smoke-bomb").includes("vapor"));
  assert.ok(result("returning-cylinder-seal").includes("glass"));
  assert.ok(result("drowned-formula").includes("pool"));
  assert.ok(result("ember-cipher").includes("jet"));
  assert.ok(result("windless-edict").includes("curl"));
  assert.ok(result("stoneplate-harness").includes("stone"));
});
