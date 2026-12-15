import { getChronicleCard, type ChronicleDisplayCard, type ChroniclePresentationEvent, type ChronicleProjection } from "./chronicle-duel";
import type { ChronicleSfx } from "./chronicle-sfx";
import { answeredAction, attachChronicleOutcomes, chronicleGesture, type ChronicleArrival, type ChronicleGesture } from "./chronicle-effects";
import { MAX_SHATTER_MS } from "./chronicle-shatter";
import { chronicleCastTiming, chronicleMotionTier, chronicleTierHoldMs, chronicleSummonTiming, type ChronicleMonsterClash } from "./chronicle-clash";

type Side = "p1" | "p2";
export type ChronicleBeat = {
  id: string;
  event: ChroniclePresentationEvent;
  events: ChroniclePresentationEvent[];
  title: string;
  actor: string;
  card?: ChronicleDisplayCard;
  explanation?: string;
  results: string[];
  tone: "set" | "snare" | "jutsu" | "strike" | "summon" | "break";
  motif: "seal" | "shatter" | "recall" | "surge" | "impact";
  cue: ChronicleSfx;
  winner?: Side | "draw";
  terminalOnly?: boolean;
  source?: ChroniclePresentationEvent;
  answered?: ChroniclePresentationEvent;
  pending?: boolean;
  followThrough?: ChronicleMonsterClash;
  intercepted?: { side: Side; index: number };
  gesture?: ChronicleGesture;
  arrivals?: ChronicleArrival[];
  drawCount?: number;
  draws?: Partial<Record<Side, number>>;
  discards?: Partial<Record<Side, number>>;
  recovered?: boolean;
  fieldChange?: string;
};

export const CHRONICLE_EFFECT_IMPACT_MS = 360;
const SNARE_IMPACT_MS = 510;

export function chronicleBeatDuration(event: ChroniclePresentationEvent): number {
  if (event.kind === "duel-ended") return 0;
  if (event.kind === "monster-set") return 520;
  if (event.kind === "trap-activated" || event.kind === "magic-activated") return 2_200;

  const card = event.cardId && ["monster-summoned", "monster-flipped", "attack-declared"].includes(event.kind) ? getChronicleCard(event.cardId) : undefined;
  if (event.kind === "monster-summoned" || event.kind === "monster-flipped")
    return chronicleSummonTiming(chronicleMotionTier(card?.cardClass === "monster" ? card.attack : undefined)).total;
  const hold = card?.cardClass === "monster" ? chronicleTierHoldMs(chronicleMotionTier(card.attack)) : 0;
  return hold + (event.kind === "attack-declared" || event.kind === "response-passed" ? 1_500 : 1_100);
}

// The AI and both viewers use the same upper bound, including the Snare
// intervention before a continued attack. Compact playback drops the
// intervention, but never the last fragments of a confirmed defeat.
function destructionDuration(beat: ChronicleBeat, compact: boolean, contact: number) {
  if (beat.pending || !beat.events.some(e => e.kind === "card-destroyed")) return 0;
  if (beat.tone !== "strike" && !beat.followThrough) return contact + MAX_SHATTER_MS;
  const id = beat.followThrough?.cardId ?? beat.source?.cardId ?? beat.event.cardId;
  const attacker = id && getChronicleCard(id);
  const cast = chronicleCastTiming(attacker && attacker.cardClass === "monster" ? attacker.attack : undefined);
  const travel = Math.round((cast.windup + cast.flight) * 1000);
  const answer = beat.followThrough && !compact ? contact : 0;
  return Math.max(compact ? 1680 : 1710, answer + travel + MAX_SHATTER_MS);
}

