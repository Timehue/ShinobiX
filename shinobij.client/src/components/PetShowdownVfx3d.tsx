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
 *   Earth     — real rock meshes (flat-shaded cones) tearing out of the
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

/* eslint-disable react-refresh/only-export-components -- the 3D FX layer
   exports its spawn types and the kind-family helper alongside the components,
   same as PetShowdownVfx; HMR granularity is irrelevant for visuals. */
import { useEffect, useMemo, useRef } from "react";
import { useShowdownPointGeometry } from "./use-showdown-point-geometry";
import { useFrame, useThree } from "@react-three/fiber";
import { Billboard } from "@react-three/drei";
import * as THREE from "three";
import { setPetEffectTexture } from "../lib/pet-effect-texture";
import type { PetWardFit } from "../lib/pet-ward-fit";
import { epicTexture, type SetPieceSpawn, type VfxBeat } from "./PetShowdownVfx";
import { showdownAttackRhythm, showdownChargeEnvelope } from "../lib/pet-showdown-choreography";
import { showdownBeatProgress } from "../lib/showdown-playback";
import { makeVolumeMaterial } from "../lib/showdown-volume-shaders";
import { warfrontEnergyMaterial } from "../lib/warfront-energy-material";
import { makeGpuCloud, type GpuParticleMode } from "../lib/showdown-gpu-particles";
import type { PetVisualQualityConfig } from "../lib/pet-visual-quality";
import {
    moveAccentFamily,
    moveAccentVariant,
    celestialLionTechniqueTint,
    type MoveAccentFamily,
} from "../lib/showdown-vfx-map";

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

/** Jagged stone shard: a cone with seeded radial displacement — perfect cones
 *  read as paper pyramids in close-ups; broken silhouettes read as granite. */
function rockGeometry(seed: number, r: number, h: number): THREE.ConeGeometry {
    const g = new THREE.ConeGeometry(r, h, 6, 2);
    const rand = seededRand(seed);
    const posAttr = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        if (Math.abs(y) < h / 2 - 0.01) {
            const k = 0.75 + rand() * 0.6;
            posAttr.setX(i, posAttr.getX(i) * k);
            posAttr.setZ(i, posAttr.getZ(i) * k);
            posAttr.setY(i, y + (rand() - 0.5) * h * 0.12);
        }
    }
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
                    {/* Standard material ON PURPOSE: the arena's directional +
                        hemisphere lights shade the facets, which is what makes
                        the rocks read as solid from every camera. Dark granite
                        base — pale stone read as paper in close-ups. */}
                    <meshStandardMaterial color={slate ? "#434947" : new THREE.Color(0.42 * r.dark, 0.35 * r.dark, 0.27 * r.dark)} roughness={0.95} flatShading emissive="#8a4f16" emissiveIntensity={slate ? 0.04 : 0.22} />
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

// ─── Per-kind move accents — the MOVESET reads, not just the element ─────────
// Normal-weight casts used to be "dash and smack" or "projectile and burst"
// regardless of what the move DOES. Each kind family now stages its identity:
// crush slams a ground ring, wounds slash crosses, debuffs press dark rings
// DOWN, buffs lift bright rings UP, stuns orbit stars, pushes shove a wave.

export interface KindAccentSpawn {
    key: number;
    kind: string;
    moveName: string;
    element: string;
    weight: "light" | "normal" | "heavy";
    delivery: "melee" | "ranged" | "self";
    superMove: boolean;
    x: number;
    z: number;
    /** Direction the cast traveled (for push/pull waves). */
    dirX: number;
    dirZ: number;
    startedAt: number;
    durationMs: number;
    reducedMotion?: boolean;
    /** The target's measured body; defensive wards grow to hold all of it. */
    ward?: PetWardFit;
}

function accentT(spawn: KindAccentSpawn) {
    const t = pieceT(spawn);
    return spawn.reducedMotion && t >= 0 && t < 1 ? .36 : t;
}

export function kindAccentFamily(kind: string): MoveAccentFamily | null {
    return moveAccentFamily(kind);
}

