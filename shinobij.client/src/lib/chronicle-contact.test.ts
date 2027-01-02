import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { playChronicleMonsterClash } from "./chronicle-clash";
import { callOnlySummonBlocker, CHRONICLE_CARD_CATALOG, getChronicleCard, projectMatchForViewer, tributeCountForLevel } from "../../../shared/chronicle-duel";
import { playChronicleDirectStrike } from "./chronicle-direct-strike";
import { cardPose } from "./chronicle-flight";
import { departureFor } from "./chronicle-contact";
import { drawChronicleFrame, type ChronicleFrame } from "./chronicle-choreography";
import { ChronicleBrush } from "./chronicle-particles";
import { ChronicleHealth, chronicleBattleLine, chronicleEventCopy, chronicleBeatTiming, chronicleEffectTargets, chronicleImpactCopy, chronicleInterventionCopy, type ChronicleBeat } from "./chronicle-presentation";
import { chronicleElement, chronicleTechnique } from "./chronicle-techniques";
import { castFixture, jutsus, projectedBeat, resolveFixture, snareFixture, snares } from "./chronicle-score.fixture";
import { beatScore } from "./chronicle-score";

function fixture(id: string) {
  const card = jutsus.find(c => c.id === "chronicle-" + id)!;
  const { state, intent } = castFixture(card);
  return projectedBeat(state, resolveFixture(state, intent));
}

test("departures match the public row and action, including spent Snares and replacement tributes", () => {
  const spell = fixture("executioners-mandate");
  const shear = fixture("storm-shear");
  const slot = { side: "p2", row: "monster", index: 0 } as const;
  const back = { ...slot, row: "backrow" } as const;
  const id = spell.events.find(e => e.kind === "card-destroyed" && e.side === slot.side)!.cardId!;
  const victim = getChronicleCard(id);
  assert.ok(victim?.cardClass === "monster");
  assert.deepEqual(departureFor([shear,spell], slot), { beat: spell, mode: "destroyed", element: victim.element });
  assert.deepEqual(departureFor([spell,shear], back), { beat: shear, mode: "destroyed" });
  assert.equal(departureFor([fixture("recall-seal")], slot)?.mode, "returned");
  const summon: ChronicleBeat = { ...spell, gesture: undefined, events: [],
    event: { ...spell.event, actor: "p2", kind: "monster-summoned" } };
  assert.equal(departureFor([summon], slot)?.mode, "offered");
  const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-explosive-tag")!);
  const snare = projectedBeat(pending, result);
  assert.equal(departureFor([snare], back), undefined);
  assert.equal(departureFor([{ ...spell, pending: true }], slot), undefined);
  assert.equal(departureFor([], slot), undefined);
});

test("the incoming technique keeps its own impact and leaves one quieter fracture", () => {
  const cases = [
    ["torrential-tag-field","Water","duel-water"], ["explosive-tag","Fire","duel-fire"],
    ["heavenfall-verdict","Lightning","duel-lightning"], ["abyssal-pitfall","Earth","duel-earth"],
    ["storm-shear","Wind","duel-wind"],
  ];
  for (const [id,material,cue] of cases) {
    const snare = snares.find(c => c.id === "chronicle-" + id);
    const scene = snare && snareFixture(snare);
    const beat = scene ? projectedBeat(scene.pending, scene.result) : fixture(id);
    assert.equal(chronicleElement(beat.card), material, id);
    const { impact } = beatScore(beat, "p1");
    assert.equal(impact[0].cue, cue);
    assert.equal(impact[1].cue, "duel-fracture");
    assert.ok(impact[1].gain < impact[0].gain);
    assert.ok(impact[1].delay > 0 && impact[1].delay < 200);
  }
});

test("all flight paths leave and settle on exact centres, bank aloft and rebound after contact", () => {
  for (const mode of ["play", "cast", "set", "draw", "discard", "return"] as const) {
    for (const [x, y] of [[215, -420], [-84, 210], [0,0], [24,0]]) {
      const at = (t: number) => cardPose(t, x, y, .73, mode);
      for (let step = 0; step <= 100; step++) assert.ok(Object.values(at(step / 100)).every(Number.isFinite));
      assert.ok(Math.hypot(at(0).x, at(0).y, at(0).z) < 1e-6);
      assert.ok(Math.hypot(at(1).x - x, at(1).y - y, at(1).z, at(1).pitch, at(1).turn, at(1).roll) < 1e-6);
      assert.ok(Math.abs(at(1).scale - .73) < 1e-6);
      assert.ok(at(.81).scale < .73 && at(.94).scale > .73);
      if (Math.abs(y) > 200) assert.ok(at(.4).z > 90 && Math.abs(at(.4).roll) > 8);
    }
  }
});

