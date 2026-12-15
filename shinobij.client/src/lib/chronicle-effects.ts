import type { ChronicleEffectKind } from "../../../shared/chronicle-duel";
import { getChronicleCard, type ChronicleDisplayCard, type ChronicleProjection, type ChroniclePresentationEvent } from "./chronicle-duel";
import type { ChronicleBeat } from "./chronicle-presentation";

// The opening gesture belongs to the technique. Its impact belongs to the
// public projection, including when a different action releases the effect.
export const chronicleGestures = {
  drawCards: "draw", drawThenDiscardRandom: "draw", cycleBothHands: "draw",
  healLifePoints: "heal", modifyAttackUntilEndTurn: "empower",
  modifyDefenseUntilEndTurn: "empower", modifyAttackAndDefense: "empower",
  battleShieldEquip: "empower", destroyOneMonster: "break",
  destroyLowDefenseMonster: "break", destroyOneMagicTrap: "break",
  destroyOneMagicTrapAndHeal: "break", destroyActiveField: "field",
  destroyAllMonsters: "sweep", destroyAllOpponentMonsters: "sweep",
  destroyAllMagicTraps: "sweep", destroyAllOpponentMagicTraps: "sweep",
  destroyAllAttackPositionMonsters: "sweep", destroyLowestAttackWhenOutnumbered: "break",
  negateOneAttack: "smoke", negateAttackAndInflictDamage: "reflect",
  destroyAttackerAndDamageBoth: "break", destroyAttackerIfTargetDestroyed: "break",
  borrowAttackerDefense: "empower", redirectAttackToHighestDefense: "redirect",
  defensiveFeint: "stance", summonDefenderFromHand: "redirect", endBattlePhase: "smoke",
  weakenSummonedMonster: "weaken", sealSummonedMonsterFaceDown: "bind",
  setFieldEnvironment: "field", changeOneMonsterPosition: "stance",
  returnOneMonsterToHand: "return", recoverOneGraveyardCard: "recover",
  reviveLevel4OrLowerMonster: "revive", reviveOneMonster: "revive",
  negateMonsterTargetingCard: "counter", reviveLevel4OrLowerNormalMonster: "revive",
  callSummon: "summon", summonShadowDoubles: "split",
} as const satisfies Record<ChronicleEffectKind, string>;

export function chronicleGesture(card?: ChronicleDisplayCard) {
  if (!card || card.cardClass === "monster") return;
  if (card.cardClass === "trap" && card.effect.trigger === "onMagicActivated" && !card.effect.originatingActionContinues)
    return "counter";
  return chronicleGestures[card.effect.kind];
}

export type ChronicleArrival = {
  side: "p1" | "p2"; index: number; instance: string;
  transient?: true;
  card: Extract<ChronicleDisplayCard, { cardClass: "monster" }>;
};
export type ChronicleGesture = ReturnType<typeof chronicleGesture>;

