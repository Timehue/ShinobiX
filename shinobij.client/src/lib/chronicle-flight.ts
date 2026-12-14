import { motionAllowed } from "./chronicle-clash";

type Path = "play" | "draw" | "discard" | "return" | "cast" | "set";
type Box = Pick<DOMRect,"width" | "height" | "top" | "left">;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

// Keep the card back independent of the hidden identity. The other motions
// have different takeoffs and release angles. A thrown discard carries spin,
// while a recovered card curves back along the outside of the hand.
const paths = {
  play:    { peak: 108, curl: .16, bank: 1,    spin: 11, pull: .085, lead: 0 },
  cast:    { peak: 132, curl: .22, bank: 1.14, spin: 15, pull: .095, lead: -.12 },
  draw:    { peak: 103, curl: .23, bank: -.85, spin: -9, pull: .043, lead: .17 },
  discard: { peak:  98, curl: .14, bank: 1.19, spin: 32, pull: .12,  lead: -.25 },
  return:  { peak: 124, curl: .31, bank: -1,   spin: -17, pull: .06,  lead: .07 },
  set:     { peak:  97, curl: .125,bank: .82,  spin: 6,  pull: .054, lead: .06 },
} as const;

export function cardPose(t: number, dx: number, dy: number, ratio: number, mode: Path, lane = 0) {
  const profile = paths[mode];
  const distance = Math.hypot(dx, dy) || 1;
  const side = Math.sign(dx) || Math.sign(dy) || 1;
  const weight = clamp(distance / 180);
  const lift = clamp(t / .17);
  const u = clamp((t - .075) / .69);
  const approach = u + profile.lead * u * (1 - u);
  const rebound = clamp((t - .765) / .235);
  const settle = Math.sin(rebound * Math.PI * 2) * (1 - rebound) ** 2;
  const progress = smooth(approach) - (1 - lift) * lift * Math.min(profile.pull, 20 / distance);
  const bank = Math.sin(approach * Math.PI);
  const height = clamp(t / .765);
  const rise = Math.sin(Math.PI * (height + 1.2 * profile.lead * height * (1 - height)));
  const slip = mode === "set" ? 0 : lane * bank;
  const arc = Math.min(94, distance * profile.curl) * (1 + profile.lead * (1 - 2 * approach));
  const z = (rise * profile.peak + Math.max(0, settle) * 18 + slip * 9) * weight;
  const rotation = Math.sin(2 * Math.PI * approach);
  const turn = side * (bank * profile.spin - rotation * 7 - settle * 5) + slip * 6;
  const tilt = Math.sin(Math.PI * (lift - approach)) * 13 + 9 * bank;
  const pitch = (Math.sign(dy) || -side) * (tilt - 13 * rotation - settle * 9);
  const roll = side * profile.bank * (tilt + bank * 6 + settle * 8) - slip * 4;
  const x = dx * progress + side * arc * bank * Math.abs(dy) / distance + 4 * dx * settle / distance - slip * dy * 18 / distance;
  const y = dy * progress - (.38 + .62 * Math.abs(dx) / distance) * arc * bank - rise * 12 + (4 * dy * settle + slip * dx * 18) / distance;
  const scale = 1 + (ratio - 1) * smooth(approach) - .045 * settle;
  return { x, y, z, pitch, roll, turn, scale };
}

// A hand or pile can collapse to a small counter on a phone. Aim for
// its visible centre without scaling a card to the width of the whole rail.
export function cardBounds(table: HTMLElement, element: Element | null | undefined, mine: boolean): Box {
  const r = element?.getBoundingClientRect();
  if (r?.width && r.width < r.height * 1.14) {
    // The last card can sit beyond the edge of a scrolling hand.
    // Arrive at the visible end of the rail without scrolling it.
    const rail = element?.closest(".chronicle-hand")?.getBoundingClientRect();
    if (!rail?.width || r.width > rail.width) return r;
    return { width: r.width, height: r.height,
      top: Math.max(rail.top, Math.min(rail.bottom - r.height, r.top)),
      left: Math.max(rail.left, Math.min(rail.right - r.width, r.left)) };
  }
  const b = table.getBoundingClientRect();
  const w = Math.min(64, b.width * .1);
  const x = r?.width ? r.left + r.width * .5 : b.left + b.width * .5;
  const y = r?.height ? r.top + r.height * .5 : mine ? b.bottom - w : b.top + w;
  return { width: w, height: w * 1.4, top: y - w * .7, left: x - w * .5 };
}

