import type { ChroniclePresentationEvent } from "./chronicle-duel";
import { isLeviathan } from "./chronicle-figure-art";

type Side = "p1" | "p2";

// Match both the light and the sound to the power visible in the painting.
// The caption and the rules continue to use the card's printed element.
export function summonElement(card: { id: string; element?: string }) {
  if (card.id === "legacy-hundred-storms") return "Lightning";
  if (card.id === "legacy-deathless-ember") return "Fire";
  return card.element ?? "";
}

/** How much ceremony a Monster gets, by its printed ATK: up to 1900 a short
 *  beat, 3000 and over the full entrance and the heavy blow. */
export type ChronicleMotionTier = "small" | "standard" | "big";
export function chronicleMotionTier(attack: number | undefined): ChronicleMotionTier {
  return attack == null ? "standard" : attack >= 3_000 ? "big" : attack <= 1_900 ? "small" : "standard";
}

// Durations in seconds. Reserve enough room for the full projectile path
// when setting the queue clock, even if the rig uses a shorter beam.
export function chronicleCastTiming(attack: number | undefined) {
  const power = Math.min(1, Math.max(0, ((attack ?? 1800) - 300) / 3500));
  return { power, windup: .22 + .42 * power, flight: .16 + .12 * power };
}

/** Per tier: contact (ms), whole run (ms), how far toward the target the
 *  attacker travels, the burst size against the target's width, and the
 *  summon's entrance, steady hold and exit (ms). Contact sits at 43% of the run (45% big),
 *  where chronicle-duel.css puts it in the keyframes. */
const TIERS = {
  small: { impact: 220, run: 510, reach: 0.55, burst: 1.7, enter: 200, hold: 1000, exit: 250 },
  standard: { impact: 330, run: 760, reach: 0.7, burst: 2.3, enter: 250, hold: 1400, exit: 300 },
  big: { impact: 520, run: 1_160, reach: 0.78, burst: 3.3, enter: 350, hold: 1850, exit: 400 },
} as const;

export function chronicleSummonTiming(tier: ChronicleMotionTier, compact = false) {
  const { enter, hold, exit } = compact ? { enter: 100, hold: 850, exit: 150 } : TIERS[tier];
  return { enter, hold, exit, land: enter + hold + exit / 2, total: enter + hold + exit };
}

/** Extra time a big Monster's summon or attack holds the duel's pacing. */
export function chronicleTierHoldMs(tier: ChronicleMotionTier): number {
  return tier === "big" ? 600 : 0;
}

/** Each element's painted target effect (public/combat-vfx, the same plates
 *  the jutsu fights use). An attacker with no element lands the plain hit. */
const ELEMENT_PLATES: Record<string, string> = {
  Fire: "/combat-vfx/fire60-smart.webp",
  Water: "/combat-vfx/water60.webp",
  Earth: "/combat-vfx/earth60.webp",
  Wind: "/combat-vfx/wind60.webp",
  Lightning: "/combat-vfx/lightning60.webp",
};
const PLAIN_PLATE = "/chronicle/fx/direct-impact-v1.webp";

export function chronicleClashPlate(element: string | undefined): string {
  return ELEMENT_PLATES[element ?? ""] ?? PLAIN_PLATE;
}

let primed = false;
/** Fetched when a duel board opens so the first blow does not land blank. */
export function primeChronicleClash(): void {
  if (primed || typeof Image === "undefined") return;
  primed = true;
  for (const src of Object.values(ELEMENT_PLATES)) new Image().src = src;
}

export type ChronicleMonsterClash = {
  attacker: Side;
  zoneIndex: number;
  defender: Side;
  targetZoneIndex: number;
  cardId?: string;
  /** Battle damage the action dealt to a duelist, if any. */
  damage?: number;
};

/** The Monster-on-Monster battle that resolved in `fresh`, if one did. A
 *  declaration that opened a Snare window has not resolved yet: the blow is
 *  staged when the pass that releases it arrives. A Snare that answers is left
 *  to the effect director, because it may stop or redirect the attack. */
