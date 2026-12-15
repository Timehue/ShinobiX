import { lightBoard } from "./chronicle-light";
import { cardBounds, flyCard, turnCard } from "./chronicle-flight";
import { playSummonSurface } from "./chronicle-tide";
import { chronicleArtFocus, chronicleFrontRig } from "./chronicle-motion";
import { arrivalRig, leviathan, mythicPortraits } from "./chronicle-portrait";
import { chronicleFigureSources } from "./chronicle-figure-art";
import { ELEMENT } from "./chronicle-card-art";
import { summonElement, landChronicleSummon, motionAllowed, playChronicleSummonCutIn } from "./chronicle-clash";
import { playScore, primeScore, summonScore } from "./chronicle-score";
import type { ChronicleBeat, chronicleBeatTiming } from "./chronicle-presentation";

type Side = "p1" | "p2";
type Timing = ReturnType<typeof chronicleBeatTiming>;
export type HandOrigin = { index: number; rect: DOMRect; cardId?: string; element: HTMLElement };

// The standing rig centres the torso. Frame the eyes in the wide banner.
const portraitY: Record<string, number> = {
  "legacy-hundred-storms": 29, "legacy-duel-sovereign": 29,
  "legacy-silent-empire": 33, "legacy-world-awakener": 29,
  "legacy-horizons-end": 32, "legacy-first-flame": 32,
};
function portraitFocus(id: string): [number, number, number] | undefined {
  const focus = chronicleArtFocus(id);
  return portraitY[id] ? [focus?.[0] ?? 50, portraitY[id], focus?.[2] ?? 60] : focus;
}

export function spawnLifeFloat(anchor: HTMLElement | null | undefined, delta: number) {
  if (!anchor || !delta || !anchor.isConnected || document.hidden) return;
  const float = document.createElement("span");
  float.className = "chronicle-float " + (delta < 0 ? "damage" : "heal");
  float.textContent = (delta < 0 ? "−" : "+") + Math.abs(delta).toLocaleString();
  anchor.appendChild(float);
  window.setTimeout(() => float.remove(), 1400);
}

function later(signal: AbortSignal, delay: number, run: () => void) {
  if (signal.aborted) return;
  if (!delay) return run();
  const id = window.setTimeout(run, delay);
  signal.addEventListener("abort", () => window.clearTimeout(id), { once: true });
}

export function captureHandCard(rail: HTMLElement | null, index: number, cardId?: string): HandOrigin | undefined {
  const card = rail?.children[index];
  if (!(card instanceof HTMLElement) || !motionAllowed()) return;
  return { index, rect: card.getBoundingClientRect(), cardId, element: card.cloneNode(true) as HTMLElement };
}