test("interventions and the battle they allow have separate, publicly confirmed impacts", () => {
  const response = (id: string) => snareFixture(snares.find(c => c.id === "chronicle-" + id)!);
  const { state, pending, result } = response("thunder-cage");
  for (const viewer of ["p1", "p2"] as const) {
    const base = projectedBeat(pending, result, viewer);
    assert.equal(base.followThrough?.attacker, "p1");
    assert.equal(base.followThrough?.targetZoneIndex, 0);
    assert.equal(chronicleInterventionCopy(base), "ATK penalty · Attack continues");
    assert.equal(chronicleInterventionCopy({ ...base, pending: true }), undefined);
    assert.deepEqual(beatScore(base, viewer).impact.map(n => [n.cue, !!n.response]),
      [["duel-lightning", true], ["duel-fracture", false]]);
    const attack = structuredClone(state);
    attack.p1.monsterZones[0]!.cardId = "tc-116";
    attack.p2.monsterZones[0]!.position = "defense";
    attack.p2.monsterZones[0]!.temporaryDefense = 3200;
    const live = resolveFixture(attack, { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 });
    const next = resolveFixture(live, { action: "activate-trap", zoneIndex: 0 });
    const survived = projectedBeat(live, next, viewer);
    assert.equal(next.p1.monsterZones[0]?.instanceId, live.p1.monsterZones[0]?.instanceId);
    assert.equal(next.p2.monsterZones[0]?.instanceId, live.p2.monsterZones[0]?.instanceId);
    assert.ok(survived.event.affectedZones?.some(z => z.attackDelta === -700));
    assert.equal(chronicleInterventionCopy(survived), "ATK −700 · Attack continues");
    const notes = beatScore(survived, viewer).impact;
    assert.equal(notes[0]?.cue, "duel-lightning");
    assert.ok(notes.every(n => n.cue !== "duel-fracture"));
    for (const id of ["smoke-bomb", "returning-cylinder-seal", "sand-coffin-counter", "palm-ward", "flash-burial-tag"]) {
      const scene = response(id);
      const beat = projectedBeat(scene.pending, scene.result, viewer);
      assert.equal(beat.followThrough, undefined, id);
      assert.equal(chronicleInterventionCopy(beat), undefined, id);
      if (id === "flash-burial-tag") assert.deepEqual(beatScore(beat, viewer).impact.map(n => n.cue), ["duel-ward"]);
    }
  }
});

test("a guard defeated on arrival intercepts and breaks once in its own element, even on a lethal hit", () => {
  const watch = snares.find(c => c.id === "chronicle-long-watch")!;
  const { state } = snareFixture(watch);
  const guard = getChronicleCard(state.p2.hand[0]);
  assert.ok(guard?.cardClass === "monster");
  state.p2.hand.push("tc-132");
  state.p1.monsterZones[0]!.cardId = "tc-116";
  state.p2.graveyard.push(guard.id);
  for (const life of [8000, 1]) {
    state.p2.lifePoints = life;
    const pending = resolveFixture(state, { action: "attack", attackerZoneIndex: 0 });
    const result = resolveFixture(pending, { action: "activate-trap", zoneIndex: 0 });
    assert.equal(result.p2.monsterZones[0], null);
    assert.deepEqual(result.p2.hand, ["tc-132"]);
    assert.ok(result.p2.lifePoints < life);
    assert.equal(result.status, life === 1 ? "complete" : "active");
    for (const viewer of ["p1", "p2"] as const) {
      const slot = { side: "p2", row: "monster", index: 0 } as const;
      assert.equal(projectedBeat(state, pending, viewer).arrivals, undefined);
      const beat = projectedBeat(pending, result, viewer);
      assert.deepEqual(beat.arrivals?.map(a => [a.card.id, a.side, a.index, a.transient]), [[guard.id, "p2", 0, true]]);
      assert.equal(beat.followThrough?.targetZoneIndex, 0);
      assert.equal(chronicleInterventionCopy(beat), guard.name + " intercepts");
      assert.equal(chronicleBattleLine(beat, "reveal"), "Snare revealed · Long Watch");
      assert.equal(chronicleBattleLine(beat, "answer"), "Long Watch · " + guard.name + " intercepts");
      assert.match(chronicleBattleLine(beat, "impact"), /was destroyed/);
      assert.deepEqual(beat.events.filter(e => e.kind === "card-destroyed").map(e => e.cardId), [guard.id]);
      assert.equal(JSON.stringify(beat.events).includes("tc-132"), false);
      assert.equal(departureFor([beat], slot)?.element, guard.element);
      assert.deepEqual(chronicleEffectTargets(beat).filter(t => t.row === "monster").map(t => t.label), ["DESTROYED"]);
      const notes = beatScore(beat, viewer).impact;
      assert.equal(notes.filter(n => n.cue === "duel-fracture" && !n.response).length, 1);
      assert.equal(notes.some(n => n.cue === "duel-strike"), false);
    }
  }
});

