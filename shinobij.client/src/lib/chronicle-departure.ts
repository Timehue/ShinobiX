import { playChronicleMotionDeath, type ChronicleMotionFigure } from "./chronicle-motion";
import { drawShardLight, shardFlight, shatterStyle, SHARD_FLIGHT_SECONDS, type ShatterStyle } from "./chronicle-shatter";
import { cardBounds, flyCard } from "./chronicle-flight";

export type Departure = "destroyed" | "returned" | "offered" | "resolved";
type Side = "me" | "foe";

const ink = (rgb: number) => "#" + rgb.toString(16).padStart(6, "0");

// A light pen for the same sparks and connecting arcs on devices without
// WebGL. The paper, fragments and their light share one temporary canvas.
function paperPen(c: CanvasRenderingContext2D): Parameters<typeof drawShardLight>[0] {
  return {
    line(x, y, bx, by, width, rgb, alpha) {
      if (alpha < .01 || width < .01) return;
      c.globalAlpha = Math.min(1, alpha);
      c.lineWidth = width;
      c.strokeStyle = ink(rgb);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(bx, by);
      c.stroke();
    },
    mark(shape, x, y, rx, ry, turn, rgb, alpha, phase = 0) {
      if (alpha < .01 || rx <= 0 || ry <= 0) return;
      c.globalAlpha = Math.min(1, alpha);
      const color = ink(rgb);
      c.fillStyle = color;
      c.beginPath();
      if (shape === "curl" || shape === "pool") {
        c.save();
        c.translate(x, y);
        c.rotate(turn);
        c.scale(rx, ry);
        if (shape === "pool") {
          c.ellipse(0, 0, .97, .88, 0, 0, 2 * Math.PI);
          c.globalAlpha *= .37;
          c.fill();
          c.lineWidth = .081;
          c.strokeStyle = "#ceffff";
          c.stroke();
        } else {
          c.moveTo(-1, -.41);
          c.bezierCurveTo(-.71, .48, .6, .64 - phase * .39, 1, -.32);
          c.quadraticCurveTo(0, 1.43, -1, -.41);
          c.fill();
        }
        c.restore();
        return;
      }
      if (shape === "mist" || shape === "vapor" || shape === "star" || shape === "flame" || shape === "jet") {
        c.save();
        c.translate(x, y);
        c.rotate(turn);
        c.scale(rx, ry);
        const gradient = c.createRadialGradient(0, .1, 0, 0, 0, 1);
        gradient.addColorStop(0, color);
        gradient.addColorStop(.45, color + "4d");
        gradient.addColorStop(1, color + "00");
        c.fillStyle = gradient;
        if (shape === "flame" || shape === "jet") {
          c.moveTo(.15 + .21 * Math.sin(phase * 8), -1);
          c.bezierCurveTo(.18, -.2, 1.35, .21, 0, 1);
          c.bezierCurveTo(-.86, .56, -.38, -.17, .15, -1);
          c.fill();
        } else {
          c.fillRect(-1, -1, 2, 2);
          if (shape === "star") {
            c.fillStyle = color;
            for (let i = 0; i < 8; i++) {
              const a = i * Math.PI / 4, d = i % 2 ? .105 : 1;
              c.lineTo(Math.cos(a) * d, Math.sin(a) * d);
            }
            c.fill();
          }
        }
        c.restore();
        return;
      }
      if (shape === "shard" || shape === "stone") {
        const dx = Math.cos(turn), dy = Math.sin(turn);
        c.moveTo(x - dx * rx, y - dy * rx);
        c.lineTo(x + dy * ry, y - dx * ry);
        c.lineTo(x + dx * rx, y + dy * rx);
        c.lineTo(x - dy * ry, y + dx * ry * .43);
        c.closePath();
      } else c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
      if (shape === "ring") {
        c.strokeStyle = c.fillStyle;
        c.lineWidth = 1;
        c.stroke();
      } else c.fill();
    },
  };
}

