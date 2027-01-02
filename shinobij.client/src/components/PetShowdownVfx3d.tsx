/*
 * PetShowdownVfx3d — VOLUMETRIC element set-pieces for Pet Showdown.
 *
 * The flat painted billboards read as cardboard from off-axis cameras (owner:
 * "okay from one angle and awful from another"). This layer builds each
 * element as actual 3D structure that parallaxes from EVERY angle:
 *
 *   Water     — a curved wave SHELL (open cylinder arc) that sweeps the lane
 *               and curls over the victim, scrolling water texture, spray.
 *   Fire      — a crown of flame cards ringing the victim (u-slices of the
 *               painted firewall), rising embers.
 *   Wind      — two counter-rotating open CONES with climbing spiral bands,
 *               orbiting debris.
 *   Earth     — real rock meshes (painted slabs) tearing out of the
 *               ground, lit by the arena lights, dust.
 *   Lightning — a procedurally jagged 3D bolt (tube core + glow) that
 *               STROBES down onto the victim, sparks.
 *
 * Every piece also fires a transient element-colored POINT LIGHT (the single
 * biggest "it's really in the scene" tell — the pets and floor catch the
 * glow) and an expanding ground shock ring at the strike.
 *
 * Deterministic: all shapes/particles seed from spawn.key, so replays and
 * fast-forward render identically. Presentation-only, same contract as the
 * flat layer: everything derives from a server event that already happened.
 */

import { useEffect, useMemo, useRef } from "react";
import { useShowdownPointGeometry } from "./use-showdown-point-geometry";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { setPetEffectTexture } from "../lib/pet-effect-texture";
import { stoneFragment } from "../lib/showdown-technique-geometry";
import { petPigment } from "../lib/pet-painted-surface";
import { createArenaAccent, type KindAccentSpawn } from "../lib/arena-move-accents";
import { epicTexture, type SetPieceSpawn, type VfxBeat } from "./PetShowdownVfx";
import { showdownAttackRhythm, showdownChargeEnvelope } from "../lib/pet-showdown-choreography";
import { showdownBeatProgress } from "../lib/showdown-playback";
import { createPetMouthTracker } from "../lib/pet-mouth-anchor";
import { showdownActionTargetId } from "../lib/showdown-contact-vfx";
import { makeVolumeMaterial } from "../lib/showdown-volume-shaders";
import { warfrontEnergyMaterial } from "../lib/warfront-energy-material";
import { makeGpuCloud, type GpuParticleMode } from "../lib/showdown-gpu-particles";
import type { PetVisualQualityConfig } from "../lib/pet-visual-quality";
import { celestialLionTechniqueTint } from "../lib/showdown-vfx-map";

// Shared immutable props keep every additive layer visually identical while
// avoiding the same React prop object being emitted dozens of times.
const TRANSPARENT_MATERIAL_PROPS = {
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
} as const;

const ADDITIVE_MATERIAL_PROPS = {
    ...TRANSPARENT_MATERIAL_PROPS,
    blending: THREE.AdditiveBlending,
} as const;

const ADDITIVE_PARTICLE_PROPS = {
    ...ADDITIVE_MATERIAL_PROPS,
    sizeAttenuation: false,
} as const;

// ─── Deterministic helpers ───────────────────────────────────────────────────

