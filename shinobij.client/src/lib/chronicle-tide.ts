import { motionAllowed } from "./chronicle-clash";

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const tau = 2 * Math.PI;
function noise(i: number) {
  const n = Math.sin(3.91 * i + .21) * 1327.51;
  return n - Math.floor(n);
}

// The surface is viewed from above. Sample each sheet along a spiral,
// projecting its free edge separately from the waterline beneath it.
function current(c: CanvasRenderingContext2D, time: number, lift: number, foam: number) {
  const caps: [number, number, number][] = [];
  for (let i = 0; i < 17; i++) {
    const phase = noise(i) * tau - time * (1.65 + noise(i + 10) * 2.4);
    const len = .72 + noise(i + 20) * 2;
    const reach = .49 + .58 * noise(i + 30);
    const wave = .08 + .32 * noise(i + 40);
    c.beginPath();
    caps.length = 0;
    for (let j = 0; j <= 44; j++) {
      const u = j / 44;
      const a = phase + len * u;
      const r = reach * (1 - .46 * u);
      const edge = Math.sin(Math.PI * u) * (1 - u);
      const h = wave * edge * (.54 + .82 * Math.abs(Math.cos(a))) * lift *
        (.84 + .16 * Math.sin(u * 16 + time * 9) + .11 * Math.sin(u * 31 - time * 5));
      const x = 100 * Math.cos(a) * (r + .63 * h) + 24 * h * Math.sin(a);
      const y = 20 * Math.sin(a) * r - 100 * h;
      c.lineTo(x, y);
      if (h > .033 && j % 2) caps.push([x, y, h]);
    }
    c.lineWidth = i % 3 ? .38 : .61;
    c.strokeStyle = i % 3 ? "#36c9ff8a" : "#c9ffffac";
    c.stroke();
    for (let j = 22; j >= 0; j--) {
      const u = j / 22, a = phase + len * u, r = reach * (1 - .46 * u);
      c.lineTo(100 * Math.cos(a) * r, 20 * Math.sin(a) * r);
    }
    c.closePath();
    const sheet = c.createLinearGradient(0, -48 * lift, 0, 18);
    sheet.addColorStop(0, "#ddffff78");
    sheet.addColorStop(.32, "#6fdaf7ad");
    sheet.addColorStop(.78, "#007ed461");
    sheet.addColorStop(1, "#05163526");
    c.fillStyle = sheet;
    c.fill();
    if (caps.length) {
      c.beginPath();
      for (const [j,[x,y,h]] of caps.entries()) {
        const seed = i * 131 + j;
        const age = (noise(seed) + time * 2.73) % 1;
        const size = (.43 + noise(seed + 131) * .96) * Math.sin(Math.PI * age);
        const px = x + age * h * Math.sign(x) * 17, py = y + age * h * (age - .78) * 59;
        c.moveTo(px + size, py);
        c.ellipse(px, py, size * 1.26, size * .61, Math.sin(seed), 0, tau);
      }
      c.fillStyle = i % 3 ? "#e7ffffc9" : "#91e5ffe3";
      c.fill();
    }
  }
  for (let i = 0; i < foam; i++) {
    const a = noise(i * 3) * tau - time * 3.4;
    const r = 48 + noise(i + 87) * 49;
    c.beginPath();
    c.ellipse(0, 0, r, r * .205, 0, a, a + .01 + noise(i + 5) * .22);
    c.lineWidth = .21 + noise(i + 31) * .94;
    c.strokeStyle = i % 3 ? "#acfaffb0" : "#1790eaaa";
    c.stroke();
  }
}

export function sprayPoint(i: number, time: number, crash: boolean) {
  const period = .58 + noise(i + 91) * .56;
  const age = crash ? (time - .12 * noise(i)) / period : (time / period + noise(i)) % 1;
  const sign = i % 2 ? 1 : -1;
  const distance = 24 + noise(i + 51) * (crash ? 82 : 48);
  const height = (crash ? 30 : 17) + 83 * noise(i + 19) ** 2;
  const x = sign * ((crash ? 6 : 34) + distance * age);
  const y = 13 * Math.sin(7 * i) - height * 4 * age * (1 - age);
  return { x, y, age, angle: Math.atan2(height * (8 * age - 4), sign * distance) };
}