export function chronicleBeatTiming(beat: ChronicleBeat, remaining: number, lite = false) {
  const arrival = beat.arrivals?.[0];
  const compact = remaining > 3 || Boolean(beat.pending);
  const tier = chronicleMotionTier(arrival?.card.attack);
  const summon = chronicleSummonTiming(tier, compact);
  // Finish the hand arc before the portrait breaks through. A summon
  // released by another effect shares that effect's contact instead.
  // Let the trap finish turning before the mechanism snaps shut. Every
  // consumer uses this same instant, including an interrupted battle.
  const contact = !lite && !compact && beat.tone === "snare" && beat.gesture ? SNARE_IMPACT_MS : CHRONICLE_EFFECT_IMPACT_MS;
  const offset = beat.gesture || arrival ? contact : 0;
  const releasedStrike = beat.event.kind === "response-passed" && beat.source?.kind === "attack-declared";
  const base = chronicleBeatDuration(releasedStrike ? beat.source! : beat.event);
  const regular = compact ? Math.min(1100, base) : Math.max(base, arrival && !beat.followThrough ? offset + summon.total : 0);
  const duration = lite ? (beat.drawCount === 3 ? 780 : 600) : Math.max(regular, destructionDuration(beat, compact, contact));
  return { compact, tier, summon, contact, offset: compact ? 0 : offset, duration };
}

/** Both AI hosts wait for exactly the same beats the board will present. */
export function chronicleReplayDelay(previous: ChronicleProjection | null, next: ChronicleProjection, lite = false): number {
  if (next.responseWindow?.responder === next.viewerSide) return 0;
  if (!next.events) return next.log.at(-1) !== previous?.log.at(-1) ? 1_250 : 350;
  const seen = new Set(previous?.events?.map(event => event.id) ?? []);
  const beats = chronicleBeats(next.events.filter(e => !seen.has(e.id)), {}, { p1: "", p2: "" }, next.events);
  attachChronicleOutcomes(beats, previous, next, {});
  const duration = beats.reduce((sum, beat, i) => sum + (beat.terminalOnly ? 0 :
    chronicleBeatTiming(beat, beats.length - i - 1, lite).duration), 0);
  return duration ? duration + 120 : 350;
}

export type ChronicleDirectStrike = { attacker: Side; zoneIndex: number; defender: Side; amount: number };

/** The direct attack whose damage landed in `fresh`, if one did. With nothing
 * to respond with, the declaration and its damage are one action. When a Snare
 * window opens between them, the damage arrives with the action that closes
 * it: a pass, or a Snare that answers without stopping the attack (one that
 * only weakens the attacker). The declaration is then read back out of the
 * history. A Snare can also turn a declared direct attack onto a Monster
 * (Long Watch), so after a Snare only the server's own Damage Step line proves
 * the blow reached the duelist. A Snare that stopped or reflected the attack
 * is not a direct hit. */
export function chronicleDirectStrike(events: readonly ChroniclePresentationEvent[], fresh: readonly ChroniclePresentationEvent[]): ChronicleDirectStrike | null {
  for (const hit of fresh) {
    if (hit.kind !== "damage" || !hit.side || !hit.amount) continue;
    const lead = fresh.find(event => (event.actionId ?? event.id) === (hit.actionId ?? hit.id));
    const released = lead?.kind === "response-passed"
      || (lead?.kind === "trap-activated" && Boolean(lead.details?.some(line => /attacks directly for/.test(line))));
    const declared = released
      ? events.slice(0, events.indexOf(lead)).findLast(event => event.kind !== "response-opened")
      : lead;
    if (declared?.kind === "attack-declared" && declared.targetZoneIndex == null && declared.actor
      && declared.actor !== hit.side && declared.sourceZoneIndex != null)
      return { attacker: declared.actor, zoneIndex: declared.sourceZoneIndex, defender: hit.side, amount: hit.amount };
  }
  return null;
}

export type ChronicleEffectTarget = {
  side: Side;
  row: "monster" | "backrow" | "health" | "field" | "hand" | "grave" | "caster";
  index?: number;
  label: string;
  motif: ChronicleBeat["motif"];
};

