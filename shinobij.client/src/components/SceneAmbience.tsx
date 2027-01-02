/*
 * SceneAmbience — a lightweight, self-contained 2D "liveness" overlay that
 * makes a scene feel alive: drifting biome particles (snow / embers / petals /
 * leaves / light motes), optional weather (rain, ashfall, haze, lightning) and
 * a slow god-ray sweep + vignette for depth.
 *
 * It is pure decoration: one absolutely-positioned <canvas> (pointer-events:none)
 * sized to its parent, plus a couple of CSS overlay divs. It keys entirely off
 * `biome` + optional `weather`, runs a single requestAnimationFrame loop, pauses
 * when the tab is hidden, and fully disables motion under prefers-reduced-motion.
 *
 * Drop it inside any `position:relative` container (sector view, world map,
 * village, battle backdrop):
 *
 *   <div style={{ position:'relative' }}>
 *     ...background...
 *     <SceneAmbience biome={biome} weather={weather} />
 *   </div>
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Biome, WeatherType } from "../types/core";
import { isLowEndMobile } from "../lib/device-tier";
import { isCoveredByCombat, subscribeCombatCover } from "../lib/combat-cover";
import { FORECAST_REFRESH_MS } from "../lib/sector-forecast";
import { weatherForSector } from "../lib/world-state";

/**
 * The sky over a world sector, re-read on a timer — or null when this scene is
 * not standing on one (a battle backdrop, a landmark), in which case the caller's
 * own `weather` prop is the answer and no timer runs at all.
 *
 * Kept beside its only consumer rather than in lib/, because it is the one place
 * that needs a live sky WITHOUT a countdown to go with it (components/
 * SectorSkyForecast owns the readable version).
 */
function useSectorWeatherTick(sector?: number, biome?: Biome): WeatherType | null {
    // The reading is stamped with the place it was taken. Two reasons: the effect
    // must not setState in its own body to clear a stale value (react-hooks/
    // set-state-in-effect), and on a sector change the previous sector's sky
    // would otherwise paint for the frame before the effect re-runs.
    const [live, setLive] = useState<{ place: string; weather: WeatherType } | null>(null);
    const place = sector === undefined || biome === undefined ? "" : `${sector}:${biome}`;
    useEffect(() => {
        if (sector === undefined || biome === undefined) return;
        const here = `${sector}:${biome}`;
        let timer = 0;
        const apply = () => setLive({ place: here, weather: weatherForSector(sector, biome) });
        apply();
        const start = () => { if (!timer) timer = window.setInterval(apply, FORECAST_REFRESH_MS); };
        const stop = () => { if (timer) { window.clearInterval(timer); timer = 0; } };
        start();
        const onVis = () => { if (document.hidden) stop(); else { apply(); start(); } };
        document.addEventListener("visibilitychange", onVis);
        return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
    }, [sector, biome]);
    return live && live.place === place ? live.weather : null;
}

type Kind = "snow" | "ember" | "petal" | "leaf" | "mote" | "rain" | "ash" | "haze";

interface KindCfg {
    /** base count at intensity 1 on a ~1000px-wide canvas */
    count: number;
    color: () => string;
    /** size range in px */
    size: [number, number];
    /** vertical velocity px/s (positive = down) */
    vy: [number, number];
    /** horizontal drift amplitude px/s */
    drift: number;
    /** sway frequency */
    sway: number;
    /** rotates (petals/leaves) */
    spin?: boolean;
    /** glow (embers/motes) */
    glow?: boolean;
    /** streak (rain) */
    streak?: number;
    /** base opacity */
    alpha: [number, number];
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]) => arr[(Math.random() * arr.length) | 0];

