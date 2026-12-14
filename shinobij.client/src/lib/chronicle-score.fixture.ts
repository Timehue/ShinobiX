import {
  CHRONICLE_CARD_CATALOG, CHRONICLE_FIXED_FALLBACK_DECK, applyAction, createMatch,
  projectMatchForViewer, type ChronicleMatch, type ChronicleMagicCard, type ChronicleActionIntent,
} from "../../../shared/chronicle-duel";
import { ChronicleBeatQueue } from "./chronicle-presentation";

export const jutsus = CHRONICLE_CARD_CATALOG.filter((card): card is ChronicleMagicCard => card.cardClass === "magic");
const names = { p1: "Rowan", p2: "Rain" };
const normal = CHRONICLE_CARD_CATALOG.find(c => c.cardClass === "monster" && c.level <= 4
  && c.monsterType === "normal" && c.defense <= 1000)!;

export function castFixture(card: ChronicleMagicCard) {
  const state = createMatch(names.p1, CHRONICLE_FIXED_FALLBACK_DECK, names.p2, CHRONICLE_FIXED_FALLBACK_DECK, () => 0, 1000);
  state.activePlayer = "p1";
  state.turnNumber = 4;
  state.phase = "main1";
  const { targetScope: scope, calledMonsterId } = card.effect;
  state.p1.hand = [card.id, calledMonsterId ?? normal.id];
  state.p2.hand = [normal.id];
  state.p1.graveyard = [scope === "ownGraveyardFieldMagic" ? "chronicle-field-sky"
    : scope === "ownGraveyardMagic" ? "chronicle-recon-scroll" : normal.id];
  for (const side of ["p1", "p2"] as const) {
    state[side].monsterZones[0] = { cardId: normal.id, instanceId: "m-" + side, owner: side, zoneIndex: 0, faceUp: true,
      position: "attack", summonedOnTurn: 2, lastPositionChangeTurn: 2, lastAttackTurn: 0, temporaryAttack: 0, temporaryDefense: 0 };
    state[side].magicTrapZones[0] = { cardId: "chronicle-pitfall-tag-array", instanceId: "s-" + side,
      owner: side, zoneIndex: 0, faceUp: false, setOnTurn: 2 };
  }
  if (card.effect.kind === "destroyActiveField") state.activeField = { cardId: "chronicle-field-sky", owner: "p2", fieldId: "sky" };
  const intent: ChronicleActionIntent = { action: "activate-magic", handIndex: 0 };
  if (scope.startsWith("ownGraveyard")) intent.graveyardIndex = 0;
  else if (scope !== "none") {
    intent.targetSide = scope === "ownedFaceUpMonster" ? "p1" : "p2";
    intent.targetZoneIndex = 0;
  }
  return { state, intent };
}

export function resolveFixture(state: ChronicleMatch, intent: ChronicleActionIntent) {
  const result = applyAction(state, state.responseWindow?.responder ?? "p1", intent, 5000);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

export function projectedBeat(before: ChronicleMatch, after: ChronicleMatch, viewer: "p1" | "p2" = "p1") {
  const a = projectMatchForViewer(before, viewer), b = projectMatchForViewer(after, viewer);
  const queue = new ChronicleBeatQueue();
  queue.observe(a.events ?? [], {}, names);
  queue.observe(b.events ?? [], {}, names, a, b);
  const beat = queue.take();
  if (!beat) throw new Error("Expected a new projected action");
  return beat;
}

export const snares = CHRONICLE_CARD_CATALOG.filter(c => c.cardClass === "trap");

export function snareFixture(card: typeof snares[number]) {
  const fx = card.effect;
  // Use a real matching Jutsu so conditional counters have a legal target.
  const spell = jutsus.find(c =>
    (!fx.requiresMagicKind || c.effect.kind === fx.requiresMagicKind) &&
    (!fx.requiresMagicType || c.magicType === fx.requiresMagicType) &&
    (!fx.requiresMagicMonsterTarget || c.effect.targetScope === "ownedFaceUpMonster") &&
    (fx.kind !== "negateMonsterTargetingCard" || c.id === "chronicle-mirage-displacement"));
  if (!spell) throw Error("No matching Jutsu for " + card.id);
  const { state, intent } = castFixture(spell);
  state.p2.magicTrapZones[0]!.cardId = card.id;
  const defender = state.p2.monsterZones[0]!;
  if (fx.requiresFaceUpElement) defender.cardId = CHRONICLE_CARD_CATALOG.find(c =>
    c.cardClass === "monster" && c.monsterType === "normal" && c.element === fx.requiresFaceUpElement)!.id;
  let lead: ChronicleActionIntent = intent;
  if (fx.trigger === "onMonsterSummoned") {
    lead = { action: "normal-summon", handIndex: 1, zoneIndex: 1 };
  } else if (fx.trigger === "onAttackDeclared") {
    state.phase = "battle";
    lead = { action: "attack", attackerZoneIndex: 0, targetZoneIndex: 0 };
    if (["modifyDefenseUntilEndTurn", "borrowAttackerDefense", "endBattlePhase"].includes(fx.kind))
      defender.position = "defense";
    if (fx.kind === "endBattlePhase" || fx.kind === "redirectAttackToHighestDefense") {
      state.p2.monsterZones[1] = { ...defender, zoneIndex: 1, instanceId: "second-guard", position: "defense" };
      state.attacksDeclaredThisTurn = 1;
    }
    if (fx.kind === "destroyLowestAttackWhenOutnumbered")
      state.p1.monsterZones[1] = { ...state.p1.monsterZones[0]!, zoneIndex: 1, instanceId: "second-attacker" };
    if (fx.kind === "summonDefenderFromHand") {
      state.p2.monsterZones[0] = null;
      delete lead.targetZoneIndex;
    }
  }
  const pending = resolveFixture(state, lead);
  const result = resolveFixture(pending, { action: "activate-trap", zoneIndex: 0 });
  return { state, pending, result };
}
