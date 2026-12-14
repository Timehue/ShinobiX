// Run with node from a checkout with Playwright Chromium installed.
// Only the card renderer and its own public art are served, entirely in memory.
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { resolve, relative, isAbsolute } from "node:path";

const full = process.argv.includes("--roster");
const root = resolve(import.meta.dirname, process.argv.includes("--dist") ? "../dist" : "../public");
const roster = `
  export { CHRONICLE_CARD_CATALOG, CHRONICLE_TOKEN_CARDS } from "../../../shared/chronicle-duel";
  export { chronicleFigureSources } from "./chronicle-figure-art";
  export { createChronicleCinema } from "./chronicle-cinema";
  export { chronicleBeatTiming } from "./chronicle-presentation";
`;
const bundle = await build({
  stdin: {
    resolveDir: resolve(import.meta.dirname, "../src/lib"),
    contents: 'export * from "./chronicle-motion";' + (full ? roster : ""),
  },
  bundle: true, format: "esm", write: false,
});
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const origin = "http://motion.test";
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    if (url.pathname === "/motion.js") return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text });
    const file = resolve(root, "." + decodeURIComponent(url.pathname));
    const name = relative(root, file);
    if (name.startsWith("..") || isAbsolute(name)) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto(origin);
  const report = await page.evaluate(async () => {
    const motion = await import("/motion.js");
    const table = document.querySelector("main");
    const textures = new Map();
    const gl = WebGLRenderingContext.prototype;
    const upload = gl.texImage2D, dispose = gl.deleteTexture;
    // Track actual WebGL calls in both renderers, independent of cache keys.
    gl.texImage2D = function (...args) {
      upload.apply(this, args);
      if (args.at(-1)?.src?.includes("/chronicle/figures/")) {
        textures.set(this.getParameter(this.TEXTURE_BINDING_2D), { ctx: this, src: args.at(-1).src });
      }
    };
    gl.deleteTexture = function (texture) {
      textures.delete(texture);
      dispose.call(this, texture);
    };
    const frame = () => new Promise(requestAnimationFrame);
    const wait = async (check, label) => {
      const deadline = performance.now() + 30000;
      while (!check()) {
        if (performance.now() > deadline) throw new Error(label);
        await frame();
      }
    };
    function hasInk(fig) {
      const c = fig.img.nextElementSibling;
      if (!c?.classList.contains("chronicle-figure-live") || c.style.visibility === "hidden") return false;
      const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let pixels = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 64 && ++pixels > 100) return true;
      return false;
    }
    async function present(figures) {
      for (const fig of figures) motion.warmChronicleMotion(fig.cardId, fig.src);
      motion.syncChronicleIdle(figures);
      await wait(() => {
        const ready = [...textures.values()];
        return figures.every(fig => new Set(ready.filter(t => t.src === fig.src).map(t => t.ctx)).size === 2);
      }, "A figure failed to load in both renderers");
      await wait(() => figures.every(hasInk), "An idle figure went blank");
    }
    async function close() {
      motion.releaseChronicleMotion(table);
      await frame();
      if (textures.size || table.querySelector("canvas")) throw new Error("Render resources survived a closed table");
    }
    async function interrupt(role, figure) {
      const context = () => [...textures.values()].find(t => t.ctx.canvas.className === role)?.ctx;
      await wait(context, "Missing " + role);
      const ext = context().getExtension("WEBGL_lose_context");
      if (!ext) throw new Error("This browser cannot simulate a lost context");
      ext.loseContext();
      await wait(() => !figure.img.style.opacity && !figure.img.style.visibility &&
        !table.querySelector(".chronicle-figure-live"), "Still art was not restored");
    }
    const opening = motion.primeChronicleMotion(table);
    await close();
    await opening;
    await motion.primeChronicleMotion(table);
    const rigs = await (await fetch("/chronicle/motion/rigs.json")).json();
    const idList = Object.keys(rigs.cards ?? rigs.rigs);
    let row;
    let peak = 0;
    for (const offset of [0, 6, 12, 18, 24, 30, 0]) {
      row = await Promise.all(idList.slice(offset, offset + 6).map(async cardId => {
        const img = new Image();
        img.src = "/chronicle/figures/" + cardId + "-painted-v2.webp";
        img.width = 84;
        await img.decode();
        const slot = document.createElement("section");
        slot.style.cssText = "position:relative;display:inline-block;width:100px;height:160px";
        slot.append(img);
        return { key: cardId, cardId, img, src: img.src, mirrored: false, slot };
      }));
      table.replaceChildren(...row.map(fig => fig.slot));
      for (const fig of row) fig.rect = fig.img.getBoundingClientRect().toJSON();
      await present(row);
      peak = Math.max(peak, textures.size);
      if (textures.size > 2 * (row.length + 10)) throw new Error("Inactive figure textures kept growing");
    }
    await interrupt("chronicle-motion-idle", row[0]);
    await present(row);
    const falling = { ...row[0], element: "Water" };
    // Exercise the shared particle program between painted mesh draws.
    // The overlay must return to the main program on the very next frame.
    const elements = ["Fire", "Water", "Wind", "Earth", "Lightning"];
    const overlay = [...textures.values()].find(t => t.ctx.canvas.className === "chronicle-motion-layer").ctx;
    const draw = overlay.drawElements;
    let particles = 0;
    overlay.drawElements = function (...args) {
      particles = Math.max(particles, args[1] / 6);
      draw.apply(this, args);
    };
    const clear = new AbortController();
    for (const [i, element] of elements.entries()) {
      if (!motion.playChronicleMotionDeath({ ...row[i], element }, 0, undefined, clear.signal))
        throw new Error("Missing " + element + " shatter");
    }
    await wait(() => particles > 100, "Missing shared shatter batch");
    await frame();
    if (overlay.getError() !== overlay.NO_ERROR) throw new Error("WebGL error in shared shatter batch");
    clear.abort();
    await frame();
    if (overlay.canvas.style.display !== "none") throw new Error("Interrupted shards stayed on screen");
    overlay.drawElements = draw;
    if (!motion.playChronicleMotionDeath(falling)) throw new Error("Missing defeat");
    await frame();
    await interrupt("chronicle-motion-layer", falling);
    await present(row);
    await close();
    await motion.primeChronicleMotion(table);
    await present(row);
    motion.playChronicleMotionDeath(falling);
    await frame();
    await close();
    return { peakFigureTextures: peak, shardMarks: particles, afterClose: textures.size };
  });
  if (full) {
    await page.setViewportSize({ width: 1200, height: 492 });
    await page.reload();
    const count = await page.evaluate(inspectRoster);
    console.log("Five shatter frames verified on", count, "front and rear views");
    await page.reload();
    const portraits = await page.evaluate(inspectPortraits);
    if (portraits * 2 !== count) throw new Error("Portrait and shatter rosters disagree");
    console.log("Three animated frames and one image upload verified on", portraits, "portraits");
  }
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("Figure rotation, context recovery, interrupted defeat and rematch passed", report);
} finally {
  await browser.close();
}