function statLabel(zone: { attackDelta?: number; defenseDelta?: number }) {
  const delta = (value: number) => `${value > 0 ? "+" : "−"}${Math.abs(value).toLocaleString()}`;
  return [zone.attackDelta ? `ATK ${delta(zone.attackDelta)}` : "", zone.defenseDelta ? `DEF ${delta(zone.defenseDelta)}` : ""].filter(Boolean).join(" · ");
}

/** Target labels describe confirmed results, never just the printed intent. */
export function chronicleEffectTargets(beat: ChronicleBeat): ChronicleEffectTarget[] {
  if (beat.event.kind === "monster-set") return [];
  const targets = new Map<string, ChronicleEffectTarget>();
  const add = (target: ChronicleEffectTarget) => targets.set(`${target.side}:${target.row}:${target.index}`, target);
  for (const zone of beat.event.affectedZones ?? []) {
    if (zone.change === "removed" && beat.event.kind === "monster-summoned") continue;
    const stats = statLabel(zone);
    add({ side: zone.side, row: zone.row, index: zone.zoneIndex,
      label: zone.change === "returned" ? "RETURNED" : stats || (zone.change === "position" ?
        (beat.gesture === "bind" ? "FACE DOWN" : "POSITION CHANGED") : "LEFT FIELD"),
      motif: zone.change === "returned" ? "recall" : zone.change === "stats" ? "surge" : "seal" });
  }
  for (const event of beat.events) {
    if (event.kind === "card-destroyed" && event.side) {
      const card = event.cardId ? getChronicleCard(event.cardId) : undefined;
      add({ side: event.side, row: card?.cardClass === "monster" ? "monster" : "backrow", index: event.sourceZoneIndex, label: "DESTROYED", motif: "shatter" });
    }
    if ((event.kind === "damage" || event.kind === "healing") && event.side)
      add({ side: event.side, row: "health", label: `${event.kind === "damage" ? "−" : "+"}${(event.amount ?? 0).toLocaleString()} HP`, motif: event.kind === "damage" ? "impact" : "surge" });
  }
  const source = beat.source ?? beat.event;
  const actor = source.actor;
  if (actor && !beat.pending) {
    if (beat.recovered) add({ side: actor, row: "hand", label: "RECOVERED", motif: "recall" });
    for (const side of ["p1", "p2"] as const) {
      const drawn = beat.draws?.[side] ?? (side === actor ? beat.drawCount : 0);
      const discarded = beat.discards?.[side];
      if (drawn) add({ side, row: "hand", label: `DRAW ×${drawn}`, motif: "recall" });
      if (discarded) add({ side, row: "grave", label: `DISCARD ×${discarded}`, motif: "seal" });
    }
    if (beat.fieldChange) add({ side: actor, row: "field", label: beat.fieldChange, motif: beat.fieldChange === "FIELD CLEARED" ? "shatter" : "seal" });
    for (const arrival of beat.arrivals ?? []) {
      if (arrival.transient && targets.has(`${arrival.side}:monster:${arrival.index}`)) continue;
      if (beat.gesture) add({ side: arrival.side, row: "monster", index: arrival.index,
        label: beat.gesture === "redirect" ? "REDIRECTED" : beat.gesture === "revive" ? "REVIVED" : "SUMMONED", motif: "surge" });
    }
    const clash = beat.followThrough;
    if (clash && beat.gesture === "redirect" && !targets.has(`${clash.defender}:monster:${clash.targetZoneIndex}`)) {
      add({ side: clash.defender, row: "monster", index: clash.targetZoneIndex, label: "REDIRECTED", motif: "seal" });
    }
    if (beat.gesture === "counter" && beat.answered?.actor) {
      const snare = beat.answered.kind === "trap-activated";
      add({ side: beat.answered.actor, row: snare ? "backrow" : "caster", index: beat.answered.sourceZoneIndex,
        label: snare ? "SNARE NEGATED" : "JUTSU NEGATED", motif: "seal" });
    }
    if ((beat.gesture === "reflect" || beat.gesture === "smoke") && source.targetSide && source.targetZoneIndex != null)
      add({ side: source.targetSide, row: "monster", index: source.targetZoneIndex,
        label: beat.card?.cardClass === "trap" && beat.card.effect.kind === "endBattlePhase" ? "BATTLE ENDED" : "ATTACK STOPPED", motif: "seal" });
  }
  if (beat.pending && source.targetSide && source.targetZoneIndex != null) {
    add({ side: source.targetSide, row: beat.card?.cardClass === "magic" && beat.card.effect.targetScope === "opponentMagicTrap" ? "backrow" : "monster",
      index: source.targetZoneIndex, label: "PENDING", motif: "seal" });
  } else if (!targets.size && beat.event.targetSide && beat.event.targetZoneIndex != null) {
    const blocked = !beat.pending && (beat.gesture === "smoke" || beat.gesture === "reflect");
    add({ side: beat.event.targetSide, row: beat.card?.cardClass === "magic" && beat.card.effect.targetScope === "opponentMagicTrap" ? "backrow" : "monster",
      index: beat.event.targetZoneIndex, label: blocked ? "ATTACK STOPPED" : beat.tone === "strike" ? "ATTACK" : "TARGET", motif: blocked ? "seal" : beat.motif });
  }
  return [...targets.values()];
}