// A bent inner ring cuts each wedge into two independently turning faces.
function breakCard(ghost: HTMLElement, image: HTMLImageElement, style: ShatterStyle, signal: AbortSignal) {
  const w = ghost.offsetWidth, h = ghost.offsetHeight;
  const canvas = document.createElement("canvas");
  canvas.className = "chronicle-break-pieces";
  const density = Math.min(1.6, window.devicePixelRatio || 1);
  canvas.width = Math.ceil(4 * w * density);
  canvas.height = Math.ceil(4 * h * density);
  const ctx = canvas.getContext("2d");
  if (!ctx || !w || !h) {
    ghost.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(.58)" }], 330).onfinish = () => ghost.remove();
    return;
  }
  const pen = paperPen(ctx);
  const span = Math.max(h, .87 * w);
  const fall = style.element === "Earth" || style.element === "Water" ? h : span;
  const side = ghost.classList.contains("foe") ? -1 : 1;
  const edges = [[0,0],[.42,0],[.87,0],[1,0],[1,.34],[1,.78],[1,1],[.62,1],[.16,1],[0,1],[0,.68],[0,.24]];
  const cracks = edges.map(([x,y], i) => {
    const a = .46 + .17 * Math.sin(i * 1.26);
    return [.47 + a * (x - .47) + Math.sin(i * 8) * .03, .45 + a * (y - .45) + Math.cos(i * 8) * .03];
  });
  const seed = ghost.getBoundingClientRect().left;
  const pieces = edges.flatMap((edge, i) => {
    const j = (i + 1) % edges.length;
    return [
      [[.47, .45], cracks[i], cracks[j]],
      [cracks[i], edge, edges[j], cracks[j]],
    ].map((vertices, b) => {
      const path = new Path2D();
      let x = 0, y = 0;
      for (const [u, v] of vertices) {
        path.lineTo(u * w, v * h);
        x += u / vertices.length;
        y += v / vertices.length;
      }
      path.closePath();
      const q = [0, 1, 2, 3].map(k => .5 + .5 * Math.sin(i * 27 + b * 41 + k * 17 + seed));
      return { path, x, y, q };
    });
  });
  const fit = ghost.classList.contains("figure") ? Math.min : Math.max;
  ghost.appendChild(canvas);
  ghost.style.background = "none";
  ghost.style.borderColor = "transparent";
  const start = performance.now();
  let raf = 0;
  const end = () => { cancelAnimationFrame(raf); ghost.remove(); };
  signal.addEventListener("abort", end, { once: true });
  function draw(now: number) {
    const age = (now - start) / 1000;
    const t = age - style.split;
    if (t >= SHARD_FLIGHT_SECONDS || !ghost.isConnected || document.hidden) return end();
    const c = ctx!;
    c.setTransform(density, 0, 0, density, 0, 0);
    c.clearRect(0, 0, w * 4, h * 4);
    c.translate(w * 1.5, h * 1.5);
    const scale = image.naturalWidth ? fit(w / image.naturalWidth, h / image.naturalHeight) : 0;
    const iw = image.naturalWidth * scale, ih = image.naturalHeight * scale;
    const centres = pieces.map(({ path, x, y, q }) => {
      const p = shardFlight(style, t, x - .5, y - .52, q, .91, side);
      const point = { x: x * w + p.x * span, y: y * h + p.y * fall, a: p.a, wet: p.wet };
      if (p.a <= 0) return point;
      c.save();
      c.translate(point.x, point.y);
      c.rotate(p.spin);
      c.scale(Math.cos(p.tilt), 1);
      c.translate(-x * w, -y * h);
      c.globalAlpha = p.a;
      c.clip(path);
      if (iw && ih) c.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
      else {
        c.fillStyle = "#302941";
        c.fill(path);
      }
      c.globalCompositeOperation = "source-atop";
      const light = Math.min(1, age / style.split * 1.37);
      c.globalAlpha = light * .24 * p.a;
      c.fillStyle = ink(style.rim);
      c.fill(path);
      c.strokeStyle = ink(t < .06 ? style.light : style.rim);
      c.globalAlpha = light * .92 * p.a;
      c.lineWidth = 1.64;
      c.stroke(path);
      c.restore();
      return point;
    });
    c.save();
    c.lineCap = "round";
    drawShardLight(pen, style, t, w * .5, h * .52, fall, centres, side);
    c.restore();
    raf = requestAnimationFrame(draw);
  }
  draw(start);
}