// A fresh, isolated page gives this check control over the renderer's frame
// clock. Images still load on the browser's native clock. Read the framebuffer
// in the draw task, before the compositor discards its contents.
async function inspectRoster() {
  document.body.style.margin = "0";
  const motion = await import("/motion.js");
  const table = document.querySelector("main");
  const frames = new Map(), images = new Map();
  const gl = WebGLRenderingContext.prototype;
  const upload = gl.texImage2D, dispose = gl.deleteTexture;
  gl.texImage2D = function (...args) {
    upload.apply(this, args);
    const image = args.at(-1);
    if (image?.src?.includes("/chronicle/figures/")) images.set(this.getParameter(this.TEXTURE_BINDING_2D), image);
  };
  gl.deleteTexture = function (texture) {
    images.delete(texture);
    dispose.call(this, texture);
  };

  const native = requestAnimationFrame.bind(window);
  let clock = 10000, handle = 0;
  window.requestAnimationFrame = callback => { frames.set(++handle, callback); return handle; };
  window.cancelAnimationFrame = id => frames.delete(id);
  Object.defineProperty(performance, "now", { value: () => clock });
  function draw(at) {
    clock = at;
    for (const [id, callback] of [...frames]) if (frames.delete(id)) callback(clock);
  }

  await motion.primeChronicleMotion(table);
  const views = [...motion.CHRONICLE_CARD_CATALOG, ...motion.CHRONICLE_TOKEN_CARDS]
    .filter(card => card.cardClass === "monster")
    .flatMap(({ id, element, attack }) => [false, true].map(back => ({
      cardId: id, element, attack, mirrored: back, key: id + (back ? "-back" : "-front"),
      src: motion.chronicleFigureSources(id, back)[0],
    })));
  if (!views.length) throw new Error("Empty Monster roster");
  const rgba = new Uint8Array(4 * innerWidth * innerHeight);
  function sample(slot) {
    const left = slot % 5 * 240, top = Math.floor(slot / 5) * 246;
    let area = 0, light = 0, color = 0, silhouette = 0;
    for (let y = top + 1; y < top + 245; y++) for (let x = left + 1; x < left + 239; x++) {
      const n = ((innerHeight - 1 - y) * innerWidth + x) * 4;
      const alpha = rgba[n + 3];
      if (alpha <= 42) continue;
      area++;
      silhouette = (Math.imul(silhouette, 133) + y + x + alpha) | 0;
      color = (Math.imul(color, 133) + y + x + alpha + 3 * rgba[n] + 5 * rgba[n + 1] + 7 * rgba[n + 2]) | 0;
      if (rgba[n] + rgba[n + 1] + rgba[n + 2] > 225) light++;
    }
    return { area, light, color, silhouette };
  }

  for (let offset = 0; offset < views.length; offset += 10) {
    const batch = views.slice(offset, offset + 10);
    for (const fig of batch) {
      if (!fig.src || !motion.chronicleMotionRigged(fig.cardId)) throw new Error("Missing view " + fig.key);
      motion.warmChronicleMotion(fig.cardId, fig.src);
    }
    const imageOf = fig => [...images.values()].find(image => image.src.endsWith(fig.src));
    const deadline = Date.now() + 30000;
    while (!batch.every(imageOf)) {
      if (Date.now() > deadline) throw new Error("Missing texture " + batch.find(fig => !imageOf(fig)).key);
      await new Promise(native);
    }
    const start = clock;
    for (const [slot, fig] of batch.entries()) {
      const image = imageOf(fig);
      const ratio = image.naturalWidth / image.naturalHeight;
      const width = Math.min(92, 92 * ratio), height = width / ratio;
      fig.rect = { left: slot % 5 * 240 + 120 - width / 2, top: Math.floor(slot / 5) * 246 + 123 - height / 2, width, height };
      if (!motion.playChronicleMotionDeath(fig)) throw new Error("Missing shatter " + fig.key);
    }
    const canvas = table.querySelector("canvas.chronicle-motion-layer");
    const ctx = canvas.getContext("webgl");
    const samples = [77, 148, 363, 516, 680].map(age => {
      draw(start + age);
      ctx.readPixels(0, 0, innerWidth, innerHeight, ctx.RGBA, ctx.UNSIGNED_BYTE, rgba);
      if (ctx.getError() !== ctx.NO_ERROR) throw new Error("Shatter readback failed");
      return batch.map((_, slot) => sample(slot));
    });
    for (const [slot, fig] of batch.entries()) {
      const shots = samples.map(frame => frame[slot]);
      // The first two frames may share an outline while the fracture lights
      // up. After separation the outline itself must change on every sample.
      if (shots[0].area < 20 || shots[2].area < 25 || shots[2].light < 12 ||
        new Set(shots.map(s => s.color)).size !== 5 ||
        new Set([0, 2, 3, 4].map(i => shots[i].silhouette)).size !== 4) {
        throw new Error("Blank or stuck shatter " + fig.key + " " + JSON.stringify(shots));
      }
    }
    draw(start + 1250);
    if (canvas.style.display !== "none" || frames.size) throw new Error("Unfinished shatter at view " + offset);
    motion.syncChronicleIdle([]);
  }
  motion.releaseChronicleMotion(table);
  if (images.size || frames.size || table.querySelector("canvas")) throw new Error("Resources retained after roster");
  return views.length;
}