function layerAt(table: HTMLElement, rect: Box, kind: string) {
  const bounds = table.getBoundingClientRect();
  const scale = bounds.width / table.offsetWidth || 1;
  const layer = document.createElement("div");
  layer.className = kind;
  layer.inert = true;
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    left: (rect.left - bounds.left) / scale - table.clientLeft + "px",
    top: (rect.top - bounds.top) / scale - table.clientTop + "px",
    width: rect.width / scale + "px", height: rect.height / scale + "px",
  });
  table.appendChild(layer);
  return layer;
}

function animate(el: HTMLElement, frames: Keyframe[], duration: number, signal: AbortSignal) {
  const motion = el.animate(frames, { duration, fill: "both" });
  const remove = () => {
    el.remove();
    signal.removeEventListener("abort", remove);
    motion.onfinish = motion.oncancel = null;
    motion.cancel();
  };
  signal.addEventListener("abort", remove, { once: true });
  motion.onfinish = motion.oncancel = remove;
}

export function flyCard(table: HTMLElement, from: Box, to: Box & { quarterTurn?: -1 | 0 | 1 }, signal: AbortSignal, mode: Path, face?: HTMLElement, art?: string, lane = 0) {
  if (!from.width || !from.height || !to.width || !to.height || signal.aborted || !table.animate || !motionAllowed()) return;
  const scale = table.getBoundingClientRect().width / table.offsetWidth || 1;
  const dx = (to.left + to.width / 2 - from.left - from.width / 2) / scale;
  const dy = (to.top + to.height / 2 - from.top - from.height / 2) / scale;
  const defense = mode === "set" ? to.quarterTurn ?? 0 : 0;
  const across = (defense ? to.height : to.width) / from.width;
  const along = (defense ? to.width : to.height) / from.height;
  const ratio = Math.max(.28, Math.min(1.32, across, along));
  const duration = mode === "return" ? 590 : mode === "discard" ? 390 : mode === "draw" ? 495 : 470;
  const card = layerAt(table, from, "chronicle-card-flight " + mode);
  const shade = layerAt(table, from, "chronicle-flight-shadow");
  if (face && mode !== "set") {
    face.classList.remove("selected");
    card.appendChild(face);
  } else if (art && mode !== "set") card.style.backgroundImage = `url(${JSON.stringify(art)})`;
  const frames: Keyframe[] = [], shadow: Keyframe[] = [], light: Keyframe[] = [];
  const grain = Math.sign(paths[mode].bank) * (Math.sign(dx) || Math.sign(dy) || 1);
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const { x, y, z, pitch, roll, turn, scale: size } = cardPose(t, dx, dy, ratio, mode, lane);
    const rotation = turn + defense * 90 * smooth(clamp((t - .08) / .67));
    // Match the projected back on both axes as it meets the table.
    const flatten = mode === "set" ? smooth(clamp((t - .08) / .68)) : 0;
    const sx = size + (across - ratio) * flatten;
    const sy = size + (along - ratio) * flatten;
    const fade = 1 - smooth(clamp((t - .8) * 5));
    // The far edge trails the wrist. It straightens before contact.
    const flex = mode === "set" ? 0 : z / 130 * Math.sin(2 * Math.PI * t);
    const sheen = (t - .05) * 2.55 - .95 + roll / 160;
    light.push({
      transform: "translateX(" + (grain * sheen * 100) + "%)",
      opacity: .37 * clamp(z / 106) * fade,
    });
    frames.push({
      transform: `translate(${x}px,${y}px) perspective(640px) translateZ(${z}px) rotateX(${pitch}deg) rotateY(${roll}deg) rotateZ(${rotation}deg) skewY(${flex * 2.8}deg) scale(${sx * (1 - flex * .028)},${sy * (1 + flex * .042)})`,
      opacity: fade,
    });
    shadow.push({
      transform: `translate(${x - z * .16}px,${y + z * .32 + 3}px) rotate(${rotation}deg) scale(${sx * Math.cos(roll * .01745) + z / 690},${sy * Math.cos(pitch * .01745) + z / 824})`,
      filter: "blur(" + (2 + .082 * z) + "px)",
      opacity: fade * (.58 - z / 320),
    });
  }
  if (mode !== "set") {
    const glint = document.createElement("span");
    glint.className = "chronicle-card-sheen";
    card.append(glint);
    animate(glint, light, duration, signal);
  }
  animate(shade, shadow, duration, signal);
  animate(card, frames, duration, signal);
}

