import { chronicleElement, chronicleTechnique } from "./chronicle-techniques";
import { motionAllowed } from "./chronicle-clash";
import { chronicleFrontRig, cutPlateHoles } from "./chronicle-motion";
import { chronicleProfile, drawChronicleFrame, type ChronicleFrame } from "./chronicle-choreography";
import { prepareChronicleBatch } from "./chronicle-particles";
import { arrivalRig, leviathan, mythicPortraits, preparePortrait } from "./chronicle-portrait";
import type { ChronicleBeat, chronicleBeatTiming } from "./chronicle-presentation";

type Timing = ReturnType<typeof chronicleBeatTiming>;

// Physical paper, glass, vapour and fractured ground need source-over
// compositing so darker details survive on a bright mat.
const materials = new Set(["scroll", "spirit", "ferry", "mirror", "lock", "veto", "bind", "expel",
  "smoke", "fuse", "decoy", "pit", "sever", "tide", "bulwark", "armor", "bolt"]);

function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number, pixels: number) {
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, width < 650 ? 1.65 : 1.35, Math.sqrt(pixels / (width * height)));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

const fullPixels = 1_700_000;

// During a quick rematch, creating a context per table can evict the
// renderer that still draws the standing figures. Keep at most one empty
// drawing surface briefly. No match, textures or shader programs survive.
let spare: { canvas: HTMLCanvasElement; release: number } | undefined;
function takeCanvas() {
  if (spare) {
    const { canvas, release } = spare;
    spare = undefined;
    window.clearTimeout(release);
    const gl = canvas.getContext("webgl");
    if (gl && !gl.isContextLost()) return canvas;
  }
  return document.createElement("canvas");
}
function parkCanvas(canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
  if (gl.isContextLost()) return;
  const lose = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  if (spare) return lose();
  canvas.removeAttribute("style");
  canvas.width = canvas.height = 1;
  const attributes = gl.getParameter(gl.MAX_VERTEX_ATTRIBS);
  for (let i = 0; i < attributes; i++) gl.disableVertexAttribArray(i);
  spare = { canvas, release: window.setTimeout(() => {
    if (spare?.canvas !== canvas) return;
    spare = undefined;
    lose();
  }, 30_000) };
}

