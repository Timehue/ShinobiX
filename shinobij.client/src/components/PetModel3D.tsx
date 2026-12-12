import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { petBakedSupportOwnsBody, petHasBakedRigMotion, type PetCharacterMotionBank } from '../lib/pet-baked-support';
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { petVictoryArcHeight, type PetCombatModelConfig } from "../lib/pet-3d-models";
import { petVisualQuality, type PetVisualQualityConfig } from "../lib/pet-visual-quality";
import { PetIdentityEffects3D } from "./PetIdentityEffects3D";
import { usePetRecallController } from './PetSceneRecall';
import { bindPetAtlasTexture, copyPetAtlasSampling, lockPetAtlas } from "../lib/pet-atlas-material";
import { readPetGlbAtlas } from "../lib/pet-glb-atlas";
import { advanceCombatBodyYaw, attackClipWindow, motionOwnsLocomotion, petDeathChoreography, petLocomotionUsesGallop, resolveCombatBodyFacing, resolveCombatBodyYaw } from "../lib/pet-combat-performance";
import { petHeroBodyPose, type PetHeroMoveStyle } from "../lib/pet-hero-moves";
import { stablePetModelPresentationBounds } from "../lib/pet-model-bounds";
import type { PetModelSurfaceTreatment } from "../lib/pet-model-surface";
import type { PetSignaturePerformance } from "../lib/pet-signature-performance";
import { advancePetAnimationMixer, createPetAnimationEpoch, petAnimationBlend, preparePetAnimationPhase, retirePetAnimationMixer, synchronizePetAnimationEpoch, synchronizePetLocomotionPhase, transitionPetAnimation } from "../lib/pet-animation-lifecycle";
import { createPetCombatRigMotion } from "../lib/pet-combat-rig-motion";
import { INDIVIDUAL_PET_ANIMATION_MODEL_IDS } from "../lib/pet-proper-animation-assets";
import { disposePetModelResources } from "../lib/pet-model-resources";
import { petModelGroundY } from '../lib/pet-model-ground-contact';
import { petTechniquePose, petTechniqueStyle, petTechniqueTake, type PetTechniqueStyle } from '../lib/pet-technique-pose';

export type PetModelMotion =
    | "idle"
    | "run"
    | "dash"
    | "windup"
    | "strike"
    | "recover"
    | "stagger"
    | "dodge"
    | "guard"
    | "rest"
    | "dead";

export type PetModelFrame = {
    motion: PetModelMotion;
    moving: boolean;
    speed: number;
    moveX: number;
    moveZ: number;
    faceX: number;
    faceZ: number;
    /** Keep the model's corrected visible-forward axis on faceX/faceZ even while
     * locomotion is active. Duel fighters use this to circle without turning
     * their backs on one another; open-arena actors may still face travel. */
    lockTargetFacing?: boolean;
    /** Freeze the actual rendered yaw during KO/stagger. This is stronger than
     * holding the desired vector: it also stops a turn already in flight. */
    freezeFacing?: boolean;
    /** Optional presentation-owned angular policy. Beastbound Warfront supplies both
     * values so an rAF hitch cannot become a one-frame 180-degree flip. */
    turnRate?: number;
    maxTurnPerFrame?: number;
    hit: number;
    /** Damage-aware reaction weight. Coliseum supplies roughly 0.48–1.25;
     * other callers may omit it and receive the restrained default. */
    impactPower?: number;
    casting: boolean;
    desperate: boolean;
    statuses: readonly string[];
    victorious?: boolean;
    /** Named-move body language. The combat state still owns timing; this only
     * selects species-specific posing inside that state. */
    moveStyle?: PetHeroMoveStyle;
    moveName?: string;
    /** The engine's move kind (damage, debuff, heal...). It picks the body
     * language of the move ahead of its name. */
    moveKind?: string;
    /** Attack-take pacing multiplier for windup/strike/recover playback —
     * jabs snap (>1), heavies grind (<1), signatures crawl majestically
     * through their long beat. Omit for the neutral authored pacing. */
    attackPace?: number;
    /** Stable 0..2 take chosen from pet identity. Species pose remains the
     * foundation; this changes cadence and silhouette accents so two members
     * of the same family do not perform as clones. */
    performanceVariant?: 0 | 1 | 2;
    /** Full species identity direction. Unlike performanceVariant's three
     * alternate takes, this is unique to the pet and also drives its asset
     * cadence, balance, entrance, celebration and signature VFX. */
    signature?: PetSignaturePerformance;
    /** 0..1 opening entrance phrase, supplied after the VS card clears. */
    entranceProgress?: number;
    /** Optional presentation time in seconds. Coliseum combat supplies its
     * slowed/hit-stopped clock so skeletal clips cannot outrun the fight. */
    timeline?: number;
    /** The host enters strike on its resolved impact, so cue extension and
     * full blend weight immediately before the contact clock freezes. */
    contactPose?: boolean;
    /** Normalized progress inside the host's current attack phase. */
    attackPhaseProgress?: number;
};

// eslint-disable-next-line react-refresh/only-export-components -- shared immutable frame seed used by both Coliseum renderers.
export const DEFAULT_PET_MODEL_FRAME: PetModelFrame = {
    motion: "idle",
    moving: false,
    speed: 0,
    moveX: 1,
    moveZ: 0,
    faceX: 1,
    faceZ: 0,
    lockTargetFacing: false,
    freezeFacing: false,
    turnRate: undefined,
    maxTurnPerFrame: undefined,
    hit: 0,
    impactPower: 0.55,
    casting: false,
    desperate: false,
    statuses: [],
    victorious: false,
    moveStyle: "generic",
    moveName: undefined,
    moveKind: undefined,
    performanceVariant: 0,
    signature: undefined,
    entranceProgress: undefined,
    timeline: undefined,
};

type DeformUniforms = {
    lean: { value: number };
    stride: { value: number };
    twist: { value: number };
    time: { value: number };
    minY: { value: number };
    invH: { value: number };
    lowTint: { value: THREE.Color };
    highTint: { value: THREE.Color };
    tintStrength: { value: number };
    tintBlend: { value: number };
    clipLow: { value: number };
    floorCut: { value: number };
    floorOutline: { value: number };
    swim: { value: number };
    silhouetteInk: { value: number };
    impactGlow: { value: number };
};

export type PetModelSilhouette = "inverted-hull" | "surface-ink";

type PreparedModel = {
    surface: THREE.Group;
    outline: THREE.Group | null;
    offset: [number, number, number];
    scale: number;
    materials: THREE.Material[];
    uniforms: DeformUniforms[];
    clips: readonly THREE.AnimationClip[];
    clipsByName: ReadonlyMap<string, THREE.AnimationClip>;
    authoredCombatRig: boolean;
    quadrupedRig: boolean;
    /** Torso landmarks that lay a KO'd body on its flank (see petKoSpine).
     * Null when the rig has no torso-weighted (pelvis/spine/chest) surface. */
    spine: PetKoSpine | null;
};

const ELEMENT_LIGHT: Record<string, string> = {
    Fire: "#ff6a2c",
    Water: "#38bdf8",
    Wind: "#5eead4",
    Lightning: "#fde047",
    Earth: "#d6a76a",
    Shadow: "#a855f7",   // hollow/void creatures (Warfront hollow-spawn, Shadow-nature pets)
};

const ELEMENT_SURFACE: Record<string, { low: string; high: string; strength: number }> = {
    Fire: { low: "#651a35", high: "#ff8a45", strength: 0.44 },
    Water: { low: "#0a526a", high: "#c8f5f4", strength: 0.5 },
    Wind: { low: "#397c70", high: "#d0fff2", strength: 0.38 },
    Lightning: { low: "#675516", high: "#fff1a8", strength: 0.4 },
    Earth: { low: "#9a7950", high: "#d6ad79", strength: 0.65 },
    Shadow: { low: "#1b1030", high: "#a855f7", strength: 0.62 },   // hollow-gate void scheme
};

let combatToonGradient: THREE.DataTexture | null = null;
function toonGradient(): THREE.DataTexture {
    if (combatToonGradient) return combatToonGradient;
    // Four hard lighting steps: ink shadow, local colour, lit colour, highlight.
    const data = new Uint8Array([48, 112, 184, 255]);
    const texture = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    texture.minFilter = THREE.NearestFilter;
    texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    combatToonGradient = texture;
    return texture;
}

function cloneAsCombatToon(source: THREE.Material): THREE.Material {
    const pbr = source as THREE.MeshStandardMaterial;
    if (!pbr.isMeshStandardMaterial) return source.clone();
    const toon = new THREE.MeshToonMaterial({
        name: source.name,
        color: pbr.color.clone(),
        map: pbr.map,
        gradientMap: toonGradient(),
        normalMap: pbr.normalMap,
        normalScale: pbr.normalScale?.clone(),
        bumpMap: pbr.bumpMap,
        bumpScale: pbr.bumpScale,
        displacementMap: pbr.displacementMap,
        displacementScale: pbr.displacementScale,
        displacementBias: pbr.displacementBias,
        emissive: pbr.emissive?.clone?.() ?? new THREE.Color("#000000"),
        emissiveMap: pbr.emissiveMap,
        transparent: pbr.transparent,
        opacity: pbr.opacity,
        alphaTest: pbr.alphaTest,
        side: pbr.side,
        vertexColors: pbr.vertexColors,
    });
    toon.name = source.name;
    return toon;
}

/** One-texture, one-pass Warfront surface.  It keeps the authored atlas and
 * full skinned geometry, but replaces the multi-light PBR fragment path with a
 * fixed view-space anime key.  Team rings and event VFX still own combat color,
 * so this surface remains deterministic across crowded eight-rig frames. */
function cloneAsWarfrontSurface(source: THREE.Material): THREE.Material {
    const lit = source as THREE.MeshStandardMaterial & { isMeshToonMaterial?: boolean };
    if (!lit.isMeshStandardMaterial && !lit.isMeshToonMaterial) return source.clone();
    const basic = new THREE.MeshBasicMaterial({
        name: source.name,
        color: lit.color?.clone?.() ?? new THREE.Color("#ffffff"),
        map: lit.map,
        alphaMap: lit.alphaMap,
        aoMap: lit.aoMap,
        aoMapIntensity: lit.aoMapIntensity,
        lightMap: lit.lightMap,
        lightMapIntensity: lit.lightMapIntensity,
        transparent: lit.transparent,
        opacity: lit.opacity,
        alphaTest: lit.alphaTest,
        side: lit.side,
        vertexColors: lit.vertexColors,
        depthTest: lit.depthTest,
        depthWrite: lit.depthWrite,
        fog: true,
        toneMapped: true,
    });
    basic.name = source.name;
    return basic;
}

function smoothAngle(from: number, to: number, amount: number): number {
    let delta = (to - from + Math.PI) % (Math.PI * 2) - Math.PI;
    if (delta < -Math.PI) delta += Math.PI * 2;
    return from + delta * amount;
}