test("an intact guard and a pair moved to the Deck do not fracture", () => {
  const watch = snares.find(c => c.id === "chronicle-long-watch")!;
  const { state } = snareFixture(watch);
  for (const moved of [false, true]) {
    const attacker = state.p1.monsterZones[0]!;
    attacker.cardId = moved ? "tc-44" : "tc-116";
    attacker.temporaryAttack = moved ? 3000 : -3500;
    const pending = resolveFixture(state, { action: "attack", attackerZoneIndex: 0 });
    const result = resolveFixture(pending, { action: "activate-trap", zoneIndex: 0 });
    assert.equal(!result.p2.monsterZones[0], moved);
    if (moved) assert.equal(result.p2.deck.at(-1), state.p2.hand[0]);
    for (const viewer of ["p1","p2"] as const) {
      const beat = projectedBeat(pending, result, viewer);
      assert.equal(beat.arrivals?.length, 1);
      assert.equal(Boolean(beat.arrivals[0].transient), moved);
      assert.equal(beat.followThrough?.targetZoneIndex, 0);
      assert.equal(beat.events.some(e => e.kind === "card-destroyed"), false);
      assert.equal(beatScore(beat, viewer).impact.some(n => n.cue === "duel-fracture"), false);
    }
  }
});

test("a redirect uses the public replacement, never an inferred hidden defense", () => {
  const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-moonshadow-slip")!);
  const uncertain = structuredClone(pending);
  uncertain.p2.monsterZones[2] = { ...pending.p2.monsterZones[1]!, zoneIndex: 2, instanceId: "hidden-guard", faceUp: false };
  const resolved = resolveFixture(uncertain, { action: "activate-trap", zoneIndex: 0 });
  for (const viewer of ["p1", "p2"] as const) {
    const clear = projectedBeat(pending, result, viewer);
    assert.equal(clear.followThrough?.targetZoneIndex, 1);
    assert.deepEqual(clear.intercepted, { side: "p2", index: 0 });
    assert.equal(chronicleInterventionCopy(clear), "Redirected to Monster Zone 2");
    assert.match(chronicleImpactCopy(clear), /^Zone 2 · .* damage\.$/);
    assert.ok(chronicleEffectTargets(clear).some(t => t.index === 1 && t.label === "REDIRECTED"));
    const hidden = projectedBeat(uncertain, resolved, viewer);
    assert.equal(hidden.followThrough, undefined);
    assert.equal(hidden.intercepted, undefined);
    assert.equal(chronicleInterventionCopy(hidden), undefined);
  }
});

test("HP waits for the correct hit across refreshes, simultaneous damage and interruptions", () => {
  const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-ringed-detonation")!);
  const before = projectMatchForViewer(pending, "p1");
  const beat = projectedBeat(pending, result, "p1");
  const heal = fixture("medical-salve");
  const health = new ChronicleHealth();
  const shown = { p1: before.p1.lifePoints, p2: before.p2.lifePoints };
  assert.deepEqual(health.hold([beat, heal], before), shown);
  assert.deepEqual(health.hold([], before), shown);
  assert.deepEqual(health.release(beat), { p1: result.p1.lifePoints, p2: result.p2.lifePoints });
  assert.equal(health.release(heal), null);
  assert.equal(health.hold([{ ...beat, pending: true }], before), null);
  health.hold([beat], before);
  assert.equal(health.release(), null);
});