// Between a Snare and the blow it allows, show the intervention alone.
// A destroyed combatant has no final stat delta. Never present the printed
// amount as the actual loss, since ATK may already have reached zero.
export function chronicleInterventionCopy(beat: ChronicleBeat) {
  const { followThrough, gesture, card } = beat;
  if (!followThrough || beat.pending) return;
  if (gesture === "redirect") {
    const guard = beat.arrivals?.find(a => a.side === followThrough.defender && a.index === followThrough.targetZoneIndex);
    return guard ? guard.card.name + " intercepts" : "Redirected to Monster Zone " + (followThrough.targetZoneIndex + 1);
  }
  const zone = beat.event.affectedZones?.find(z => z.row === "monster" && z.change === "stats");
  const stats = zone && statLabel(zone);
  if (stats) return gesture === "stance" ? "Guard raised · " + stats : stats + " · Attack continues";
  if (card?.cardClass === "trap" && card.effect.kind === "modifyAttackUntilEndTurn" && (card.effect.amount ?? 0) < 0)
    return "ATK penalty · Attack continues";
  return "Attack continues";
}

/** Short, confirmed results for the table. Keep the full event history
 * for Last effect and avoid leading with a cost when the effect resolved. */
export function chronicleImpactCopy(beat: ChronicleBeat) {
  const fallback = beat.results[0];
  if (beat.pending || !beat.gesture) return fallback;
  const { gesture, events, arrivals, followThrough: clash } = beat;
  const paid = events.find(e => e.kind === "damage" && e.side === beat.source?.actor)?.amount;
  const cost = paid ? ` · −${paid.toLocaleString()} HP` : "";
  const arrival = arrivals?.length === 1 ? arrivals[0] : undefined;
  if (gesture === "counter" && beat.answered) {
    const what = beat.answered.kind === "trap-activated" ? "Snare" : "Jutsu";
    const discard = beat.source?.actor && beat.discards?.[beat.source.actor];
    return what + " negated" + (discard ? " · Discard ×" + discard : cost);
  }
  if (gesture === "revive" && arrival) return arrival.card.name + " revived from the Graveyard.";
  if (gesture === "summon" && arrival) return arrival.card.name + " summoned" + cost;
  if (gesture === "recover" && beat.recovered) return "Card recovered from the Graveyard.";
  if (gesture === "draw" && beat.drawCount) {
    const actor = beat.source?.actor;
    const discard = actor ? beat.discards?.[actor] : 0;
    const draw = "Draw ×" + beat.drawCount;
    const both = beat.draws?.p1 && beat.draws.p1 === beat.draws.p2 && beat.discards?.p1 === beat.discards?.p2;
    const drop = discard ? "Discard ×" + discard : "";
    const cycle = beat.card?.cardClass === "magic" && beat.card.effect.kind === "cycleBothHands";
    const steps = cycle ? [drop, draw] : [draw, drop];
    return (both ? "Both players · " : "") + steps.filter(Boolean).join(" → ");
  }
  if (beat.fieldChange === "FIELD CLEARED") return "Field Jutsu destroyed.";
  const trap = beat.card?.cardClass === "trap" ? beat.card.effect : undefined;
  if (trap?.targetScope === "triggerAttacker" && !trap.originatingActionContinues) {
    if (gesture === "return" && beat.event.affectedZones?.some(z => z.change === "returned"))
      return "Attack stopped · Attacker returned to hand.";
    if (gesture === "stance" && beat.event.affectedZones?.some(z => z.change === "position"))
      return "Attack stopped · Attacker switched to defense.";
  }
  if (gesture === "reflect" && events.some(e => e.kind === "damage" && e.amount)) return "Reflected · " + fallback;
  if (gesture === "break") {
    if (trap?.kind === "destroyAttackerAndDamageBoth" && events.some(e => e.kind === "card-destroyed") &&
        ["p1", "p2"].every(side => events.some(e => e.kind === "damage" && e.side === side && e.amount)))
      return "Attacker destroyed · Both players lost HP.";
    const healed = events.find(e => e.kind === "healing")?.amount;
    if (healed && events.some(e => e.kind === "card-destroyed"))
      return "Card destroyed · +" + healed.toLocaleString() + " HP";
  }
  if (clash && gesture === "redirect") {
    const zone = clash.targetZoneIndex + 1;
    return events.some(e => e.kind === "damage" || e.kind === "card-destroyed")
      ? "Zone " + zone + " · " + fallback : "Attack redirected to Monster Zone " + zone + ".";
  }
  if (clash && gesture !== "break") {
    const change = chronicleEffectTargets(beat).find(t => t.row === "monster" && t.motif === "surge");
    if (change) return change.label + " · " + fallback;
  }
  if (beat.fieldChange === "FIELD ACTIVE" && !beat.event.affectedZones?.length) return "Field active.";
  return fallback;
}