export function attachChronicleOutcomes(
  beats: ChronicleBeat[], before: ChronicleProjection | null, after: ChronicleProjection,
  cards: Record<string, ChronicleDisplayCard>,
) {
  if (!before || !beats.length || after.turnNumber < before.turnNumber) return;
  const last = beats.at(-1)!;
  for (const side of ["p1", "p2"] as const) {
    after[side].monsterZones.forEach((zone, index) => {
      const old = before[side].monsterZones[index];
      if (!zone?.faceUp || !zone.cardId || (old?.faceUp && old.instanceId === zone.instanceId)) return;
      const card = cards[zone.cardId] ?? getChronicleCard(zone.cardId);
      if (card?.cardClass !== "monster") return;
      const owner = beats.findLast(({ event }) => event.actor === side
        && (event.kind === "monster-summoned" || event.kind === "monster-flipped")
        && event.sourceZoneIndex === index && event.cardId === card.id)
        ?? beats.findLast(beat => beat.source?.actor === side && ["split", "revive", "summon", "redirect"].includes(beat.gesture ?? ""));
      if (owner) (owner.arrivals ??= []).push({ side, index, card, instance: zone.instanceId });
    });
    // Count both participants in a hand cycle. A resolved normal Jutsu
    // itself accounts for one new graveyard card on the caster's side.
    if (last.gesture === "draw" && !last.pending && last.card?.cardClass === "magic") {
      const caster = last.source?.actor === side;
      const { kind, amount, penaltyAmount } = last.card.effect;
      if (caster || kind === "cycleBothHands") {
        const draws = Math.min(amount ?? 1, before[side].deckCount - after[side].deckCount);
        const spent = after[side].graveyard.length - before[side].graveyard.length - Number(caster);
        const discards = Math.min(kind === "cycleBothHands" ? 1 : penaltyAmount ?? 0, spent);
        if (draws > 0) {
          (last.draws ??= {})[side] = draws;
          if (caster) last.drawCount = draws;
        }
        if (discards > 0) (last.discards ??= {})[side] = discards;
      }
    }
    if (last.source?.actor === side && !last.pending) {
      if (last.gesture === "counter" && last.card?.cardClass === "trap" &&
          before[side].handCount === after[side].handCount + 1 &&
          after[side].graveyard.length > before[side].graveyard.length) {
        (last.discards ??= {})[side] = 1;
      }
      if (last.gesture === "recover") {
        // The Jutsu itself can enter the pile in the same step. Compare the
        // public multiset so equal pile sizes and duplicates still work.
        const remaining = [...after[side].graveyard];
        last.recovered = before[side].graveyard.some(id => {
          const index = remaining.indexOf(id);
          if (index < 0) return true;
          remaining.splice(index, 1);
          return false;
        });
      }
      if ((last.gesture === "field" || last.gesture === "sweep") && (before.activeField?.cardId !== after.activeField?.cardId
        || (last.gesture === "field" && after.activeField?.cardId === last.card?.id && after.activeField?.owner === side)))
        last.fieldChange = after.activeField ? "FIELD ACTIVE" : "FIELD CLEARED";
    }
  }
  for (const beat of beats) {
    const guard = beat.event.intercept;
    if (guard && !beat.pending && beat.card?.cardClass === "trap" &&
        beat.card.effect.kind === "summonDefenderFromHand") {
      const card = cards[guard.cardId] ?? getChronicleCard(guard.cardId);
      if (card?.cardClass === "monster") beat.arrivals = [{
        side: guard.owner, index: guard.zoneIndex, instance: guard.instanceId, card, transient: true,
      }];
    }
    followingBattle(beat, before, after);
  }
}

// Some Snares change a combatant and still let the declared blow land.
// A completed Damage Step is required, even for effects that usually
// continue play. Never select a redirect by inspecting a hidden DEF.
function followingBattle(beat: ChronicleBeat, before: ChronicleProjection, after: ChronicleProjection) {
  const trap = beat.card;
  if (beat.pending || trap?.cardClass !== "trap" || trap.effect.trigger !== "onAttackDeclared" ||
      !beat.event.details?.some(line => line.includes("Damage Step resolves at"))) return;
  const attack = beat.event.kind === "response-passed" && beat.source
    ? answeredAction(beat.source, after.events ?? []) : beat.answered;
  if (attack?.kind !== "attack-declared" || !attack.actor || attack.sourceZoneIndex == null) return;
  const defender = attack.actor === "p1" ? "p2" : "p1";
  let target = attack.targetZoneIndex;
  if (trap.effect.kind === "summonDefenderFromHand") {
    target = beat.arrivals?.find(a => a.side === defender)?.index;
  } else if (trap.effect.kind === "redirectAttackToHighestDefense") {
    const others = before[defender].monsterZones.flatMap((monster, index) =>
      monster && index !== target ? [{ monster, index }] : []);
    const confirmed = beat.events.find(e => e.kind === "card-destroyed" && e.side === defender &&
      others.some(slot => slot.index === e.sourceZoneIndex && slot.monster.cardId === e.cardId));
    if (confirmed) target = confirmed.sourceZoneIndex;
    else {
      if (others.length > 1 && others.some(({ monster }) => !monster.faceUp || monster.defense == null)) return;
      target = others.sort((a, b) => (b.monster.defense ?? 0) - (a.monster.defense ?? 0) || a.index - b.index)[0]?.index;
    }
  }
  if (target == null) return;
  if (beat.gesture === "redirect" && attack.targetZoneIndex != null && attack.targetZoneIndex !== target)
    beat.intercepted = { side: defender, index: attack.targetZoneIndex };
  beat.followThrough = {
    attacker: attack.actor, zoneIndex: attack.sourceZoneIndex, defender, targetZoneIndex: target,
    cardId: attack.cardId, damage: beat.events.find(e => e.kind === "damage")?.amount,
  };
}

// Passes have their own action ID. Follow only the immediately preceding
// response window, never an unrelated cast from earlier in the match.
export function answeredAction(event: ChroniclePresentationEvent, history: readonly ChroniclePresentationEvent[]) {
  if (event.kind !== "response-passed" && event.kind !== "trap-activated") return;
  const at = history.findIndex(item => item.id === event.id);
  if (at < 1) return;
  const open = history.slice(0, at).findLast(item => item.kind === "response-opened");
  if (!open?.actionId || history[at - 1].actionId !== open.actionId) return;
  return history.find(item => item.actionId === open.actionId);
}