test("every legal technique has an authored variant and finite bounded frames for both viewpoints", () => {
  const brush = new ChronicleBrush();
  const ids = new Set<string>();
  for (const card of [...jutsus, ...snares]) {
    const tech = chronicleTechnique(card.id);
    assert.ok(tech, card.id);
    const key = tech.family + tech.variant;
    assert.ok(!ids.has(key), card.id);
    ids.add(key);
    const cast = card.cardClass === "magic" ? castFixture(card) : snareFixture(card);
    const before = "pending" in cast ? cast.pending : cast.state;
    const next = "result" in cast ? cast.result : resolveFixture(cast.state, cast.intent);
    for (const viewer of ["p1","p2"] as const) {
      const beat = projectedBeat(before, next, viewer);
      const timing = chronicleBeatTiming(beat, 0);
      const frame: ChronicleFrame = {
        source: { x: 260, y: viewer === beat.event.actor ? 450 : 100 },
        field: { x: 10, y: 55, width: 720, height: 490 },
        targets: chronicleEffectTargets(beat).map((t, i) => ({ ...t, x: 140 + 76 * i, y: t.side === viewer ? 390 : 185, width: 58, height: 83 })),
      };
      for (const ms of [145, 304, 385, 482, 672, 879, 1100, 1380]) {
        drawChronicleFrame(brush, beat, timing, frame, ms);
        const used = brush.count * 36;
        assert.ok(used < brush.data.length, card.id + " " + ms);
        assert.ok(brush.data.subarray(0, used).every(Number.isFinite), card.id + " " + ms);
        if (ms === 145) assert.ok(used > 0, card.id);
      }
      drawChronicleFrame(brush, { ...beat, pending: true }, timing, frame, 515);
      assert.equal(brush.count, 0);
    }
  }
});

test("the table explains a combined result and the cost in the order they happen", () => {
  assert.equal(chronicleImpactCopy(fixture("forbidden-archive")), "Draw ×3 → Discard ×2");
  assert.equal(chronicleImpactCopy(fixture("war-camp-feast")), "Both players · Discard ×1 → Draw ×1");
  assert.equal(chronicleImpactCopy(fixture("cleansing-radiance")), "Card destroyed · +500 HP");
  for (const [id, text] of [["chakra-jammer", "Discard ×1"], ["kage-judgment-seal", "−1,500 HP"]]) {
    const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-" + id)!);
    for (const viewer of ["p1", "p2"] as const) {
      const beat = projectedBeat(pending, result, viewer);
      assert.equal(chronicleImpactCopy(beat), "Jutsu negated · " + text);
      assert.deepEqual(beatScore(beat, viewer).impact.map(n => n.cue), ["duel-ward"]);
    }
  }
});

test("Snare copy separates intervention from loss, return, reflection and defense", () => {
  assert.equal(chronicleImpactCopy(fixture("shrine-purge")), "Field Jutsu destroyed.");
  for (const [id, text] of [
    ["ringed-detonation", "Attacker destroyed · Both players lost HP."],
    ["substitution-log", "Attack stopped · Attacker returned to hand."],
    ["palm-ward", "Attack stopped · Attacker switched to defense."],
    ["returning-cylinder-seal", "Reflected · Rowan took 300 damage."],
    ["tidal-deflection", "DEF +500 · Attack continues"],
    ["ironwood-bulwark", "Guard raised · ATK −300"],
    ["reapers-toll", "Attack continues"],
  ]) {
    const { pending, result } = snareFixture(snares.find(c => c.id === "chronicle-" + id)!);
    for (const viewer of ["p1", "p2"] as const) {
      const beat = projectedBeat(pending, result, viewer);
      assert.equal(chronicleInterventionCopy(beat) ?? chronicleImpactCopy(beat), text, id);
      assert.equal(chronicleImpactCopy({ ...beat, pending: true }), beat.results[0], id);
    }
  }
});

test("a heavy attack released by a pass keeps its weight and element", () => {
  const { state } = snareFixture(snares.find(c => c.id === "chronicle-smoke-bomb")!);
  state.p1.monsterZones[0]!.cardId = "tc-116";
  const pending = resolveFixture(state, { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 });
  const result = resolveFixture(pending, { action: "pass-response" });
  const beat = projectedBeat(pending, result, "p2");
  assert.equal(beat.source?.kind, "attack-declared");
  assert.equal(beat.tone, "strike");
  assert.deepEqual(beatScore(beat, "p2").impact.map(n => n.cue), ["duel-water", "duel-fracture"]);
});