export function chronicleMonsterClash(events: readonly ChroniclePresentationEvent[], fresh: readonly ChroniclePresentationEvent[]): ChronicleMonsterClash | null {
  const actions = new Map<string, ChroniclePresentationEvent[]>();
  for (const event of fresh) {
    const id = event.actionId ?? event.id;
    actions.set(id, [...(actions.get(id) ?? []), event]);
  }
  for (const group of actions.values()) {
    const lead = group[0];
    if (group.some(event => event.kind === "response-opened")) continue;
    const declared = lead.kind === "response-passed"
      ? events.slice(0, events.indexOf(lead)).findLast(event => event.kind !== "response-opened")
      : lead;
    if (declared?.kind !== "attack-declared" || declared.targetZoneIndex == null || declared.sourceZoneIndex == null
      || !declared.actor || !declared.targetSide) continue;
    const damage = group.find(event => event.kind === "damage" && event.amount)?.amount;
    return {
      attacker: declared.actor,
      zoneIndex: declared.sourceZoneIndex,
      defender: declared.targetSide,
      targetZoneIndex: declared.targetZoneIndex,
      cardId: declared.cardId,
      damage,
    };
  }
  return null;
}

export function motionAllowed(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    && !document.documentElement.classList.contains("lite-fx");
}

// A direct attack and a monster clash can both shake the same mat.
// Only the newest use of a class can end it, even if an older scene aborts.
const removals = new WeakMap<Element, Map<string, () => void>>();
export function restartChronicleClass(el: Element | null | undefined, cls: string, durationMs: number, signal?: AbortSignal) {
  if (!el || signal?.aborted) return;
  const pending = removals.get(el) ?? new Map<string, () => void>();
  removals.set(el, pending);
  pending.get(cls)?.();
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  const stop = () => {
    if (pending.get(cls) !== stop) return;
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    pending.delete(cls);
    el.classList.remove(cls);
  };
  const timer = window.setTimeout(stop, durationMs);
  pending.set(cls, stop);
  signal?.addEventListener("abort", stop, { once: true });
  return stop;
}

function landBurst(table: HTMLElement, zone: HTMLElement, plate: string, tier: ChronicleMotionTier, breaking = false, signal?: AbortSignal) {
  const bounds = table.getBoundingClientRect();
  const end = zone.getBoundingClientRect();
  const scale = bounds.width / table.offsetWidth || 1;
  const burst = document.createElement("span");
  burst.className = `chronicle-clash-burst ${tier}${plate ? "" : " plateless"}`;
  if (breaking) burst.classList.add("breaking");
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = `${(end.left + end.width / 2 - bounds.left) / scale}px`;
  burst.style.top = `${(end.top + end.height - bounds.top) / scale}px`;
  burst.style.setProperty("--clash-burst", `${Math.round(Math.min(tier === "big" ? 440 : 300, Math.max(85, end.width / scale * (breaking ? 1.65 : TIERS[tier].burst))))}px`);
  burst.style.setProperty("--clash-plate", plate ? `url(${JSON.stringify(plate)})` : "none");
  table.appendChild(burst);
  restartChronicleClass(zone, "fx-clash-hit", 520, signal);
  restartChronicleClass(table.querySelector(".chronicle-playmat"), tier === "big" ? "impact-heavy" : "impact", tier === "big" ? 640 : 450, signal);
  const remove = () => {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", remove);
    burst.remove();
  };
  const timer = window.setTimeout(remove, breaking ? 260 : tier === "big" ? 1_500 : 1_150);
  signal?.addEventListener("abort", remove, { once: true });
  return burst;
}

/**
 * The attacker leaves its zone, crosses the mat and strikes the defender:
 * wind-up, dash, a held beat on contact while the attacker's element bursts
 * over the target, then the run home. A big attacker rises before it dives
 * and lands a heavier burst; a small one makes a quick hop. Imperative like
 * the rest of the card motion layer, and nothing moves under Reduce Motion or
 * the lite tier.
 *
 * Returns how long the caller should hold the results (destruction, damage
 * numbers) so they land with the blow; 0 when nothing travels.
 */