// Keep the strip on the same part of the action as the callout. The full
// history stays available on demand even when several plays arrive at once.
export function chronicleBattleLine(beat: ChronicleBeat, phase: "reveal" | "answer" | "impact" | "settle" = "impact") {
  if (beat.tone === "set") return beat.results[0];
  const name = beat.card?.name;
  if (phase === "reveal" && !beat.pending) {
    const lead = beat.tone === "strike" ? "Attack" : beat.title;
    return lead + " · " + (name ?? beat.actor);
  }
  const result = (phase === "answer" && chronicleInterventionCopy(beat)) || beat.results[0];
  return name && !result.includes(name) ? name + " · " + result : result;
}

export function chronicleEventCopy(event: ChroniclePresentationEvent, cards: Record<string, ChronicleDisplayCard>, names: Record<Side, string>): string {
  const actor = event.actor ? names[event.actor] : "A duelist";
  if (event.kind === "monster-set") return `${actor} set a Monster face-down in Defense Position.`;
  const side = event.side ? names[event.side] : actor;
  const card = event.cardId ? (cards[event.cardId] ?? getChronicleCard(event.cardId))?.name : undefined;
  switch (event.kind) {
    case "monster-summoned": return `${actor} summoned ${card ?? "a Monster"}.`;
    case "monster-flipped": return `${actor} Flip Summoned ${card ?? "a Monster"}.`;
    case "position-changed": return `${actor} changed ${card ?? "a Monster"}'s battle position.`;
    case "magic-activated": return `${actor} activated ${card ?? "a Jutsu"}.`;
    case "trap-set": return `${actor} set ${card ?? "a hidden Snare"}.`;
    case "trap-activated": return `${actor} activated ${card ?? "a Snare"}.`;
    case "attack-declared": return `${actor} declared an attack with ${card ?? "a Monster"}.`;
    case "response-opened": return `${actor} can activate a Snare before play continues.`;
    case "response-passed": return `${actor} passed. The pending action continues.`;
    case "card-destroyed": return `${card ?? "A card"} controlled by ${side} was destroyed.`;
    case "damage": return `${side} took ${(event.amount ?? 0).toLocaleString()} damage.`;
    case "healing": return `${side} recovered ${(event.amount ?? 0).toLocaleString()} Health Points.`;
    case "phase-changed": return `${actor} entered ${(event.phase ?? "the next phase").replace(/(\d)/, " $1")}.`;
    case "turn-started": return `Turn ${event.turnNumber} began for ${actor}.`;
    case "duel-ended": return event.winner === "draw" ? "The duel ended in a draw." : `${names[event.winner ?? "p1"]} won the duel.`;
  }
}

