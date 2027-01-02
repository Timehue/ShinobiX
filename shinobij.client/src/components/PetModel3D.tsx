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
import { companionAnimations, paintedPetUrl } from "../lib/companion-animation";
import { paintPetMesh, petPigment } from "../lib/pet-painted-surface";
import { advanceCombatBodyYaw, crossingBodyYaw, attackClipWindow, petDashLanding, petReactionWindow, motionOwnsLocomotion, petDeathChoreography, petLocomotionUsesGallop, resolveCombatBodyFacing, resolveCombatBodyYaw } from "../lib/pet-combat-performance";
import { petHeroBodyPose, type PetHeroMoveStyle } from "../lib/pet-hero-moves";
import { petPresentationTransform, stablePetModelPresentationBounds } from "../lib/pet-model-bounds";
import type { PetModelSurfaceTreatment } from "../lib/pet-model-surface";
import type { PetSignaturePerformance } from "../lib/pet-signature-performance";
import { advancePetAnimationMixer, createPetAnimationEpoch, petAnimationBlend, preparePetAnimationPhase, retirePetAnimationMixer, synchronizePetAnimationEpoch, synchronizePetLocomotionPhase, transitionPetAnimation } from "../lib/pet-animation-lifecycle";
import { createPetAttackMotion, type PetRunFrame, type PetTravelFrame } from "../lib/pet-attack-motion";
import type { AttackCurve } from "../lib/pet-attack-stride";
import { createPetTurnSteps } from "../lib/pet-turn-steps";
import { createPetCombatRigMotion } from "../lib/pet-combat-rig-motion";
import { createArenaExpression, type ArenaReaction } from "../lib/pet-arena-expression";
import { petArenaStyle } from "../lib/pet-arena-style";
import { usesPetForepaw } from "../lib/pet-cast-sockets";
import { createPetSecondaryMotion } from "../lib/pet-secondary-motion";
import { INDIVIDUAL_PET_ANIMATION_MODEL_IDS } from "../lib/pet-proper-animation-assets";
import { disposePetModelResources } from "../lib/pet-model-resources";
import { createFinContact } from '../lib/pet-fin-contact';
import { createCoilBrace, createCoilGroundProbe, petModelGroundY } from '../lib/pet-model-ground-contact';
import { petTechniquePose, petTechniqueStyle, petTechniqueTake, type PetTechniqueStyle } from '../lib/pet-technique-pose';

export type PetModelMotion =
    | "idle"
    | "greeting"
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
    /** Inspection can request an authored stride at its native cadence.
     * In battle the movement speed and family still control the gait. */
    previewGait?: "walk" | "gallop";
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
    /** Time left for a standing step before the next takeoff. */
    turnWindow?: number;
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
    /** Only battle hosts with a live opponent and partner timeline opt in. */
    reaction?: ArenaReaction;
    /** Route length in this model's parent space, before its own fit scale. */
    attackTravel?: number;
    /** The same curved route as the root, including the return to formation. */
    attackCurve?: AttackCurve;
    /** Straight run between two ground marks. The replay position owns its phase. */
    crossing?: PetRunFrame;
    /** Use the same clock for a sidestep and the paws clearing the floor. */
    dodgeProgress?: number;
    /** Melee impact follows anticipation directly, without a travelling dash. */
    plantedStrike?: boolean;
    /** Normalized progress inside the host's current attack or hit reaction. */
    attackPhaseProgress?: number;
    /** Grasp while airborne. Only complete two-legged feather rigs consume it. */
    talonReach?: number;
    /** Extension of the striking hand, paw or curled tentacle. */
    fistReach?: number;
    /** Fraction of the bill's natural gape while sounding an elemental call. */
    billOpen?: number;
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
    painted: boolean;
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