test("only a strike that reaches the opposing player earns the direct hit title", () => {
  const { state } = snareFixture(snares.find(c => c.id === "chronicle-smoke-bomb")!);
  const attack = { action: "attack", attackerZoneIndex: 0 } as const;
  const targeted = resolveFixture(state, { ...attack, targetZoneIndex: 0 });
  const clash = resolveFixture(targeted, { action: "pass-response" });
  assert.notEqual(projectedBeat(targeted, clash).title, "Direct hit");
  state.p2.monsterZones.fill(null);
  const pending = resolveFixture(state, attack);
  const stopped = resolveFixture(pending, { action: "activate-trap", zoneIndex: 0 });
  const passed = resolveFixture(pending, { action: "pass-response" });
  for (const side of ["p1", "p2"] as const) {
    assert.notEqual(projectedBeat(state, pending, side).title, "Direct hit");
    assert.notEqual(projectedBeat(pending, stopped, side).title, "Direct hit");
    assert.equal(projectedBeat(pending, passed, side).title, "Direct hit");
  }
});

test("every legal Defense set keeps one anonymous back, timing and silence for both seats", () => {
  const names = { p1: "Rowan", p2: "Rain" };
  const ranks = new Set<string>();
  for (const card of CHRONICLE_CARD_CATALOG) {
    if (card.cardClass !== "monster" || callOnlySummonBlocker(card)) continue;
    const { state } = castFixture(jutsus[0]);
    state.p1.hand = [card.id];
    const cost = tributeCountForLevel(card.level);
    const tributeZoneIndexes = Array.from({ length: cost }, (_, i) => i);
    const unit = state.p1.monsterZones[0]!;
    state.p1.monsterZones.fill(null);
    for (const i of tributeZoneIndexes) state.p1.monsterZones[i] = { ...unit, instanceId: "tribute-" + i, zoneIndex: i };
    const after = resolveFixture(state, { action: "set-monster", handIndex: 0, zoneIndex: 0, tributeZoneIndexes });
    const owner = projectMatchForViewer(after, "p1");
    assert.equal(owner.p1.monsterZones[0]?.cardId, card.id);
    assert.equal(projectMatchForViewer(after, "p2").p1.monsterZones[0]?.cardId, undefined);
    assert.equal(chronicleEventCopy(owner.events!.at(-1)!, {}, names), "Rowan set a Monster face-down in Defense Position.");
    for (const viewer of ["p1", "p2"] as const) {
      const beat = projectedBeat(state, after, viewer);
      assert.equal(beat.tone, "set");
      assert.equal(beat.card, undefined);
      assert.equal(beat.event.cardId, undefined);
      assert.equal(beat.arrivals, undefined);
      assert.equal(beat.gesture, undefined);
      assert.deepEqual(beat.results, ["Rowan set a Monster face-down in Defense Position."]);
      assert.deepEqual(chronicleEffectTargets(beat), []);
      for (const remaining of [0, 5]) assert.equal(chronicleBeatTiming(beat, remaining).duration, 520);
      for (const lite of [false, true]) assert.deepEqual(beatScore(beat, viewer, lite), { cast: [], impact: [] });
    }
    ranks.add(card.rarity);
  }
  assert.ok(ranks.has("common") && ranks.has("mythic"));
});

test("a later Flip Summon gets its own public entrance exactly once", () => {
  const { state } = castFixture(jutsus[0]);
  state.p1.hand = ["tc-01"];
  const placed = resolveFixture(state, { action: "set-monster", handIndex: 0, zoneIndex: 2 });
  placed.turnNumber += 2;
  const flipped = resolveFixture(placed, { action: "flip-summon", zoneIndex: 2 });
  for (const viewer of ["p1", "p2"] as const) {
    const beat = projectedBeat(placed, flipped, viewer);
    assert.equal(beat.event.kind, "monster-flipped");
    assert.deepEqual(beat.arrivals?.map(a => a.card.id), ["tc-01"]);
    assert.equal(beat.tone, "summon");
  }
});