// A short, expanding release on landing, a sustained current while the
// figure is on screen. Keep the central column clear for the silhouette.
function release(c: CanvasRenderingContext2D, element: string, time: number, t: number, land: boolean, small: boolean, impulse: number) {
  const fire = element === "Fire", earth = element === "Earth", wind = element === "Wind";
  const hot = fire ? "#ff6313" : earth ? "#db974b" : wind ? "#77f9d7" : "#9573ff";
  const core = fire ? "#ffea91" : earth ? "#ffda96" : wind ? "#cdfff6" : "#eaeaff";
  const power = land ? (1 - t) ** 2 : .39 + .34 * Math.exp(-((t - .19) ** 2) * 86) + .43 * impulse;
  const base = c.createRadialGradient(0, 0, 0, 0, 0, 106);
  base.addColorStop(0, hot + "15");
  base.addColorStop(.54, hot + "72");
  base.addColorStop(1, hot + "00");
  c.save();
  c.scale(1, .23);
  c.fillStyle = base;
  c.fillRect(-108, -108, 216, 216);
  c.restore();
  if (wind) {
    for (let i = 0; i < 9; i++) {
      const a = tau * noise(i) - time * (4 + noise(i + 2) * 3);
      const r = 62 + 42 * noise(i + 9);
      c.beginPath();
      for (let j = 0; j <= 36; j++) {
        const u = j / 36, p = a + u * 3.4;
        c.lineTo(r * Math.cos(p), 17 * Math.sin(p) - 52 * power * u ** 2);
      }
      for (let j = 36; j >= 0; j--) {
        const u = j / 36, p = a + u * 3.4;
        c.lineTo(r * Math.cos(p), 17 * Math.sin(p) - 52 * power * u ** 2 + 4 * Math.sin(Math.PI * u));
      }
      c.fillStyle = (i % 3 ? hot : core) + "88";
      c.fill();
    }
  } else if (!earth && !fire) {
    // Thin, branching arcs with a fading envelope, never a screen flash.
    const tick = Math.floor(time * 7);
    for (let i = 0; i < 6; i++) {
      const sign = i % 2 ? -1 : 1;
      const seed = 217 * i + tick * 53;
      const span = 56 + 43 * noise(seed);
      const height = (11 + 63 * noise(seed + 1)) * power;
      c.beginPath();
      c.moveTo(sign * 10, 0);
      for (let j = 1; j <= 13; j++) {
        const u = j / 13;
        const x = sign * (10 + span * u + 10 * (noise(j + seed) - .5));
        const y = Math.sin(u * Math.PI) * (19 * (noise(j + seed + 14) - .5) - height);
        c.lineTo(x, y);
        if (j === 8) {
          c.lineTo(x + sign * 15, y - 11);
          c.lineTo(x + sign * 13, y - 14);
          c.lineTo(x + sign * 27, y - 21);
          c.moveTo(x, y);
        }
      }
      c.lineWidth = 4;
      c.strokeStyle = hot + "4d";
      c.stroke();
      c.lineWidth = .72;
      c.strokeStyle = core + "d9";
      c.stroke();
    }
  }
  const count = small ? 48 : 88;
  if (fire) c.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const sign = i % 2 ? 1 : -1;
    const age = land ? (t - .16 * noise(i)) / (.42 + .42 * noise(i + 1))
      : (time / (.55 + .76 * noise(i + 1)) + noise(i + 3)) % 1;
    if (age <= 0 || age >= 1) continue;
    const bloom = Math.sin(age * Math.PI);
    const reach = noise(i + 89), scale = noise(i + 21);
    const x = sign * (land ? 9 + (46 + 68 * reach) * age : 22 + 68 * reach + 11 * Math.sin(age * 6 + i));
    const y = Math.sin(i * 3) * 11 - (12 + 72 * scale ** 2) * (earth || land ? bloom : age);
    const size = (.35 + scale ** 3 * (earth ? 5 : 1.6)) * bloom;
    c.fillStyle = i % 3 ? hot : core;
    c.beginPath();
    if (fire && i < count / 2) {
      const h = (18 + 73 * power * scale) * bloom;
      const curl = Math.sin(i + 9 * time) * h * .35;
      const floor = land ? y * .3 : 9 * Math.cos(i * 3) - age * 12;
      const flame = c.createLinearGradient(x, floor, x + curl, floor - h);
      flame.addColorStop(0, "#ff6c0500");
      flame.addColorStop(.2, "#ffce6482");
      flame.addColorStop(.48, "#ff71176b");
      flame.addColorStop(1, "#ee240000");
      c.fillStyle = flame;
      const lean = sign * .19 * h;
      const width = (2.2 + 3.4 * noise(i * 37)) * bloom;
      for (let k = 0; k <= 24; k++) {
        const q = k <= 12 ? k / 12 : (24 - k) / 12;
        const sway = Math.sin(q * 7 - time * 10 + i) * 4.3 * q;
        const across = (k <= 12 ? -1 : 1) * width * (1 - q) ** .85;
        c.lineTo(x + across + lean * q + curl * q * q + sway, floor - q * h);
      }
    } else if (earth) {
      c.save();
      c.translate(x, y * .74);
      c.rotate(i + sign * age * 4);
      c.moveTo(-size, 0);
      c.lineTo(-.5 * size, -size);
      c.lineTo(size, -.36 * size);
      c.lineTo(.68 * size, size);
      c.lineTo(-.74 * size, .56 * size);
      c.fillStyle = i % 2 ? "#8c5837" : "#583b2a";
      c.fill();
      c.beginPath();
      c.moveTo(-size, 0);
      c.lineTo(-.5 * size, -size);
      c.lineTo(size, -.36 * size);
      c.fillStyle = i % 2 ? hot : core;
      c.fill();
      c.restore();
      continue;
    } else {
      c.ellipse(x, y, size * (wind ? 2.6 : 1.5), size * .56, wind ? age * 8 + i : 1.57 + sign * .5, 0, tau);
    }
    c.fill();
  }
}

