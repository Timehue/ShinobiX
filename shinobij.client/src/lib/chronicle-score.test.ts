import assert from "node:assert/strict";
import test from "node:test";
import { CHRONICLE_CARD_CATALOG } from "../../../shared/chronicle-duel";
import { CHRONICLE_CUES, elementVoice } from "./chronicle-sfx";
import { beatScore, summonScore } from "./chronicle-score";
import { chronicleEffectTargets, chronicleBeatTiming } from "./chronicle-presentation";
import { snareFixture, snares, castFixture, jutsus, projectedBeat, resolveFixture } from "./chronicle-score.fixture";

function fixture(id: string) {
  const card = jutsus.find(c => c.id === "chronicle-" + id);
  assert.ok(card);
  return castFixture(card);
}

test("Jutsu always show the result and leave routine card movement silent for both viewers", () => {
  for (const card of jutsus) {
    const { state, intent } = castFixture(card);
    const next = resolveFixture(state, intent);
    for (const viewer of ["p1", "p2"] as const) {
      const beat = projectedBeat(state, next, viewer);
      assert.equal(beat.card?.id, card.id);
      const score = beatScore(beat, viewer);
      assert.deepEqual(score.cast, [], card.id);
      if (beat.gesture === "draw" || beat.gesture === "stance") assert.deepEqual(score.impact, [], card.id);
      if (beat.events.some(e => e.kind === "healing" && e.amount))
        assert.ok(score.impact.some(n => n.cue === "duel-renew"), card.id);
      if (beat.events.some(e => e.kind === "card-destroyed"))
        assert.ok(score.impact.some(n => n.cue === "duel-fracture"), card.id);
      assert.ok(score.impact.length <= 2, card.id);
      assert.ok(chronicleEffectTargets(beat).length > 0, card.id);
      for (const note of score.impact) {
        assert.ok(note.gain > 0 && note.gain <= 1.3 && Math.abs(note.pan) <= .65, card.id);
        assert.ok(note.delay < chronicleBeatTiming(beat, 0, true).duration, card.id);
      }
    }
  }
});

test("a pending cast gives no result, a pass releases it once and a counter cancels it", () => {
  const { state, intent } = fixture("mirage-displacement");
  state.p2.magicTrapZones[0]!.cardId = "chronicle-guardians-reversal";
  const pending = resolveFixture(state, intent);
  assert.ok(pending.responseWindow);
  assert.deepEqual(beatScore(projectedBeat(state, pending), "p1").impact, []);
  const pass = resolveFixture(pending, { action: "pass-response" });
  const released = beatScore(projectedBeat(pending, pass), "p1");
  assert.deepEqual(released.cast, []);
  assert.deepEqual(released.impact.map(n => n.cue), ["duel-vanish"]);
  const stop = resolveFixture(pending, { action: "activate-trap", zoneIndex: 0 });
  assert.deepEqual(beatScore(projectedBeat(pending, stop), "p1").impact.map(n => n.cue), ["duel-ward"]);
});

test("the order and number of public changes determine what the player hears", () => {
  function outcomes(id: string) {
    const { state, intent } = fixture(id);
    const beat = projectedBeat(state, resolveFixture(state, intent));
    return beatScore(beat, "p1").impact.sort((a, b) => a.delay - b.delay).map(n => n.cue);
  }
  assert.deepEqual(outcomes("forbidden-archive"), []);
  assert.deepEqual(outcomes("war-camp-feast"), []);
  assert.deepEqual(outcomes("cleansing-radiance"), ["duel-fracture", "duel-renew"]);
  assert.deepEqual(outcomes("executioners-mandate"), ["duel-collapse", "duel-fracture"]);
  assert.deepEqual(outcomes("field-ocean"), ["duel-water"]);
  assert.deepEqual(outcomes("shadow-clone"), ["duel-wind"]);
  assert.deepEqual(outcomes("flame-tempered-blade"), ["duel-fire"]);
  assert.deepEqual(outcomes("stoneplate-harness"), ["duel-ward"]);
});

test("ordinary handling and routine rewards never start a sound", () => {
  for (const key of ["draw", "set", "card-flip", "landing", "summon", "attack", "snare", "activate",
    "pack-tear", "pack-pop", "reveal-rare", "reveal-epic"] as const)
    assert.equal(CHRONICLE_CUES[key], undefined, key);
  assert.equal(CHRONICLE_CUES.victory?.cue, "duel-flourish");
  assert.equal(CHRONICLE_CUES["reveal-mythic"]?.cue, "duel-flourish");
});

test("every Snare has a legal trigger and reserves sound for a confirmed effect", () => {
  for (const card of snares) {
    const { state, pending, result } = snareFixture(card);
    for (const viewer of ["p1", "p2"] as const) {
      const opening = projectedBeat(state, pending, viewer);
      assert.ok(opening.pending, card.id);
      assert.deepEqual(beatScore(opening, viewer).impact, [], card.id);
      const resolved = projectedBeat(pending, result, viewer);
      assert.equal(resolved.card?.id, card.id);
      const { cast, impact } = beatScore(resolved, viewer);
      assert.deepEqual(cast, [], card.id);
      assert.ok(impact.length <= 2, card.id);
      const count = (cue: string) => impact.filter(n => n.cue === cue).length;
      const destroyed = resolved.events.filter(e => e.kind === "card-destroyed").length;
      assert.equal(count("duel-fracture"), Number(destroyed > 0), card.id);
      if (resolved.event.affectedZones?.some(z => z.change === "returned"))
        assert.equal(count("duel-vanish"), 1, card.id);
      if (resolved.gesture === "counter") assert.equal(count("duel-ward"), 1, card.id);
      if (resolved.gesture === "smoke") assert.equal(count("duel-vanish"), 1, card.id);
      if (resolved.gesture === "reflect") assert.equal(count("duel-lightning"), 1, card.id);
      if (resolved.gesture === "weaken") assert.equal(count("duel-earth"), 1, card.id);
      if (destroyed < 2) assert.equal(count("duel-collapse"), 0, card.id);
      for (const n of impact) assert.ok(n.delay < 240 && n.gain <= 1.1, card.id);
    }
  }
});

