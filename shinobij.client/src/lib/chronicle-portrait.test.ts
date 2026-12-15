import { packChronicleRigs } from "../../../scripts/runtime-asset-minifier.mjs";
import { readChronicleRigs } from "./chronicle-motion";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CHRONICLE_CARD_CATALOG, CHRONICLE_TOKEN_CARDS, SHADOW_DOUBLE_ID } from "../../../shared/chronicle-duel";
import { arrivalRig, arrivalVertices, poseArrival, leviathan, mythicPortraits, portraitPose, portraitVertices } from "./chronicle-portrait";
import { summonVoice } from "./chronicle-sfx";

const creatures = CHRONICLE_CARD_CATALOG.filter(card => card.cardClass === "monster" && card.rarity === "mythic");

test("each mythic creature has a rig matching its own front painting", () => {
  const catalog = JSON.parse(readFileSync(new URL("../../public/chronicle/motion/rigs.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(mythicPortraits).sort(), creatures.map(card => card.id).sort());
  for (const card of creatures) {
    const rig = mythicPortraits[card.id];
    assert.deepEqual(rig.size, catalog.cards[card.id].front.size, card.id);
    const mesh = portraitVertices(rig);
    assert.ok(mesh.every(Number.isFinite));
    const max = [0, 0, 0];
    for (let i = 0; i < mesh.length; i += 5) {
      const sum = mesh[i + 2] + mesh[i + 3] + mesh[i + 4];
      assert.ok(sum >= 0 && sum <= 1.00001, card.id);
      for (let j = 0; j < 3; j++) max[j] = Math.max(max[j], mesh[i + 2 + j]);
    }
    assert.ok(max.every(value => value > .45), card.id);
    for (const t of [0, 1]) assert.ok(Object.values(portraitPose(rig, t)).every(value => Math.abs(value) < .0001));
    const accent = portraitPose(rig, rig.beat);
    assert.ok(accent.arm > .7 && accent.energy > .6, card.id);
    assert.ok(portraitPose(rig, rig.beat + .15).cloth > accent.cloth || rig.beat > .4);
  }
});

test("the two elemental exceptions follow the visible art, and missing elements stay silent", () => {
  assert.equal(summonVoice({ id: "legacy-hundred-storms", element: "Fire" }), "duel-lightning");
  assert.equal(summonVoice({ id: "legacy-deathless-ember", element: "Earth" }), "duel-fire");
  assert.equal(summonVoice({ id: "unannounced" }), undefined);
  for (const card of creatures) assert.ok(summonVoice(card));
});

test("duel masters have headroom, leading transients and silent endpoints", () => {
  for (const cue of ["fire", "water", "earth", "wind", "lightning", "renew", "ward",
    "vanish", "strike", "fracture", "collapse", "flourish"]) {
    const wav = readFileSync(new URL("../../public/sfx/production/duel-" + cue + ".wav", import.meta.url));
    for (const ext of ["ogg", "m4a"]) {
      const compressed = readFileSync(new URL("../../public/sfx/production/duel-" + cue + "." + ext, import.meta.url));
      assert.equal(compressed.toString("ascii", ext === "ogg" ? 0 : 4, ext === "ogg" ? 4 : 8), ext === "ogg" ? "OggS" : "ftyp");
    }
    assert.equal(wav.toString("ascii", 0, 4), "RIFF");
    const rate = wav.readUInt32LE(24);
    assert.ok(rate === 22050 || rate === 16000 || rate === 12000);
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.readUInt16LE(34), 16);
    const bytesPerSecond = wav.readUInt32LE(28);
    assert.equal(bytesPerSecond, rate * 2);
    let peak = 0, first = Infinity, energy = 0;
    for (let k = 44; k < wav.length; k += 2) {
      const sample = Math.abs(wav.readInt16LE(k));
      if (sample > 150) first = Math.min(first, (k - 44) / bytesPerSecond);
      peak = Math.max(peak, sample);
      energy += sample ** 2;
    }
    assert.ok(first < .05, cue);
    assert.ok(peak > 5000 && peak < 26000, cue);
    assert.ok(Math.sqrt(energy / ((wav.length - 44) / 2)) > 500, cue);
    assert.equal(wav.readInt16LE(wav.length - 2), 0);
  }
});

test("the Leviathan casts from the jaw in both views and the cut-in uses the matching front", () => {
  const raw = JSON.parse(readFileSync(new URL("../../public/chronicle/motion/rigs.json", import.meta.url), "utf8"));
  const rig = readChronicleRigs(raw)["tc-116"];
  assert.deepEqual(leviathan.size, rig.front.size);
  for (const view of [rig.front, rig.back]) {
    assert.ok(view.bones.some(j => j.r === "head"));
    const tail = view.bones.filter(j => j.r === "tail");
    const tip = tail.at(-1)!;
    assert.ok(tip.b[1] > .94 * view.size[1]);
    assert.ok(tip.b[1] - tip.p[1] > view.size[1] * .25, "the tail descends into the wake");
    const sweep = tip.b[0] - tip.p[0];
    assert.ok((view === rig.front ? sweep : -sweep) > .4 * view.size[0], "the rear view reverses the fin");
    assert.ok(view.root[1] > view.size[1] * .9);
    assert.ok(view.cast[1] < view.size[1] * .4);
    for (const [x, y] of [view.cast, view.root, ...view.bones.flatMap(j => [j.a, j.b, j.p])]) {
      assert.ok(x >= 0 && x < view.size[0] && y >= 0 && y < view.size[1]);
    }
  }
  assert.ok(rig.front.cast[0] < rig.front.size[0] / 3);
  assert.ok(rig.back.cast[0] > rig.back.size[0] * 2 / 3);
});

test("production rig packing round-trips every joint, clip, focus and spell", () => {
  const source = readFileSync(new URL("../../public/chronicle/motion/rigs.json", import.meta.url), "utf8");
  const raw = JSON.parse(source);
  const packed = packChronicleRigs(source);
  assert.ok(Buffer.byteLength(packed) < Buffer.byteLength(source) - 40000);
  assert.deepEqual(readChronicleRigs(JSON.parse(packed)), raw.cards);
  assert.deepEqual(readChronicleRigs(raw), raw.cards);
  assert.deepEqual(readChronicleRigs(null), {});
  const example = raw.cards[SHADOW_DOUBLE_ID].front;
  example.bones[0].future = true;
  assert.throws(() => packChronicleRigs(JSON.stringify(raw)), /joint property/);
  example.future = true;
  assert.throws(() => packChronicleRigs(JSON.stringify(raw)), /view property/);
});

test("every monster and the field token have bounded, continuous summon motion tied to its own painting", () => {
  const source = readFileSync(new URL("../../public/chronicle/motion/rigs.json", import.meta.url), "utf8");
  const rigs = readChronicleRigs(JSON.parse(packChronicleRigs(source)));
  const monsters = [...CHRONICLE_CARD_CATALOG, ...CHRONICLE_TOKEN_CARDS].filter(card => card.cardClass === "monster");
  assert.deepEqual(Object.keys(rigs).sort(), monsters.map(c => c.id).sort());
  for (const { id } of monsters) {
    const { front, back } = rigs[id];
    for (const view of [front, back]) {
      assert.ok(view.bones.length > 0 && view.bones.length <= 6, id);
      assert.ok(view.bones.every(b => b.s > 0), id);
    }
    if (mythicPortraits[id] || id === "tc-116") continue;
    const rig = arrivalRig(id, front, 0xffffff);
    const data = arrivalVertices(rig);
    assert.ok(data.every(Number.isFinite), id);
    let active = 0;
    for (let k = 0; k < data.length; k += 8) {
      let total = 0;
      for (let j = 2; j < 8; j++) total += data[k + j];
      assert.ok(total >= 0 && total <= 1.00001, id);
      active = Math.max(active, total);
    }
    assert.ok(active > .2, id);
    const joints = new Float32Array(18);
    for (const t of [0, rig.beat, .64, 1]) {
      const energy = poseArrival(rig, t, joints);
      assert.ok(joints.every(Number.isFinite), id);
      assert.ok(t === 0 || t === 1 ? energy < .0001 : energy > .1, id);
      for (let k = 2; k < joints.length; k += 3)
        assert.ok(Math.abs(joints[k]) <= (t === 0 || t === 1 ? 1e-6 : .21), id);
    }
    if (rig.swim) for (const view of [front, back]) {
      const tail = view.bones.filter(b => b.r === "tail");
      assert.equal(tail.length, 2);
      assert.ok(tail[1].b[1] > .94 * view.size[1]);
      assert.ok((tail[1].b[0] - tail[1].p[0]) * (view === front ? -1 : 1) > .45 * view.size[0]);
    }
  }
});
