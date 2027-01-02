import { getChronicleCard, type ChronicleProjection, type ChronicleDisplayCard } from "./chronicle-duel";
import { CHRONICLE_EFFECT_IMPACT_MS, chronicleDirectStrike, chronicleEffectTargets, type ChronicleBeat } from "./chronicle-presentation";
import { chronicleMonsterClash, chronicleMotionTier, motionAllowed, landChronicleClashResult, playChronicleMonsterClash } from "./chronicle-clash";
import { playChronicleDirectStrike } from "./chronicle-direct-strike";
import { playChronicleMotionAttack, warmChronicleMotion, type ChronicleMotionFigure } from "./chronicle-motion";
import { holdDeparture, type Departure } from "./chronicle-departure";
import { chronicleFigureSources } from "./chronicle-figure-art";
import { figureFlip } from "./chronicle-figure-facing";
import { chronicleElement } from "./chronicle-techniques";
import { chronicleProfile } from "./chronicle-choreography";
import { shatterStyle } from "./chronicle-shatter";
import { lightBoard, type TableLight } from "./chronicle-light";
import { fieldContactAt } from "./chronicle-field-fx";

type Side = "p1" | "p2";
type Row = "monster" | "backrow";
type Slot = { side: Side; index: number; row: Row };
type Held = ReturnType<typeof holdDeparture>;
export type Contact = { launch: (signal: AbortSignal, contact?: number) => number; cancel: () => void };

// Assign by the confirmed outcome, not by the fact that a slot is now empty.
// In particular an offered Monster can be replaced in the very same slot.
export function departureFor(beats: ChronicleBeat[], { side, index, row }: Slot) {
  for (const beat of beats) {
    if (beat.pending && beat.event.kind !== "monster-summoned") continue;
    for (const event of beat.events) {
      if (event.kind !== "card-destroyed" || event.side !== side || event.sourceZoneIndex !== index) continue;
      const lost = event.cardId ? getChronicleCard(event.cardId) : undefined;
      if (lost?.cardClass === "monster") {
        // This public result identifies even a destroyed set Monster. Keep
        // showing its back until contact and use only its printed element.
        if (row === "monster") return { beat, mode: "destroyed" as const, element: lost.element };
      } else if (row === "backrow") return { beat, mode: "destroyed" as const };
    }
    const zone = beat.event.affectedZones?.find(z => z.side === side && z.row === row && z.zoneIndex === index);
    if (zone?.change === "returned") return { beat, mode: "returned" as const };
  }
  if (row === "backrow" && beats.some(({ event }) =>
    event.kind === "trap-activated" && event.actor === side && event.sourceZoneIndex === index)) return;
  const offer = row === "monster" && beats.find(b => b.event.actor === side &&
    (b.event.kind === "monster-summoned" || b.event.kind === "monster-set" || b.gesture === "summon"));
  const beat = offer || beats.find(b => !b.terminalOnly && !b.pending);
  const mode: Departure = offer ? "offered" : "resolved";
  if (beat) return { beat, mode };
}

// A freshly summoned guard can lose the same battle, leaving no DOM
// figure in either projection. Prepare its public art during the Snare
// and put it on the board only when the hand arc has arrived.
function prepareInterception(
  beat: ChronicleBeat, viewer: Side, zones: Map<string, HTMLButtonElement>, losses: Map<string, Held>, still: boolean,
) {
  const guard = beat.arrivals?.find(a => a.transient);
  if (!guard) return;
  const mine = guard.side === viewer;
  const sprite = chronicleFigureSources(guard.card.id, mine)[0];
  const portrait = sprite && !still ? new Image() : undefined;
  if (portrait && sprite) {
    portrait.src = sprite;
    warmChronicleMotion(guard.card.id, portrait.src);
  }
  return (): ChronicleMotionFigure | undefined => {
    const { side, index, card, instance } = guard;
    const id = (mine ? "me" : "foe") + "-monster-" + index;
    const slot = zones.get(id);
    if (!slot || slot.dataset.instance || slot.dataset.faceDown || losses.has(id)) return;
    const mode = departureFor([beat], { side, index, row: "monster" })?.mode ?? "resolved";
    let fig: ChronicleMotionFigure | undefined;
    if (portrait?.naturalWidth && portrait.naturalHeight) {
      const r = slot.getBoundingClientRect();
      const scale = Math.min(r.width * 1.08 / portrait.naturalWidth, r.height * 1.25 / portrait.naturalHeight);
      const width = scale * portrait.naturalWidth, height = scale * portrait.naturalHeight;
      fig = {
        key: instance, cardId: card.id, src: portrait.src, attack: card.attack, element: card.element,
        mirrored: !mine && figureFlip(card.id, index),
        rect: { left: r.left + (r.width - width) / 2, top: r.bottom - height - 4, width, height },
      };
    }
    losses.set(id, holdDeparture(slot, mine ? "me" : "foe", mode, card.image, fig?.src, fig, still, card.element));
    return fig;
  };
}