// Contact stays on the mat even while a wing or fin travels forward.
function footing(c: CanvasRenderingContext2D, time: number, img: HTMLImageElement | null, water: boolean, facing: number) {
  const breath = Math.sin(time * 3.16);
  c.save();
  c.scale(1 + .038 * breath, .23);
  const shade = c.createRadialGradient(0, 0, 2, 0, 0, 89);
  shade.addColorStop(0, water ? "#053753b8" : "#02030bde");
  shade.addColorStop(.58, water ? "#084b7690" : "#03071480");
  shade.addColorStop(1, "#05071000");
  c.fillStyle = shade;
  c.fillRect(-90, -90, 180, 180);
  c.restore();
  if (!water || !img?.complete || !img.naturalWidth) return;
  // The waterline picks up a short, broken reflection of the visible art.
  const h = img.naturalHeight, w = img.naturalWidth;
  const width = Math.min(161, 133 * w / h);
  c.save();
  c.scale(facing, 1);
  const fade = c.globalAlpha;
  for (let i = 0; i < 12; i++) {
    const dx = 2.6 * Math.sin(i * 1.91 + time * 8.7);
    c.globalAlpha = fade * .42 * (1 - i / 12);
    c.drawImage(img, 0, h * (.95 - i * .028), w, h * .028, -width / 2 + dx, .8 + i * 1.49, width, 1.52);
  }
  c.restore();
}

// Sparks and spray pass in front of the body, moving faster as they
// approach the lens. Preserve a clear column for the face and markings.
function foreground(c: CanvasRenderingContext2D, element: string, time: number, t: number, small: boolean, impulse: number) {
  const tint = element === "Fire" ? "#ff8a36" : element === "Earth" ? "#ebc290"
    : element === "Wind" ? "#9bffcf" : element === "Water" ? "#b6efff" : "#d3c4ff";
  const fall = element === "Water" || element === "Earth";
  const strength = c.globalAlpha;
  c.save();
  for (let i = 0; i < (small ? 11 : 18); i++) {
    const u = (time * (.52 + .28 * noise(i)) + noise(i + 83)) % 1;
    const z = 1.66 - 1.12 * u;
    const scale = (1 + .12 * impulse * u) / z;
    const side = i % 2 ? 1 : -1;
    const x = side * (30 + 47 * noise(i + 132) + (element === "Wind" ? 14 : 6) * Math.sin(7 * u + i)) * scale;
    const y = fall ? -4 - (45 + 50 * noise(8 + i)) * 4 * u * (1 - u) : -7 - 102 * u;
    const alpha = Math.sin(Math.PI * u) * (.6 + .4 * Math.sin(t * Math.PI));
    c.globalAlpha = strength * alpha * .57;
    const r = scale * (1.2 + 1.4 * noise(i * 7));
    const blur = Math.max(0, 1.04 - z);
    const aura = c.createRadialGradient(x, y, 0, x, y, r * (3.4 + 2.7 * blur));
    aura.addColorStop(0, tint + "aa");
    aura.addColorStop(1, tint + "00");
    c.fillStyle = aura;
    c.fillRect(x - 4*r, y - 4*r, 8*r, 8*r);
    c.globalAlpha *= 1 - 1.46 * blur;
    c.fillStyle = tint;
    c.beginPath();
    c.ellipse(x, y, r * .47, r * 1.53, element === "Wind" ? u * 11 : side * (fall ? 1.47 + u * 2.74 : .42), 0, tau);
    c.fill();
  }
  c.restore();
}