function contactTable(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const particles = new Set<object>();
  function target() {
    const classes = new Set<string>();
    return {
      classes, isConnected: true, offsetWidth: 600, offsetHeight: 480,
      getBoundingClientRect: () => ({ left: 20, top: 40, width: 80, height: 100 }),
      classList: { add: (key: string) => classes.add(key), remove: (key: string) => classes.delete(key) },
      style: { setProperty() {} }, querySelector: (_: string): unknown => null,
    };
  }
  const defender = target(), mat = target();
  const table = { ...target(), appendChild: (node: object) => particles.add(node) };
  table.querySelector = () => mat;
  const source = { ...target(), dataset: {}, closest: () => table };
  const view = { hidden: false, documentElement: { classList: { contains: () => false } },
    createElement: () => ({ style: { setProperty() {} }, setAttribute() {}, append() {}, remove() { particles.delete(this); } }) };
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { matchMedia: () => ({ matches: false }), setTimeout, clearTimeout } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: view });
  t.after(() => {
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else Reflect.deleteProperty(globalThis, "window");
    if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument); else Reflect.deleteProperty(globalThis, "document");
  });
  const strike = (controller: AbortController) => playChronicleDirectStrike(
    source as unknown as HTMLElement, defender as unknown as HTMLElement, controller.signal);
  const clash = (controller: AbortController) => playChronicleMonsterClash(
    source as unknown as HTMLElement, defender as unknown as HTMLElement, "Fire", "standard", controller.signal);
  return { source, defender, mat, particles, view, strike, clash };
}

test("direct hits stop on cancellation and cannot interrupt a newer strike", t => {
  const { source, defender, mat, particles, view, strike } = contactTable(t);
  const first = new AbortController();
  assert.equal(strike(first), 300);
  assert.equal(particles.size, 1);
  first.abort();
  t.mock.timers.tick(301);
  assert.equal(defender.classes.has("fx-direct-hit"), false);
  assert.equal(mat.classes.has("impact"), false);
  assert.equal(particles.size, 0);
  assert.equal(strike(first), 0);

  const old = new AbortController(), latest = new AbortController();
  strike(old);
  t.mock.timers.tick(120);
  strike(latest);
  old.abort();
  assert.ok(source.classes.has("fx-direct-lunge"));
  t.mock.timers.tick(299);
  assert.equal(defender.classes.size, 0);
  t.mock.timers.tick(1);
  assert.ok(defender.classes.has("fx-direct-hit"));
  assert.ok(mat.classes.has("impact"));
  t.mock.timers.tick(950);
  assert.equal(particles.size + mat.classes.size + source.classes.size + defender.classes.size, 0);

  strike(new AbortController());
  source.isConnected = false;
  t.mock.timers.tick(300);
  assert.equal(particles.size + defender.classes.size + mat.classes.size, 0);
  source.isConnected = true;
  strike(new AbortController());
  view.hidden = true;
  t.mock.timers.tick(300);
  assert.equal(particles.size + defender.classes.size + mat.classes.size, 0);
  assert.equal(strike(new AbortController()), 0);
});

test("leaving a monster clash stops its lunge, impact, pulse and board shake", t => {
  const { source, defender, mat, particles, clash } = contactTable(t);
  const first = new AbortController();
  const delay = clash(first);
  assert.ok(delay > 0 && source.classes.has("fx-clash"));
  first.abort();
  assert.equal(source.classes.size, 0);
  t.mock.timers.tick(delay);
  assert.equal(particles.size, 0);
  assert.equal(clash(first), 0);

  const second = new AbortController();
  t.mock.timers.tick(clash(second));
  assert.equal(particles.size, 1);
  assert.ok(defender.classes.has("fx-clash-hit"));
  assert.ok(mat.classes.has("impact"));
  second.abort();
  assert.equal(particles.size + mat.classes.size + source.classes.size + defender.classes.size, 0);
});

test("a board shake lasts through the latest attack even when the previous one was a different kind", t => {
  const { mat, particles, strike, clash } = contactTable(t);
  const hit = new AbortController();
  t.mock.timers.tick(strike(hit));
  t.mock.timers.tick(clash(new AbortController()));
  hit.abort();
  assert.ok(mat.classes.has("impact"));
  t.mock.timers.tick(449);
  assert.ok(mat.classes.has("impact"));
  t.mock.timers.tick(1);
  assert.equal(mat.classes.size, 0);
  t.mock.timers.tick(1500);
  assert.equal(particles.size, 0);
});