// The server has already flipped the Monster or spent the Snare. Resolve
// the old footprint on this frame, including a tilted mat and a resized
// window. The temporary anchor contains no card data and is never painted.
function restingBox(zone: HTMLElement) {
  const anchor = document.createElement("i");
  anchor.className = "chronicle-turn-anchor";
  zone.append(anchor);
  const rect = anchor.getBoundingClientRect();
  anchor.remove();
  return rect;
}

export function turnOrigin(zone: Box, back: Box, snare: boolean, scale: number) {
  const length = snare ? back.height : back.width;
  const height = length ? Math.min(zone.height, length * 1.6) : zone.height;
  const width = Math.min(zone.width, height * 5 / 7);
  const rect = {
    top: zone.top + (zone.height - height) / 2, left: zone.left + (zone.width - width) / 2,
    height, width,
  };
  const x = (back.left + back.width / 2 - zone.left - zone.width / 2) / scale;
  const y = (back.top + back.height / 2 - zone.top - zone.height / 2) / scale;
  const across = (snare ? back.width : back.height) / width;
  const along = length / height;
  return back.width && back.height ? { rect, x, y, across, along }
    : { rect, x: 0, y: 0, across: .76, along: .76 };
}

export function turnCard(table: HTMLElement, zone: HTMLElement, art: string | undefined, signal: AbortSignal, snare: boolean, lastBack?: DOMRect) {
  const box = zone.getBoundingClientRect();
  if (!box.width || !box.height || !zone.animate || signal.aborted) return;
  const scale = table.getBoundingClientRect().width / table.offsetWidth || 1;
  const rest = turnOrigin(box, lastBack ?? restingBox(zone), snare, scale);
  const card = layerAt(table, rest.rect, "chronicle-card-flight turning");
  const shade = layerAt(table, rest.rect, "chronicle-flight-shadow");
  const edge = document.createElement("i");
  edge.className = "chronicle-card-edge";
  card.append(edge);
  if (art) card.style.setProperty("--turn-art", `url(${JSON.stringify(art)})`);
  const sign = zone.closest(".chronicle-zone-row.opponent, .opponent") ? -1 : 1;
  const angle = snare ? 13 : 5;
  const onMat = (t: number) => 1 - smooth(clamp(t / .4));
  const pose = (t: number, y: number, a: number, spin: number, zoom: number, opacity = 1) => ({
    offset: t, opacity,
    transform: `perspective(570px) translate(${rest.x * onMat(t)}px,${sign * y + rest.y * onMat(t)}px) rotateZ(${sign * (spin + (snare ? 0 : 90 * (1 - smooth(clamp(t / .61)))))}deg) rotateY(${a * sign}deg) scale(${zoom},${t ? zoom : rest.along})`,
  });
  // A pressed edge, lifted corner, brief edge-on hold, then the reveal.
  animate(card, [
    pose(0, 0, 0, 0, rest.across), pose(.16, 3, -angle, -2, rest.across * 1.06),
    pose(.27, -7, 38, 3, 1.1), pose(.4, -15, 88, 6, 1.23),
    pose(.445, -17, 95, 5, 1.25), pose(.6, -19, 186, -3, 1.32),
    pose(.76, -12, 174, 1.7, 1.19), pose(.88, -8, 181, -.8, 1.16, .91), pose(1, 0, 180, 0, .97, 0),
  ], 565, signal);
  const shadow = (offset: number, zoom: number, turn: number, lift: number, opacity: number) => ({
    offset, opacity, filter: "blur(" + (2 + lift * .39) + "px)",
    transform: `translate(${rest.x * onMat(offset) - lift * .54}px,${lift + 2 + rest.y * onMat(offset)}px) rotate(${turn * sign}deg) scale(${zoom},${offset ? 1 + lift / 90 : rest.along})`,
  });
  animate(shade, [
    shadow(0, rest.across, snare ? 0 : 90, 0, .55),
    shadow(.24, .83, snare ? 2 : 56, 8, .44),
    shadow(.42, .098, snare ? 5 : 22, 13, .32),
    shadow(.6, 1.17, -3, 16, .26),
    shadow(1, .97, 0, 1, 0),
  ], 565, signal);
}