export function playChronicleMonsterClash(
  from: HTMLElement | null | undefined,
  to: HTMLElement | null | undefined,
  element: string | undefined,
  tier: ChronicleMotionTier = "standard",
  signal?: AbortSignal,
): number {
  const table = from?.closest<HTMLElement>(".chronicle-table");
  if (!from?.isConnected || !to?.isConnected || !table || signal?.aborted || document.hidden || !motionAllowed()) return 0;
  const bounds = table.getBoundingClientRect();
  const start = from.getBoundingClientRect();
  const end = to.getBoundingClientRect();
  if (!bounds.width || !start.width || !end.width) return 0;
  const scale = bounds.width / table.offsetWidth || 1;
  const dx = (end.left + end.width / 2 - start.left - start.width / 2) / scale;
  const dy = (end.top + end.height / 2 - start.top - start.height / 2) / scale;
  const { impact, run, reach } = TIERS[tier];
  // Stop short of the target so the two read as meeting, not overlapping.
  from.style.setProperty("--clash-x", `${Math.round(dx * reach)}px`);
  from.style.setProperty("--clash-y", `${Math.round(dy * reach)}px`);
  from.style.setProperty("--clash-back-x", `${Math.round(dx * -0.09)}px`);
  from.style.setProperty("--clash-back-y", `${Math.round(dy * -0.09)}px`);
  from.style.setProperty("--clash-ms", `${run}ms`);
  from.dataset.clashTier = tier;
  restartChronicleClass(from, "fx-clash", run, signal);
  onImpact(table, to, impact, chronicleClashPlate(element), tier, signal, from);
  return impact;
}

function onImpact(table: HTMLElement, zone: HTMLElement, delay: number, plate: string, tier: ChronicleMotionTier, signal?: AbortSignal, from?: HTMLElement) {
  if (signal?.aborted) return;
  const breaking = !!zone.querySelector(".chronicle-card-ghost.destroyed");
  const cancel = () => window.clearTimeout(timer);
  const timer = window.setTimeout(() => {
    signal?.removeEventListener("abort", cancel);
    if (signal?.aborted || from?.isConnected === false || !zone.isConnected || !table.isConnected || document.hidden || !motionAllowed()) return;
    landBurst(table, zone, plate, tier, breaking, signal);
  }, delay);
  signal?.addEventListener("abort", cancel, { once: true });
}

/** The landing of a blow the motion layer (lib/chronicle-motion) painted:
 *  only the target's hit pulse and the mat's jolt. */
export function landChronicleClashResult(to: HTMLElement | null | undefined, tier: ChronicleMotionTier, delayMs: number, signal?: AbortSignal): void {
  const table = to?.closest<HTMLElement>(".chronicle-table");
  if (!to || !table) return;
  onImpact(table, to, delayMs, "", tier, signal);
}

// On short screens the player can be scrolled down to the hand. Frame the
// portrait in the visible part of the mat without moving their scroll position.
export function fitChronicleCutIn(stage: HTMLElement, cutIn: HTMLElement, zone?: HTMLElement | null) {
  const field = stage.getBoundingClientRect();
  const shell = stage.closest(".chronicle-shell")?.getBoundingClientRect();
  const scale = field.width / stage.offsetWidth || 1;
  const top = Math.max(0, Math.max(shell?.top ?? 0, 0) - field.top);
  const bottom = Math.max(0, field.bottom - Math.min(shell?.bottom ?? innerHeight, innerHeight));
  const fit = field.height - top - bottom >= 130;
  cutIn.style.setProperty("--cut-top", (fit ? top / scale : 0) + "px");
  cutIn.style.setProperty("--cut-bottom", (fit ? bottom / scale : 0) + "px");
  if (zone) {
    // Finish on the actual standing height. Wide swimmers and tall
    // upright figures share a slot, but their feet sit at different levels.
    const painted = zone.querySelector(".chronicle-figure-wrap.loaded img.chronicle-figure")?.getBoundingClientRect();
    const dest = painted?.height ? painted : zone.getBoundingClientRect();
    cutIn.style.setProperty("--cut-landing-height", (dest.height / scale) + "px");
    cutIn.style.setProperty("--cut-target-x", (dest.left + dest.width / 2 - field.left) / scale + "px");
    cutIn.style.setProperty("--cut-target-y", (dest.top + dest.height / 2 - field.top - (fit ? top : 0)) / scale + "px");
  }
}