// One context per mounted duel. The CSS seals, result labels and art are
// independent of this layer, including during a graphics context reset.
export function createChronicleCinema(table: HTMLElement) {
  const canvas = takeCanvas();
  canvas.className = "chronicle-cinema";
  canvas.setAttribute("aria-hidden", "true");
  canvas.hidden = true;
  fitCanvas(canvas, table.clientWidth, table.clientHeight, fullPixels);
  const gl = canvas.getContext("webgl", {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
  });
  if (!gl) return;
  let batch = prepareChronicleBatch(gl);
  if (!batch) { gl.getExtension("WEBGL_lose_context")?.loseContext(); return; }
  let raf = 0;
  let disposed = false;
  let active: AbortSignal | undefined;
  let dirty = true;
  let slow = false;
  let actor: ReturnType<typeof preparePortrait> | null = null;
  let painting: HTMLImageElement | null = null;
  function showStill() {
    painting?.style.removeProperty("visibility");
    painting = null;
    canvas.style.removeProperty("mix-blend-mode");
    delete canvas.dataset.portrait;
  }
  function toTable() {
    showStill();
    if (canvas.parentElement === table) return;
    canvas.removeAttribute("style");
    table.appendChild(canvas);
  }
  function stop() {
    if (disposed) return;
    active?.removeEventListener("abort", stop);
    active = undefined;
    cancelAnimationFrame(raf);
    canvas.hidden = true;
    canvas.style.removeProperty("mask-image");
    canvas.style.removeProperty("clip-path");
    toTable();
    delete table.dataset.cinema;
  }
  function lost(event: Event) {
    event.preventDefault();
    stop();
    batch = undefined;
    actor = null;
  }
  function restore() {
    batch = prepareChronicleBatch(gl!);
    dirty = true;
  }
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restore);
  table.appendChild(canvas);

  return {
    // Compile both passes on a hidden surface while the table is idle.
    // No card art, action data, audio or reveal state is involved.
    warm() {
      if (disposed || !batch || !canvas.hidden || actor !== null || gl.isContextLost()) return;
      actor = preparePortrait(gl);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 2, 2);
      try {
        actor?.warm();
        batch.brush.mark("mist", 1, 1, 1, 1, 0, 0, 1);
        batch.render(2, 2);
      } finally {
        batch.brush.count = 0;
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.flush();
    },
    resize() { dirty = true; },
    dispose() {
      if (disposed) return;
      stop();
      disposed = true;
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restore);
      batch?.dispose();
      actor?.dispose();
      canvas.remove();
      parkCanvas(canvas, gl);
    },
    play(beat: ChronicleBeat, timing: Timing, measure: () => ChronicleFrame, start: number, signal: AbortSignal, preview?: HTMLImageElement) {
      if (disposed || !batch || signal.aborted || timing.compact) return;
      if (active) stop();
      dirty = true;
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      let frame: ChronicleFrame;
      let width = 0, height = 0, previous = 0, misses = 0;
      let behindFigure = false, artFailed = false;
      const family = chronicleTechnique(beat.card?.id)?.family;
      const solid = !!beat.gesture && (materials.has(family ?? "") || chronicleElement(beat.card) === "Earth");
      const bolt = family === "bolt";
      const card = !beat.followThrough && beat.arrivals?.length === 1 ? beat.arrivals[0].card : undefined;
      let rig: ReturnType<typeof arrivalRig> | typeof leviathan | undefined =
        card?.id === "tc-116" ? leviathan : card && mythicPortraits[card.id];
      if (card && actor === null) actor = preparePortrait(gl);
      // Reduce particles immediately on sustained slow frames. Keep the
      // backing store stable until the next play, even as the camera moves.
      const pixels = slow ? (card ? 980_000 : 520_000) : fullPixels;
      const end = card ? timing.duration : Math.min(timing.contact + 1190, timing.duration);
      function paint(now: number) {
        const ms = Math.max(0, now - start);
        if (!batch || signal.aborted || !table.isConnected || table.dataset.response || document.hidden ||
            motion.matches || document.documentElement.classList.contains("lite-fx") || ms >= end) return stop();
        if (!slow && previous && now - previous > 34 && ++misses >= 4) {
          slow = true;
          batch.brush.density = .42;
        }
        previous = now;
        // During a portrait, place the light between the painted band and
        // the foreground art. Return to table space before the exit zoom.
        const portrait = Boolean(card) && ms >= timing.offset &&
          ms < timing.offset + timing.summon.enter + timing.summon.hold;
        if (portrait !== behindFigure) dirty = true;
        if (dirty) {
          dirty = false;
          frame = measure();
          width = table.clientWidth;
          height = table.clientHeight;
          if (!width || !height || (!frame.portrait && !beat.gesture)) return stop();
          if (bolt) {
            const mat = table.querySelector(".chronicle-duel-stage")?.getBoundingClientRect();
            const bounds = table.getBoundingClientRect();
            const scale = bounds.width / width || 1;
            if (mat?.height) {
              const y = (mat.top - bounds.top) / scale;
              canvas.style.maskImage = `linear-gradient(transparent ${y - 2}px, #000 ${y + 12}px)`;
            }
          }
          if (beat.fieldChange === "FIELD ACTIVE" || beat.gesture === "sweep") {
            const mat = table.querySelector(".chronicle-duel-stage")?.getBoundingClientRect();
            const bounds = table.getBoundingClientRect();
            const scale = bounds.width / width;
            const message = table.querySelector(".chronicle-battle-message")?.getBoundingClientRect();
            if (message?.height && scale) {
              const top = (message.top - bounds.top) / scale, bottom = (message.bottom - bounds.top) / scale;
              canvas.style.maskImage = `linear-gradient(#000 ${top - 14}px, #0002 ${top}px, #0002 ${bottom}px, #000 ${bottom + 14}px)`;
            }
            if (mat?.width && scale && beat.fieldChange === "FIELD ACTIVE") {
              // Position environmental contact at the foot of occupied
              // slots, without adding any synthetic game result or label.
              frame.ground = [];
              for (const slot of table.querySelectorAll<HTMLElement>(".monster-zone[data-instance]:not([data-face-down])")) {
                const r = slot.getBoundingClientRect();
                if (r.width && slot.dataset.instance) frame.ground.push({
                  x: (r.left + r.width / 2 - bounds.left) / scale, y: (r.top + r.height / 2 - bounds.top) / scale,
                  width: r.width / scale, height: r.height / scale, row: "monster",
                });
              }
            }
            if (mat?.width && scale) frame.field = {
              x: (mat.left - bounds.left) / scale, y: (mat.top - bounds.top) / scale,
              width: mat.width / scale, height: mat.height / scale,
            };
          }
          const band = portrait && frame.portrait ? table.querySelector<HTMLElement>(".chronicle-summon-cut-in__band") : null;
          behindFigure = Boolean(band);
          if (band) {
            const stageBounds = band.parentElement!.getBoundingClientRect();
            const bounds = table.getBoundingClientRect();
            const scale = bounds.width / table.offsetWidth || 1;
            Object.assign(canvas.style, {
              left: (bounds.left - stageBounds.left) / scale + "px",
              top: (bounds.top - stageBounds.top) / scale + "px",
              width: width + "px", height: height + "px",
            });
            if (canvas.parentElement === table) band.after(canvas);
            if (card) painting = band.parentElement!.querySelector(".chronicle-summon-cut-in__figure");
          } else toTable();
          fitCanvas(canvas, width, height, pixels);
          batch.brush.density = slow ? .42 : width < 650 ? .68 : 1;
        }
        const hold = ms - timing.offset - timing.summon.enter;
        const source = painting ?? preview;
        if (source && card && !rig) {
          const front = chronicleFrontRig(card.id);
          if (front && front.bones.length <= 6) rig = arrivalRig(card.id, front, chronicleProfile(card).ink);
        }
        // Validate the texture before submitting this frame's particles.
        // A read of the WebGL error flag may otherwise wait on that whole pass.
        if (!artFailed && hold < 0 && source?.naturalWidth && source.complete && rig && actor) {
          try { artFailed = !actor.prime(source, rig); } catch { artFailed = true; }
        }
        drawChronicleFrame(batch.brush, beat, timing, frame, ms);
        if (solid) canvas.style.mixBlendMode = "normal";
        batch.render(width, height, solid);
        canvas.hidden = false;
        if (beat.gesture && !portrait) cutPlateHoles(canvas);
        else if (canvas.style.clipPath) canvas.style.removeProperty("clip-path");
        if (!artFailed && hold >= 0 && painting && rig && actor && portrait) {
          try {
            if (actor.draw(painting, rig, canvas, hold / timing.summon.hold, frame.portrait?.direction === -1)) {
              if (!canvas.dataset.portrait) {
                canvas.dataset.portrait = card!.id;
                canvas.style.mixBlendMode = "normal";
                painting.style.visibility = "hidden";
              }
            } else if (canvas.dataset.portrait) showStill();
          } catch {
            // An unavailable or cross-origin texture keeps the original art.
            showStill();
          }
        }
        if (!table.dataset.cinema) table.dataset.cinema = "active";
        raf = requestAnimationFrame(paint);
      }
      active = signal;
      signal.addEventListener("abort", stop, { once: true });
      if (motionAllowed()) paint(start);
    },
  };
}
