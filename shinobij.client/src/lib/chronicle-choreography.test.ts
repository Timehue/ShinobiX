import { leviathan, portraitPose, portraitVertices } from "./chronicle-portrait";
import { sprayPoint } from "./chronicle-tide";
import { drawField } from "./chronicle-field-fx";
import assert from "node:assert/strict";
import test from "node:test";
import { CHRONICLE_CARD_CATALOG } from "../../../shared/chronicle-duel";
import { chronicleGesture } from "./chronicle-effects";
import { chronicleProfile, drawChronicleFrame, type ChronicleFrame } from "./chronicle-choreography";
import { ChronicleBrush } from "./chronicle-particles";
import { chronicleBeatTiming, type ChronicleBeat } from "./chronicle-presentation";

const frame: ChronicleFrame = {
  source: { x: 130, y: 400 },
  targets: [{ x: 240, y: 160, side: "p2", row: "monster", index: 1, label: "DESTROYED", motif: "shatter", width: 60, height: 90 }],
  portrait: { x: 320, y: 300, radius: 80, direction: 1, destination: { x: 160, y: 400 } },
};
function scene(id: string): ChronicleBeat {
  const card = CHRONICLE_CARD_CATALOG.find(c => c.id === id)!;
  const monster = card.cardClass === "monster";
  const kind = monster ? "monster-summoned" : card.cardClass === "trap" ? "trap-activated" : "magic-activated";
  return {
    id, card, gesture: chronicleGesture(card), actor: "Player", results: [], title: card.name, tone: monster ? "summon" : card.cardClass === "trap" ? "snare" : "jutsu",
    motif: "seal", cue: "summon", event: { id, kind, cardId: id, actor: "p1", turnNumber: 4 }, events: [],
    arrivals: monster ? [{ card, instance: id, index: 1, side: "p1" }] : undefined,
  };
}

test("each mythic has its own signature and each premium card produces finite geometry", () => {
  const signatures = new Set<string>();
  const brush = new ChronicleBrush();
  for (const card of CHRONICLE_CARD_CATALOG) {
    if (card.rarity !== "mythic" && card.rarity !== "legendary") continue;
    const beat = scene(card.id);
    const profile = chronicleProfile(card, beat.gesture);
    assert.ok(profile.premium);
    if (card.rarity === "mythic") {
      assert.notEqual(profile.action, beat.gesture);
      assert.ok(!signatures.has(profile.action), card.id);
      signatures.add(profile.action);
    }
    const timing = chronicleBeatTiming(beat, 0);
    for (const ms of [190, 550, 810]) {
      drawChronicleFrame(brush, beat, timing, frame, ms);
      assert.ok(brush.count > 0, card.id);
      assert.ok(brush.data.subarray(0, brush.count * 36).every(Number.isFinite), card.id);
    }
  }
});

test("compact and pending actions never paint a cinematic result or leave a stale batch", () => {
  const brush = new ChronicleBrush();
  const beat = scene("chronicle-five-seal-denial");
  const timing = chronicleBeatTiming(beat, 0);
  drawChronicleFrame(brush, beat, timing, frame, 615);
  assert.ok(brush.count > 0);
  drawChronicleFrame(brush, { ...beat, pending: true }, timing, frame, 615);
  assert.equal(brush.count, 0);
  drawChronicleFrame(brush, beat, chronicleBeatTiming(beat, 5), frame, 615);
  assert.equal(brush.count, 0);
  drawChronicleFrame(brush, beat, timing, { targets: [] }, 615);
  assert.equal(brush.count, 0);
});

test("sampling by elapsed time survives skips, rotation and a missing destination", () => {
  const brush = new ChronicleBrush();
  const beat = scene("legacy-first-flame");
  const timing = chronicleBeatTiming(beat, 0);
  drawChronicleFrame(brush, beat, timing, frame, 800);
  const data = brush.data.slice(0, brush.count * 36);
  drawChronicleFrame(brush, beat, timing, { ...frame, portrait: { ...frame.portrait!, direction: -1, x: 90 } }, 800);
  assert.notDeepEqual(brush.data.slice(0, data.length), data);
  drawChronicleFrame(brush, beat, timing, frame, 300);
  drawChronicleFrame(brush, beat, timing, frame, 800);
  assert.deepEqual(brush.data.slice(0, data.length), data);
  drawChronicleFrame(brush, beat, timing, { targets: [] }, 800);
  assert.equal(brush.count, 0);
  drawChronicleFrame(brush, beat, timing, frame, timing.duration);
  assert.equal(brush.count, 0);
});

test("a simultaneous ten-zone sweep stays within one vertex batch at every sample", () => {
  const brush = new ChronicleBrush();
  const beat = scene("chronicle-executioners-mandate");
  const timing = chronicleBeatTiming(beat, 0);
  const targets = Array.from({ length: 10 }, (_, i) => ({ ...frame.targets[0], x: i % 5 * 76, y: i < 5 ? 150 : 270 }));
  for (let ms = 16; ms < 1550; ms += 16) {
    drawChronicleFrame(brush, beat, timing, { ...frame, targets }, ms);
    assert.ok(brush.count * 36 < brush.data.length);
  }
});

test("the advancing head leads the tail and returns to the resting silhouette", () => {
  assert.ok(portraitVertices(leviathan).every(Number.isFinite));
  const surge = portraitPose(leviathan, leviathan.beat);
  assert.ok(surge.head < 0 && surge.energy > 1);
  assert.ok(portraitPose(leviathan, .61).head > 0);
  assert.ok(portraitPose(leviathan, .49).cloth > surge.cloth);
  for (const t of [0, 1]) assert.ok(Object.values(portraitPose(leviathan, t)).every(v => Math.abs(v) < 1e-5));
  for (let i = 0; i < 144; i++) {
    const a = sprayPoint(i, .2, true), b = sprayPoint(i, .3, true), c = sprayPoint(i, .4, true);
    assert.ok(Math.abs(c.x) > Math.abs(a.x) && c.y - b.y > b.y - a.y);
  }
});

test("each field has distinct geometry and no field strike is shown before confirmation", () => {
  const brush = new ChronicleBrush();
  const field = { x: 40, y: 55, width: 830, height: 420 };
  const signatures = new Set<string>();
  for (const element of ["Fire", "Water", "Earth", "Wind", "Lightning"]) {
    for (let ms = -360; ms < 1190; ms += 20) {
      brush.count = 0;
      drawField(brush, field, element, 0xffffff, ms);
      const data = brush.data.subarray(0, brush.count * 36);
      assert.ok(data.length < brush.data.length && data.every(Number.isFinite), element);
      if (ms === 160) {
        assert.ok(brush.count > 0);
        signatures.add(data.slice(0, 9).join());
      }
    }
  }
  assert.equal(signatures.size, 5);
  const beat = scene("chronicle-field-lightning-storm");
  const timing = chronicleBeatTiming(beat, 0);
  drawChronicleFrame(brush, beat, timing, { targets: [], field }, 600);
  assert.equal(brush.count, 0);
  beat.fieldChange = "FIELD ACTIVE";
  drawChronicleFrame(brush, beat, timing, { targets: [], field }, 600);
  assert.ok(brush.count > 100);
  beat.pending = true;
  drawChronicleFrame(brush, beat, timing, { targets: [], field }, 600);
  assert.equal(brush.count, 0);
});