// A normal draw is a turn boundary, not a Jutsu beat. Require matching
// public deck and hand counts. Both viewpoints see only the traveling back.
export function drawForTurn(table: HTMLElement, mine: boolean) {
  const controller = new AbortController();
  const deck = table.querySelector(mine ? ".chronicle-pile-zone.player" : ".chronicle-pile-zone.opponent");
  const hand = table.querySelector(mine ? ".chronicle-hand" : ".chronicle-opponent-hand");
  const dest = mine ? hand?.lastElementChild ?? hand : hand;
  flyCard(table, cardBounds(table, deck, mine), cardBounds(table, dest, mine), controller.signal, "draw");
  // On the owner's side, let the last card take the weight of the draw.
  // Keep it readable and interactive throughout the handoff.
  if (mine && dest?.matches(".chronicle-card") && dest.animate && motionAllowed()) {
    const pickup = dest.animate([
      { scale: ".96 1.015", opacity: .54 }, { scale: ".96 1.015", opacity: .62, offset: .57 },
      { scale: "1.04 .946", opacity: .94, offset: .71 }, { scale: ".98 1.022", opacity: 1, offset: .84 },
      { scale: "1", opacity: 1 },
    ], { duration: 541 });
    const stop = () => pickup.cancel();
    controller.signal.addEventListener("abort", stop, { once: true });
    pickup.onfinish = pickup.oncancel = () => controller.signal.removeEventListener("abort", stop);
  }
  return controller;
}

// Retain each surviving card's last untransformed centre. A width change
// is a layout pass, so phone rotation never sends the hand flying.
const handShifts = new WeakMap<HTMLElement, Animation>();
type HandLayout = { width: number; height: number; cards: { id: string; x: number; y: number }[] };
export function settleHand(rail: HTMLElement, ids: readonly string[], before?: HandLayout, removed?: number): HandLayout {
  const cards = Array.from(rail.children, (child, i) => {
    const el = child as HTMLElement;
    return { id: ids[i], x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 };
  });
  const width = rail.clientWidth, height = rail.clientHeight;
  const next = { width, height, cards };
  if (!before || width !== before.width || height !== before.height || !motionAllowed() ||
    (before.cards.length === cards.length && cards.every((card, i) => before.cards[i].id === card.id))) return next;
  const pool = before.cards.filter((_, i) => i !== removed);
  // Read offsets before starting the next wave. A second draw can arrive
  // during a return, with the old hand still partway to its resting place.
  const shifts = cards.map((card, i) => {
    const el = rail.children[i] as HTMLElement;
    const prior = handShifts.get(el);
    const [carryX, carryY] = prior ? getComputedStyle(el).translate.split(" ").map(parseFloat) : [];
    const at = pool.findIndex(item => item.id === card.id);
    const start = at === -1 ? undefined : pool.splice(at, 1)[0];
    const dx = start ? start.x - card.x + (carryX || 0) : 0;
    const dy = start ? start.y - card.y + (carryY || 0) : 0;
    return { el, prior, dx, dy, i };
  });
  for (const { el, prior, dx, dy, i } of shifts) {
    prior?.cancel();
    handShifts.delete(el);
    const distance = Math.hypot(dx, dy);
    if (distance < 1 || Math.abs(dx) > width || Math.abs(dy) > height || !el.animate) continue;
    const angle = Math.sign(dx || dy) * Math.min(4, distance / 13);
    const lag = Math.min(6, Math.abs(i - (removed ?? cards.length))) * 12;
    // A card wrapping between rows takes the short diagonal, banking as
    // it clears the adjacent cards and settling into its new position.
    const shift = el.animate([
      { translate: dx + "px " + dy + "px", rotate: "0deg" },
      { translate: dx * .78 + "px " + (dy * .71 - 1) + "px", rotate: -.84 * angle + "deg", offset: .23 },
      { translate: dx * .16 + "px " + (dy * .13 - 3) + "px", rotate: -angle + "deg", offset: .52 },
      { translate: dx * -.06 + "px " + dy * -.034 + "px", rotate: .43 * angle + "deg", offset: .72 },
      { translate: "0px 0", rotate: "0deg" },
    ], { duration: 345 + Math.min(65, distance * .46), delay: lag, fill: "backwards" });
    handShifts.set(el, shift);
    shift.onfinish = shift.oncancel = () => { if (handShifts.get(el) === shift) handShifts.delete(el); };
  }
  return next;
}