export function prepareContacts(
  pending: Map<ChronicleBeat, Contact>, beats: ChronicleBeat[], before: ChronicleProjection,
  after: ChronicleProjection, viewer: Side, zones: Map<string, HTMLButtonElement>,
  figures: Map<string, ChronicleMotionFigure>, sprites: Map<string, string>, cards: Record<string, ChronicleDisplayCard>,
) {
  const key = (side: Side, index: number, row: Row = "monster") => [side === viewer ? "me" : "foe", row, index].join("-");
  const still = !motionAllowed();
  const held = new Map<ChronicleBeat, Map<string, Held>>();
  for (const side of ["p1","p2"] as const) for (const row of ["monster","backrow"] as const) {
    const slots = row === "monster" ? "monsterZones" : "magicTrapZones";
    before[side][slots].forEach((old, index) => {
      if (!old || after[side][slots][index]?.instanceId === old.instanceId) return;
      const exit = departureFor(beats, { side, index, row });
      const id = key(side, index, row);
      const zone = zones.get(id);
      if (!exit || !zone || (still && (exit.mode !== "destroyed" || after[side][slots][index]))) return;
      const card = old.faceUp && old.cardId ? cards[old.cardId] ?? getChronicleCard(old.cardId) : undefined;
      const fig = old.faceUp ? figures.get(old.instanceId) : undefined;
      const sprite = old.faceUp ? sprites.get(old.instanceId) ?? fig?.src : undefined;
      const group = held.get(exit.beat) ?? new Map<string, Held>();
      group.set(id, holdDeparture(zone, side === viewer ? "me" : "foe", exit.mode, card?.image, sprite, fig, still, exit.element));
      held.set(exit.beat, group);
    });
  }
  const snap = (side: Side, index: number) => {
    const old = before[side].monsterZones[index];
    return old?.faceUp ? figures.get(old.instanceId) : undefined;
  };
  for (const beat of beats) {
    const losses = held.get(beat) ?? new Map<string, Held>();
    const intercept = prepareInterception(beat, viewer, zones, losses, still);
    if (still) intercept?.();
    if (still && !losses.size) continue;
    const clash = beat.followThrough ?? chronicleMonsterClash(after.events ?? [], beat.events);
    const direct = chronicleDirectStrike(after.events ?? [], beat.events);
    const event = beat.event;
    const snare = event.kind === "trap-set";
    const set = (snare || event.kind === "monster-set") && event.actor && event.sourceZoneIndex != null
      ? zones.get(key(event.actor, event.sourceZoneIndex, snare ? "backrow" : "monster")) : undefined;
    if (!losses.size && !intercept && !clash && !direct && !set) continue;
    // The projected slot already contains the back. Keep one visible copy
    // during travel and release the stationary back even on cancellation.
    if (set && (snare ? set.dataset.snareSet : set.dataset.faceDown)) set.dataset.placing = beat.id;
    const placed = () => {
      if (set?.dataset.placing === beat.id) delete set.dataset.placing;
    };
    const source = clash && key(clash.attacker, clash.zoneIndex);
    const dest = clash && key(clash.defender, clash.targetZoneIndex);
    const caster = clash && snap(clash.attacker, clash.zoneIndex);
    const defender = clash && snap(clash.defender, clash.targetZoneIndex);
    const card = clash?.cardId ? cards[clash.cardId] ?? getChronicleCard(clash.cardId) : beat.card;
    const element = chronicleElement(card);
    const tier = chronicleMotionTier(card?.cardClass === "monster" ? card.attack : undefined);
    pending.set(beat, {
      cancel: () => { placed(); losses.forEach(item => item.remove()); },
      launch(signal, contact = CHRONICLE_EFFECT_IMPACT_MS) {
        const victim = intercept?.() ?? defender;
        const survives = Boolean(clash && victim && after[clash.defender].monsterZones[clash.targetZoneIndex]?.instanceId === victim.key);
        let delay = contact;
        if (set) {
          const finish = window.setTimeout(placed, delay);
          signal.addEventListener("abort", () => { window.clearTimeout(finish); placed(); }, { once: true });
        }
        if (direct) {
          const zone = zones.get(key(direct.attacker, direct.zoneIndex));
          const health = direct.defender === viewer ? '[data-health="me"]' : '[data-health="foe"]';
          const player = zone?.closest(".chronicle-table")?.querySelector(health)?.closest(".chronicle-combatant");
          delay = playChronicleDirectStrike(zone, player, signal) || delay;
        }
        if (clash && source && dest) {
          const zone = zones.get(dest);
          const rect = zone?.getBoundingClientRect();
          const travel = caster && rect ? playChronicleMotionAttack(caster, { rect: victim?.rect ?? rect, figure: victim || undefined, survives }, signal) : 0;
          if (travel) landChronicleClashResult(zone, tier, travel, signal);
          delay = travel || playChronicleMonsterClash(zones.get(source), zone, element, tier, signal) || delay;
        }
        const lights: TableLight[] = [];
        const point = dest && zones.get(dest);
        if (point && clash) lights.push({ slot: point, element, delay, power: tier === "big" ? 1 : .66 });
        if (!beat.pending) for (const e of beat.events) {
          if (e.kind !== "card-destroyed" || e.sourceZoneIndex == null || !e.side || !e.cardId) continue;
          const fallen = cards[e.cardId] ?? getChronicleCard(e.cardId);
          const slot = zones.get(key(e.side, e.sourceZoneIndex));
          if (!slot || fallen?.cardClass !== "monster") continue;
          const style = shatterStyle(fallen.element);
          lights.push({ slot, element: style.element, power: .92, delay: delay + style.split * 1000 });
        }
        lightBoard(zones.values(), lights, signal);
        losses.forEach((held, id) => {
          const other = id === dest ? caster : id === source ? victim : undefined;
          const rect = other?.rect;
          held.launch(signal, delay, element, rect && [rect.left + rect.width / 2, rect.top + rect.height / 2]);
        });
        return delay;
      },
    });
  }
}