/** One committed action is one readable cause → result beat. Older persisted
 * events still work, but never combine separate activations just by timestamp. */
export function chronicleBeats(events: readonly ChroniclePresentationEvent[], cards: Record<string, ChronicleDisplayCard>, names: Record<Side, string>, history: readonly ChroniclePresentationEvent[] = events): ChronicleBeat[] {
  const groups: ChroniclePresentationEvent[][] = [];
  for (const item of events) {
    // The owner knows the card in their private projection. The animated
    // play, timeline and recap must look identical from either seat.
    let event = item;
    if (item.kind === "monster-set") {
      event = { ...item };
      delete event.cardId;
      delete event.details;
    }
    const previous = groups.at(-1);
    if (event.actionId && previous?.[0].actionId === event.actionId) previous.push(event);
    else groups.push([event]);
  }
  return groups.flatMap((group) => {
    const event = group.find(item => !["response-opened", "phase-changed", "turn-started"].includes(item.kind));
    if (!event) return [];
    const answered = answeredAction(event, history);
    const source = event.kind === "response-passed" && (answered?.kind === "magic-activated" || answered?.kind === "trap-activated" || answered?.kind === "attack-declared") ? answered : event;
    const card = source.cardId ? cards[source.cardId] ?? getChronicleCard(source.cardId) : undefined;
    const gesture = source.kind === "magic-activated" || source.kind === "trap-activated" ? chronicleGesture(card) : undefined;
    const tone = event.kind === "monster-set" ? "set"
      : source.kind === "trap-activated" || source.kind === "trap-set" ? "snare"
      : source.kind === "magic-activated" ? "jutsu"
      : event.kind === "attack-declared" || event.kind === "response-passed" ? "strike"
      : event.kind === "card-destroyed" || event.kind === "damage" ? "break" : "summon";
    const title = tone === "strike" && chronicleDirectStrike(history, group) ? "Direct hit"
      : event !== source ? (source.kind === "trap-activated" ? "Snare resolved" : source.kind === "attack-declared" ? "Attack resolved" : "Jutsu resolved")
      : event.kind === "trap-activated" ? "Snare revealed" : event.kind === "magic-activated" ? "Jutsu activated"
      : event.kind === "attack-declared" ? "Attack declared" : event.kind === "response-passed" ? "Response passed"
      : event.kind === "trap-set" ? "Snare prepared" : event.kind === "monster-set" ? "Monster set"
      : event.kind === "card-destroyed" ? "Card destroyed" : event.kind === "damage" ? "Damage dealt"
      : event.kind === "healing" ? "Health restored" : event.kind === "duel-ended" ? "Duel complete" : event.kind === "position-changed" ? "Position changed" : "Monster summoned";
    const effectKind = card && card.cardClass !== "monster" ? card.effect.kind : "";
    const motif = /destroy/i.test(effectKind) || tone === "break" ? "shatter"
      : /return|exile/i.test(effectKind) ? "recall"
      : /modify|heal|draw|borrow|weaken/i.test(effectKind) || tone === "jutsu" ? "surge" : tone === "strike" ? "impact" : "seal";
    const outcomes = group.filter((item) => ["card-destroyed", "damage", "healing"].includes(item.kind));
    const destroyed = outcomes.filter(item => item.kind === "card-destroyed").length;
    const results = [
      ...(destroyed > 1 ? [`${destroyed} cards destroyed.`] : []),
      ...outcomes.map((item) => chronicleEventCopy(item, cards, names)),
      ...new Set(group.flatMap(item => item.details ?? [])),
      ...group.filter((item) => item.kind === "response-opened").map((item) => chronicleEventCopy(item, cards, names)),
    ];
    return [{
      id: event.actionId ?? event.id, event, events: group, title, card,
      source, answered, gesture, pending: group.some(item => item.kind === "response-opened"),
      actor: names[source.actor ?? source.side ?? "p1"], tone, motif,
      winner: group.find(item => item.kind === "duel-ended")?.winner,
      terminalOnly: event.kind === "duel-ended",
      explanation: event.kind === "trap-activated" || event.kind === "magic-activated" ? card?.effectText : undefined,
      results: results.length ? [...new Set(results)] : [chronicleEventCopy(event, cards, names)],
      cue: event.kind === "healing" ? "heal" : event.kind === "trap-activated" ? "snare" : tone === "jutsu" ? "activate"
        : event.kind.endsWith("-set") ? "set" : tone === "strike" ? "attack" : tone === "break" ? "destroy" : "summon",
    } satisfies ChronicleBeat];
  });
}

