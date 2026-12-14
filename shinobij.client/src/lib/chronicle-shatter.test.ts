import assert from "node:assert/strict";
import test from "node:test";
import { CHRONICLE_CARD_CATALOG, CHRONICLE_TOKEN_CARDS, projectMatchForViewer } from "../../../shared/chronicle-duel";
import { departureFor } from "./chronicle-contact";
import { ChronicleBrush } from "./chronicle-particles";
import { CHRONICLE_EFFECT_IMPACT_MS, chronicleBeatTiming } from "./chronicle-presentation";
import { beatScore } from "./chronicle-score";
import { castFixture, jutsus, projectedBeat, resolveFixture, snareFixture, snares } from "./chronicle-score.fixture";
import { drawShardLight, MAX_SHATTER_MS, shardFlight, shatterStyle, SHARD_FLIGHT_SECONDS } from "./chronicle-shatter";

const viewers = ["p1", "p2"] as const;
const elements = ["Fire", "Water", "Wind", "Earth", "Lightning"];
const wipe = jutsus.find(c => c.id === "chronicle-giant-felling-edict")!;

test("every catalog Monster and field token fractures in its own printed element for either viewer", () => {
  const seen = new Set<string>();
  for (const card of [...CHRONICLE_CARD_CATALOG, ...CHRONICLE_TOKEN_CARDS]) {
    if (card.cardClass !== "monster") continue;
    const { state, intent } = castFixture(wipe);
    state.p2.monsterZones[0]!.cardId = card.id;
    const next = resolveFixture(state, intent);
    for (const viewer of viewers) {
      const beat = projectedBeat(state, next, viewer);
      const result = departureFor([beat], { side: "p2", row: "monster", index: 0 });
      assert.equal(result?.mode, "destroyed", card.id);
      assert.equal(result.element, card.element, card.id);
      const style = shatterStyle(result.element);
      seen.add(style.element);
      assert.equal(style.element, card.element);
      const notes = beatScore(beat, viewer).impact;
      assert.deepEqual(notes.map(n => n.cue), ["duel-" + card.element.toLowerCase(), "duel-fracture"], card.id);
      const crack = notes[1];
      assert.ok(Math.abs(crack.delay + 67 / crack.playbackRate - style.split * 1000) < 1);
      assert.equal(crack.pan > 0, viewer === "p2");
    }
  }
  assert.deepEqual(seen, new Set(elements));
  assert.equal(shatterStyle().element, "Neutral");
});

test("a mixed clear on both sides keeps the set cards hidden until contact and plays one crash", () => {
  const { state, intent } = castFixture(jutsus.find(c => c.id === "chronicle-executioners-mandate")!);
  for (const side of viewers) {
    const first = state[side].monsterZones[0]!;
    const cards = ["tc-92", "tc-116", "tc-36", "tc-71", "tc-11"];
    if (side === "p2") cards.reverse();
    state[side].monsterZones = cards.map((cardId, zoneIndex) => ({
      ...first, cardId, zoneIndex, instanceId: side + "-" + zoneIndex,
      faceUp: zoneIndex !== 3, position: zoneIndex === 3 ? "defense" : "attack",
    }));
  }
  const next = resolveFixture(state, intent);
  for (const viewer of viewers) {
    const before = projectMatchForViewer(state, viewer);
    assert.equal(before[viewer === "p1" ? "p2" : "p1"].monsterZones[3]?.cardId, undefined);
    const beat = projectedBeat(state, next, viewer);
    for (const side of viewers) for (let index = 0; index < 5; index++) {
      const exit = departureFor([beat], { side, row: "monster", index });
      assert.equal(exit?.element, elements[side === "p1" ? index : 4 - index]);
    }
    assert.deepEqual(beatScore(beat, viewer).impact.map(n => n.cue), ["duel-collapse", "duel-fracture"]);
    assert.equal(departureFor([beat], { side: viewer, row: "backrow", index: 0 })?.element, undefined);
  }
});

test("the losing attacker, defender or both break independently of the casting element", () => {
  for (const [one, two, lost1, lost2] of [
    ["tc-92", "tc-116", "Fire", undefined],
    ["tc-116", "tc-92", undefined, "Fire"],
    ["tc-36", "chronicle-tidepool-hermit", "Wind", "Water"],
  ] as const) {
    const { state } = castFixture(wipe);
    state.phase = "battle";
    state.p2.magicTrapZones.fill(null);
    state.p1.monsterZones[0]!.cardId = one;
    state.p2.monsterZones[0]!.cardId = two;
    const result = resolveFixture(state, { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 });
    for (const viewer of viewers) {
      const beat = projectedBeat(state, result, viewer);
      assert.equal(departureFor([beat], { side: "p1", row: "monster", index: 0 })?.element, lost1);
      assert.equal(departureFor([beat], { side: "p2", row: "monster", index: 0 })?.element, lost2);
      assert.equal(beatScore(beat, viewer).impact.filter(n => n.cue === "duel-fracture").length, 1);
      assert.ok(chronicleBeatTiming(beat, 5).duration >= 1600);
      assert.equal(chronicleBeatTiming(beat, 0, true).duration, 600);
    }
  }
});