// Impulses move the art within its own zone. Never change the button's
// bounds, legal targeting area, standing stats or combatant health track.
export function reactToTechnique(beat: ChronicleBeat, viewer: Side, zones: Map<string, HTMLButtonElement>, signal: AbortSignal) {
  if (!beat.gesture || beat.pending || signal.aborted || !motionAllowed()) return;
  const element = chronicleElement(beat.card);
  const field = beat.fieldChange === "FIELD ACTIVE";
  const bounds = field ? zones.values().next().value?.closest(".chronicle-duel-stage")?.getBoundingClientRect() : undefined;
  const outcomes = chronicleEffectTargets(beat);
  const ink = beat.card && chronicleProfile(beat.card, beat.gesture).ink;
  const lights: TableLight[] = [];
  if (!field && !beat.followThrough) for (const t of outcomes) {
    if ((t.row !== "monster" && t.row !== "backrow") || t.index == null || t.label === "TARGET") continue;
    const slot = zones.get([t.side === viewer ? "me" : "foe", t.row, t.index].join("-"));
    if (slot) lights.push({ slot, element, ink, power: beat.tone === "snare" ? .74 : .55 });
  }
  for (const [key, zone] of zones) {
    if (!key.includes("-monster-") || !zone.dataset.instance || zone.classList.contains("fx-awaiting")) continue;
    const mine = key.startsWith("me");
    const target = outcomes.find(t => t.row === "monster" && t.index !== undefined &&
      key === [t.side === viewer ? "me" : "foe", "monster", t.index].join("-"));
    if (!field && (!target || target.motif === "shatter" || target.motif === "recall" || target.label === "TARGET")) continue;
    if (field && zone.dataset.faceDown) continue;
    if (beat.arrivals?.some(a => a.instance === zone.dataset.instance)) continue;
    const body = zone.querySelector<HTMLElement>(".chronicle-figure-wrap.loaded") ?? zone.querySelector<HTMLElement>(".chronicle-card");
    if (!body?.animate || !zone.offsetWidth) continue;
    const halt = target?.label === "ATTACK STOPPED" || target?.label === "BATTLE ENDED";
    const locked = beat.gesture === "bind" || beat.gesture === "stance";
    const redirected = beat.gesture === "redirect";
    const weaker = target?.label.includes("−");
    const against = halt || locked || weaker;
    const a = mine ? 1 : -1;
    const rect = field && zone.getBoundingClientRect();
    const delay = rect && bounds?.width && bounds.height ? fieldContactAt(element,
      (rect.left + rect.width * .5 - bounds.left) / bounds.width,
      (rect.top + rect.height * .84 - bounds.top) / bounds.height) : 0;
    if (field) lights.push({ slot: zone, element, ink, power: .75, delay, field: true });
    else if (beat.followThrough) lights.push({ slot: zone, element, ink, power: .66 });
    const thrust = Math.min(1, zone.offsetWidth / 75);
    const x = (redirected ? 14 : locked ? 1 : element === "Wind" ? 10 : element === "Lightning" ? 4 : against ? 3 : 1.7) * a * thrust;
    const y = (halt ? a * 12 : locked || weaker ? 7 : element === "Water" ? -9 : element === "Earth" ? -5 : -6) * thrust;
    const impulse = (k: number, turn: number, brightness: number, offset: number, squash = 0) => ({
      translate: `${x * k}px ${y * k}px`, rotate: turn * a * thrust + "deg",
      scale: `${1 + squash * .52} ${1 - squash}`, filter: "brightness(" + brightness + ")", offset,
    });
    const quick = element === "Lightning", soft = element === "Water" || element === "Wind";
    const action = halt ? [
      impulse(-.33, -2, 1, .07), impulse(1, 6, 1.16, .18, .09), impulse(-.16, -2, 1, .54, -.02),
    ] : locked ? [
      impulse(.96, 3.5, 1.09, .17, .11), impulse(.8, -1.4, .82, .41, .08), impulse(.77, 0, .92, .69, .062),
    ] : redirected ? [
      impulse(-.37, -2, 1, .11), impulse(.97, 8.5, 1.16, .38, -.033), impulse(-.12, -2, 1.04, .69, .03),
    ] : weaker ? [
      impulse(.86, 4.7, .91, .14, .08), impulse(.62, 1.6, .78, .47, .052), impulse(.24, -.75, .96, .71),
    ] : [
      impulse(1, soft ? 4 : 2.2, quick ? 1.24 : 1.13, quick ? .08 : soft ? .36 : .16, -.032),
      impulse(quick ? -.75 : -.23, -1.6, 1.04, quick ? .18 : .55, .031),
      impulse(.11, .62, 1, .77),
    ];
    const recoil = body.animate([impulse(0, 0, 1, 0), ...action, impulse(0, 0, 1, 1)],
      { delay, duration: locked ? 764 : quick ? 405 : soft ? 731 : 548, easing: "ease-out" });
    signal.addEventListener("abort", () => recoil.cancel(), { once: true });
  }
  lightBoard(zones.values(), lights, signal);
}