// Check the handoff from a private graphics warm-up to a public portrait.
// Drive the real cinema clock in isolation, then interrupt before landing.
async function inspectPortraits() {
  const motion = await import("/motion.js");
  const table = document.querySelector("main");
  table.style.cssText = "position:relative;width:240px;height:240px";
  table.innerHTML = '<section><span class="chronicle-summon-cut-in__band"></span><img class="chronicle-summon-cut-in__figure" style="position:absolute;inset:20px;width:200px;height:200px;object-fit:contain"></section>';
  const image = table.querySelector("img");
  const frames = new Map();
  let handle = 0;
  window.requestAnimationFrame = callback => { frames.set(++handle, callback); return handle; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const paint = time => {
    for (const [id, callback] of [...frames]) if (frames.delete(id)) callback(time);
  };
  await motion.primeChronicleMotion(table);
  const cinema = motion.createChronicleCinema(table);
  const canvas = table.querySelector("canvas.chronicle-cinema");
  if (!cinema || !canvas) throw new Error("Missing cinema");
  canvas.style.position = "absolute";
  const gl = canvas.getContext("webgl");
  const upload = gl.texImage2D;
  let images = 0;
  gl.texImage2D = function (...args) {
    if (args.at(-1) instanceof HTMLImageElement) images++;
    upload.apply(this, args);
  };
  cinema.warm();
  if (gl.getError() !== gl.NO_ERROR || images || !canvas.hidden || table.dataset.cinema || frames.size)
    throw new Error("Graphics warm-up exposed a scene or consumed an image");
  const cards = [...motion.CHRONICLE_CARD_CATALOG, ...motion.CHRONICLE_TOKEN_CARDS].filter(c => c.cardClass === "monster");
  if (!cards.length) throw new Error("Empty portrait roster");
  const pixels = new Uint8Array(240 * 240 * 4);
  const event = { kind: "monster-summoned", actor: "p1", sourceZoneIndex: 1 };
  for (const [i, card] of cards.entries()) {
    const beat = { card, event, events: [event], arrivals: [{ card, side: "p1", index: 1 }] };
    const timing = motion.chronicleBeatTiming(beat, 0);
    const portrait = { x: 120, y: 120, radius: 90, direction: i % 2 ? -1 : 1, destination: { x: 120, y: 204 } };
    const controller = new AbortController();
    const preview = new Image();
    preview.src = motion.chronicleFigureSources(card.id)[0];
    await preview.decode();
    image.src = preview.src;
    await image.decode();
    // Also exercise late art with no decoded flight image.
    const early = i % 3 !== 0;
    cinema.play(beat, timing, () => ({ targets: [], portrait }), 0, controller.signal, early ? preview : undefined);
    if (images !== i + Number(early)) throw new Error("Unexpected flight upload for " + card.id);
    paint(timing.offset + 50);
    const colors = new Set();
    for (const fraction of [.09, .52, .85]) {
      paint(timing.offset + timing.summon.enter + fraction * timing.summon.hold);
      if (canvas.hidden || canvas.dataset.portrait !== card.id || image.style.visibility !== "hidden" || images !== i + 1)
        throw new Error("Missed portrait handoff for " + card.id);
      gl.readPixels(0, 0, 240, 240, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let opaque = 0, color = 0;
      for (let j = 0; j < pixels.length; j += 4) {
        if (pixels[j + 3] < 235) continue;
        opaque++;
        color = (Math.imul(color, 131) + j + pixels[j] + 3 * pixels[j + 1] + 5 * pixels[j + 2]) | 0;
      }
      if (gl.getError() !== gl.NO_ERROR || opaque < 300) throw new Error("Empty portrait " + card.id);
      colors.add(color);
    }
    controller.abort();
    if (colors.size !== 3 || !canvas.hidden || canvas.dataset.portrait || table.dataset.cinema ||
      image.style.visibility || frames.size) throw new Error("Stuck portrait " + card.id);
  }
  cinema.dispose();
  motion.releaseChronicleMotion(table);
  if (table.querySelector("canvas")) throw new Error("Retained portrait canvas");
  // A close can be followed immediately by another match. The detached
  // drawing surface may be reused, but its art and listeners must not be.
  for (let i = 0; i < 36; i++) {
    const next = motion.createChronicleCinema(table);
    if (!next || table.querySelector("canvas.chronicle-cinema") !== canvas)
      throw new Error("A rapid rematch allocated a new context");
    next.warm();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || images !== cards.length ||
        !canvas.hidden || canvas.dataset.portrait || table.dataset.cinema || frames.size)
      throw new Error("An idle rematch inherited the previous summon");
    next.dispose();
    if (table.querySelector("canvas") || canvas.width !== 1 || canvas.height !== 1)
      throw new Error("A closed rematch left its drawing surface allocated");
  }
  return cards.length;
}