/** mulberry32 — same generator family the engine uses; seeded per spawn. */
function seededRand(seed: number): () => number {
    let a = (seed >>> 0) || 1;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const ELEMENT_GLOW: Record<string, string> = {
    Fire: "#ff9a4d",
    Water: "#6fd8ff",
    Wind: "#b8ffd9",
    Earth: "#e8b877",
    Lightning: "#cfe0ff",
};

/** Piece-life clock: 0..1 across the spawn, matching the flat layer. */
function pieceT(spawn: Pick<SetPieceSpawn, "startedAt" | "durationMs" | "progress">): number {
    return spawn.progress ? spawn.progress() : (performance.now() - spawn.startedAt) / spawn.durationMs;
}

// ─── Procedural canvas textures (cached per key) ─────────────────────────────

const canvasTexCache = new Map<string, THREE.CanvasTexture>();

function canvasTexture(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
    let t = canvasTexCache.get(key);
    if (t) return t;
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    draw(cv.getContext("2d")!, w, h);
    t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    canvasTexCache.set(key, t);
    return t;
}

/** Soft radial dot for point sprites (spray/embers/dust/sparks). */
function dotTexture(): THREE.CanvasTexture {
    return canvasTexture("fx-dot", 64, 64, (ctx, w, h) => {
        const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        g.addColorStop(0, "rgba(255,255,255,1)");
        g.addColorStop(0.35, "rgba(255,255,255,0.85)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
    });
}

// ─── Shared pieces: light, shock ring, particle burst ────────────────────────

/** Transient element-colored point light — the cast lights the SCENE. With
 *  `strobeWindows` (the bolt strikes), the light SLAMS inside each window and
 *  falls to an ambient charge between them, so the arena flashes with every
 *  strike instead of glowing evenly through the storm. */
function PieceLight({ spawn, color, intensity, strobeWindows }: { spawn: SetPieceSpawn; color: string; intensity: number; strobeWindows?: Array<readonly [number, number]> }) {
    const light = useRef<THREE.PointLight>(null);
    useFrame(() => {
        if (!light.current) return;
        const t = pieceT(spawn);
        if (t < 0 || t >= 1) {
            light.current.intensity = 0;
            return;
        }
        let env = t < 0.1 ? t / 0.1 : Math.max(0, 1 - (t - 0.1) / 0.7);
        if (strobeWindows) {
            const inWindow = strobeWindows.some(([a, b]) => t >= a && t <= b);
            env = inWindow ? 1 + Math.sin(t * 90) * 0.25 : 0.18;
        }
        light.current.intensity = intensity * env;
        light.current.position.set(spawn.to[0], 1.6, spawn.to[2]);
    });
    return <pointLight ref={light} intensity={0} distance={13} decay={2} color={color} />;
}

/** Expanding ground ring at the strike point — reads from every angle. */
function ShockRing({ spawn, color, size = 4.6 }: { spawn: SetPieceSpawn; color: string; size?: number }) {
    const mesh = useRef<THREE.Mesh>(null);
    const mat = useRef<THREE.MeshBasicMaterial>(null);
    useFrame(() => {
        if (!mesh.current || !mat.current) return;
        const t = pieceT(spawn);
        // The ring rides the first 45% of the piece.
        const k = t / 0.45;
        if (t < 0 || k >= 1) {
            mesh.current.visible = false;
            return;
        }
        mesh.current.visible = true;
        const ease = 1 - (1 - k) * (1 - k);
        const s = 0.7 + ease * size;
        mesh.current.position.set(spawn.to[0], 0.09, spawn.to[2]);
        mesh.current.scale.set(s, s, s);
        mat.current.opacity = 0.5 * (1 - ease);
    });
    return (
        <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
            <ringGeometry args={[0.78, 1, 48]} />
            <meshBasicMaterial ref={mat} color={color} {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
        </mesh>
    );
}

interface ParticleSpec {
    count: number;
    color: string;
    size: number;
    /** Emitter behavior. */
    mode: "rise" | "orbit" | "burst" | "spray";
    /** Particle window inside the piece life. */
    t0: number;
    t1: number;
    /** Base emitter radius. */
    radius: number;
    /** Vertical span. */
    height: number;
}

/** One THREE.Points cloud driven by seeded per-particle params. Points always
 *  face the camera, so the cloud is angle-proof by construction. */
function ParticleCloud({ spawn, spec }: { spawn: SetPieceSpawn; spec: ParticleSpec }) {
    const geometry = useShowdownPointGeometry(spec.count);
    const points = useRef<THREE.Points>(null);
    const mat = useRef<THREE.PointsMaterial>(null);
    const params = useMemo(() => {
        const rand = seededRand(spawn.key * 31 + spec.count);
        return Array.from({ length: spec.count }, () => ({
            angle: rand() * Math.PI * 2,
            speed: 0.5 + rand() * 1.1,
            r: spec.radius * (0.4 + rand() * 0.9),
            phase: rand(),
            lift: 0.4 + rand() * 1.2,
        }));
    }, [spawn.key, spec.count, spec.radius]);
    const tex = useMemo(() => dotTexture(), []);
    useFrame(() => {
        if (!points.current || !mat.current) return;
        const t = pieceT(spawn);
        const k = (t - spec.t0) / Math.max(0.05, spec.t1 - spec.t0);
        if (t < 0 || k < 0 || k >= 1) {
            points.current.visible = false;
            return;
        }
        points.current.visible = true;
        // Geometry reached through the ref, never a render-scope binding —
        // the react-compiler rule that shapes every drive in this layer.
        const attr = points.current.geometry.attributes.position as THREE.BufferAttribute;
        const pos = attr.array as Float32Array;
        const [tx, , tz] = spawn.to;
        for (let i = 0; i < params.length; i++) {
            const p = params[i];
            // Each particle loops its own sub-life inside the window.
            const life = (k * p.speed + p.phase) % 1;
            let x = tx, z = tz;
            let y: number;
            if (spec.mode === "rise") {
                x += Math.cos(p.angle) * p.r + Math.sin(life * 9 + p.phase * 6) * 0.15;
                z += Math.sin(p.angle) * p.r + Math.cos(life * 8 + p.phase * 5) * 0.15;
                y = 0.15 + life * spec.height * p.lift;
            } else if (spec.mode === "orbit") {
                const a = p.angle + life * Math.PI * 2 * 1.6;
                const r = p.r * (1 - life * 0.25);
                x += Math.cos(a) * r;
                z += Math.sin(a) * r;
                y = 0.2 + life * spec.height;
            } else if (spec.mode === "burst") {
                const d = p.r * (0.2 + life * 1.6);
                x += Math.cos(p.angle) * d;
                z += Math.sin(p.angle) * d;
                y = 0.18 + Math.sin(Math.min(1, life) * Math.PI) * spec.height * p.lift * 0.6;
            } else { // spray — up and outward, arcing down
                const d = p.r * life * 1.7;
                x += Math.cos(p.angle) * d;
                z += Math.sin(p.angle) * d;
                y = 0.3 + spec.height * (life * p.lift * 1.4 - life * life * 1.1);
            }
            pos[i * 3] = x;
            pos[i * 3 + 1] = Math.max(0.05, y);
            pos[i * 3 + 2] = z;
        }
        attr.needsUpdate = true;
        mat.current.opacity = (k < 0.15 ? k / 0.15 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1) * 0.72;
    });
    return (
        <points ref={points} geometry={geometry} visible={false}>
            {/* Screen-space sizing prevents a mote that passes near an action
                camera from ballooning into a frame-sized translucent disc. */}
            <pointsMaterial ref={mat} map={tex} color={spec.color} size={spec.size * 24} {...ADDITIVE_PARTICLE_PROPS} />
        </points>
    );
}

// ─── Water: the curling wave shell ───────────────────────────────────────────

function WaveVolume({ spawn }: { spawn: SetPieceSpawn }) {
    const group = useRef<THREE.Group>(null);
    const shellA = useRef<THREE.Mesh>(null);
    const shellB = useRef<THREE.Mesh>(null);
    const width = spawn.superCast ? 9.5 : 6.8;
    const radius = spawn.superCast ? 2.6 : 2.0;
    // PROCEDURAL water: the fbm shell shader computes flow, foam and every
    // edge feather analytically — no texture rectangle, no scroll seams. Two
    // seeds so the crossed shells never mirror each other.
    const materials = useMemo(() => [
        makeVolumeMaterial("water", { seed: spawn.key % 97 }),
        makeVolumeMaterial("water", { seed: (spawn.key % 97) + 41, tint: "#cfeeff" }),
    ], [spawn.key]);
    useEffect(() => () => { for (const m of materials) m.dispose(); }, [materials]);
    useFrame((state) => {
        if (!group.current) return;
        const t = pieceT(spawn);
        if (t < 0 || t >= 1) {
            group.current.visible = false;
            return;
        }
        group.current.visible = true;
        const ease = 1 - (1 - t) * (1 - t);
        const x = spawn.from[0] + (spawn.to[0] - spawn.from[0]) * ease;
        const z = spawn.from[2] + (spawn.to[2] - spawn.from[2]) * ease;
        group.current.position.set(x, 0, z);
        // Face the travel direction; the open curl leads. A gentle pitch rock
        // as it sweeps — a perfectly rigid curl reads as a sliding prop.
        const yaw = Math.atan2(spawn.to[0] - spawn.from[0], spawn.to[2] - spawn.from[2]);
        group.current.rotation.set(Math.sin(t * 7) * 0.025, yaw, 0);
        const s = (0.65 + ease * 0.5) * (1 + Math.sin(t * 9) * 0.02);
        group.current.scale.set(s, s, s);
        // Near-fade: a camera cut inside the shell must never see the arc
        // edge-on as a pane of glass — dissolve as the lens closes in.
        const camD = state.camera.position.distanceTo(group.current.position);
        const nearFade = Math.min(1, Math.max(0, (camD - 2) / 2.6));
        const env = (t < 0.12 ? t / 0.12 : t > 0.7 ? Math.max(0, (1 - t) / 0.3) : 0.96) * nearFade;
        // Uniforms reached through the mesh refs (react-compiler rule).
        const a = shellA.current?.material as THREE.ShaderMaterial | undefined;
        if (a) { a.uniforms.uTime.value = t * 2.4; a.uniforms.uOpacity.value = env; }
        const b = shellB.current?.material as THREE.ShaderMaterial | undefined;
        if (b) { b.uniforms.uTime.value = t * 2.1 + 3.7; b.uniforms.uOpacity.value = env * 0.55; }
    });
    return (
        <group ref={group} visible={false}>
            {/* Axis along X (across the lane); arc curls forward over +Z. A
                second shell crossed at a slight yaw keeps the wave a VOLUME
                when the camera looks down the lane (one shell alone collapsed
                to a thin fin edge-on). */}
            <mesh ref={shellA} rotation={[0, 0, Math.PI / 2]} position={[0, radius * 0.92, 0]} material={materials[0]}>
                <cylinderGeometry args={[radius, radius, width, 30, 1, true, Math.PI * 0.92, Math.PI * 0.86]} />
            </mesh>
            <mesh ref={shellB} rotation={[0, 0.55, Math.PI / 2]} position={[0, radius * 0.8, 0.25]} scale={[0.82, 0.82, 0.82]} material={materials[1]}>
                <cylinderGeometry args={[radius, radius, width * 0.8, 26, 1, true, Math.PI * 0.95, Math.PI * 0.8]} />
            </mesh>
        </group>
    );
}

// ─── Fire: crown of flame cards ──────────────────────────────────────────────

function FlameVolume({ spawn, rounded = false }: { spawn: SetPieceSpawn; rounded?: boolean }) {
    const group = useRef<THREE.Group>(null);
    const cardRefs = useRef<Array<THREE.Mesh | null>>([]);
    const count = spawn.superCast ? 9 : 6;
    const shell = useMemo(() => {
        if (!rounded) return null;
        const geometry = new THREE.CylinderGeometry(0.025, 0.42, 1, 12, 6, true);
        const position = geometry.attributes.position;
        for (let i = 0; i < position.count; i++) {
            const rise = position.getY(i) + 0.5;
            position.setX(i, position.getX(i) + Math.sin(rise * 2.8) * rise * 0.22);
            position.setZ(i, position.getZ(i) + rise * rise * 0.14);
        }
        geometry.computeVertexNormals();
        return geometry;
    }, [rounded]);
    useEffect(() => () => shell?.dispose(), [shell]);
    const ring = spawn.superCast ? 1.7 : 1.25;
    const cards = useMemo(() => {
        const rand = seededRand(spawn.key * 17 + 3);
        return Array.from({ length: count }, (_, i) => ({
            angle: (i / count) * Math.PI * 2 + rand() * 0.5,
            h: 2.1 + rand() * 1.3 + (spawn.superCast ? 0.8 : 0),
            w: 1.5 + rand() * 0.9,
            phase: rand(),
        }));
    }, [spawn.key, count, spawn.superCast]);
    // PROCEDURAL flames: each card runs the fbm flame shader with its own
    // seed and heat tint — living fire that licks and erodes, not a painted
    // slice or a frame-stepped flipbook. Materials are owned here and
    // disposed on unmount.
    const materials = useMemo(() => cards.map((c, i) => {
        if (rounded) {
            const material = warfrontEnergyMaterial(0);
            material.color.set("#ff681c");
            return material;
        }
        return makeVolumeMaterial("flame", { seed: c.phase * 9.7 + i,
            tint: ["#ffffff", "#ffd9a0", "#ffb27a"][i % 3] });
    }), [cards, rounded]);
    useEffect(() => () => { for (const m of materials) m.dispose(); }, [materials]);
    useFrame(() => {
        if (!group.current) return;
        const t = pieceT(spawn);
        if (t < 0 || t >= 1) {
            group.current.visible = false;
            return;
        }
        group.current.visible = true;
        group.current.position.set(spawn.to[0], 0, spawn.to[2]);
        cards.forEach((c, i) => {
            const m = cardRefs.current[i];
            if (!m) return;
            const rise = Math.min(1, t * 2.6 + c.phase * 0.2);
            const flick = 1 + Math.sin(t * 40 + c.phase * 9) * 0.06;
            m.position.set(Math.cos(c.angle) * ring, (c.h / 2) * rise - 0.15, Math.sin(c.angle) * ring);
            m.scale.set(c.w * flick, c.h * rise * flick, 1);
            m.rotation.y = c.angle + Math.PI / 2 + Math.sin(t * 7 + c.phase * 5) * 0.08;
            // Uniforms reached through the MESH ref (react-compiler rule).
            const opacity = t < 0.1 ? t / 0.1 : t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1;
            if (rounded) {
                const material = m.material as THREE.MeshBasicMaterial;
                material.userData.replayTime.value = t * 1.9 + c.phase * 3.1;
                material.opacity = opacity * 0.78;
            } else {
                const sm = m.material as THREE.ShaderMaterial;
                sm.uniforms.uTime.value = t * 1.9 + c.phase * 3.1;
                sm.uniforms.uOpacity.value = opacity * 0.96;
            }
        });
    });
    return (
        <group ref={group} visible={false}>
            {cards.map((c, i) => (
                <mesh key={i} ref={(el) => { cardRefs.current[i] = el; }} material={materials[i]}>
                    {shell ? <primitive object={shell} attach="geometry" /> : <planeGeometry args={[1, 1]} />}
                </mesh>
            ))}
        </group>
    );
}

// ─── Wind: counter-rotating vortex cones ─────────────────────────────────────

function VortexVolume({ spawn }: { spawn: SetPieceSpawn }) {
    const group = useRef<THREE.Group>(null);
    const outer = useRef<THREE.Mesh>(null);
    const inner = useRef<THREE.Mesh>(null);
    const h = spawn.superCast ? 6.4 : 4.6;
    // PROCEDURAL wind: the band shader spirals and shreds its own bands into
    // turbulence — no wrapped texture, no seam where the repeat meets. The
    // cones still physically counter-rotate for parallax.
    const materials = useMemo(() => [
        // Normal blending keeps the translucent spiral bands green and
        // legible. Two additive cones plus bloom collapsed their overlap into
        // an opaque white column.
        makeVolumeMaterial("vortex", { seed: spawn.key % 89, additive: false }),
        makeVolumeMaterial("vortex", { seed: (spawn.key % 89) + 23, tint: "#d6fff0", additive: false }),
    ], [spawn.key]);
    useEffect(() => () => { for (const m of materials) m.dispose(); }, [materials]);
    useFrame(() => {
        if (!group.current || !outer.current || !inner.current) return;
        const t = pieceT(spawn);
        if (t < 0 || t >= 1) {
            group.current.visible = false;
            return;
        }
        group.current.visible = true;
        const rise = Math.min(1, t * 2.2);
        group.current.position.set(spawn.to[0], (h / 2) * rise - 0.1, spawn.to[2]);
        group.current.rotation.z = Math.sin(t * 5.2) * 0.05;
        group.current.scale.setScalar(0.7 + rise * 0.35);
        // REAL rotation about the column axis — parallax from every angle.
        outer.current.rotation.y = t * Math.PI * 9;
        inner.current.rotation.y = -t * Math.PI * 12;
        const env = t < 0.12 ? t / 0.12 : t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1;
        const a = outer.current.material as THREE.ShaderMaterial;
        a.uniforms.uTime.value = t * 1.6;
        a.uniforms.uOpacity.value = env * 0.58;
        const b = inner.current.material as THREE.ShaderMaterial;
        b.uniforms.uTime.value = t * 1.9 + 1.3;
        b.uniforms.uOpacity.value = env * 0.34;
    });
    return (
        <group ref={group} visible={false}>
            <mesh ref={outer} material={materials[0]}>
                <cylinderGeometry args={[0.55, 2.1, h, 26, 1, true]} />
            </mesh>
            <mesh ref={inner} scale={[0.62, 0.94, 0.62]} material={materials[1]}>
                <cylinderGeometry args={[0.4, 1.5, h, 22, 1, true]} />
            </mesh>
        </group>
    );
}

// ─── Earth: real rocks out of the ground ─────────────────────────────────────

function rockGeometry(seed: number, r: number, h: number) {
    const g = stoneFragment(), rand = seededRand(seed);
    const tilt = (rand() - .5) * .78, depth = .64 + .5 * rand();
    const { position } = g.attributes;
    for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        const taper = .83 - .56 * y;
        position.setXYZ(i, (position.getX(i) * taper + tilt * y) * r, y * h * .65, position.getZ(i) * r * taper * depth);
    }
    g.computeVertexNormals();
    return g;
}

function EruptionVolume({ spawn, slate = false }: { spawn: SetPieceSpawn; slate?: boolean }) {
    const group = useRef<THREE.Group>(null);
    const rockRefs = useRef<Array<THREE.Mesh | null>>([]);
    const count = spawn.superCast ? 7 : 5;
    const rocks = useMemo(() => {
        const rand = seededRand(spawn.key * 23 + 5);
        return Array.from({ length: count }, (_, i) => ({
            x: (rand() - 0.5) * (spawn.superCast ? 3.4 : 2.2),
            z: (rand() - 0.5) * (spawn.superCast ? 2.6 : 1.8),
            h: 1.3 + rand() * (spawn.superCast ? 2.6 : 1.7),
            r: 0.38 + rand() * 0.5,
            tilt: (rand() - 0.5) * 0.55,
            yaw: rand() * Math.PI * 2,
            delay: (i / count) * 0.35 * rand(),
            dark: 0.75 + rand() * 0.25,
            geoSeed: spawn.key * 41 + i * 13 + 7,
        }));
    }, [spawn.key, count, spawn.superCast]);
    const geos = useMemo(() => rocks.map((r) => rockGeometry(r.geoSeed, r.r, r.h)), [rocks]);
    useEffect(() => () => geos.forEach(geometry => geometry.dispose()), [geos]);
    useFrame(() => {
        if (!group.current) return;
        const t = pieceT(spawn);
        if (t < 0 || t >= 1) {
            group.current.visible = false;
            return;
        }
        group.current.visible = true;
        group.current.position.set(spawn.to[0], 0, spawn.to[2]);
        rocks.forEach((r, i) => {
            const m = rockRefs.current[i];
            if (!m) return;
            const k = Math.min(1, Math.max(0, (t - r.delay) / 0.3));
            const up = 1 - (1 - k) * (1 - k);
            // Rocks stay risen; the whole cluster sinks back in the last 15%.
            const sink = t > 0.85 ? (t - 0.85) / 0.15 : 0;
            m.visible = k > 0;
            m.position.set(r.x, r.h * (up * 0.9 - 0.9) + 0.35 - sink * r.h, r.z);
            m.rotation.set(r.tilt * up, r.yaw, r.tilt * 0.4 * up);
        });
    });
    return (
        <group ref={group} visible={false}>
            {rocks.map((r, i) => (
                <mesh key={i} ref={(el) => { rockRefs.current[i] = el; }} geometry={geos[i]} castShadow>
                    <meshStandardMaterial map={petPigment()} emissiveMap={petPigment()}
                        color={slate ? "#837e78" : new THREE.Color(.93 * r.dark, .71 * r.dark, .58 * r.dark)}
                        roughness={.95} flatShading emissive="#f3a340" emissiveIntensity={slate ? .04 : .22} />
                </mesh>
            ))}
        </group>
    );
}

// ─── Lightning: procedural jagged bolt ───────────────────────────────────────

interface BoltStrike {
    /** Lane fraction from caster→victim where the bolt lands. */
    frac: number;
    t0: number;
    t1: number;
    scale: number;
    seed: number;
}

function boltGeometry(seed: number, forks: boolean): { core: THREE.TubeGeometry; glow: THREE.TubeGeometry; forkCore: THREE.TubeGeometry | null } {
    const rand = seededRand(seed);
    const pts: THREE.Vector3[] = [];
    const SEGS = 8;
    for (let i = 0; i <= SEGS; i++) {
        const v = i / SEGS;
        const spread = Math.sin(v * Math.PI) * 0.7;
        pts.push(new THREE.Vector3(
            (rand() - 0.5) * spread * 1.4,
            7.4 * (1 - v),
            (rand() - 0.5) * spread * 1.1,
        ));
    }
    pts[SEGS].set(0, 0.05, 0);
    const path = new THREE.CatmullRomCurve3(pts);
    const core = new THREE.TubeGeometry(path, 22, 0.05, 5, false);
    const glow = new THREE.TubeGeometry(path, 22, 0.17, 5, false);
    let forkCore: THREE.TubeGeometry | null = null;
    if (forks) {
        const at = pts[3].clone();
        const fpts = [at, at.clone().add(new THREE.Vector3((rand() - 0.5) * 2.4, -1.4, (rand() - 0.5) * 2)), at.clone().add(new THREE.Vector3((rand() - 0.5) * 3.4, -2.9, (rand() - 0.5) * 2.6))];
        forkCore = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fpts), 10, 0.03, 4, false);
    }
    return { core, glow, forkCore };
}

