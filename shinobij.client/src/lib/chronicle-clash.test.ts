import assert from "node:assert/strict";
import test from "node:test";
import { CHRONICLE_CARD_CATALOG, CHRONICLE_FIXED_FALLBACK_DECK, applyAction, createMatch, projectMatchForViewer, type ChronicleActionIntent, type ChronicleMatch } from "../../../shared/chronicle-duel";
import { chronicleSummonTiming, chronicleClashPlate, chronicleMonsterClash, chronicleMotionTier, chronicleTierHoldMs } from "./chronicle-clash";

test("Monsters up to 1900 ATK get the short beat and 3000 or more the big entrance", () => {
  assert.equal(chronicleMotionTier(0), "small");
  assert.equal(chronicleMotionTier(1_900), "small");
  assert.equal(chronicleMotionTier(1_901), "standard");
  assert.equal(chronicleMotionTier(2_999), "standard");
  assert.equal(chronicleMotionTier(3_000), "big");
  assert.equal(chronicleMotionTier(undefined), "standard");
  // Only the big entrance slows the duel's pacing.
  assert.equal(chronicleTierHoldMs("small"), 0);
  assert.equal(chronicleTierHoldMs("standard"), 0);
  assert.ok(chronicleTierHoldMs("big") > 0);
});

function act(state: ChronicleMatch, actor: "p1" | "p2", intent: ChronicleActionIntent) {
  const result = applyAction(state, actor, intent, 5_000);
  assert.equal(result.ok, true, result.ok ? "Action succeeds" : result.error);
  return result.state;
}
const fresh = (before: ChronicleMatch, after: ChronicleMatch) => {
  const seen = new Set(before.events?.map(event => event.id));
  return after.events!.filter(event => !seen.has(event.id));
};
const monsters = CHRONICLE_CARD_CATALOG.filter(card => card.cardClass === "monster" && card.level <= 4 && card.monsterType === "normal")
  .sort((a, b) => (a.cardClass === "monster" && b.cardClass === "monster" ? b.attack - a.attack : 0));

function battle(withSnare: boolean): ChronicleMatch {
  const state = createMatch("Akari", CHRONICLE_FIXED_FALLBACK_DECK, "Keeper", CHRONICLE_FIXED_FALLBACK_DECK, () => 0, 1_000);
  state.turnNumber = 4;
  state.activePlayer = "p2";
  state.phase = "battle";
  const field = (owner: "p1" | "p2", zoneIndex: number, cardId: string) => ({ instanceId: `${owner}-${zoneIndex}`, cardId, owner, zoneIndex, faceUp: true, position: "attack" as const, summonedOnTurn: 2, lastPositionChangeTurn: 2, lastAttackTurn: 0, temporaryAttack: 0, temporaryDefense: 0 });
  state.p2.monsterZones[0] = field("p2", 0, monsters[0]!.id);
  state.p1.monsterZones[2] = field("p1", 2, monsters.at(-1)!.id);
  if (withSnare) {
    const snare = CHRONICLE_CARD_CATALOG.find(card => card.cardClass === "trap" && card.effect.kind === "negateOneAttack" && card.effect.trigger === "onAttackDeclared" && !card.effect.requiresFaceUpElement)!;
    state.p1.magicTrapZones[1] = { instanceId: "snare-1", cardId: snare.id, owner: "p1", zoneIndex: 1, faceUp: false, setOnTurn: 2 };
  }
  return state;
}

test("a Monster battle is staged when it resolves, for both viewers", () => {
  const before = battle(false);
  const after = act(before, "p2", { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 2 });
  const clash = chronicleMonsterClash(after.events!, fresh(before, after));
  assert.equal(clash?.attacker, "p2");
  assert.equal(clash?.zoneIndex, 0);
  assert.equal(clash?.defender, "p1");
  assert.equal(clash?.targetZoneIndex, 2);
  assert.equal(clash?.cardId, monsters[0]!.id);
  assert.equal(clash?.damage, before.p1.lifePoints - after.p1.lifePoints);
  for (const viewer of ["p1", "p2"] as const) {
    const seen = new Set(projectMatchForViewer(before, viewer).events?.map(event => event.id));
    const events = projectMatchForViewer(after, viewer).events!;
    assert.deepEqual(chronicleMonsterClash(events, events.filter(event => !seen.has(event.id))), clash, `${viewer} sees the same blow`);
  }
});

test("a battle paused by a Snare window lands with the pass, and a direct attack is not a battle", () => {
  const before = battle(true);
  const declared = act(before, "p2", { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 2 });
  assert.ok(declared.responseWindow);
  assert.equal(chronicleMonsterClash(declared.events!, fresh(before, declared)), null, "nothing lands while the window is open");
  const passed = act(declared, "p1", { action: "pass-response" });
  assert.equal(chronicleMonsterClash(passed.events!, fresh(declared, passed))?.targetZoneIndex, 2);

  const open = battle(false);
  open.p1.monsterZones[2] = null;
  const direct = act(open, "p2", { action: "attack", attackerZoneIndex: 0, targetZoneIndex: null });
  assert.equal(chronicleMonsterClash(direct.events!, fresh(open, direct)), null);
});

test("each element lands its own painted plate, and anything else the plain hit", () => {
  assert.equal(chronicleClashPlate("Fire"), "/combat-vfx/fire60-smart.webp");
  assert.equal(chronicleClashPlate("Lightning"), "/combat-vfx/lightning60.webp");
  assert.equal(chronicleClashPlate(undefined), "/chronicle/fx/direct-impact-v1.webp");
});

test("entrances reserve the full readable hold, then land halfway through the exit", () => {
  for (const [tier, hold, total] of [["small", 1000, 1450], ["standard", 1400, 1950], ["big", 1850, 2600]] as const) {
    const timing = chronicleSummonTiming(tier);
    assert.equal(timing.hold, hold);
    assert.equal(timing.total, total);
    assert.equal(timing.land, total - timing.exit / 2);
    assert.equal(chronicleSummonTiming(tier, true).total, 1100);
  }
});