/**
 * A summon cut-in: the creature's painted card art sweeps across the table in
 * a slanted band, the creature itself steps through it, and its name lands.
 * A small Monster gets a quick, slimmer band; a big one a longer, taller one,
 * and it lands on its zone in a burst of its element. Only face-up summons
 * are announced, so a Set card never leaks its identity.
 */
export function playChronicleSummonCutIn(
  stage: HTMLElement | null | undefined,
  card: { id: string; name: string; image?: string; element?: string; rarity?: string; attack?: number } | undefined,
  figure: string | undefined,
  side: "me" | "foe",
  elementColor: string | undefined,
  tier: ChronicleMotionTier = "standard",
  zone?: HTMLElement | null,
  focus: [number, number, number] = [50, 30, 36],
  compact = false,
  signal?: AbortSignal,
) {
  if (!stage || !card || zone?.dataset.faceDown || !motionAllowed() || signal?.aborted) return;
  const timing = chronicleSummonTiming(tier, compact);
  const length = timing.total;
  const cutIn = document.createElement("div");
  cutIn.className = `chronicle-summon-cut-in ${side} ${tier}`;
  cutIn.setAttribute("aria-hidden", "true");
  cutIn.style.setProperty("--cut-ms", `${length}ms`);
  cutIn.style.setProperty("--cut-enter", `${timing.enter}ms`);
  cutIn.style.setProperty("--cut-out", `${timing.enter + timing.hold}ms`);
  cutIn.style.setProperty("--cut-exit", `${timing.exit}ms`);
  if (!compact) fitChronicleCutIn(stage, cutIn, zone);
  cutIn.classList.add(compact ? "compact" : "staged");
  if (figure && isLeviathan(card.id)) cutIn.classList.add("leviathan");
  if (card.element) cutIn.dataset.element = card.element;
  if (elementColor) cutIn.style.setProperty("--chronicle-element", elementColor);
  const band = document.createElement("span");
  band.className = "chronicle-summon-cut-in__band";
  if (card.image) band.style.backgroundImage = `url(${JSON.stringify(card.image)})`;
  // The card art is portrait and the band is a wide strip: stretched across
  // it, only a sliver showed. A window in the band frames the Monster's main
  // part instead (focus: its centre and height, in percent of the art).
  const art = document.createElement("span");
  art.className = "chronicle-summon-cut-in__art";
  const pic = document.createElement("img");
  pic.fetchPriority = "high";
  pic.onerror = () => pic.remove();
  if (card.image) pic.src = card.image;
  pic.alt = "";
  const [x, y, h] = focus;
  // Never narrower than the window (the art is about 0.7 wide to 1 tall), so
  // its own edges never show inside it.
  pic.style.height = `max(${Math.min(520, Math.max(240, 7800 / h)).toFixed(0)}%, 148cqw)`;
  pic.style.transform = `translate(-${x}%, -${y}%)`;
  art.appendChild(pic);
  band.appendChild(art);
  cutIn.appendChild(band);
  if (figure) {
    const img = document.createElement("img");
    img.className = "chronicle-summon-cut-in__figure";
    img.fetchPriority = "high";
    img.src = figure;
    img.alt = "";
    // A figure that fails to load leaves the painted band on its own.
    img.onerror = () => img.remove();
    cutIn.appendChild(img);
  }
  const name = document.createElement("strong");
  name.textContent = card.name;
  if (!compact && card.rarity) {
    cutIn.dataset.rarity = card.rarity;
    name.dataset.caption = [card.rarity, card.element, card.attack != null ? "ATK " + card.attack : ""].filter(Boolean).join("  ·  ");
  }
  cutIn.appendChild(name);
  stage.appendChild(cutIn);
  const timer = window.setTimeout(() => cutIn.remove(), length);
  signal?.addEventListener("abort", () => {
    window.clearTimeout(timer);
    cutIn.remove();
  }, { once: true });
  return cutIn;
}

export function landChronicleSummon(zone: HTMLElement, element: string | undefined, tier: ChronicleMotionTier = "big") {
  const table = zone.closest<HTMLElement>(".chronicle-table");
  if (table && !zone.dataset.faceDown && motionAllowed()) return landBurst(table, zone, chronicleClashPlate(element), tier);
}