export function playChronicleScene(
  stage: HTMLElement, beat: ChronicleBeat, timing: Timing,
  viewer: Side, zones: Map<string, HTMLButtonElement>, origin: HandOrigin | undefined,
  signal: AbortSignal, lastBack?: DOMRect,
) {
  const table = stage.closest<HTMLElement>(".chronicle-table");
  if (!table || !motionAllowed()) return;
  const { event, card, arrivals } = beat;
  const prefix = (side?: Side) => side === viewer ? "me" : "foe";
  const slot = zones.get(`${prefix(event.actor)}-${event.kind.startsWith("trap-") ? "backrow" : "monster"}-${event.sourceZoneIndex}`);
  const handFor = (mine: boolean) => table.querySelector<HTMLElement>(mine ? ".chronicle-hand" : ".chronicle-opponent-hand");
  const cardBox = (el: Element | null | undefined, mine: boolean) => cardBounds(table, el, mine);
  if (event.kind === "monster-set" || event.kind === "trap-set") {
    // Only the back travels. The viewer determines the turn direction
    // even when the hand sits alongside the mat in landscape.
    const defense = event.kind === "monster-set";
    const back = slot?.querySelector<HTMLElement>(defense ? ":scope > .chronicle-card.back" : ":scope > .chronicle-card");
    if (back && slot?.dataset.placing === beat.id) {
      const own = event.actor === viewer;
      const hand = handFor(own);
      const from = own && origin ? origin.rect : cardBox(hand?.querySelector(".chronicle-card") ?? hand, own);
      const { top, left, width, height } = back.getBoundingClientRect();
      const quarterTurn = defense ? (own ? 1 : -1) : 0;
      flyCard(table, from, { top, left, width, height, quarterTurn }, signal, "set");
    }
    return;
  }
  if (slot && (event.kind === "trap-activated" || event.kind === "monster-flipped")) {
    turnCard(table, slot, card?.image, signal, event.kind === "trap-activated", lastBack);
  }
  if (event.kind === "monster-summoned" || event.kind === "magic-activated") {
    const own = event.actor === viewer;
    const hand = handFor(own);
    const cast = event.kind === "magic-activated";
    const dest = cast ? stage.querySelector<HTMLElement>(".chronicle-effect-card") : slot;
    const start = own && origin?.cardId === event.cardId ? origin : undefined;
    const goal = dest?.getBoundingClientRect();
    const target = goal?.width ? goal : cast ? cardBox(stage, own) : undefined;
    if (target) flyCard(table, start?.rect ?? cardBox(hand?.querySelector(".chronicle-card") ?? hand, own),
      target, signal, cast ? "cast" : "play", start?.element, card?.image);
  }
  for (const side of ["p1", "p2"] as const) {
    const count = beat.draws?.[side] ?? (beat.recovered && beat.source?.actor === side ? 1 : 0);
    const discards = beat.discards?.[side] ?? 0;
    if (!count && !discards) continue;
    const own = side === viewer;
    const cycle = card?.cardClass === "magic" && card.effect.kind === "cycleBothHands";
    const hit = timing.contact + (side !== beat.source?.actor ? 70 : 0);
    const grave = table.querySelector(own ? '[data-grave="me"]' : '[data-grave="foe"]');
    const deck = table.querySelector(own ? ".chronicle-pile-zone.player" : ".chronicle-pile-zone.opponent");
    const hand = handFor(own);
    const destinations = hand?.querySelectorAll<HTMLElement>(".chronicle-card");
    const end = (i: number) => cardBox(destinations?.[Math.max(0, destinations.length - 1 - i)] ?? hand, own);
    for (let i = 0; i < Math.min(discards, 4); i++) {
      later(signal, hit + i * 110 + (cycle ? 0 : count * 150 + 275), () => {
        flyCard(table, end(i), cardBox(grave, own), signal, "discard", undefined, undefined, i - (Math.min(discards, 4) - 1) / 2);
      });
    }
    for (let i = 0; i < Math.min(count, 4); i++) {
      later(signal, hit + i * 155 + (cycle ? 290 : 0), () => {
        flyCard(table, cardBox(beat.recovered ? grave : deck, own), end(i), signal, "draw", undefined, undefined, i - (Math.min(count, 4) - 1) / 2);
      });
    }
  }
  if (!arrivals?.length) return;
  const { tier, compact, offset, summon } = timing;
  const first = arrivals[0];
  // A defender intercepting a live attack lands in its slot immediately.
  // A full-screen entrance here would conceal the redirected strike.
  const inPlace = arrivals.length > 1 || Boolean(beat.followThrough);
  const element = summonElement(first.card);
  const premium = first.card.rarity === "mythic" || first.card.rarity === "legendary";
  const getZone = (arrival: typeof first) => {
    const el = zones.get(`${prefix(arrival.side)}-monster-${arrival.index}`);
    if (!el || el.dataset.faceDown) return;
    if (arrival.transient) return beat.followThrough && !el.dataset.instance ? el : undefined;
    return el.dataset.instance === arrival.instance ? el : undefined;
  };
  const zone = getZone(first);
  if (!zone) return;
  if (beat.followThrough && !compact) {
    const mine = first.side === viewer;
    flyCard(table, cardBox(handFor(mine), mine), zone.getBoundingClientRect(), signal, "play", undefined, first.card.image);
    const intercept = summonScore(first.card, mine)?.reveal;
    if (intercept?.length) later(signal, timing.contact, () => {
      if (getZone(first)) playScore(intercept, signal);
    });
  }
  const figure = chronicleFigureSources(first.card.id)[0];
  const voice = !inPlace && !compact ? summonScore(first.card, first.side === viewer) : undefined;
  if (voice) primeScore([...voice.rise, ...voice.reveal, ...voice.land]);
  // Only a public arrival with a current, face-up destination reaches here.
  // Share the download with the renderer while the card travels.
  const preview = figure && !compact && !inPlace ? new Image() : undefined;
  if (preview && figure) preview.src = figure;
  if (!inPlace) later(signal, offset, () => {
    if (!getZone(first)) return;
    const cut = playChronicleSummonCutIn(stage, first.card, figure, prefix(first.side),
      ELEMENT[element]?.color, tier, zone, portraitFocus(first.card.id), compact, signal);
    if (!compact) {
      if (cut) {
        const id = first.card.id, view = chronicleFrontRig(id);
        const rig = id === "tc-116" ? leviathan : mythicPortraits[id] ?? (view && arrivalRig(id, view, 0));
        playSummonSurface(cut, element, false, summon.land, signal, summon.enter + summon.hold * (rig?.beat ?? .4));
      }
      if (voice) playScore(voice.rise, signal);
      later(signal, summon.enter, () => {
        if (!getZone(first) || table.dataset.response || !motionAllowed()) return;
        if (voice) playScore(voice.reveal, signal);
      });
    }
  });
  // A busy frame can put the director's end tick ahead of the landing
  // timer. Only a natural completion may flush an overdue contact.
  let landed = false;
  const landSound = () => {
    if (!voice?.land.length || landed || inPlace || beat.pending || signal.aborted || document.hidden ||
        !motionAllowed() || !getZone(first) || table.dataset.response) return;
    landed = true;
    playScore(voice.land, signal);
  };
  arrivals.forEach((arrival, i) => {
    const el = getZone(arrival);
    if (!el) return;
    const land = inPlace ? timing.contact + i * 80 : offset + summon.land;
    if (!beat.pending) el.classList.add("fx-awaiting");
    const clear = () => el.classList.remove("fx-awaiting");
    signal.addEventListener("abort", clear, { once: true });
    later(signal, Math.max(0, land - (compact || inPlace ? 180 : 45)), () => {
      clear();
      if (!getZone(arrival)) return;
      el.classList.remove("fx-summoned");
      void el.offsetWidth;
      if (!compact && !inPlace && !beat.pending) {
        el.dataset.descent = element === "Water" || element === "Wind" ? "drift"
          : element === "Lightning" ? "snap" : tier === "big" || element === "Earth" ? "weight" : "step";
      } else delete el.dataset.descent;
      el.classList.add("fx-summoned");
      const finish = () => {
        if (el.dataset.entrance === arrival.instance) {
          el.classList.remove("fx-summoned");
          delete el.dataset.entrance;
          delete el.dataset.descent;
        }
      };
      el.dataset.entrance = arrival.instance;
      window.setTimeout(finish, 1400);
    });
    later(signal, land, () => {
      if (!getZone(arrival) || beat.pending) return;
      // A landing can outlast the queue entry. The brief reflection
      // expires on the image even if the next card starts immediately.
      if (!compact && motionAllowed() && !table.dataset.response) lightBoard(zones.values(), [{
        slot: el, element: summonElement(arrival.card), power: inPlace ? .53 : tier === "big" ? 1.18 : premium ? 1 : .67,
      }]);
      if (!inPlace && !compact && (tier === "big" || premium)) {
        const burst = landChronicleSummon(el, element, tier);
        if (burst && playSummonSurface(burst, element, true, tier === "big" ? 1280 : 960)) {
          burst.classList.add("plateless");
        }
      }
      landSound();
    });
  });
  return { landSound, preview };
}
