import type { ChroniclePresentationEvent } from "./chronicle-duel";

type Side = "p1" | "p2";

/** How much ceremony a Monster gets, by its printed ATK: up to 1900 a short
 *  beat, 3000 and over the full entrance and the heavy blow. */
export type ChronicleMotionTier = "small" | "standard" | "big";
export function chronicleMotionTier(attack: number | undefined): ChronicleMotionTier {
  return attack == null ? "standard" : attack >= 3_000 ? "big" : attack <= 1_900 ? "small" : "standard";
}

/** Per tier: contact (ms), whole run (ms), how far toward the target the
 *  attacker travels, the burst size against the target's width, and the
 *  summon cut-in's length (ms). Contact sits at 43% of the run (45% big),
 *  where chronicle-duel.css puts it in the keyframes. */
const TIERS = {
  small: { impact: 220, run: 510, reach: 0.55, burst: 1.7, cutIn: 800 },
  standard: { impact: 330, run: 760, reach: 0.7, burst: 2.3, cutIn: 1_250 },
  big: { impact: 520, run: 1_160, reach: 0.78, burst: 3.3, cutIn: 1_800 },
} as const;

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

function motionAllowed(): boolean {
  return typeof window.matchMedia === "function"
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    && !document.documentElement.classList.contains("lite-fx");
}

function restartClass(el: Element | null | undefined, cls: string, durationMs: number): void {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  window.setTimeout(() => el.classList.remove(cls), durationMs);
}

/** A painted plate bursting at the foot of a zone, with an optional number. */
function landBurst(table: HTMLElement, zone: HTMLElement, plate: string, tier: ChronicleMotionTier, number?: string): void {
  const bounds = table.getBoundingClientRect();
  const end = zone.getBoundingClientRect();
  const scale = bounds.width / table.offsetWidth || 1;
  const burst = document.createElement("span");
  burst.className = `chronicle-clash-burst ${tier}${plate ? "" : " plateless"}`;
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = `${(end.left + end.width / 2 - bounds.left) / scale}px`;
  burst.style.top = `${(end.top + end.height - bounds.top) / scale}px`;
  burst.style.setProperty("--clash-burst", `${Math.round(Math.min(tier === "big" ? 440 : 300, Math.max(100, end.width / scale * TIERS[tier].burst)))}px`);
  burst.style.setProperty("--clash-plate", plate ? `url(${JSON.stringify(plate)})` : "none");
  if (number) burst.appendChild(document.createElement("b")).textContent = number;
  table.appendChild(burst);
  restartClass(zone, "fx-clash-hit", 520);
  restartClass(table.querySelector(".chronicle-playmat"), tier === "big" ? "impact-heavy" : "impact", tier === "big" ? 640 : 450);
  window.setTimeout(() => burst.remove(), tier === "big" ? 1_500 : 1_150);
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
  damage: number | undefined,
  tier: ChronicleMotionTier = "standard",
): number {
  const table = from?.closest<HTMLElement>(".chronicle-table");
  if (!from || !to || !table || !motionAllowed()) return 0;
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
  restartClass(from, "fx-clash", run);
  window.setTimeout(() => landBurst(table, to, chronicleClashPlate(element), tier, damage ? `−${damage.toLocaleString()}` : undefined), impact);
  return impact;
}

/** The landing of a blow the motion layer (lib/chronicle-motion) painted:
 *  only the damage number, the target's hit pulse and the mat's jolt. */
export function landChronicleClashResult(to: HTMLElement | null | undefined, damage: number | undefined, tier: ChronicleMotionTier, delayMs: number): void {
  const table = to?.closest<HTMLElement>(".chronicle-table");
  if (!to || !table) return;
  window.setTimeout(() => landBurst(table, to, "", tier, damage ? `−${damage.toLocaleString()}` : undefined), delayMs);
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
  card: { name: string; image?: string; element?: string } | undefined,
  figure: string | undefined,
  side: "me" | "foe",
  elementColor: string | undefined,
  tier: ChronicleMotionTier = "standard",
  zone?: HTMLElement | null,
  focus: [number, number, number] = [50, 30, 36],
): void {
  if (!stage || !card?.image || !motionAllowed()) return;
  stage.querySelector(".chronicle-summon-cut-in")?.remove();
  const length = TIERS[tier].cutIn;
  const cutIn = document.createElement("div");
  cutIn.className = `chronicle-summon-cut-in ${side} ${tier}`;
  cutIn.setAttribute("aria-hidden", "true");
  cutIn.style.setProperty("--cut-ms", `${length}ms`);
  if (elementColor) cutIn.style.setProperty("--chronicle-element", elementColor);
  const band = document.createElement("span");
  band.className = "chronicle-summon-cut-in__band";
  band.style.backgroundImage = `url(${JSON.stringify(card.image)})`;
  // The card art is portrait and the band is a wide strip: stretched across
  // it, only a sliver showed. A window in the band frames the Monster's main
  // part instead (focus: its centre and height, in percent of the art).
  const art = document.createElement("span");
  art.className = "chronicle-summon-cut-in__art";
  const pic = document.createElement("img");
  pic.src = card.image;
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
    img.src = figure;
    img.alt = "";
    // A figure that fails to load leaves the painted band on its own.
    img.onerror = () => img.remove();
    cutIn.appendChild(img);
  }
  const name = document.createElement("strong");
  name.textContent = card.name;
  cutIn.appendChild(name);
  stage.appendChild(cutIn);
  window.setTimeout(() => cutIn.remove(), length);
  const table = zone?.closest<HTMLElement>(".chronicle-table");
  if (tier === "big" && zone && table)
    window.setTimeout(() => landBurst(table, zone, chronicleClashPlate(card.element), "big"), length - 280);
}