/** Shared by the bolt meshes AND the strobing piece light — one schedule. */
function boltStrikes(key: number, superCast: boolean): BoltStrike[] {
    return superCast
        ? [
            { frac: 0.45, t0: 0.02, t1: 0.2, scale: 0.85, seed: key * 7 + 1 },
            { frac: 0.78, t0: 0.24, t1: 0.42, scale: 0.95, seed: key * 7 + 2 },
            { frac: 1, t0: 0.46, t1: 0.74, scale: 1.25, seed: key * 7 + 3 },
        ]
        : [
            { frac: 1, t0: 0.05, t1: 0.3, scale: 1, seed: key * 7 + 1 },
            { frac: 1, t0: 0.5, t1: 0.72, scale: 0.8, seed: key * 7 + 4 },
        ];
}

function BoltVolume({ spawn }: { spawn: SetPieceSpawn }) {
    const strikes = useMemo<BoltStrike[]>(() => boltStrikes(spawn.key, spawn.superCast === true), [spawn.key, spawn.superCast]);
    return (
        <group>
            {strikes.map((s, i) => <BoltStrikeMesh key={i} spawn={spawn} strike={s} />)}
        </group>
    );
}

function BoltStrikeMesh({ spawn, strike }: { spawn: SetPieceSpawn; strike: BoltStrike }) {
    const group = useRef<THREE.Group>(null);
    const coreMat = useRef<THREE.MeshBasicMaterial>(null);
    const glowMat = useRef<THREE.MeshBasicMaterial>(null);
    const forkMat = useRef<THREE.MeshBasicMaterial>(null);
    const geos = useMemo(() => boltGeometry(strike.seed, spawn.superCast === true), [strike.seed, spawn.superCast]);
    useEffect(() => () => { geos.core.dispose(); geos.glow.dispose(); geos.forkCore?.dispose(); }, [geos]);
    const x = spawn.from[0] + (spawn.to[0] - spawn.from[0]) * strike.frac;
    const z = spawn.from[2] + (spawn.to[2] - spawn.from[2]) * strike.frac;
    useFrame(() => {
        if (!group.current || !coreMat.current || !glowMat.current) return;
        const t = pieceT(spawn);
        const k = (t - strike.t0) / (strike.t1 - strike.t0);
        if (t < 0 || k < 0 || k >= 1) {
            group.current.visible = false;
            return;
        }
        group.current.visible = true;
        group.current.position.set(x, 0, z);
        group.current.scale.setScalar(strike.scale);
        // Bolt STROBES: hard on, flickering, hard off.
        const flicker = 0.72 + Math.sin(k * 90) * 0.28;
        const env = k < 0.08 ? 1 : k > 0.8 ? Math.max(0, (1 - k) / 0.2) : 1;
        coreMat.current.opacity = env * flicker * 0.72;
        glowMat.current.opacity = env * flicker * 0.3;
        if (forkMat.current) forkMat.current.opacity = env * flicker * 0.55;
    });
    return (
        <group ref={group} visible={false}>
            <mesh geometry={geos.core}>
                <meshBasicMaterial ref={coreMat} color="#ffffff" {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            <mesh geometry={geos.glow}>
                <meshBasicMaterial ref={glowMat} color="#9db8ff" {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            {geos.forkCore && (
                <mesh geometry={geos.forkCore}>
                    <meshBasicMaterial ref={forkMat} color="#e8f0ff" {...ADDITIVE_MATERIAL_PROPS} />
                </mesh>
            )}
        </group>
    );
}

// ─── The volumetric switch ───────────────────────────────────────────────────

const PARTICLES: Record<string, (superCast: boolean) => ParticleSpec> = {
    Water: (s) => ({ count: s ? 34 : 22, color: "#dff6ff", size: 0.34, mode: "spray", t0: 0.45, t1: 1, radius: s ? 2.2 : 1.5, height: 2.4 }),
    Fire: (s) => ({ count: s ? 36 : 24, color: "#ffb066", size: 0.26, mode: "rise", t0: 0.05, t1: 1, radius: s ? 1.9 : 1.4, height: 3.4 }),
    Wind: (s) => ({ count: s ? 30 : 20, color: "#d9ffe9", size: 0.24, mode: "orbit", t0: 0, t1: 1, radius: s ? 2.4 : 1.8, height: 3.8 }),
    Earth: (s) => ({ count: s ? 30 : 20, color: "#d8b083", size: 0.3, mode: "burst", t0: 0, t1: 0.7, radius: s ? 2.4 : 1.7, height: 1.6 }),
    Lightning: (s) => ({ count: s ? 30 : 18, color: "#f4f8ff", size: 0.24, mode: "burst", t0: 0.05, t1: 0.85, radius: s ? 1.9 : 1.4, height: 2.2 }),
};

// ─── Element climate — weather as arena STATE (the Champions-ism) ────────────
// Champions' rain persists until replaced; the arena carries its climate
// between moves. Here: the last landed SIGNATURE sets the arena's climate —
// a low, constant version of its element (faint floor sheen, drifting motes,
// a soft colored light) that holds until another signature replaces it.

export interface ClimateState {
    element: string;
    since: number;
}

export function ClimateLayer({ element, reduced, warmElements }: { element: string | null; reduced: boolean; warmElements: readonly string[] }) {
    const gl = useThree(state => state.gl);
    const warmKey = [...new Set(warmElements)].sort().join(',');
    const warmTextures = useMemo(() => warmKey.split(',').map(key => RESIDUE_STYLE[key]?.floor)
        .filter((key): key is string => !!key).map(epicTexture).filter((texture): texture is THREE.Texture => !!texture), [warmKey]);
    const uploaded = useRef(new WeakSet<THREE.Texture>());
    // The layer owns its OWN ramp clock: the parent used to hand down a
    //  timestamp, which meant either a setState inside an effect
    // (cascading renders) or reading a clock during render (impure). Here the
    // element is the only input and the fade-in starts when it changes.
    const sinceRef = useRef(0);
    const lastElement = useRef<string | null>(null);
    const floorMesh = useRef<THREE.Mesh>(null);
    const floorMat = useRef<THREE.MeshBasicMaterial>(null);
    const light = useRef<THREE.PointLight>(null);
    const points = useRef<THREE.Points>(null);
    const mat = useRef<THREE.PointsMaterial>(null);
    const COUNT = 12;
    const geometry = useShowdownPointGeometry(COUNT);
    const dot = useMemo(() => dotTexture(), []);
    const params = useMemo(() => {
        const rand = seededRand((element?.length ?? 1) * 131 + 7);
        return Array.from({ length: COUNT }, () => ({
            angle: rand() * Math.PI * 2,
            r: 2 + rand() * 8,
            speed: 0.15 + rand() * 0.3,
            phase: rand(),
        }));
    }, [element]);
    const style = element ? RESIDUE_STYLE[element] : undefined;
    const floorTex = useMemo(() => (style?.floor ? epicTexture(style.floor) : null), [style]);
    useFrame((state) => {
        // Upload one ready image per preparation frame. Hidden mapped meshes
        // below make these bindings visible to the renderer-retirement owner.
        for (const texture of warmTextures) {
            const image = texture.image as HTMLImageElement | undefined;
            if (!uploaded.current.has(texture) && image?.complete && image.naturalWidth > 0) {
                gl.initTexture(texture);
                uploaded.current.add(texture);
                break;
            }
        }
        const t = state.clock.elapsedTime;
        if (lastElement.current !== element) {
            lastElement.current = element;
            sinceRef.current = performance.now();
        }
        const on = !!element && !!style;
        const grow = on ? Math.min(1, (performance.now() - sinceRef.current) / 1400) : 0;
        if (floorMesh.current && floorMat.current) {
            floorMesh.current.visible = on && !!floorTex;
            if (on && floorTex) {
                if (floorMat.current.map !== floorTex) {
                    setPetEffectTexture(floorMat.current, floorTex);
                }
                floorMesh.current.rotation.z = t * 0.03;
                floorMat.current.opacity = 0.11 * grow;
            }
        }
        if (light.current) {
            light.current.intensity = on ? 2.4 * grow : 0;
            if (on) light.current.color.set(ELEMENT_GLOW[element] ?? "#ffffff");
        }
        if (points.current && mat.current) {
            const show = on && !reduced;
            points.current.visible = show;
            if (show) {
                const attr = points.current.geometry.attributes.position as THREE.BufferAttribute;
                const pos = attr.array as Float32Array;
                for (let i = 0; i < params.length; i++) {
                    const p = params[i];
                    const cycle = (t * p.speed * 0.2 + p.phase) % 1;
                    pos[i * 3] = Math.cos(p.angle + t * 0.06) * p.r;
                    pos[i * 3 + 1] = 0.3 + cycle * 3.4;
                    pos[i * 3 + 2] = Math.sin(p.angle + t * 0.06) * p.r;
                }
                attr.needsUpdate = true;
                mat.current.color.set(style!.color);
                mat.current.opacity = 0.4 * grow;
            }
        }
    });
    return (
        <group>
            <group visible={false}>{warmTextures.map(texture => <mesh key={texture.uuid}>
                <planeGeometry args={[1, 1]} /><meshBasicMaterial map={texture} {...TRANSPARENT_MATERIAL_PROPS} />
            </mesh>)}</group>
            <mesh ref={floorMesh} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} visible={false}>
                <planeGeometry args={[23, 23]} />
                <meshBasicMaterial ref={floorMat} map={dot} {...TRANSPARENT_MATERIAL_PROPS} />
            </mesh>
            <pointLight ref={light} position={[0, 3.4, 0]} intensity={0} distance={17} decay={2} />
            <points ref={points} geometry={geometry} visible={false}>
                {/* Climate motes may cross the close signature camera. Keep
                    them screen-sized so they stay flecks instead of becoming
                    large translucent discs as they approach the lens. */}
                <pointsMaterial ref={mat} map={dot} size={4.5} {...ADDITIVE_PARTICLE_PROPS} />
            </points>
        </group>
    );
}

// Match the event cap in the battle director. Reuse geometry across turns,
// including when several status effects resolve together.
export function KindAccentFx({ spawns, layers }: { spawns: readonly KindAccentSpawn[]; layers: number }) {
    const pool = useMemo(() => Array.from({ length: Math.max(2, 2 * layers) },
        () => createArenaAccent(layers, petPigment())), [layers]);
    useEffect(() => () => { for (const accent of pool) accent.dispose(); }, [pool]);
    useFrame(({ camera }) => {
        for (let i = 0; i < pool.length; i++) {
            const spawn = spawns[i], accent = pool[i];
            if (spawn) accent.draw(spawn, pieceT(spawn), camera.position);
            else accent.clear();
        }
    });
    return <>{pool.map(({ mesh }) => <primitive object={mesh} key={mesh.uuid} dispose={null} />)}</>;
}

/** First light at the posed socket. A short glint peaks at release.
 * Leave the silhouette and the paving clear for the elemental gesture. */
export function CastLightFx({ beatRef, posRef, reduced }: {
    beatRef: React.MutableRefObject<VfxBeat>;
    posRef: React.MutableRefObject<ReadonlyMap<string, readonly [number, number, number]>>;
    reduced: boolean;
}) {
    const glow = useRef<THREE.Sprite>(null), glint = useRef<THREE.Sprite>(null);
    const emit = useMemo(() => createPetMouthTracker(), []);
    const soft = useMemo(() => dotTexture(), []);
    useFrame(({ scene }) => {
        const beat = beatRef.current, ev = beat.event, light = glow.current, tip = glint.current;
        if (!light || !tip) return;
        light.visible = tip.visible = false;
        if (ev?.t !== "action" || (ev.delivery !== "melee" && ev.delivery !== "ranged")
            || ev.moveKind === "rest" || ev.moveKind === "guard") return;
        const melee = ev.delivery === "melee";
        const t = showdownBeatProgress(beat, performance.now());
        const charge = showdownChargeEnvelope(t, showdownAttackRhythm({ weight: ev.weight, superMove: ev.super,
            delivery: ev.delivery, moveKind: ev.moveKind }), melee);
        if (charge <= 0) return;
        const actor = posRef.current.get(ev.actorId), victim = showdownActionTargetId(ev);
        if (!actor) return;
        const aim = (victim ? posRef.current.get(victim) : undefined) ?? actor;
        const x = aim[0] - actor[0], z = aim[2] - actor[2];
        const source = emit(scene, ev.actorId, beat.startedAt, x, z, ev);
        if (!source) return;
        const size = (melee ? .48 : ev.super ? 1.42 : .87) * (.36 + .64 * charge);
        const reach = .08 * size / (Math.hypot(x, z) || 1);
        light.visible = true;
        light.position.set(source.x + reach * x, source.y, source.z + reach * z);
        light.scale.setScalar(size);
        light.material.color.set(celestialLionTechniqueTint(ev.moveName) ?? ELEMENT_GLOW[ev.element] ?? "#ffe9c0");
        light.material.opacity = charge * (reduced ? .41 : .66);
        tip.visible = !reduced && !melee;
        tip.position.copy(light.position);
        tip.scale.set(size * (.18 + charge ** 5), size * .115, 1);
        tip.material.opacity = .92 * charge ** 2;
    });
    return <>
        <sprite ref={glow} visible={false}><spriteMaterial map={soft} {...ADDITIVE_MATERIAL_PROPS} /></sprite>
        <sprite ref={glint} visible={false}><spriteMaterial map={soft} {...ADDITIVE_MATERIAL_PROPS} /></sprite>
    </>;
}

// Radial sparks for ranged impacts. Each tapered point follows its
// travel direction as it leaves the surface.

export interface StreakBurstSpawn {
    key: number;
    element: string;
    x: number;
    z: number;
    startedAt: number;
    durationMs: number;
    heavy: boolean;
}

export function StreakBurstFx({ spawn, budget }: { spawn: StreakBurstSpawn; budget: number }) {
    const refs = useRef<Array<THREE.Mesh | null>>([]);
    const mats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
    const disc = useRef<THREE.Mesh>(null);
    const discMat = useRef<THREE.MeshBasicMaterial>(null);
    const COUNT = Math.max(1, Math.min(spawn.heavy ? 5 : 3, budget));
    const params = useMemo(() => {
        const rand = seededRand(spawn.key * 83 + 29);
        return Array.from({ length: COUNT }, () => ({
            yaw: rand() * Math.PI * 2,
            pitch: (rand() - 0.5) * 0.7,
            len: 1.32 + rand() * (spawn.heavy ? 2.2 : 1.43),
            delay: rand() * 0.12,
            w: 0.08 + rand() * 0.1,
        }));
    }, [spawn.key, COUNT, spawn.heavy]);
    const glow = ELEMENT_GLOW[spawn.element] ?? "#ffe9c0";
    useFrame(() => {
        const t = pieceT(spawn);
        params.forEach((p, i) => {
            const m = refs.current[i], mm = mats.current[i];
            if (!m || !mm) return;
            const k = (t - p.delay) / 0.55;
            if (t < 0 || k < 0 || k >= 1) { m.visible = false; return; }
            m.visible = true;
            const ease = 1 - (1 - k) * (1 - k);
            // Fade the point at both ends of its path.
            const d = 0.36 + ease * p.len * .72;
            m.position.set(
                spawn.x + Math.cos(p.yaw) * d,
                1.15 + Math.tan(p.pitch) * d,
                spawn.z + Math.sin(p.yaw) * d,
            );
            m.rotation.set(0, -p.yaw, p.pitch, "YXZ");
            m.scale.set(0.28 + ease * p.len, p.w, p.w * .5);
            mm.opacity = Math.min(1, k * 14) * (1 - ease);
        });
        if (disc.current && discMat.current) {
            const show = t >= 0 && t < 0.6;
            disc.current.visible = show;
            if (show) {
                const ease = 1 - (1 - t / 0.6) * (1 - t / 0.6);
                disc.current.position.set(spawn.x, 0.08, spawn.z);
                const s = .6 + ease * (spawn.heavy ? 1.7 : 1.2);
                disc.current.scale.set(s, s, s);
                discMat.current.opacity = 0.34 * (1 - ease);
            }
        }
    });
    return (
        <group>
            {params.map((_, i) => (
                <mesh key={i} ref={(el) => { refs.current[i] = el; }} visible={false}>
                    <octahedronGeometry args={[.5, 0]} />
                    <meshBasicMaterial ref={(el) => { mats.current[i] = el; }} color={glow} {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
                </mesh>
            ))}
            <mesh ref={disc} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
                <circleGeometry args={[1.15, 40]} />
                <meshBasicMaterial ref={discMat} color={glow} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
        </group>
    );
}

// ─── Debris chunks — physical rubble for crushes and heavy contact ───────────

export function DebrisFx({ spawn, budget }: { spawn: StreakBurstSpawn; budget: number }) {
    const fragments = useRef<THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
    const count = Math.max(1, Math.min(spawn.heavy ? 7 : 5, budget));
    const params = useMemo(() => {
        const rand = seededRand(spawn.key * 101 + 41);
        const orientation = rand() * Math.PI * 2;
        return Array.from({ length: count }, (_, index) => ({
            angle: orientation + index * 2.4 + .24 * rand(),
            speed: 1.4 + rand() * 1.95,
            up: 2.1 + rand() * 2.2,
            size: .066 + rand() * .121,
            width: .66 + rand() * .77,
            depth: .45 + rand() * .69,
            spinX: (rand() - .5) * 13,
            spinZ: (rand() - .5) * 12,
        }));
    }, [spawn.key, count]);
    const stone = useMemo(() => stoneFragment(), []);
    const pose = useMemo(() => new THREE.Object3D(), []);
    useEffect(() => () => stone.dispose(), [stone]);
    useFrame(() => {
        const mesh = fragments.current;
        if (!mesh) return;
        const t = pieceT(spawn);
        mesh.visible = t >= 0 && t < 1;
        if (!mesh.visible) return;
        const k = t * 1.15;
        params.forEach((p, i) => {
            // The half-height at landing is the floor. Stop horizontal
            // travel and spin there so light flakes settle first.
            const flight = (p.up + Math.sqrt(p.up * p.up + 4 * 5.8 * .22)) / 11.6;
            const age = Math.min(flight, k);
            const d = p.speed * age;
            const size = p.size * (1 - THREE.MathUtils.smoothstep(t, .65, 1));
            const y = size * .6 + .22 + p.up * age - 5.8 * age * age;
            pose.position.set(spawn.x + Math.cos(p.angle) * d, y, spawn.z + Math.sin(p.angle) * d);
            pose.rotation.set(p.spinX * age, p.angle, p.spinZ * age);
            pose.scale.set(size * p.width, size, size * p.depth);
            pose.updateMatrix();
            mesh.setMatrixAt(i, pose.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.material.emissiveIntensity = .12 + .82 * (1 - t) ** 4;
        mesh.material.opacity = 1 - THREE.MathUtils.smoothstep(t, .72, 1);
    });
    return (
        <instancedMesh ref={fragments} args={[stone, undefined, count]} visible={false} frustumCulled={false} castShadow>
            <meshStandardMaterial map={petPigment()} color="#e5bc92" emissiveMap={petPigment()} emissive="#fa9d35"
                roughness={.91} flatShading transparent />
        </instancedMesh>
    );
}

// ─── Battle scars — the arena remembers the whole fight ──────────────────────
// Every signature and killing blow leaves a mark where it landed: scorch,
// fracture, frost-burn. Flat decals that fade in at the strike and linger,
// so round nine looks like a battlefield instead of round one.

export interface BattleScar {
    key: number;
    x: number;
    z: number;
    element: string;
    bornAt: number;
    major?: boolean;
}

const stains: Record<string, readonly [string, number, number]> = {
    Fire: ["lava", 0, 17], Water: ["water", 1, 9], Earth: ["earth", 2, 22],
    Wind: ["wind", 3, 3.3], Lightning: ["storm", 4, 2.4],
};

// Animate the actual painted fracture, pool or swirl in surface coordinates.
// On a second hit the newest paint replaces the previous layer at that point.
const scarFragment = `uniform sampler2D groundPaint;
uniform float kind,age,envelope;
varying vec2 coord;
void main(){
    vec2 p = coord-.5;
    float r=length(p)*2.;
    float warm=1.-smoothstep(.18,1.6,age);
    float alpha=1.;
    if(kind==1.){
        p*=1.+.03*sin(32.*r-9.*age)*(.4+warm);
    } else if(kind==3.){
        float phase=(1.-r)*min(1.7,age*1.7);
        p=mat2(cos(phase),sin(phase),-sin(phase),cos(phase))*p;
    }
    vec4 ink=texture2D(groundPaint,p+.5);
    if(kind==0.) {
        // The cracks cool faster than the charred stone.
        ink.rgb*=vec3(.39,.33,.34)+warm*vec3(1.47,.91,.43);
    } else if(kind==1.) {
        ink.rgb*=mix(vec3(.08,.31,.43),vec3(.45,.89,1.),warm);
        ink.rgb+=.31*pow(max(0.,sin(35.*r-age*8.)),8.)*(.1+warm);
        alpha=.65;
    } else if(kind==2.) {
        ink.rgb*=.49+.58*warm;
    } else if(kind==3.) {
        alpha=.77;
    } else {
        // Reveal the branches outwards, then let the current run down them.
        float charge=sin(16.*r-16.*age+2.*sin(16.*p.y));
        alpha=(1.-smoothstep(age*2.9,age*2.9+.11,r))*(.73+.27*charge);
        ink.rgb=ink.rgb*2.1+vec3(.33,.23,.71);
    }
    gl_FragColor=vec4(ink.rgb,ink.a*alpha*envelope*(1.-smoothstep(.79,1.,r)));
    #include <colorspace_fragment>
}`;

function ScarDecal({ scar }: { scar: BattleScar }) {
    const mesh = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>(null);
    const [tile, kind, length] = stains[scar.element] ?? stains.Earth;
    const uniforms = useMemo(() => ({
        groundPaint: { value: epicTexture("floor-" + tile) }, kind: { value: kind },
        age: { value: 0 }, envelope: { value: 0 },
    }), [tile, kind]);
    const duration = scar.major ? length * 1.78 : length;
    const spin = (scar.key * 2.39996) % (Math.PI * 2);
    const size = (scar.major ? 3.64 : 2.74) * (kind === 4 ? 1.4 : 1);
    useFrame(() => {
        const surface = mesh.current;
        if (!surface) return;
        const age = Math.max(0, performance.now() - scar.bornAt) / 1000;
        const paint = surface.material.uniforms;
        surface.visible = age < duration && !!paint.groundPaint.value?.image;
        if (!surface.visible) return;
        paint.age.value = age;
        paint.envelope.value = THREE.MathUtils.smoothstep(age, 0, .15)
            * (1 - THREE.MathUtils.smoothstep(age, duration * .36, duration)) * (scar.major ? .93 : .79);
        const ease = THREE.MathUtils.smoothstep(age, 0, kind === 1 || kind === 3 ? .71 : .26);
        surface.scale.setScalar(.62 + ease * .38);
        if (kind === 3) surface.rotation.z = spin + 2.75 * Math.log1p(age * 2);
    });
    return (
        <mesh ref={mesh} rotation={[-Math.PI / 2, 0, spin]} position={[scar.x, .036, scar.z]} visible={false}>
            <planeGeometry args={[size, size]} />
            <shaderMaterial uniforms={uniforms} transparent depthWrite={false} toneMapped={false}
                vertexShader="varying vec2 coord;void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}"
                fragmentShader={scarFragment} />
        </mesh>
    );
}

export function ScarLayer({ scars }: { scars: readonly BattleScar[] }) {
    return <group>{scars.map((s) => <ScarDecal key={s.key} scar={s} />)}</group>;
}

// ─── Element residue — the arena remembers for a few beats ───────────────────
// After a signature detonates, its element does not simply vanish: embers
// drift where the firestorm stood, the flooded boards keep a wet sheen, charge
// crackles off the storm's victim. A low-key ambient loop, spawned when the
// set-piece ends and fading out on its own.

export interface ResidueSpawn {
    key: number;
    element: string;
    x: number;
    z: number;
    startedAt: number;
    durationMs: number;
}

const RESIDUE_STYLE: Record<string, { color: string; count: number; size: number; mode: "rise" | "orbit" | "burst"; height: number; floor?: string; floorOpacity?: number }> = {
    Fire: { color: "#ff9a55", count: 14, size: 0.2, mode: "rise", height: 2.4, floor: "floor-lava", floorOpacity: 0.16 },
    Water: { color: "#a5e2ff", count: 10, size: 0.18, mode: "orbit", height: 0.7, floor: "floor-water", floorOpacity: 0.2 },
    Wind: { color: "#c9f5df", count: 12, size: 0.18, mode: "orbit", height: 2.2 },
    Earth: { color: "#d8b083", count: 10, size: 0.2, mode: "rise", height: 1.1, floor: "floor-earth", floorOpacity: 0.16 },
    Lightning: { color: "#dfe8ff", count: 12, size: 0.18, mode: "burst", height: 1.6, floor: "floor-storm", floorOpacity: 0.14 },
};

export function ResidueFx({ spawn, particleBudget }: { spawn: ResidueSpawn; particleBudget: number }) {
    const style = RESIDUE_STYLE[spawn.element];
    const points = useRef<THREE.Points>(null);
    const mat = useRef<THREE.PointsMaterial>(null);
    const floorMesh = useRef<THREE.Mesh>(null);
    const floorMat = useRef<THREE.MeshBasicMaterial>(null);
    const params = useMemo(() => {
        const rand = seededRand(spawn.key * 53 + 9);
        const count = Math.max(1, Math.min(style?.count ?? 10, particleBudget));
        return Array.from({ length: count }, () => ({
            angle: rand() * Math.PI * 2,
            r: 0.5 + rand() * 1.6,
            speed: 0.25 + rand() * 0.5,
            phase: rand(),
        }));
    }, [particleBudget, spawn.key, style]);
    const geometry = useShowdownPointGeometry(params.length);
    const dot = useMemo(() => dotTexture(), []);
    const floorTex = useMemo(() => (style?.floor ? epicTexture(style.floor) : null), [style]);
    useFrame(() => {
        if (!style) return;
        const t = pieceT(spawn);
        const env = t < 0.2 ? t / 0.2 : t > 0.65 ? Math.max(0, (1 - t) / 0.35) : 1;
        if (points.current && mat.current) {
            if (t < 0 || t >= 1) points.current.visible = false;
            else {
                points.current.visible = true;
                const attr = points.current.geometry.attributes.position as THREE.BufferAttribute;
                const pos = attr.array as Float32Array;
                for (let i = 0; i < params.length; i++) {
                    const p = params[i];
                    const life = (t * p.speed * 3 + p.phase) % 1;
                    let x = spawn.x, z = spawn.z;
                    let y: number;
                    if (style.mode === "rise") {
                        x += Math.cos(p.angle) * p.r;
                        z += Math.sin(p.angle) * p.r;
                        y = 0.12 + life * style.height;
                    } else if (style.mode === "orbit") {
                        const a = p.angle + life * Math.PI * 2;
                        x += Math.cos(a) * p.r;
                        z += Math.sin(a) * p.r;
                        y = 0.15 + Math.sin(life * Math.PI) * style.height * 0.5;
                    } else {
                        x += Math.cos(p.angle) * p.r * life;
                        z += Math.sin(p.angle) * p.r * life;
                        y = 0.12 + Math.sin(life * Math.PI) * style.height * 0.6;
                    }
                    pos[i * 3] = x;
                    pos[i * 3 + 1] = y;
                    pos[i * 3 + 2] = z;
                }
                attr.needsUpdate = true;
                mat.current.opacity = env * 0.65;
            }
        }
        if (floorMesh.current && floorMat.current) {
            if (t < 0 || t >= 1 || !floorTex) floorMesh.current.visible = false;
            else {
                floorMesh.current.visible = true;
                if (floorMat.current.map !== floorTex) {
                    floorMat.current.map = floorTex;
                    floorMat.current.needsUpdate = true;
                }
                floorMesh.current.position.set(spawn.x, 0.055, spawn.z);
                floorMesh.current.rotation.z = t * 0.4;
                floorMat.current.opacity = (style.floorOpacity ?? 0.15) * env;
            }
        }
    });
    if (!style) return null;
    return (
        <group>
            <points ref={points} geometry={geometry} visible={false}>
                <pointsMaterial ref={mat} map={dot} color={style.color} size={Math.max(4, style.size * 24)} {...ADDITIVE_PARTICLE_PROPS} />
            </points>
            {floorTex && (
                <mesh ref={floorMesh} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
                    <planeGeometry args={[7.5, 7.5]} />
                    <meshBasicMaterial ref={floorMat} {...TRANSPARENT_MATERIAL_PROPS} />
                </mesh>
            )}
        </group>
    );
}

// ─── GPU density — the thousand-particle tier for signatures ─────────────────

interface GpuCloudSpec {
    mode: GpuParticleMode;
    count: number;
    tint: string;
    radius: number;
    height: number;
    t0: number;
    t1: number;
    size?: number;
}

const GPU_SUPER_CLOUDS: Record<string, GpuCloudSpec> = {
    Water: { mode: "spray", count: 900, tint: "#dff6ff", radius: 2.6, height: 2.9, t0: 0.4, t1: 1, size: 8 },
    Fire: { mode: "embers", count: 700, tint: "#ffb066", radius: 2.2, height: 4.4, t0: 0.05, t1: 1, size: 8 },
    Wind: { mode: "dust", count: 520, tint: "#d9ffe9", radius: 2.7, height: 3.6, t0: 0, t1: 1, size: 8 },
    Earth: { mode: "dust", count: 620, tint: "#d8b083", radius: 2.9, height: 2.1, t0: 0, t1: 0.85, size: 9 },
    Lightning: { mode: "sparks", count: 560, tint: "#f4f8ff", radius: 2.3, height: 2.5, t0: 0.05, t1: 0.9, size: 7 },
};

function GpuBurst({ spawn, spec, density }: { spawn: SetPieceSpawn; spec: GpuCloudSpec; density: number }) {
    const count = Math.max(96, Math.round(spec.count * density));
    const cloud = useMemo(() => makeGpuCloud({
        mode: spec.mode, count, seed: spawn.key * 7919 + 3,
        tint: spec.tint, radius: spec.radius, height: spec.height, size: spec.size,
    }), [count, spawn.key, spec]);
    useEffect(() => () => cloud.dispose(), [cloud]);
    const points = useRef<THREE.Points>(null);
    useFrame(() => {
        if (!points.current) return;
        const t = pieceT(spawn);
        const k = (t - spec.t0) / Math.max(0.05, spec.t1 - spec.t0);
        if (t < 0 || k < 0 || k >= 1) {
            points.current.visible = false;
            return;
        }
        points.current.visible = true;
        points.current.position.set(spawn.to[0], 0, spawn.to[2]);
        const sm = points.current.material as THREE.ShaderMaterial;
        sm.uniforms.uTime.value = k;
        sm.uniforms.uOpacity.value = (k < 0.12 ? k / 0.12 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1) * 0.65;
    });
    return <points ref={points} geometry={cloud.geometry} material={cloud.material} visible={false} />;
}

/** The 3D structure for one staged cast. Rendered alongside the floor
 *  takeover and the slimmed painted accents by SetPieceOnce. */
export function VolumetricSetPiece({ spawn, quality, warfront = false }: { spawn: SetPieceSpawn; quality: PetVisualQualityConfig; warfront?: boolean }) {
    const glow = ELEMENT_GLOW[spawn.element];
    if (!glow) return null;
    const baseSpec = PARTICLES[spawn.element](spawn.superCast === true);
    const spec = { ...baseSpec, count: Math.min(baseSpec.count, quality.setPieceParticles) };
    const strobe = spawn.element === "Lightning"
        ? boltStrikes(spawn.key, spawn.superCast === true).map((s) => [s.t0, s.t1] as const)
        : undefined;
    return (
        <group>
            {spawn.element === "Water" && <WaveVolume spawn={spawn} />}
            {spawn.element === "Fire" && <FlameVolume spawn={spawn} rounded={warfront} />}
            {spawn.element === "Wind" && <VortexVolume spawn={spawn} />}
            {spawn.element === "Earth" && <EruptionVolume spawn={spawn} slate={warfront} />}
            {spawn.element === "Lightning" && <BoltVolume spawn={spawn} />}
            <ParticleCloud spawn={spawn} spec={spec} />
            {/* Signatures get the GPU tier: hundreds of droplets/embers/sparks
                computed entirely in the vertex shader — one uniform write per
                frame regardless of count. */}
            {spawn.superCast && GPU_SUPER_CLOUDS[spawn.element] && (
                <GpuBurst spawn={spawn} spec={GPU_SUPER_CLOUDS[spawn.element]} density={quality.setPieceParticles / 52} />
            )}
            {!warfront && <ShockRing spawn={spawn} color={glow} size={spawn.superCast ? 5.6 : 4.2} />}
            {quality.dynamicPetLight && <PieceLight spawn={spawn} color={glow} intensity={spawn.superCast ? 17 : 11} strobeWindows={strobe} />}
        </group>
    );
}