function patchDeformation(material: THREE.Material, minY: number, height: number, uniforms: DeformUniforms[], clipLow = 0, floorCut = 0, floorOutline = false, silhouetteInk = 1, preserveAtlasContrast = false) {
    const pbrSurface = (material as THREE.MeshStandardMaterial).isMeshStandardMaterial === true;
    const toonSurface = (material as THREE.MeshToonMaterial).isMeshToonMaterial === true;
    const basicSurface = (material as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
    const animeSurface = pbrSurface || toonSurface || basicSurface;
    const bank: DeformUniforms = {
        lean: { value: 0 },
        stride: { value: 0 },
        twist: { value: 0 },
        time: { value: 0 },
        minY: { value: minY },
        invH: { value: 1 / Math.max(0.001, height) },
        lowTint: { value: new THREE.Color("#ffffff") },
        highTint: { value: new THREE.Color("#ffffff") },
        tintStrength: { value: 0 },
        tintBlend: { value: 0 },
        clipLow: { value: clipLow },
        floorCut: { value: floorCut },
        floorOutline: { value: floorOutline ? 1 : 0 },
        swim: { value: 0 },
        silhouetteInk: { value: silhouetteInk },
        impactGlow: { value: 0 },
    };
    uniforms.push(bank);
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uPetLean = bank.lean;
        shader.uniforms.uPetStride = bank.stride;
        shader.uniforms.uPetTwist = bank.twist;
        shader.uniforms.uPetTime = bank.time;
        shader.uniforms.uPetMinY = bank.minY;
        shader.uniforms.uPetInvH = bank.invH;
        shader.uniforms.uPetLowTint = bank.lowTint;
        shader.uniforms.uPetHighTint = bank.highTint;
        shader.uniforms.uPetTintStrength = bank.tintStrength;
        shader.uniforms.uPetTintBlend = bank.tintBlend;
        shader.uniforms.uPetClipLow = bank.clipLow;
        shader.uniforms.uPetFloorCut = bank.floorCut;
        shader.uniforms.uPetFloorOutline = bank.floorOutline;
        shader.uniforms.uPetSwim = bank.swim;
        shader.uniforms.uPetSilhouetteInk = bank.silhouetteInk;
        shader.uniforms.uPetImpactGlow = bank.impactGlow;
        shader.vertexShader = shader.vertexShader
            .replace(
                "#include <common>",
                "uniform float uPetLean,uPetStride,uPetTwist,uPetSwim,uPetTime,uPetMinY,uPetInvH;\nvarying float vPetHeight;\nvarying vec3 vPetSurfaceNormal;\n#include <common>",
            )
            .replace(
                "#include <defaultnormal_vertex>",
                "#include <defaultnormal_vertex>\nvPetSurfaceNormal=normalize(transformedNormal);",
            )
            .replace(
                "#include <begin_vertex>",
                "#include <begin_vertex>\n#if !defined(USE_SKINNING)\nvPetSurfaceNormal=normalize(normalMatrix*normal);\n#endif\nfloat petH=clamp((position.y-uPetMinY)*uPetInvH,0.0,1.0);\nvPetHeight=petH;\ntransformed.z += uPetLean*petH*petH;\ntransformed.x += sin(petH*4.5-uPetTime*7.0)*uPetTwist*petH;\nfloat petTail=smoothstep(0.14,0.88,-position.y);\ntransformed.x += sin(uPetTime*6.2+position.y*7.2)*uPetSwim*petTail;\ntransformed.z += sin(uPetTime*5.1+position.y*5.6)*uPetSwim*petTail*0.22;\ntransformed.y += sin(position.x*2.2+uPetTime*10.0)*uPetStride*(1.0-petH)*0.35;",
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                "uniform vec3 uPetLowTint,uPetHighTint;\nuniform float uPetTintStrength,uPetTintBlend,uPetClipLow,uPetFloorCut,uPetFloorOutline,uPetSilhouetteInk,uPetImpactGlow;\nvarying float vPetHeight;\nvarying vec3 vPetSurfaceNormal;\n#include <common>",
            )
            .replace(
                "#include <color_fragment>",
                "#include <color_fragment>\nif(vPetHeight<uPetClipLow) discard;\nif(uPetFloorCut>0.0&&vPetHeight<uPetFloorCut&&(uPetFloorOutline>0.5||min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b)>0.58)) discard;\nvec3 petSurfaceTint=mix(uPetLowTint,uPetHighTint,smoothstep(0.08,0.92,vPetHeight));\nvec3 petMultiplied=diffuseColor.rgb*petSurfaceTint;\nfloat petBaseLuma=max(0.08,dot(diffuseColor.rgb,vec3(0.2126,0.7152,0.0722)));\nvec3 petRecolored=petSurfaceTint*petBaseLuma;\nvec3 petTreated=mix(petMultiplied,petRecolored,uPetTintBlend);\ndiffuseColor.rgb=mix(diffuseColor.rgb,petTreated,uPetTintStrength);\ndiffuseColor.rgb+=petSurfaceTint*uPetImpactGlow*0.18;",
            );
        if (pbrSurface) {
            shader.fragmentShader = shader.fragmentShader.replace(
                "#include <opaque_fragment>",
                [
                    ...(preserveAtlasContrast ? [
                        "// Keep dark atlas markings dark; let chromatic emission favor the contour.",
                        "float petEmissionRim=pow(1.0-saturate(dot(geometryNormal,geometryViewDir)),2.0);",
                        "float petEmissionMask=smoothstep(0.03,0.55,petBaseLuma)*(0.12+0.88*petEmissionRim);",
                        "outgoingLight-=totalEmissiveRadiance*(1.0-petEmissionMask);",
                    ] : []),
                    "// Three restrained light bands + a thin colour rim give the imported",
                    "// PBR asset an anime finish without painting over its texture detail.",
                    "float petLuma=max(0.001,dot(outgoingLight,vec3(0.2126,0.7152,0.0722)));",
                    "float petBand=petLuma<0.24?0.23:(petLuma<0.52?0.45:(petLuma<0.82?0.72:0.98));",
                    "float petBandRatio=clamp(petBand/petLuma,0.76,1.34);",
                    "outgoingLight*=mix(1.0,petBandRatio,0.72);",
                    "float petGrey=dot(outgoingLight,vec3(0.3333));",
                    "outgoingLight=mix(vec3(petGrey),outgoingLight,1.18);",
                    "outgoingLight+=diffuseColor.rgb*0.055;",
                    "float petInk=smoothstep(0.58,0.92,1.0-saturate(dot(geometryNormal,geometryViewDir)));",
                    "outgoingLight*=mix(1.0,0.72,min(1.0,petInk*0.42*uPetSilhouetteInk));",
                    "float petRim=pow(1.0-saturate(dot(geometryNormal,geometryViewDir)),3.0);",
                    "outgoingLight+=diffuseColor.rgb*petRim*0.15;",
                    "#include <opaque_fragment>",
                ].join("\n"),
            );
        } else if (toonSurface) {
            shader.fragmentShader = shader.fragmentShader.replace(
                "#include <opaque_fragment>",
                [
                    ...(preserveAtlasContrast ? [
                        "float petEmissionRim=pow(1.0-saturate(dot(geometryNormal,geometryViewDir)),2.0);",
                        "float petEmissionMask=smoothstep(0.03,0.55,petBaseLuma)*(0.12+0.88*petEmissionRim);",
                        "outgoingLight-=totalEmissiveRadiance*(1.0-petEmissionMask);",
                    ] : []),
                    "// The light steps come from MeshToonMaterial's nearest-filtered gradient.",
                    "// Saturation, a restrained ink terminator and colour rim finish the cel pass.",
                    "float petGrey=dot(outgoingLight,vec3(0.3333));",
                    "outgoingLight=mix(vec3(petGrey),outgoingLight,1.22);",
                    "outgoingLight+=diffuseColor.rgb*0.045;",
                    "float petInk=smoothstep(0.62,0.94,1.0-saturate(dot(geometryNormal,geometryViewDir)));",
                    "outgoingLight*=mix(1.0,0.78,min(1.0,petInk*0.34*uPetSilhouetteInk));",
                    "float petRim=pow(1.0-saturate(dot(geometryNormal,geometryViewDir)),3.2);",
                    "outgoingLight+=diffuseColor.rgb*petRim*0.12;",
                    "#include <opaque_fragment>",
                ].join("\n"),
            );
        } else if (basicSurface) {
            shader.fragmentShader = shader.fragmentShader.replace(
                "#include <opaque_fragment>",
                [
                    "// Fixed anime key: atlas detail and skinned normals remain,",
                    "// but no scene-light loop is multiplied across eight bodies.",
                    "vec3 petN=normalize(vPetSurfaceNormal);",
                    "float petKey=dot(petN,normalize(vec3(0.34,0.72,0.6)))*0.5+0.5;",
                    "float petBand=petKey<0.3?0.62:(petKey<0.62?0.82:1.04);",
                    "outgoingLight*=petBand;",
                    "float petInk=smoothstep(0.46,0.9,1.0-abs(petN.z));",
                    "outgoingLight*=mix(1.0,0.54,min(1.0,petInk*0.5*uPetSilhouetteInk));",
                    "outgoingLight+=diffuseColor.rgb*pow(1.0-abs(petN.z),3.0)*0.1;",
                    "#include <opaque_fragment>",
                ].join("\n"),
            );
        }
    };
    material.customProgramCacheKey = () => `${basicSurface ? "pet-warfront-basic-v1" : toonSurface ? "pet-combat-toon-v3" : animeSurface ? "pet-combat-anime-v7" : "pet-combat-deform-v5"}${preserveAtlasContrast ? '-atlas-contrast-v1' : ''}`;
    material.needsUpdate = true;
}

function stylizeApprovedRig(root: THREE.Group, config: PetCombatModelConfig) {
    if (!config.visualId.startsWith("starter-fire")) return;
    const scaleNode = (name: string, x: number, y = x, z = x) => {
        const node = root.getObjectByName(name);
        if (node) node.scale.set(x, y, z);
    };
    // Controlled anime exaggeration on the real skeleton: a more expressive head,
    // readable paws and a fuller flame-tail base. These stay part of the authored
    // animation hierarchy instead of floating as replacement geometry.
    scaleNode("Head", 1.38, 1.31, 1.32);
    scaleNode("Ear1.L", 1.14, 1.24, 1.14);
    scaleNode("Ear1.R", 1.14, 1.24, 1.14);
    scaleNode("FrontShoulder.L", 1.14, 1.02, 1.14);
    scaleNode("FrontShoulder.R", 1.14, 1.02, 1.14);
    scaleNode("BackShoulder.L", 1.12, 1.01, 1.12);
    scaleNode("BackShoulder.R", 1.12, 1.01, 1.12);
    scaleNode("FrontLowerLeg.L", 1.3, 0.98, 1.3);
    scaleNode("FrontLowerLeg.R", 1.3, 0.98, 1.3);
    scaleNode("BackLowerLeg.L", 1.26, 0.98, 1.26);
    scaleNode("BackLowerLeg.R", 1.26, 0.98, 1.26);
    scaleNode("Tail1", 1.31, 1.09, 1.31);
}

const presentationBoundsByAsset = new WeakMap<THREE.Object3D, Map<string, ReturnType<typeof stablePetModelPresentationBounds>>>();

function cachedPresentationBounds(source: THREE.Group, surface: THREE.Group, visualId: string) {
    let byVisual = presentationBoundsByAsset.get(source);
    if (!byVisual) {
        byVisual = new Map();
        presentationBoundsByAsset.set(source, byVisual);
    }
    const cached = byVisual.get(visualId);
    if (cached) return cached;
    const measured = stablePetModelPresentationBounds(surface);
    byVisual.set(visualId, measured);
    return measured;
}

function prepareModel(
    source: THREE.Group,
    config: PetCombatModelConfig,
    clips: readonly THREE.AnimationClip[],
    quality: PetVisualQualityConfig,
    element?: string,
    persistentAtlas?: THREE.Texture | null,
    surfaceTreatment?: PetModelSurfaceTreatment,
    silhouette: PetModelSilhouette = "inverted-hull",
): PreparedModel {
    // SkeletonUtils is required for independent SkinnedMesh bone trees. Object3D.clone
    // shares skeleton bindings and causes one fighter's animation to corrupt the other.
    const surface = cloneSkeleton(source) as THREE.Group;
    stylizeApprovedRig(surface, config);
    // Blue/red commonly field the same four source assets. Bounds are invariant
    // for a visualId, so CPU-skin/sort each cached GLTF once rather than eight
    // times on every StrictMode mount and reload.
    const presentationBounds = cachedPresentationBounds(source, surface, config.visualId);
    const box = presentationBounds.fit;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const offset: [number, number, number] = [-center.x, -presentationBounds.groundY, -center.z];
    const fitSize = config.fit === "longest" ? Math.max(size.x, size.y, size.z) : size.y;
    const scale = config.targetHeight / Math.max(0.001, fitSize);
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("modelbounds") === "1") {
        const skinned = new THREE.Box3().setFromObject(surface, true);
        const diagnostic = {
            visualId: config.visualId,
            raw: presentationBounds.raw.getSize(new THREE.Vector3()).toArray(),
            fit: size.toArray(),
            groundY: presentationBounds.groundY,
            skinned: skinned.getSize(new THREE.Vector3()).toArray(),
            scale,
        };
        (window as Window & { __PET_MODEL_BOUNDS__?: Record<string, typeof diagnostic> }).__PET_MODEL_BOUNDS__ ??= {};
        (window as Window & { __PET_MODEL_BOUNDS__?: Record<string, typeof diagnostic> }).__PET_MODEL_BOUNDS__![config.visualId] = diagnostic;
        document.documentElement.dataset.petModelBounds = JSON.stringify(
            (window as Window & { __PET_MODEL_BOUNDS__?: Record<string, typeof diagnostic> }).__PET_MODEL_BOUNDS__,
        );
    }
    const materials: THREE.Material[] = [];
    // Fighter materials are isolated, but GLTFLoader remains the sole owner of
    // their baked colour atlases. Cloning/disposing the Texture wrapper broke
    // colours after the real selection-screen preload + battle remount cycle.
    const uniforms: DeformUniforms[] = [];
    const tint = new THREE.Color(ELEMENT_LIGHT[String(element ?? "")] ?? "#c4b5fd");
    const tintAmount = element === "Water" ? 0.18 : element === "Fire" ? 0.1 : element === "Earth" ? 0.14 : 0.16;
    const surfaceTint = ELEMENT_SURFACE[String(element ?? "")];
    let quadrupedRig = false;
    surface.traverse((node) => {
        if (node instanceof THREE.Bone && /^front_upper[._]?L$/.test(node.name)) quadrupedRig = true;
        if (!(node instanceof THREE.Mesh)) return;
        // Keep the DCC-authored split normals. Recomputing after glTF has split
        // vertices along UV seams turns those seams into visible triangular
        // facets, especially under stepped anime lighting. Only synthesize
        // normals for malformed source geometry that genuinely omitted them.
        if (!node.geometry.getAttribute("normal")) node.geometry.computeVertexNormals();
        node.castShadow = quality.modelShadows;
        node.receiveShadow = quality.modelShadows;
        // A pet is ALWAYS the subject of its shot — every camera in the project
        // frames the fighters deliberately — so the frustum test can never cull
        // one, and it is pure cost. For a SkinnedMesh that cost is not the plane
        // check: three.js has to derive the mesh's world bounds from the posed
        // skeleton, which walks vertices through applyBoneTransform every frame.
        // A call-tree profile of a 4v4 clash put that path at ~7% of samples,
        // directly under `render` (so no useFrame throttle can reach it).
        node.frustumCulled = false;
        // Native facial landmarks need their authored dark/light contrast; the
        // Lightning body tint otherwise turns the Hound's nose and pupils gold.
        const preserveFaceColor = config.visualId === "starter-lightning-l"
            && Array.isArray(node.geometry.userData.raijinFaceFeatures);
        const sourceMaterials = Array.isArray(node.material) ? node.material : [node.material];
        const cloned = sourceMaterials.map((sourceMaterial) => {
            // Approved roster reconstructions ship with authored smooth normals
            // and baked colour atlases. Their softer anime-PBR shader preserves
            // those gradients; a hard four-step ramp overstates UV seam facets.
            const material = silhouette === "surface-ink"
                ? cloneAsWarfrontSurface(sourceMaterial)
                : ROSTER_VISUAL_ID.test(config.visualId) || RIGGED_STARTER_VISUAL_ID.test(config.visualId)
                ? sourceMaterial.clone()
                : cloneAsCombatToon(sourceMaterial);
            const pbr = material as THREE.MeshStandardMaterial & { isMeshToonMaterial?: boolean };
            const textured = material as THREE.MeshStandardMaterial;
            if (persistentAtlas) {
                // Live selection parses GLBs before a renderer exists. Decode the
                // baked PNG independently so a stale GLTF ImageBitmap can never
                // turn an otherwise valid fighter into a white clay model.
                textured.map = bindPetAtlasTexture(copyPetAtlasSampling(persistentAtlas, textured.map), quality.textureAnisotropy);
            } else if (textured.map) {
                textured.map = bindPetAtlasTexture(textured.map, quality.textureAnisotropy);
            }
            if ((ROSTER_VISUAL_ID.test(config.visualId) || RIGGED_STARTER_VISUAL_ID.test(config.visualId)) && (pbr.isMeshStandardMaterial || pbr.isMeshToonMaterial)) {
                // The colour atlas is the pet's identity. Generated production
                // rigs intentionally have no emissive map; a full-body emissive
                // colour flattens their blue/red/green planes into beige under the
                // warm Coliseum lights. Lock the authored base factor and keep
                // full-body emission black. Impacts use particles/rim lights.
                pbr.userData.petAuthoredBaseColor = pbr.color?.getHex?.() ?? 0xffffff;
                pbr.userData.petAuthoredMap = textured.map ?? null;
                pbr.color?.setHex?.(Number(pbr.userData.petAuthoredBaseColor));
                if (surfaceTreatment) {
                    pbr.emissive?.set(surfaceTreatment.emissive);
                    pbr.emissiveIntensity = surfaceTreatment.emissiveIntensity;
                } else {
                    pbr.emissive?.setHex?.(0x000000);
                    pbr.emissiveIntensity = 0;
                }
                pbr.roughness = Math.min(0.82, Math.max(0.58, pbr.roughness ?? 0.72));
                pbr.metalness = Math.min(0.05, pbr.metalness ?? 0);
            }
            if (pbr.isMeshToonMaterial) {
                // Preserve authored normals; the hard toon gradient supplies the
                // graphic light breaks without destroying the rigged surface.
                pbr.emissive = pbr.emissive?.clone?.() ?? new THREE.Color("#000000");
                pbr.emissiveIntensity = 0;
                const name = pbr.name.toLowerCase();
                if (preserveFaceColor) {
                    pbr.userData.petAuthoredFaceColor = pbr.color.getHex();
                } else if (config.visualId.startsWith("starter-fire")) {
                    if (name.includes("main_light")) pbr.color.set("#ff6430");
                    else if (name.includes("main")) pbr.color.set("#521129");
                    else if (name.includes("nose")) pbr.color.set("#160b15");
                    else if (name.includes("eyes")) pbr.color.set("#ffd45e");
                    else pbr.color.lerp(tint, tintAmount);
                    if (name.includes("main_light")) pbr.userData.petIdentityGlow = 0.11;
                    else if (name.includes("eyes")) pbr.userData.petIdentityGlow = 0.34;
                } else if (config.visualId.startsWith("starter-water")) {
                    if (name.includes("dark")) pbr.color.set("#02283d");
                    else if (name.includes("light")) pbr.color.set("#8adbe6");
                    else if (name.includes("main")) pbr.color.set("#147a8f");
                    else if (name.includes("eyes")) pbr.color.set("#02131d");
                    else pbr.color.lerp(tint, tintAmount);
                } else pbr.color.lerp(tint, tintAmount);
            }
            // The eight-rig Warfront uses the same animated surface for its ink
            // silhouette.  A stronger Fresnel terminator preserves the readable
            // action contour without cloning the full skeleton and mixer.
            patchDeformation(material, box.min.y, size.y, uniforms, 0, 0, false, silhouette === "surface-ink" ? 1.85 : 1, surfaceTreatment?.preserveAtlasContrast);
            const uniform = uniforms[uniforms.length - 1];
            uniform.lowTint.value.set(surfaceTreatment?.lowTint ?? surfaceTint?.low ?? "#ffffff");
            uniform.highTint.value.set(surfaceTreatment?.highTint ?? surfaceTint?.high ?? "#ffffff");
            uniform.tintStrength.value = preserveFaceColor ? 0 : surfaceTreatment?.tintStrength
                ?? (clips.length ? 0 : surfaceTint?.strength ?? 0);
            uniform.tintBlend.value = surfaceTreatment?.tintBlend ?? 0;
            materials.push(material);
            return material;
        });
        node.material = Array.isArray(node.material) ? cloned : cloned[0];
    });

    const outline = silhouette === "inverted-hull" && quality.outline && config.outlineScale > 1.001
        ? cloneSkeleton(surface) as THREE.Group
        : null;
    if (outline) {
        stylizeApprovedRig(outline, config);
        outline.traverse((node) => {
            if (!(node instanceof THREE.Mesh)) return;
            node.castShadow = false;
            node.receiveShadow = false;
            const sourceMaterials = Array.isArray(node.material) ? node.material : [node.material];
            const outlined = sourceMaterials.map(() => {
                const material = new THREE.MeshBasicMaterial({
                    color: "#160d1c",
                    side: THREE.BackSide,
                    toneMapped: false,
                });
                patchDeformation(material, box.min.y, size.y, uniforms);
                materials.push(material);
                return material;
            });
            node.material = Array.isArray(node.material) ? outlined : outlined[0];
        });
    }

    const clipsByName = new Map(clips.map((clip) => [normalizedClipName(clip), clip]));
    return {
        surface, outline, offset, scale, materials, uniforms, clips, clipsByName,
        authoredCombatRig: isAuthoredCombatRig(config.visualId, clipsByName),
        quadrupedRig,
        spine: petKoSpine(surface, KO_LONG_AXIS[config.visualId]),
    };
}