// Local coordinates are in hundredths of the pool radius. The landing
// belongs to the zone and its last ripples may outlive the title.
export function playSummonSurface(host: HTMLElement, element: string, land: boolean, duration: number, signal?: AbortSignal, accent = .47 * duration) {
  if (!["Water", "Fire", "Wind", "Lightning", "Earth"].includes(element)) return false;
  if (signal?.aborted) return false;
  const canvas = document.createElement("canvas");
  canvas.className = land ? "chronicle-wake" : "chronicle-tide";
  canvas.dataset.element = element;
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);
  const img = land ? null : host.querySelector<HTMLImageElement>(".chronicle-summon-cut-in__figure");
  const facing = host.classList.contains("foe") ? -1 : 1;
  const quiet = host.classList.contains("small");
  const width = canvas.clientWidth;
  const density = Math.min(1.5, window.devicePixelRatio || 1);
  canvas.width = Math.min(900, Math.round(width * density));
  canvas.height = Math.round(canvas.width * .625);
  // Prefer software rasterization for these small changing paths. A
  // driver compiling a new pipeline for every gradient can stall the
  // first reveal and compete with the portrait for the graphics queue.
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c) { canvas.remove(); return false; }
  const table = host.closest<HTMLElement>(".chronicle-table");
  const start = performance.now();
  let handle = 0;
  function stop() {
    cancelAnimationFrame(handle);
    canvas.remove();
  }
  function draw(now: number) {
    // A frame timestamp can predate a cue mounted during that frame.
    const elapsed = Math.max(0, now - start);
    const t = elapsed / duration;
    if (!c || !host.isConnected || t >= 1 || !motionAllowed() || document.hidden ||
        table?.dataset.response) return stop();
    const time = elapsed * .001;
    const opacity = land ? clamp((1 - t) * 2) : clamp(t * 11) * clamp((1 - t) * 6);
    // Transfer the call through the surface just after the head advances.
    const impulse = land ? 0 : Math.exp(-(((elapsed - accent - 66) / 178) ** 2));
    const lift = land ? 2.1 * (1 - t) ** 4 : .57 + .96 * Math.exp(-((t - .15) ** 2) * 90) + .89 * impulse;
    c.resetTransform();
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.translate(canvas.width * .5, canvas.height * .79);
    const unit = canvas.width / 270;
    c.scale(unit, unit);
    c.lineJoin = "round";
    c.globalAlpha = quiet ? .57 * opacity : opacity;
    if (!land) footing(c, time, img, element === "Water", facing);
    c.save();
    const radius = land ? .34 + .73 * (1 - (1 - t) ** 4) : .72 + .22 * clamp(t * 6) + .101 * impulse;
    c.scale(radius, radius);
    if (element === "Water") {
      c.save();
      c.scale(1, .28);
      const light = c.createRadialGradient(0, 0, 2, 0, 0, 115);
      light.addColorStop(0, "#05243d26");
      light.addColorStop(.45, "#1394e981");
      light.addColorStop(.63, "#6de9ff9c");
      light.addColorStop(1, "#0b548100");
      c.fillStyle = light;
      c.fillRect(-115, -115, 230, 230);
      c.restore();
      current(c, time, lift, width < 400 ? 65 : 118);
      c.restore();
      for (let i = 0; i < (width < 400 ? 76 : 144); i++) {
        const { x, y, age, angle } = sprayPoint(i, time, land);
        if (age <= 0 || age >= 1) continue;
        const size = (.29 + 1.05 * noise(i + 4) ** 3) * Math.sin(age * Math.PI);
        c.fillStyle = i % 3 ? "#b8f8ffdb" : "#459ef9ca";
        c.beginPath();
        c.ellipse(x, y, size * (1.2 + Math.abs(age - .5) * 5), size * .72, angle, 0, tau);
        c.fill();
      }
    } else {
      release(c, element, time, t, land, width < 400, impulse);
      c.restore();
    }
    if (!land && !quiet) foreground(c, element, time, t, width < 400, impulse);
    // Leave the stat plate clear while spray passes on either side.
    if (land) {
      c.globalCompositeOperation = "destination-out";
      c.fillStyle = "#000";
      c.fillRect(-37, -29, 74, 24);
      c.globalCompositeOperation = "source-over";
    }
    handle = requestAnimationFrame(draw);
  }
  signal?.addEventListener("abort", stop, { once: true });
  draw(start);
  return true;
}