test("a full queue still leaves the last shard time to fall after contact", () => {
  const { state, intent } = castFixture(wipe);
  const sweep = projectedBeat(state, resolveFixture(state, intent), "p1");
  for (const element of elements) {
    const end = 1000 * (shatterStyle(element).split + SHARD_FLIGHT_SECONDS);
    assert.ok(MAX_SHATTER_MS >= end, element);
    assert.ok(chronicleBeatTiming(sweep, 5).duration >= CHRONICLE_EFFECT_IMPACT_MS + end, element);
  }
  assert.equal(chronicleBeatTiming(sweep, 0).duration, 2200);
  assert.equal(chronicleBeatTiming(sweep, 5, true).duration, 600);
  state.phase = "battle";
  state.p2.magicTrapZones.fill(null);
  state.p1.monsterZones[0]!.cardId = "legacy-first-flame";
  state.p2.monsterZones[0]!.cardId = "tc-116";
  const result = resolveFixture(state, { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 });
  for (const viewer of viewers) {
    const beat = projectedBeat(state, result, viewer);
    assert.equal(departureFor([beat], { side: "p2", row: "monster", index: 0 })?.element, "Water");
    // At 3,800 ATK the longest windup is 640 ms and flight is 280 ms.
    for (const remaining of [0, 5]) assert.ok(chronicleBeatTiming(beat, remaining).duration >= 920 + MAX_SHATTER_MS);
  }
});

test("recycling after battle reports exactly one death through either response path", () => {
  const { state } = snareFixture(snares.find(c => c.id === "chronicle-thunder-cage")!);
  state.p1.monsterZones[0]!.cardId = "tc-116";
  // Leave the Lightning support on the field to keep the Snare legal.
  state.p2.monsterZones[1] = { ...state.p2.monsterZones[0]!, zoneIndex: 1, instanceId: "support" };
  state.p2.monsterZones[0]!.cardId = "tc-51";
  const pending = resolveFixture(state, { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 });
  for (const action of [{ action: "pass-response" }, { action: "activate-trap", zoneIndex: 0 }] as const) {
    const result = resolveFixture(pending, action);
    assert.equal(result.p2.deck.at(-1), "tc-51");
    for (const viewer of viewers) {
      const slot = { side: "p2", row: "monster", index: 0 } as const;
      assert.equal(departureFor([projectedBeat(state, pending, viewer)], slot), undefined);
      const beat = projectedBeat(pending, result, viewer);
      assert.equal(departureFor([beat], slot)?.element, "Earth");
      const answer = action.action === "activate-trap" ? CHRONICLE_EFFECT_IMPACT_MS : 0;
      assert.ok(chronicleBeatTiming(beat, 0).duration >= 843 + MAX_SHATTER_MS + answer);
      assert.ok(chronicleBeatTiming(beat, 6).duration >= 843 + MAX_SHATTER_MS);
      assert.equal(beat.events.filter(e => e.kind === "card-destroyed").length, 1);
      assert.equal(beatScore(beat, viewer).impact.filter(n => n.cue === "duel-fracture").length, 1);
    }
  }
});

test("moving a pair intact to the Deck never looks like a self-recycling death", () => {
  const { state } = castFixture(wipe);
  state.phase = "battle";
  state.p1.monsterZones[0]!.cardId = "tc-44";
  state.p1.monsterZones[0]!.temporaryAttack = 3200;
  state.p2.monsterZones[0]!.cardId = "tc-51";
  state.p2.magicTrapZones[0] = null;
  const after = resolveFixture(state, { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 });
  assert.equal(after.p1.deck.at(-1), "tc-44");
  assert.equal(after.p2.deck.at(-1), "tc-51");
  for (const viewer of viewers) {
    const beat = projectedBeat(state, after, viewer);
    assert.equal(beat.events.some(e => e.kind === "card-destroyed"), false);
    assert.ok(beatScore(beat, viewer).impact.every(n => n.cue !== "duel-fracture"));
  }
});

test("the burst opens actual facets first, yields five distinct flights and fully expires", () => {
  const traces = new Set<string>();
  const random = [.45, .73, .64, .8];
  for (const element of elements) {
    const at = (t: number, x = .3, y = -.2) => shardFlight(shatterStyle(element), t, x, y, random, 1, 1);
    const initial = at(-.1);
    assert.ok(Math.abs(initial.x) + Math.abs(initial.y) + Math.abs(initial.spin) + Math.abs(initial.tilt) < 1e-6);
    assert.equal(initial.a, 1);
    assert.ok(at(.17).x > .1 && at(.17, -.3).x < -.1, element);
    assert.equal(at(.17).a, 1);
    const path = [];
    for (let i = 0; i <= 60; i++) {
      const point = at(i / 60);
      assert.ok(Object.values(point).every(Number.isFinite));
      assert.ok(point.a >= 0 && point.a <= 1);
      path.push([point.x, point.y]);
    }
    traces.add(JSON.stringify(path));
    assert.equal(at(.82).a, 0);
  }
  assert.equal(traces.size, 5);
});

test("ten simultaneous shatters fit the shared particle buffer without dropping an element", () => {
  const brush = new ChronicleBrush();
  const pieces = Array.from({ length: 56 }, (_, i) => ({ x: 85 + Math.cos(i) * 62, y: 155 + Math.sin(i) * 54, a: .8 }));
  for (const element of elements) {
    const style = shatterStyle(element);
    for (const t of [-.05, .1, .25, .34, .83]) {
      brush.count = 0;
      for (let i = 0; i < 10; i++) drawShardLight(brush, style, t, 85, 155, 96, pieces, i % 2 ? 1 : -1);
      const end = brush.count * 36;
      assert.equal(end > 0, t > 0 && t < .8, element);
      assert.ok(end < brush.data.length && brush.data.subarray(0, end).every(Number.isFinite));
    }
  }
});