test("elemental counters close in one quiet chord and a paid veto never sounds like a hit", () => {
  const counter = (id: string, viewer: "p1" | "p2") => {
    const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-" + id)!);
    return beatScore(projectedBeat(pending, result, viewer), viewer).impact;
  };
  for (const [id, element] of [["ember-cipher", "fire"], ["drowned-formula", "water"],
    ["grounding-rod-script", "lightning"], ["windless-edict", "wind"], ["still-water-rebuttal", "water"]]) {
    const own = counter(id, "p2");
    assert.deepEqual(own.map(n => n.cue), ["duel-" + element, "duel-ward"], id);
    assert.ok(own.every(n => n.gain <= .3 && n.delay === 0 && n.pan > 0), id);
    assert.deepEqual(counter(id, "p1"), own.map(n => ({ ...n, pan: -n.pan })), id);
  }
  const paid = counter("kage-judgment-seal", "p2");
  const discard = counter("chakra-jammer", "p2");
  for (const notes of [paid, discard]) assert.deepEqual(notes.map(n => n.cue), ["duel-ward"]);
  assert.ok(paid[0].playbackRate < discard[0].playbackRate && paid[0].gain > discard[0].gain);
});

test("each Monster keeps its element and grows in weight with rarity", () => {
  for (const card of CHRONICLE_CARD_CATALOG) {
    if (card.cardClass !== "monster") continue;
    const tiers = (["common", "rare", "epic", "legendary", "mythic"] as const)
      .map(rarity => summonScore({ ...card, rarity }, true)!);
    const epic = tiers[2].reveal[0];
    if (card.element === "Water" && !card.id.startsWith("legacy-")) assert.equal(epic.cue, "duel-water");
    for (const [i, tier] of tiers.entries()) {
      assert.equal(tier.reveal.length, Number(i >= 2), card.id);
      if (i > 2) {
        assert.equal(tier.reveal[0].cue, epic.cue, card.id);
        assert.ok(tier.reveal[0].gain > tiers[i - 1].reveal[0].gain, card.id);
      }
      assert.equal(!!tier.land.length, i === 4, card.id);
      assert.equal(tier.rise.length, 0, card.id);
    }
  }
});

test("passing on a summon never produces an attack, and direct damage scales with the result", () => {
  const trap = snares.find(c => c.effect.trigger === "onMonsterSummoned")!;
  const { pending } = snareFixture(trap);
  const pass = resolveFixture(pending, { action: "pass-response" });
  assert.deepEqual(beatScore(projectedBeat(pending, pass), "p1"), { cast: [], impact: [] });
  const { state } = castFixture(jutsus[0]);
  state.phase = "battle";
  state.p1.monsterZones[0]!.cardId = "tc-116";
  state.p2.monsterZones[0] = null;
  state.p2.magicTrapZones[0] = null;
  const next = resolveFixture(state, { action: "attack", attackerZoneIndex: 0 });
  const beat = projectedBeat(state, next);
  const score = beatScore(beat, "p1");
  assert.deepEqual(score.impact.map(n => n.cue), ["duel-strike"]);
  assert.ok(score.impact[0].pan < 0);
  assert.ok(beatScore(beat, "p2").impact[0].pan > 0);
  const withDamage = (amount: number) => beatScore({ ...beat, events: beat.events.map(e =>
    e.kind === "damage" ? { ...e, amount } : e) }, "p1").impact[0]?.gain ?? 0;
  assert.equal(withDamage(999), 0);
  assert.ok(withDamage(1000) > 0);
  assert.ok(withDamage(3000) > withDamage(1500));
});

test("destruction follows confirmed losses and the technique that caused them", () => {
  const { state, intent } = fixture("giant-felling-edict");
  const beat = projectedBeat(state, resolveFixture(state, intent));
  const victim = CHRONICLE_CARD_CATALOG.find(c => c.id === state.p2.monsterZones[0]?.cardId);
  assert.ok(victim?.cardClass === "monster");
  assert.deepEqual(beatScore(beat, "p1").impact.map(n => n.cue), [elementVoice(victim.element), "duel-fracture"]);
  assert.deepEqual(beatScore({ ...beat, events: [beat.event] }, "p1").impact, []);
  for (const [id, cue] of Object.entries({
    "torrential-tag-field": "duel-water", "heavenfall-verdict": "duel-lightning",
    "ringed-detonation": "duel-fire", "explosive-tag": "duel-fire", "abyssal-pitfall": "duel-earth",
  })) {
    const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-" + id)!);
    const impact = beatScore(projectedBeat(pending, result), "p1").impact;
    assert.deepEqual(impact.map(n => n.cue), [cue, "duel-fracture"], id);
    assert.ok(impact[1].delay > impact[0].delay);
  }
});

test("a revived high-rarity monster gets one entrance in both rendering modes", () => {
  const { state, intent } = fixture("reanimation-jutsu");
  state.p1.graveyard = ["tc-132"];
  const beat = projectedBeat(state, resolveFixture(state, intent));
  assert.equal(beat.arrivals?.[0].card.id, "tc-132");
  assert.deepEqual(beatScore(beat, "p1").impact, []);
  assert.deepEqual(beatScore(beat, "p1", true).impact.map(n => n.cue), ["duel-water"]);
});