const normalizedClipName = (clip: THREE.AnimationClip) => clip.name.split("|").at(-1)?.toLowerCase() ?? clip.name.toLowerCase();
const ROSTER_VISUAL_ID = /^(?:standard|rare|legendary|mythic)-\d+(?:-|$)/;
const RIGGED_STARTER_VISUAL_ID = /^starter-(?:fire|water|wind|lightning|earth)(?:-[rl])?$/;
const AUTHORED_COMBAT_CLIPS = ["idle", "walk", "gallop", "gallop_jump", "attack", "idle_hitreact1", "idle_2", "death"] as const;

function isAuthoredCombatRig(visualId: string, clips: ReadonlyMap<string, THREE.AnimationClip>): boolean {
    if (!ROSTER_VISUAL_ID.test(visualId) && !RIGGED_STARTER_VISUAL_ID.test(visualId)) return false;
    return AUTHORED_COMBAT_CLIPS.every((name) => clips.has(name));
}

function findClip(clips: ReadonlyMap<string, THREE.AnimationClip>, candidates: readonly string[]): THREE.AnimationClip | null {
    for (const candidate of candidates) {
        const exact = clips.get(candidate);
        if (exact) return exact;
    }
    return null;
}

function combatClip(clips: ReadonlyMap<string, THREE.AnimationClip>, frame: PetModelFrame, profile: PetCombatModelConfig["profile"], previousClip = '', techniqueStyle: PetTechniqueStyle = 'neutral'): THREE.AnimationClip | null {
    if (frame.motion === "dead") return findClip(clips, ["death"]);
    if (frame.victorious) return findClip(clips, ["victory", "idle", "walk"]);
    if (frame.entranceProgress !== undefined && frame.entranceProgress < 1) {
        return findClip(clips, ["entrance", "gallop_jump", "idle"]);
    }
    // Keep the authored attack take alive from anticipation through follow-through.
    // Previously `windup -> strike -> recover` reset/cross-faded the same clip on
    // every state edge, so only its first few frames ever appeared in battle.
    if (frame.motion === "strike" || frame.motion === "windup" || frame.motion === "recover") {
        // A bite, a claw rake, a slam or a roar plays its own take when the
        // pet has one (see author-pet-technique-takes.mjs); every take keeps
        // the attack's contact beat, and a pet without it keeps its attack.
        const take = petTechniqueTake(techniqueStyle);
        const authored = frame.casting ? findClip(clips, ["cast", "attack"]) : findClip(clips, ["attack"]);
        return (take ? clips.get(take) : undefined) ?? authored;
    }
    if (frame.motion === "stagger") return findClip(clips, ["idle_hitreact1", "out_of_water", "idle_hitreact2"]);
    if (frame.motion === "dodge") return findClip(clips, ["gallop_jump", "swimming_impulse", "jump_toidle", "swimming_fast"]);
    if (frame.motion === "guard") return findClip(clips, ["guard", "idle", "walk", "swimming_normal"]);
    if (frame.motion === "rest") return findClip(clips, ["rest", "idle", "walk", "swimming_normal"]);
    if (frame.motion === "dash") {
        // Birds take off and beat their wings through a committed dive. Reusing
        // the quadruped gallop here made every avian skim the floor like a dog.
        if (profile === "avian") return findClip(clips, ["gallop_jump", "gallop", "attack", "walk"]);
        return findClip(clips, ["gallop", "swimming_fast", "swimming_impulse", "walk"]);
    }
    if (frame.moving || frame.motion === "run") {
        // A fast quadruped using its walk take visibly skates across the floor.
        // Crossfade into the shorter gallop cycle once the presentation velocity
        // passes a real running pace. Floating/serpentine pets keep their authored
        // swim order because their movement does not imply planted foot contacts.
        if (petLocomotionUsesGallop(profile, frame.speed, previousClip)) return findClip(clips, ["gallop", "walk"]);
        return findClip(clips, ["walk", "swimming_normal", "gallop"]);
    }
    if (frame.casting) {
        return findClip(clips, ["cast", "idle", "walk", "swimming_normal"]);
    }
    return findClip(clips, ["idle", "swimming_normal", "idle_2"]);
}

type PetKoSamples = { mesh: THREE.SkinnedMesh; indices: number[] }[];

/** KO pose landmarks, measured once from the rig's bind pose. The torso's
 * live rotation is the skinning transform of its pelvis and chest bones (the
 * exact rotation the renderer applies to torso vertices), and `up`/`length`
 * are the body's up axis and long horizontal axis in geometry space. Both
 * axes come from the MESH, not the bone chain: several generated rigs put an
 * upright biped skeleton inside a four-legged body, or run the bone chain
 * crosswise to the mesh, and a bone-chain "spine" lays those on their heads. */
interface PetKoSpine {
    mesh: THREE.SkinnedMesh;
    bones: number[];
    up: THREE.Vector3;
    length: THREE.Vector3;
    /** Lay the body on its back instead of its flank. */
    supine: boolean;
    /** Sampled trunk vertices (see KO_TORSO_BONE), for floor contact. */
    torso: PetKoSamples;
}

// The lying body rests on its trunk mass: torso, neck and the upper limbs
// that bulge at the shoulders and hips. Paws, lower legs, head gear, horns,
// antlers, wings and tails may dip into the floor instead of propping it up.
// Insect and crab rigs name their trunk `thorax`/`abdomen`.
const KO_TORSO_BONE = /^(pelvis|hips|spine\d*|chest|thorax|abdomen|neck|(front|hind)_upper[._]?[LR])$/i;
const KO_FRAME_BONE = /^(pelvis|hips|chest|thorax|abdomen)$/i;
/** Trunk core, for the body's long axis: wings, limbs and tails left out. */
const KO_CORE_BONE = /^(pelvis|hips|spine\d*|chest|thorax|abdomen)$/i;
/** Last-resort trunk for meshes skinned whole to the head (see petKoSpine). */
const KO_HEAD_BODY = /^(head|neck)$/i;
/**
 * Bodies whose trunk box points the wrong way, so the KO pitched them onto
 * their heads instead of rolling them onto a flank. Wing, mane or shell
 * vertices ride the chest bone and widen the box sideways. Each entry was
 * checked front and side in the production renderer (2026-12-11); the rest
 * of the roster keeps the measured axis, which no single rule beats: some
 * meshes run crosswise to their own skeleton.
 */
const KO_LONG_AXIS: Readonly<Record<string, "x" | "z">> = {
    "mythic-15": "z", // Celestial Lion: wing feathers on the chest
    "mythic-0": "z",
    "mythic-14": "z",
    "legendary-0": "z",
    "rare-0": "z",
    "standard-45": "z", // shell on the chest
    // The simplified battle mesh measured the other way from its source, so
    // the same pet fell two different ways. Pin the reviewed one.
    "standard-10": "z",
    "standard-11": "z",
    "standard-27": "x",
    "standard-31": "x",
    "rare-22": "z",
    "legendary-17": "z",
    "legendary-23": "z",
    // Battle birds skinned whole to the head (see KO_HEAD_BODY): spread
    // wings widen that mass, so name the axis their source copy measures.
    "standard-35": "z",
    "rare-3": "z",
    "rare-7": "z",
    "rare-10": "z",
    "legendary-1": "z",
};
const koVertex = new THREE.Vector3();

function petKoSpine(surface: THREE.Object3D, longAxis?: "x" | "z"): PetKoSpine | null {
    let spine: PetKoSpine | null = null;
    const torso: PetKoSamples = [];
    // Measure in the surface's frame, which stands upright like the pet.
    // Some meshes carry a node rotation, so their geometry axes are not.
    surface.updateMatrixWorld(true);
    const surfaceInverse = surface.matrixWorld.clone().invert();
    surface.traverse(node => {
        if (!(node instanceof THREE.SkinnedMesh)) return;
        const skinIndex = node.geometry.getAttribute("skinIndex");
        const skinWeight = node.geometry.getAttribute("skinWeight");
        if (!skinIndex || !skinWeight) return;
        const bones = node.skeleton.bones;
        const torsoBones = new Set(bones.flatMap((bone, i) => KO_TORSO_BONE.test(bone.name) ? [i] : []));
        if (!torsoBones.size) return;
        const position = node.geometry.getAttribute("position");
        const indices: number[] = [];
        const core = new THREE.Box3();
        // Simplified battle meshes can hand the whole body to the head bone,
        // leaving no vertex the trunk dominates; those pets then never fell.
        // Vertices with a real trunk share stand in for them.
        const shared = new THREE.Box3();
        const sharedIndices: number[] = [];
        // Failing even that, the body is skinned whole to the head (some
        // battle birds): measure that mass, which the collapse lays down
        // with everything else.
        const headBody = new THREE.Box3();
        const headBodyIndices: number[] = [];
        let coreCount = 0;
        const toSurface = surfaceInverse.clone().multiply(node.matrixWorld);
        for (let v = 0; v < skinIndex.count; v++) {
            let best = 0, bone = -1, trunk = 0, coreShare = 0;
            for (let k = 0; k < 4; k++) {
                const w = skinWeight.getComponent(v, k);
                const b = skinIndex.getComponent(v, k);
                if (w > best) { best = w; bone = b; }
                if (torsoBones.has(b)) trunk += w;
                if (w > 0 && KO_CORE_BONE.test(bones[b]?.name ?? "")) coreShare += w;
            }
            if (coreShare >= 0.25) shared.expandByPoint(koVertex.fromBufferAttribute(position, v).applyMatrix4(toSurface));
            if (trunk >= 0.25) sharedIndices.push(v);
            else if (KO_HEAD_BODY.test(bones[bone]?.name ?? "")) {
                headBody.expandByPoint(koVertex.fromBufferAttribute(position, v).applyMatrix4(toSurface));
                headBodyIndices.push(v);
            }
            if (!torsoBones.has(bone)) continue;
            indices.push(v);
            if (KO_CORE_BONE.test(bones[bone].name) && ++coreCount) core.expandByPoint(koVertex.fromBufferAttribute(position, v).applyMatrix4(toSurface));
        }
        if (core.isEmpty() && !shared.isEmpty() && sharedIndices.length >= 200) {
            core.copy(shared);
            if (!indices.length) indices.push(...sharedIndices);
        } else if (core.isEmpty() && !headBody.isEmpty()) {
            core.copy(headBody);
            indices.push(...headBodyIndices);
        } else if (bones.some(bone => /^thorax$/i.test(bone.name)) && headBodyIndices.length > coreCount) {
            // A crab's shell rides its head bone. Lying on its back, that
            // shell must rest on the floor too, or the battle copy's sank
            // out of sight, leaving only its legs above ground. Only where
            // the head carries more of the body than the trunk: a beetle's
            // horn or a moth's head otherwise propped the body off the floor.
            indices.push(...headBodyIndices);
        }
        const stride = Math.max(1, Math.ceil(indices.length / 600));
        if (indices.length) torso.push({ mesh: node, indices: indices.filter((_, i) => i % stride === 0) });
        // Where the head carries most of the body (a crab's shell), the
        // trunk bones barely turn with what is seen, so orient by the head.
        // Only bug/crab rigs: big-headed mammals and birds stay trunk-led.
        const headLed = bones.some(bone => /^thorax$/i.test(bone.name)) && headBodyIndices.length > 3 * coreCount;
        const frameBones = bones.flatMap((bone, i) => (headLed ? KO_HEAD_BODY : KO_FRAME_BONE).test(bone.name) ? [i] : []);
        if (spine || !frameBones.length || core.isEmpty()) return;
        const size = core.getSize(new THREE.Vector3());
        // The long axis is the trunk's larger horizontal extent (spread wings
        // would otherwise make a winged body read as wide), and a tall biped's
        // is its facing, as good an axis as any for lying on its side. A few
        // bodies defeat the measurement (see KO_LONG_AXIS), so a reviewed
        // list names theirs. Both axes go back into geometry space, where
        // skinning applies.
        const alongX = longAxis ? longAxis === "x" : size.x > size.z * 1.1;
        const toGeometry = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(toSurface)).invert();
        spine = { mesh: node, bones: frameBones, up: new THREE.Vector3(0, 1, 0).applyQuaternion(toGeometry),
            length: (alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)).applyQuaternion(toGeometry),
            // Bugs and crabs read as fainted lying on their backs, legs up.
            supine: bones.some(bone => /^thorax$/i.test(bone.name)), torso };
    });
    return spine;
}