function AccentRing({ spawn, family }: { spawn: KindAccentSpawn; family: MoveAccentFamily }) {
    const refs = useRef<Array<THREE.Mesh | null>>([]);
    const mats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
    const shaftRefs = useRef<Array<THREE.Group | null>>([]);
    const shaftMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
    const variant = moveAccentVariant(spawn.moveName);
    const up = family === 17 || family === 18 || family === 24 || family === 25 || family === 29;
    const RINGS = family === 29 ? 2 : family === 25 ? 4 : 3;
    // Power builds a stout cage, haste uses fewer needle-thin streaks, and
    // weather throws a wide radial crown. Healing deliberately stays soft.
    const SHAFTS = family === 17 ? 6 : family === 18 ? 4 : family === 25 ? 8 : 0;
    const shaftParams = useMemo(() => {
        const rand = seededRand((spawn.key + moveAccentVariant(spawn.moveName) * 101) * 59 + 11);
        return Array.from({ length: SHAFTS }, () => ({
            angle: rand() * Math.PI * 2,
            r: 0.5 + rand() * 0.45,
            h: 2.2 + rand() * 1.3,
            w: 0.1 + rand() * 0.11,
            delay: rand() * 0.16,
        }));
    }, [spawn.key, spawn.moveName, SHAFTS]);
    const weightScale = (spawn.weight === "heavy" ? 1.16 : spawn.weight === "light" ? 0.9 : 1) * (spawn.superMove ? 1.2 : 1);
    useFrame(() => {
        const t = accentT(spawn);
        for (let i = 0; i < RINGS; i++) {
            const m = refs.current[i], mm = mats.current[i];
            if (!m || !mm) continue;
            const delay = family === 18 ? 0.08 : family === 25 ? 0.1 : 0.14;
            const k = (t - i * delay) / (family === 25 ? 0.72 : 0.6);
            if (t < 0 || k < 0 || k >= 1) { m.visible = false; continue; }
            m.visible = true;
            const y = family === 25 ? 0.1 + k * 0.45
                : up ? 0.25 + k * (family === 18 ? 1.55 : 2.1)
                    : 2.35 - k * (family === 15 ? 1.5 : 2.1);
            m.position.set(spawn.x, y, spawn.z);
            const s = family === 29 ? 0.7 + k * 1.5 : family === 25 ? 1.1 + k * 3.3
                : family === 18 ? 0.78 + k * 1.15
                    : up ? 1.5 - k * 0.5
                        : family === 15 ? 1.65 - k * 0.62 : 0.9 + k * 0.7;
            m.scale.set(s * weightScale * (1 + variant * 0.025), s * weightScale * (1 - variant * 0.018), s);
            m.rotation.z = (variant - 1.5) * 0.16 + k * (family === 18 ? 0.8 : 0.24);
            mm.opacity = (family === 25 ? 0.48 : 0.7) * Math.sin(Math.PI * k);
        }
        shaftParams.forEach((p, i) => {
            // Position the BILLBOARD GROUP, never the mesh inside it — an
            // offset mesh orbits when the billboard turns (the round-34 bug).
            const g = shaftRefs.current[i], mm = shaftMats.current[i];
            if (!g || !mm) return;
            const k = (t - p.delay) / 0.62;
            if (t < 0 || k < 0 || k >= 1) { g.visible = false; return; }
            g.visible = true;
            const rise = 1 - (1 - k) * (1 - k);
            g.position.set(
                spawn.x + Math.cos(p.angle) * p.r,
                p.h * 0.5 * (0.55 + rise * 0.5),
                spawn.z + Math.sin(p.angle) * p.r,
            );
            g.scale.set(1, 0.55 + rise * 0.6, 1);
            mm.opacity = (family === 25 ? 0.48 : 0.72) * (k < 0.2 ? k / 0.2 : (1 - k) / 0.8);
        });
    });
    const tint = spawn.moveName === "Cloudborne Mending" ? celestialLionTechniqueTint(spawn.moveName)!
        : family === 29 ? "#dbfff7" : family === 24 ? "#6ee7a0"
        : family === 17 ? "#ffe08a"
            : family === 18 ? "#7dd3fc"
                : family === 25 ? ELEMENT_GLOW[spawn.element] ?? "#dbeafe"
                    : family === 15 ? "#8ea6ff" : "#b48ef0";
    const shaftTint = family === 18 ? "#bde9ff" : family === 25 ? tint : "#ffdf8a";
    const ringShape: [number, number, number] = family === 18 ? [0.78, 0.85, 40] : [0.78, 0.92, 40];
    return (
        <group>
            {Array.from({ length: RINGS }, (_, i) => (
                <mesh key={i} ref={(el) => { refs.current[i] = el; }} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
                    <ringGeometry args={ringShape} />
                    <meshBasicMaterial ref={(el) => { mats.current[i] = el; }} color={tint} {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
                </mesh>
            ))}
            {shaftParams.map((p, i) => (
                <Billboard key={`s${i}`} ref={(el) => { shaftRefs.current[i] = el; }} visible={false} lockX lockZ>
                    <mesh>
                        <planeGeometry args={[p.w, p.h]} />
                        <meshBasicMaterial ref={(el) => { shaftMats.current[i] = el; }} color={shaftTint} {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
                    </mesh>
                </Billboard>
            ))}
        </group>
    );
}

function AccentSlash({ spawn, family }: { spawn: KindAccentSpawn; family: 9 | 6 }) {
    const a = useRef<THREE.Mesh>(null);
    const b = useRef<THREE.Mesh>(null);
    const am = useRef<THREE.MeshBasicMaterial>(null);
    const bm = useRef<THREE.MeshBasicMaterial>(null);
    const variant = moveAccentVariant(spawn.moveName);
    const glow = family === 9 ? "#ff5f68" : ELEMENT_GLOW[spawn.element] ?? "#dbeafe";
    const weightScale = (spawn.weight === "heavy" ? 1.22 : spawn.weight === "light" ? 0.9 : 1) * (spawn.superMove ? 1.18 : 1);
    useFrame(() => {
        const t = accentT(spawn);
        const show = t >= 0 && t < 1;
        const grow = 0.7 + Math.min(1, t * 3) * 0.5;
        const fade = t < 0.12 ? t / 0.12 : Math.max(0, (1 - t) / 0.5);
        if (a.current && am.current) {
            a.current.visible = show;
            const travel = family === 6 ? Math.min(1, t * 2.2) * 0.55 : 0;
            a.current.position.set(spawn.x + spawn.dirX * travel, 1.1, spawn.z + spawn.dirZ * travel);
            a.current.scale.setScalar(grow * weightScale);
            a.current.rotation.z = (family === 6 ? 0.32 : 0.58) + (variant - 1.5) * 0.13;
            am.current.opacity = 0.85 * fade;
        }
        if (b.current && bm.current) {
            b.current.visible = show;
            const travel = family === 6 ? Math.min(1, t * 2.2) * -0.35 : 0;
            b.current.position.set(spawn.x + spawn.dirX * travel, 1.05, spawn.z + spawn.dirZ * travel);
            b.current.scale.setScalar(grow * 0.92 * weightScale);
            b.current.rotation.z = (family === 6 ? -1.0 : -0.7) - (variant - 1.5) * 0.1;
            bm.current.opacity = 0.7 * fade;
        }
    });
    return (
        <group>
            <Billboard>
                <mesh ref={a} visible={false}>
                    <planeGeometry args={[family === 6 ? 2.8 : 2.3, family === 6 ? 0.11 : 0.16]} />
                    <meshBasicMaterial ref={am} color={glow} {...ADDITIVE_MATERIAL_PROPS} />
                </mesh>
            </Billboard>
            <Billboard>
                <mesh ref={b} visible={false}>
                    <planeGeometry args={[family === 6 ? 2.5 : 2.1, family === 6 ? 0.09 : 0.13]} />
                    <meshBasicMaterial ref={bm} color={family === 9 ? "#ffc0c3" : "#ffffff"} {...ADDITIVE_MATERIAL_PROPS} />
                </mesh>
            </Billboard>
        </group>
    );
}

function AccentGeneric({ spawn, family }: { spawn: KindAccentSpawn; family: MoveAccentFamily }) {
    const mesh = useRef<THREE.Mesh>(null);
    const mat = useRef<THREE.MeshBasicMaterial>(null);
    const pts = useRef<THREE.Points>(null);
    const ptsMat = useRef<THREE.PointsMaterial>(null);
    const COUNT = 10;
    const geometry = useShowdownPointGeometry(COUNT);
    const dot = useMemo(() => dotTexture(), []);
    const params = useMemo(() => {
        const rand = seededRand((spawn.key + moveAccentVariant(spawn.moveName) * 109) * 71 + 17);
        return Array.from({ length: COUNT }, () => ({ angle: rand() * Math.PI * 2, r: 0.35 + rand() * 0.75, phase: rand() }));
    }, [spawn.key, spawn.moveName]);
    const glow = celestialLionTechniqueTint(spawn.moveName) ?? ELEMENT_GLOW[spawn.element] ?? "#ffe9c0";
    const variant = moveAccentVariant(spawn.moveName);
    const weightScale = (spawn.weight === "heavy" ? 1.18 : spawn.weight === "light" ? 0.88 : 1) * (spawn.superMove ? 1.22 : 1);
    const accent = spawn.moveName === "Celestial Tempest: Lion's Descent" ? glow
        : family === 3 || family === 9 ? "#ff6678"
        : family === 7 ? "#b17cff"
            : family === 8 ? "#ff9a55"
                : family === 10 ? "#ffe86b"
                    : family === 11 ? "#9de7ff"
                        : family === 12 || family === 13 ? "#c084fc"
                            : family === 14 || family === 23 ? "#ffcc66"
                                : family === 15 || family === 16 ? "#a5b4fc"
                                    : family === 20 || family === 21 || family === 26 || family === 27 ? "#8ed8ff"
                                        : family === 22 ? "#bb8cff"
                                            : family === 24 || family === 28 ? "#6ee7a0" : glow;
    useFrame(() => {
        const t = accentT(spawn);
        const show = t >= 0 && t < 1;
        const ease = 1 - (1 - Math.min(1, t)) * (1 - Math.min(1, t));
        if (mesh.current && mat.current) {
            mesh.current.visible = show;
            if (show) {
                if (family === 2) {
                    mesh.current.position.set(spawn.x, 0.09, spawn.z);
                    mesh.current.rotation.set(-Math.PI / 2, 0, 0);
                    const s = 0.6 + ease * 2.6;
                    mesh.current.scale.set(s * weightScale, s * weightScale, s);
                    mat.current.opacity = 0.8 * (1 - ease);
                } else if (family === 4 || family === 5) {
                    // Push drives away from the victim; pull visibly implodes
                    // back toward the attacker instead of reusing the shove.
                    const sign = family === 5 ? -1 : 1;
                    const d = 0.4 + ease * 2.4;
                    mesh.current.position.set(spawn.x + spawn.dirX * d * sign, 0.75, spawn.z + spawn.dirZ * d * sign);
                    mesh.current.rotation.set(0, Math.atan2(spawn.dirX, spawn.dirZ), 0);
                    const sx = family === 5 ? 2.1 - ease * 1.1 : 1 + ease * 1.3;
                    mesh.current.scale.set(sx * weightScale, (0.85 + ease * 0.5) * weightScale, 1);
                    mat.current.opacity = 0.65 * (1 - ease);
                } else if (family === 20 || family === 11 || family === 22) {
                    mesh.current.position.set(spawn.x, 0.85, spawn.z);
                    mesh.current.rotation.set(family === 11 ? t * 0.55 : 0, variant * 0.35 + t * (family === 22 ? -1.2 : 0.12), 0);
                    const open = Math.min(1, t * 2.4);
                    const s = family === 22 ? 1.65 - open * 0.68 : 0.84 + open * (family === 11 ? 0.62 : 0.46);
                    mesh.current.scale.setScalar(s * weightScale);
                    mat.current.opacity = (family === 11 ? 0.58 : family === 22 ? 0.48 : 0.4)
                        * (t < 0.16 ? t / 0.16 : Math.max(0, (1 - t) / 0.6));
                } else if (family === 1) {
                    // The plain strike's shockwave: a fast ring blowing out
                    // horizontally at the victim's chest, gone in a blink.
                    const k = Math.min(1, t * 2.6);
                    const ke = 1 - (1 - k) * (1 - k);
                    mesh.current.position.set(spawn.x, 1.15, spawn.z);
                    mesh.current.rotation.set(-Math.PI / 2, 0, 0);
                    const s = 0.45 + ke * 2.1;
                    mesh.current.scale.set(s * weightScale, s * weightScale, s);
                    mat.current.opacity = 0.75 * (1 - ke);
                } else if (family === 26 || family === 27 || family === 21) {
                    // Slams UP into place, holds flat while the block is live,
                    // then drops. Vertical (not a dome) so it reads as a raised
                    // guard rather than a bubble around the body.
                    const rise = Math.min(1, t * 5.2);
                    const fall = t > 0.72 ? (t - 0.72) / 0.28 : 0;
                    mesh.current.position.set(spawn.x, 0.15 + rise * 1.0 - fall * 0.55, spawn.z);
                    mesh.current.rotation.set(0, Math.atan2(spawn.dirX, spawn.dirZ), 0);
                    const width = family === 26 ? 2.15 : family === 21 ? 1.9 : 1.55;
                    const height = family === 21 ? 1.45 : family === 26 ? 1.2 : 0.95;
                    mesh.current.scale.set(width * weightScale, (0.15 + rise * height) * (1 - fall * 0.7), 1);
                    mat.current.opacity = (family === 27 ? 0.48 : 0.62) * rise * (1 - fall);
                } else if (family === 16) {
                    // The snare CLAMPS: the ring contracts onto the legs and
                    // holds a moment before releasing.
                    const k = Math.min(1, t * 1.9);
                    const ke = 1 - (1 - k) * (1 - k);
                    mesh.current.position.set(spawn.x, 0.42, spawn.z);
                    mesh.current.rotation.set(-Math.PI / 2, 0, 0);
                    const s = 2.2 - ke * 1.45;
                    mesh.current.scale.set(s * weightScale, s * weightScale, s);
                    mat.current.opacity = 0.7 * (t < 0.14 ? t / 0.14 : Math.max(0, (1 - t) / 0.55));
                } else if (family === 12 || family === 14 || family === 13 || family === 15 || family === 23) {
                    const descend = family === 13 || family === 15;
                    const y = family === 23 ? 1.95 : family === 14 || family === 12 ? 1.35 : 2.2 - ease * 1.35;
                    mesh.current.position.set(spawn.x, y, spawn.z);
                    mesh.current.rotation.set(
                        family === 12 ? Math.PI / 2 + t * 1.4 : descend ? -Math.PI / 2 : 0,
                        t * (family === 12 ? 5 : 1.5) + variant * 0.4,
                        (variant - 1.5) * 0.18,
                    );
                    const base = family === 15 ? 1.55 - ease * 0.5 : family === 14 ? 0.65 + ease * 0.35 : 0.85 + Math.sin(Math.PI * t) * 0.35;
                    mesh.current.scale.setScalar(base * weightScale);
                    mat.current.opacity = (family === 23 ? 0.72 : 0.62) * (t < 0.12 ? t / 0.12 : Math.max(0, (1 - t) / 0.5));
                } else if (family === 3 || family === 7 || family === 8 || family === 10 || family === 19 || family === 28) {
                    const travel = family === 19 ? ease * 1.15 : 0;
                    const y = family === 10 ? 1.7 : family === 3 ? 1.0 : 0.18;
                    mesh.current.position.set(spawn.x + spawn.dirX * travel, y, spawn.z + spawn.dirZ * travel);
                    mesh.current.rotation.set(family === 10 || family === 3 ? Math.PI / 2 : -Math.PI / 2, 0, variant * 0.25 + t * (family === 19 ? 2.4 : 0.6));
                    const pulse = 0.72 + Math.sin(Math.PI * Math.min(1, t * 1.4)) * (family === 28 ? 0.4 : 0.7);
                    mesh.current.scale.setScalar(pulse * weightScale);
                    mat.current.opacity = (family === 28 ? 0.38 : 0.64) * (t < 0.16 ? t / 0.16 : Math.max(0, (1 - t) / 0.5));
                } else {
                    mesh.current.visible = false;
                }
            }
        }
        if (pts.current && ptsMat.current) {
            const wantPts = family !== 20 && family !== 21
                && family !== 26 && family !== 27;
            pts.current.visible = show && wantPts && !spawn.reducedMotion;
            if (show && wantPts) {
                const attr = pts.current.geometry.attributes.position as THREE.BufferAttribute;
                const pos = attr.array as Float32Array;
                for (let i = 0; i < params.length; i++) {
                    const p = params[i];
                    if (family === 10 || family === 12 || family === 14 || family === 23) {
                        const spin = family === 12 ? 5.2 : family === 10 ? 3.2 : 1.8;
                        const a = p.angle + t * Math.PI * spin * (variant % 2 ? -1 : 1);
                        pos[i * 3] = spawn.x + Math.cos(a) * (0.55 + p.r * 0.3);
                        pos[i * 3 + 1] = (family === 23 ? 1.45 : 1.85) + Math.sin(t * 8 + p.phase * 6) * (family === 12 ? 0.3 : 0.08);
                        pos[i * 3 + 2] = spawn.z + Math.sin(a) * (0.55 + p.r * 0.3);
                    } else if (family === 3 || family === 7 || family === 8) {
                        const cycle = (t * 1.6 + p.phase) % 1;
                        const inward = family === 3 ? 1 - cycle * 0.7 : 1;
                        pos[i * 3] = spawn.x + Math.cos(p.angle) * p.r * 0.7 * inward;
                        pos[i * 3 + 1] = family === 8 ? 0.15 + cycle * 2.1 : family === 3 ? 0.25 + cycle * 1.5 : Math.max(0.1, 1.5 - cycle * 1.5);
                        pos[i * 3 + 2] = spawn.z + Math.sin(p.angle) * p.r * 0.7 * inward;
                    } else if (family === 1) {
                        // Sparks thrown outward at chest height with the ring.
                        const d = p.r * (0.25 + ease * 2.0);
                        pos[i * 3] = spawn.x + Math.cos(p.angle) * d;
                        pos[i * 3 + 1] = 1.05 + Math.sin(Math.min(1, t * 2) * Math.PI) * 0.45 * p.phase;
                        pos[i * 3 + 2] = spawn.z + Math.sin(p.angle) * d;
                    } else if (family === 16) {
                        // Dust drawn INWARD behind the clamping ring.
                        const d = p.r * (1.9 - ease * 1.4);
                        pos[i * 3] = spawn.x + Math.cos(p.angle) * d;
                        pos[i * 3 + 1] = 0.18 + Math.sin(Math.min(1, t) * Math.PI) * 0.3;
                        pos[i * 3 + 2] = spawn.z + Math.sin(p.angle) * d;
                    } else if (family === 11) {
                        const a = p.angle + variant * 0.35;
                        pos[i * 3] = spawn.x + Math.cos(a) * p.r;
                        pos[i * 3 + 1] = 0.35 + p.phase * 1.8;
                        pos[i * 3 + 2] = spawn.z + Math.sin(a) * p.r;
                    } else if (family === 13 || family === 15) {
                        const a = p.angle + t * (family === 15 ? 1.2 : 2.2);
                        const r = p.r * (family === 15 ? 1.25 - ease * 0.45 : 0.8);
                        pos[i * 3] = spawn.x + Math.cos(a) * r;
                        pos[i * 3 + 1] = 1.9 - ease * (family === 15 ? 1.3 : 1.8) + p.phase * 0.25;
                        pos[i * 3 + 2] = spawn.z + Math.sin(a) * r;
                    } else if (family === 19) {
                        const lag = p.phase * 1.2;
                        pos[i * 3] = spawn.x + spawn.dirX * (ease * 1.5 - lag) + Math.cos(p.angle) * 0.16;
                        pos[i * 3 + 1] = 0.2 + p.phase * 0.7;
                        pos[i * 3 + 2] = spawn.z + spawn.dirZ * (ease * 1.5 - lag) + Math.sin(p.angle) * 0.16;
                    } else if (family === 28) {
                        const a = p.angle + t * 0.8;
                        pos[i * 3] = spawn.x + Math.cos(a) * p.r * 0.65;
                        pos[i * 3 + 1] = 0.15 + ((t * 0.7 + p.phase) % 1) * 1.1;
                        pos[i * 3 + 2] = spawn.z + Math.sin(a) * p.r * 0.65;
                    } else {
                        const d = p.r * (0.3 + ease * 2.2);
                        pos[i * 3] = spawn.x + Math.cos(p.angle) * d;
                        pos[i * 3 + 1] = 0.2 + Math.sin(Math.min(1, t) * Math.PI) * 0.7 * p.phase;
                        pos[i * 3 + 2] = spawn.z + Math.sin(p.angle) * d;
                    }
                }
                attr.needsUpdate = true;
                ptsMat.current.color.set(accent);
                ptsMat.current.opacity = (family === 28 ? 0.48 : 0.78) * (t < 0.15 ? t / 0.15 : Math.max(0, (1 - t) / 0.4));
            }
        }
    });
    return (
        <group>
            <mesh ref={mesh} visible={false}>
                {family === 11
                    ? <octahedronGeometry args={[1.05, 1]} />
                    : family === 20
                    ? <sphereGeometry args={[1.15, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
                    : family === 22
                        ? <sphereGeometry args={[1.15, 18, 12]} />
                        : family === 4 || family === 5 || family === 21 || family === 26 || family === 27
                        ? <planeGeometry args={[2.4, 1.3]} />
                        : family === 12 || family === 23
                            ? <torusGeometry args={[0.82, 0.075, 8, 40]} />
                        : <ringGeometry args={[0.7, 0.95, 40]} />}
                <meshBasicMaterial ref={mat} color={accent} wireframe={family === 11 || family === 22} {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
            </mesh>
            <points ref={pts} geometry={geometry} visible={false}>
                <pointsMaterial ref={ptsMat} map={dot} size={6} {...ADDITIVE_PARTICLE_PROPS} />
            </points>
        </group>
    );
}

function CelestialGaleBurst({ spawn }: { spawn: KindAccentSpawn }) {
    const root = useRef<THREE.Group>(null);
    const ring = useRef<THREE.MeshBasicMaterial>(null);
    const rays = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
    const count = spawn.reducedMotion ? 6 : 10;
    useFrame(({ camera }) => {
        const t = accentT(spawn);
        const visible = t >= 0 && t < 1;
        if (!root.current) return;
        root.current.visible = visible;
        if (!visible) return;
        const rise = 1 - (1 - Math.min(1, t)) ** 2;
        root.current.position.set(spawn.x, 1.35 + rise * .3, spawn.z);
        root.current.quaternion.copy(camera.quaternion);
        root.current.rotateZ(t * 2.2);
        root.current.scale.setScalar((.7 + rise * 1.15) * (spawn.reducedMotion ? .82 : 1));
        const opacity = Math.sin(Math.PI * t);
        if (ring.current) ring.current.opacity = opacity * .82;
        rays.current.forEach((material, index) => {
            if (material) material.opacity = opacity * (index % 3 === 0 ? .75 : .52);
        });
    });
    return <group ref={root} visible={false}>
        <mesh>
            <torusGeometry args={[.36, .045, 6, 48, Math.PI * 1.7]} />
            <meshBasicMaterial ref={ring} color="#d4fff1" {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
        </mesh>
        {Array.from({ length: count }, (_, index) => {
            const angle = index * Math.PI * 2 / count;
            return <mesh key={index} position={[Math.sin(angle) * .58, Math.cos(angle) * .58, 0]} rotation={[0, 0, angle + .55]}>
                <planeGeometry args={[index % 3 === 0 ? .11 : .07, index % 3 === 0 ? .42 : .3]} />
                <meshBasicMaterial ref={material => { rays.current[index] = material; }} color={index % 3 === 0 ? "#e8d9a3" : index % 2 ? "#80e7d3" : "#effff8"} {...ADDITIVE_MATERIAL_PROPS} side={THREE.DoubleSide} />
            </mesh>;
        })}
    </group>;
}

export function KindAccentFx({ spawn }: { spawn: KindAccentSpawn }) {
    const family = moveAccentFamily(spawn.kind);
    if (!family) return null;
    if (spawn.moveName === "Celestial Tempest: Lion's Descent") {
        return <><AccentGeneric spawn={spawn} family={family} /><CelestialGaleBurst spawn={spawn} /></>;
    }
    if (family === 20 || family === 21 || family === 26) return <AccentDefense spawn={spawn} family={family} />;
    if (family === 9 || family === 6) return <AccentSlash spawn={spawn} family={family} />;
    if (family === 17 || family === 18 || family === 24 || family === 25 || family === 13 || family === 15 || family === 29) {
        return <AccentRing spawn={spawn} family={family} />;
    }
    return <AccentGeneric spawn={spawn} family={family} />;
}

/** Shield = curved dome, barrier = interlocking hexagonal wall, protect =
 * orbit of upright ward petals. These used to be three scaled blue rectangles. */
function AccentDefense({ spawn, family }: { spawn: KindAccentSpawn; family: MoveAccentFamily }) {
    const root = useRef<THREE.Group>(null);
    const panels = useRef<Array<THREE.Group | null>>([]);
    const count = family === 20 ? 1 : family === 21 ? 3 : 6;
    // Drawn at one size these cut big pets off; they grow to the target's body
    // (never below the classic size, so small pets look as they did).
    const top = spawn.ward ? spawn.ward.base + spawn.ward.height : 0;
    const wide = Math.max(1, (spawn.ward?.radius ?? 0) / 1.3);
    const tall = Math.max(1, (top - .45) / 1.3);
    const whole = Math.max(wide, top / 1.75);
    useFrame(() => {
        const t = pieceT(spawn), open = spawn.reducedMotion ? 1 : Math.min(1, Math.max(0, t) * 5);
        if (!root.current) return;
        root.current.visible = t >= 0 && t < 1;
        const fade = Math.max(0, Math.min(1, t * 8, (1 - t) * 4));
        panels.current.forEach((panel, i) => {
            if (!panel) return;
            const angle = i * Math.PI / 3 + Math.atan2(spawn.dirX, spawn.dirZ);
            panel.position.set(family === 26 ? Math.sin(angle) * 1.15 * wide : family === 21 ? (i - 1) * .95 * whole : 0,
                family === 20 ? .45 : family === 21 ? (1.05 + (i === 1 ? .38 : 0)) * whole : .85 * Math.max(1, top / 1.75),
                family === 26 ? Math.cos(angle) * 1.15 * wide : 0);
            panel.rotation.set(family === 20 ? 0 : .1, family === 26 ? angle : Math.atan2(spawn.dirX, spawn.dirZ) + (i - 1) * .35, 0);
            const s = .7 + open * .3;
            if (family === 20) panel.scale.set(s * wide, s * tall, s * wide);
            else panel.scale.setScalar(s * (family === 21 ? whole : Math.max(1, top / 1.75)));
            panel.traverse(object => { if (object instanceof THREE.Mesh) (object.material as THREE.MeshBasicMaterial).opacity = fade * (object.userData.outline ? .65 : .13); });
        });
    });
    return <group ref={root} position={[spawn.x, 0, spawn.z]}>
        {Array.from({ length: count }, (_, i) => <group key={i} ref={node => { panels.current[i] = node; }}>
            <mesh>
                {family === 20 ? <sphereGeometry args={[1.3, 24, 12, 0, Math.PI * 2, 0, Math.PI * .57]} /> : <circleGeometry args={[family === 26 ? .63 : .72, 6]} />}
                <meshBasicMaterial color={celestialLionTechniqueTint(spawn.moveName) ?? ELEMENT_GLOW[spawn.element] ?? "#8ed8ff"} {...TRANSPARENT_MATERIAL_PROPS} side={THREE.DoubleSide} />
            </mesh>
            <mesh userData={{ outline: true }}>
                {family === 20 ? <sphereGeometry args={[1.32, 12, 6, 0, Math.PI * 2, 0, Math.PI * .57]} /> : <ringGeometry args={[family === 26 ? .57 : .66, family === 26 ? .63 : .72, 6]} />}
                <meshBasicMaterial color="#c5eeff" wireframe={family === 20} {...TRANSPARENT_MATERIAL_PROPS} side={THREE.DoubleSide} />
            </mesh>
        </group>)}
    </group>;
}

// ─── Casting glyph — the anime tell under a channeling caster ────────────────

/** Runic circle: concentric rings, radial ticks, arc dashes — drawn once. */
function glyphTexture(): THREE.CanvasTexture {
    return canvasTexture("cast-glyph", 256, 256, (ctx, w, h) => {
        const cx = w / 2, cy = h / 2;
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy, 116, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, 74, 0, Math.PI * 2); ctx.stroke();
        // Radial ticks between the rings.
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            ctx.lineWidth = i % 3 === 0 ? 3 : 1.4;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * 80, cy + Math.sin(a) * 80);
            ctx.lineTo(cx + Math.cos(a) * (i % 3 === 0 ? 108 : 96), cy + Math.sin(a) * (i % 3 === 0 ? 108 : 96));
            ctx.stroke();
        }
        // Inner arc dashes.
        ctx.lineWidth = 5;
        for (let i = 0; i < 4; i++) {
            const a0 = (i / 4) * Math.PI * 2 + 0.25;
            ctx.beginPath(); ctx.arc(cx, cy, 56, a0, a0 + 0.9); ctx.stroke();
        }
        // Cardinal triangles on the outer ring.
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            const tx = cx + Math.cos(a) * 116, ty = cy + Math.sin(a) * 116;
            ctx.beginPath();
            ctx.moveTo(tx + Math.cos(a) * 10, ty + Math.sin(a) * 10);
            ctx.lineTo(tx + Math.cos(a + 2.3) * 8, ty + Math.sin(a + 2.3) * 8);
            ctx.lineTo(tx + Math.cos(a - 2.3) * 8, ty + Math.sin(a - 2.3) * 8);
            ctx.closePath();
            ctx.fillStyle = "rgba(255,255,255,0.9)";
            ctx.fill();
        }
    });
}

/** Element-tinted rotating casting circle under the caster while a ranged
 *  move channels (beat start → strike). Reads the beat each frame like
 *  BeatDrivenVfx; rotation keys off the beat clock so replays match. */
export function CastGlyphFx({ beatRef, posRef, reduced = false }: {
    beatRef: React.MutableRefObject<VfxBeat>;
    posRef: React.MutableRefObject<ReadonlyMap<string, readonly [number, number, number]>>;
    reduced?: boolean;
}) {
    const inner = useRef<THREE.Mesh>(null);
    const outer = useRef<THREE.Mesh>(null);
    const innerMat = useRef<THREE.MeshBasicMaterial>(null);
    const outerMat = useRef<THREE.MeshBasicMaterial>(null);
    const tex = useMemo(() => glyphTexture(), []);
    useFrame(() => {
        const beat = beatRef.current;
        const ev = beat.event?.t === "action" ? beat.event : null;
        const active = !!ev && ev.t === "action" && ev.delivery === "ranged"
            && ev.moveKind !== "guard" && ev.moveKind !== "rest" && !!ev.actorId;
        let frac = 0;
        let pos: readonly [number, number, number] | undefined;
        if (active) {
            frac = showdownBeatProgress(beat, performance.now());
            pos = posRef.current.get(ev!.actorId!);
        }
        const env = active && ev ? showdownChargeEnvelope(frac, showdownAttackRhythm({ weight: ev.weight, superMove: ev.super, delivery: ev.delivery })) : 0;
        const show = active && !!pos && env > 0;
        const scale = (ev?.super ? 2.9 : 2.05) * (0.85 + Math.min(1, frac * 2) * 0.15);
        const tint = celestialLionTechniqueTint(ev?.moveName ?? "") ?? ELEMENT_GLOW[ev?.element ?? ""] ?? "#ffe9c0";
        if (inner.current && innerMat.current) {
            inner.current.visible = show;
            if (show && pos) {
                inner.current.position.set(pos[0], 0.1, pos[2]);
                inner.current.rotation.z = reduced ? 0 : frac * Math.PI * 1.2;
                inner.current.scale.set(scale, scale, scale);
                innerMat.current.opacity = 0.58 * env;
                innerMat.current.color.set(tint);
            }
        }
        if (outer.current && outerMat.current) {
            outer.current.visible = show && !reduced && !!ev?.super;
            if (show && pos) {
                outer.current.position.set(pos[0], 0.12, pos[2]);
                outer.current.rotation.z = -frac * Math.PI * 1.6;
                const s = scale * 1.28;
                outer.current.scale.set(s, s, s);
                outerMat.current.opacity = 0.4 * env;
                outerMat.current.color.set(tint);
            }
        }
    });
    return (
        <group>
            <mesh ref={inner} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
                <planeGeometry args={[1, 1]} />
                <meshBasicMaterial ref={innerMat} map={tex} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            <mesh ref={outer} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
                <planeGeometry args={[1, 1]} />
                <meshBasicMaterial ref={outerMat} map={tex} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
        </group>
    );
}

// ─── Charge orb — the Gardevoir moment ───────────────────────────────────────
// During a ranged channel the caster HOLDS its power: a glowing element orb
// with two counter-rotating rings and orbiting sparkles at chest height,
// swelling toward the release. (The floor glyph spins below; the stage lights
// dim around it — three layers of the same reference frame.)

export function ChargeOrbFx({ beatRef, posRef, onSun, quality, reduced = false }: {
    beatRef: React.MutableRefObject<VfxBeat>;
    posRef: React.MutableRefObject<ReadonlyMap<string, readonly [number, number, number]>>;
    quality: PetVisualQualityConfig;
    reduced?: boolean;
    /** Hands the orb's core mesh up as the god-ray sun. */
    onSun?: (mesh: THREE.Mesh | null) => void;
}) {
    const sunMesh = useRef<THREE.Mesh | null>(null);
    const core = useRef<THREE.Mesh>(null);
    const coreMat = useRef<THREE.MeshBasicMaterial>(null);
    const glowRef = useRef<THREE.Mesh>(null);
    const glowMat = useRef<THREE.MeshBasicMaterial>(null);
    const ringA = useRef<THREE.Mesh>(null);
    const ringB = useRef<THREE.Mesh>(null);
    const ringAMat = useRef<THREE.MeshBasicMaterial>(null);
    const ringBMat = useRef<THREE.MeshBasicMaterial>(null);
    const pts = useRef<THREE.Points>(null);
    const ptsMat = useRef<THREE.PointsMaterial>(null);
    const COUNT = 14;
    const geometry = useShowdownPointGeometry(COUNT);
    const dot = useMemo(() => dotTexture(), []);
    const params = useMemo(() => {
        const rand = seededRand(97);
        return Array.from({ length: COUNT }, () => ({ angle: rand() * Math.PI * 2, tilt: (rand() - 0.5) * 1.6, r: 0.55 + rand() * 0.5, speed: 0.6 + rand() * 0.9 }));
    }, []);
    useFrame(({ camera }) => {
        const beat = beatRef.current;
        const ev = beat.event?.t === "action" ? beat.event : null;
        const active = !!ev && ev.t === "action" && ev.delivery === "ranged"
            && ev.moveKind !== "guard" && ev.moveKind !== "rest" && !!ev.actorId;
        let frac = 0;
        let pos: readonly [number, number, number] | undefined;
        if (active) {
            frac = showdownBeatProgress(beat, performance.now());
            pos = posRef.current.get(ev!.actorId!);
        }
        const env = active && ev ? showdownChargeEnvelope(frac, showdownAttackRhythm({ weight: ev.weight, superMove: ev.super, delivery: ev.delivery })) : 0;
        const show = active && !!pos && env > 0;
        // The orb SWELLS toward the release.
        const charge = env;
        const base = (ev?.super ? 0.34 : 0.22) * (0.55 + charge * 0.75);
        const tint = celestialLionTechniqueTint(ev?.moveName ?? "") ?? ELEMENT_GLOW[ev?.element ?? ""] ?? "#ffe9c0";
        const y = 1.25;
        const set = (m: THREE.Mesh | null, mm: THREE.MeshBasicMaterial | null, s: number, o: number) => {
            if (!m || !mm) return;
            m.visible = show;
            if (show && pos) {
                m.position.set(pos[0], y, pos[2]);
                m.scale.setScalar(s);
                mm.opacity = o * env;
                mm.color.set(tint);
            }
        };
        const pulse = reduced ? 1 : 1 + Math.sin(frac * 26) * 0.04 * charge;
        set(core.current, coreMat.current, base * pulse, 0.95);
        set(glowRef.current, glowMat.current, base * 4.0 * pulse, 0.48);
        glowRef.current?.quaternion.copy(camera.quaternion);
        // The god-ray sun rides the orb's core: real size while channeling so
        // rays stream through the dimmed arena, ~zero otherwise (a zero-scale
        // sun emits nothing and the pass idles).
        if (sunMesh.current) {
            if (show && pos) {
                sunMesh.current.position.set(pos[0], y, pos[2]);
                sunMesh.current.scale.setScalar(base * 0.7 * pulse);
                (sunMesh.current.material as THREE.MeshBasicMaterial).color.set(tint);
            } else {
                sunMesh.current.scale.setScalar(0.0001);
            }
        }
        if (ringA.current && ringAMat.current) {
            set(ringA.current, ringAMat.current, base * 3.4, 0.75);
            ringA.current.rotation.set(0.5, frac * Math.PI * 3.2, 0.2);
            ringA.current.visible = show && !reduced;
        }
        if (ringB.current && ringBMat.current) {
            set(ringB.current, ringBMat.current, base * 4.3, 0.5);
            ringB.current.rotation.set(-0.4, -frac * Math.PI * 2.3, 0.5);
            ringB.current.visible = show && !reduced && !!ev?.super;
        }
        if (pts.current && ptsMat.current) {
            pts.current.visible = show && !reduced;
            if (show && pos) {
                const attr = pts.current.geometry.attributes.position as THREE.BufferAttribute;
                const arr = attr.array as Float32Array;
                for (let i = 0; i < params.length; i++) {
                    const p = params[i];
                    // Sparkles SPIRAL IN as the charge builds.
                    const a = p.angle + frac * Math.PI * 4 * p.speed;
                    const r = p.r * (1.35 - charge * 0.75) * (base / 0.22);
                    arr[i * 3] = pos[0] + Math.cos(a) * r;
                    arr[i * 3 + 1] = y + Math.sin(a * 0.7 + p.tilt) * r * 0.55;
                    arr[i * 3 + 2] = pos[2] + Math.sin(a) * r;
                }
                attr.needsUpdate = true;
                pts.current.geometry.setDrawRange(0, Math.min(COUNT, quality.impactSparks + 2));
                ptsMat.current.color.set(tint);
                ptsMat.current.opacity = 0.9 * env;
            }
        }
    });
    return (
        <group>
            {/* The god-ray sun: a small solid core the post pass streams rays
                from. Scaled to ~0 outside channels. */}
            <mesh ref={(el) => { sunMesh.current = el; onSun?.(el); }} scale={0.0001}>
                <sphereGeometry args={[0.22, 14, 10]} />
                <meshBasicMaterial color="#ffffff" toneMapped={false} />
            </mesh>
            <mesh ref={core} visible={false}>
                <sphereGeometry args={[1, 18, 14]} />
                <meshBasicMaterial ref={coreMat} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            <mesh ref={glowRef} visible={false}>
                <planeGeometry args={[1, 1]} />
                <meshBasicMaterial ref={glowMat} map={dot} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            <mesh ref={ringA} visible={false}>
                <torusGeometry args={[1, 0.035, 8, 48]} />
                <meshBasicMaterial ref={ringAMat} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            <mesh ref={ringB} visible={false}>
                <torusGeometry args={[1, 0.022, 8, 48]} />
                <meshBasicMaterial ref={ringBMat} {...ADDITIVE_MATERIAL_PROPS} />
            </mesh>
            <points ref={pts} geometry={geometry} visible={false}>
                <pointsMaterial ref={ptsMat} map={dot} size={5} {...ADDITIVE_PARTICLE_PROPS} />
            </points>
        </group>
    );
}

// ─── Impact streak-through — the hit crosses the FRAME ───────────────────────
// Champions impacts throw long thin element streaks that slice past the victim
// across the whole shot (the Ursaluna fire hit). Five long quads radiating
// from the contact point at seeded angles, plus a filled ground glow disc.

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
            len: 5 + rand() * (spawn.heavy ? 7 : 4),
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
            // The streak SHOOTS outward through the frame from the contact.
            const d = 0.5 + ease * p.len * 0.55;
            m.position.set(
                spawn.x + Math.cos(p.yaw) * d,
                1.15 + Math.sin(p.pitch) * d * 0.5,
                spawn.z + Math.sin(p.yaw) * d,
            );
            m.rotation.set(0, -p.yaw + Math.PI / 2, p.pitch * 0.8);
            m.scale.set(0.6 + ease * p.len, 1, 1);
            mm.opacity = 0.9 * (1 - ease);
        });
        if (disc.current && discMat.current) {
            const show = t >= 0 && t < 0.6;
            disc.current.visible = show;
            if (show) {
                const ease = 1 - (1 - t / 0.6) * (1 - t / 0.6);
                disc.current.position.set(spawn.x, 0.08, spawn.z);
                const s = 1 + ease * (spawn.heavy ? 2.6 : 1.6);
                disc.current.scale.set(s, s, s);
                discMat.current.opacity = 0.55 * (1 - ease);
            }
        }
    });
    return (
        <group>
            {params.map((p, i) => (
                <mesh key={i} ref={(el) => { refs.current[i] = el; }} visible={false}>
                    <planeGeometry args={[1, p.w]} />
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
    const refs = useRef<Array<THREE.Mesh | null>>([]);
    const COUNT = Math.max(1, Math.min(spawn.heavy ? 7 : 5, budget));
    const params = useMemo(() => {
        const rand = seededRand(spawn.key * 101 + 41);
        return Array.from({ length: COUNT }, () => ({
            angle: rand() * Math.PI * 2,
            v: 1.6 + rand() * 2.6,
            up: 2.2 + rand() * 2.4,
            size: 0.09 + rand() * 0.15,
            spinX: (rand() - 0.5) * 9,
            spinZ: (rand() - 0.5) * 9,
            shade: 0.75 + rand() * 0.4,
        }));
    }, [spawn.key, COUNT]);
    useFrame(() => {
        const t = pieceT(spawn);
        params.forEach((p, i) => {
            const m = refs.current[i];
            if (!m) return;
            if (t < 0 || t >= 1) { m.visible = false; return; }
            m.visible = true;
            const k = Math.min(1, t * 1.15);
            const d = p.v * k;
            const y = Math.max(p.size * 0.5, 0.35 + p.up * k - 5.8 * k * k);
            m.position.set(spawn.x + Math.cos(p.angle) * d, y, spawn.z + Math.sin(p.angle) * d);
            m.rotation.set(p.spinX * k, p.angle, p.spinZ * k);
            const mat = m.material as THREE.MeshStandardMaterial;
            mat.opacity = t > 0.75 ? (1 - t) / 0.25 : 1;
        });
    });
    return (
        <group>
            {params.map((p, i) => (
                <mesh key={i} ref={(el) => { refs.current[i] = el; }} visible={false} castShadow>
                    <dodecahedronGeometry args={[p.size, 0]} />
                    <meshStandardMaterial color={new THREE.Color(0.32 * p.shade, 0.27 * p.shade, 0.21 * p.shade)} roughness={0.95} flatShading transparent opacity={1} />
                </mesh>
            ))}
        </group>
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
}

const SCAR_RIM: Record<string, string> = {
    Fire: "rgba(255,120,50,0.5)",
    Water: "rgba(120,200,255,0.42)",
    Wind: "rgba(160,240,200,0.4)",
    Earth: "rgba(220,170,100,0.48)",
    Lightning: "rgba(190,210,255,0.5)",
};

/** Ragged dark blotch with a faint element-colored rim — drawn once per
 *  element and cached. */
function scarTexture(element: string): THREE.CanvasTexture {
    return canvasTexture(`scar-${element}`, 128, 128, (ctx, w, h) => {
        const rand = seededRand(element.length * 97 + 13);
        const cx = w / 2, cy = h / 2;
        // Ragged char blotch: many overlapping dark arcs of varying radius.
        for (let i = 0; i < 46; i++) {
            const a = rand() * Math.PI * 2;
            const d = rand() * rand() * w * 0.3;
            const r = 6 + rand() * 20;
            ctx.fillStyle = `rgba(16,11,9,${0.1 + rand() * 0.16})`;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2);
            ctx.fill();
        }
        // Radial cracks.
        ctx.strokeStyle = "rgba(10,7,6,0.5)";
        for (let i = 0; i < 7; i++) {
            const a = rand() * Math.PI * 2;
            ctx.lineWidth = 1 + rand() * 1.6;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
            ctx.lineTo(cx + Math.cos(a + (rand() - 0.5) * 0.5) * (26 + rand() * 30), cy + Math.sin(a + (rand() - 0.5) * 0.5) * (26 + rand() * 30));
            ctx.stroke();
        }
        // Element rim glow.
        const rim = ctx.createRadialGradient(cx, cy, w * 0.16, cx, cy, w * 0.42);
        rim.addColorStop(0, "rgba(0,0,0,0)");
        rim.addColorStop(0.75, SCAR_RIM[element] ?? "rgba(255,255,255,0.3)");
        rim.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = rim;
        ctx.beginPath();
        ctx.arc(cx, cy, w * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
    });
}

function ScarDecal({ scar }: { scar: BattleScar }) {
    const mesh = useRef<THREE.Mesh>(null);
    const mat = useRef<THREE.MeshBasicMaterial>(null);
    const tex = useMemo(() => scarTexture(scar.element), [scar.element]);
    const rand = useMemo(() => seededRand(scar.key * 61 + 3), [scar.key]);
    const spin = useMemo(() => rand() * Math.PI * 2, [rand]);
    const size = useMemo(() => 2.2 + rand() * 1.4, [rand]);
    useFrame(() => {
        if (!mesh.current || !mat.current) return;
        const age = (performance.now() - scar.bornAt) / 1000;
        // Fade in with the strike, hold, then bleach out over ~100s.
        const env = age < 0.4 ? age / 0.4 : Math.max(0, 1 - (age - 0.4) / 100);
        mesh.current.visible = env > 0.01;
        mat.current.opacity = 0.46 * env;
    });
    return (
        <mesh ref={mesh} rotation={[-Math.PI / 2, 0, spin]} position={[scar.x, 0.045, scar.z]} visible={false}>
            <planeGeometry args={[size, size]} />
            <meshBasicMaterial ref={mat} map={tex} {...TRANSPARENT_MATERIAL_PROPS} />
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