// Preserve the last public readout while a blow travels. A single refresh
// can include several actions, so release the values one impact at a time.
// Only the display waits. Costs, available actions and rules use live HP.
type Health = Record<Side, number>;
export class ChronicleHealth {
  private before = new Map<ChronicleBeat, Health>();

  hold(beats: ChronicleBeat[], previous: ChronicleProjection) {
    const values = { p1: previous.p1.lifePoints, p2: previous.p2.lifePoints };
    for (const beat of beats) {
      if (beat.terminalOnly || beat.pending) continue;
      for (const event of beat.events) {
        if (!event.side || !event.amount || (event.kind !== "damage" && event.kind !== "healing")) continue;
        if (!this.before.has(beat)) this.before.set(beat, { ...values });
        values[event.side] = Math.max(0, values[event.side] + event.amount * (event.kind === "damage" ? -1 : 1));
      }
    }
    return this.current();
  }

  release(beat?: ChronicleBeat) {
    if (beat) this.before.delete(beat);
    else this.before.clear();
    return this.current();
  }

  private current(): Health | null { return this.before.values().next().value ?? null; }
}

/** The queue survives projection refreshes. A refresh must not cancel timers
 * or mark an unplayed beat as played. Initial/reconnected history is adopted. */
export class ChronicleBeatQueue {
  private seen: Set<string> | null = null;
  private pending: ChronicleBeat[] = [];
  observe(events: readonly ChroniclePresentationEvent[], cards: Record<string, ChronicleDisplayCard>, names: Record<Side, string>, before?: ChronicleProjection | null, after?: ChronicleProjection) {
    const fresh = this.seen ? events.filter((event) => !this.seen!.has(event.id)) : [];
    this.seen ??= new Set();
    for (const event of events) this.seen.add(event.id);
    // More than six projected history windows, bounded for very long matches.
    while (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
    const beats = chronicleBeats(fresh, cards, names, events);
    if (after) attachChronicleOutcomes(beats, before ?? null, after, cards);
    this.pending.push(...beats);
    return beats;
  }
  reset() {
    this.seen = null;
    this.pending = [];
  }
  get length() { return this.pending.length; }
  take() { return this.pending.shift(); }
  clear() {
    const winner = this.pending.findLast(beat => beat.winner)?.winner;
    this.pending = [];
    return winner;
  }
}