/** Bring the rig's world matrices up to this frame's transforms. Ancestors
 * first, then `updateMatrixWorld` on the rig itself: only that path refreshes
 * an attached SkinnedMesh's bindMatrixInverse. Left stale, it still holds the
 * previous frame's root and collapse transforms, and every skinned
 * measurement then feeds the last correction back into the next one. */
function petKoRefresh(surface: THREE.Object3D): void {
    surface.parent?.updateWorldMatrix(true, false);
    surface.updateMatrixWorld(true);
}

/** Lowest world height of the posed torso, or null without torso samples. */
function petKoTorsoGroundY(spine: PetKoSpine, surface: THREE.Object3D): number | null {
    let low = Infinity;
    petKoRefresh(surface);
    for (const { mesh, indices } of spine.torso) {
        mesh.skeleton.update();
        for (const v of indices) low = Math.min(low, mesh.getVertexPosition(v, koVertex).applyMatrix4(mesh.matrixWorld).y);
    }
    return Number.isFinite(low) ? low : null;
}

const koMatrix = new THREE.Matrix4();
const koRotation = new THREE.Matrix4();
const koFrameInverse = new THREE.Quaternion();
const koBone = new THREE.Quaternion();
const koTorso = new THREE.Quaternion();
const koLength = new THREE.Vector3();
const koUpNow = new THREE.Vector3();
const koHeading = new THREE.Vector3();
const koSide = new THREE.Vector3();
const koCross = new THREE.Vector3();
const koCurrent = new THREE.Matrix4();
const koTarget = new THREE.Matrix4();
const koFull = new THREE.Quaternion();
const KO_UP = new THREE.Vector3(0, 1, 0);

/**
 * Rotation for `frame` (the group that holds the posed rig) that lays the
 * KO'd body on its flank: its long axis ends level with the floor and its
 * back ends facing sideways, whatever the death take left it doing.
 * Generated takes end rearing, sitting, twisted ~90 degrees or belly-up; a
 * fixed roll about one axis cannot correct all of those, so this reads the
 * live torso rotation and solves for the rotation onto the lying pose. The
 * torso is measured in `frame`'s own space, so its current rotation cancels.
 * `progress` (0..1) blends from no correction to the full one. `memory.side`
 * keeps the flank it chose, so the body never flips over midway.
 */
function petKoRestingQuaternion(
    spine: PetKoSpine,
    frame: THREE.Object3D,
    surface: THREE.Object3D,
    progress: number,
    memory: { side: number },
    target = new THREE.Quaternion(),
): THREE.Quaternion {
    // `target` is usually `frame.quaternion` itself: measure with the frame
    // as it stands and write the result only at the end.
    petKoRefresh(surface);
    frame.getWorldQuaternion(koFrameInverse).invert();
    const { mesh } = spine;
    // An attached skinned mesh maps geometry-space directions to world space
    // through boneWorld * boneInverse * bindMatrix (its own world matrix and
    // bindMatrixInverse cancel).
    spine.bones.forEach((index, i) => {
        koMatrix.copy(mesh.skeleton.bones[index].matrixWorld)
            .multiply(mesh.skeleton.boneInverses[index]).multiply(mesh.bindMatrix);
        koBone.setFromRotationMatrix(koRotation.extractRotation(koMatrix)).premultiply(koFrameInverse);
        if (i === 0) koTorso.copy(koBone);
        else koTorso.slerp(koBone, 1 / (i + 1));
    });
    koLength.copy(spine.length).applyQuaternion(koTorso);
    koUpNow.copy(spine.up).applyQuaternion(koTorso);
    // Lay the long axis down along its own heading. One left near vertical
    // has no heading of its own, so the body falls back, away from its belly.
    koHeading.set(koLength.x, 0, koLength.z);
    if (koHeading.lengthSq() < 0.04) koHeading.set(koUpNow.x, 0, koUpNow.z);
    if (koHeading.lengthSq() < 1e-4) koHeading.set(0, 0, 1);
    koHeading.normalize();
    if (spine.supine) koSide.set(0, -1, 0);
    else {
        koSide.crossVectors(koHeading, KO_UP).normalize();
        if (memory.side === 0) memory.side = koUpNow.dot(koSide) < -0.05 ? -1 : 1;
        koSide.multiplyScalar(memory.side);
    }
    koCurrent.makeBasis(koLength, koUpNow, koCross.crossVectors(koLength, koUpNow));
    koTarget.makeBasis(koHeading, koSide, koCross.crossVectors(koHeading, koSide));
    koFull.setFromRotationMatrix(koTarget.multiply(koCurrent.transpose()));
    return target.identity().slerp(koFull, THREE.MathUtils.clamp(progress, 0, 1));
}

type CombatAnimationFamily ="idle" | "entrance" | "locomotion" | "attack" | "dodge" | "hit" | "death" | "victory" | "guard";

function combatAnimationFamily(frame: PetModelFrame): CombatAnimationFamily {
    if (frame.motion === "dead") return "death";
    if (frame.victorious) return "victory";
    if (frame.entranceProgress !== undefined && frame.entranceProgress < 1) return "entrance";
    if (frame.motion === "windup" || frame.motion === "strike" || frame.motion === "recover") return "attack";
    if (frame.motion === "dodge") return "dodge";
    if (frame.motion === "stagger") return "hit";
    if (frame.motion === "guard") return "guard";
    if (frame.moving || frame.motion === "run" || frame.motion === "dash") return "locomotion";
    return "idle";
}

/** Elemental silhouette pieces turn the approved animal bases into authored battle
 * familiars. They use the same hard toon ramp and ink hull as the base model, so the
 * additions read as part of one anime design instead of glowing VFX glued on top. */
export function LegacyAnimePetAccents({ config }: { config: PetCombatModelConfig }) {
    const h = config.targetHeight;
    const ink = "#160d1c";
    const orbit = useRef<THREE.Group>(null);
    const detailOrbit = useRef<THREE.Group>(null);

    useFrame((state) => {
        const t = state.clock.elapsedTime + (config.visualId.endsWith("-l") ? 1.7 : 0);
        if (orbit.current) {
            orbit.current.rotation.y = Math.sin(t * 0.42) * 0.18;
            orbit.current.position.y = Math.sin(t * 1.18) * h * 0.012;
        }
        if (detailOrbit.current) {
            detailOrbit.current.rotation.y = -Math.sin(t * 0.36) * 0.13;
            detailOrbit.current.position.y = Math.cos(t * 1.08) * h * 0.01;
        }
    });
    const outlinedOctahedron = (
        key: string,
        position: [number, number, number],
        scale: [number, number, number],
        color: string,
        rotation: [number, number, number] = [0, 0, 0],
        opacity = 1,
        glow = 0,
    ) => (
        <group key={key} position={position} rotation={rotation}>
            <mesh scale={[scale[0] * 1.14, scale[1] * 1.14, scale[2] * 1.14]}>
                <octahedronGeometry args={[1, 0]} />
                <meshBasicMaterial color={ink} side={THREE.BackSide} toneMapped={false} transparent={opacity < 1} opacity={Math.min(1, opacity + 0.16)} />
            </mesh>
            <mesh scale={scale} castShadow>
                <octahedronGeometry args={[1, 0]} />
                <meshToonMaterial color={color} gradientMap={toonGradient()} transparent={opacity < 1} opacity={opacity} emissive={color} emissiveIntensity={glow} />
            </mesh>
        </group>
    );
    const outlinedSpike = (
        key: string,
        position: [number, number, number],
        scale: [number, number, number],
        color: string,
        rotation: [number, number, number],
        opacity = 1,
        glow = 0,
    ) => (
        <group key={key} position={position} rotation={rotation}>
            <mesh scale={[scale[0] * 1.15, scale[1] * 1.1, scale[2] * 1.15]}>
                <coneGeometry args={[1, 2, 4]} />
                <meshBasicMaterial color={ink} side={THREE.BackSide} toneMapped={false} transparent={opacity < 1} opacity={Math.min(1, opacity + 0.16)} />
            </mesh>
            <mesh scale={scale} castShadow>
                <coneGeometry args={[1, 2, 4]} />
                <meshToonMaterial color={color} gradientMap={toonGradient()} transparent={opacity < 1} opacity={opacity} emissive={color} emissiveIntensity={glow} />
            </mesh>
        </group>
    );
    const outlinedPlate = (
        key: string,
        position: [number, number, number],
        scale: [number, number, number],
        color: string,
        rotation: [number, number, number] = [0, 0, 0],
        opacity = 1,
        detail = 1,
        glow = 0,
    ) => (
        <group key={key} position={position} rotation={rotation}>
            <mesh scale={[scale[0] * 1.09, scale[1] * 1.09, scale[2] * 1.28]}>
                <icosahedronGeometry args={[1, detail]} />
                <meshBasicMaterial color={ink} side={THREE.BackSide} toneMapped={false} transparent={opacity < 1} opacity={Math.min(1, opacity + 0.14)} />
            </mesh>
            <mesh scale={scale} castShadow>
                <icosahedronGeometry args={[1, detail]} />
                <meshToonMaterial color={color} gradientMap={toonGradient()} transparent={opacity < 1} opacity={opacity} emissive={color} emissiveIntensity={glow} />
            </mesh>
        </group>
    );
    const faceEye = (key: string, position: [number, number, number], scale: [number, number, number], color: string, rotation: [number, number, number] = [0, 0, 0]) => (
        <group key={key} position={position} rotation={rotation}>
            <mesh scale={[scale[0] * 1.28, scale[1] * 1.36, scale[2] * 1.12]}>
                <sphereGeometry args={[1, 10, 8]} />
                <meshBasicMaterial color={ink} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0, scale[2] * 0.3]} scale={scale}>
                <sphereGeometry args={[1, 10, 8]} />
                <meshBasicMaterial color={color} toneMapped={false} />
            </mesh>
        </group>
    );

    if (config.visualId.startsWith("starter-fire")) {
        return (
            // The rig is normalized by its long nose-to-tail axis, so its rendered
            // height is about 62% of targetHeight. Match that proportion here; using
            // the longitudinal measure directly produced oversized crystal armor.
            <group scale={[0.62, 0.62, 1]}>
                {/* Layered burgundy fur establishes the wolf silhouette. The orange
                    blaze is repeated from brow to chest to tail like an authored skin. */}
                {outlinedSpike("fire-ear-l", [-h * 0.13, h * 0.79, h * 0.13], [h * 0.052, h * 0.11, h * 0.046], "#5a1727", [0.08, 0, -0.46])}
                {outlinedSpike("fire-ear-r", [h * 0.13, h * 0.79, h * 0.13], [h * 0.052, h * 0.11, h * 0.046], "#5a1727", [0.08, 0, 0.46])}
                {outlinedSpike("fire-brow", [0, h * 0.735, h * 0.335], [h * 0.045, h * 0.09, h * 0.018], "#ff6a32", [0, 0, Math.PI])}
                {outlinedPlate("fire-mask-l", [-h * 0.055, h * 0.67, h * 0.355], [h * 0.07, h * 0.038, h * 0.016], "#ff6530", [0, 0, -0.16], 1, 0)}
                {outlinedPlate("fire-mask-r", [h * 0.055, h * 0.67, h * 0.355], [h * 0.07, h * 0.038, h * 0.016], "#ff6530", [0, 0, 0.16], 1, 0)}
                {faceEye("fire-eye-l", [-h * 0.064, h * 0.715, h * 0.375], [h * 0.029, h * 0.011, h * 0.009], "#ffd65a", [0, 0, 0.08])}
                {faceEye("fire-eye-r", [h * 0.064, h * 0.715, h * 0.375], [h * 0.029, h * 0.011, h * 0.009], "#ffd65a", [0, 0, -0.08])}

                {outlinedSpike("fire-mane-l-top", [-h * 0.17, h * 0.6, h * 0.045], [h * 0.055, h * 0.125, h * 0.048], "#4a1424", [-0.2, 0.14, -0.82])}
                {outlinedSpike("fire-mane-r-top", [h * 0.17, h * 0.6, h * 0.045], [h * 0.055, h * 0.125, h * 0.048], "#4a1424", [-0.2, -0.14, 0.82])}
                {outlinedSpike("fire-mane-l-low", [-h * 0.205, h * 0.49, h * 0.02], [h * 0.05, h * 0.105, h * 0.043], "#6c1c2b", [-0.2, 0.18, -1.02])}
                {outlinedSpike("fire-mane-r-low", [h * 0.205, h * 0.49, h * 0.02], [h * 0.05, h * 0.105, h * 0.043], "#6c1c2b", [-0.2, -0.18, 1.02])}
                {outlinedSpike("fire-chest-top", [0, h * 0.53, h * 0.285], [h * 0.075, h * 0.095, h * 0.026], "#ff542c", [0.08, 0, Math.PI])}
                {outlinedSpike("fire-chest-mid", [0, h * 0.455, h * 0.275], [h * 0.065, h * 0.09, h * 0.025], "#ed3927", [0.08, 0, Math.PI])}
                {outlinedSpike("fire-chest-tip", [0, h * 0.39, h * 0.255], [h * 0.047, h * 0.07, h * 0.023], "#ff8b35", [0.08, 0, Math.PI])}

                {outlinedSpike("fire-tail-dark", [-h * 0.045, h * 0.47, -h * 0.42], [h * 0.075, h * 0.17, h * 0.062], "#591528", [-0.72, 0.15, -0.24])}
                {outlinedSpike("fire-tail-orange", [h * 0.06, h * 0.43, -h * 0.48], [h * 0.052, h * 0.13, h * 0.047], "#ff542c", [-0.9, -0.25, 0.28])}
                {outlinedSpike("fire-tail-gold", [-h * 0.075, h * 0.4, -h * 0.51], [h * 0.038, h * 0.095, h * 0.036], "#ffab32", [-1.0, 0.1, -0.35])}

                {/* The shards are a slow, asymmetrical familiar accessory. Keeping
                    them off the joints preserves the rig and avoids armor-like blocks. */}
                <group ref={orbit}>
                    {outlinedOctahedron("fire-shard-l", [-h * 0.31, h * 0.62, -h * 0.03], [h * 0.038, h * 0.09, h * 0.035], "#ff3d2e", [0.12, 0.22, -0.24], 1, 0.12)}
                    {outlinedOctahedron("fire-shard-r", [h * 0.32, h * 0.51, h * 0.02], [h * 0.045, h * 0.1, h * 0.038], "#ff7138", [-0.14, -0.18, 0.26], 1, 0.1)}
                    {outlinedOctahedron("fire-shard-back", [h * 0.19, h * 0.69, -h * 0.25], [h * 0.028, h * 0.067, h * 0.027], "#d52b32", [0.2, 0.35, 0.18], 1, 0.08)}
                </group>
            </group>
        );
    }

    if (config.visualId.startsWith("starter-water")) {
        return (
            <group>
                {/* A large dark visor, pale face and belly, and simple eyes create
                    the friendly sea-spirit read before any combat VFX turns on. */}
                {outlinedPlate("water-visor", [0, h * 0.715, h * 0.245], [h * 0.205, h * 0.105, h * 0.105], "#063b54", [-0.08, 0, 0], 1, 2)}
                {outlinedPlate("water-visor-shine", [-h * 0.055, h * 0.76, h * 0.34], [h * 0.075, h * 0.035, h * 0.012], "#d9fbff", [-0.08, 0, -0.18], 0.92, 2, 0.03)}
                {outlinedPlate("water-face", [0, h * 0.64, h * 0.345], [h * 0.15, h * 0.085, h * 0.025], "#d9f4f1", [0.08, 0, 0], 1, 2)}
                {faceEye("water-eye-l", [-h * 0.072, h * 0.666, h * 0.382], [h * 0.027, h * 0.033, h * 0.012], "#081827")}
                {faceEye("water-eye-r", [h * 0.072, h * 0.666, h * 0.382], [h * 0.027, h * 0.033, h * 0.012], "#081827")}
                {outlinedPlate("water-belly", [0, h * 0.435, h * 0.255], [h * 0.13, h * 0.205, h * 0.024], "#bfecea", [0.1, 0, 0], 1, 2)}

                {outlinedSpike("water-cheek-fin-l", [-h * 0.17, h * 0.59, h * 0.2], [h * 0.047, h * 0.125, h * 0.035], "#37b8cd", [0.05, 0.12, -1.08], 0.95)}
                {outlinedSpike("water-cheek-fin-r", [h * 0.17, h * 0.59, h * 0.2], [h * 0.047, h * 0.125, h * 0.035], "#37b8cd", [0.05, -0.12, 1.08], 0.95)}
                {outlinedSpike("water-side-fin-l", [-h * 0.205, h * 0.43, h * 0.02], [h * 0.05, h * 0.145, h * 0.035], "#72dce2", [0.08, 0.18, -1.06], 0.92)}
                {outlinedSpike("water-side-fin-r", [h * 0.205, h * 0.43, h * 0.02], [h * 0.05, h * 0.145, h * 0.035], "#72dce2", [0.08, -0.18, 1.06], 0.92)}
                {outlinedSpike("water-tail-fin-l", [-h * 0.075, h * 0.3, -h * 0.46], [h * 0.045, h * 0.13, h * 0.034], "#3cc7d5", [-0.82, 0.25, -0.55], 0.94)}
                {outlinedSpike("water-tail-fin-r", [h * 0.075, h * 0.3, -h * 0.46], [h * 0.045, h * 0.13, h * 0.034], "#82e5e0", [-0.82, -0.25, 0.55], 0.94)}

                {/* Translucent fin shards hover in two loose arcs, mirroring the
                    concept sheet while staying visibly separate from attack effects. */}
                <group ref={orbit}>
                    {outlinedSpike("water-shard-l-high", [-h * 0.3, h * 0.65, h * 0.02], [h * 0.035, h * 0.105, h * 0.021], "#77e8ef", [0.12, 0.2, -0.72], 0.72, 0.04)}
                    {outlinedSpike("water-shard-r-high", [h * 0.3, h * 0.62, h * 0.01], [h * 0.035, h * 0.105, h * 0.021], "#a9f2ef", [0.12, -0.2, 0.72], 0.72, 0.04)}
                </group>
                <group ref={detailOrbit}>
                    {outlinedOctahedron("water-shard-l-low", [-h * 0.27, h * 0.42, -h * 0.18], [h * 0.028, h * 0.07, h * 0.024], "#35bdd8", [0.2, 0.3, -0.2], 0.76, 0.04)}
                    {outlinedOctahedron("water-shard-r-low", [h * 0.26, h * 0.38, -h * 0.22], [h * 0.025, h * 0.064, h * 0.022], "#8de9e9", [-0.16, -0.24, 0.22], 0.76, 0.04)}
                </group>
            </group>
        );
    }

    return null;
}