function cachedPresentationBounds(source: THREE.Group, surface: THREE.Group, visualId: string, idle?: THREE.AnimationClip) {
    let byVisual = presentationBoundsByAsset.get(source);
    if (!byVisual) {
        byVisual = new Map();
        presentationBoundsByAsset.set(source, byVisual);
    }
    const cached = byVisual.get(visualId);
    if (cached) return cached;
    const measured = stablePetModelPresentationBounds(surface, idle);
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
    const painted = clips.some(clip => clip.name === "greeting");
    if (!painted) stylizeApprovedRig(surface, config);
    // Blue/red commonly field the same four source assets. Bounds are invariant
    // for a visualId, so CPU-skin/sort each cached GLTF once rather than eight
    // times on every StrictMode mount and reload.
    const idle = painted ? clips.find(clip => clip.name === "idle") : undefined;
    const presentationBounds = cachedPresentationBounds(source, surface, config.visualId, idle);
    const box = presentationBounds.fit;
    const flying = painted && !!surface.getObjectByName("bat_wing_upperL");
    const { size, offset, fitSize } = petPresentationTransform(presentationBounds, config.fit, flying);
    const scale = config.targetHeight / fitSize;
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
        if (painted) paintPetMesh(node, petPigment(), silhouette === "surface-ink" ? 1.2 : 1);
    });

    const outline = silhouette === "inverted-hull" && quality.outline && config.outlineScale > 1.001
        ? cloneSkeleton(surface) as THREE.Group
        : null;
    if (outline) {
        if (!painted) stylizeApprovedRig(outline, config);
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
        painted, surface, outline, offset, scale, materials, uniforms, clips, clipsByName,
        authoredCombatRig: isAuthoredCombatRig(config.visualId, clipsByName),
        quadrupedRig,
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
    if (frame.motion === "greeting") return findClip(clips, ["greeting", "idle_2", "idle"]);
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
        if (frame.previewGait && clips.has(frame.previewGait)) return clips.get(frame.previewGait)!;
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

type CombatAnimationFamily ="idle" | "entrance" | "locomotion" | "attack" | "dodge" | "hit" | "death" | "victory" | "guard" | "rest";

function combatAnimationFamily(frame: PetModelFrame): CombatAnimationFamily {
    if (frame.motion === "dead") return "death";
    if (frame.victorious) return "victory";
    if (frame.entranceProgress !== undefined && frame.entranceProgress < 1) return "entrance";
    if (frame.motion === "windup" || frame.motion === "strike" || frame.motion === "recover") return "attack";
    if (frame.motion === "dodge") return "dodge";
    if (frame.motion === "stagger") return "hit";
    if (frame.motion === "guard") return "guard";
    if (frame.motion === "rest") return "rest";
    if (frame.moving || frame.motion === "run" || frame.motion === "dash") return "locomotion";
    return "idle";
}

function LoadedPetModel3D({ config, frame, element, showIdentity = true, surfaceTreatment, signature, quality: qualityOverride, silhouette = "inverted-hull", poseBeforeEffects = false }: {
    config: PetCombatModelConfig;
    frame: MutableRefObject<PetModelFrame>;
    element?: string;
    showIdentity?: boolean;
    surfaceTreatment?: PetModelSurfaceTreatment;
    signature?: PetSignaturePerformance;
    quality?: PetVisualQualityConfig;
    silhouette?: PetModelSilhouette;
    /** Showdown reads posed surface vertices before drawing its attacks. */
    poseBeforeEffects?: boolean;
}) {
    const recallScene = usePetRecallController();
    const url = paintedPetUrl(config.url);
    const gltf = useGLTF(url) as { scene: THREE.Group; animations: THREE.AnimationClip[]; userData?: { characterMotion?: PetCharacterMotionBank; deathPoseRepair?: { revision?: string }; companionPaint?: { element?: string } } };
    const persistentAtlas = (ROSTER_VISUAL_ID.test(config.visualId) || RIGGED_STARTER_VISUAL_ID.test(config.visualId)) ? readPetGlbAtlas(url) : null;
    const fallbackQuality = useMemo(() => petVisualQuality(), []);
    const quality = qualityOverride ?? fallbackQuality;
    const prepared = useMemo(
        () => prepareModel(gltf.scene, config, companionAnimations(gltf.animations ?? []), quality, element, persistentAtlas, surfaceTreatment, silhouette),
        [gltf.scene, gltf.animations, config, quality, element, persistentAtlas, surfaceTreatment, silhouette],
    );
    const mixer = useMemo(() => prepared.clips.length ? new THREE.AnimationMixer(prepared.surface) : null, [prepared]);
    const outlineMixer = useMemo(() => prepared.clips.length && prepared.outline ? new THREE.AnimationMixer(prepared.outline) : null, [prepared]);
    const resourceLifetime = useRef({ generation: 0, mixer, outlineMixer, prepared });
    const animationEpoch = useMemo(() => createPetAnimationEpoch<CombatAnimationFamily>("idle"), []);
    const root = useRef<THREE.Group>(null);
    const body = useRef<THREE.Group>(null);
    const coilLift = useRef(0);
    const coilGround = useMemo(() => prepared.surface.getObjectByName("tail_flex_9")
        ? createCoilGroundProbe(prepared.surface) : null, [prepared]);
    const fins = useMemo(() => prepared.painted ? createFinContact(prepared.surface, prepared.outline) : undefined, [prepared]);
    const coilBrace = useMemo(() => coilGround ? createCoilBrace([prepared.surface, prepared.outline]) : null,
        [coilGround, prepared]);
    const aura = useRef<THREE.PointLight>(null);
    const lastMotion = useRef<PetModelFrame["motion"]>("idle");
    const runningSource = useRef<THREE.AnimationClip | null>(null);
    const authoredDeathRecoveryUntil = useRef(-Infinity);
    const technique = useRef<{ name?: string; kind?: string; casting: boolean; style: PetTechniqueStyle }>({ casting: false, style: 'neutral' });
    const motionStart = useRef(0);
    const lastVictorious = useRef(false);
    const victoryStart = useRef(0);
    const lastTimeline = useRef<number | null>(null);
    const facingInitialized = useRef(false);
    const lightColor = surfaceTreatment?.emissive ?? ELEMENT_LIGHT[String(element ?? "")] ?? "#c4b5fd";
    const bakedRigMotion = petHasBakedRigMotion(gltf.userData?.characterMotion);
    const affinity = gltf.userData?.companionPaint?.element ?? element;
    const secondary = useMemo(() => createPetSecondaryMotion(prepared.surface, prepared.outline, affinity, config.visualId),
        [prepared.surface, prepared.outline, affinity, config.visualId]);
    const attackMotion = useMemo(() => prepared.painted
        ? createPetAttackMotion(prepared.surface, prepared.clipsByName.get("idle"), config.visualId, config.profile)
        : null, [prepared, config.visualId, config.profile]);
    const expression = useMemo(() => prepared.painted
        ? createArenaExpression(prepared.surface, prepared.outline, config.visualId, attackMotion?.balance)
        : undefined, [prepared, config.visualId, attackMotion]);
    const pivot = useMemo(() => attackMotion
        ? createPetTurnSteps(prepared.surface, prepared.outline, attackMotion.groundedFeet)
        : null, [prepared, attackMotion]);
    const rigMotion = useMemo(() => createPetCombatRigMotion(
        [prepared.surface, prepared.outline], bakedRigMotion || INDIVIDUAL_PET_ANIMATION_MODEL_IDS.has(config.visualId), config.visualId,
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
        fins?.restore();
        coilBrace?.restore();
        pivot?.restore();
        secondary.restore();
        expression?.restore();
        rigMotion.restore();
        if (timelineReset) {
            authoredDeathRecoveryUntil.current = -Infinity;
            rigMotion.reset();
            expression?.reset();
            pivot?.reset();
            secondary.reset();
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
        // Painted winners raise their heads and unfurl their wings on the
        // skeleton. Keep the host celebration arc for the original rigs.
        const victoryP = Math.min(1, victoryAge / 0.72);
        const victoryArcShape = signatureDirection?.victory === "monolith" ? 0.28
            : signatureDirection?.victory === "prowl" ? 0.48
                : signatureDirection?.victory === "roar" ? 0.72
                    : signatureDirection?.victory === "soar" ? 1.25
                        : signatureDirection?.victory === "spiral" ? 1.05
                            : 0.86;
        const victoryArc = f.victorious && !attackMotion
            ? Math.sin(Math.PI * victoryP) * petVictoryArcHeight(config.targetHeight, config.profile, aquaticSeal) * (signatureDirection?.victoryLift ?? 1) * victoryArcShape
            : 0;
        const victoryLift = f.victorious ? 1 - Math.pow(1 - Math.min(1, victoryAge / 0.48), 3) : 0;
        const avianDive = config.profile === "avian" && f.motion === "dash";
        const timedDash = f.motion === "dash" && f.contactPose && !f.casting && attackMotion
            && !f.victorious && (f.entranceProgress ?? 1) >= 1 ? f.attackPhaseProgress : undefined;
        const fittedPath = f.attackTravel !== undefined;
        const landing = timedDash === undefined ? null : petDashLanding(timedDash, fittedPath || !!coilGround);
        // The fitted take follows the same footfalls from launch to impact.
        // A caller without a path can still blend in from its running loop.
        const clipFrame = landing ? { ...f, motion: "windup" as const } : f;
        const family = combatAnimationFamily(clipFrame);
        const sidestep = family === "dodge" && config.profile !== "avian" && attackMotion?.groundedFeet.length;
        const crossing = (family === "locomotion" || sidestep) && attackMotion ? f.crossing : undefined;
        // The route is fixed even if a missed frame limits how far the
        // body can turn. Resolve that bearing before posing the legs.
        let crossingYaw: number | undefined, bendYaw: number | undefined, bearingOffset = 0;
        if (crossing && f.maxTurnPerFrame !== undefined && f.turnRate !== undefined) {
            const goal = resolveCombatBodyYaw(f.faceX, f.faceZ, config.yawOffset);
            crossingYaw = facingInitialized.current
                ? crossingBodyYaw(r.rotation.y, goal, crossing.time * crossing.steps,
                    presentationDelta, f.turnRate, f.maxTurnPerFrame)
                : goal;
            bearingOffset = goal - crossingYaw;
        }
        const utility = family === "guard" || family === "rest";
        // The painted skeleton can fold from this pet's actual posture.
        // An older rig with its own calibrated collapse keeps its root track.
        const terminalTake = !attackMotion && gltf.userData?.deathPoseRepair?.revision === '20261021-azure-terminal-collapse-v3';
        const folding = family === "death" && !!attackMotion;
        const fitted = (folding || family === "attack" || family === "hit" || !!crossing || utility || family === "victory") && attackMotion;
        const reacting = !!fitted && family === "hit";
        const bakedSupport = !!fitted || petBakedSupportOwnsBody(f, config.profile, gltf.userData?.characterMotion, aquaticSeal);
        const avianDiveP = avianDive ? timedDash ?? Math.min(1, motionAge / 0.58) : 0;
        const avianDiveArc = avianDive && !fittedPath ? Math.sin(Math.PI * avianDiveP) * config.targetHeight * 0.19 : 0;
        // A dodge is one readable launch-and-land phrase. The presentation track
        // holds the state for ~0.44 s; matching that window prevents the model from
        // finishing its hop halfway through the lateral escape and skating to rest.
        const dodgeP = f.dodgeProgress ?? Math.min(1, motionAge / 0.42);
        const dodgeArc = f.motion === "dodge" ? Math.sin(Math.PI * dodgeP) : 0;
        // The previous pass calculated a dodge arc but never applied it to root
        // height. That left a lateral position change with only a body tilt—the
        // exact visual signature of a teleport/glitch. Every dodge now has one
        // planted launch, airborne read, and landing; seals stay lower than paws.
        const dodgeHeight = crossing ? 0 : dodgeArc * config.targetHeight * (aquaticSeal ? 0.075 : config.profile === "heavy" ? 0.085 : 0.13) * (signatureDirection?.dodgeLift ?? 1);
        if (technique.current.name !== f.moveName || technique.current.kind !== f.moveKind || technique.current.casting !== f.casting) {
            const tackle = f.contactPose && !f.casting && f.moveName === "Tackle" ? petArenaStyle(config.visualId)?.take : undefined;
            const paw = f.casting && f.moveName && usesPetForepaw(config.visualId,
                { moveName: f.moveName, moveKind: f.moveKind ?? "damage", delivery: "ranged" });
            technique.current = { name: f.moveName, kind: f.moveKind, casting: f.casting,
                style: paw ? "sweep" : tackle ?? petTechniqueStyle(f.moveName, f.casting, f.moveKind) };
        }
        if (mixer) {
            const source = crossing ? findClip(prepared.clipsByName, ["gallop", "swimming_fast", "walk"])
                : combatClip(prepared.clipsByName, clipFrame, config.profile, animation.activeClip ? normalizedClipName(animation.activeClip) : '', technique.current.style);
            // A dropped frame may skip the last landing key. Return the
            // outgoing take to the ground before fading to the next pose.
            if (!crossing && runningSource.current && attackMotion) {
                attackMotion(runningSource.current, false, { distance: 1, time: 1, steps: 1 });
                runningSource.current = null;
            }
            if (crossing && source) runningSource.current = source;
            const atContact = f.contactPose === true && !(fitted && f.casting);
            const reaction = reacting ? petReactionWindow(f.attackPhaseProgress) : null;
            const phaseWindow = family === "victory" ? null : fitted && utility && f.attackPhaseProgress !== undefined
                ? { start: 0, end: 1 }
                : landing ?? reaction ?? attackClipWindow(f.motion, atContact, !!fitted && !f.casting && !!f.plantedStrike);
            const travelling = !reacting && atContact && !f.plantedStrike && !f.casting;
            const travel: boolean | PetTravelFrame = crossing ? {
                ...crossing, distance: crossing.distance / prepared.scale,
                angle: (crossing.angle ?? 0) + bearingOffset,
            }
                : travelling && phaseWindow && f.attackTravel !== undefined && f.attackPhaseProgress !== undefined
                ? { distance: f.attackTravel / prepared.scale,
                    time: THREE.MathUtils.lerp(phaseWindow.start, phaseWindow.end, f.attackPhaseProgress) }
                : travelling;
            if (source && fitted && f.attackCurve && !crossing && typeof travel === "object") {
                travel.bend = fitted.bend(f.attackCurve, travel.distance, travel.time);
                if (travel.bend) bendYaw = travel.bend.yaw + config.yawOffset;
            }
            const clip = source && fitted && (!(utility || family === "victory") || source.name === family)
                ? fitted(source, family === "attack" && f.casting, travel) : source;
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
            const contactTransition = atContact && (f.motion === "strike" || (f.motion === "stagger" && !reacting));
            // A continuous, externally timed performance keeps its blend
            // across all three phases. Only a real contact re-cues it.
            const enteringAttackPhase = !!phaseWindow && motionChanged
                && (!fitted || f.attackPhaseProgress === undefined || contactTransition);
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
                const transition = reacting ? .06 : oneShot ? .1 : .22;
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
            const locomotionRate = f.previewGait && family === "locomotion" ? 1 : authoredCombatRig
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
            if (crossing && animation.activeAction) {
                const cycle = (crossing.time * crossing.steps) % 1;
                preparePetAnimationPhase(animation.activeAction, 0, 1, cycle);
                if (animation.activeOutlineAction && outlineMixer) {
                    preparePetAnimationPhase(animation.activeOutlineAction, 0, 1, cycle);
                }
            } else if (phaseWindow && f.attackPhaseProgress !== undefined && animation.activeClip && animation.activeAction) {
                // Seek only the active take, leaving mixer time free to finish
                // crossfades. Wall-clock playback otherwise parks at the end of
                // a windup, then skips recovery when the user selects Fast.
                preparePetAnimationPhase(animation.activeAction, phaseWindow.start, phaseWindow.end, f.attackPhaseProgress);
                if (animation.activeOutlineAction && outlineMixer) {
                    preparePetAnimationPhase(animation.activeOutlineAction, phaseWindow.start, phaseWindow.end, f.attackPhaseProgress);
                }
            }
            // The first sample can already be a fraction of a cell away.
            // Fading in the leg correction would drag the launch foot along.
            const blend = crossing && attackMotion?.groundedFeet.length ? 1 : landing?.blend ?? reaction?.blend;
            advancePetAnimationMixer(mixer, presentationDelta, blend);
            if (outlineMixer) advancePetAnimationMixer(outlineMixer, presentationDelta, blend);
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
        const talonReach = rigMotion.hasTalons ? f.talonReach ?? 0 : 0;
        rigMotion.apply({
            motion: f.motion, billOpen: f.billOpen, talonReach, talonDive: !f.casting,
            fistReach: f.fistReach, timeline, delta: presentationDelta, phase: gaitPhaseInClip,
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
        const authoredTerminalDeath = dead && terminalTake;

        // Ordinary runners face along their path. A crossing supplies the
        // bearing of the body separately from the direction of the steps.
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
        const turning = pivot && facingInitialized.current && !running && !f.moving && !entering
            && !dead && !dodge && !f.victorious && !crossing && bendYaw === undefined;
        if (!turning) pivot?.reset();
        // A blow can arrive before the recorded stagger starts, or halfway
        // through a turn. Brace on the current prints until the hit clears.
        if (faceLength > 0.01 && !f.freezeFacing && !(turning && stagger)) {
            const wantedYaw = resolveCombatBodyYaw(lookX, lookZ, config.yawOffset);
            const yawError = Math.atan2(Math.sin(wantedYaw - r.rotation.y), Math.cos(wantedYaw - r.rotation.y));
            turnBank = authoredCombatRig && running ? THREE.MathUtils.clamp(-yawError * 0.1, -0.075, 0.075) : 0;
            const committedFacing = f.motion === "windup" || f.motion === "strike" || f.motion === "recover";
            // An attack is never allowed to begin with the model's back to its
            // target. Large discontinuities are corrected during anticipation;
            // smaller turns remain smoothly animated so ordinary movement never
            // snaps or jitters between competing travel/target headings.
            // The curve solve already turns the body in flight. Smoothing
            // it a second time would keep rotating the paws after landing.
            if (!facingInitialized.current || crossing?.angle !== undefined || bendYaw !== undefined) {
                r.rotation.y = bendYaw ?? crossingYaw ?? wantedYaw;
                facingInitialized.current = true;
            } else if (turning && pivot) {
                r.rotation.y = pivot.advance(r.rotation.y, wantedYaw, presentationDelta, f.maxTurnPerFrame, f.turnWindow);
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
        // Coils spring from the neck. A pounce at the root lifts the tail as well.
        const actionLift = idle || bakedSupport || coilGround ? 0 : heroPose.lift;
        const rootHeight = authoredTerminalDeath || folding ? 0 : bob + talonReach * config.targetHeight * .22 + dodgeHeight + avianDiveArc + victoryArc + actionLift + utilityLift + entryLift + (dead ? deathPose.lift - deathPose.sink : 0);
        // The floor correction belongs to one evaluated pose. Keeping it
        // in the blend made tightly curled animals bob after every cast.
        r.position.y -= coilLift.current;
        coilLift.current = 0;
        // A timed dodge and the talon grasp already ease in and out with
        // the ground path. A second damper would leave a landing airborne.
        const timedLift = (dodge && f.dodgeProgress !== undefined)
            || ((fittedPath || f.plantedStrike) && rigMotion.hasTalons && fitted);
        r.position.y = timedLift ? Math.max(0, rootHeight)
            : THREE.MathUtils.lerp(r.position.y, dead ? rootHeight : Math.max(0, rootHeight), petAnimationBlend(presentationDelta, avianDive || dodge || dead ? 18 : 12));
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
        // The neck bones sell a serpent's wind-up. Pitching the entire
        // extended coil around the chest also drives its tip underground.
        // Present the feet first. Tilting from the root keeps the beak
        // behind the extended legs when the wings brake over the target.
        // The source axes differ across birds. Tip back along the
        // corrected forward direction even when the rig faces rearward.
        const talonPitch = (f.casting ? .22 : .56) * talonReach;
        const attackPitch = (bakedSupport ? 0 : (authoredPitch * bodyAccent + techniquePose.pitch) * (coilGround ? .18 : 1))
            - (talonPitch ? talonPitch * Math.cos(config.yawOffset) : 0);
        b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, authoredTerminalDeath ? 0 : attackPitch, petAnimationBlend(presentationDelta, dead ? 4 : 15));
        b.rotation.y = THREE.MathUtils.lerp(b.rotation.y, bakedSupport || authoredTerminalDeath ? 0 : (heroPose.yaw + personalityYaw + entryYaw + victoryYaw) * bodyAccent + techniquePose.yaw, petAnimationBlend(presentationDelta, 13));
        const attackRoll = (bakedSupport ? 0 : authoredRoll * bodyAccent + techniquePose.roll) - (talonPitch ? talonPitch * Math.sin(config.yawOffset) : 0);
        b.rotation.z = THREE.MathUtils.lerp(b.rotation.z, authoredTerminalDeath ? 0 : attackRoll, petAnimationBlend(presentationDelta, 11));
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
        if (f.reaction && expression) expression.apply({
            ...f.reaction, time: personalityTime, dt: presentationDelta,
            motion: f.motion, action: f.attackPhaseProgress ?? 0, arrival: entranceP,
            won: !!f.victorious, celebration: victoryP,
            looking: resolveCombatBodyYaw(f.faceX, f.faceZ, config.yawOffset) - r.rotation.y,
        });
        secondary.apply({
            time: personalityTime, delta: presentationDelta,
            drive: dashDrive + .92 * contactPunch * signatureStrike + .61 * attackPulse + .42 * dodgeArc,
            charge: windup + (f.casting ? .38 : 0) + .36 * guardPlant,
            recoil: recoilWeight * signatureRecoil + .54 * dashBrake + .47 * entryLand
                + .56 * (f.reaction?.protect ?? 0) + .32 * (f.reaction?.acknowledge ?? 0),
            resting: !!resting, fallen: !!dead,
            travelClip: activeName === "idle" || activeName === "walk" || activeName === "gallop" || activeName === "greeting",
        });
        if (turning) pivot.apply(r);
        const authoredCollapseContact = terminalTake && (dead || timeline < authoredDeathRecoveryUntil.current);
        if (authoredCollapseContact || (!folding && dead && authoredCombatRig && deathPose.fall > 0.3)) {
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

        if ((coilGround || fins) && (!dead || folding) && !authoredCollapseContact && r.parent) {
            const planted = !entering && !dodge && (!f.victorious || !!fitted);
            if (planted && (fitted || guard || resting || f.motion === "dash")) {
                coilBrace?.apply(r.parent);
            }
            // Match the visible underside after the stroke and any secondary
            // motion. The coiled body then settles on the resulting contact.
            fins?.apply();
            if (coilGround) {
                coilLift.current = coilGround(r.parent, planted);
                r.position.y += coilLift.current;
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
        const swim = aquaticSeal && !skeletal ? ((running ? 0.12 : 0.022) + (strike ? 0.07 : 0) + (dodge ? 0.055 : 0)) / prepared.scale : 0;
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
    }, poseBeforeEffects ? -2 : 0);
    /* eslint-enable react-hooks/immutability */

    return (
        <group ref={root}>
            <group ref={body}>
                {prepared.outline && (
                    <group scale={prepared.scale * config.outlineScale}>
                        <primitive object={prepared.outline} position={prepared.offset} dispose={null} />
                    </group>
                )}
                <group scale={prepared.scale}>
                    <primitive object={prepared.surface} position={prepared.offset} dispose={null} />
                </group>
                {/* Painted rigs already carry articulated elemental tails and
                    plumes. The older orbiting shapes would cross the
                    painted silhouette and read as a second release. */}
                {showIdentity && !prepared.painted && <PetIdentityEffects3D config={config} frame={frame} quality={quality} elementColor={lightColor} signature={signature} />}
            </group>
            {quality.dynamicPetLight && <pointLight ref={aura} color={lightColor} intensity={0} distance={3.2} decay={2} position={[0, config.targetHeight * 0.55, 0]} />}
        </group>
    );
}

/** The yard and arena share the same painted body, skeleton and combat takes. */
export function PetModel3D({ config, frame, element, showIdentity = true, surfaceTreatment, signature, quality, silhouette = "inverted-hull", poseBeforeEffects = false }: {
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
    /** Showdown reads posed surface vertices before drawing its attacks. */
    poseBeforeEffects?: boolean;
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
            poseBeforeEffects={poseBeforeEffects}
        />
    );
}