const KINDS: Record<Kind, KindCfg> = {
    snow:  { count: 70,  color: () => "rgba(255,255,255,1)",                      size: [1.4, 3.6], vy: [22, 55],  drift: 26, sway: 1.1, alpha: [.5, .95] },
    ember: { count: 46,  color: () => pick(["#ffd27a", "#ff9d3d", "#ff6a2b"]),    size: [1.2, 3.2], vy: [-58, -26], drift: 22, sway: 1.6, glow: true, alpha: [.4, .95] },
    petal: { count: 40,  color: () => pick(["#f9a8d4", "#e879f9", "#c084fc"]),    size: [3, 6.5],   vy: [16, 40],  drift: 34, sway: 0.8, spin: true, alpha: [.55, .95] },
    leaf:  { count: 30,  color: () => pick(["#86efac", "#4ade80", "#fde047", "#a3e635"]), size: [3.5, 7], vy: [18, 42], drift: 38, sway: 0.7, spin: true, alpha: [.55, .95] },
    mote:  { count: 50,  color: () => pick(["#fff7cc", "#ffe8a3", "#fffaf0"]),    size: [1, 2.8],   vy: [-14, 10], drift: 16, sway: 0.5, glow: true, alpha: [.25, .8] },
    rain:  { count: 130, color: () => "rgba(190,220,255,0.65)",                   size: [0.8, 1.4], vy: [380, 620], drift: 6,  sway: 0,   streak: 14, alpha: [.3, .65] },
    ash:   { count: 70,  color: () => pick(["#9ca3af", "#6b7280", "#d1d5db"]),    size: [1.2, 3],   vy: [20, 46],  drift: 20, sway: 1.0, alpha: [.35, .8] },
    haze:  { count: 26,  color: () => pick(["#e7c98a", "#d9b873", "#f0dca0"]),    size: [40, 120],  vy: [-4, 4],   drift: 30, sway: 0.3, alpha: [.05, .14] },
};

/** Map a biome (+ weather) to the particle kinds that should be active.
 *  `weatherOnly` drops the biome's ambient drift (motes, petals, embers…) so a
 *  clear sky draws nothing at all — the combat board wants weather, not decor. */
function kindsFor(biome: Biome, weather?: WeatherType, weatherOnly = false): Kind[] {
    const base: Record<Biome, Kind> = {
        snow: "snow",
        volcano: "ember",
        shadow: "petal",
        forest: "leaf",
        central: "mote",
    };
    const list: Kind[] = weatherOnly ? [] : [base[biome] ?? "mote"];
    switch (weather) {
        case "rain": list.push("rain"); break;
        case "thunderstorm": list.push("rain"); break;
        case "ashfall": if (biome !== "volcano" || weatherOnly) list.push("ash"); break;
        case "desertHaze": list.push("haze"); break;
        case "tornado": list.push("haze"); break;
        default: break;
    }
    return [...new Set(list)];
}

interface P {
    kind: Kind; x: number; y: number; vy: number; size: number;
    color: string; alpha: number; phase: number; swayAmp: number; spin: number; rot: number;
}