function LoadedPetModel3D({ config, frame, element, showIdentity = true, surfaceTreatment, signature, quality: qualityOverride, silhouette = "inverted-hull" }: {
    config: PetCombatModelConfig;
    frame: MutableRefObject<PetModelFrame>;
    element?: string;
    showIdentity?: boolean;
    surfaceTreatment?: PetModelSurfaceTreatment;
    signature?: PetSignaturePerformance;
    quality?: PetVisualQualityConfig;
    silhouette?: PetModelSilhouette;
}) {
    const recallScene = usePetRecallController();
    const gltf = useGLTF(config.url) as { scene: THREE.Group; animations: THREE.AnimationClip[]; userData?: { characterMotion?: PetCharacterMotionBank; deathPoseRepair?: { revision?: string } } };
    const persistentAtlas = (ROSTER_VISUAL_ID.test(config.visualId) || RIGGED_STARTER_VISUAL_ID.test(config.visualId)) ? readPetGlbAtlas(config.url) : null;
    const fallbackQuality = useMemo(() => petVisualQuality(), []);
    const quality = qualityOverride ?? fallbackQuality;
    const prepared = useMemo(
        () => prepareModel(gltf.scene, config, gltf.animations ?? [], quality, element, persistentAtlas, surfaceTreatment, silhouette),
        [gltf.scene, gltf.animations, config, quality, element, persistentAtlas, surfaceTreatment, silhouette],
    );
    const mixer = useMemo(() => prepared.clips.length ? new THREE.AnimationMixer(prepared.surface) : null, [prepared]);
    const outlineMixer = useMemo(() => prepared.clips.length && prepared.outline ? new THREE.AnimationMixer(prepared.outline) : null, [prepared]);
    const resourceLifetime = useRef({ generation: 0, mixer, outlineMixer, prepared });
    const animationEpoch = useMemo(() => createPetAnimationEpoch<CombatAnimationFamily>("idle"), []);
    const root = useRef<THREE.Group>(null);
    const body = useRef<THREE.Group>(null);
    const collapse = useRef<THREE.Group>(null);
    // KO pose state: blend progress toward lying down, the flank chosen for
    // this KO, and the lift that keeps the lying body on the floor.
    const koProgress = useRef(0);
    const koMemory = useRef({ side: 0 });
    const koLift = useRef(0);
    const aura = useRef<THREE.PointLight>(null);
    const lastMotion = useRef<PetModelFrame["motion"]>("idle");
    const authoredDeathRecoveryUntil = useRef(-Infinity);
    const technique = useRef<{ name?: string; kind?: string; casting: boolean; style: PetTechniqueStyle }>({ casting: false, style: 'neutral' });
    const motionStart = useRef(0);
    const lastVictorious = useRef(false);
    const victoryStart = useRef(0);
    const lastTimeline = useRef<number | null>(null);
    const facingInitialized = useRef(false);
    const lightColor = surfaceTreatment?.emissive ?? ELEMENT_LIGHT[String(element ?? "")] ?? "#c4b5fd";
    const bakedRigMotion = petHasBakedRigMotion(gltf.userData?.characterMotion);
    const rigMotion = useMemo(() => createPetCombatRigMotion(
        [prepared.surface, prepared.outline], bakedRigMotion || INDIVIDUAL_PET_ANIMATION_MODEL_IDS.has(config.visualId),
    ), [prepared.surface, prepared.outline, config.visualId, bakedRigMotion]);

    useEffect(() => {
        const lifetime = resourceLifetime.current;
        const generation = ++lifetime.generation;
        lifetime.mixer = mixer;
        lifetime.outlineMixer = outlineMixer;
        lifetime.prepared = prepared;
        return () => {
            // React Strict Mode immediately cleanup/remounts effects while
            // retaining useMemo values. Uncaching the retained action here left
            // its bindings invalid, so the next windup/strike `.play()` threw in
            // live eight-rig combat. Defer disposal one task and cancel only when
            // that exact resource set was reactivated.
            const staleMixer = mixer;
            const staleOutlineMixer = outlineMixer;
            const stalePrepared = prepared;
            setTimeout(() => {
                const reactivated = lifetime.generation !== generation
                    && lifetime.mixer === staleMixer
                    && lifetime.outlineMixer === staleOutlineMixer
                    && lifetime.prepared === stalePrepared;
                if (reactivated) return;
                retirePetAnimationMixer(staleMixer);
                retirePetAnimationMixer(staleOutlineMixer);
                disposePetModelResources(stalePrepared);
            }, 0);
        };
    }, [mixer, outlineMixer, prepared]);

    /* eslint-disable react-hooks/immutability -- Three.js uniforms and Object3D transforms are mutable render-loop state; mutating them inside useFrame is the R3F animation contract. */
    useFrame((state, delta) => {
        if (recallScene?.snapshot()) return;
        const r = root.current;
        const b = body.current;
        if (!r || !b) return;
        const f = frame.current;
        const animation = animationEpoch;
        synchronizePetAnimationEpoch(animation, mixer, outlineMixer, "idle");
        const signatureDirection = f.signature ?? signature;
        const signatureCadence = signatureDirection?.cadence ?? 1;
        const signatureAgility = signatureDirection?.agility ?? 1;
        const signatureWeight = signatureDirection?.weight ?? 1;
        const signatureStrike = signatureDirection?.strikeDrive ?? 1;
        const signatureRecoil = signatureDirection?.recoil ?? 1;
        const authoredCombatRig = prepared.authoredCombatRig;
        const groundedAuthoredQuadruped = authoredCombatRig && config.profile === "quadruped";
        const aquaticSeal = config.visualId === "starter-water" || config.visualId === "starter-water-r";
        const t = state.clock.elapsedTime;
        const timeline = Number.isFinite(f.timeline) ? Number(f.timeline) : t;
        const timelineReset = lastTimeline.current !== null && timeline < lastTimeline.current - 0.05;
        const animationDelta = lastTimeline.current === null || timelineReset
            ? 0
            : THREE.MathUtils.clamp(timeline - lastTimeline.current, 0, 0.1);
        // One clock owns the entire fighter. Showdown supplies a slowed timeline
        // during hit-stop and cinematic slow motion; using wall-frame `delta`
        // for root pose, gait or material pulses while the mixer used that
        // timeline made the body twitch and settle around an otherwise frozen
        // skeleton. Callers without a presentation timeline retain ordinary R3F
        // frame timing.
        const presentationDelta = f.timeline === undefined ? delta : animationDelta;
        lastTimeline.current = timeline;
        // Restore before any mixer evaluation, including a zero-delta hit-stop.
        // A clip is allowed to leave middle wings or distal legs unkeyed.
        rigMotion.restore();
        if (timelineReset) {
            authoredDeathRecoveryUntil.current = -Infinity;
            rigMotion.reset();
            motionStart.current = timeline;
            animation.activeClip = null;
            animation.activeFamily = "idle";
            animation.activeAction = null;
            animation.activeOutlineAction = null;
            retirePetAnimationMixer(mixer);
            retirePetAnimationMixer(outlineMixer);
            lastVictorious.current = false;
            victoryStart.current = timeline;
            facingInitialized.current = false;
        }
        const motionChanged = f.motion !== lastMotion.current;
        if (motionChanged) {
            if (lastMotion.current === 'dead') authoredDeathRecoveryUntil.current = timeline + .35;
            lastMotion.current = f.motion;
            motionStart.current = timeline;
        }
        const motionAge = Math.max(0, timeline - motionStart.current);
        if (f.victorious && !lastVictorious.current) victoryStart.current = timeline;
        lastVictorious.current = !!f.victorious;
        const victoryAge = Math.max(0, timeline - victoryStart.current);
        // A winner gets one authored celebration beat rather than another looping
        // idle: launch, crest, plant, then hold the proud silhouette. The arc is
        // deliberately single-shot so quadrupeds do not become rocking horses.
        const victoryP = Math.min(1, victoryAge / 0.72);
        const victoryArcShape = signatureDirection?.victory === "monolith" ? 0.28
            : signatureDirection?.victory === "prowl" ? 0.48
                : signatureDirection?.victory === "roar" ? 0.72
                    : signatureDirection?.victory === "soar" ? 1.25
                        : signatureDirection?.victory === "spiral" ? 1.05
                            : 0.86;
        const victoryArc = f.victorious
            ? Math.sin(Math.PI * victoryP) * petVictoryArcHeight(config.targetHeight, config.profile, aquaticSeal) * (signatureDirection?.victoryLift ?? 1) * victoryArcShape
            : 0;
        const victoryLift = f.victorious ? 1 - Math.pow(1 - Math.min(1, victoryAge / 0.48), 3) : 0;
        const avianDive = config.profile === "avian" && f.motion === "dash";
        const bakedSupport = petBakedSupportOwnsBody(f, config.profile, gltf.userData?.characterMotion, aquaticSeal);
        const avianDiveP = avianDive ? Math.min(1, motionAge / 0.58) : 0;
        const avianDiveArc = avianDive ? Math.sin(Math.PI * avianDiveP) * config.targetHeight * 0.19 : 0;
        // A dodge is one readable launch-and-land phrase. The presentation track
        // holds the state for ~0.44 s; matching that window prevents the model from
        // finishing its hop halfway through the lateral escape and skating to rest.
        const dodgeP = Math.min(1, motionAge / 0.42);
        const dodgeArc = f.motion === "dodge" ? Math.sin(Math.PI * dodgeP) : 0;
        // The previous pass calculated a dodge arc but never applied it to root
        // height. That left a lateral position change with only a body tilt—the
        // exact visual signature of a teleport/glitch. Every dodge now has one
        // planted launch, airborne read, and landing; seals stay lower than paws.
        const dodgeHeight = dodgeArc * config.targetHeight * (aquaticSeal ? 0.075 : config.profile === "heavy" ? 0.085 : 0.13) * (signatureDirection?.dodgeLift ?? 1);
        if (technique.current.name !== f.moveName || technique.current.kind !== f.moveKind || technique.current.casting !== f.casting) {
            technique.current = { name: f.moveName, kind: f.moveKind, casting: f.casting, style: petTechniqueStyle(f.moveName, f.casting, f.moveKind) };
        }
        if (mixer) {
            const clip = combatClip(prepared.clipsByName, f, config.profile, animation.activeClip ? normalizedClipName(animation.activeClip) : '', technique.current.style);
            const family = combatAnimationFamily(f);
            // NO idle_2 QUIRK. Round 38 broke the idle loop every ~9s with the
            // rig's second idle take to keep pets alive between beats; owner
            // reported models visibly deforming during it. idle_2 is not a
            // universal "alternate idle" — on several rigs it is a rear-up /
            // wings-out pose authored for another context (the same reason
            // combatClip already refuses it for quadruped casting), so
            // crossfading into it mid-loop mangles the silhouette. The species
            // personality players actually read comes from the procedural
            // hero-pose layer, which is rig-safe; this take is left alone.
            const oneShot = family === "death" || family === "entrance" || family === "dodge" || family === "hit" || family === "attack" || family === "victory" || family === "guard";
            const enteringOneShot = oneShot && animation.activeFamily !== family;
            const phaseWindow = attackClipWindow(f.motion, f.contactPose === true);
            const contactTransition = f.contactPose === true && (f.motion === "strike" || f.motion === "stagger");
            const enteringAttackPhase = !!phaseWindow && motionChanged;
            const reusingAttackTake = !!clip && animation.activeClip === clip && !!animation.activeAction && enteringAttackPhase;
            if (reusingAttackTake && clip && phaseWindow) {
                // Windup, contact, and recovery share one generated take, but each
                // phase owns a distinct time window. Re-cueing that window keeps
                // anticipation from reaching the raised-paw final frame early.
                const next = animation.activeAction!;
                next.reset();
                next.enabled = true;
                next.clampWhenFinished = true;
                next.setLoop(THREE.LoopOnce, 1);
                next.time = clip.duration * phaseWindow.start;
                if (contactTransition) transitionPetAnimation(next, next, 0, true);
                else next.play();
                if (outlineMixer && animation.activeOutlineAction) {
                    const outline = animation.activeOutlineAction;
                    outline.reset();
                    outline.enabled = true;
                    outline.clampWhenFinished = true;
                    outline.setLoop(THREE.LoopOnce, 1);
                    outline.time = clip.duration * phaseWindow.start;
                    if (contactTransition) transitionPetAnimation(outline, outline, 0, true);
                    else outline.play();
                }
            } else if (clip && (animation.activeClip !== clip || enteringOneShot)) {
                const previous = animation.activeAction;
                const next = mixer.clipAction(clip);
                next.reset();
                next.enabled = true;
                next.clampWhenFinished = oneShot;
                next.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
                if (family === "locomotion" && animation.activeFamily === "locomotion") synchronizePetLocomotionPhase(next, previous);
                // A melee dash swaps to the locomotion bank. Re-entering the
                // attack take at contact must skip the already-played windup.
                if (phaseWindow) next.time = clip.duration * phaseWindow.start;
                const transition = oneShot ? 0.1 : 0.22;
                transitionPetAnimation(next, previous, transition, contactTransition);
                if (outlineMixer) {
                    const previousOutline = animation.activeOutlineAction;
                    const nextOutline = outlineMixer.clipAction(clip);
                    nextOutline.reset();
                    nextOutline.enabled = true;
                    nextOutline.clampWhenFinished = oneShot;
                    nextOutline.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
                    if (family === "locomotion" && animation.activeFamily === "locomotion") synchronizePetLocomotionPhase(nextOutline, previousOutline);
                    if (phaseWindow) nextOutline.time = clip.duration * phaseWindow.start;
                    transitionPetAnimation(nextOutline, previousOutline, transition, contactTransition);
                    animation.activeOutlineAction = nextOutline;
                }
                animation.activeClip = clip;
                animation.activeFamily = family;
                animation.activeAction = next;
            }
            animation.activeFamily = family;
            // Cadence follows measured world velocity. The previous fixed rate was
            // acceptable at the old arena speed but became obvious foot sliding
            // after movement skills and reposition sprints were accelerated.
            // The restored fox uses a compact 16-frame gallop. Driving that at
            // the generic 2.5-3.2x cadence hides its stride and reads as a static
            // model vibrating. Its world speed stays fast; only the leg-cycle
            // playback is brought into a readable 2-3 strides/second range.
            // The attack take's pacing scales with the MOVE's weight (frame
            // .attackPace) — a jab snaps through its take, a heavy grinds the
            // anticipation, a signature stretches across its whole long beat.
            const variantPace = (f.performanceVariant === 0 ? 0.96 : f.performanceVariant === 2 ? 1.05 : 1) * signatureCadence;
            const attackPace = (f.attackPace ?? 1) * variantPace;
            const locomotionRate = authoredCombatRig
                ? f.motion === "dodge"
                    ? 1.16
                    : f.motion === "windup"
                        ? 0.76 * attackPace
                        : f.motion === "strike"
                            ? 1.48 * Math.max(0.8, attackPace)
                            : f.motion === "recover"
                                ? 1.04 * attackPace
                    : f.motion === "dash"
                        ? config.profile === "avian"
                            ? THREE.MathUtils.clamp(1.22 + f.speed * 0.11, 1.35, 1.92)
                            : THREE.MathUtils.clamp(0.98 + f.speed * 0.16, 1.2, 2.15)
                        : f.motion === "run" || f.moving
                            ? THREE.MathUtils.clamp(0.7 + f.speed * 0.18, 0.9, 1.85)
                            : 1
                : f.motion === "dodge"
                    ? 1.3
                    : f.motion === "dash"
                        ? THREE.MathUtils.clamp(1.45 + f.speed * 0.3, 1.85, 3.25)
                        : f.motion === "run" || f.moving
                            ? THREE.MathUtils.clamp(0.72 + f.speed * 0.44, 1.05, 2.7)
                            : 1;
            const rateBlend = petAnimationBlend(presentationDelta, 8);
            if (animation.activeAction) animation.activeAction.timeScale = THREE.MathUtils.lerp(animation.activeAction.timeScale, locomotionRate, rateBlend);
            if (animation.activeOutlineAction) animation.activeOutlineAction.timeScale = THREE.MathUtils.lerp(animation.activeOutlineAction.timeScale, locomotionRate, rateBlend);
            // Raijin's weighted mane and paws must keep the reviewed side-fall
            // silhouette after the one-shot reaches its settle frame. Re-sample
            // that frame while KO is held so later mixer updates cannot relax
            // the sculpt back toward its standing bind pose.
            if (config.visualId === "starter-lightning-l" && family === "death" && motionAge >= 1.03 && animation.activeClip && animation.activeAction) {
                const settleTime = Math.min(animation.activeClip.duration - 0.001, 1.03);
                const hold = (action: THREE.AnimationAction) => {
                    action.enabled = true;
                    action.paused = true;
                    action.time = settleTime;
                    action.setEffectiveWeight(1);
                };
                hold(animation.activeAction);
                if (animation.activeOutlineAction && outlineMixer) hold(animation.activeOutlineAction);
            }
            if (phaseWindow && f.attackPhaseProgress !== undefined && animation.activeClip && animation.activeAction) {
                // Seek only the active take, leaving mixer time free to finish
                // crossfades. Wall-clock playback otherwise parks at the end of
                // a windup, then skips recovery when the user selects Fast.
                preparePetAnimationPhase(animation.activeAction, phaseWindow.start, phaseWindow.end, f.attackPhaseProgress);
                if (animation.activeOutlineAction && outlineMixer) {
                    preparePetAnimationPhase(animation.activeOutlineAction, phaseWindow.start, phaseWindow.end, f.attackPhaseProgress);
                }
            }
            advancePetAnimationMixer(mixer, presentationDelta);
            if (outlineMixer) advancePetAnimationMixer(outlineMixer, presentationDelta);
            if (phaseWindow && animation.activeClip && animation.activeAction) {
                const phaseEnd = animation.activeClip.duration * phaseWindow.end;
                if (animation.activeAction.time > phaseEnd) {
                    animation.activeAction.time = phaseEnd;
                    animation.activeAction.paused = true;
                    mixer.update(0);
                }
                if (animation.activeOutlineAction && outlineMixer && animation.activeOutlineAction.time > phaseEnd) {
                    animation.activeOutlineAction.time = phaseEnd;
                    animation.activeOutlineAction.paused = true;
                    outlineMixer.update(0);
                }
            }
        }
        const activeTake = animation.activeClip;
        const activeName = activeTake ? normalizedClipName(activeTake) : "";
        const gaitPhaseInClip = activeTake && activeTake.duration > 0 ? (animation.activeAction?.time ?? 0) / activeTake.duration : 0;
        rigMotion.apply({
            motion: f.motion, timeline, delta: presentationDelta, phase: gaitPhaseInClip,
            galloping: activeName === "gallop",
            locomotion: !f.victorious && motionOwnsLocomotion(f.motion, f.moving) && (activeName === "walk" || activeName === "gallop"),
            wingPhase: config.profile === "avian" && (avianDive || f.motion === "dodge") ? avianDive ? avianDiveP : dodgeP : null,
            breath: signatureDirection?.breath ?? 1,
            lookYaw: resolveCombatBodyYaw(f.faceX, f.faceZ, config.yawOffset) - r.rotation.y,
            contact: f.contactPose === true || f.victorious === true,
        }, activeTake);
        const gait = (config.profile === "heavy" ? 8.8 : config.profile === "avian" ? 14 : 12.2) * signatureCadence * THREE.MathUtils.clamp(signatureAgility, 0.82, 1.18);
        const profileBounce = config.profile === "heavy" ? 0.045 : aquaticSeal ? 0.026 : config.profile === "serpentine" ? 0.08 : 0.065;
        // Dodge owns one clean hop cycle. Do not layer the ordinary running gait
        // underneath it or loop the lean; that combination reads as mesh jitter.
        const running = !f.victorious && motionOwnsLocomotion(f.motion, f.moving);
        const strike = f.motion === "strike" ? 1 : 0;
        const windup = f.motion === "windup" ? 1 : 0;
        const stagger = f.motion === "stagger" ? 1 : 0;
        const dodge = f.motion === "dodge" ? 1 : 0;
        const guard = f.motion === "guard" ? 1 : 0;
        const resting = f.motion === "rest" ? 1 : 0;
        const dead = f.motion === "dead" ? 1 : 0;
        const idle = f.motion === "idle" && !f.victorious;
        const performanceVariant = f.performanceVariant ?? 0;
        const variantSign = performanceVariant === 1 ? -1 : 1;
        const personalityTime = timeline + performanceVariant * 0.73 + (signatureDirection?.phase ?? 0);
        const breath = Math.sin(personalityTime * (f.desperate ? 7.2 : 3.45 + performanceVariant * 0.22))
            * (f.desperate ? 0.035 : 0.016 + performanceVariant * 0.002) * (signatureDirection?.breath ?? 1);
        const idleSway = idle ? Math.sin(personalityTime * (1.55 + performanceVariant * 0.18) * (signatureDirection?.idleRate ?? 1)) : 0;
        // The body and distal recovery follow the actual skeletal stride.
        // A separate wall-time oscillator beats against speed-scaled clips and
        // rocks the body while its feet are at a different part of the cycle.
        const gaitPhase = authoredCombatRig && running && activeTake ? gaitPhaseInClip * Math.PI * 2 : timeline * gait;
        const strideWave = Math.sin(authoredCombatRig ? gaitPhase : gaitPhase * 0.72);
        const sealStroke = aquaticSeal && running ? Math.sin(gaitPhase * 0.56) : 0;
        const sealCompression = Math.abs(sealStroke);
        const runWave = running && !authoredCombatRig ? Math.abs(Math.sin(gaitPhase)) : 0;
        // Authored clips keep their leg animation, but still need a restrained
        // centre-of-mass transfer or the whole creature reads like a rigid model
        // being translated across the floor. This low-frequency weight shift is
        // deliberately much smaller than the legacy procedural bob.
        const authoredRunWave = running && authoredCombatRig ? Math.abs(Math.sin(gaitPhase)) : 0;
        const bob = runWave * profileBounce
            + (authoredCombatRig ? 0 : authoredRunWave * profileBounce * 0.34)
            + (f.casting && !authoredCombatRig ? Math.sin(timeline * 6) * 0.045 : 0);
        const attackPulse = strike ? Math.sin(Math.PI * Math.min(1, motionAge / 0.38)) : 0;
        // The authored locomotion moves the limbs, but a dash also needs a clear
        // centre-of-mass phrase: long acceleration, a planted brace at contact,
        // then defender recoil. These envelopes are single-shot and timeline
        // driven, so they add weight without the looping rock/jitter that plagued
        // the earlier procedural animation pass.
        const dashPoseP = f.motion === "dash" ? Math.min(1, motionAge / 0.52) : 0;
        const dashDrive = f.motion === "dash" ? Math.sin(Math.PI * dashPoseP) : 0;
        const dashBrakeRaw = f.motion === "dash" ? Math.max(0, Math.min(1, (dashPoseP - 0.7) / 0.3)) : 0;
        const dashBrake = dashBrakeRaw * dashBrakeRaw * (3 - 2 * dashBrakeRaw);
        // Strike begins on the same simulation tick as damage. A sharp leading
        // envelope therefore survives hit-stop and gives the model a visible
        // contact pose before the longer attack clip carries through recovery.
        const contactPunch = strike ? Math.exp(-motionAge * 8.5) : 0;
        const recoilPunch = stagger ? Math.exp(-motionAge * 6.5) : 0;
        const impactPower = THREE.MathUtils.clamp(f.impactPower ?? 0.55, 0.45, 1.25);
        const recoilWeight = recoilPunch * THREE.MathUtils.lerp(0.78, 1.48, (impactPower - 0.45) / 0.8);
        // Utility actions are animations too. Every rig gets a readable brace
        // and stamina-recovery phrase instead of idling inside a shield/number:
        // one planted guard compression, or a slow inhale -> lift -> exhale.
        const guardPlant = guard ? 1 - Math.exp(-motionAge * 10) : 0;
        const restP = resting ? Math.min(1, motionAge / 0.72) : 0;
        const restBreath = resting ? Math.sin(Math.PI * restP) : 0;
        const entranceP = f.entranceProgress === undefined ? 1 : THREE.MathUtils.clamp(f.entranceProgress, 0, 1);
        const entering = entranceP < 1;
        const entryHeight = signatureDirection?.entrance === "descent" ? 0.76
            : signatureDirection?.entrance === "vault" ? 0.52
                : signatureDirection?.entrance === "quake" ? 0.24
                    : signatureDirection?.entrance === "phase" ? 0.14
                        : signatureDirection?.entrance === "coil" ? 0.2
                            : config.profile === "avian" ? 0.62
                                : config.profile === "heavy" ? 0.26
                                    : 0.34;
        const entryLift = entering
            ? Math.pow(1 - entranceP, 2) * config.targetHeight * entryHeight * (signatureDirection?.entranceLift ?? 1)
                + Math.sin(Math.PI * entranceP) * config.targetHeight * 0.055
            : 0;
        const entryLand = entering
            ? Math.sin(Math.PI * THREE.MathUtils.clamp((entranceP - 0.62) / 0.38, 0, 1))
            : 0;
        const entryPitch = !entering ? 0
            : signatureDirection?.entrance === "descent" ? (1 - entranceP) * -0.22 + Math.sin(Math.PI * entranceP) * 0.08
                : signatureDirection?.entrance === "vault" ? Math.sin(Math.PI * entranceP) * -0.13
                    : signatureDirection?.entrance === "quake" ? (1 - entranceP) * 0.08 + entryLand * 0.1
                        : signatureDirection?.entrance === "stalk" ? (1 - entranceP) * -0.1
                            : 0;
        const entryRoll = !entering ? 0
            : signatureDirection?.entrance === "phase" ? Math.sin(Math.PI * entranceP) * 0.18 * (signatureDirection?.asymmetry ?? variantSign)
                : signatureDirection?.entrance === "coil" ? Math.sin(Math.PI * entranceP * 2) * 0.11 * (signatureDirection?.asymmetry ?? variantSign)
                    : Math.sin(Math.PI * entranceP) * (signatureDirection?.entranceTwist ?? 0);
        const entryYaw = !entering ? 0
            : signatureDirection?.entrance === "coil" ? Math.sin(Math.PI * entranceP) * 0.2 * (signatureDirection?.asymmetry ?? variantSign)
                : signatureDirection?.entrance === "phase" ? (1 - entranceP) * 0.24 * (signatureDirection?.asymmetry ?? variantSign)
                    : 0;
        const victoryPitch = !f.victorious ? 0
            : signatureDirection?.victory === "roar" ? -Math.sin(Math.PI * victoryP) * 0.12
                : signatureDirection?.victory === "monolith" ? -victoryLift * 0.055
                    : signatureDirection?.victory === "prowl" ? victoryLift * 0.045
                        : signatureDirection?.victory === "soar" ? -Math.sin(Math.PI * victoryP) * 0.08
                            : 0;
        const victoryYaw = !f.victorious ? 0
            : signatureDirection?.victory === "spiral" ? Math.sin(Math.PI * victoryP) * 0.22 * (signatureDirection?.asymmetry ?? variantSign)
                : signatureDirection?.victory === "salute" ? Math.sin(Math.PI * victoryP) * 0.08 * (signatureDirection?.asymmetry ?? variantSign)
                    : 0;
        const personalityPitch = idleSway * 0.012
            + (idle ? signatureDirection?.stance ?? 0 : 0)
            + (windup ? (performanceVariant - 1) * 0.028 - ((signatureDirection?.anticipation ?? 1) - 1) * 0.08 : 0)
            + (strike ? attackPulse * 0.025 * variantSign * signatureStrike : 0);
        const personalityRoll = idleSway * 0.014 * variantSign
            + (strike ? attackPulse * 0.035 * variantSign * signatureStrike : 0)
            + (dodge ? dodgeArc * (signatureDirection?.dodgeRoll ?? 0) : 0)
            + (f.victorious ? Math.sin(Math.PI * victoryP) * (0.045 * variantSign + (signatureDirection?.victoryTwist ?? 0)) : 0);
        const personalityYaw = idleSway * 0.024 * variantSign
            + (windup ? 0.035 * variantSign * (signatureDirection?.anticipation ?? 1) : 0)
            + (strike ? attackPulse * 0.055 * variantSign * signatureStrike : 0);
        const heroPose = petHeroBodyPose({
            style: f.moveStyle,
            motion: f.motion,
            motionAge,
            timeline,
            attackPulse,
            casting: f.casting,
        });
        const techniquePose = petTechniquePose(technique.current.style, f.motion,
            f.attackPhaseProgress ?? motionAge / (f.motion === 'windup' ? .38 : f.motion === 'strike' ? .26 : .51));
        const deathPose = petDeathChoreography(motionAge, config.targetHeight, config.profile);
        // This take authors the complete, floor-calibrated fall on its root.
        // Applying the generic host collapse again rolls the creature twice.
        const authoredTerminalDeath = dead && gltf.userData?.deathPoseRepair?.revision === '20261021-azure-terminal-collapse-v3';

        // Four-legged pets cannot convincingly strafe while their planted-foot
        // cycle points at the opponent. Face along travel during ordinary running,
        // then return to opponent-facing for dodge, windup, strike and reactions.
        const faceTravel = !f.lockTargetFacing && (authoredCombatRig || config.profile === "avian") && running;
        const [lookX, lookZ] = resolveCombatBodyFacing({
            faceX: f.faceX,
            faceZ: f.faceZ,
            moveX: f.moveX,
            moveZ: f.moveZ,
            motion: f.motion,
            motionAge,
            allowTravelFacing: faceTravel,
        });
        const faceLength = Math.hypot(lookX, lookZ);
        let turnBank = 0;
        if (faceLength > 0.01 && !f.freezeFacing) {
            const wantedYaw = resolveCombatBodyYaw(lookX, lookZ, config.yawOffset);
            const yawError = Math.atan2(Math.sin(wantedYaw - r.rotation.y), Math.cos(wantedYaw - r.rotation.y));
            turnBank = authoredCombatRig && running ? THREE.MathUtils.clamp(-yawError * 0.1, -0.075, 0.075) : 0;
            const committedFacing = f.motion === "windup" || f.motion === "strike" || f.motion === "recover";
            // An attack is never allowed to begin with the model's back to its
            // target. Large discontinuities are corrected during anticipation;
            // smaller turns remain smoothly animated so ordinary movement never
            // snaps or jitters between competing travel/target headings.
            if (!facingInitialized.current) {
                // Spawn already looking at the supplied opponent vector. Smoothing
                // from Three's zero-yaw default exposed backs/sides for the first
                // visible frames, especially in the four-pet Coliseum layout.
                r.rotation.y = wantedYaw;
                facingInitialized.current = true;
            } else if (f.turnRate !== undefined && f.maxTurnPerFrame !== undefined) {
                r.rotation.y = advanceCombatBodyYaw(
                    r.rotation.y,
                    wantedYaw,
                    presentationDelta,
                    f.turnRate,
                    f.maxTurnPerFrame,
                );
            } else if (committedFacing && Math.abs(yawError) > Math.PI * 0.56) r.rotation.y = wantedYaw;
            else {
                const turnRate = committedFacing ? 24 : authoredCombatRig ? (faceTravel ? 11 : 13) : (faceTravel ? 15 : 12);
                r.rotation.y = smoothAngle(r.rotation.y, wantedYaw, petAnimationBlend(presentationDelta, turnRate));
            }
        }
        const utilityLift = bakedSupport ? 0 : restBreath * config.targetHeight * (config.profile === "heavy" ? 0.018 : 0.032);
        // Idle personality may breathe, listen, coil, or sway inside the body
        // group, but its world root stays planted. In particular the hopper
        // package used to lift the whole actor every loop, which read as constant
        // hopping and made the contact shadow slide despite a stationary sim.
        const actionLift = idle || bakedSupport ? 0 : heroPose.lift;
        // The KO pose lays every rig with a spine on its flank (see below).
        const koOwnsBody = dead && prepared.spine !== null && !bakedSupport && !authoredTerminalDeath;
        if (!koOwnsBody) koLift.current = 0;
        if (!koOwnsBody && koProgress.current < 1e-3) koMemory.current.side = 0;
        const rootHeight = authoredTerminalDeath ? 0 : bob + dodgeHeight + avianDiveArc + victoryArc + actionLift + utilityLift + entryLift + (dead ? deathPose.lift - deathPose.sink + koLift.current : 0);
        r.position.y = THREE.MathUtils.lerp(r.position.y, dead ? rootHeight : Math.max(0, rootHeight), petAnimationBlend(presentationDelta, avianDive || dodge || dead ? 18 : 12));
        // The generated roster takes provide leg/head motion but their attack clip
        // has almost no centre-of-mass commitment. Layer one smooth, restrained
        // anime pose over state edges so the pet coils, drives through contact and
        // absorbs a hit without reintroducing the per-frame shake removed above.
        const baseAuthoredPitch = avianDive
            ? -0.06 - Math.sin(Math.PI * avianDiveP) * 0.12 + avianDiveP * 0.15
            : authoredCombatRig
            ? dead ? -0.72 * deathPose.fall : f.victorious ? -0.11 - victoryLift * 0.11 : dodge ? -0.1 * dodgeArc : windup ? -0.14 : strike ? 0.075 + 0.17 * attackPulse : f.motion === "recover" ? 0.045 : stagger ? -0.16
                : running ? (groundedAuthoredQuadruped ? 0.018 + strideWave * 0.022 : Math.min(0.09, 0.024 + f.speed * 0.007) + strideWave * 0.012) : 0
            : dead ? -1.42 * deathPose.fall
                : f.victorious ? (aquaticSeal ? -0.2 - victoryLift * 0.12 : -0.1)
                    : dodge ? (aquaticSeal ? -0.1 : -0.08) * dodgeArc
                        : windup ? (aquaticSeal ? -0.14 : -0.16)
                            : strike ? (aquaticSeal ? 0.2 * attackPulse : 0.2)
                                : stagger ? (aquaticSeal ? -0.2 : -0.18)
                                    : aquaticSeal && running ? -0.055 + sealStroke * 0.085 : 0;
        const baseAuthoredRoll = avianDive
            ? turnBank * 1.25 + Math.sin(avianDiveP * Math.PI * 2) * 0.025
            : authoredCombatRig
            ? dead ? 0.36 * deathPose.fall : f.victorious ? 0 : dodge ? 0.15 * dodgeArc : stagger ? 0.07
                : running ? (groundedAuthoredQuadruped ? turnBank * 0.55 + strideWave * 0.012 : turnBank + strideWave * 0.018) : strike ? -0.035 * attackPulse : 0
            : dead ? 0.58 * deathPose.fall
                : f.victorious ? (aquaticSeal ? Math.sin(Math.PI * victoryP) * 0.055 : 0)
                    : dodge ? (aquaticSeal ? 0.22 : 0.17) * dodgeArc
                    : aquaticSeal && stagger ? -0.16
                        : aquaticSeal && strike ? 0.13 * attackPulse
                            : aquaticSeal && running ? sealStroke * 0.075
                                : running ? Math.sin(timeline * gait) * 0.035 : 0;
        const authoredPitch = baseAuthoredPitch
            + heroPose.pitch
            + personalityPitch
            + entryPitch
            + victoryPitch
            - guardPlant * (config.profile === "heavy" ? 0.08 : 0.12)
            + restBreath * 0.055
            - dashDrive * (config.profile === "heavy" ? 0.055 : 0.095)
            + dashBrake * (config.profile === "heavy" ? 0.075 : 0.12)
            + contactPunch * (config.profile === "heavy" ? 0.065 : 0.1) * signatureStrike
            - recoilWeight * (config.profile === "heavy" ? 0.1 : 0.16) * signatureRecoil;
        const authoredRoll = baseAuthoredRoll + heroPose.roll
            + personalityRoll
            + entryRoll
            + (guard ? Math.sin(Math.min(1, motionAge / 0.34) * Math.PI) * 0.035 : 0)
            + (resting ? Math.sin(timeline * 2.2) * 0.018 : 0);
        // Skeletal poses own the silhouette. Host steering adds only restrained
        // weight transfer; stacking full torso rotations made every species rock.
        const bodyAccent = authoredCombatRig ? 0.3 : 1;
        b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, bakedSupport || authoredTerminalDeath || koOwnsBody ? 0 : authoredPitch * bodyAccent + techniquePose.pitch, petAnimationBlend(presentationDelta, dead ? 4 : 15));
        b.rotation.y = THREE.MathUtils.lerp(b.rotation.y, bakedSupport || authoredTerminalDeath ? 0 : (heroPose.yaw + personalityYaw + entryYaw + victoryYaw) * bodyAccent + techniquePose.yaw, petAnimationBlend(presentationDelta, 13));
        b.rotation.z = THREE.MathUtils.lerp(b.rotation.z, bakedSupport || authoredTerminalDeath || koOwnsBody ? 0 : authoredRoll * bodyAccent + techniquePose.roll, petAnimationBlend(presentationDelta, 11));
        // Lay the KO'd body on its flank. Generated death takes end rearing,
        // sitting, twisted sideways or belly-up, so the target is solved from
        // the live pose each frame instead of adding one fixed roll.
        koProgress.current = THREE.MathUtils.lerp(koProgress.current, koOwnsBody ? deathPose.fall : 0, petAnimationBlend(presentationDelta, 11));
        const c = collapse.current;
        if (c) {
            if (koProgress.current < 1e-3 || !prepared.spine) c.quaternion.identity();
            else petKoRestingQuaternion(prepared.spine, c, prepared.surface, koProgress.current, koMemory.current, c.quaternion);
        }
        const sx = authoredCombatRig
            ? dead ? 1 + 0.06 * deathPose.fall + 0.045 * deathPose.impact : f.victorious ? 1.025 + victoryLift * 0.012 : strike ? 1 - 0.04 * attackPulse : stagger ? 1.035 : running ? (groundedAuthoredQuadruped ? 1 : 1 + authoredRunWave * 0.012) : 1 + breath * 0.12
            : f.victorious ? (aquaticSeal ? 1.055 : 1.035) : dead ? 1 + 0.08 * deathPose.fall + 0.055 * deathPose.impact : stagger ? 1.07 : strike ? (aquaticSeal ? 0.965 : 0.94) : aquaticSeal && running ? 1 + breath * 0.45 + sealCompression * 0.025 : 1 + breath;
        const sy = authoredCombatRig
            ? dead ? 1 - 0.18 * deathPose.fall - 0.09 * deathPose.impact : f.victorious ? 1.045 + victoryLift * 0.025 : strike ? 1 + 0.04 * attackPulse : windup ? 0.97 : stagger ? 0.965 : running ? (groundedAuthoredQuadruped ? 1 : 1 - authoredRunWave * 0.018) : 1 - breath * 0.06
            : f.victorious ? (aquaticSeal ? 1.085 + victoryLift * 0.035 : 1.045) : dead ? 1 - 0.28 * deathPose.fall - 0.1 * deathPose.impact : stagger ? 0.88 : strike ? (aquaticSeal ? 1.12 : 1.08) : aquaticSeal && running ? 1 - breath * 0.2 - sealCompression * 0.035 : 1 - breath * 0.5;
        const sz = authoredCombatRig
            ? dead ? 1 + 0.08 * deathPose.fall + 0.04 * deathPose.impact : f.victorious ? 1.035 : strike ? 1 + 0.11 * attackPulse : windup ? 0.94 : f.motion === "recover" ? 1.025 : running ? (groundedAuthoredQuadruped ? 1 : 1 + authoredRunWave * 0.014) : 1 + breath * 0.12
            : f.victorious ? (aquaticSeal ? 1.075 : 1.035) : dead ? 1 + 0.05 * deathPose.fall + 0.045 * deathPose.impact : windup ? (aquaticSeal ? 0.93 : 0.9) : strike ? (aquaticSeal ? 1.18 : 1.13) : aquaticSeal && running ? 1 + breath * 0.4 + sealCompression * 0.055 : 1 + breath;
        const dashScaleX = 1 - dashDrive * 0.025 + contactPunch * 0.03 * signatureStrike + recoilWeight * 0.035 * signatureRecoil;
        const dashScaleY = 1 - dashDrive * (config.profile === "heavy" ? 0.045 : 0.075) - contactPunch * 0.075 * signatureStrike + recoilWeight * 0.065 * signatureRecoil;
        const dashScaleZ = 1 + dashDrive * (config.profile === "heavy" ? 0.085 : 0.13) * signatureStrike - dashBrake * 0.035 + contactPunch * 0.14 * signatureStrike - recoilWeight * 0.085 * signatureRecoil;
        const utilityScaleX = 1 + guardPlant * 0.075 + restBreath * 0.018;
        const utilityScaleY = 1 - guardPlant * 0.095 + restBreath * 0.055;
        const utilityScaleZ = 1 + guardPlant * 0.045 - restBreath * 0.018;
        const landingWeight = signatureDirection?.landingWeight ?? signatureWeight;
        const entranceScaleXz = 1 + entryLand * (config.profile === "heavy" ? 0.12 : 0.07) * landingWeight;
        const entranceScaleY = 1 - entryLand * (config.profile === "heavy" ? 0.16 : 0.1) * landingWeight;
        // Keep skinned anatomy rigid in world scale. Joints already provide the
        // crouch, impact compression and landing; extra mesh stretch looked elastic.
        b.scale.x = THREE.MathUtils.lerp(b.scale.x, authoredCombatRig ? 1 : sx * heroPose.scaleX * dashScaleX * utilityScaleX * entranceScaleXz, petAnimationBlend(presentationDelta, 15));
        b.scale.y = THREE.MathUtils.lerp(b.scale.y, authoredCombatRig ? 1 : sy * heroPose.scaleY * dashScaleY * utilityScaleY * entranceScaleY, petAnimationBlend(presentationDelta, 15));
        b.scale.z = THREE.MathUtils.lerp(b.scale.z, authoredCombatRig ? 1 : sz * heroPose.scaleZ * dashScaleZ * utilityScaleZ * entranceScaleXz, petAnimationBlend(presentationDelta, 15));
        // A small side-to-side load and forward drive make the torso participate
        // in locomotion/attacks. Values stay below a paw width and are filtered,
        // so this adds weight without bringing back the earlier mesh jitter.
        const entrySide = entering && signatureDirection?.entrance === "phase"
            ? Math.sin(Math.PI * entranceP) * 0.13 * signatureDirection.asymmetry
            : entering && signatureDirection?.entrance === "coil"
                ? Math.sin(Math.PI * entranceP * 2) * 0.055 * signatureDirection.asymmetry
                : 0;
        const weightX = (aquaticSeal && running ? sealStroke * 0.026 : authoredCombatRig && running && !groundedAuthoredQuadruped ? strideWave * 0.022 : 0) + entrySide;
        const weightYBase = aquaticSeal && running ? -sealCompression * 0.016 : authoredCombatRig ? (running && !groundedAuthoredQuadruped ? -authoredRunWave * 0.018 : windup ? -0.024 : strike ? attackPulse * 0.016 : 0) : 0;
        const weightY = weightYBase - dashDrive * 0.024 + dashBrake * 0.012 - contactPunch * 0.034 + recoilWeight * 0.036
            - guardPlant * 0.045 + restBreath * 0.025;
        const locomotionDrive = aquaticSeal && running ? sealStroke * 0.045 : groundedAuthoredQuadruped && running ? strideWave * 0.018 : 0;
        const entryDrive = entering && signatureDirection?.entrance === "stalk" ? Math.sin(Math.PI * entranceP) * 0.075
            : entering && signatureDirection?.entrance === "vault" ? Math.sin(Math.PI * entranceP) * 0.055
                : 0;
        const driveZ = locomotionDrive + entryDrive
            + (authoredCombatRig && strike ? attackPulse * 0.13 * signatureStrike : authoredCombatRig && windup ? -0.048 * (signatureDirection?.anticipation ?? 1) : aquaticSeal && strike ? attackPulse * 0.09 * signatureStrike : aquaticSeal && windup ? -0.035 * (signatureDirection?.anticipation ?? 1) : 0)
            + heroPose.drive
            - guardPlant * 0.055
            + dashDrive * (config.profile === "heavy" ? 0.05 : 0.085)
            + contactPunch * (config.profile === "heavy" ? 0.12 : 0.17) * signatureStrike
            - recoilWeight * (config.profile === "heavy" ? 0.12 : 0.18) * signatureRecoil;
        const weightBlend = petAnimationBlend(presentationDelta, f.motion === "dash" || strike || stagger ? 16 : 10);
        b.position.x = THREE.MathUtils.lerp(b.position.x, bakedSupport || authoredTerminalDeath ? 0 : weightX, weightBlend);
        b.position.y = THREE.MathUtils.lerp(b.position.y, bakedSupport || authoredTerminalDeath ? 0 : weightY, weightBlend);
        b.position.z = THREE.MathUtils.lerp(b.position.z, bakedSupport || authoredTerminalDeath ? 0 : driveZ, weightBlend);
        const authoredCollapseContact = gltf.userData?.deathPoseRepair?.revision === '20261021-azure-terminal-collapse-v3'
            && (dead || timeline < authoredDeathRecoveryUntil.current);
        if (koOwnsBody && deathPose.fall > 0.3 && motionAge < 4) {
            // Rotating the body onto its flank moves its lowest point, so a
            // lying pet would float or sink. Rest it on the floor exactly, and
            // fold the correction into the root target so later frames keep it.
            // After the take has settled the measured lift is simply reused.
            const groundY = (prepared.spine && petKoTorsoGroundY(prepared.spine, prepared.surface)) ?? petModelGroundY(prepared.surface);
            if (groundY !== null) {
                const parent = r.parent;
                const floorY = parent ? parent.getWorldPosition(new THREE.Vector3()).y : 0;
                const parentScale = parent ? parent.getWorldScale(new THREE.Vector3()).y : 1;
                const correction = (floorY - groundY) / Math.max(.001, Math.abs(parentScale));
                koLift.current += correction;
                r.position.y += correction;
            }
        } else if (!koOwnsBody && (authoredCollapseContact || (dead && authoredCombatRig && deathPose.fall > 0.3))) {
            // (A KO laid on its flank keeps the lift measured above: its paws,
            // wings and tail may dip into the floor, and lifting the lowest
            // vertex clear of it floated the whole body ~0.8 units at 4 s.)
            // The death take already folds its legs and lowers the pelvis.
            // Imported root motion plus the host fall used to bury the torso.
            // Measure the posed surface once per KO frame and land it on the
            // actor's floor; do not deform or crop the creature to hide sinking.
            // Whole-rig crossfades can lower a paw between two individually
            // grounded poses. Check every vertex for this authored collapse
            // and its short revive blend; ordinary deaths retain the cheap probe.
            const groundY = petModelGroundY(prepared.surface, authoredCollapseContact);
            if (groundY !== null) {
                const parent = r.parent;
                const floorY = parent ? parent.getWorldPosition(new THREE.Vector3()).y : 0;
                const parentScale = parent ? parent.getWorldScale(new THREE.Vector3()).y : 1;
                r.position.y += Math.max(0, floorY - groundY) / Math.max(.001, Math.abs(parentScale));
            }
        }

        const skeletal = prepared.clips.length > 0;
        // The rebuilt Selkie has a horizontal torso with a dedicated tail wave.
        // Height-based whole-mesh leaning bends that body like a card, so its
        // attacks/reactions use the root pose plus tail articulation instead.
        const lean = skeletal || aquaticSeal ? 0 : (strike ? 0.13 : windup ? -0.08 : stagger ? -0.11 : 0) / prepared.scale;
        const stride = skeletal ? 0 : (running ? Math.min(0.11, 0.025 + f.speed * 0.9) : 0) / prepared.scale;
        const twistBase = config.profile === "serpentine" ? 0.12 : config.profile === "avian" ? 0.07 : 0.04;
        const twist = skeletal || aquaticSeal ? 0 : (running || strike ? twistBase : twistBase * 0.25) / prepared.scale;
        const swim = aquaticSeal ? ((running ? 0.12 : 0.022) + (strike ? 0.07 : 0) + (dodge ? 0.055 : 0)) / prepared.scale : 0;
        const deformBlend = 1 - Math.exp(-presentationDelta * 18);
        for (const uniform of prepared.uniforms) {
            uniform.time.value = timeline;
            uniform.lean.value = THREE.MathUtils.lerp(uniform.lean.value, lean, deformBlend);
            uniform.stride.value = THREE.MathUtils.lerp(uniform.stride.value, stride, deformBlend);
            uniform.twist.value = THREE.MathUtils.lerp(uniform.twist.value, twist, deformBlend);
            uniform.swim.value = THREE.MathUtils.lerp(uniform.swim.value, swim, deformBlend);
        }

        const hit = Math.max(0, f.hit);
        const statusPulse = f.statuses.length ? 0.012 + Math.abs(Math.sin(timeline * 7)) * 0.018 : 0;
        const desperation = f.desperate ? 0.018 + Math.abs(Math.sin(timeline * 8)) * 0.024 : 0;
        // Impact readability comes from sparks, freeze frames, numbers, and camera
        // response. Keep mesh emission restrained so a hit never erases the model's
        // colours and surface planes with a full-body white flash.
        const glow = Math.max(hit * 0.12, f.casting ? 0.012 + Math.abs(Math.sin(timeline * 6)) * 0.02 : 0, statusPulse, desperation);
        for (const uniform of prepared.uniforms) uniform.impactGlow.value = glow;
        for (const material of prepared.materials) {
            const pbr = material as THREE.MeshStandardMaterial & { isMeshToonMaterial?: boolean };
            if (!pbr.isMeshStandardMaterial && !pbr.isMeshToonMaterial) continue;
            if (pbr.userData.petAuthoredFaceColor !== undefined) {
                pbr.color.setHex(Number(pbr.userData.petAuthoredFaceColor));
                pbr.emissive.setHex(0x000000);
                pbr.emissiveIntensity = 0;
            } else if (ROSTER_VISUAL_ID.test(config.visualId)) {
                // Reassert the approved atlas every frame. This makes combat
                // robust against stale cached material instances and against any
                // status/hit branch attempting to tint a shared GLTF material.
                pbr.color.setHex(Number(pbr.userData.petAuthoredBaseColor ?? 0xffffff));
                const authoredMap = pbr.userData.petAuthoredMap as THREE.Texture | null | undefined;
                if (authoredMap) lockPetAtlas(pbr, authoredMap);
                if (surfaceTreatment) {
                    pbr.emissive.set(surfaceTreatment.emissive);
                    pbr.emissiveIntensity = Math.max(surfaceTreatment.emissiveIntensity, glow * 0.35);
                } else {
                    pbr.emissive.setHex(0x000000);
                    pbr.emissiveIntensity = 0;
                }
            } else {
                pbr.emissive.set(surfaceTreatment?.emissive ?? lightColor);
                pbr.emissiveIntensity = Math.max(
                    surfaceTreatment?.emissiveIntensity ?? 0,
                    glow,
                    Number(pbr.userData.petIdentityGlow ?? 0),
                );
            }
        }
        if (aura.current) {
            aura.current.intensity = THREE.MathUtils.lerp(aura.current.intensity, glow * 0.38, petAnimationBlend(presentationDelta, 12));
            aura.current.distance = f.casting ? 4.6 : 3.2;
        }
    });
    /* eslint-enable react-hooks/immutability */

    return (
        <group ref={root}>
            <group ref={body}>
                <group ref={collapse}>
                    {prepared.outline && (
                        <group scale={prepared.scale * config.outlineScale}>
                            <primitive object={prepared.outline} position={prepared.offset} dispose={null} />
                        </group>
                    )}
                    <group scale={prepared.scale}>
                        <primitive object={prepared.surface} position={prepared.offset} dispose={null} />
                    </group>
                    {showIdentity && <PetIdentityEffects3D config={config} frame={frame} quality={quality} elementColor={lightColor} signature={signature} />}
                </group>
            </group>
            {quality.dynamicPetLight && <pointLight ref={aura} color={lightColor} intensity={0} distance={3.2} decay={2} position={[0, config.targetHeight * 0.55, 0]} />}
        </group>
    );
}

/** Approved textured GLBs are the production combat bodies. Their dense surface
 * detail reads far more cleanly than the earlier primitive-built prototypes; the
 * shared deformation rig supplies combat motion until authored skeletal clips land. */
export function PetModel3D({ config, frame, element, showIdentity = true, surfaceTreatment, signature, quality, silhouette = "inverted-hull" }: {
    config: PetCombatModelConfig;
    frame: MutableRefObject<PetModelFrame>;
    element?: string;
    showIdentity?: boolean;
    surfaceTreatment?: PetModelSurfaceTreatment;
    signature?: PetSignaturePerformance;
    quality?: PetVisualQualityConfig;
    /** Warfront keeps one animated rig and draws its action contour in the
     * surface shader; two-fighter stages retain the larger inverted hull. */
    silhouette?: PetModelSilhouette;
}) {
    return (
        <LoadedPetModel3D
            config={config}
            frame={frame}
            element={element}
            showIdentity={showIdentity}
            surfaceTreatment={surfaceTreatment}
            signature={signature}
            quality={quality}
            silhouette={silhouette}
        />
    );
}