// Hold only the last visible face. A known set card still travels as a back.
export function holdDeparture(
  zone: HTMLElement, side: Side, mode: Departure, image?: string, sprite?: string, fig?: ChronicleMotionFigure, still = false,
  monsterElement?: string,
) {
  const ghost = document.createElement("span");
  ghost.className = `chronicle-card-ghost ${side}${sprite ? " figure" : ""} ${mode}`;
  ghost.style.animation = "none";
  if (still) ghost.classList.add("still");
  const source = sprite ?? image ?? "/chronicle/card-back.webp";
  ghost.style.backgroundImage = `url(${JSON.stringify(source)})`;
  const picture = new Image();
  if (mode === "destroyed" && !still) {
    picture.src = source;
    if (fig) fig.standIn = ghost;
  }
  ghost.setAttribute("aria-hidden", "true");
  if (fig?.mirrored) ghost.style.scale = "-1 1";
  if (fig && zone.offsetHeight) {
    const box = zone.getBoundingClientRect();
    const scale = box.width / zone.offsetWidth || 1;
    Object.assign(ghost.style, {
      inset: "auto", width: fig.rect.width / scale + "px", height: fig.rect.height / scale + "px",
      top: (fig.rect.top - box.top) / scale + "px", left: (fig.rect.left - box.left) / scale + "px",
    });
  }
  zone.appendChild(ghost);
  const remove = () => ghost.remove();
  return {
    remove,
    launch(signal: AbortSignal, delay: number, element?: string, blast?: [number, number]) {
      if (signal.aborted) return remove();
      if (still) {
        signal.addEventListener("abort", remove, { once: true });
        return;
      }
      const table = zone.closest<HTMLElement>(".chronicle-table");
      const hand = table?.querySelector<HTMLElement>(side === "me" ? ".chronicle-hand" : ".chronicle-opponent-hand");
      const run = () => {
        if (signal.aborted || !ghost.isConnected || document.hidden) return remove();
        if (mode === "destroyed") {
          // The slot clips empty cards and can pitch in perspective.
          // Break in stage space above the slots, under the result panel.
          const stage = zone.closest<HTMLElement>(".chronicle-duel-stage") ?? table;
          if (stage) {
            const rect = ghost.getBoundingClientRect();
            const bounds = stage.getBoundingClientRect();
            const scale = bounds.width / stage.offsetWidth || 1;
            Object.assign(ghost.style, {
              left: (rect.left - bounds.left) / scale + "px", top: (rect.top - bounds.top) / scale + "px",
              width: rect.width / scale + "px", height: rect.height / scale + "px",
            });
            stage.appendChild(ghost);
          }
          return breakCard(ghost, picture, shatterStyle(monsterElement ?? fig?.element ?? element), signal);
        }
        if (mode === "returned" && table) {
          const dest = side === "me" ? hand?.lastElementChild ?? hand : hand;
          flyCard(table, cardBounds(table, ghost, side === "me"), cardBounds(table, dest, side === "me"),
            signal, "return", undefined, image);
          return remove();
        }
        const up = side === "me" ? -1 : 1;
        ghost.animate([
          { transform: "none" },
          { transform: "translateY(" + up * 7 + "px) scale(1.04)", filter: "brightness(1.6) sepia(.6)", offset: .3 },
          { transform: "translateY(" + up * 33 + "px) scale(.08,1.32)", opacity: 0, filter: "brightness(2.2)" },
        ], { duration: mode === "offered" ? 340 : 440, easing: "cubic-bezier(.4,0,.5,1)", fill: "both" }).onfinish = remove;
      };
      if (mode === "destroyed" && fig && playChronicleMotionDeath(
        { ...fig, element: monsterElement ?? fig.element }, delay, blast, signal, run,
      )) {
        // Keep the decoded fallback in place until the overlay has actually
        // drawn a frame, even on a first use or a missing rear portrait.
        signal.addEventListener("abort", remove, { once: true });
        return;
      }
      const timer = window.setTimeout(run, mode === "offered" ? 0 : delay);
      signal.addEventListener("abort", () => { clearTimeout(timer); remove(); }, { once: true });
    },
  };
}