export function SceneAmbience({
    biome,
    weather,
    weatherSector,
    weatherBiome,
    intensity = 1,
    className,
    hazeStyle = "mist",
    weatherOnly = false,
    distantLightning = false,
}: {
    biome: Biome;
    weather?: WeatherType;
    /** Live-weather source: the WORLD SECTOR this scene is standing in, if any.
     *  Pass it (with `weatherBiome`) on a world sector and the particles follow
     *  the sector's schedule as it turns, instead of the `weather` the caller
     *  happened to capture on arrival. Weather now rotates every 40 real minutes
     *  (shared/sector-weather), and neither App nor WorldMap re-renders on a
     *  timer — so without this, rain keeps falling under a plate that has already
     *  said "Clear Skies". Omit both on a battle backdrop or landmark, whose
     *  weather is a fixed dressing choice rather than a place on the map. */
    weatherSector?: number;
    /** The sector's real biome (not the art-swapped `biome` above), so the sky
     *  looked up here is the same one the plate names and the server seals. */
    weatherBiome?: Biome;
    /** scales particle count (0–1.5). Lower on cramped panels. */
    intensity?: number;
    className?: string;
    /** Overworld dust has feathered edges. Battles use narrow wind-swept ribbons. */
    hazeStyle?: "mist" | "wisps";
    /** Draw only the weather's own particles (rain, ash, haze) and none of the
     *  biome's ambient drift. The combat board uses this so a clear sky costs
     *  nothing and a rainy one reads as rain, not confetti. */
    weatherOnly?: boolean;
    /** Keep field weather above the action. Only a move can strike a fighter. */
    distantLightning?: boolean;
}) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const liveWeather = useSectorWeatherTick(weatherSector, weatherBiome);
    const sky = liveWeather ?? weather;
    const kinds = useMemo(() => kindsFor(biome, sky, weatherOnly), [biome, sky, weatherOnly]);
    const lightning = sky === "thunderstorm";

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        // A clear weather-only layer can follow a storm. Release its old
        // pixels once instead of clearing a full map on every other frame.
        // The live forecast above will restart the effect when the sky changes.
        if (!kinds.length && !lightning && canvas.closest(".continuous-world-map")) {
            canvas.width = canvas.height = 1;
            return;
        }
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        // Weak phones: ~60% fewer particles, no per-particle glow (shadowBlur is the
        // expensive part), and a 1x backing store (skip the HiDPI fill). Cosmetic —
        // the scene still drifts, just lighter.
        const lowEnd = isLowEndMobile();
        const effIntensity = intensity * (lowEnd ? 0.4 : 1);
        const maxDpr = lowEnd ? 1 : 2;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        let mist: HTMLCanvasElement | undefined;
        if (kinds.includes("haze") && hazeStyle === "mist") {
            mist = document.createElement("canvas");
            mist.width = mist.height = 96;
            const brush = mist.getContext("2d");
            if (brush) {
                const fade = brush.createRadialGradient(48, 48, 0, 48, 48, 47);
                fade.addColorStop(0, "rgba(214,195,159,0.33)");
                fade.addColorStop(0.5, "rgba(214,195,159,0.12)");
                fade.addColorStop(1, "rgba(214,195,159,0)");
                brush.fillStyle = fade;
                brush.fillRect(0, 0, 96, 96);
            }
        }

        let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        let particles: P[] = [];
        let raf = 0;
        let last = 0;
        let running = true;
        // Thunderstorm lightning state (procedural bolt + synced flash, all on-canvas).
        let boltCooldown = rand(1.0, 3.0);
        let flash = 0;
        let bolt: { pts: { x: number; y: number }[]; branches: { x: number; y: number }[][]; t: number; dur: number } | null = null;

        const parent = canvas.parentElement;
        // A body-portaled fight covers this canvas completely, so painting under
        // it is wasted work — unless this canvas IS the fight's own weather
        // layer, which lives inside the fight boundary and must keep drawing.
        const insideCombat = !!canvas.closest(".combat-instance");
        let covered = insideCombat ? false : isCoveredByCombat();

        function spawn() {
            particles = [];
            if (w === 0 || h === 0) return;
            const widthScale = Math.max(0.5, w / 1000);
            for (const kind of kinds) {
                const cfg = KINDS[kind];
                // Heavier rain during a thunderstorm so the bolts land in real weather.
                const stormFactor = (kind === "rain" && lightning) ? 1.4 : 1;
                const hazeFactor = kind === "haze" ? (hazeStyle === "wisps" ? 0.38 : 0.2) : 1;
                const n = Math.round(cfg.count * widthScale * effIntensity * stormFactor * hazeFactor);
                for (let i = 0; i < n; i++) {
                    const c = cfg;
                    particles.push({
                        kind,
                        x: rand(0, w),
                        y: rand(0, h),
                        vy: rand(c.vy[0], c.vy[1]),
                        size: rand(c.size[0], c.size[1]),
                        color: c.color(),
                        alpha: rand(c.alpha[0], c.alpha[1]),
                        phase: rand(0, Math.PI * 2),
                        swayAmp: c.drift * rand(0.5, 1),
                        spin: c.spin ? rand(-2, 2) : 0,
                        rot: rand(0, Math.PI * 2),
                    });
                }
            }
        }

        function resize() {
            if (!parent) return;
            const r = parent.getBoundingClientRect();
            w = r.width; h = r.height;
            dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
            canvas!.width = Math.max(1, Math.round(w * dpr));
            canvas!.height = Math.max(1, Math.round(h * dpr));
            canvas!.style.width = w + "px";
            canvas!.style.height = h + "px";
            ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
            spawn();
            if (reduce) paintStillFrame();
        }

        function paintMist(p: P) {
            ctx!.drawImage(mist!, p.x - p.size, p.y - p.size * 0.28, p.size * 2, p.size * 0.56);
        }

        // Build a jagged top-to-ground lightning bolt with the odd forking branch.
        function makeBolt() {
            const startX = rand(w * 0.15, w * 0.85);
            const pts: { x: number; y: number }[] = [{ x: startX, y: -10 }];
            let x = startX, y = 0;
            const segH = Math.max(16, h / rand(10, 16));
            while (y < h) {
                y += segH * rand(0.7, 1.3);
                x = Math.max(4, Math.min(w - 4, x + rand(-w * 0.06, w * 0.06)));
                pts.push({ x, y });
            }
            const branches: { x: number; y: number }[][] = [];
            const nb = (Math.random() < 0.75 ? 1 : 0) + (Math.random() < 0.3 ? 1 : 0);
            for (let b = 0; b < nb && pts.length > 4; b++) {
                const i = 2 + ((Math.random() * (pts.length - 3)) | 0);
                let bx = pts[i].x, by = pts[i].y;
                const bp: { x: number; y: number }[] = [{ x: bx, y: by }];
                const steps = 3 + ((Math.random() * 4) | 0);
                const dir = bx > startX ? 1 : -1;
                for (let s = 0; s < steps; s++) {
                    by += segH * rand(0.5, 1.0);
                    bx += rand(-w * 0.05, w * 0.05) + dir * w * 0.02;
                    bp.push({ x: bx, y: by });
                }
                branches.push(bp);
            }
            return { pts, branches, t: 0, dur: rand(0.18, 0.34) };
        }

        // Stroke a bolt path: soft blue glow underlay + bright white core.
        function strokeBolt(pts: { x: number; y: number }[], coreW: number, glowW: number, alpha: number) {
            if (pts.length < 2) return;
            ctx!.beginPath();
            ctx!.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx!.lineTo(pts[i].x, pts[i].y);
            if (!lowEnd && glowW > 0) { ctx!.shadowBlur = glowW; ctx!.shadowColor = "rgba(150,190,255,0.9)"; }
            ctx!.strokeStyle = `rgba(190,215,255,${0.5 * alpha})`;
            ctx!.lineWidth = coreW + 3;
            ctx!.stroke();
            ctx!.shadowBlur = 0;
            ctx!.strokeStyle = `rgba(255,255,255,${0.95 * alpha})`;
            ctx!.lineWidth = coreW;
            ctx!.stroke();
        }

        // Combat weather paints every other frame. Weather is the only thing
        // moving on an idle board, and each canvas update makes the compositor
        // re-present everything layered over and under it (a sealed fight sits on
        // a body portal above a lobby with backdrop-blur panels). Rain, ash and
        // haze read the same at 30fps; halving the updates halves that cost.
        let frameParity = 0;
        function draw(t: number) {
            if (!running) return;
            if (weatherOnly && (frameParity++ & 1)) { raf = requestAnimationFrame(draw); return; }
            // Scene ambience (hub, map, village, sector) drifts slowly enough to read the
            // same at ~30fps on any refresh rate; `last` is not advanced on a skipped
            // frame, so `dt` still covers the whole gap and the motion speed is unchanged.
            if (!weatherOnly && last && t - last < 28) { raf = requestAnimationFrame(draw); return; }
            const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016);
            last = t;
            ctx!.clearRect(0, 0, w, h);
            for (const p of particles) {
                const cfg = KINDS[p.kind];
                p.y += p.vy * dt;
                p.phase += cfg.sway * dt;
                p.x += Math.cos(p.phase) * p.swayAmp * dt;
                if (p.spin) p.rot += p.spin * dt;
                // wrap
                if (p.vy > 0 && p.y - p.size > h) { p.y = -p.size; p.x = rand(0, w); }
                else if (p.vy < 0 && p.y + p.size < 0) { p.y = h + p.size; p.x = rand(0, w); }
                if (p.x < -60) p.x = w + 60; else if (p.x > w + 60) p.x = -60;

                ctx!.globalAlpha = p.alpha;
                ctx!.fillStyle = p.color;
                if (cfg.glow && !lowEnd) { ctx!.shadowBlur = p.size * 3; ctx!.shadowColor = p.color; } else ctx!.shadowBlur = 0;

                if (cfg.streak) {
                    ctx!.strokeStyle = p.color;
                    ctx!.lineWidth = p.size;
                    ctx!.beginPath();
                    ctx!.moveTo(p.x, p.y);
                    ctx!.lineTo(p.x - p.swayAmp * 0.04, p.y + cfg.streak);
                    ctx!.stroke();
                } else if (cfg.spin) {
                    ctx!.save();
                    ctx!.translate(p.x, p.y);
                    ctx!.rotate(p.rot);
                    ctx!.beginPath();
                    ctx!.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, Math.PI * 2);
                    ctx!.fill();
                    ctx!.restore();
                } else if (p.kind === "haze" && mist) {
                    paintMist(p);
                } else if (p.kind === "haze" && hazeStyle === "wisps") {
                    ctx!.save();
                    ctx!.translate(p.x, p.y);
                    ctx!.rotate(Math.sin(p.phase) * 0.16);
                    ctx!.globalAlpha = p.alpha * 0.52;
                    // A shadow blur on a 100px+ ribbon re-rasterizes its whole bounds
                    // with a blur pass every frame — on a CPU-composited canvas that
                    // alone held a 1440px combat board at ~20fps. The combat weather
                    // layer (weatherOnly) draws the ribbons flat; cinematics keep the glow.
                    if (!weatherOnly) {
                        ctx!.shadowBlur = p.size * 0.22;
                        ctx!.shadowColor = p.color;
                    }
                    ctx!.beginPath();
                    ctx!.ellipse(0, 0, p.size * 1.65, Math.max(3, p.size * 0.11), 0, 0, Math.PI * 2);
                    ctx!.fill();
                    ctx!.restore();
                } else {
                    ctx!.beginPath();
                    ctx!.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    ctx!.fill();
                }
            }

            // Thunderstorm lightning: fire a jagged bolt + a fast-decaying flash on a
            // random cadence — reads as a real strike, not a strobing screen flicker.
            if (lightning) {
                boltCooldown -= dt;
                if (boltCooldown <= 0 && !bolt) {
                    if (!distantLightning) bolt = makeBolt();
                    flash = rand(0.5, 0.85);
                    boltCooldown = rand(2.6, 7) * (lowEnd ? 1.7 : 1);
                }
                if (flash > 0) {
                    ctx!.save();
                    ctx!.globalCompositeOperation = "lighter";
                    if (distantLightning) {
                        const sky = ctx!.createLinearGradient(0, 0, 0, h * .32);
                        sky.addColorStop(0, "rgba(170,186,255,.4)");
                        sky.addColorStop(1, "rgba(117,98,235,0)");
                        ctx!.globalAlpha = flash;
                        ctx!.fillStyle = sky;
                        ctx!.fillRect(0, 0, w, h * .32);
                    } else {
                        ctx!.globalAlpha = 1;
                        ctx!.fillStyle = `rgba(202,224,255,${flash * 0.5})`;
                        ctx!.fillRect(0, 0, w, h);
                    }
                    ctx!.restore();
                    flash = Math.max(0, flash - dt * 3.4);
                }
                if (bolt) {
                    bolt.t += dt;
                    const k = 1 - bolt.t / bolt.dur;
                    if (k <= 0) {
                        bolt = null;
                    } else {
                        const fa = k * (0.55 + 0.45 * Math.abs(Math.sin(bolt.t * 55)));
                        ctx!.save();
                        ctx!.globalCompositeOperation = "lighter";
                        ctx!.globalAlpha = 1;
                        ctx!.lineJoin = "round";
                        ctx!.lineCap = "round";
                        strokeBolt(bolt.pts, 2.2, 16, fa);
                        for (const br of bolt.branches) strokeBolt(br, 1.3, 10, fa * 0.8);
                        ctx!.restore();
                    }
                }
            }
            ctx!.globalAlpha = 1;
            ctx!.shadowBlur = 0;
            raf = requestAnimationFrame(draw);
        }

        function paintStillFrame() {
            // Single static frame — no motion, but the scene still gets texture.
            for (const p of particles) {
                ctx!.globalAlpha = p.alpha;
                if (p.kind === "haze" && mist) {
                    paintMist(p);
                    continue;
                }
                ctx!.fillStyle = p.color;
                ctx!.beginPath(); ctx!.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx!.fill();
            }
            // Reduced motion: one still bolt (no flashing) so the storm still reads.
            if (lightning && !distantLightning) {
                ctx!.save();
                ctx!.globalCompositeOperation = "lighter";
                ctx!.globalAlpha = 1;
                ctx!.lineJoin = "round";
                ctx!.lineCap = "round";
                strokeBolt(makeBolt().pts, 1.6, 0, 0.22);
                ctx!.restore();
            }
            ctx!.globalAlpha = 1;
        }

        const ro = new ResizeObserver(resize);
        if (parent) ro.observe(parent);
        resize();
        if (reduce || covered) {
            running = false;
        } else {
            raf = requestAnimationFrame(draw);
        }

        // One rule for both pauses: draw only while the tab is visible AND no
        // fight is covering the page. Either signal flipping re-evaluates it.
        function sync() {
            if (reduce) return;
            const shouldRun = !document.hidden && !covered;
            if (!shouldRun) { if (running) { running = false; cancelAnimationFrame(raf); } }
            else if (!running) { running = true; last = 0; raf = requestAnimationFrame(draw); }
        }
        function onVis() { sync(); }
        document.addEventListener("visibilitychange", onVis);
        const unsubscribeCover = insideCombat ? () => {} : subscribeCombatCover(() => { covered = isCoveredByCombat(); sync(); });

        return () => {
            running = false;
            cancelAnimationFrame(raf);
            ro.disconnect();
            document.removeEventListener("visibilitychange", onVis);
            unsubscribeCover();
        };
    }, [hazeStyle, kinds, intensity, lightning, weatherOnly, distantLightning]);

    return (
        <div className={"scene-ambience" + (className ? " " + className : "")} aria-hidden="true">
            <canvas ref={canvasRef} className="scene-ambience-canvas" />
            <div className={"scene-ambience-rays scene-rays-" + biome} />
        </div>
    );
}
