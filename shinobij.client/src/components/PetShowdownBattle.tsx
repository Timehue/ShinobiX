import { declaredTechnique, describeShowdownBeat } from "../lib/showdown-event-text";
import { useFullScaleViewport } from "../lib/mobile-ui-scale";
import { type DisplayEntry, MatchupBadge, TeamPanel } from './pet-showdown/team-panel';
import { journeyWildBattlePlace, journeyBattlePlace, type JourneyBattlePlace } from '../lib/journey-battle-place';
import { ELEMENT_TINT, elementCrest, KIND_FAMILY } from './pet-showdown/presentation-tokens';
/*
 * PetShowdownBattle — the cinematic playback layer for Pet Showdown.
 *
 * The battle is resolved ON THE SERVER (api/_pet-showdown/engine.ts): this
 * component only (1) collects one round of commands through the command deck, (2) POSTs them, and (3) plays back the returned turn script
 * beat by beat — camera cuts, lunges, projectiles, damage numbers, banners.
 * It never computes a combat number; every figure on screen arrived in an event.
 *
 * Presentation is the product here (the Stadium lesson): one action at a time,
 * each sold with a camera move, a windup→strike→recover clip, an impact flash,
 * a popped damage number and an effectiveness banner. The 3D layer is the
 * proven Coliseum stack — PetModel3D + PetModelBoundary + the projectile visual
 * spec — driven by per-fighter PetModelFrame refs.
 *
 * Fullscreen overlay contract (project rule): portals to document.body with the
 * .pet-combat-takeover class, locks body scroll via .pet-combat-active, and
 * reports the two SEPARATE lifted signals (fullscreen presentation vs
 * unresolved battle) through callbacks the host screen owns.
 */

import { ARENA_CEILING, arenaWallProfile, createShowdownTerrace } from "../lib/showdown-terrace";
import { Suspense, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { JourneySpriteView } from '../screens/first-pact/use-journey-options';
import { createPortal } from "react-dom";
// This battle is reused by route-scoped replay hosts (Pet Arena, Ladder, war
// records), so its presentation contract must travel with the component. If
// only the PetShowdown screen imports this sheet, a fresh load into another
// host mounts a transparent takeover with native-size portrait artwork.
import "../screens/PetShowdown.css";
import "../styles/pet-tactics.css";
import "../styles/pet-arena-presentation.css";
import "../styles/pet-battle-theme.css";
import "../styles/layout/adaptive-stages.css";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RendererRetirement } from "./RendererRetirement";
import { Billboard, Html, Sparkles, useGLTF } from "@react-three/drei";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { coverVacantShowdownLights, createShowdownWarmup, prepareShowdownReserve } from "../lib/showdown-lighting";
import { SHOWDOWN_POST_SHADER } from "../lib/showdown-post";
import { createShowdownLightShaftMaterial } from "../lib/showdown-light-shafts";
import { createShowdownTimerScope } from "../lib/showdown-timers";
import { useShowdownPointGeometry } from "./use-showdown-point-geometry";
import { petBloomEnabled } from "../lib/pet-coliseum-flag";
import * as THREE from "three";
import { PetModel3D, DEFAULT_PET_MODEL_FRAME, type PetModelFrame } from "./PetModel3D";
import { playArenaMove, playArenaHit, arenaCall } from "../lib/arena-sounds";
import { primeArenaSounds } from "../lib/pet-combat-sounds";
import { directArenaMove } from "../lib/arena-direction";
import { arenaActionDuration, petArenaStyle } from "../lib/pet-arena-style";
import { calibratePetMouth, createPetMouthTracker, petCastModelName } from "../lib/pet-mouth-anchor";
import { petIdleMouth, usesPetBill, usesPetFist, usesPetTalons } from "../lib/pet-cast-sockets";
import { measurePetWard, PET_WARD_BASE, PET_WARD_MIN_RADIUS, petWardFit, releasePetWard } from "../lib/pet-ward-fit";
import { PetCollarAura } from './PetCollarAura';
import { petModelVariantSurface } from '../lib/pet-visual-variant';
import type { PetModelSurfaceTreatment } from '../lib/pet-model-surface';
import { PetModelBoundary } from "./PetModelBoundary";
import { alternateBattleModel } from "../lib/pet-warfront-model-lod";
import { warfrontImpostorAtlasUrl } from "../lib/pet-warfront-impostor-url";
import { placeBattleAtlas } from "../lib/pet-warfront-release";
import { showdownAtlasFrame, showdownAtlasSign } from "../lib/pet-showdown-atlas";
import { paintedPetUrl } from "../lib/companion-animation";
import { preloadPetGlbAtlas } from "../lib/pet-glb-atlas";
import { WildBindingArenaFx, type WildBindingCinematic } from "./WildBindingArenaFx";
import { PetSwitchSealFx } from "./pet-showdown/pet-switch-seal-fx";
import { PetSummon3D } from "./PetSummon3D";
import { withPetSceneRecall, usePetRecallController, usePetSceneIsRecalling } from './PetSceneRecall';
import { advanceShowdownPresence, type ShowdownPresence } from "../lib/pet-summon-presentation";
import { useBattleFrameloop } from "../lib/use-battle-frameloop";
import { petWebGlMode } from "../lib/pet-webgl-capability";
import { PetGraphicsQualityControl } from "./PetGraphicsQualityControl";
import { prisonDuelArt } from "../../../shared/drowned-prison";
import { deepDuelArt } from "../../../shared/deep-shrine";
import { riftDuelArt } from "../../../shared/rift-guardians";
import { petCombatModel, showdownFighterIdentity, type PetCombatModelConfig } from "../lib/pet-3d-models";
import { petDuelModelCalibration } from "../lib/pet-duel-model-presentation";
import { PET_WINDUP_BOUNDS } from "../generated/pet-windup-bounds";
import { PetGroundMark } from "./PetGroundMark";
import { createGuardSurface, guardFragment, guardVertex } from "../lib/pet-guard-surface";
import { collectPetFootPads, createPetPadProjection, type PetFootPad } from "../lib/pet-foot-pads";
import { petHeroMoveStyle, type PetHeroMoveStyle } from "../lib/pet-hero-moves";
import {
    ScarLayer, ResidueFx, ClimateLayer, KindAccentFx, CastLightFx, StreakBurstFx, DebrisFx,
    type BattleScar, type ResidueSpawn, type ClimateState, type StreakBurstSpawn,
} from "./PetShowdownVfx3d";
import type { KindAccentSpawn } from "../lib/arena-move-accents";
import { petBattlefieldArt } from "../lib/pet-battle-anim";
import { petScenicPortraitImage } from "../lib/pet-scenic-portrait";
import { startBattleMusic, stopBattleMusic, setBattleMusicIntensity } from "../lib/pet-music";
import { playPetSfx, petHaptic } from "../lib/pet-sfx";
import { playGameSfx, usesNativeDuelAudio } from "../lib/game-audio";
import { appendCapped, petDuelImpactStrength } from "../lib/pet-duel-presentation";
import { companionsWhoFought, companionToReplace, entranceHoldMs, promptablePets } from "../lib/showdown-turn";
import { ALLY_MOVE_KINDS, SELF_MOVE_KINDS, showdownCritChance, showdownMatchupElement } from "../lib/showdown-hud";
import { showdownMoveAvailability } from "../lib/showdown-move-availability";
import { showdownActionTargetId, showdownContactEffectKind, showdownImpactPaint, showdownProjectilePath } from "../lib/showdown-contact-vfx";
import { moveContactPaint } from "../lib/showdown-vfx-map";
import { prefersReducedMotion } from "../lib/device-tier";
import {
    ShowdownVfxLayer,
    ShowdownSetPieceLayer,
    StatusAuraFx,
    BeatDrivenVfx,
    SuperPillar,
    castFlipbookKey,
    impactFlipbookKey,
    vfxElementTint as elementVfxTint,
    type VfxSpawn,
    type SetPieceSpawn,
    type PillarDrive,
} from "./PetShowdownVfx";
import { ShowdownIcon, type ShowdownIconName } from "./icons/ShowdownIcon";
import { SceneAmbience } from "./SceneAmbience";
import type { Biome, WeatherType } from "../types/core";
import { GameArtIcon, type GameArtIconKind } from "./GameArtIcon";
import { fitDistance, framedExtent, SHOWDOWN_PORTRAIT_FRAMING, showdownBackdropOffset, showdownWallRepeat, showdownCameraBlend, showdownFov, showdownPortraitComposition, showdownSkyInset, shotWeight, type ShotWeight } from "../lib/showdown-camera";
import { journeyOrderCamera, journeyOrderLens, journeyRankSlot } from "../screens/first-pact/journey-camera";
import { resolveOpponentFacing } from "../lib/pet-combat-performance";
import { fieldSwitch, formationProgress, FORMATION_SPEED, lineupAfterSwitch, lineupFromState, lineupPets, usesPairedLanes, type Lineup } from "../lib/pet-showdown-lineup";
import { pairedShowdownOpponentId, showdownFocusId, showdownLaneFacing, showdownSlotLane } from "../lib/pet-showdown-facing";
import {
    showdownBodyRadius,
    showdownAttackRhythm,
    showdownAttackPhase,
    showdownCastRelease,
    showdownTalonCastReach,
    showdownCastExtension,
    showdownCastGather,
    showdownFistExtension,
    showdownContactDepth,
    showdownStrikeExtension,
    showdownCoiledStriker,
    showdownRecoveryLift,
    showdownCinematicImpulse,
    showdownDodgeLanding,
    showdownDodgeStep,
    showdownCoverReach, showdownCoverPhase,
    showdownDodgePhase,
    showdownMeleeContact,
    showdownMeleeDrive,
    showdownMeleeRoute,
    showdownRoutePoint,
    type ShowdownMeleeRoute,
    type ShowdownSwitchCue,
    showdownPerformanceVariant,
    showdownReactionAge,
    showdownReactionRecoil,
    showdownRarityScale,
} from "../lib/pet-showdown-choreography";
import { showdownBeatProgress, showdownDodgeCues, showdownImpactClock, showdownPresentationQueue, type ShowdownImpactClock } from "../lib/showdown-playback";
import { buildMovePresentations, resolveMovePresentation, showdownTechniqueHitIds, type MovePresentation } from "../lib/showdown-move-presentation";
import { showdownArrivalClearance, showdownLaneCut, showdownRushCamera, showdownRushFrame, showdownCoverCamera, showdownSignatureCamera, showdownExchangeCamera, showdownPairCommandExtent, showdownPairCommandFrame, showdownPairFieldFov, showdownPairMark, showdownPairOverview, showdownTechniqueCamera, showdownWardFrame, showdownWindupCamera, showdownWinnersCamera } from "../lib/showdown-camera";
import { petSignaturePerformance, type PetSignaturePerformance } from "../lib/pet-signature-performance";
import {
    PET_VISUAL_QUALITY_PRESETS,
    softwareBattleDpr,
    petVisualQuality,
    savePetVisualQuality,
    type PetVisualQuality,
    type PetVisualQualityConfig,
} from "../lib/pet-visual-quality";
import { showdownBondsFor, showdownGaugePercent, SHOWDOWN_ELEMENT_BEATS, SHOWDOWN_GUARD_COST, SHOWDOWN_GUARD_MULT, SHOWDOWN_REST_PCT, SHOWDOWN_METER_ON_GUARDED_HIT, SHOWDOWN_METER_ON_HIT_TAKEN, SHOWDOWN_WEATHER_BOOST, SHOWDOWN_WEATHER_DAMPEN, SHOWDOWN_WEATHER_ROUNDS } from "../../../shared/pet-showdown-contract";
import type { Pet } from "../types/pet";
import type {
    ShowdownCommand,
    ShowdownEvent,
    ShowdownPetView,
    ShowdownStateView,
    ShowdownTurnResponse,
    ShowdownTurnResult,
} from "../lib/pet-showdown-api";

// ─── Staging constants ───────────────────────────────────────────────────────

// Staging (owner note: "give the pets a little space — they're just standing
// there really close together"): allies stand a full body apart, the lines a
// touch further from each other, and each slot staggers off the baseline so a
// team reads as individuals taking the field, not a queue.
const TRANSPARENT_UNLIT_PROPS = { transparent: true, toneMapped: false } as const;

const PLAYER_Z = 4.1;
const ENEMY_Z = -4.1;

const SLOT_SPACING = 3.6;
const FLOOR_Y = 0;

// Painted stages are stable across both seats and replays.
// Crowd-integrated backdrops were tried (round 34) and REVERTED by owner
// ruling (2026-08-13): the painted spectators read as blobs in close-ups.
// The stages keep the original scenery art; the crowd exists only as the
// confetti-eruption moments.
const JourneySpriteBattle = lazyWithRetry(()=>import('../screens/first-pact/JourneySpriteBattle'));
const STAGES = {
    coliseum: {
        floor: new URL("../assets/coliseum/coliseum-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/coliseum-bg.webp", import.meta.url).href,
        ember: "#ff7a35", ambient: "#8fc7ff",
    },
    grove: {
        floor: new URL("../assets/coliseum/grove-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/grove-bg.webp", import.meta.url).href,
        ember: "#9fe7a0", ambient: "#bfe9c9",
    },
    frost: {
        floor: new URL("../assets/coliseum/frost-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/frost-bg.webp", import.meta.url).href,
        ember: "#9fd8ff", ambient: "#cfe9ff",
    },
    storm: {
        floor: new URL("../assets/coliseum/storm-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/storm-bg.webp", import.meta.url).href,
        ember: "#ffe24a", ambient: "#9aa7d8",
    },
    volcano: {
        floor: new URL("../assets/coliseum/volcano-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/volcano-bg.webp", import.meta.url).href,
        ember: "#ff5a2c", ambient: "#ffb08a",
    },
    cascade: {
        floor: new URL("../assets/coliseum/cascade-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/cascade-bg.webp", import.meta.url).href,
        ember: "#8bf9ff", ambient: "#acdcfa",
    },
    wisteria: {
        floor: new URL("../assets/coliseum/wisteria-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/wisteria-bg.webp", import.meta.url).href,
        ember: "#ffb178", ambient: "#ffe2ff",
    },
    sunscar: {
        floor: new URL("../assets/coliseum/sunscar-floor.webp", import.meta.url).href,
        bg: new URL("../assets/coliseum/sunscar-bg.webp", import.meta.url).href,
        ember: "#ffe6ae", ambient: "#cfe6ff",
    },
} as const;
type StageKey = keyof typeof STAGES;
const STAGE_KEYS = Object.keys(STAGES) as StageKey[];

/** The stage painted most like each land, for a fight that happens out in the world. */
const LAND_STAGE: Record<Biome, StageKey> = { forest: "grove", snow: "frost", volcano: "volcano", shadow: "storm", central: "coliseum" };

function stageForSession(sessionId: string): StageKey {
    let hash = 0;
    for (let i = 0; i < sessionId.length; i++) hash = (hash * 31 + sessionId.charCodeAt(i)) | 0;
    return STAGE_KEYS[Math.abs(hash) % STAGE_KEYS.length];
}

/** Move kinds collapse onto a smaller set of marks than there are kinds: the
 *  four directional control kinds share one glyph, and burn/dot are one idea.
 *  `aegis` (a held object, flat soak) and `veil` (a field over you) are
 *  deliberately NOT the same mark — that distinction is why the column exists. */
const MOVE_CREST: Record<string, GameArtIconKind> = {
    Fire: "elementFire", Water: "elementWater", Earth: "elementEarth",
    Wind: "elementWind", Lightning: "elementLightning",
};

function moveIcon(glyph: ShowdownIconName, element?: string): GameArtIconKind {
    switch (glyph) {
        case "aegis": case "brace": case "veil": return "roleDefender";
        case "mend": case "breath": return "healer";
        case "rotate": case "haste": return "speed";
        case "signature": return "scroll";
        default: return MOVE_CREST[element ?? ""] ?? "attack";
    }
}

const KIND_GLYPH: Record<string, ShowdownIconName> = {
    damage: "strike", crush: "crush", lifesteal: "siphon", wound: "rend",
    burn: "pyre", dot: "pyre",
    stun: "bind", freeze: "frost", confuse: "daze",
    slow: "drag", movelock: "drag", push: "drag", pull: "drag",
    // These three fell through to the "strike" fallback, so the two headline
    // variety techniques and the new rotation all wore the plain-attack mark:
    // a weather-setter advertised itself as a hit. `pivot` takes the switch
    // mark because that is literally what it does; `protect` braces.
    pivot: "rotate", protect: "brace",
    mark: "mark", taunt: "provoke",
    heal: "mend", cleanse: "mend", shield: "aegis", guard: "aegis", barrier: "veil", absorb: "veil",
    buff: "wax", debuff: "wane", haste: "haste", move: "haste", rest: "breath",
};

/** The mark a technique wears. Weather is the one kind whose identity IS its
 *  element — it turns the arena to that sky — so it wears the element crest
 *  instead of a fixed glyph. Everything else reads from the table, and an
 *  unmapped kind still falls back to the plain strike. */
function kindGlyph(kind: string, element?: string): ShowdownIconName {
    if (kind === "weather" && element) return elementCrest(element);
    return KIND_GLYPH[kind] ?? "strike";
}

/** A weather technique turns the arena's sky, and it uses the SAME weather the
 *  overworld already runs (SceneAmbience) rather than a second private system:
 *  a Water sage makes it rain on the field exactly like rain in a sector, and a
 *  Lightning sage brings the same thunderstorm with sheet lightning above the arena.
 *
 *  The pairing is the element's real-world weather, which is also the one that
 *  reads as "this is boosting that element":
 *    Water     -> rain          Lightning -> thunderstorm
 *    Fire      -> desertHaze (drought shimmer)
 *    Wind      -> tornado       Earth     -> ashfall (driving dust)
 *  The in-scene tint and light stay with ClimateLayer; this is the sky. */
const ELEMENT_WEATHER: Record<string, { weather: WeatherType; biome: Biome }> = {
    // SceneAmbience always draws a BIOME particle underneath the weather, so
    // the biome is picked to suit the element rather than left on the default
    // (which sprinkled neutral motes through every sky). The pair is what sells
    // it: embers under drought haze read as a furnace, leaves under a gale read
    // as wind you can see.
    Water: { weather: "rain", biome: "central" },
    Lightning: { weather: "thunderstorm", biome: "central" },
    Fire: { weather: "desertHaze", biome: "volcano" },
    Wind: { weather: "tornado", biome: "forest" },
    Earth: { weather: "ashfall", biome: "central" },
};

type ActionEvent = Extract<ShowdownEvent, { t: "action" }>;

/** The word that pops over a pet when its battle consumable fires. */
const CONSUMABLE_CALLOUT: Record<Extract<ShowdownEvent, { t: "consumable" }>["effect"], string> = {
    dodge: "DODGED!",
    mitigate: "SOFTENED!",
    endure: "ENDURED!",
    thorns: "THORNS!",
    lifeline: "LIFELINE!",
    cleanse: "CLEANSED!",
};

/** mulberry32 — module-level so render-scope closures never reassign
 *  captured variables (react-compiler immutability rule). */
function sceneRand(seed: number): () => number {
    let a = (seed >>> 0) || 1;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function beatDurationMs(event: ShowdownEvent, speed: number, reducedMotion: boolean, visualId?: string): number {
    // Staged casts (signatures and heavies — the ones that earn a volumetric
    // set-piece) own their WHOLE choreography: the piece spawns at the shared
    // attack rhythm's contact point and runs 2100/1150ms, so the beat must hold
    // point + the full piece + a settle breath of stillness before the next
    // actor winds up. 3300 used to end a super beat 600ms before the tsunami
    // finished landing — the next move attacked THROUGH the spectacle.
    //   super: 6400 → strike 3520 + piece 2100 (fade INCLUDED) + ~780ms of
    //          genuinely still arena before the next windup
    //   heavy: 4100 → strike 2255 + piece 1150 + ~700ms stillness
    //   normal: 2700 → burst done ~2100 + ~600ms breath
    // The first pass counted the piece's fade tail as "settle" — the wave was
    // still visibly dissolving when the next actor moved (owner: "the enemy
    // moves during the surf animation"). Stillness now means STILLNESS.
    // A killing blow buys the beat extra air on top of its class: the impact
    // frame, the fall, and a breath of silence before anything else moves.
    const koAir = event.t === "action" && event.targets.some((t) => t.ko && t.id !== event.actorId) ? 1100 : 0;
    const base = koAir + (event.t === "action" ? (
        event.super ? 6400
        : (event.moveKind === "guard" || event.moveKind === "cover" || event.moveKind === "rest") ? 1200
        : event.weight === "heavy" ? 4100
        : 2700)
        : event.t === "roundStart" ? 950
        : event.t === "skip" ? 900
        : event.t === "switch" ? (reducedMotion ? 1500 : event.reinforcement ? 2200 : 3000)
        : event.t === "confused" ? 1200
        : event.t === "dot" ? 850
        : event.t === "consumable" ? 900
        // The verdict banner plus the settling camera hold — at speed 2 a
        // shorter beat cuts the KO fade off mid-fall.
        : event.t === "end" ? 1700
        : 350);
    const duration = !reducedMotion && event.t === "action"
        ? koAir + arenaActionDuration(petArenaStyle(visualId), base - koAir, event.delivery, event.weight, event.super)
        : base;
    return duration / speed;
}

/** One source of truth for skeletal motion, travel FX and authoritative contact. */
function actionRhythm(event: ActionEvent) {
    return showdownAttackRhythm({
        weight: event.weight,
        superMove: event.super,
        delivery: event.delivery,
        moveKind: event.moveKind,
    });
}

// ─── Shared mutable scene state (refs — read per frame inside the Canvas) ────

export interface SceneBeat {
    presentation?: MovePresentation;
    event: ShowdownEvent | null;
    startedAt: number;
    durationMs: number;
    impact?: ShowdownImpactClock;
    meleeRoute?: ShowdownMeleeRoute;
    switches?: ReadonlyMap<string, ShowdownSwitchCue>;
    /** Queue position — the shot-variant seed. Deliberately NOT startedAt,
     *  which is a wall clock and would pick different framings on replay. */
    index: number;
}

interface SceneFx {
    /** Headroom above the resting silhouette for the next camera pass. */
    arrivalLift: Map<string, number>;
    /** petId → timestamp of the last landed hit (drives stagger + hit flash). */
    hitAt: Map<string, number>;
    /** A contact freeze only belongs to the pets struck by that action. */
    reactionHold: Map<string, number>;
    /** petId → damage-scaled recoil weight for that hit. PetModel3D reads
     *  this as impactPower (0.45-1.25) to drive pitch, squash and weight —
     *  left unset it pinned every hit to the same restrained flinch. */
    hitPower: Map<string, number>;
    /** Direction of displacement for the unrigged battle fallback. */
    /** Reactive dodge items trigger a real one-shot body evade on every rig. */
    dodgeAt: Map<string, number>;
    shakeUntil: number;
    shakeAmp: number;
    /** Skeletal animation freezes until this timestamp — damage-scaled
     *  hit-stop (the fighting-game contact freeze). */
    hitStopUntil: number;
    /** Post-contact presentation time and lens response. Combat simulation and
     * command timing remain authoritative and are never slowed. */
    slowUntil: number;
    slowScale: number;
    lensStartedAt: number;
    lensUntil: number;
    lensAmp: number;
    superFocus: boolean;
    /** The stands erupt: set at a landed signature or the killing blow, read
     *  by the stage's confetti/roar layer. */
    crowdBurstAt: number;
    crowdBurstKind: "super" | "ko";
}

interface FighterSlotInfo {
    view: ShowdownPetView;
    side: "player" | "enemy";
    basePos: [number, number, number];
    model: PetCombatModelConfig | null;
    cardImage: string;
    art: ReturnType<typeof petBattlefieldArt>;
    collarId?: string;
    surface?: PetModelSurfaceTreatment;
}

function slotPositions(count: number, side: "player" | "enemy"): [number, number, number][] {
    const z = side === "player" ? PLAYER_Z : ENEMY_Z;
    return Array.from({ length: count }, (_, i) => {
        const x = showdownSlotLane(i, count, side) * SLOT_SPACING;
        if (count === 2) {
            const [across, along] = showdownPairMark(x, z);
            return [across, FLOOR_Y, along] as [number, number, number];
        }
        // Alternate slots step off the baseline: a staggered line has depth
        // and silhouette, a flat rank reads as a queue.
        const depth = (i % 2 === 0 ? 0 : 0.9) * (side === "player" ? 1 : -1);
        return [x, FLOOR_Y, z + depth] as [number, number, number];
    });
}


function computeArrangement(lineup: Lineup, ranks: boolean): Map<string, [number, number, number]> {
    const out = new Map<string, [number, number, number]>();
    const place = (ids: string[], side: "player" | "enemy", bench: boolean) => {
        if (bench) {
            // The bench waits OFF-STAGE at the tunnel mouth, outside the
            // camera. Beast Seal choreography owns the visible transition.
            ids.forEach((id, i) => {
                const wing = side === "player" ? -1 : 1;
                out.set(id, [wing * (10.4 + i * 1.2), FLOOR_Y, side === "player" ? 6.2 : -6.2]);
            });
            return;
        }
        if (ranks) {
            ids.forEach((id, i) => out.set(id, journeyRankSlot(i, ids.length, side)));
        } else {
            const positions = slotPositions(ids.length, side);
            ids.forEach((id, i) => out.set(id, positions[i]));
        }
    };
    place(lineup.playerField, "player", false);
    place(lineup.playerBench, "player", true);
    place(lineup.enemyField, "enemy", false);
    place(lineup.enemyBench, "enemy", true);
    return out;
}


// ─── Stage environment (lifted from the proven Coliseum recipe) ──────────────

/** The lightrig — four beams that snap on for a SIGNATURE and sweep onto the
 *  arena, tinted by the cast's element. The rig only exists in the super
 *  moment: house lights for the one beat per fight that is allowed to shout. */
function SuperLightRig({ beatRef }: { beatRef: React.MutableRefObject<SceneBeat> }) {
    const beams = useRef<Array<THREE.Mesh | null>>([]);
    const materials = useMemo(() => Array.from({ length: 4 }, createShowdownLightShaftMaterial), []);
    useEffect(() => () => materials.forEach(material => material.dispose()), [materials]);
    useFrame((state) => {
        const beat = beatRef.current;
        const isSuper = beat.event?.t === "action" && beat.event.super;
        const frac = isSuper ? showdownBeatProgress(beat, performance.now()) : 0;
        const tint = isSuper && beat.event?.t === "action" ? (ELEMENT_TINT[beat.event.element] ?? "#fde9bd") : "#fde9bd";
        beams.current.forEach((b, i) => {
            if (!b) return;
            if (!isSuper) { b.visible = false; return; }
            b.visible = true;
            const mat = b.material as THREE.ShaderMaterial;
            // Rise fast, hold through the strike, die with the beat.
            mat.uniforms.opacity.value = (frac < 0.12 ? frac / 0.12 : frac > 0.82 ? (1 - frac) / 0.18 : 1) * 0.1;
            mat.uniforms.color.value.set(tint);
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            b.position.set(Math.cos(a) * 14.2, 12.8, Math.sin(a) * 14.2);
            b.lookAt(0, 0.5, 0);
            b.rotateX(Math.PI / 2);
            // A slow sweep sells "operated", not "painted on".
            b.rotation.z += Math.sin(state.clock.elapsedTime * 1.3 + i * 1.7) * 0.05;
        });
    });
    return (
        <group>
            {Array.from({ length: 4 }, (_, i) => (
                <mesh key={i} ref={(el) => { beams.current[i] = el; }} visible={false} material={materials[i]}>
                    <cylinderGeometry args={[0.1, 1.9, 21, 24, 1, true]} />
                </mesh>
            ))}
        </group>
    );
}

function StageEnvironment({ stage, place, beatRef, fxRef, quality, reduced }: {
    stage: StageKey;
    place?: JourneyBattlePlace;
    beatRef: React.MutableRefObject<SceneBeat>;
    fxRef: React.MutableRefObject<SceneFx>;
    quality: PetVisualQualityConfig;
    reduced: boolean;
}) {
    const art = place ?? STAGES[stage];
    const falls = !place && stage === "cascade";
    const lamps = !place && stage === "wisteria";
    const sunlit = !place && stage === "sunscar";
    const terrace = useMemo(() => place ? null : createShowdownTerrace(), [place]);
    useEffect(() => () => { terrace?.dispose(); }, [terrace]);
    const wallRadius = place ? 23 : 19;
    const textures = useMemo(() => {
        const loader = new THREE.TextureLoader();
        const floor = loader.load(art.floor);
        floor.colorSpace = THREE.SRGBColorSpace;
        // Keep the painted stone joints readable at the low windup angles.
        if (!place && quality.id !== "low") floor.anisotropy = 4;
        if (place && place.id !== "tournament") {
            floor.wrapS = floor.wrapT = THREE.MirroredRepeatWrapping;
            floor.repeat.set(3, 3);
        }
        const backdrop = loader.load(art.bg);
        backdrop.colorSpace = THREE.SRGBColorSpace;
        // Each district painting includes the reverse view for action-camera cuts.
        backdrop.wrapS = place ? THREE.RepeatWrapping : THREE.MirroredRepeatWrapping;
        const repeat = place ? 1 : showdownWallRepeat(falls || lamps || sunlit);
        // Seat the painted lower galleries behind the last step.
        backdrop.repeat.set(repeat, place ? 2.1 : lamps ? 1.112 : 1.15);
        backdrop.offset.y = place ? -.42 : falls ? -.245 : lamps ? -.112 : -.15;
        // Every source image has a centred landmark, but the broadcast camera
        // is deliberately off-axis. Align that landmark with the floor seal and
        // the centre of play instead of leaving it a quarter-screen to the left.
        backdrop.offset.x = showdownBackdropOffset(WIDE_POS[0], WIDE_POS[2], repeat);
        return { floor, backdrop };
    }, [art, place, quality.id, falls, lamps, sunlit]);
    useEffect(() => () => { textures.floor.dispose(); textures.backdrop.dispose(); }, [textures]);
    const ambient = useRef<THREE.AmbientLight>(null);
    const sun = useRef<THREE.DirectionalLight>(null);
    const ember = useRef<THREE.PointLight>(null);
    const wall = useRef<THREE.MeshBasicMaterial>(null);
    const stones = useRef<THREE.MeshStandardMaterial>(null);
    const dim = useRef(1);
    useFrame((state, delta) => {
        const t = state.clock.elapsedTime;
        // The arena reacts to contact: reuse the CAMERA's own shake envelope so
        // the light punch and the screen shake can never drift apart.
        const fx = fxRef.current;
        const now = performance.now();
        let punch = 0;
        if (now < fx.shakeUntil) {
            const k = (fx.shakeUntil - now) / 320;
            punch = Math.min(1, fx.shakeAmp * k * k * 4);
        }
        // The CHARGE DIM: while a signature (or heavy) channels, the stage
        // lights fall away so the charge orb and glyph carry the frame — the
        // reference grammar where the whole arena goes dark blue around the
        // caster's glow. Eases in and releases AT the strike.
        const beat = beatRef.current;
        let dimTarget = 1;
        if (beat.event?.t === "action" && (beat.event.super || beat.event.weight === "heavy")) {
            const frac = (now - beat.startedAt) / beat.durationMs;
            if (frac > 0.08 && frac < 0.53) dimTarget = beat.event.super ? 0.4 : 0.7;
        }
        // The painted wall is unlit, so lowering the stage lights alone
        // left bright windows competing with the caster. Fade the gallery
        // over the whole charge, leaving the actual companion paints intact.
        if (wall.current && stones.current) {
            const p = !reduced && beat.event?.t === "action" && beat.presentation?.area
                ? showdownBeatProgress(beat, now) : 0;
            const shade = THREE.MathUtils.smoothstep(p, 0, .27) * (1 - .54 * THREE.MathUtils.smoothstep(p, .38, .6))
                * (1 - THREE.MathUtils.smoothstep(p, .8, .985));
            wall.current.color.setRGB(1 - .81 * shade, 1 - .78 * shade, 1 - .59 * shade);
            stones.current.color.setScalar(1 - shade * .41);
        }
        dim.current = THREE.MathUtils.lerp(dim.current, dimTarget, Math.min(1, delta * (dimTarget < dim.current ? 3.2 : 9)));
        if (ambient.current) ambient.current.intensity = (0.5 + Math.sin(t * 7.3) * 0.02 + Math.sin(t * 12.7) * 0.014) * dim.current + punch * 0.9;
        if (sun.current) sun.current.intensity = (1.15 + Math.sin(t * 9.1) * 0.035) * dim.current;
        if (ember.current) {
            ember.current.intensity = 12 + punch * 26;
            // Tint the EMBER only — the key and hemi lights carry each painted
            // arena's identity and must not be recoloured by combat.
            const beat = beatRef.current;
            const el = beat.event?.t === "action" ? beat.event.element : "";
            ember.current.color.set(punch > 0.02 && el ? (ELEMENT_TINT[el] ?? art.ember) : art.ember);
        }
    });
    return (
        <group>
            <ambientLight ref={ambient} intensity={0.5} />
            <hemisphereLight args={[art.ambient, "#4a210d", 0.56]} />
            <directionalLight
                ref={sun}
                position={[5, 10, 6]}
                intensity={1.15}
                color={falls ? "#e8f4ff" : lamps ? "#ffe2cc" : "#ffe0b5"}
                castShadow
                shadow-mapSize-width={1024}
                shadow-mapSize-height={1024}
                shadow-camera-near={1}
                shadow-camera-far={30}
                shadow-camera-left={-12}
                shadow-camera-right={12}
                shadow-camera-top={12}
                shadow-camera-bottom={-12}
            />
            <directionalLight position={[-7, 5, -7]} intensity={0.6} color="#79aaff" />
            <pointLight ref={ember} position={[0, 3.5, 2]} intensity={12} distance={15} decay={2} color={art.ember} />
            {/* FULL ring + a night cap. The wall used to cover 1.6π of arc with
                nothing behind the remaining 72° — the action camera's off-axis
                cuts looked straight through the gap into raw void, and a third
                of the frame went black mid-beat. MirroredRepeat makes the extra
                arc seamless; the cap closes the sky the low shots tilt into. */}
            <mesh position={[0, place ? 6 : 0, 0]}>
                {place ? <cylinderGeometry args={[wallRadius, wallRadius, 21, 60, 1, true]} />
                    : <latheGeometry args={[arenaWallProfile, 60]} />}
                <meshBasicMaterial ref={wall} map={textures.backdrop} side={THREE.BackSide} toneMapped={false} fog={false} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, place ? 16.4 : ARENA_CEILING, 0]}>
                <circleGeometry args={[wallRadius + 0.2, 48]} />
                <meshBasicMaterial color={place?.sky ?? (falls ? "#426fab" : lamps ? "#39234f" : sunlit ? "#65a3ce" : "#0b0704")} toneMapped={false} fog={false} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, 0]} receiveShadow>
                <circleGeometry args={[place ? wallRadius + 0.2 : 14, 64]} />
                <meshStandardMaterial ref={stones} map={textures.floor} roughness={0.95} />
            </mesh>
            {terrace && <mesh position={[0, FLOOR_Y, 0]} geometry={terrace} receiveShadow>
                <meshStandardMaterial map={textures.floor} vertexColors roughness={0.92} />
            </mesh>}
            {/* Stage-tinted drifting motes — living air (embers/spores/snow). */}
            {!place && !reduced && <StageSparkles count={quality.ambientParticles} color={art.ember} />}
            {!reduced && <StageAmbient stage={stage} particleCount={quality.ambientParticles} fxRef={fxRef} />}
            <CrowdEruption fxRef={fxRef} ember={art.ember} />
            {!reduced && quality.id !== "low" && <SuperLightRig beatRef={beatRef} />}
        </group>
    );
}

/** Each stage carries its own weather so the arena is alive between beats:
 *  snowfall over the frost bowl, leaves drifting through the grove, embers
 *  climbing off the volcano floor, and the storm sky flashing distant
 *  lightning through the arches. The coliseum keeps its lantern motes. */
function StageSparkles({ count, color }: { count: number; color: string }) {
    // Drei constructs a new color attribute each render for a string color.
    // Passing its supported typed-array form keeps the uploaded buffer stable.
    const colors = useMemo(() => {
        const tint = new THREE.Color(color), values = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) tint.toArray(values, i * 3);
        return values;
    }, [color, count]);
    return <Sparkles count={count} scale={[16, 6, 14]} position={[0, 3, 0]} size={2.6} speed={0.28} color={colors} opacity={0.5} />;
}

function StageAmbient({ stage, particleCount, fxRef }: {
    stage: StageKey; particleCount: number; fxRef: React.MutableRefObject<SceneFx>;
}) {
    const geometry = useShowdownPointGeometry(particleCount);
    const points = useRef<THREE.Points>(null);
    const flash = useRef<THREE.DirectionalLight>(null);
    const wind = useRef(0);
    const flakes = useRef<THREE.ShaderMaterial>(null);
    const nextFlash = useRef(0);
    const litAt = useRef(-1);
    const kind = stage === "wisteria" ? "petals" : stage === "cascade" ? "spray" : stage === "sunscar" ? "dust"
        : stage === "frost" ? "snow" : stage === "grove" ? "leaves" : stage === "volcano" ? "embers" : stage === "storm" ? "storm" : "none";
    const color = kind === "petals" ? "#ffc0f4" : kind === "spray" ? "#adfaff" : kind === "dust" ? "#ffda97"
        : kind === "snow" ? "#e8f4ff" : kind === "leaves" ? "#9fd8a0" : "#ffb066";
    const soft = kind === "petals" || kind === "leaves";
    const ink = useMemo(() => ({
        tint: { value: new THREE.Color(color) }, petal: { value: soft ? 1 : 0 },
        age: { value: 0 }, scale: { value: 1 },
    }), [color, soft]);
    const params = useMemo(() => {
        let h = 0;
        for (const c of stage) h = (h * 31 + c.charCodeAt(0)) | 0;
        const rand = sceneRand(h);
        return Array.from({ length: particleCount }, () => ({
            x: (rand() - 0.5) * 26,
            z: (rand() - 0.5) * 22,
            speed: 0.3 + rand() * 0.7,
            phase: rand(),
            sway: 0.4 + rand() * 1.1,
        }));
    }, [particleCount, stage]);
    useFrame((state, dt) => {
        const fx = fxRef.current;
        const force = fx.shakeUntil > performance.now() ? Math.min(1, fx.shakeAmp * 4) : 0;
        wind.current += (force - wind.current) * (1 - Math.exp(-dt * 6));
        const t = state.clock.elapsedTime;
        if (points.current && kind !== "none" && kind !== "storm") {
            if (flakes.current) {
                flakes.current.uniforms.age.value = t;
                flakes.current.uniforms.scale.value = state.viewport.dpr;
            }
            const attr = points.current.geometry.attributes.position as THREE.BufferAttribute;
            const pos = attr.array as Float32Array;
            for (let i = 0; i < params.length; i++) {
                const p = params[i];
                const cycle = (t * p.speed * 0.12 + p.phase) % 1;
                pos[i * 3] = p.x + Math.sin(t * 0.5 + p.phase * 9) * (p.sway + .81 * wind.current);
                // Snow/leaves sink; embers climb.
                if (kind === "dust") pos[i * 3] += cycle * 4;
                pos[i * 3 + 1] = kind === "embers" ? 0.3 + cycle * 9 : kind === "spray" || kind === "dust"
                    ? .08 + Math.sin(cycle * Math.PI) * 1.53 + (1 - p.speed) * .5 : 9.5 - cycle * 9;
                pos[i * 3 + 2] = p.z + Math.cos(t * 0.4 + p.phase * 7) * p.sway * 0.7;
                pos[i * 3 + 1] += wind.current * p.speed;
            }
            attr.needsUpdate = true;
        }
        if (flash.current && kind === "storm") {
            const now = t;
            if (now >= nextFlash.current) {
                // One short rise and fall, then 6 to 12 seconds of stillness.
                litAt.current = now;
                nextFlash.current = now + 6 + (Math.sin(now * 13.7) * 0.5 + 0.5) * 6;
            }
            const age = (now - litAt.current) / .57;
            flash.current.intensity = age < 1 ? 1.27 * Math.sin(age * Math.PI) : 0;
        }
    });
    if (kind === "none") return null;
    if (kind === "storm") {
        return <directionalLight ref={flash} position={[6, 14, -8]} intensity={0} color="#cdd8ff" />;
    }
    return (
        <points ref={points} geometry={geometry}>
            <shaderMaterial ref={flakes} uniforms={ink} transparent depthWrite={false} toneMapped={false}
                vertexShader={`uniform float scale,age,petal;varying vec3 spin;
                    void main(){
                        float n=float(gl_VertexID)*2.39;
                        float a=n+age*(.85+.43*sin(n));
                        spin=vec3(cos(a),sin(a),.74+.26*cos(a*2.7));
                        vec4 p=modelViewMatrix*vec4(position,1.);
                        gl_Position=projectionMatrix*p;
                        gl_PointSize=scale*(4.+petal*5.)*clamp(13./max(1.,-p.z),.59,1.38);
                    }`}
                fragmentShader={`uniform vec3 tint;uniform float petal;varying vec3 spin;
                    void main(){
                        vec2 p=gl_PointCoord*2.-1.;
                        p=mat2(spin.x,spin.y,-spin.y,spin.x)*p;
                        p.x+=petal*.17*(p.y*p.y-.4);
                        p.x*=mix(1.,1.58/spin.z,petal);
                        float d=length(p);
                        float a=1.-smoothstep(.04+.48*petal,.98,d);
                        gl_FragColor=vec4(tint*(.81+.13*petal*(p.y-p.x)),a*(.65+.22*petal));
                        #include <colorspace_fragment>
                    }`} />
        </points>
    );
}

/** Compact native-Three lens stack. The charge orb and volumetric scene meshes
 * supply the directional rays; this pass lifts their HDR bloom, resolves edges,
 * and adds the contact-only chromatic/zoom punch without a second renderer
 * framework in the production bundle. */
function ShowdownPostStack({ fxRef, beatRef, lightSlots, bloomIntensity, distortion }: {
    lightSlots: number;
    beatRef: React.MutableRefObject<SceneBeat>;
    fxRef: React.MutableRefObject<SceneFx>;
    bloomIntensity: number;
    distortion: boolean;
}) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const camera = useThree((s) => s.camera);
    const size = useThree((s) => s.size);
    const standby = useRef<THREE.Group>(null);
    const stackRef = useRef<{ composer: EffectComposer; finish: ShaderPass; warm: ReturnType<typeof createShowdownWarmup> } | null>(null);
    useEffect(() => {
        const composer = new EffectComposer(gl);
        // The depth-resolve crash came from an MSAA composer. Keep the native
        // canvas antialiased and the offscreen lens targets explicitly single-sample.
        composer.renderTarget1.samples = 0;
        composer.renderTarget2.samples = 0;
        const render = new RenderPass(scene, camera);
        const finish = new ShaderPass(SHOWDOWN_POST_SHADER);
        const output = new OutputPass();
        finish.uniforms.glowThreshold.value = bloomIntensity >= 0.45 ? 0.86 : 0.91;
        finish.uniforms.glowIntensity.value = bloomIntensity * 0.2;
        composer.addPass(render);
        composer.addPass(finish);
        // Composer targets are linear. Without the final output transform,
        // Balanced/Cinematic rendered directly to the display in linear space,
        // crushing dark coats and the entire arena compared with Performance.
        composer.addPass(output);
        const warm = createShowdownWarmup(gl, scene, camera);
        stackRef.current = { composer, finish, warm };
        return () => {
            stackRef.current = null;
            render.dispose();
            finish.dispose();
            output.dispose();
            composer.dispose();
        };
    }, [bloomIntensity, camera, gl, scene]);
    useEffect(() => {
        const stack = stackRef.current;
        if (!stack) return;
        stack.composer.setPixelRatio(gl.getPixelRatio());
        stack.composer.setSize(size.width, size.height);
        stack.finish.uniforms.resolution.value.set(size.width * gl.getPixelRatio(), size.height * gl.getPixelRatio());
    }, [gl, size.height, size.width]);
    useFrame(() => {
        const stack = stackRef.current;
        if (!stack) return;
        const fx = fxRef.current;
        const now = performance.now();
        let punch = 0;
        if (now < fx.shakeUntil) {
            const k = (fx.shakeUntil - now) / 320;
            punch = Math.min(1, fx.shakeAmp * k * k * 4);
        }
        if (distortion) {
            stack.finish.uniforms.offset.value.set(punch * 0.34, punch * 0.16);
            stack.finish.uniforms.strength.value = punch * 0.009;
        } else {
            stack.finish.uniforms.offset.value.set(0, 0);
            stack.finish.uniforms.strength.value = 0;
        }
        // Count the actual occupants after this frame's recall and release.
        if (standby.current) coverVacantShowdownLights(standby.current);
        stack.warm(stack.composer.readBuffer, beatRef.current);
        stack.composer.render();
    }, 1);
    return lightSlots ? <group ref={standby}>
        {Array.from({ length: lightSlots }, (_, i) => <pointLight key={i} intensity={0} visible={false} />)}
    </group> : null;
}

/** The stands ERUPT: confetti bursting inward off the bowl rim on a landed
 *  signature or the killing blow, while the lighting punch (already wired to
 *  the same fx clock) surges the painted crowd. Deterministic per burst —
 *  particle params reseed from the burst timestamp. */
function CrowdEruption({ fxRef, ember }: { fxRef: React.MutableRefObject<SceneFx>; ember: string }) {
    const points = useRef<THREE.Points>(null);
    const mat = useRef<THREE.PointsMaterial>(null);
    const COUNT = 160;
    const geometry = useShowdownPointGeometry(COUNT);
    const seedAt = useRef(0);
    const params = useRef<Array<{ angle: number; drop: number; drift: number; phase: number; ring: number }>>([]);
    const dot = useMemo(() => {
        const cv = document.createElement("canvas");
        cv.width = 32; cv.height = 32;
        const ctx = cv.getContext("2d")!;
        const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, "rgba(255,255,255,1)");
        g.addColorStop(0.5, "rgba(255,255,255,0.9)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 32, 32);
        const t = new THREE.CanvasTexture(cv);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }, []);
    useEffect(() => () => dot.dispose(), [dot]);
    useFrame(() => {
        if (!points.current || !mat.current) return;
        const fx = fxRef.current;
        const now = performance.now();
        const life = (now - fx.crowdBurstAt) / (fx.crowdBurstKind === "ko" ? 2600 : 1900);
        if (fx.crowdBurstAt === 0 || life < 0 || life >= 1) {
            points.current.visible = false;
            return;
        }
        if (seedAt.current !== fx.crowdBurstAt) {
            // Reseed the burst once — mulberry-style from the timestamp.
            seedAt.current = fx.crowdBurstAt;
            const rand = sceneRand(fx.crowdBurstAt);
            params.current = Array.from({ length: COUNT }, () => ({
                angle: rand() * Math.PI * 2,
                drop: 0.5 + rand() * 0.9,
                drift: (rand() - 0.5) * 2.4,
                phase: rand(),
                ring: 15.6 + rand() * 1.8,
            }));
        }
        points.current.visible = true;
        const attr = points.current.geometry.attributes.position as THREE.BufferAttribute;
        const pos = attr.array as Float32Array;
        for (let i = 0; i < params.current.length; i++) {
            const p = params.current[i];
            // Staggered launch off the rim, arcing inward and fluttering down.
            const k = Math.max(0, Math.min(1, life * 1.35 - p.phase * 0.35));
            const r = p.ring - k * (3.2 + p.drift);
            const x = Math.cos(p.angle) * r + Math.sin(k * 9 + p.phase * 7) * 0.4;
            const z = Math.sin(p.angle) * r + Math.cos(k * 8 + p.phase * 6) * 0.4;
            const y = 4.6 + Math.sin(Math.min(1, k * 1.6) * Math.PI) * 1.7 - k * k * 6.2 * p.drop;
            pos[i * 3] = x;
            pos[i * 3 + 1] = Math.max(0.12, y);
            pos[i * 3 + 2] = z;
        }
        attr.needsUpdate = true;
        mat.current.opacity = life < 0.1 ? life / 0.1 : life > 0.72 ? Math.max(0, (1 - life) / 0.28) : 1;
    });
    return (
        <points ref={points} geometry={geometry} visible={false}>
            <pointsMaterial ref={mat} map={dot} color={ember} size={5.5} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} sizeAttenuation={false} />
        </points>
    );
}

// ─── Camera director ─────────────────────────────────────────────────────────

/** The resting broadcast shot, shared by the Canvas' initial camera and the
 *  director so the first frame is already the framing the fight settles into.
 *
 *  Keep this aligned with the established broadcast angle used by the arena. */
const WIDE_POS: readonly [number, number, number] = [5.2, 7.8, 14.0];
const WIDE_LOOK: readonly [number, number, number] = [0, 1.0, -0.6];
/** What the resting shot has to keep on screen: the widest pair of slots plus a
 *  tall pet's half-height. Depth needs no allowance — it runs along the lens.
 *  This is what replaces the old flat "+3.4 on portrait" nudge: a narrow phone
 *  now pulls back by however much its horizontal FOV actually demands. */
const BOARD_RADIUS = SLOT_SPACING + 1.4;

/** Working vectors for CameraDirector's frame callback. Each is fully written
 *  before it is read inside one callback and nothing keeps a reference past
 *  it (pos/look and the camera COPY the values), so reusing them computes the
 *  exact same shot as fresh `new Vector3()`/`.clone()` temporaries did — without
 *  a dozen throwaway allocations per frame for the phone GC to collect. */
const CAM_SCRATCH = {
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    mid: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    perp: new THREE.Vector3(),
    lateral: new THREE.Vector3(),
    tmp: new THREE.Vector3(),
    tmp2: new THREE.Vector3(),
    view: new THREE.Vector3(),
    viewDir: new THREE.Vector3(),
};
/** Read-only: the portrait master-shot position, as a Vector3 for `lerp`. */
const CAM_PORTRAIT_POS = new THREE.Vector3(...SHOWDOWN_PORTRAIT_FRAMING.position);

function CameraDirector({ hud, beatRef, fxRef, posRef, lineup, slots, reduced, wildBinding, headerHeight, customPlace, winners, framedCommands = false, orderLens, journey, recordedReplay }: {
    beatRef: React.MutableRefObject<SceneBeat>;
    fxRef: React.MutableRefObject<SceneFx>;
    posRef: React.MutableRefObject<Map<string, [number, number, number]>>;
    lineup: Lineup;
    slots: ReadonlyMap<string, FighterSlotInfo>;
    reduced: boolean;
    wildBinding?: WildBindingCinematic | null;
    headerHeight: React.RefObject<number>;
    customPlace: boolean;
    hud: React.RefObject<HTMLDivElement | null>;
    winners: readonly string[] | null;
    framedCommands?: boolean;
    journey?: boolean;
    orderLens?: React.RefObject<ReturnType<typeof journeyOrderLens>>;
    recordedReplay: boolean;
}) {
    const pos = useRef(new THREE.Vector3(WIDE_POS[0], WIDE_POS[1], WIDE_POS[2]));
    const look = useRef(new THREE.Vector3(0, 1.1, -0.4));
    // Cut at the start of a new shot. Ease within a single take.
    const shotKey = useRef("");
    // Changing the order tray resizes the drawing buffer between animation
    // frames. Repaint before the browser composites the cleared canvas. A
    // single observer callback spans both the pixel ratio and size writes.
    const get = useThree((s) => s.get);
    useLayoutEffect(() => {
        const canvas = get().gl.domElement;
        const repaint = new MutationObserver(() => {
            const state = get();
            if (canvas.isConnected && state.frameloop !== "never" && !document.hidden) {
                state.advance(performance.now(), false);
            }
        });
        repaint.observe(canvas, { attributeFilter: ["width", "height"] });
        return () => repaint.disconnect();
    }, [get]);
    // Camera + size come from the frame-callback state (not render-scope
    // useThree destructuring) so the mutation stays outside render.
    useFrame((frameState, delta) => {
        const camera = frameState.camera;
        const size = frameState.size;
        const aspect = size.width / Math.max(1, size.height);
        const beat = beatRef.current;
        const fx = fxRef.current;
        const now = performance.now();
        // Default: the wide three-quarter broadcast shot (see WIDE_POS). Pulled
        // back again from (0, 6.2, 12.8) — that framing still put a big species
        // across half the frame height, so the board read as two creatures in a
        // close-up rather than a match in an arena.
        const targetPos = CAM_SCRATCH.targetPos.set(WIDE_POS[0], WIDE_POS[1], WIDE_POS[2]);
        const targetLook = CAM_SCRATCH.targetLook.set(WIDE_LOOK[0], WIDE_LOOK[1], WIDE_LOOK[2]);
        const pairs = !journey && usesPairedLanes(lineup);
        const hasPartners = lineup.playerField.length > 1 || lineup.enemyField.length > 1;
        let nextShot = "wide";
        let cutOnChange = false;
        let trackBodies = false;
        let flightProgress = 0;
        let coverFrame: Parameters<typeof showdownRushFrame>[8];
        let signatureFov: number | undefined;
        // Every body that is IN the shot, and how much room this beat's element
        // work needs around them — both feed the fit-to-frame dolly below.
        const bodies: Array<readonly [number, number, number]> = [];
        let weight: ShotWeight = "quiet";
        let framingWidth = 0;
        let wardHeight = 0;
        if (!reduced && winners?.length) {
            // A roundEnd may follow the verdict. Hold the final composition
            // through that bookkeeping beat while both winners celebrate.
            const radii = [];
            for (const id of winners) {
                const at = posRef.current.get(id);
                if (!at) continue;
                bodies.push(at);
                const model = slots.get(id)?.model;
                radii.push(model ? PET_WINDUP_BOUNDS[model.visualId]?.[1] : undefined);
            }
            if (bodies.length) {
                const shot = showdownWinnersCamera(bodies, aspect,
                    beat.event?.t === "end" ? showdownBeatProgress(beat, now) : 1, radii);
                nextShot = "end";
                cutOnChange = true;
                targetPos.set(...shot.position);
                targetLook.set(...shot.look);
                framingWidth = shot.horiz;
            }
        } else if (!reduced && beat.event && beat.event.t === "action" && beat.event.moveKind !== "guard" && beat.event.moveKind !== "rest") {
            const actorPos = posRef.current.get(beat.event.actorId);
            const victimId = showdownActionTargetId(beat.event);
            const victimPos = victimId ? posRef.current.get(victimId) : undefined;
            if (actorPos) {
                // Neither a nor b is written after this point; every derived
                // vector below copies out of them first.
                const a = CAM_SCRATCH.a.set(actorPos[0], actorPos[1], actorPos[2]);
                const b = victimPos ? CAM_SCRATCH.b.set(victimPos[0], victimPos[1], victimPos[2]) : a;
                bodies.push([a.x, a.y, a.z], [b.x, b.y, b.z]);
                const frac = showdownBeatProgress(beat, now);
                // Deterministic shot seed: the QUEUE INDEX, so a replay of the
                // same script picks the same framings every time.
                const v = (beat.index * 2654435761) >>> 0;
                // ORIENTATION RULE (owner note): the camera NEVER goes behind
                // the enemy line. Behind-the-shoulder framing is the player's
                // grammar — used on an enemy it reads as if their pet were
                // yours. Enemy actions are shot from the SIDE or high, with
                // the player's half of the arena kept toward the lens.
                const enemyActing = beat.event.actorSide === "enemy";
                const rhythm = actionRhythm(beat.event);
                const ranged = beat.event.delivery === "ranged";
                // Read the push through the shoulders before cutting to
                // the projectile in flight. Keep the approach visible.
                const release = showdownCastRelease(rhythm);
                const cutToLane = ranged
                    ? showdownLaneCut(release, rhythm.contact, aspect, pairs && !beat.event.super)
                    : rhythm.dashStart;
                const act = beat.presentation?.arena;
                const style = act?.style;
                const variant = !beat.event.super && style ? style.flight ? 2 : style.heavy ? 0
                    : Math.abs(Math.round(style.approach * 12) + v) % 3 : v % 3;
                const defender = victimPos ?? actorPos;
                // Catch the actual release in close-up. A signature still needs
                // the full field by the time its secondary targets are hit.
                const windup = beat.event.super ? ranged && beat.presentation?.area
                    : beat.event.delivery !== "self" && victimId !== beat.event.actorId && !(journey && victimPos);
                if (windup && frac < cutToLane) {
                    cutOnChange = true;
                    nextShot = `windup:${beat.index}:${variant}`;
                    weight = "windup";
                    bodies.length = 1;
                    const model = slots.get(beat.event.actorId)?.model;
                    const bounds = model && PET_WINDUP_BOUNDS[model.visualId];
                    let oppositeRadius = 0;
                    if (pairs) {
                        for (const id of enemyActing ? lineup.playerField : lineup.enemyField) {
                            const mark = posRef.current.get(id);
                            const rival = slots.get(id)?.model;
                            if (mark && rival && Math.abs(mark[0] - actorPos[0]) < 1) {
                                oppositeRadius = PET_WINDUP_BOUNDS[rival.visualId]?.[1] ?? 0;
                            }
                        }
                    }
                    const shot = showdownWindupCamera(actorPos, defender, enemyActing, frac / cutToLane, variant,
                        pairs, bounds ?? undefined, oppositeRadius);
                    framingWidth = shot.horiz;
                    targetPos.set(...shot.position);
                    targetLook.set(...shot.look);
                    if (!beat.event.super && style) {
                        // Reveal a coiled neck or a crouched shoulder from lower
                        // down. Start above the wing roots before a diving pass.
                        const lift = style.flight ? .55 : style.heavy ? -.46 : style.strike === "coil" ? -.32 : -.11;
                        targetPos.y += lift * (.62 + .38 * frac / cutToLane);
                        targetLook.y += style.flight ? .16 : style.heavy ? -.13 : -.05;
                    }
                } else if (beat.event.super) {
                    nextShot = `super:${beat.index}`;
                    weight = "super";
                    const swoop = reduced ? 1 : frac;
                    if (beat.presentation?.area) {
                        cutOnChange = true;
                        if (journey) {
                            // The painted road uses wider, aligned ranks and its own lens.
                            targetPos.set(0, 8.6, 13.8);
                            targetLook.set(0, 2.3, enemyActing ? .8 : -.8);
                        } else {
                            const shot = showdownSignatureCamera(aspect, (frac - cutToLane) / (1 - cutToLane),
                                beat.event.element, Math.max(lineup.playerField.length, lineup.enemyField.length), actorPos, defender);
                            signatureFov = shot.fov;
                            targetPos.set(...shot.position);
                            targetLook.set(...shot.look);
                        }
                        for (const target of beat.event.targets) {
                            const at = posRef.current.get(target.id);
                            if (at) bodies.push([at[0], at[1], at[2]]);
                        }
                    } else if (beat.presentation?.hero) {
                        const launch = beat.meleeRoute?.points[0];
                        const origin = launch ? [launch.x, actorPos[1], launch.z] : actorPos;
                        const shot = showdownTechniqueCamera(origin, victimPos ?? actorPos, beat.event.element === "Earth");
                        targetPos.set(...shot.position);
                        targetLook.set(...shot.look);
                    } else if (enemyActing) {
                        // Enemy signature: a high side dolly along the lane —
                        // dramatic, but unmistakably THEIR move coming at you.
                        const mid = CAM_SCRATCH.mid.copy(a).lerp(b, 0.5);
                        const dirS = CAM_SCRATCH.dir.copy(b).sub(a).setY(0).normalize();
                        const perpS = CAM_SCRATCH.perp.set(-dirS.z, 0, dirS.x);
                        targetPos.copy(mid)
                            .add(perpS.multiplyScalar(8.8 - swoop * 1.0))
                            .setY(4.6 + swoop * 0.6);
                        targetLook.copy(reduced || frac >= 0.45 ? b : a).setY(1.1);
                    } else {
                        // Player signature: the established shoulder swoop.
                        const behind = CAM_SCRATCH.dir.copy(a).sub(b).normalize().multiplyScalar(8.2);
                        targetPos.copy(a).add(behind).add(CAM_SCRATCH.tmp.set(2.8 - swoop * 1.1, 3.6 + swoop * 0.8, 0));
                        if (reduced || frac >= 0.45) targetLook.copy(b).setY(1.1);
                        else targetLook.copy(a).setY(1.2);
                    }
                } else if (beat.event.delivery === "self" || victimId === beat.event.actorId) {
                    nextShot = `utility:${beat.index}`;
                    weight = "normal";
                    if (act?.assisted && victimPos) {
                        // At the arena wall the dolly can go no farther. Fit
                        // both outlines so the near partner keeps its tail.
                        trackBodies = pairs;
                        // Face both partners from the open side of their line.
                        // Stay on one side of the axis until the channel ends.
                        cutOnChange = true;
                        targetLook.copy(a).lerp(b, .5).setY(1.15);
                        const normal = CAM_SCRATCH.perp.set(b.z - a.z, 0, a.x - b.x).normalize();
                        if ((enemyActing ? -1 : 1) * normal.z < 0) normal.negate();
                        targetPos.copy(targetLook).addScaledVector(normal, 8.9 - .79 * frac);
                        targetPos.y += 3.4;
                        // Allow for both silhouettes and the arriving heal or ward.
                        const source = slots.get(beat.event.actorId)?.model?.visualId;
                        const receiver = slots.get(act.assisted)?.model?.visualId;
                        framingWidth = .5 * a.distanceTo(b) + Math.max(2.38,
                            source ? PET_WINDUP_BOUNDS[source]?.[1] ?? 0 : 0,
                            receiver ? PET_WINDUP_BOUNDS[receiver]?.[1] ?? 0 : 0);
                    } else if (["shield", "barrier", "protect"].includes(beat.event.moveKind)) {
                        // A ward is measured around the entire body, including
                        // the tail. See the front plates from the outer flank.
                        cutOnChange = true;
                        const { radius, base, height } = petWardFit(beat.event.actorId);
                        const vault = showdownWardFrame(radius, height + base, beat.event.moveKind === "protect");
                        framingWidth = vault.horiz;
                        wardHeight = vault.vert;
                        targetLook.copy(a).setY(vault.focusY);
                        targetPos.copy(targetLook).add(CAM_SCRATCH.tmp.set(a.x < 0 ? -7 : 7, vault.lift, 1.5));
                    } else {
                        targetPos.copy(a).add(CAM_SCRATCH.tmp.set(4.8, 3.6, enemyActing ? -5.5 : 5.5));
                        targetLook.copy(a).setY(1.1);
                    }
                } else if (journey && victimPos) {
                    const event = beat.event;
                    const end = beat.meleeRoute?.points.at(-1);
                    const impact = !!end && frac >= (rhythm.dashStart + rhythm.contact) / 2;
                    // See a projectile in profile. On contact frame the last step
                    // and the victim together, leaving the impact point clear.
                    const start = impact ? CAM_SCRATCH.tmp.set(end.x,0,end.z) : a;
                    const across = CAM_SCRATCH.perp.set(b.z-start.z,0,start.x-b.x).normalize();
                    if (across.z < 0) across.negate();
                    targetLook.copy(start).lerp(b,.5).setY(1.2);
                    targetPos.copy(targetLook).addScaledVector(across,impact ? 6 : 9);
                    targetPos.y += event.element === 'Earth' ? 7 : impact ? 3 : 4.5;
                    nextShot = (impact ? 'contact:' : 'path:') + beat.index;
                    cutOnChange = true;
                    weight = shotWeight({ superMove:false, heavy:event.weight === 'heavy', ranged:event.delivery === 'ranged', windup:false });
                    if (impact) bodies[0] = [end.x,0,end.z];
                } else {
                    cutOnChange = true;
                    const heavy = beat.event.weight === "heavy" || beat.event.targets.some((t) => t.ko);
                    nextShot = `strike:${beat.index}:${variant}`;
                    weight = shotWeight({ superMove: false, heavy, ranged, windup: false });
                    if (!ranged && beat.meleeRoute) {
                        const drive = showdownMeleeDrive(frac, rhythm);
                        const runner = showdownRoutePoint(beat.meleeRoute, drive);
                        const follow = [runner.x, a.y, runner.z] as const;
                        bodies[0] = follow;
                        flightProgress = drive;
                        let nearHeight = 0;
                        if (pairs && enemyActing) {
                            const id = lineup.playerField.find(pet => pet !== victimId);
                            const other = id ? slots.get(id)?.model : undefined;
                            if (other) nearHeight = PET_WINDUP_BOUNDS[other.visualId]?.[0] ?? 0;
                        }
                        const shot = showdownRushCamera(actorPos, defender, follow, aspect, drive, nearHeight);
                        framingWidth = shot.horiz;
                        trackBodies = true;
                        targetPos.set(...shot.position);
                        targetLook.set(...shot.look);
                        if (style) {
                            const arc = Math.sin(Math.PI * drive);
                            targetPos.y += style.flight ? arc * .98 : style.heavy ? -.51 * drive : -.32 * arc;
                            targetLook.y += style.flight ? .44 * arc : style.strike === "skitter" ? -.19 * drive : 0;
                        }
                    } else {
                        const phase = (frac - cutToLane) / Math.max(.01, rhythm.contactEnd - cutToLane);
                        const paint = journey ? undefined : act?.paint;
                        const shot = showdownExchangeCamera(actorPos, defender, aspect, phase, pairs, paint);
                        targetPos.set(...shot.position);
                        targetLook.set(...shot.look);
                        if (paint) trackBodies = true;
                    }
                }
                if (act?.protector && !beat.event.super && !journey && frac >= cutToLane &&
                    frac < (ranged ? rhythm.recoverEnd : rhythm.contactEnd)) {
                    const anchor = posRef.current.get(act.protector);
                    const guard = slots.get(act.protector)?.model;
                    if (anchor && guard && bodies.length === 2) {
                        const d = showdownCoverPhase(frac, rhythm).distance;
                        const at = [anchor[0] + (act.intercept?.x ?? 0) * d, anchor[1],
                            anchor[2] + (act.intercept?.z ?? 0) * d] as const;
                        const shot = showdownCoverCamera(bodies[0], bodies[1], at, aspect);
                        bodies.push(at);
                        coverFrame = { at, id: guard.visualId };
                        trackBodies = true;
                        targetLook.set(...shot.look);
                        targetPos.set(...shot.position);
                    }
                }
                // Return to the wide view once the impact releases so a
                // bounding attacker stays in frame on its way home.
                if ((beat.event.delivery === "melee" && frac >= rhythm.contactEnd)
                    || (!beat.event.super && beat.event.delivery === "ranged" && frac >= rhythm.recoverEnd)) {
                    nextShot = `recover:${beat.index}`;
                    trackBodies = false;
                    framingWidth = 0;
                    cutOnChange = true;
                    targetPos.set(WIDE_POS[0], WIDE_POS[1], WIDE_POS[2]);
                    targetLook.set(WIDE_LOOK[0], WIDE_LOOK[1], WIDE_LOOK[2]);
                    weight = "quiet";
                }
            }
        } else if (!reduced && beat.event && beat.event.t === "switch") {
            // Hold on the actual exchange slot. The reserve waits offstage;
            // framing that old bench position made the previous entrance feel
            // like a run to a random point instead of a deliberate handoff.
            const anchor = beat.switches?.get(beat.event.inId)?.position ?? posRef.current.get(beat.event.outId);
            if (anchor) {
                const p = CAM_SCRATCH.a.set(anchor[0], anchor[1], anchor[2]);
                bodies.push([p.x, p.y, p.z]);
                nextShot = `switch:${beat.index}`;
                cutOnChange = true;
                // Raise the switch framing with the overhead Beast Seal so its
                // larger paper silhouette stays in frame above the pet.
                targetPos.copy(p).add(CAM_SCRATCH.tmp.set(7.2, 5.8, 7.2));
                targetLook.copy(p).setY(2.1);
            }
        }
        // Idle drift: a slow broadcast-crane sway so the wide shot never sits
        // dead still between actions.
        if (!reduced && nextShot === "wide" && (!beat.event || beat.event.t === "roundStart" || beat.event.t === "roundEnd")) {
            targetPos.x += Math.sin(now * 0.00013) * 1.1;
            targetPos.y += Math.sin(now * 0.00009 + 1.7) * 0.35;
        }
        // FIT TO FRAME. Every shot above is authored as an ANGLE; how far back
        // that angle has to sit is not something the shot can know. The roster's
        // models are not one size, the element work around a blow throws several
        // units past the body that took it, and the viewport can be any shape.
        //
        // This used to be a pair of minimum distances, which is not framing at
        // all — it says where the lens may not go, not what ends up on screen.
        // A signature whose shock ring opens past five units still overflowed,
        // and it overflowed sooner on a narrow phone because a fixed distance
        // ignores horizontal FOV completely. Now the radius that HAS to be
        // visible (every body in the shot, plus that beat's effect budget) is
        // measured, and the lens dollies straight out along its own view vector
        // until that radius fits the tighter frame axis — so the authored angle
        // survives untouched and only the distance changes.
        const portrait = showdownPortraitComposition(aspect);
        const overview = nextShot === "wide" || nextShot.startsWith("recover:");
        // A guard can begin on the first frame after a seal. Return to
        // the whole field before its shield goes up on the opposite lane.
        if (overview && shotKey.current.startsWith("switch:")) cutOnChange = true;
        if (overview && journey) {
            targetPos.set(...journeyOrderCamera);
            targetLook.set(0, 1, 0);
        } else if (pairs && !wildBinding && overview) {
            const shot = showdownPairOverview(aspect, !framedCommands);
            targetPos.set(...shot.position);
            targetLook.set(...shot.look);
        } else if (overview) {
            targetPos.lerp(CAM_PORTRAIT_POS, portrait);
        }
        const view = CAM_SCRATCH.view.copy(targetPos).sub(targetLook);
        if (view.lengthSq() < 0.01) view.set(0, 2, 6);
        const viewDir = CAM_SCRATCH.viewDir.copy(view).normalize();
        const extent = framedExtent(
            [targetLook.x, targetLook.y, targetLook.z],
            bodies,
            weight,
            journey ? Infinity : undefined,
        );
        const horiz = Math.max(extent.horiz, framingWidth, nextShot === "wide" ? BOARD_RADIUS : 0);
        // The lens itself is responsive: a narrow viewport opens it rather than
        // trying to buy horizontal coverage with distance alone, which on a
        // phone would push the camera through the backdrop wall.
        // Reserve the full lane for a crossing charge even if one side has
        // three pets or a fighter has left the field.
        const groupFrame = pairs || (trackBodies && hasPartners);
        const openLens = !journey && groupFrame && !wildBinding && (overview || nextShot.startsWith("strike:"));
        const baseFov = signatureFov ?? (openLens ? showdownPairFieldFov(aspect, overview) : showdownFov(aspect));
        const lensDuration = Math.max(1, fx.lensUntil - fx.lensStartedAt);
        const lensProgress = Math.max(0, Math.min(1, (now - fx.lensStartedAt) / lensDuration));
        const lensPunch = !reduced && now < fx.lensUntil
            ? Math.sin(Math.PI * lensProgress) * fx.lensAmp
            : 0;
        // Impact FOV breath: a fast optical expansion at contact, followed by
        // a clean settle. It is lensing—not another positional shake—so heavy
        // hits gain scale without making the target unreadable.
        const fov = baseFov + lensPunch;
        const needed = fitDistance(horiz, Math.max(wardHeight, extent.vert), fov, aspect);
        if (view.length() < needed) {
            targetPos.copy(targetLook).add(CAM_SCRATCH.tmp.copy(viewDir).multiplyScalar(needed));
        }
        // Wild binding is a player-initiated arena beat, outside the server's
        // combat event queue. Begin over the caster, then dolly onto the wild
        // pet while the scroll crosses the field. The extra portrait distance
        // keeps both silhouettes inside the narrow phone view.
        if (wildBinding && !reduced) {
            const caster = posRef.current.get(wildBinding.playerId);
            const target = posRef.current.get(wildBinding.enemyId);
            if (caster && target) {
                const t = Math.max(0, Math.min(1, (now - wildBinding.startedAt) / wildBinding.durationMs));
                const advance = THREE.MathUtils.smoothstep(t, .22, .7);
                const portraitDistance = Math.max(0, .9 - aspect) * 6;
                const opening = CAM_SCRATCH.tmp.set(caster[0] + 3.3, 4.8, caster[2] + 6.3 + portraitDistance);
                const close = CAM_SCRATCH.tmp2.set(target[0] + 3.7, 3.25, target[2] + 5.9 + portraitDistance);
                targetPos.copy(opening.lerp(close, advance));
                targetLook.set(
                    THREE.MathUtils.lerp(caster[0], target[0], .48 + advance * .52),
                    1.4 + advance * .25,
                    THREE.MathUtils.lerp(caster[2], target[2], .48 + advance * .52),
                );
                const impact = Math.sin(Math.PI * THREE.MathUtils.smoothstep(t, .77, .93));
                targetPos.z -= impact * .55;
                nextShot = `wild-binding:${wildBinding.startedAt}`;
                cutOnChange = true;
            }
        }
        // Containment: never below the floor, never outside the arena shell
        // (floor radius 14, backdrop wall at 19). Raised
        // from 13, then 16.5, alongside the framing floors above — a pushed-back
        // shot has to be allowed to actually reach its new distance or the clamp
        // undoes the fix. 18 keeps the lens inside the backdrop cylinder even at
        // the wide shot's height.
        //
        // Portrait's wider lens and elevated master shot fit inside this same
        // shell; the offset above reserves the lower screen for the controls.
        targetPos.y = Math.max(FLOOR_Y + 1.0, targetPos.y);
        if (targetPos.length() > 18) targetPos.setLength(18);
        // Hold still while aiming. The order lens is calibrated to these marks.
        if (orderLens && (nextShot === 'wide' || nextShot.startsWith('recover:'))) {
            nextShot = 'orders';
            cutOnChange = true;
            targetPos.set(...journeyOrderCamera);
            targetLook.set(0,1,0);
        }
        // Apply a cut only after fitting and containment. Cutting to the raw
        // authored angle exposed a cropped frame, followed by a corrective zoom.
        const fittingOrders = pairs && framedCommands && overview && !wildBinding;
        if (trackBodies || fittingOrders || (cutOnChange && nextShot !== shotKey.current)) {
            pos.current.copy(targetPos);
            look.current.copy(targetLook);
        } else {
            pos.current.lerp(targetPos, showdownCameraBlend(delta, 3.4));
            look.current.lerp(targetLook, showdownCameraBlend(delta, 4.7));
        }
        // React can deliver the verdict a frame before the lens cuts.
        // Mirror just the visible plates in the same frame as the reversal.
        if (nextShot !== shotKey.current) {
            hud.current?.toggleAttribute("data-facing-winners",
                nextShot === "end" && pos.current.z < look.current.z && lineup.playerField.length > 1);
        }
        shotKey.current = nextShot;
        camera.position.copy(pos.current);
        // Impact shake — decaying, deterministic-feel sin mix.
        if (now < fx.shakeUntil) {
            const t = (fx.shakeUntil - now) / 320;
            const amp = fx.shakeAmp * t * t;
            camera.position.x += Math.sin(now * 0.09) * amp;
            camera.position.y += Math.sin(now * 0.117 + 2.1) * amp * 0.7;
        }
        camera.lookAt(look.current);
        if (camera instanceof THREE.PerspectiveCamera) {
            let orders;
            if (fittingOrders) {
                const band = { upper: 0, lower: 0, left: 0, right: 0 };
                for (const side of [lineup.playerField, lineup.enemyField]) for (const id of side) {
                    const at = posRef.current.get(id);
                    const form = slots.get(id)?.model?.visualId;
                    if (at && form) showdownPairCommandExtent(band, targetPos, targetLook, baseFov, at, form, fx.arrivalLift.get(id));
                }
                orders = showdownPairCommandFrame(aspect, size.height, headerHeight.current, band);
            }
            let rush: ReturnType<typeof showdownRushFrame> | undefined;
            if (trackBodies && beat.event?.t === "action") {
                const actor = slots.get(beat.event.actorId)?.model;
                const targetId = showdownActionTargetId(beat.event);
                const defender = targetId && slots.get(targetId)?.model;
                if (actor && defender) {
                    rush = showdownRushFrame(targetPos, targetLook, bodies[0], bodies[1],
                        actor.visualId, defender.visualId, aspect, baseFov, coverFrame, flightProgress);
                }
            }
            const lens = overview ? orderLens?.current : undefined;
            // The road party uses a different formation and reserves the two portrait banks.
            const zoom = lens?.zoom ?? orders?.zoom ?? rush?.zoom ??
                (wardHeight ? Math.min(1, targetPos.distanceTo(targetLook) / needed)
                    : journey && needed > 0 ? Math.min(1, (18 - targetLook.length()) / needed) : 1);
            if (Math.abs(camera.fov - fov) > 0.01 || camera.zoom !== zoom) {
                camera.fov = fov;
                camera.zoom = zoom;
                camera.updateProjectionMatrix();
            }
            // The models, their ground marks and effects share the same projection.
            const offsetX = lens?.offsetX ?? (orders?.offsetX ?? rush?.offsetX ?? 0) * size.width;
            // Playback has no order tray. Lifting the stage for one would put
            // the last defender behind the clock and speed controls.
            let offsetY = lens?.offsetY ?? orders?.offsetY ?? (journey && orderLens ? 0 : framedCommands
                ? size.width <= 650 ? -Math.round(size.height * (pairs ? .16 : .12)) : 0
                : recordedReplay ? 0 : Math.round(size.height * (wildBinding ? SHOWDOWN_PORTRAIT_FRAMING.opticalShift : -.02) * portrait));
            if (!lens && !customPlace && !wildBinding) {
                const inset = showdownSkyInset(camera.position, look.current, camera.fov, zoom, orders || wardHeight ? ARENA_CEILING : undefined);
                offsetY = Math.max(offsetY, inset * size.height);
            }
            if ((offsetX || offsetY) && (!camera.view?.enabled || camera.view.offsetX !== offsetX || camera.view.offsetY !== offsetY || camera.view.fullWidth !== size.width || camera.view.fullHeight !== size.height)) {
                camera.setViewOffset(size.width, size.height, offsetX, offsetY, size.width, size.height);
            } else if (!offsetX && !offsetY && camera.view?.enabled) camera.clearViewOffset();
        }
        // Publish the cut before the fighters (-4) project their facing, even
        // when a model or its replacement mounted after the camera.
        camera.updateMatrixWorld();
    }, -5);
    return null;
}

// ─── One fighter ─────────────────────────────────────────────────────────────

interface PopupEntry { key: number; petId: string; text: string; cls: string }

// Two frames after Suspense resolves, the fighter has appeared on the field.
function ArrivalReady({ id, notify }: { id: string; notify: (id: string) => void }) {
    const frames = useRef(0);
    useFrame(() => {
        if (++frames.current === 2) notify(id);
    });
    return null;
}

// Request paint and geometry together. FileLoader can then share one
// response, even on a cold connection without a cached model.
function recoverBattleRig(model: PetCombatModelConfig) {
    const next = alternateBattleModel(model);
    if (next) {
        const url = paintedPetUrl(next.url);
        useGLTF.preload(url);
        void preloadPetGlbAtlas(url);
    }
    return next;
}

/** Calibrates cast origins from outside the reviewed pet renderer. It sits
 * before the model so its frame hook sees each new rig before the mixer does. */
function PetMouthCalibration({ model }: { model: PetCombatModelConfig }) {
    const ref = useRef<THREE.Group>(null);
    useFrame(() => { if (ref.current?.parent) calibratePetMouth(ref.current.parent, model.yawOffset, model.visualId); }, -3);
    return <group ref={ref} />;
}

/** Measures the posed model so its shields can enclose all of it. */
function PetWardMeasure({ actorId, onPose, prepareReserve }: {
    actorId: string;
    prepareReserve: boolean;
    onPose: (pivot: THREE.Object3D | null, pads: PetFootPad[]) => void;
}) {
    const ref = useRef<THREE.Group>(null);
    const carrier = useRef<{ body: THREE.Object3D; pivot: THREE.Object3D | null; pads: PetFootPad[]; prepared: boolean } | null>(null);
    useFrame(({ gl }) => {
        const cast = ref.current?.parent;
        if (!cast) return;
        measurePetWard(actorId, cast);
        if (carrier.current?.body !== cast) {
            carrier.current = { body: cast, pivot: cast.getObjectByName("root") ?? null, pads: collectPetFootPads(cast), prepared: false };
        }
        if (prepareReserve && !carrier.current.prepared) {
            prepareShowdownReserve(gl, cast);
            carrier.current.prepared = true;
        }
        onPose(carrier.current.pivot, carrier.current.pads);
    }, -1);
    useEffect(() => {
        const cast = ref.current?.parent;
        return () => { if (cast) releasePetWard(actorId, cast); };
    }, [actorId]);
    return <group ref={ref} />;
}

function ShowdownFighter({ info, pact, incoming, displayHp, ko, guarding, statuses, victorious, introActive, journeyArrival, onArrival, onLanded, beatRef, fxRef, posRef, radii, benchedRef, restingTargetId, popups, highlight, targetable, quality, reduced, speed, wild, wildBinding, onPick, onHover }: {
    info: FighterSlotInfo;
    pact: boolean;
    incoming: boolean;
    displayHp: number;
    ko: boolean;
    guarding: boolean;
    statuses: readonly { kind: string }[];
    victorious: boolean;
    introActive: boolean;
    journeyArrival?: boolean;
    onArrival?: (id: string) => void;
    onLanded?: (id: string) => void;
    beatRef: React.MutableRefObject<SceneBeat>;
    fxRef: React.MutableRefObject<SceneFx>;
    /** petId → assigned home position (field slot or bench row). A pet with no
     *  entry (a fallen body after reinforcement) freezes where it stands. */
    posRef: React.MutableRefObject<Map<string, [number, number, number]>>;
    /** Profile-aware visible body radii shared with the dash VFX layer. */
    radii: ReadonlyMap<string, number>;
    /** Reserve ids stay hidden at their off-stage parks until a switch starts
     *  their seal release onto the field. */
    benchedRef: React.MutableRefObject<ReadonlySet<string>>;
    /** Slot-paired live opponent. Resting fighters track this exact world point. */
    restingTargetId: string | null;
    popups: PopupEntry[];
    highlight: "none" | "commander" | "targeted" | "focused";
    /** You pick your target by clicking the CREATURE, not a name card. */
    targetable: boolean;
    /** One battle-selected preset owns model materials, identity VFX, and lights. */
    quality: PetVisualQualityConfig;
    reduced: boolean;
    speed: number;
    wild: boolean;
    wildBinding?: WildBindingCinematic | null;
    onPick: (petId: string) => void;
    onHover: (petId: string | null) => void;
}) {
    const group = useRef<THREE.Group>(null);
    const impactRing = useRef<THREE.Mesh>(null);
    const impactMat = useRef<THREE.MeshBasicMaterial>(null);
    const guardBubble = useRef<THREE.Mesh>(null);
    const tint = ELEMENT_TINT[info.view.element] ?? ELEMENT_TINT.None;
    const guard = useMemo(() => createGuardSurface(tint), [tint]);
    const reticle = useRef<THREE.Mesh>(null);
    const selRing = useRef<THREE.Mesh>(null);
    const teamRing = useRef<THREE.Mesh>(null);
    const shadow = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>(null);
    const hitBox = useRef<THREE.Mesh>(null);
    /** Where this fighter currently stands — switches hold a fixed field mark. */
    const standing = useRef<[number, number, number] | null>(null);
    const reposition = useRef<{ x: number; z: number; distance: number; elapsed: number; retreat: boolean } | null>(null);
    const evade = useRef<{ at: number; path: ReturnType<typeof showdownDodgeLanding> } | null>(null);
    const fallbackInk = useRef<THREE.MeshBasicMaterial>(null);
    const fallbackPlane = useRef<THREE.Mesh>(null);
    const fallbackSocket = useRef<THREE.Object3D>(null);
    /** Hit-stop-aware presentation clock fed to the skeletal mixer. */
    const timeline = useRef(0);
    const cardPresence = useRef<ShowdownPresence>({ present: !ko });
    const cardGone = useRef(ko);
    const sealReady = useRef(false);
    const landed = useRef(false);
    const [lateRig, setLateRig] = useState(false);
    const settleSeal = useCallback(() => { sealReady.current = true; }, []);
    const opponent = info.side === "enemy" ? wild ? "wild" : "trained" : undefined;
    /** Opening pet entrance begins once the VS card clears. */
    const entranceAt = useRef<number | null>(null);
    // An unavailable primary mesh still has its own fully rigged battle
    // model. Remount once for that URL before using its baked poses.
    const [failed, setFailed] = useState<{ source?: string; next: PetCombatModelConfig | null }>();
    const rig = failed && failed.source === info.model?.url ? failed.next : info.model;
    const modelCalibration = useMemo(
        () => info.model ? petDuelModelCalibration(info.model) : null,
        [info.model],
    );
    const rarityScale = showdownRarityScale(info.view.rarity);
    const shadowOpacity = ko ? .14 : (modelCalibration?.shadowOpacity ?? .34) + .16;
    const shadowPoint = useMemo(() => new THREE.Vector3(), []);
    const projectPads = useMemo(() => createPetPadProjection(), []);
    const updateShadow = useCallback((pivot: THREE.Object3D | null, pads: PetFootPad[]) => {
        const mark = shadow.current;
        if (!mark || !group.current?.visible) return;
        // The formation slot stays home. The shadow follows the body in XZ
        // but never leaves the floor during a leap, switch or withdrawal.
        mark.position.y = (FLOOR_Y + .018 - group.current.position.y) / group.current.scale.y;
        const height = pivot ? pivot.getWorldPosition(shadowPoint).y - FLOOR_Y : 0;
        if (pivot) {
            const axis = pivot.matrixWorld.elements;
            mark.rotation.z = Math.atan2(axis[8], axis[10]) - (info.model?.yawOffset ?? 0);
        }
        const airborne = THREE.MathUtils.smoothstep(height, .015, .8);
        const uniforms = mark.material.uniforms;
        uniforms.strength.value = shadowOpacity * (1 - .63 * airborne);
        uniforms.aspect.value = projectPads(pads, mark, uniforms.pads.value);
    }, [info.model, projectPads, shadowOpacity, shadowPoint]);
    // Species performance identity (pet-hero-moves): the stalk idles, charger
    // drives and dragon looms authored for the coliseum were NEVER wired into
    // Showdown — every pet fell to the EMPTY_POSE generic. The base style
    // carries idle/dash personality; the per-beat style below reshapes it per
    // MOVE so a crush, a cast and a signature carry different bodies.
    const baseStyle = useMemo<PetHeroMoveStyle>(
        () => petHeroMoveStyle({ petId: info.view.templateId, petName: info.view.name, profile: info.model?.profile ?? null }),
        [info.view.templateId, info.view.name, info.model],
    );
    const actionStyle = useRef<{ index: number; style: PetHeroMoveStyle }>({ index: -1, style: "generic" });
    const performanceVariant = useMemo(
        () => showdownPerformanceVariant(`${info.view.templateId ?? info.view.id}:${info.view.name}`),
        [info.view.id, info.view.name, info.view.templateId],
    );
    const signature = useMemo<PetSignaturePerformance>(() => petSignaturePerformance({
        id: info.view.templateId ?? info.view.id,
        name: info.view.name,
        element: info.view.element,
        rarity: info.view.rarity,
        profile: info.model?.profile ?? "quadruped",
    }), [info.model?.profile, info.view.element, info.view.id, info.view.name, info.view.rarity, info.view.templateId]);
    const frame = useRef<PetModelFrame>({
        ...DEFAULT_PET_MODEL_FRAME,
        faceX: showdownLaneFacing(info.side)[0],
        faceZ: showdownLaneFacing(info.side)[1],
        lockTargetFacing: true,
        turnRate: 10,
        maxTurnPerFrame: Math.PI / 12,
        statuses: [],
        signature,
    });
    const statusKinds = useMemo(() => statuses.map(status => status.kind), [statuses]);
    const recallScene = usePetRecallController();
    const [failedSprite, setFailedSprite] = useState<string>();
    const [failedAtlas, setFailedAtlas] = useState<string>();
    // A stalled model can outlast the VS card. Give only that fighter its
    // own animated poses until Suspense swaps in the loaded skeleton.
    useEffect(() => {
        if (introActive || !onLanded || !rig) return;
        const timer = window.setTimeout(() => {
            if (!sealReady.current) setLateRig(true);
        }, 1200);
        return () => window.clearTimeout(timer);
    }, [introActive, onLanded, rig]);
    const needsSheet = !rig || lateRig;
    const sheet = needsSheet && info.model ? warfrontImpostorAtlasUrl(info.model.url) : null;
    const atlas = sheet === failedAtlas ? null : sheet;
    const sprite = atlas ?? (failedSprite === info.art.sprite ? info.art.fallback : info.art.sprite);
    const fallbackTexture = useMemo(() => {
        if (!needsSheet) return null;
        const t = new THREE.TextureLoader().load(sprite, undefined, undefined, () => {
            if (atlas) setFailedAtlas(atlas);
            else if (sprite !== info.art.fallback) setFailedSprite(sprite);
        });
        t.colorSpace = THREE.SRGBColorSpace;
        if (atlas) {
            t.generateMipmaps = false;
            t.minFilter = THREE.LinearFilter;
            t.repeat.set(.25, .25);
            t.offset.y = .75;
        }
        return t;
    }, [needsSheet, atlas, sprite, info.art.fallback]);
    useEffect(() => () => fallbackTexture?.dispose(), [fallbackTexture]);

    // A fighter writes the beat (-4), the mount identifies its skin (-3),
    // the pose mixer advances (-2), then travel (-1) and paint (0) sample it.
    // Suspense can mount any of these components after their siblings.
    useFrame((_, delta) => {
        const f = frame.current;
        if (recallScene?.snapshot()) return;
        const beat = beatRef.current;
        const fx = fxRef.current;
        const now = performance.now();
        // Home = assigned slot; standing = where the body actually is. Switches
        // pin both companions to the outgoing pet's field mark while the seals
        // perform the handoff. Fallen pets stay where they dropped.
        const home = posRef.current.get(info.view.id) ?? standing.current ?? info.basePos;
        if (!standing.current) standing.current = [home[0], home[1], home[2]];
        const stand = standing.current;
        let walkX = 0, walkZ = 0, walking = false;
        // Preserve the last planted heading when the final target disappears.
        f.freezeFacing = ko || victorious;
        const actorScale = (modelCalibration?.modelScale ?? 1) * rarityScale;
        f.crossing = undefined;
        const switchMotion = beat.switches?.get(info.view.id);
        const switchFraction = switchMotion ? showdownBeatProgress(beat, now) : 0;
        let switchScale = 1, switchLift = 0, switchHidden = false;
        if (!ko && switchMotion) {
            stand[0] = switchMotion.position[0];
            stand[2] = switchMotion.position[2];
            if (switchMotion.role === "seal") {
                const draw = reduced
                    ? (switchFraction >= .44 ? 1 : 0)
                    : THREE.MathUtils.smoothstep(switchFraction, .16, .5);
                switchScale = Math.max(.02, 1 - draw * .98);
                switchLift = reduced ? 0 : draw * .5;
                switchHidden = switchFraction >= (reduced ? .48 : .52);
            } else {
                const forcedRelease = beat.event?.t === "switch" && beat.event.reinforcement;
                const releaseStart = forcedRelease ? .49 : .79;
                const release = reduced
                    ? (switchFraction >= (forcedRelease ? .4 : .52) ? 1 : 0)
                    : THREE.MathUtils.smoothstep(switchFraction, releaseStart, releaseStart + .19);
                switchScale = reduced ? 1 : Math.max(.02, release);
                switchLift = reduced ? 0 : .56 * (1 - release) + Math.sin(Math.PI * release) * .24;
                switchHidden = switchFraction < (reduced ? (forcedRelease ? .4 : .52) : releaseStart);
            }
        } else if (!ko) {
            if (benchedRef.current.has(info.view.id)) {
                // After the seal closes, the outgoing pet stays hidden at its
                // reserve park instead of running through the arena.
                stand[0] = home[0];
                stand[2] = home[2];
            } else {
                const dx = home[0] - stand[0];
                const dz = home[2] - stand[2];
                const dist = Math.hypot(dx, dz);
                const prior = reposition.current;
                const route = prior?.x === home[0] && prior.z === home[2] ? prior : null;
                if (!reduced && dist > 0 && (route || dist > .06)) {
                    walking = true;
                    const shift = route ?? {
                        x: home[0], z: home[2], distance: dist, elapsed: 0,
                        retreat: dx * f.faceX + dz * f.faceZ < 0,
                    };
                    reposition.current = shift;
                    shift.elapsed += delta;
                    const left = shift.distance * (1 - formationProgress(shift.distance, shift.elapsed));
                    walkX = dx / dist; walkZ = dz / dist;
                    stand[0] = home[0] - walkX * left;
                    stand[2] = home[2] - walkZ * left;
                } else {
                    stand[0] = home[0]; stand[2] = home[2];
                }
            }
        }
        if (!walking) reposition.current = null;
        let px = stand[0], pz = stand[2];
        let py = home[1];
        const laneFacing = showdownLaneFacing(info.side);
        const watchId = showdownFocusId(info.view.id, info.side, restingTargetId,
            !reduced && beat.event?.t === "action" ? beat.event : undefined);
        const restingTarget = watchId ? posRef.current.get(watchId) : undefined;
        let [faceX, faceZ] = restingTarget
            ? resolveOpponentFacing(stand[0], stand[2], restingTarget[0], restingTarget[2], laneFacing[0], laneFacing[1])
            : laneFacing;
        f.moving = false;
        f.speed = 0;
        f.casting = false;
        f.attackPhaseProgress = undefined;
        f.attackTravel = undefined;
        f.attackCurve = undefined;
        f.dodgeProgress = undefined;
        f.talonReach = 0;
        f.plantedStrike = false;
        f.fistReach = 0;
        f.billOpen = 0;

        // Leave the actor at the floor through impact, settling and recall.
        if (!ko) cardGone.current = false;

        // A reserve parked at its off-stage tunnel is not drawn. During a
        // switch, only the companion currently being sealed or released is
        // visible; neither one walks to a different slot.
        if (group.current) {
            const visibleForSwitch = switchMotion ? !switchHidden : !benchedRef.current.has(info.view.id) || walking || (ko && !pact);
            group.current.visible = visibleForSwitch && !cardGone.current;
        }

        // Hit-stop-aware presentation clock: skeletal time crawls during the
        // contact freeze, so impacts have fighting-game weight.
        const presentationScale = now < fx.hitStopUntil ? 0.06 : now < fx.slowUntil ? fx.slowScale : 1;
        timeline.current += delta * presentationScale;
        f.timeline = timeline.current;
        advanceShowdownPresence(cardPresence.current, ko, now, beat.index, f.timeline, delta, speed);
        f.contactPose = true;
        f.performanceVariant = performanceVariant;
        f.signature = signature;
        if (journeyArrival === false || (reduced && !pact)) {
            f.entranceProgress = 1;
        } else if (journeyArrival || !introActive) {
            if (entranceAt.current === null) entranceAt.current = timeline.current;
            f.entranceProgress = Math.min(1, (timeline.current - entranceAt.current) / 0.92);
        } else {
            entranceAt.current = null;
            f.entranceProgress = undefined;
        }
        // A late model can finish its seal after the landing animation.
        // Report the first planted frame only when both have completed.
        if (onLanded && !landed.current && sealReady.current && f.entranceProgress === 1 && (!fallbackPlane.current || fallbackTexture?.image)) {
            landed.current = true;
            onLanded(info.view.id);
        }
        // Reserve the opening arc while the intro is up. The camera runs
        // before each fighter, so it has room for the first visible pose.
        if (!pact && rig && f.entranceProgress !== 1) {
            const height = rig.targetHeight * (modelCalibration?.modelScale ?? 1) * rarityScale;
            fx.arrivalLift.set(info.view.id, showdownArrivalClearance(signature, height, f.entranceProgress ?? 0));
        } else if (fx.arrivalLift.size) {
            fx.arrivalLift.delete(info.view.id);
        }
        const beatFraction = showdownBeatProgress(beat, now);
        // Keep one cast origin throughout the attack. A rig that finished
        // decoding mid-strike takes over on recovery, with its pose already running.
        if (lateRig && sealReady.current && (beat.event?.t !== "action" || beatFraction >= .96)) {
            setLateRig(false);
        }
        if (!reduced && beat.meleeRoute?.detoured && beat.event?.t === "action"
            && watchId === beat.event.actorId && showdownActionTargetId(beat.event) === info.view.id) {
            // Follow the attacker around the obstacle so the two muzzles
            // face the same point when the impact effect fires.
            const drive = showdownMeleeDrive(beatFraction, actionRhythm(beat.event));
            const runner = showdownRoutePoint(beat.meleeRoute, drive);
            [faceX, faceZ] = resolveOpponentFacing(stand[0], stand[2], runner.x, runner.z, laneFacing[0], laneFacing[1]);
        }

        const lastHit = fx.hitAt.get(info.view.id) ?? 0;
        const wallSinceHit = now - lastHit;
        const reactionAge = showdownReactionAge(now, lastHit, fx.reactionHold.get(info.view.id) ?? 0);
        const lastDodge = fx.dodgeAt.get(info.view.id) ?? 0;
        const dodgeAge = now - lastDodge;

        if (ko) {
            f.motion = "dead";
            f.victorious = false;
            f.moveStyle = baseStyle;
        } else if (beat.event && beat.event.t === "action" && beat.event.actorId === info.view.id) {
            const ev = beat.event as ActionEvent;
            const frac = beatFraction;
            if (ev.moveKind === "guard" || ev.moveKind === "cover") {
                // Guard and Rest used to leave every pet in its ordinary idle.
                // The model layer now gives both actions a rig-safe full-body
                // performance, so utility turns remain as alive as attacks.
                f.motion = frac < 0.88 ? "guard" : "idle";
                if (f.motion === "guard") f.attackPhaseProgress = frac / .88;
                f.moveStyle = baseStyle;
                f.moveName = ev.moveName;
                f.moveKind = ev.moveKind;
                f.attackPace = undefined;
            } else if (ev.moveKind === "rest") {
                f.motion = frac < 0.88 ? "rest" : "idle";
                if (f.motion === "rest") f.attackPhaseProgress = frac / .88;
                f.moveStyle = baseStyle;
                f.moveName = ev.moveName;
                f.moveKind = ev.moveKind;
                f.attackPace = undefined;
            } else {
                // The MOVE reshapes the species pose (a crush pounces, a cast
                // rears, a push slams) — recomputed once per beat, not per frame.
                if (actionStyle.current.index !== beat.index) {
                    actionStyle.current = {
                        index: beat.index,
                        style: petHeroMoveStyle({
                            petId: info.view.templateId, petName: info.view.name,
                            move: ev.moveName, kind: ev.moveKind, profile: info.model?.profile ?? null,
                        }),
                    };
                }
                f.moveStyle = actionStyle.current.style;
                f.moveName = ev.moveName;
                f.moveKind = ev.moveKind;
                const rhythm = actionRhythm(ev);
                f.attackPhaseProgress = showdownAttackPhase(frac, rhythm, ev.delivery === "melee",
                    ev.super && ev.delivery === "ranged" ? ev.element : undefined);
                // Attack take pacing and pose windows use the same weight-aware
                // phrase as contact side effects and travel VFX.
                f.attackPace = rhythm.attackPace;
                const targetId = showdownActionTargetId(ev);
                const targetPos = targetId ? posRef.current.get(targetId) : undefined;
                if (targetPos && targetId && targetId !== info.view.id) {
                    const dx = targetPos[0] - stand[0];
                    const dz = targetPos[2] - stand[2];
                    const len = Math.hypot(dx, dz) || 1;
                    faceX = dx / len; faceZ = dz / len;
                    const talons = info.model?.profile === "avian" && usesPetTalons(info.model.visualId, ev);
                    if (beat.presentation?.arena?.paint === "tentacle") {
                        // The arm, followed by a crest of water, crosses the lane.
                        // The animal's mantle and seven supporting arms stay home.
                        f.plantedStrike = true;
                        f.motion = frac < rhythm.windupStart ? "idle" : frac < rhythm.contact ? "windup"
                            : frac < rhythm.contactEnd ? "strike" : frac < rhythm.recoverEnd ? "recover" : "idle";
                        f.fistReach = THREE.MathUtils.smoothstep(frac, rhythm.dashStart - .06, rhythm.dashStart + .093)
                            * (1 - THREE.MathUtils.smoothstep(frac, rhythm.contact, rhythm.recoverEnd));
                        if (f.motion === "windup") f.attackPhaseProgress = THREE.MathUtils.clamp(
                            (frac - rhythm.windupStart) / (rhythm.contact - rhythm.windupStart), 0, 1);
                    } else if (ev.delivery === "melee") {
                        const radius = radii.get(info.view.id) ?? .82;
                        // Species-sized contact: compact pets close farther;
                        // legendary bodies stop earlier. The same radii place the
                        // VFX burst, so body and light agree on where impact is.
                        const contact = showdownMeleeContact(
                            stand[0], stand[2], targetPos[0], targetPos[2],
                            radius,
                            radii.get(targetId) ?? 0.82,
                            signature.strikeDrive, showdownStrikeExtension(info.model?.visualId, radius, talons),
                        );
                        const drive = showdownMeleeDrive(frac, rhythm);
                        if (info.model && usesPetFist(info.model.visualId, ev)) {
                            f.fistReach = THREE.MathUtils.smoothstep(drive, .08, .93);
                        }
                        if (talons) {
                            f.talonReach = THREE.MathUtils.smoothstep(drive, .1, .94);
                        }
                        const travel = beat.meleeRoute?.length ?? contact.travel;
                        // The skeleton computes its own lift and foot targets.
                        // Undo the presentation scale outside PetModel3D here.
                        f.attackTravel = travel / actorScale;
                        if (!rig && !atlas && ((frac >= rhythm.dashStart && frac < rhythm.contact)
                            || (frac >= rhythm.contactEnd && frac < rhythm.recoverEnd))
                            && !showdownCoiledStriker(info.model?.visualId)) {
                            py += showdownRecoveryLift(f.attackPhaseProgress, info.model?.profile ?? "quadruped", travel);
                        }
                        px = stand[0] + faceX * contact.travel * drive;
                        pz = stand[2] + faceZ * contact.travel * drive;
                        if (beat.meleeRoute) {
                            const point = showdownRoutePoint(beat.meleeRoute, drive);
                            // Preserve a reserve's in-progress entrance at the
                            // start, then converge on the shared contact route.
                            px = point.x + (stand[0] - beat.meleeRoute.points[0].x) * (1 - drive);
                            pz = point.z + (stand[2] - beat.meleeRoute.points[0].z) * (1 - drive);
                            if (beat.meleeRoute.detoured && travel > 0 && frac < rhythm.recoverEnd) {
                                // Backstep along the same tangent on the way home.
                                // The final segment points directly at the target.
                                faceX = point.dx;
                                faceZ = point.dz;
                                const route = beat.meleeRoute;
                                f.attackCurve = { length: travel, sample: at => showdownRoutePoint(route, at) };
                            }
                        }
                        f.motion = frac < rhythm.windupStart ? "idle"
                            : frac < rhythm.dashStart ? "windup"
                            : frac < rhythm.contact ? "dash"
                            : frac < rhythm.contactEnd ? "strike"
                            : frac < rhythm.recoverEnd ? "recover" : "idle";
                        if (f.motion === "dash" && travel > 0) {
                            f.moving = true;
                            f.moveX = faceX;
                            f.moveZ = faceZ;
                            const previous = showdownMeleeDrive(frac - .005, rhythm);
                            f.speed = (drive - previous) * travel / (.005 * beat.durationMs / 1000);
                        }
                    } else {
                        if (talons) f.talonReach = showdownTalonCastReach(frac, rhythm);
                        if (info.model && usesPetBill(info.model.visualId, ev)) {
                            f.billOpen = showdownCastExtension(frac, rhythm);
                        }
                        if (info.model && usesPetFist(info.model.visualId, ev)) {
                            f.fistReach = showdownFistExtension(frac, rhythm);
                        }
                        f.motion = frac < showdownCastGather(rhythm) ? "idle"
                            : frac < showdownCastRelease(rhythm) ? "windup"
                            : frac < rhythm.contactEnd ? "strike"
                            : frac < rhythm.recoverEnd ? "recover" : "idle";
                        // Keep the dedicated cast take alive through release and
                        // recovery so it cannot snap back to the melee bank on
                        // the exact impact frame.
                        f.casting = f.motion !== "idle";
                    }
                } else {
                    f.motion = frac < (ev.delivery === "melee" ? rhythm.windupStart : showdownCastGather(rhythm)) ? "idle"
                        : frac < (ev.delivery === "melee" ? rhythm.contact : showdownCastRelease(rhythm)) ? "windup"
                        : frac < rhythm.contactEnd ? "strike"
                        : frac < rhythm.recoverEnd ? "recover" : "idle";
                    f.casting = ev.delivery !== "melee" && f.motion !== "idle";
                }
            }
        } else if (switchMotion && !ko) {
            // The summoning seal supplies the light. Starting a cast here
            // pitches the rear feet through the floor before the seal lifts.
            f.motion = switchMotion.role === "seal" && switchFraction >= .2 && switchFraction < .59 ? "stagger" : "idle";
            f.moveStyle = baseStyle;
            f.moveName = undefined;
            f.moveKind = undefined;
            f.attackPace = undefined;
        } else if (reactionAge >= 0 && reactionAge < 520 && lastHit > 0) {
            f.motion = "stagger";
            f.attackPhaseProgress = reactionAge / 520;
            f.hit = 1 - f.attackPhaseProgress;
            f.impactPower = fx.hitPower.get(info.view.id) ?? 0.55;
            f.moveStyle = baseStyle;
            f.moveName = undefined;
            f.moveKind = undefined;
            f.attackPace = undefined;
        } else if (dodgeAge >= 0 && dodgeAge < 520 && lastDodge > 0) {
            f.motion = "dodge";
            f.dodgeProgress = showdownDodgePhase(dodgeAge, info.model?.profile);
            f.hit = 0;
            f.moveStyle = baseStyle;
            f.moveName = undefined;
            f.moveKind = undefined;
            f.attackPace = undefined;
        } else if (walking) {
            f.motion = "run";
            f.moving = true;
            f.speed = FORMATION_SPEED;
            f.moveX = walkX; f.moveZ = walkZ;
            // Keep watching the opposing line. The feet travel sideways or
            // backwards relative to that gaze, including on the landing.
            const route = reposition.current;
            if (route) {
                const remaining = Math.hypot(route.x - stand[0], route.z - stand[2]);
                f.crossing = {
                    time: Math.max(0, 1 - remaining / route.distance), distance: route.distance / actorScale,
                    steps: Math.max(1, Math.round(route.distance / 2.6)),
                    angle: Math.atan2(walkX, walkZ) - Math.atan2(faceX, faceZ), retreat: route.retreat,
                };
            }
            f.moveStyle = baseStyle;
            f.moveName = undefined;
            f.moveKind = undefined;
            f.attackPace = undefined;
        } else {
            // Idle keeps the species personality alive — the pouncer stalks,
            // the pack hunter circles, the dragon looms — instead of the
            // generic empty pose the mode used to fall back to.
            f.motion = "idle";
            f.hit = 0;
            f.moveStyle = baseStyle;
            f.moveName = undefined;
            f.moveKind = undefined;
            f.attackPace = undefined;
        }
        // Even if the model fails to load, keep the illustration over its
        // own shadow. A hit flashes through the ink on the existing frame.
        if (fallbackInk.current) {
            const energy = !ko && lastHit > 0 ? showdownReactionRecoil(
                fx.hitPower.get(info.view.id) ?? .55, info.model?.profile ?? "quadruped", reactionAge,
            ) * signature.recoil : 0;
            const tint = 1 - Math.min(.64, energy);
            fallbackInk.current.color.setRGB(1, tint, tint);
        }
        if (f.motion === "dodge" && f.dodgeProgress !== undefined && f.dodgeProgress < 1) {
            if (evade.current?.at !== lastDodge) {
                const neighbours = [...posRef.current]
                    .filter(([id]) => id !== info.view.id && !benchedRef.current.has(id))
                    .map(([id, pos]) => ({ x: pos[0], z: pos[2], radius: radii.get(id) ?? 0.82 }));
                const path = showdownDodgeLanding({ x: px, z: pz }, faceX, faceZ,
                    radii.get(info.view.id) ?? .82, neighbours, info.model?.profile ?? "quadruped",
                    performanceVariant, signature.agility);
                evade.current = { at: lastDodge, path };
            }
            const path = evade.current.path;
            const step = showdownDodgeStep(f.dodgeProgress, path.angle);
            faceX = path.faceX;
            faceZ = path.faceZ;
            px += path.x * step.amount;
            pz += path.z * step.amount;
            if (path.distance > .01) {
                f.crossing = { distance: path.distance / actorScale, steps: 1, time: step.time, angle: step.angle };
            }
            if (!rig && !atlas) py += .25 * Math.sin(Math.PI * step.time);
        } else evade.current = null;
        if (reduced || !rig || ko || walking) f.reaction = undefined;
        else {
            const own = info.view.id;
            const action = beat.event?.t === "action" ? beat.event : undefined;
            const direction = beat.presentation?.arena;
            const target = action && showdownActionTargetId(action);
            let glanceAt: string | undefined;
            let protect = 0, threatened = 0, acknowledge = 0, mourn = 0;
            if (action && direction) {
                const rhythm = actionRhythm(action), u = beatFraction;
                const reach = THREE.MathUtils.smoothstep(u, rhythm.windupStart, rhythm.contact - .03);
                const settle = 1 - THREE.MathUtils.smoothstep(u, rhythm.contactEnd, .94);
                const answer = Math.sin(Math.PI * THREE.MathUtils.smoothstep(u, rhythm.contact, .95));
                if (direction.protector === own || target === own && action.actorId !== own && action.actorSide !== info.side) {
                    if (direction.protector === own) {
                        protect = reach * settle;
                        glanceAt = target;
                        if (direction.intercept && f.motion === "idle") {
                            const travel = direction.intercept;
                            const dash = showdownCoverPhase(u, rhythm);
                            px += travel.x * dash.distance;
                            pz += travel.z * dash.distance;
                            if (dash.time > 0 && dash.time < 1) {
                                const scale = (dash.back ? -1 : 1) / travel.distance;
                                f.motion = "run";
                                f.moving = true;
                                f.moveX = travel.x * scale;
                                f.moveZ = travel.z * scale;
                                f.speed = FORMATION_SPEED;
                                f.crossing = {
                                    distance: travel.distance / actorScale, steps: 1, time: dash.time,
                                    angle: Math.atan2(f.moveX * faceZ - f.moveZ * faceX, f.moveX * faceX + f.moveZ * faceZ),
                                    retreat: dash.back,
                                };
                            }
                        }
                        const attacker = posRef.current.get(action.actorId);
                        if (attacker) [faceX, faceZ] = resolveOpponentFacing(px, pz, attacker[0], attacker[2], faceX, faceZ);
                    } else {
                        threatened = reach * (1 - THREE.MathUtils.smoothstep(u, rhythm.contact - .03, rhythm.contact));
                    }
                }
                if (own === direction.helper || own === direction.assisted) {
                    glanceAt = action.actorId;
                    acknowledge = direction.helper === own ? reach * settle : answer;
                } else if (own === action.actorId && direction.helper) {
                    glanceAt = direction.helper;
                    acknowledge = answer * .73;
                }
                if (own === direction.partnerLost) {
                    mourn = answer;
                    glanceAt = action.targets.find(t => t.ko)?.id;
                }
            }
            const gaze = glanceAt && posRef.current.get(glanceAt);
            let glance = 0;
            if (gaze) {
                const gx = gaze[0] - px, gz = gaze[2] - pz;
                glance = Math.atan2(gx * faceZ - gz * faceX, gx * faceX + gz * faceZ)
                    * Math.max(acknowledge, mourn, protect * .26);
            }
            f.reaction = { health: displayHp / Math.max(1, info.view.maxHp), glance, acknowledge,
                protect, threatened, mourn, intensity: f.impactPower ?? .55 };
        }
        f.faceX = faceX;
        f.faceZ = faceZ;
        f.statuses = statusKinds;
        f.victorious = victorious && !ko;
        f.desperate = !ko && displayHp / Math.max(1, info.view.maxHp) < 0.25;
        const bindingT = wildBinding ? Math.max(0, Math.min(1, (now - wildBinding.startedAt) / wildBinding.durationMs)) : -1;
        if (wildBinding && !ko && !introActive && info.view.id === wildBinding.playerId && !reduced) {
            if (bindingT > .08 && bindingT < .44) { f.motion = "windup"; f.casting = true; f.moveStyle = baseStyle; }
            else if (bindingT >= .44 && bindingT < .6) { f.motion = "strike"; f.casting = true; f.moveStyle = baseStyle; }
        }
        const beingBound = wildBinding && !ko && info.view.id === wildBinding.enemyId;
        const pull = beingBound && !reduced ? THREE.MathUtils.smoothstep(bindingT, .48, .87) : 0;
        if (beingBound && pull > 0 && f.motion !== "stagger") {
            f.motion = "stagger";
            f.attackPhaseProgress = undefined;
        }
        if (atlas && fallbackTexture && fallbackPlane.current && info.model) {
            // Set the plane before placing it and sampling its socket (-1).
            // A billboard updated at paint time would fire from the previous shot.
            fallbackPlane.current.quaternion.copy(_.camera.quaternion);
            const sign = showdownAtlasSign(_.camera, px, py, pz, faceX, faceZ, fallbackTexture.repeat.x);
            const cell = showdownAtlasFrame(f, info.model.targetHeight, now - (cardPresence.current.koAt ?? now), reduced);
            const move = beat.event?.t === "action" && beat.event.actorId === info.view.id ? beat.event : undefined;
            placeBattleAtlas(fallbackPlane.current, fallbackTexture, fallbackSocket.current, info.model.visualId, cell, sign, move);
        } else if (fallbackPlane.current) {
            fallbackPlane.current.rotation.set(0, _.camera.rotation.y, 0);
        }
        if (group.current) {
            const calibratedGround = rig && !fallbackPlane.current ? modelCalibration?.groundOffset ?? 0 : 0;
            group.current.position.set(px, py + calibratedGround + pull * 2.35 + switchLift, pz);
            group.current.scale.setScalar((1 - pull * .98) * switchScale);
            if (beingBound && bindingT > .91) group.current.visible = false;
        }

        // Impact burst: an expanding, fading shockwave ring at the feet for
        // ~0.45s after a landed hit. Driven entirely off fx.hitAt — no re-render.
        if (impactRing.current && impactMat.current) {
            const t = wallSinceHit / 450;
            const active = lastHit > 0 && t >= 0 && t < 1;
            impactRing.current.visible = active;
            if (active) {
                const s = 0.5 + t * 1.9;
                impactRing.current.scale.set(s, s, s);
                impactMat.current.opacity = 0.85 * (1 - t) * (1 - t);
            }
        }
        // Reticle: spin + bob so a targetable creature reads as interactive.
        if (reticle.current) {
            reticle.current.rotation.z = pact || highlight === 'focused' ? -Math.PI/2 : now * 0.0022;
            const bob = reduced && (pact || highlight === 'focused') ? 1 : 1 + Math.sin(now * 0.005) * 0.12;
            reticle.current.scale.setScalar(bob);
        }
        // The ring, the tap box and the shells were one size for every pet;
        // they follow the measured body, never smaller than before.
        const body = petWardFit(info.view.id).body;
        // Leave the formation mark on the floor. Only the contact shadow
        // follows a moving animal, so a leap clears its original footprint.
        const mark = selRing.current ?? teamRing.current;
        if (mark) {
            mark.position.x = stand[0] - px;
            mark.position.z = stand[2] - pz;
            mark.visible = !switchMotion || switchScale > .95;
        }
        if (selRing.current) {
            const footprint = Math.min(1.8, Math.max(1.2, (body?.reach ?? 0) * .7));
            const pulse = footprint * (reduced ? 1 : 1 + Math.sin(now * .004) * .025);
            selRing.current.scale.set(pulse, pulse, pulse);
        }
        if (hitBox.current && body) {
            // Capped so a long pet's box cannot reach over a neighbour in a lineup.
            const tall = Math.max(1, body.top / 2.4), wide = Math.min(1.5, Math.max(1, body.reach * 2 / 2.1));
            hitBox.current.scale.set(wide, tall, wide);
            hitBox.current.position.y = 1.05 * tall;
        }
        // Keep the pet visible through the shield. Only a real block
        // sends a wave out from the side that took the hit.
        if (guardBubble.current) {
            guardBubble.current.visible = guarding && !ko;
            if (guarding && !ko) {
                const pulse = reduced ? 1 : 1 + Math.sin(now * .004) * .012;
                const ward = petWardFit(info.view.id);
                const wide = Math.max(1.35, ward.radius), tall = Math.max(1.35, ward.base + ward.height - 1);
                guardBubble.current.scale.set(pulse * wide, pulse * tall, pulse * wide);
                const blocked = lastHit >= beat.startedAt && beat.event?.t === "action"
                    && beat.event.targets.some(target => target.id === info.view.id && target.guarded && target.damage > 0);
                guard.update(now, blocked ? lastHit : 0, faceX, faceZ, reduced);
            }
        }
    }, -4);

    const myPopups = popups.filter((p) => p.petId === info.view.id);
    const labelY = rig
        ? rig.targetHeight * (modelCalibration?.modelScale ?? 1) * rarityScale
            + (modelCalibration?.labelOffset ?? 0.5)
        : 2.5;

    const bakedPet = fallbackTexture && (
        <PetSummon3D dynamicLight={!rig && quality.dynamicPetLight} opponent={opponent} summonOnMount={introActive && !info.view.benched && !ko} presence={cardPresence} reducedMotion={reduced} onComplete={rig ? undefined : settleSeal} onRecallComplete={() => { cardGone.current = ko; }}>
            {onArrival && <ArrivalReady id={info.view.id} notify={onArrival} />}
            <mesh key={sprite} ref={fallbackPlane} name={petCastModelName(info.view.id)} position={[0, 1.05, 0]}
                scale={atlas && info.model ? info.model.targetHeight * (modelCalibration?.modelScale ?? 1) * rarityScale * 1.5 : 2}>
                <object3D ref={fallbackSocket} name="mouth_socket" position={petIdleMouth(info.model?.visualId ?? info.view.templateId, 1, 1)} />
                <planeGeometry args={[1, 1]} />
                <meshBasicMaterial ref={fallbackInk} map={fallbackTexture} {...TRANSPARENT_UNLIT_PROPS} alphaTest={0.06} />
            </mesh>
        </PetSummon3D>
    );
    return (
        <group ref={group} position={info.basePos} userData={{ showdownLights: Number(!!rig) + Number(!opponent && !reduced) }}>
            {/* Invisible hit volume — the creature itself is the target button.
                Sized generously so a tap lands on a phone, and only interactive
                while this pet is a legal pick (so it never steals a stray click
                during playback). Attached to the moving group, so it tracks the
                body through lunges and lineup repositioning. */}
            <mesh
                ref={hitBox}
                position={[0, 1.05, 0]}
                visible={false}
                onPointerOver={targetable ? (e) => { e.stopPropagation(); onHover(info.view.id); } : undefined}
                onPointerOut={targetable ? (e) => { e.stopPropagation(); onHover(null); } : undefined}
                onClick={targetable ? (e) => { e.stopPropagation(); onPick(info.view.id); } : undefined}
            >
                <boxGeometry args={[2.1, 2.4, 2.1]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
            {bakedPet}
            {rig && (
                <PetModelBoundary key={rig.url} onFail={() => setFailed({ source: info.model?.url, next: recoverBattleRig(rig) })}>
                    {/* The coat and the friendly seal each add a light. Hold
                        their slots while loading so late arrivals reuse the
                        same lighting programs as their teammates. */}
                    <Suspense fallback={<>
                        {quality.dynamicPetLight && <pointLight intensity={0} />}
                        {quality.dynamicPetLight && !opponent && !reduced && <pointLight intensity={0} />}
                    </>}>
                        <PetSummon3D reserveAura={quality.dynamicPetLight} dynamicLight={quality.dynamicPetLight} opponent={opponent} summonOnMount={introActive && !info.view.benched && !ko} presence={cardPresence} reducedMotion={reduced} onComplete={settleSeal} onRecallComplete={() => { cardGone.current = ko; }}>
                        {/* Physical presence follows rarity — a mythic stands
                            visibly larger than a standard. Purely visual; the
                            reticle, rings and popups are siblings and keep
                            their shared scale. */}
                        <group visible={!lateRig} name={lateRig ? "" : petCastModelName(info.view.id)} scale={(modelCalibration?.modelScale ?? 1) * rarityScale}>
                            <PetMouthCalibration model={rig} />
                            {!lateRig && <PetWardMeasure actorId={info.view.id} onPose={updateShadow} prepareReserve={incoming} />}
                            <PetModel3D config={rig} frame={frame} poseBeforeEffects element={info.view.element} signature={signature} quality={quality} surfaceTreatment={info.surface} />
                            {!ko && info.collarId && <PetCollarAura collarId={info.collarId} timeline={timeline} haloVisible={quality.id !== 'low'} />}
                        </group>
                        </PetSummon3D>
                        {onArrival && <ArrivalReady id={info.view.id} notify={onArrival} />}
                    </Suspense>
                </PetModelBoundary>
            )}
            {/* The broad shadow and individual paw contacts share this plane. */}
            <mesh ref={shadow}
                rotation={[-Math.PI / 2, 0, 0]}
                position={[0, 0.02, 0]}
                scale={rig && modelCalibration
                    ? [
                        Math.max(0.92, rig.targetHeight * modelCalibration.modelScale * rarityScale
                            * (rig.profile === "serpentine" ? .74 : modelCalibration.shadowDepth * 1.14)),
                        Math.max(1.1, rig.targetHeight * .83 * modelCalibration.modelScale * rarityScale * modelCalibration.shadowWidth),
                        1,
                    ]
                    : [0.85, 0.5, 1]}
            >
                <PetGroundMark kind="shadow" color="#130f1c" opacity={shadowOpacity} />
            </mesh>
            {/* Impact shockwave ring (visibility driven per-frame). */}
            <mesh ref={impactRing} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} visible={false}>
                <ringGeometry args={[0.7, 0.92, 40]} />
                <meshBasicMaterial ref={impactMat} color={tint} {...TRANSPARENT_UNLIT_PROPS} opacity={0} side={THREE.DoubleSide} />
            </mesh>
            {/* Guard shell. */}
            <mesh ref={guardBubble} position={[0, 1.0, 0]} visible={false}>
                <sphereGeometry args={[1, 48, 32]} />
                <shaderMaterial vertexShader={guardVertex} fragmentShader={guardFragment}
                    uniforms={guard.uniforms} transparent depthWrite={false} toneMapped={false} />
            </mesh>
            {/* Persistent painted status auras: burning pets burn, frozen pets frost. */}
            {!ko && !victorious && <StatusAuraFx statuses={statuses} actorId={info.view.id} reduced={reduced} />}
            {highlight !== "none" && (
                <mesh ref={selRing} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
                    <PetGroundMark kind="selected" color={highlight === "focused" ? "#fff4a2" : highlight === "commander" ? "#ffe2a0" : "#ff8470"} opacity={.96} />
                </mesh>
            )}
            {/* Floating reticle: the "this is clickable" affordance. */}
            {targetable && !ko && (
                <Billboard position={[0, labelY, 0]}>
                    <mesh ref={reticle}>
                        <ringGeometry args={highlight === 'focused' ? [0, 0.5, 3] : [pact ? 0 : 0.3, 0.4, 3]} />
                        <meshBasicMaterial color={highlight === 'focused' ? '#fff4a2' : pact ? '#ffdb83' : '#f87171'} {...TRANSPARENT_UNLIT_PROPS} opacity={0.95} side={THREE.DoubleSide} />
                    </mesh>
                </Billboard>
            )}
            {!ko && highlight === "none" && (
                <mesh ref={teamRing} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]}>
                    <PetGroundMark kind="team" color={tint} opacity={.58} />
                </mesh>
            )}
            {myPopups.map((p) => (
                <Html key={p.key} center position={[0, labelY, 0]} zIndexRange={[30, 0]} wrapperClass="showdown-popup-anchor">
                    <div className={`showdown-popup ${p.cls}`}>{p.text}</div>
                </Html>
            ))}
        </group>
    );
}

// ─── Action menu + move inspector ────────────────────────────────────────────

type ShowdownMoveView = ShowdownPetView["moves"][number];

/** What the bottom-right panel reads out for the highlighted menu row. */
interface InspectorSpec {
    title: string;
    /** The kind mark drawn beside the title. */
    glyph?: ShowdownIconName;
    element?: string;
    category: string;
    description: string;
    stats?: { k: string; v: string }[];
    /** Red line under the description — overdraft, hold, empty bench. */
    warn?: string;
}

/** What a menu row DOES, as data. The rows are built by a pure function, so
 *  they cannot close over the command handlers (those reach refs, which the
 *  React compiler forbids touching during render) — the component dispatches. */
type MenuAction =
    | { t: "move"; moveIndex: number; super: boolean }
    | { t: "guard" }
    | { t: "cover"; allyId: string }
    | { t: "rest" }
    | { t: "beginSwitch" };

interface MenuRowSpec {
    key: string;
    icon: ShowdownIconName;
    /** Offense/control/support tint for the icon socket. Techniques override it
     *  with the ELEMENT tint — the type colour is what a player scans for. */
    family?: "off" | "ctl" | "sup";
    /** Set on technique rows so the socket takes the element tint. */
    element?: string;
    label: string;
    /** Short element and effect line used under road orders. */
    roadHint?: string;
    /** Short right-aligned cost/state text. */
    note?: string;
    disabled?: boolean;
    tone?: "attack" | "utility" | "signature";
    /** Stance rows (Guard/Rest/Switch) render as icon chips BESIDE the
     *  technique grid, not as grid pills — the techniques are the decision,
     *  the stances are the standing options. */
    chip?: boolean;
    action: MenuAction;
    detail: InspectorSpec;
}

/** Builds the inspector readout for one technique. Every number here is a
 *  server-sent field on the move view — nothing is recomputed client-side. */
function moveInspector(move: ShowdownMoveView, fallbackElement: string, staminaNow: number, readiness: number, partnerNote?: string, critChance = 0): InspectorSpec {
    const critical = showdownCritChance(move, critChance);
    const deficit = Math.max(0, move.cost - staminaNow);
    const holding = move.hold > readiness;
    const pace = move.priority > 1 ? "Fast" : move.priority < 1 ? "Slow" : "Even";
    // The technique's OWN element — the neutral basic reads Neutral, never the
    // pet's colour, because dodging the wheel is its whole identity.
    const element = move.element ?? fallbackElement;
    const clsLabel = move.cls === "physical" ? "Physical" : move.cls === "special" ? "Elemental" : "Status";
    return {
        title: move.name,
        glyph: move.signature ? "signature" : kindGlyph(move.kind, move.element),
        element,
        category: move.signature
            ? `Signature · ${clsLabel}`
            : `${element === "None" ? "Neutral" : element} · ${clsLabel} · ${move.kind}`,
        description: [move.effect && !/[.!?]$/.test(move.effect.trimEnd()) && (partnerNote || move.synergyElement)
            ? move.effect.trimEnd() + "." : move.effect,
            move.synergyElement ? `Synergy: a fielded ${move.synergyElement} ally empowers it.` : '',
            partnerNote,
        ].filter(Boolean).join(' '),
        stats: [
            { k: "PWR", v: move.power > 0 ? String(move.power) : "—" },
            { k: "STA", v: move.signature ? "meter" : String(move.cost) },
            { k: "PACE", v: pace },
            { k: "HOLD", v: move.hold > 0 ? `R${move.hold + 1}` : "ready" },
            // Heals, wards, boosts and signatures never land a critical hit.
            ...(critical > 0 ? [{ k: "CRIT", v: `${Math.round(critical * 100)}%` }] : []),
            ...(move.unlockLevel != null ? [{ k: "LEVEL", v: String(move.unlockLevel) }] : []),
            ...(move.reuseRounds ? [{ k: "REUSE", v: `${move.reuseRounds} rounds` }] : []),
        ],
        warn: holding
            ? `Still charging. Usable from round ${move.hold + 1}.`
            : deficit > 0
                ? `Overdraft: costs ${deficit * 2} HP and skips the next round.`
                : undefined,
    };
}

/** Assembles the command list for the pet currently taking orders. Kept OUT of
 *  the component body so it is a plain pure builder — the row objects it makes
 *  are data, and the component just renders them.
 *
 *  reference-shaped: the TECHNIQUES are the root level, in a grid, with
 *  Guard/Rest/Switch as icon chips beside them. There used to be an
 *  Attack/Skill submenu in front of them, which cost a tap every single round
 *  to reach the only decision the round actually asks. */
function buildMenuRows({
    commander, mustSwitch, moves, signature, staminaNow, meterNow, benchCount, fieldCount, commandRound, partnerNote, coverAlly,
}: {
    commander: ShowdownPetView | null;
    /** The commander's active role bonds, when the session seals partner rules. */
    partnerNote?: string;
    coverAlly?: ShowdownPetView;
    mustSwitch: boolean;
    /** Non-signature moves, each carrying its REAL index in `commander.moves`. */
    moves: { move: ShowdownMoveView; index: number }[];
    signature: ShowdownMoveView | null;
    staminaNow: number;
    meterNow: number;
    benchCount: number;
    /** Living pets on YOUR side of the field — switch redirection differs in 1v1. */
    fieldCount: number;
    commandRound: number;
}): MenuRowSpec[] {
    if (!commander) return [];
    const element = commander.element;
    const switchRow: MenuRowSpec = {
        key: "switch",
        icon: "rotate",
        family: "sup",
        label: "Switch",
        note: benchCount ? `${benchCount}` : undefined,
        tone: "utility",
        chip: true,
        disabled: !benchCount,
        action: { t: "beginSwitch" },
        detail: {
            title: "Switch",
            element,
            category: "Rotation",
            // The engine has no slot inheritance: an attack aimed at a pet that
            // leaves the field falls through to the first pet still standing
            // (or the taunt holder), which in 2v2/3v3 is usually NOT the one
            // arriving. Only in 1v1 is the incoming pet guaranteed to eat it.
            description: fieldCount > 1
                ? "Rotate a reserve in before any attack lands. Anything aimed at the pet you pull out is redirected to whoever is still standing (not necessarily the pet coming in). The one you pull out keeps regaining stamina on the bench."
                : "Rotate a reserve in before any attack lands, so the incoming pet eats the hit meant for the one you pull out. The one you pull out keeps regaining stamina on the bench.",
            warn: benchCount ? undefined : "No reserves left to send in.",
        },
    };

    // A stunned pet cannot act, but it MAY rotate out — so it gets the switch
    // decision and nothing else, both presented as full pills: in this state
    // the stance IS the decision.
    if (mustSwitch) {
        return [{ ...switchRow, chip: false }, {
            key: "hold",
            icon: "brace",
            family: "sup",
            label: "Hold the line",
            tone: "utility",
            action: { t: "guard" },
            detail: {
                title: "Hold the line",
                element,
                category: "Forced",
                description: `${commander.name} loses this action either way. Staying in keeps the slot and the field position.`,
            },
        }];
    }

    // Every technique sits at the root, the basic strike included, each under
    // its own name — "Attack" as an alias hid what the button actually threw.
    // Overdraft is allowed (it just costs HP), so a move you cannot afford
    // stays selectable. Server-sealed level, reuse and readiness gates disable
    // a technique until it can legally be chosen.
    const rows: MenuRowSpec[] = moves.map((entry): MenuRowSpec => {
        const gate = showdownMoveAvailability(entry.move, commander, commandRound);
        return {
            key: `move-${entry.index}`,
            icon: kindGlyph(entry.move.kind, entry.move.element),
            family: KIND_FAMILY[entry.move.kind],
            // The pill wears the technique's element, including neutral Tackle.
            element: entry.move.element ?? element,
            label: entry.move.name,
            note: gate.label ?? `${entry.move.cost}`,
            tone: "attack",
            disabled: gate.blocked,
            action: { t: "move", moveIndex: entry.index, super: false },
            detail: { ...moveInspector(entry.move, element, staminaNow, commander.readiness, partnerNote, commander.critChance),
                ...(gate.reason ? { warn: gate.reason } : {}) },
        };
    });
    if (signature) {
        const signatureGate = showdownMoveAvailability(signature, commander, commandRound);
        const ready = meterNow >= 100 && !signatureGate.blocked;
        rows.push({
            key: "signature",
            icon: "signature",
            element,
            label: signature.name,
            note: signatureGate.label ?? (ready ? "READY" : `${Math.round(meterNow)}%`),
            tone: "signature",
            disabled: !ready,
            action: { t: "move", moveIndex: -1, super: true },
            detail: {
                ...moveInspector(signature, element, staminaNow, commander.readiness, partnerNote),
                warn: signatureGate.reason ?? (ready ? undefined : "The signature meter is not full yet."),
            },
        });
    }
    rows.push({
        key: "guard",
        icon: "aegis",
        family: "sup",
        label: "Guard",
        note: `${SHOWDOWN_GUARD_COST}`,
        tone: "utility",
        chip: true,
        action: { t: "guard" },
        detail: {
            title: "Guard",
            element,
            category: "Stance",
            // Guarding banks LESS meter per hit than eating one (the engine pays
            // SHOWDOWN_METER_ON_GUARDED_HIT, not _ON_HIT_TAKEN) — it is only ahead
            // per point of health, because the hit is halved. Both figures come
            // from the contract so the sentence cannot drift from the table.
            description: `Guard reduces direct-hit damage this round. A guarded hit grants ${SHOWDOWN_METER_ON_GUARDED_HIT} signature meter instead of the usual ${SHOWDOWN_METER_ON_HIT_TAKEN}. Guard resolves before attacks.`,
            stats: [
                { k: "METER", v: `+${SHOWDOWN_METER_ON_GUARDED_HIT}` },
                { k: "STA", v: String(SHOWDOWN_GUARD_COST) },
                { k: "PACE", v: "Fastest" },
                { k: "HOLD", v: "ready" },
            ],
        },
    });
    rows.push({
        key: "rest",
        icon: "breath",
        family: "sup",
        label: "Rest",
        note: "+EN",
        tone: "utility",
        chip: true,
        action: { t: "rest" },
        detail: {
            title: "Catch Breath",
            element,
            category: "Stance",
            description: "Spend this action restoring stamina without healing HP. Rest acts late, so enemies may attack before it resolves.",
            stats: [
                { k: "PWR", v: "—" },
                { k: "STA", v: `+${Math.round(SHOWDOWN_REST_PCT * 100)}%` },
                { k: "PACE", v: "Slow" },
                { k: "HOLD", v: "ready" },
            ],
        },
    });
    rows.push(switchRow);
    if (coverAlly) {
        const cost = SHOWDOWN_GUARD_COST;
        const block = Math.round((1 - SHOWDOWN_GUARD_MULT) * 100) + "%";
        rows.push({
            key: "cover", icon: "brace", family: "sup", tone: "utility", label: "Cover", chip: true,
            note: String(cost), disabled: staminaNow < cost,
            action: { t: "cover", allyId: coverAlly.id },
            detail: {
                title: "Cover " + coverAlly.name, element, category: "Partner",
                description: `Block ${block} of the first direct hit on ${coverAlly.name} this round. ${commander.name} stays exposed. No stacking with Guard.`,
                warn: staminaNow < cost ? `Needs ${cost} stamina.` : undefined,
                stats: [{ k: "BLOCK", v: block }, { k: "STA", v: String(cost) }, { k: "PACE", v: "Fastest" }],
            },
        });
    }
    return rows;
}

/** Reclaims keyboard focus for a panel that has just REPLACED the control the
 *  player activated. The battle is portalled to the end of `document.body`, so
 *  focus falling back to `<body>` strands a keyboard player behind the whole
 *  background app. Never yanks focus off a live element, so a mouse player is
 *  unaffected. Mount-only on purpose: re-running would steal the caret the
 *  moment a mouse user hovered a row. */
function useReclaimFocus(container: React.RefObject<HTMLElement | null>, index = 0) {
    const wanted = useRef(index);
    useEffect(() => {
        const held = document.activeElement;
        // While a fight loads, a controller rests on the first button it finds, up in the header.
        const parked = document.documentElement.dataset.gamepadConnected === "true"
            && !!held?.closest(".showdown-takeover") && !held.closest(".pet-native-console");
        // The entrance can end with focus on the dialog itself. Hand it to
        // the new menu, while leaving a focused playback control alone.
        if (held && held !== document.body && held !== container.current?.closest(".showdown-takeover") && !parked) return;
        const buttons = container.current?.querySelectorAll<HTMLButtonElement>("button");
        (buttons?.[wanted.current] ?? buttons?.[0])?.focus({ preventScroll: true });
    }, [container]);
}

function ActionMenu({ rows, focus, onFocusRow, onSelect }: {
    rows: MenuRowSpec[];
    focus: number;
    onFocusRow: (index: number) => void;
    onSelect: (action: MenuAction) => void;
}) {
    const rowsRef = useRef<HTMLDivElement>(null);
    useReclaimFocus(rowsRef, focus);
    // The techniques render as a two-column grid with the stance chips in a
    // row beneath, but the FOCUS ORDER stays the single flat `rows` array —
    // arrows move through one list (Up/Down by a grid row, Left/Right by one),
    // Tab and screen readers see plain buttons in reading order.
    const gridCount = rows.filter((r) => !r.chip).length;
    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
        if (!buttons.length) return;
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        // Inside the grid a vertical arrow jumps a full row (two pills); once
        // past the grid's edge it lands on the chips, and vice versa.
        const step = e.key === "ArrowRight" ? 1
            : e.key === "ArrowLeft" ? -1
                : e.key === "ArrowDown" ? (at < gridCount ? 2 : 1)
                    : (at <= gridCount ? -2 : -1);
        const next = at < 0 ? 0 : Math.max(0, Math.min(buttons.length - 1, at + step));
        buttons[next]?.focus();
    };
    const renderRow = (row: MenuRowSpec, i: number) => (
        // Unavailable rows are aria-disabled, NOT natively disabled: a disabled
        // button fires no hover and takes no focus, which made the inspector
        // line explaining WHY it is unavailable ("Still charging…", "No
        // reserves left…") unreachable.
        <button
            key={row.key}
            type="button"
            aria-disabled={row.disabled || undefined}
            aria-label={row.action.t === "cover" ? row.detail.title + ", " + row.note + " stamina. " + row.detail.description : undefined}
            className={[row.chip ? "showdown-stance-chip" : "showdown-tech-pill", row.tone ?? "", row.element ? "technique" : "", row.disabled ? "is-disabled" : "", i === focus ? "focused" : ""].join(" ")}
            style={row.element
                ? { "--elem-tint": ELEMENT_TINT[row.element] ?? ELEMENT_TINT.None } as React.CSSProperties
                : undefined}
            onMouseEnter={() => onFocusRow(i)}
            onFocus={() => onFocusRow(i)}
            onClick={() => {
                // An unavailable row must SOUND unavailable: silence is
                // indistinguishable from a dropped input, and the player just
                // presses again.
                if (row.disabled) { playGameSfx("card-place", { gain: .36 }); return; }
                playPetSfx("uiConfirm");
                petHaptic(12);
                onSelect(row.action);
            }}
        >
            <span className={`showdown-menu-icon fam-${row.family ?? "none"}`} aria-hidden="true">
                <GameArtIcon kind={moveIcon(row.icon, row.element)} size={24} />
            </span>
            {row.roadHint ? (
                <span className="showdown-menu-label pact-art-label">
                    <b>{row.label}</b><small>{row.roadHint}</small>
                </span>
            ) : <span className="showdown-menu-label">{row.label}
                {row.action.t === "cover" && <small className="showdown-cover-hint">½ first hit</small>}
                {!row.chip && <small>{row.detail.category}</small>}
            </span>}
            {row.note && <span className="showdown-menu-note">
                {row.roadHint && /^\d+$/.test(row.note) && <ShowdownIcon name="stamina" size={12} title="Stamina"/>}
                {row.note}
            </span>}
        </button>
    );
    return (
        <div className="showdown-menu" ref={rowsRef} onKeyDown={onKeyDown} data-gamepad-arrow-keys="true">
            <div className="showdown-tech-grid">
                {rows.map((row, i) => (row.chip ? null : renderRow(row, i)))}
            </div>
            <div className="showdown-stance-chips">
                {rows.map((row, i) => (row.chip ? renderRow(row, i) : null))}
            </div>
        </div>
    );
}

/** PvP command clock (the genre's command timers).
 *  Renders only when the server put a deadline on the state view — practice
 *  fights carry none, so this never appears there. At zero it locks the round
 *  in as drafted; the engine defaults every missing order to guard, so an
 *  undecided pet braces rather than stalling the opponent. */
function TurnTimer({ deadline, onLapse }: { deadline: number; onLapse: () => void }) {
    const [left, setLeft] = useState(() => Math.max(0, deadline - Date.now()));
    const lapsed = useRef(false);
    useEffect(() => {
        lapsed.current = false;
        // First paint via the interval, never synchronously in the effect —
        // the 250ms tick is well inside human reaction to a 45s clock.
        const tick = window.setInterval(() => {
            const ms = Math.max(0, deadline - Date.now());
            setLeft(ms);
            if (ms <= 0 && !lapsed.current) {
                lapsed.current = true;
                window.clearInterval(tick);
                onLapse();
            }
        }, 250);
        return () => window.clearInterval(tick);
        // onLapse is a fresh closure each render; the deadline is the identity
        // of the countdown, so it alone restarts the clock.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deadline]);
    const seconds = Math.ceil(left / 1000);
    return (
        <div className={`showdown-turn-timer ${seconds <= 10 ? "urgent" : ""}`} role="timer" aria-label={`${seconds} seconds to choose`}>
            <ShowdownIcon name="fast" size={12} />
            {seconds}s
        </div>
    );
}

/** The journey groups the choices with the back command, so the direction
 * keys can start on the first valid target when the technique disappears. */
function TargetingPanel({ title, sub, choices, onBack }: { title: string; sub?: string; choices?: React.ReactNode; /** Absent when the choice has to be made. */ onBack?: () => void }) {
    const rowsRef = useRef<HTMLDivElement>(null);
    useReclaimFocus(rowsRef, choices && onBack ? 1 : 0);
    useEffect(() => {
        // A technique near the bottom of the list can leave the next choice
        // above the scroll position. Keep the target and Back in view together.
        const panel = rowsRef.current?.closest<HTMLElement>(".pet-native-console");
        if (!panel) return;
        const previous = panel.scrollTop;
        panel.scrollTop = 0;
        return () => { panel.scrollTop = previous; };
    }, []);
    return (
        <div className="showdown-menu targeting" ref={rowsRef}>
            <div className="showdown-targeting-ask">
                <span className="showdown-targeting-title">{title}</span>
                {sub && <span className="showdown-targeting-sub">{sub}</span>}
            </div>
            {onBack && <div className="showdown-stance-chips">
                <button type="button" className={choices ? "showdown-stance-chip" : "showdown-stance-chip focused"} onClick={() => { playPetSfx("uiCancel"); onBack(); }}>
                    <span className="showdown-menu-icon fam-none" aria-hidden="true"><ShowdownIcon name="caret-back" size={15} /></span>
                    <span className="showdown-menu-label">Back</span>
                </button>
            </div>}
            {choices}
        </div>
    );
}

function MoveInspector({ spec, targetName }: { spec: InspectorSpec | null; targetName?: string | null }) {
    const [detailsOpen, setDetailsOpen] = useState(false);
    if (!spec) return null;
    const element = spec.element ?? "None";
    const tint = ELEMENT_TINT[element] ?? ELEMENT_TINT.None;
    return (
        <div
            className={`showdown-inspector ${detailsOpen ? "details-open" : ""}`}
            style={{
                "--insp-tint": tint,
                "--elem-art": MOVE_CREST[element] ? `url(/ui/icon-96/${MOVE_CREST[element]}.webp)` : "none",
            } as React.CSSProperties}
        >
            <span className="showdown-inspector-glyph" aria-hidden="true" />
            <div className="showdown-inspector-head">
                {spec.glyph && (
                    <span className="showdown-inspector-mark" aria-hidden="true">
                        <GameArtIcon kind={moveIcon(spec.glyph, element)} size={16} />
                    </span>
                )}
                <span className="showdown-inspector-title">{spec.title}</span>
                <span className="showdown-inspector-cat">{spec.category}</span>
                <button type="button" className="showdown-inspector-toggle" aria-expanded={detailsOpen}
                    onClick={() => setDetailsOpen((open) => !open)}>{detailsOpen ? "Less" : "Details"}</button>
            </div>
            <p className="showdown-inspector-desc">{spec.description}</p>
            {targetName && <p className="showdown-inspector-target">→ {targetName}</p>}
            {spec.warn && <p className="showdown-inspector-warn">{spec.warn}</p>}
            {spec.stats && (
                <div className="showdown-inspector-stats">
                    {spec.stats.map((s) => (
                        <span key={s.k}><i>{s.k}</i><b>{s.v}</b></span>
                    ))}
                </div>
            )}
        </div>
    );
}

// ─── Main component ──────────────────────────────────────────────────────────

/** Everything the tab ring may legally land on inside the takeover. */
const FOCUSABLE_SELECTOR = [
    "button:not([disabled])",
    "[href]",
    "summary",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Spoken, never seen. The live region has no visual form at any breakpoint,
 *  so its clip rides inline rather than spending a class on nothing. */
const SR_ONLY: React.CSSProperties = {
    position: "absolute",
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    border: 0,
};

/** Who opened this fight, for the entrance card and the closing line. */
interface ShowdownEntrance {
    name: string;
    portrait?: string;
    /** Full-body art, used when there is no portrait. */
    figure?: string;
    line?: string;
    calls: string[];
    result?: { win?: string; loss?: string };
}

/** Words for leaving the fight early. */
interface ShowdownExitCopy { chip: string; label: string; title: string; confirm: string; cancel: string; pending: string }

const FORFEIT_COPY: ShowdownExitCopy = {
    chip: "Forfeit", label: "Forfeit the battle", title: "Forfeit the battle?",
    confirm: "Yes, concede", cancel: "Keep fighting", pending: "Recording concession…",
};

function EntranceFace({ entrance }: { entrance: ShowdownEntrance }) {
    const [failed, setFailed] = useState<string[]>([]);
    const src = [entrance.portrait, entrance.figure].find((art) => art && !failed.includes(art));
    if (!src) return null;
    return <img className="pact-entry-face" src={src} alt="" data-figure={src !== entrance.portrait || undefined}
        onError={() => setFailed((list) => [...list, src])} />;
}

export const PetShowdownBattle = withPetSceneRecall(PetShowdownBattleView, ['onExit', 'onRematch', 'onForfeit']);
function PetShowdownBattleView({ initialState, land, resumed = false, journeySpar = false, artOrder, winPreview, playerPets, sharedImages, submitTurn, onForfeit, forfeitStatus, onFinished, onExit, onRematch, resultNote, victoryDetail, resultTitle, exitLabel = "Leave the Showdown", hideRematch = false, eventLabel, spectator = false, recordedReplay = false, reducedMotion: motionPreference, wildBinding, onRenderMode, onCommandReady, inputLocked = false, externalControls, hidePlayerHud = false, onRoundPresented, turnDeadline: hostTurnDeadline, entrance, exitCopy = FORFEIT_COPY }: {
    eventLabel?: string;
    resumed?: boolean;
    journeySpar?: boolean;
    artOrder?: Record<string,string[]>;
    winPreview?: (petId: string, reserve: boolean) => ReactNode;
    initialState: ShowdownStateView;
    /** The land a wild pet was met in. It picks the stage; arena fights leave it out. */
    land?: Biome;
    /** The player's real roster Pets (for 3D model + art resolution). */
    playerPets: Pet[];
    sharedImages: Record<string, string>;
    submitTurn: (commands: ShowdownCommand[], expectedRound: number) => Promise<ShowdownTurnResult>;
    onForfeit: () => void;
    forfeitStatus?: { pending: boolean; error: string | null };
    /** WATCHING, not fighting: the command phase auto-submits empty orders and
     *  the whole command deck stays hidden, so a server-scripted match (a war
     *  duel, a stored replay) plays start to finish with no input. The driver
     *  behind submitTurn supplies each round's events — spectator mode is only
     *  the removal of the human from the loop, not a second playback path. */
    spectator?: boolean;
    /** A settled replay can be closed without conceding a live battle. */
    recordedReplay?: boolean;
    /** Hosts may supply their accessibility preference; otherwise use the OS. */
    reducedMotion?: boolean;
    /** Optional in-arena seal ceremony, supplied only by wild encounters. */
    wildBinding?: WildBindingCinematic | null;
    onRenderMode?: (webGlAvailable: boolean) => void;
    onCommandReady?: (ready: boolean) => void;
    /** Block battle commands while a host-owned result or capture ritual is open. */
    inputLocked?: boolean;
    /** A live authority host can own planning while this component plays only sealed scripts. */
    externalControls?: ReactNode;
    /** The host's planning cards already display the friendly resources. */
    hidePlayerHud?: boolean;
    onRoundPresented?: (round: number) => void;
    /** A live two-player host's planning deadline, on this browser's clock.
     *  A round's after-state carries no deadline (the next one is set only once
     *  both players finish playback), so the host supplies it. */
    turnDeadline?: number;
    /** Fired once when the end event has played; settlement may carry rewards. */
    onFinished: (outcome: "win" | "loss", settlement: ShowdownTurnResponse | null) => void;
    onExit: () => void;
    onRematch: () => void;
    /** One line of story for the result panel, chosen by the caller from the
     *  outcome. A campaign fight is not a ladder fight: losing the Balancing
     *  should be answered by the Court rather than by silence and a rematch
     *  button. Modes that have nothing to say pass nothing and are unchanged. */
    resultNote?: (outcome: "win" | "loss") => string | null | undefined;
    victoryDetail?: ReactNode;
    resultTitle?: (outcome: "win" | "loss") => string;
    exitLabel?: string;
    hideRematch?: boolean;
    /** Omitted by every mode without a story opponent. */
    entrance?: ShowdownEntrance;
    exitCopy?: ShowdownExitCopy;
}) {
    const sprites = useContext(JourneySpriteView);
    const [renderer] = useState(() => sprites ? null : petWebGlMode());
    const webGlAvailable = renderer !== null;
    useEffect(() => { onRenderMode?.(webGlAvailable); }, [onRenderMode, webGlAvailable]);
    const [qualityId, setQualityId] = useState<PetVisualQuality>(() => petVisualQuality(renderer === "software").id);
    const renderQuality = PET_VISUAL_QUALITY_PRESETS[qualityId];
    const [stateView, setStateView] = useState(initialState);
    const [phase, setPhase] = useState<"command" | "playing" | "finished">("command");
    const battleFrameloop = useBattleFrameloop(phase === 'finished');
    const recalling = usePetSceneIsRecalling();
    const [display, setDisplay] = useState<Record<string, DisplayEntry>>(() => buildDisplay(initialState));
    const [queue, setQueue] = useState<ShowdownEvent[]>([]);
    // Prepare only the reserves named in this round, while orders are
    // revealed. An unused bench never needs its full textures on the GPU.
    const incoming = useMemo(() => new Set(queue.flatMap(event => event.t === "switch" ? [event.inId] : [])), [queue]);
    const [queueIndex, setQueueIndex] = useState(0);
    const [banner, setBanner] = useState<{ key: number; text: string; cls: string } | null>(null);
    const [popups, setPopups] = useState<PopupEntry[]>([]);
    const [fast, setFast] = useState(false);
    const [confirmForfeit, setConfirmForfeit] = useState(false);
    /** The round of orders the server refused, held so a failed submit costs
     *  the player nothing but a second press. Null whenever the last submit
     *  was accepted (or none has been made). */
    const [failedOrders, setFailedOrders] = useState<ShowdownCommand[] | null>(null);
    const [expired, setExpired] = useState(false);
    const [flash, setFlash] = useState(0);
    /** Element tint for the super flash — the full-frame color takeover. */
    const [flashTint, setFlashTint] = useState("#ffffff");
    /** The killing blow's manga impact frame (radial lines + desaturation). */
    const [koImpact, setKoImpact] = useState(0);
    /** Premium finishing-blow title card. It is presentation-only and names
     * the authoritative action that produced the KO. */
    const [finisher, setFinisher] = useState<{ key: number; actor: string; move: string; element: string } | null>(null);
    /** Super-strike vignette breath — edges clamp and release. */
    const [vignette, setVignette] = useState(0);
    const [endOutcome, setEndOutcome] = useState<"win" | "loss" | "slipped" | null>(null);
    /** Snapshotted from the tally when the battle ends (never read in render). */
    const [recap, setRecap] = useState<{ pet: ShowdownPetView; dmg: number; kos: number; supers: number; mvp: boolean }[]>([]);
    const [vfx, setVfx] = useState<VfxSpawn[]>([]);
    const [setPieces, setSetPieces] = useState<SetPieceSpawn[]>([]);
    /** Persistent strike scars (capped; oldest evicted) + fading residues. */
    const [scars, setScars] = useState<BattleScar[]>([]);
    const [residues, setResidues] = useState<ResidueSpawn[]>([]);
    /** The arena's CLIMATE: the last landed signature's element holds the
     *  field (faint sheen + motes + tinted light) until another replaces it. */
    const [climate, setClimate] = useState<ClimateState | null>(null);
    /** During playback, the authoritative next state is deliberately withheld
     *  until the script finishes. This tiny overlay keeps weather presentation
     *  in lockstep with the beat that sets or expires it: null state means no
     *  override, while `{ element: null }` explicitly reveals residue climate. */
    const [weatherPreview, setWeatherPreview] = useState<{ element: string | null } | null>(null);
    // Standing WEATHER owns the arena's climate whenever it is up — setting
    // the sky is real board state and has to be visible without reading a
    // number. A signature's residue climate only shows when no weather stands.
    // Derived, never stored: the layer owns its own fade clock.
    const climateElement = weatherPreview
        ? (weatherPreview.element ?? climate?.element ?? null)
        : (stateView.weather?.element ?? climate?.element ?? null);
    const standingWeather = weatherPreview
        ? (weatherPreview.element ? { element: weatherPreview.element, roundsLeft: SHOWDOWN_WEATHER_ROUNDS } : null)
        : stateView.weather;
    const weatherCounter = standingWeather
        ? Object.entries(SHOWDOWN_ELEMENT_BEATS).find(([, beaten]) => beaten === standingWeather.element)?.[0]
        : undefined;
    /** Per-kind move accents + impact streak-throughs + debris chunks. */
    const [kindFx, setKindFx] = useState<KindAccentSpawn[]>([]);
    const [streakFx, setStreakFx] = useState<StreakBurstSpawn[]>([]);
    const [debrisFx, setDebrisFx] = useState<StreakBurstSpawn[]>([]);
    const [settlement, setSettlement] = useState<ShowdownTurnResponse | null>(null);
    const changeGraphicsQuality = useCallback((next: PetVisualQuality) => {
        const preset = PET_VISUAL_QUALITY_PRESETS[next];
        savePetVisualQuality(next);
        setQualityId(next);
        // A downgrade takes effect immediately instead of waiting for old
        // battle residue to age out. The keyed Canvas below remounts GPU state.
        setScars((items) => items.slice(-preset.decalLimit));
        setResidues((items) => items.slice(-preset.aftermathLayers));
        setSetPieces((items) => items.slice(-Math.max(1, preset.translucentLayers + 1)));
        setVfx((items) => items.slice(-Math.max(6, preset.impactDebris + preset.impactSparks)));
        setKindFx((items) => items.slice(-Math.max(2, preset.translucentLayers * 2)));
        setStreakFx((items) => items.slice(-Math.max(2, Math.ceil(preset.impactSparks / 2))));
        setDebrisFx((items) => items.slice(-Math.max(2, Math.ceil(preset.impactDebris / 2))));
    }, []);

    // Command drafting.
    const [draft, setDraft] = useState<ShowdownCommand[]>([]);
    const [pendingMove, setPendingMove] = useState<{ moveIndex: number; super: boolean } | null>(null);
    const [pickingSwitch, setPickingSwitch] = useState(false);
    /** Console-style menu: the root list, or the technique sub-list. */
    /** Highlighted menu row — drives the cursor and the inspector readout. */
    const [focusRow, setFocusRow] = useState(0);
    /** The creature the pointer is over while targeting (drives the cursor and
     *  the inspector's "→ target" line). */
    const [hoveredTarget, setHoveredTarget] = useState<string | null>(null);
    /** What the live region currently says. Everything a sighted player reads
     *  off a damage popup or a 900ms banner has to reach a screen reader some
     *  other way, and this is it. */
    const [announcement, setAnnouncement] = useState("");
    const takeoverRef = useRef<HTMLDivElement>(null);
    const headerHeight = useRef(0);
    const hasExternalControls = !!externalControls;
    const reducedMotion = motionPreference ?? prefersReducedMotion();
    const journeyBattle = Boolean(initialState.journeyEncounterId);
    /** A First Pact party: reserves may never enter, and the fallen can be replaced. */
    const partyFight = journeyBattle || !!initialState.journeyWildPlace;
    const ranks = journeyBattle || journeySpar;
    const pactOrders = ranks || !!initialState.journeyWildPlace;
    const journeyArrival = journeyBattle ? !resumed && !reducedMotion && initialState.round === 0 && !initialState.finished : undefined;
    const opening = initialState.round === 0 && !initialState.finished && !resumed;
    const [intro, setIntro] = useState(entrance ? opening : journeyArrival ?? true);
    const entryWords = useId();
    const [arrived, setArrived] = useState<string[]>([]);
    const seeFighter = useCallback((id: string) => setArrived(ids => ids.includes(id) ? ids : [...ids, id]), []);
    const missing = (pet: ShowdownPetView) => !pet.benched && !pet.ko && !arrived.includes(pet.id);
    const waitingForPair = journeyBattle && intro && webGlAvailable && initialState.enemy.some(missing);
    const [awaitingLanding, setAwaitingLanding] = useState(!journeyBattle && webGlAvailable && intro);
    const missingFighters = (journeyBattle || awaitingLanding) && webGlAvailable && (initialState.player.some(missing) || initialState.enemy.some(missing));
    const waitingForTeam = journeyBattle && missingFighters;
    // Accept orders and fetch replays immediately. Only the first beat waits
    // for the VS card and each active pet's landing. Bound the wait even if
    // a model never loads, and never re-arm it during a switch or quality change.
    const holdOpening = !journeyBattle && (intro || awaitingLanding);
    useEffect(() => {
        if (intro || !awaitingLanding) return;
        const timer = window.setTimeout(() => setAwaitingLanding(false), missingFighters ? 4500 : 0);
        return () => window.clearTimeout(timer);
    }, [intro, awaitingLanding, missingFighters]);
    // Only a slow opening needs a second stage. Keep the same targets under
    // the player's fingers until the current choice or attack is complete.
    const [standIns, setStandIns] = useState(false);
    const holdStage = !!pendingMove || pickingSwitch || !!stateView.awaitingReserve || phase === 'playing';
    const showStandIns = !intro && (waitingForTeam || (standIns && holdStage));
    useEffect(() => {
        if (showStandIns === standIns) return;
        const timer = window.setTimeout(() => setStandIns(showStandIns), showStandIns ? 700 : 0);
        return () => window.clearTimeout(timer);
    }, [showStandIns, standIns]);
    const spriteStage = standIns || (!webGlAvailable && (pactOrders || sprites));
    const journeyEntrance = (journeyBattle || !!entrance) && intro;
    const introMs = waitingForPair ? 8000 : entrance ? entranceHoldMs(entrance.line) : 2600;
    const framingOrders = ranks && webGlAvailable && !intro && (phase === 'command' || phase === 'playing');
    const orderLens = useRef({zoom:1, offsetX:0, offsetY:0});
    useLayoutEffect(() => {
        const root = takeoverRef.current;
        if (!root) return;
        const menu = root.querySelector('.pta-console') ?? root.querySelector('.showdown-bottombar');
        // The two banks of portraits can wrap independently of the order menu.
        const playback = framingOrders && phase === 'playing';
        const plates = spriteStage || playback ? root.querySelector('.showdown-playerbar') : null;
        const fallback = !webGlAvailable && !spriteStage;
        const header = framingOrders && !spriteStage && !playback
            ? root.querySelector('.showdown-team-panel.enemy') : root.querySelector('.showdown-topbar');
        const tell = spriteStage || framingOrders ? root.querySelector('.journey-battle-tell') : null;
        const arena = framingOrders ? root.querySelector('.showdown-scene-viewport') : null;
        let frame = 0;
        const measure = () => {
            const height = (node: Element | null) => Math.ceil(node?.getBoundingClientRect().height ?? 0);
            headerHeight.current = height(header);
            const reserve = (key: string, px: number) => {
                if (root.style.getPropertyValue(key) !== px + 'px') root.style.setProperty(key, px + 'px');
            };
            reserve('--showdown-command-height', height(menu) + (spriteStage ? height(plates) : 0));
            if (fallback) {
                reserve('--showdown-header-height', height(header));
            } else if (spriteStage) {
                reserve('--pact-header', height(header));
                reserve('--pact-tell', height(tell));
            } else if (arena) {
                const box = arena.getBoundingClientRect();
                const top = (header?.getBoundingClientRect().bottom ?? box.top) - box.top;
                const footer = plates?.getBoundingClientRect();
                const covered = footer ? Math.max(0,box.bottom-footer.top) : 0;
                orderLens.current = journeyOrderLens(box.width, box.height, top, height(tell)+covered);
            }
        };
        const observer = new ResizeObserver(() => {
            // The fallback message and both bars must fit on the same paint after rotation.
            if (fallback) {
                measure();
                return;
            }
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        });
        for (const node of [menu, plates, header, tell, arena]) if (node) observer.observe(node);
        measure();
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
            for (const key of ['--showdown-command-height', '--showdown-header-height', '--pact-header', '--pact-tell']) root.style.removeProperty(key);
        };
    }, [hasExternalControls, phase, journeyEntrance, spriteStage, framingOrders, webGlAvailable]);
    // Give the pair time on screen. A stalled download also releases the orders.
    useEffect(() => {
        if (!intro) return;
        const timer = window.setTimeout(() => setIntro(false), introMs);
        return () => window.clearTimeout(timer);
    }, [intro, introMs]);
    useEffect(() => {
        onCommandReady?.(phase === "command" && !intro && !expired && !failedOrders && !stateView.finished && !stateView.awaitingReserve && !spectator);
    }, [phase, intro, expired, failedOrders, stateView.finished, stateView.awaitingReserve, spectator, onCommandReady]);
    useEffect(() => {
        if (phase === "command" && !intro && !failedOrders && !expired) onRoundPresented?.(stateView.round);
    }, [phase, intro, failedOrders, expired, stateView.round, onRoundPresented]);

    const settlementRef = useRef<ShowdownTurnResponse | null>(null);
    /** True from the moment a round is submitted until its response has been
     *  ingested. The beat player's script-exhausted branch MUST idle while
     *  this is set: phase flips to "playing" before the server answers, so
     *  without the hold the exhausted branch fired instantly on the stale
     *  queue, reconciled, and handed control back to "command" — and the real
     *  script then arrived into the wrong phase and NEVER PLAYED. Every round
     *  either showed nothing or replayed the PREVIOUS round's script for the
     *  first round-trip's worth of beats. */
    const submitInFlight = useRef(false);
    const tallyRef = useRef<Map<string, { dmg: number; kos: number; supers: number }>>(new Map());
    /** Player companions that have stood on the field, for the recap. */
    const foughtRef = useRef<Set<string>>(new Set(initialState.player.filter((p) => !p.benched).map((p) => p.id)));
    const finishedNotified = useRef(false);
    const popupKey = useRef(1);
    const beatTimers = useMemo(() => createShowdownTimerScope(window), []);
    const effectTimers = useMemo(() => createShowdownTimerScope(window), []);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            beatTimers.clear();
            effectTimers.clear();
        };
    }, [beatTimers, effectTimers]);
    const speed = fast ? 2.1 : 1;

    const beatRef = useRef<SceneBeat>({ event: null, startedAt: 0, durationMs: 1, index: 0 });
    const fxRef = useRef<SceneFx>({
        arrivalLift: new Map(),
        hitAt: new Map(), reactionHold: new Map(), hitPower: new Map(), dodgeAt: new Map(),
        shakeUntil: 0, shakeAmp: 0, hitStopUntil: 0,
        slowUntil: 0, slowScale: 1,
        lensStartedAt: 0, lensUntil: 0, lensAmp: 0,
        superFocus: false,
        crowdBurstAt: 0, crowdBurstKind: "super",
    });
    const pillarDrive = useRef<PillarDrive>({ activeUntil: 0, startedAt: 0, x: 0, z: 0, color: "#fbbf24" });

    // Lineup changes assign field slots and reserve parks. Pets ease to a new
    // assignment when needed; switch partners hold the outgoing slot for the
    // scroll handoff.
    const [lineup, setLineup] = useState<Lineup>(() => lineupFromState(initialState));
    // One aura per active body, plus a seal light for each friendly slot.
    const [lightSlots] = useState(() => lineup.playerField.length * 2 + lineup.enemyField.length);
    const posRef = useRef(computeArrangement(lineup, ranks));
    /** Who is benched right now, for the fighters' visibility check — a ref
     *  because it is read per-frame inside useFrame, never during render. */
    const benchedRef = useRef<ReadonlySet<string>>(new Set([...lineup.playerBench, ...lineup.enemyBench]));
    useEffect(() => {
        posRef.current = computeArrangement(lineup, ranks);
        benchedRef.current = new Set([...lineup.playerBench, ...lineup.enemyBench]);
    }, [lineup, ranks]);
    // The arena mirrors its opponents. On the road both ranks read left to right.
    const opposite = (ids: string[]) => ranks ? ids.slice().reverse() : ids;

    const place = journeyWildBattlePlace(initialState.journeyWildPlace) ?? journeyBattlePlace(initialState.journeyEncounterId);
    const stage = useMemo(() => place?.weather ?? (land ? LAND_STAGE[land] : stageForSession(initialState.sessionId)), [place, land, initialState.sessionId]);

    // ── Fullscreen overlay + body scroll lock + music ───────────────────────
    useFullScaleViewport();
    useEffect(() => {
        document.body.classList.add("pet-combat-active");
        startBattleMusic("showdown");
        primeArenaSounds();
        return () => {
            document.body.classList.remove("pet-combat-active");
            stopBattleMusic();
        };
    }, []);

    // ── Modal contract ──────────────────────────────────────────────────────
    // The takeover paints over the whole app but is a portal SIBLING of it, so
    // the tab ring runs off the last control and straight into the village
    // chrome underneath — a keyboard player walks out of a fight they cannot
    // see they have left. Keep Tab inside the overlay, and hand focus back to
    // whatever opened the battle when it unmounts.
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        // Rendered-but-hidden controls (a panel mid-transition) are not tab
        // stops; getClientRects is the only visibility test that survives the
        // takeover's fixed positioning, which nulls offsetParent.
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Tab") return;
            const root = takeoverRef.current;
            if (!root || root.inert) return;
            // The HUD still occupies space behind a result or confirmation.
            // A tab wrap must land inside the active panel, even during a retry.
            const scope = root.querySelector<HTMLElement>('.showdown-result[aria-modal="true"]') ?? root;
            const items = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
                .filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]")
                    && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible");
            if (!items.length) {
                e.preventDefault();
                scope.focus({ preventScroll: true });
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (!scope.contains(active) || active === scope) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            } else if (e.shiftKey && active === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            // The portal teardown drops focus to <body>; restore on the next
            // frame, once React has removed the overlay node.
            requestAnimationFrame(() => {
                if (opener?.isConnected) opener.focus();
            });
        };
    }, []);

    // Escape peels ONE layer and stops. It closes the forfeit prompt, cancels
    // targeting, and walks the technique list back to the root — it never
    // concedes and never leaves the fight, because a fullscreen takeover is
    // exactly where a reflexive Escape gets pressed.
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (takeoverRef.current?.inert) return;
            if (confirmForfeit) {
                e.preventDefault();
                if (forfeitStatus?.pending) return;
                playPetSfx("uiCancel");
                setConfirmForfeit(false);
            } else if (pendingMove) {
                e.preventDefault();
                playPetSfx("uiCancel");
                setPendingMove(null);
                setHoveredTarget(null);
            } else if (pickingSwitch) {
                e.preventDefault();
                playPetSfx("uiCancel");
                setPickingSwitch(false);
                setHoveredTarget(null);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [confirmForfeit, pendingMove, pickingSwitch, forfeitStatus?.pending]);

    // ── Fighter slot map (positions + model configs, stable per roster) ─────
    const slots = useMemo(() => {
        const map = new Map<string, FighterSlotInfo>();
        const playerPos = slotPositions(stateView.player.length, "player");
        const enemyPos = slotPositions(stateView.enemy.length, "enemy");
        // Both sides resolve their art through the SHARED identity rule
        // (showdownFighterIdentity): your own fighters prefer their save record
        // so an evolved starter keeps its stage's body, and server-built
        // opponents key off their catalog species. The model warm-up in
        // lib/pet-model-preload runs the same rule — if these two ever disagree,
        // the warm-up fetches a model this map never asks for and the fighter
        // suspends into nothing.
        stateView.player.forEach((view, i) => {
            const petLike = showdownFighterIdentity(view, playerPets);
            map.set(view.id, {
                view, side: "player", basePos: playerPos[i],
                model: petCombatModel(petLike),
                cardImage: petScenicPortraitImage(petLike, sharedImages),
                art: petBattlefieldArt(petLike, view.id, sharedImages),
                collarId: petLike.loadout?.collar, surface: petModelVariantSurface(petLike),
            });
        });
        stateView.enemy.forEach((view, i) => {
            const petLike = showdownFighterIdentity(view);
            const spirit = prisonDuelArt(view.id, view.name) ?? deepDuelArt(view.id, view.name) ?? riftDuelArt(view.id, view.name);
            map.set(view.id, {
                view, side: "enemy", basePos: enemyPos[i],
                model: spirit ? null : petCombatModel(petLike),
                cardImage: spirit ?? petScenicPortraitImage(petLike, sharedImages),
                art: spirit ? { sprite: spirit, fallback: spirit } : petBattlefieldArt(petLike, view.id, sharedImages),
                collarId: petLike.loadout?.collar, surface: petModelVariantSurface(petLike),
            });
        });
        return map;
        // Rosters never change mid-session; art inputs are stable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stateView.player.length, stateView.enemy.length]);

    /** One collision footprint per visible fighter. This is intentionally
     * derived from the approved presentation config, not combat stats, and is
     * shared by body travel and BeatDrivenVfx so neither can cross the other. */
    const fighterRadii = useMemo<ReadonlyMap<string, number>>(() => {
        const map = new Map<string, number>();
        for (const [id, info] of slots) {
            const calibration = info.model ? petDuelModelCalibration(info.model) : null;
            map.set(id, showdownBodyRadius({
                targetHeight: info.model?.targetHeight,
                profile: info.model?.profile,
                rarity: info.view.rarity,
                presentationScale: calibration?.modelScale,
            }));
        }
        return map;
    }, [slots]);

    /** The same immutable identity sheets drive skeletal posing and travel FX.
     * Sharing this map prevents a pet's body language, trail hand and impact
     * punctuation from drifting into three unrelated procedural styles. */
    const fighterSignatures = useMemo<ReadonlyMap<string, PetSignaturePerformance>>(() => {
        const map = new Map<string, PetSignaturePerformance>();
        for (const [id, info] of slots) {
            map.set(id, petSignaturePerformance({
                id: info.view.templateId ?? info.view.id,
                name: info.view.name,
                element: info.view.element,
                rarity: info.view.rarity,
                profile: info.model?.profile ?? "quadruped",
            }));
        }
        return map;
    }, [slots]);

    const fighterMoves = useMemo(() => new Map([...slots].map(([id, info]) => [id, buildMovePresentations(info.view.moves)])), [slots]);

    /** Spawn a one-shot painted flipbook at a pet's current position. */
    /** Elemental set-piece (tsunami / tornado / fire wash…) for the casts that
     *  earned one. Anchored on both bodies so traveling pieces have a lane.
     *
     *  ?slowfx stretches every piece 3x — a REVIEW knob for tuning the
     *  spectacle frame-by-frame (the pieces live ~900ms, too brief to study).
     *  URL-gated, presentation-only, and inert unless someone types it. */
    const fxStretch = useMemo(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("slowfx") ? 3 : 1), []);
    /** ?capture — review knob: canvas capture WITHOUT the slow-mo stretch, so
     *  in-page frame grabs can verify REAL pacing (?slowfx distorts beats). */
    const captureFlag = useMemo(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("capture")), []);
    const spawnSetPiece = useCallback((element: string, casterId: string, victimId: string, baseDurationMs: number, superCast = false) => {
        const durationMs = baseDurationMs * fxStretch;
        const from = posRef.current.get(casterId);
        const to = posRef.current.get(victimId);
        if (!from || !to) return;
        const key = popupKey.current++;
        // This layer is created when the attack has already landed.
        // Let a wave break across the victim from the near edge instead
        // of sending a second wave across the arena from the caster.
        const edge = element === "Water" && casterId !== victimId ? showdownProjectilePath(
            from[0], from[2], to[0], to[2], fighterRadii.get(casterId) ?? .82, fighterRadii.get(victimId) ?? .82,
        ) : null;
        setSetPieces((list) => appendCapped(list, {
            key, element,
            from: [edge?.toX ?? from[0], from[1], edge?.toZ ?? from[2]] as const,
            to: [to[0], to[1], to[2]] as const,
            startedAt: performance.now(), durationMs,
            ...(superCast ? { superCast: true } : {}),
        }, Math.max(1, renderQuality.translucentLayers + 1)));
        effectTimers.schedule(() => setSetPieces((list) => list.filter((s) => s.key !== key)), durationMs + 400);
    }, [effectTimers, fighterRadii, fxStretch, renderQuality.translucentLayers]);

    const spawnFlipbook = useCallback((petId: string, frames: string, scale: number, durationMs: number, yLift = 1.0, aspect = 1, tint?: string, normalBlend = false, plateOnly = false, strike?: VfxSpawn["strike"]) => {
        // An empty key means "this action detonates nothing" (Rest).
        if (!frames) return;
        const at = posRef.current.get(petId);
        if (!at) return;
        const key = popupKey.current++;
        setVfx((list) => appendCapped(list, {
            key, frames, scale, durationMs, aspect, tint, normalBlend, plateOnly, strike,
            pos: [at[0], at[1] + yLift, at[2]] as [number, number, number],
            startedAt: performance.now(),
        }, Math.max(6, renderQuality.impactDebris + renderQuality.impactSparks)));
        effectTimers.schedule(() => setVfx((list) => list.filter((s) => s.key !== key)), durationMs + 400);
    }, [effectTimers, renderQuality.impactDebris, renderQuality.impactSparks]);

    const clearTimers = useCallback(() => {
        beatTimers.clear();
    }, [beatTimers]);

    const later = useCallback((fn: () => void, ms: number) => {
        beatTimers.schedule(fn, ms);
    }, [beatTimers]);

    // Removal timers survive beat changes so effects can finish fading. Their
    // separate battle scope cancels them all on exit, including long residues.
    const showBanner = useCallback((text: string, cls: string, holdMs = 1100) => {
        const key = popupKey.current++;
        setBanner({ key, text, cls });
        effectTimers.schedule(() => setBanner((b) => (b?.key === key ? null : b)), holdMs);
    }, [effectTimers]);

    const addPopup = useCallback((petId: string, text: string, cls: string) => {
        const key = popupKey.current++;
        setPopups((p) => [...p, { key, petId, text, cls }]);
        effectTimers.schedule(() => setPopups((p) => p.filter((e) => e.key !== key)), 1250);
    }, [effectTimers]);

    // ── Beat player ─────────────────────────────────────────────────────────
    useEffect(() => {
        if (phase !== "playing" || holdOpening) return;
        if (queueIndex >= queue.length) {
            // Response still in flight: this is the anticipation hold, not the
            // end of the script. Reconciling here fired on the emptied queue
            // the instant the phase flipped, handed control back to "command",
            // and stranded the arriving script in the wrong phase — the fight
            // played without a single beat, popup or effect. When the response
            // lands, setQueue/setQueueIndex re-run this effect and the script
            // plays from its first beat.
            if (submitInFlight.current) return;
            // Script exhausted: reconcile to the server state and hand control
            // back. Deferred via the timer queue so the effect body itself never
            // sets state synchronously (react-hooks/set-state-in-effect).
            later(() => {
                const response = settlementRef.current;
                if (response?.state) {
                    setStateView(response.state);
                    setWeatherPreview(null);
                    setDisplay(buildDisplay(response.state));
                    const settled = response.state;
                    setLineup(current => lineupFromState(settled, current));
                    if (response.state.finished) {
                        setPhase("finished");
                        setRecap(buildRecap(partyFight ? companionsWhoFought(response.state.player, foughtRef.current) : response.state.player, tallyRef.current));
                        if (!finishedNotified.current && response.state.outcome) {
                            finishedNotified.current = true;
                            onFinished(response.state.outcome, response);
                        }
                        return;
                    }
                }
                setPhase("command");
                setDraft([]);
                setPendingMove(null);
            }, 0);
            return clearTimers;
        }
        const next = queue[queueIndex];
        const event = next.t === "switch" ? fieldSwitch(lineup, next, display) : next;
        const visualId = event.t === "action" ? slots.get(event.actorId)?.model?.visualId : undefined;
        let durationMs = beatDurationMs(event, speed, reducedMotion, visualId);
        let switches: SceneBeat["switches"];
        if (event.t === "switch") {
            const anchor = posRef.current.get(event.outId) ?? posRef.current.get(event.inId);
            const cues = new Map<string, ShowdownSwitchCue>();
            if (anchor) {
                const position: [number, number, number] = [anchor[0], anchor[1], anchor[2]];
                if (!event.reinforcement && event.outId !== event.inId) {
                    cues.set(event.outId, { position, role: "seal" });
                }
                cues.set(event.inId, { position, role: "release" });
                durationMs = Math.max(durationMs, (reducedMotion ? 1500 : event.reinforcement ? 2200 : 3000) / speed);
            }
            switches = cues;
        }
        const partner = (id: string) => {
            const field = lineup.playerField.includes(id) ? lineup.playerField : lineup.enemyField;
            return field.includes(id) ? field.find(other => other !== id && !display[other]?.ko) : undefined;
        };
        const directionFor = (action: ActionEvent, id?: string) =>
            directArenaMove(id, slots.get(action.actorId)?.view.element ?? action.element, action, partner, reducedMotion);
        const presentation = event.t === "action" ? {
            ...resolveMovePresentation(fighterMoves.get(event.actorId), event),
            arena: directionFor(event, visualId),
        } : undefined;
        const primaryTargetId = event.t === "action" ? showdownActionTargetId(event) : undefined;
        const authoredTargets = new Set(event.t === "action" ? showdownTechniqueHitIds(presentation, event) : []);
        const dodgeCues = showdownDodgeCues(queue);
        beatRef.current = { event, startedAt: performance.now(), durationMs, index: queueIndex, switches, presentation };
        if (event.t === "action" && presentation?.arena) {
            playArenaMove(presentation.arena, event, actionRhythm(event), stage, durationMs, later);
        }
        const following = queue[queueIndex + 1];
        if (following?.t === "action" && usesNativeDuelAudio()) {
            const id = slots.get(following.actorId)?.model?.visualId;
            const direction = directionFor(following, id);
            if (direction) playArenaMove(direction, following, actionRhythm(following), stage,
                beatDurationMs(following, speed, reducedMotion, id), null);
        }
        if (event.t === "action" && event.delivery === "melee" && primaryTargetId !== event.actorId && presentation?.arena?.paint !== "tentacle") {
            const targetId = primaryTargetId;
            const from = posRef.current.get(event.actorId);
            const to = targetId ? posRef.current.get(targetId) : undefined;
            if (from && to && targetId) {
                const obstacles = [...posRef.current]
                    .filter(([id]) => id !== event.actorId && id !== targetId && !benchedRef.current.has(id) && !display[id]?.ko)
                    .map(([id, pos]) => ({ x: pos[0], z: pos[2], radius: fighterRadii.get(id) ?? 0.82 }));
                const model = slots.get(event.actorId)?.model;
                const radius = fighterRadii.get(event.actorId) ?? .82;
                const talons = model?.profile === "avian" && usesPetTalons(model.visualId, event);
                const direction = petArenaStyle(model?.visualId);
                const depth = showdownContactDepth(model?.visualId, slots.get(targetId)?.model?.visualId,
                    talons || (!!model && usesPetFist(model.visualId, event)), event,
                    event.moveName === "Tackle" ? direction?.take : undefined);
                beatRef.current.meleeRoute = showdownMeleeRoute(
                    { x: from[0], z: from[2] }, { x: to[0], z: to[2] },
                    radius, fighterRadii.get(targetId) ?? 0.82,
                    obstacles, fighterSignatures.get(event.actorId)?.strikeDrive ?? 1,
                    depth ?? showdownStrikeExtension(model?.visualId, radius, talons),
                    reducedMotion ? 0 : direction?.approach,
                );
            }
        }

        // Speak the beat as it lands. The damage figures live in popups that
        // fade in 1.25s and the verdicts live in banners — neither reaches a
        // screen reader, so the same numbers go out on the live region at the
        // moment of contact rather than when the beat opens.
        const call = presentation?.arena;
        if (!reducedMotion && event.t === "action" && call?.protector && primaryTargetId) {
            const point = (id: string) => {
                const at = posRef.current.get(id);
                return at && { x: at[0], z: at[2], radius: fighterRadii.get(id) ?? .82 };
            };
            const from = point(call.protector), to = point(primaryTargetId), attacker = point(event.actorId);
            if (from && to && attacker) call.intercept = showdownCoverReach(from, to, from.radius, attacker, beatRef.current.meleeRoute);
        }
        const spoken = event.t === "end" && event.slippedAway
            ? `${slippedAnimalName(stateView)} slipped away. Nobody won this fight.`
            : describeShowdownBeat(event, (id) => nameOf(stateView, id));
        if (spoken) later(() => setAnnouncement(spoken), durationMs * (event.t === "action" ? actionRhythm(event).contact : event.t === "switch" ? (event.reinforcement ? .64 : .77) : 0.1));

        if (event.t === "roundStart") {
            // The server expires one-round weather before emitting this beat,
            // but stateView remains the previous authoritative snapshot until
            // playback ends. Stop painting stale weather at the same moment.
            if (stateView.weather && event.round > stateView.round && stateView.weather.roundsLeft <= 1) {
                later(() => setWeatherPreview({ element: null }), 0);
            }
            // The old cap's moment survives as the pressure cue: this is where
            // attrition starts biting, not where a timer ends the fight.
            const isFinal = event.round >= stateView.attritionAt;
            // Without attrition the last round is the only warning there is.
            const isLast = stateView.attritionAt > stateView.turnCap && event.round === stateView.turnCap;
            showBanner(
                event.round === 1 ? "BATTLE START" : isFinal ? "ATTRITION" : isLast && partyFight ? "LAST ROUND" : `ROUND ${event.round}`,
                isFinal ? "super" : "round",
                durationMs * 0.8,
            );
            if (isFinal) setBattleMusicIntensity("pressure");
        } else if (event.t === "skip") {
            const name = nameOf(stateView, event.actorId);
            showBanner(event.reason === "winded" ? `${name} is winded!` : event.reason === "stun" ? `${name} is stunned!` : `${name} is frozen solid!`, "status", durationMs * 0.85);
            // The lost turn gets a visual: sparks crackle on a stun, frost
            // flashes on a freeze (winded pets just pant — the banner carries it).
            later(() => {
                if (event.reason === "stun") spawnFlipbook(event.actorId, "spark", 2.2, 620, 1.6);
                else if (event.reason === "freeze") spawnFlipbook(event.actorId, "ice", 2.4, 620);
            }, durationMs * 0.25);
        } else if (event.t === "confused") {
            const name = nameOf(stateView, event.actorId);
            showBanner(`${name} hurt itself in confusion!`, "status", durationMs * 0.85);
            later(() => {
                addPopup(event.actorId, `-${event.selfDamage}`, "damage");
                applyToDisplay(setDisplay, event.actorId, (d) => ({ ...d, hp: Math.max(0, d.hp - event.selfDamage), ko: event.ko }));
                fxRef.current.hitAt.set(event.actorId, performance.now());
            }, durationMs * 0.5);
        } else if (event.t === "switch") {
            // Wait until the outgoing pet has vanished into its scroll before
            // moving the reserve from the offstage roster to this field slot.
            // The camera and the fighters both share the precomputed anchor.
            const handoff = event.reinforcement ? .4 : .6;
            const release = event.reinforcement ? .68 : .79;
            const sealOpen = event.reinforcement ? .46 : .78;
            later(() => setLineup((l) => lineupAfterSwitch(l, event.side, event.outId, event.inId, event.reinforcement)), durationMs * handoff);
            if (!event.reinforcement) {
                later(() => playPetSfx("sealClose", { gain: .72, channel: "pet-switch" }), durationMs * .4);
            }
            later(() => playGameSfx("duel-vanish", { gain: .62, channel: "pet-switch" }), durationMs * sealOpen);
            later(() => {
                const inName = nameOf(stateView, event.inId);
                showBanner(
                    event.side === "player"
                        ? (event.reinforcement ? `${inName} joins the fight!` : `Go, ${inName}!`)
                        : (event.reinforcement ? `The enemy sends in ${inName}!` : `They swap to ${inName}!`),
                    "status",
                    durationMs * .2,
                );
                petHaptic(24);
            }, durationMs * release);
        } else if (event.t === "dot") {
            later(() => {
                addPopup(event.targetId, `-${event.damage}`, "dot");
                // Attrition, burn and wound all used to render one purple
                // numeral and nothing else — including the round-18 attrition
                // bleed, which is the mechanic that ENDS long fights.
                spawnFlipbook(
                    event.targetId,
                    event.kind === "attrition" ? "shadow" : event.kind === "wound" ? "slash" : "burn",
                    event.kind === "attrition" ? 2.0 : event.kind === "wound" ? 1.1 : 1.7,
                    460 / speed,
                    0.95,
                    1,
                    event.kind === "attrition" ? "#e0556f" : event.kind === "wound" ? "#f49d84" : undefined,
                );
                fxRef.current.hitAt.set(event.targetId, performance.now());
                fxRef.current.hitPower.set(event.targetId, 0.4);
                applyToDisplay(setDisplay, event.targetId, (d) => ({ ...d, hp: Math.max(0, d.hp - event.damage), ko: event.ko }));
            }, durationMs * 0.35);
        } else if (event.t === "consumable") {
            // A reactive item answered the last beat. The label is the verb the
            // player bought; the item name goes in the banner so the purchase
            // is the thing being credited.
            later(() => {
                if (!dodgeCues.attachedReactions.has(queueIndex)) addPopup(event.petId, CONSUMABLE_CALLOUT[event.effect], "proc");
                showBanner(`${nameOf(stateView, event.petId)}'s ${event.itemName}!`, "status", durationMs * 0.8);
                if (event.effect === "thorns" && event.damage > 0) playGameSfx("impact-light", { gain: .48 });
                if ((event.effect === "lifeline" && event.heal > 0) || event.effect === "cleanse") {
                    playGameSfx("arena-restore", { gain: .64 });
                }
                if (event.effect === "dodge" && !dodgeCues.attachedReactions.has(queueIndex)) {
                    fxRef.current.dodgeAt.set(event.petId, performance.now());
                    playGameSfx("duel-vanish", { gain: .46 });
                }
                if (event.damage > 0) {
                    addPopup(event.targetId, `-${event.damage}`, "damage");
                    fxRef.current.hitAt.set(event.targetId, performance.now());
                    applyToDisplay(setDisplay, event.targetId, (d) => ({
                        ...d, hp: Math.max(0, d.hp - event.damage), ko: event.ko,
                    }));
                }
                if (event.heal > 0) {
                    addPopup(event.targetId, `+${event.heal}`, "heal");
                    spawnFlipbook(event.targetId, "heal", 2.2, 700);
                    applyToDisplay(setDisplay, event.targetId, (d) => ({
                        ...d, hp: Math.min(stateMaxHp(stateView, event.targetId), d.hp + event.heal),
                    }));
                }
            }, durationMs * 0.25);
        } else if (event.t === "end" && event.slippedAway) {
            setEndOutcome("slipped");
            later(() => showBanner(`${slippedAnimalName(stateView)} slipped away!`, "status", 2400 / speed), durationMs * 0.2);
        } else if (event.t === "end") {
            setEndOutcome(event.outcome);
            const field = event.outcome === "win" ? lineup.playerField : lineup.enemyField;
            const survivor = field.find(id => !display[id]?.ko);
            const voice = survivor ? slots.get(survivor) : undefined;
            if (voice?.model) {
                const id = voice.model.visualId;
                later(() => arenaCall(id, voice.view.rarity, true), durationMs * (event.byJudge ? .29 : .52));
            }
            // A judged finish names itself BEFORE the verdict: the fight hit
            // the turn cap and went to the ladder, and the player deserves to
            // know which rung separated the sides.
            if (event.byJudge) {
                const rung = event.judgeReason === "pets" ? "more pets standing"
                    : event.judgeReason === "hp" ? "higher total health"
                        : event.judgeReason === "stamina" ? "higher total stamina"
                            : "the speed arrow";
                later(() => showBanner(`JUDGES' DECISION: ${rung}`, "status", 1400 / speed), 0);
            }
            later(() => {
                showBanner(event.outcome === "win" ? "VICTORY!" : "DEFEAT", event.outcome === "win" ? "victory" : "defeat", 2400 / speed);
                if (event.outcome === "win") {
                    playPetSfx("victory", { gain: .76 });
                    playPetSfx("crowd", { gain: .31 });
                } else playGameSfx("duel-collapse", { gain: .48, playbackRate: .86 });
            }, durationMs * (event.byJudge ? 0.55 : 0.2));
        } else if (event.t === "action") {
            const dodging = dodgeCues.byAction.get(queueIndex) ?? [];
            if (dodging.length) {
                later(() => {
                    for (const id of dodging) fxRef.current.dodgeAt.set(id, performance.now());
                    playGameSfx("duel-vanish", { gain: .46 });
                }, Math.max(0, durationMs * actionRhythm(event).contact - 180));
                later(() => {
                    for (const id of dodging) addPopup(id, "DODGED!", "proc");
                }, durationMs * actionRhythm(event).contact);
            }
            if (event.super) {
                later(() => {
                    showBanner(event.moveName, "super", durationMs * 0.6);
                    setBattleMusicIntensity("climax");
                }, 0);
            }
            // The Colosseum declaration: "Red Fox used Flame Bolt!" opens every
            // non-super action (supers already banner their own name larger).
            if (!event.super && event.moveKind !== "guard" && event.moveKind !== "rest") {
                const actor = nameOf(stateView, event.actorId);
                const technique = declaredTechnique(actor, event.moveName);
                later(() => showBanner(`${actor} used ${technique}!`, "declare", durationMs * 0.42), 0);
            }
            // Directional moves gather light on the attacker. Only a
            // self-cast needs the stationary aura around the whole body.
            const geometricDefense = ["barrier", "shield", "protect"].includes(event.moveKind);
            if (event.delivery === "self" && !geometricDefense) {
                const key = event.super ? "charge" : castFlipbookKey(event.moveKind, event.delivery);
                if (key) later(() => spawnFlipbook(event.actorId, key, event.super ? 2.6 : 1.7, durationMs * .36, 1.05), durationMs * .04);
            }
            // Strike moment: damage numbers, HP drains, shake, effectiveness call.
            later(() => {
                let anyKo = false;
                let anySynergy = false;
                let bestEffect: "super" | "weak" | null = null;
                for (const target of event.targets) {
                    const contactKind = showdownContactEffectKind(event.moveKind, target);
                    const contactPaint = moveContactPaint(contactKind ?? "");
                    // A hit the shield ate entirely arrives as damage 0, and the
                    // whole impact block used to be gated on damage > 0 — so the
                    // attacker lunged, and the victim reacted in no way at all.
                    // `applied` excludes deliberate zero-damage casts: a
                    // self-cast barrier lands as damage 0 + applied "shield",
                    // and popping ABSORBED over its own SHIELD read as the
                    // buff having failed.
                    if (target.damage <= 0 && !target.heal && !target.applied && event.moveKind !== "guard" && event.moveKind !== "rest") {
                        later(() => {
                            addPopup(target.id, "ABSORBED", "guarded");
                            spawnFlipbook(target.id, "eshield", 2.2, 520 / speed, 1.0, 1, "#8ecdf7");
                        }, 0);
                    }
                    if (target.coveredBy) {
                        addPopup(target.coveredBy, "BLOCK " + target.prevented, "guarded");
                    }
                    if (target.damage > 0) {
                        // Numbers carry the hit's WEIGHT: chips whisper, a hit
                        // over ~18% of the bar lands big, a signature shouts.
                        const dmgCls = target.guarded || target.coveredBy ? "guarded"
                            : event.super ? "super"
                            : target.damage >= stateMaxHp(stateView, target.id) * 0.18 ? "big"
                            : "damage";
                        addPopup(target.id, `-${target.damage}`, dmgCls);
                        fxRef.current.hitAt.set(target.id, performance.now());
                        // Damage-scaled recoil: a chip flinches, a haymaker folds
                        // the body. Uses the sibling mode's tuned curve — a raw
                        // damage fraction reads as almost no flinch at all.
                        fxRef.current.hitPower.set(
                            target.id,
                            petDuelImpactStrength(target.damage / Math.max(1, stateMaxHp(stateView, target.id)), event.super),
                        );
                        const impactFrom = posRef.current.get(event.actorId);
                        const impactTo = posRef.current.get(target.id);
                        // Painted impact: the element's flipbook detonates on the
                        // victim (splash hits get a smaller wash).
                        // Size the paint off the SAME damage fraction the body
                        // reaction already uses. Before this there were exactly
                        // two burst scales in the whole game (2.4 and 3.6) and
                        // neither read the hit — a 12-damage chip and a
                        // 600-damage haymaker painted the identical burst on a
                        // model that folded completely differently.
                        const frac = target.damage / Math.max(1, stateMaxHp(stateView, target.id));
                        const weightMul = event.super ? 1.5 : event.weight === "heavy" ? 1.25 : event.weight === "light" ? 0.78 : 1;
                        const burst = Math.min(4.2, (1.5 + Math.min(1, frac * 2.4) * 1.9) * weightMul) * (target.splash ? 0.7 : 1);
                        const physicalBasic = (event.moveName === "Tackle" || event.moveName === "Swift Strike") && event.element === "None";
                        const elementalTechnique = !physicalBasic && Boolean(presentation?.hero) && event.element !== "None"
                            && event.delivery !== "self" && target.damage > 0;
                        // The casts that EARNED a spectacle stage their element
                        // as an arena event — a tsunami that travels the lane,
                        // a tornado that spins up, fire that catches the ground
                        // — on the primary victim only (splash keeps the burst).
                        // Reduced-motion keeps the readable burst and skips the
                        // traveling/spinning layer, same policy as the flash.
                        const authoredTechnique = authoredTargets.has(target.id);
                        const staged = authoredTechnique || (!reducedMotion && elementalTechnique && !target.splash && target.id !== event.actorId)
                            || (!reducedMotion && event.moveKind === "damage" && (event.super || event.weight === "heavy") && !target.splash && target.id !== event.actorId);
                        // Contact punctuation stays compact when a hero set
                        // piece owns the frame. Previously the full-size white
                        // spark, generic explosion and KO smoke all landed on
                        // top of the signature painting and erased its shape.
                        // Leave room around a close strike for the actual paw, jaw
                        // or talon and the immediate surface flash to stay visible.
                        const paint = showdownImpactPaint(burst, event.delivery === "melee", event.super);
                        const strike = event.delivery === "melee" && presentation?.arena?.paint !== "tentacle" && !target.splash && target.id === primaryTargetId
                            && impactFrom && impactTo && !reducedMotion
                            ? { actorId: event.actorId, moveName: event.moveName, moveKind: event.moveKind, delivery: event.delivery,
                                sample: createPetMouthTracker(), dx: impactTo[0] - impactFrom[0], dz: impactTo[2] - impactFrom[2] } : undefined;
                        spawnFlipbook(target.id, "spark", paint.scale * (staged ? 0.34 : 0.72), (staged ? 145 : 200) / speed, 1.0, 1, "#ffffff", false, false, strike);
                        if (staged && !authoredTechnique) {
                            // A signature stages its element's SUPER sequence —
                            // longer, layered, and choreographed down the lane.
                            // The painted hero art (floor takeover + multi-crest
                            // choreography) needs more air than the old flipbook
                            // pieces did to land its silhouettes.
                            // Every elemental attack gets its own element set-piece.
                            // The universal neutral Tackle stays a quick,
                            // physical lunge; elemental techniques sit just
                            // below the 2100ms signature showcase.
                            spawnSetPiece(event.element, event.actorId, target.id, (event.super ? 2100 : elementalTechnique ? 1550 : 1150) / speed, event.super);
                        }
                        // Only the primary damage result disturbs the ground.
                        const major = event.super || target.ko || event.weight === "heavy" || event.moveKind === "crush";
                        if (!reducedMotion && !target.splash && (major || event.element !== "None")) {
                            const at = posRef.current.get(target.id);
                            if (at) {
                                const [sx, , sz] = at;
                                const scarKey = popupKey.current++;
                                setScars((list) => appendCapped(list.filter(s => Math.hypot(s.x - sx, s.z - sz) > .6),
                                    { key: scarKey, x: sx, z: sz, element: event.element, major, bornAt: performance.now() }, renderQuality.decalLimit));
                                if (event.super) {
                                    const residueKey = popupKey.current++;
                                    later(() => {
                                        setResidues((list) => appendCapped(list, { key: residueKey, element: event.element, x: sx, z: sz, startedAt: performance.now(), durationMs: 7000 }, renderQuality.aftermathLayers));
                                        effectTimers.schedule(() => setResidues((list) => list.filter((r) => r.key !== residueKey)), 7400);
                                    }, (event.super ? 2100 : 1150) / speed);
                                }
                            }
                        }
                        // A landed signature CLAIMS the arena: its element holds
                        // the field as the standing climate until another does.
                        if (!reducedMotion && event.super && !target.splash && target.id !== event.actorId) {
                            setClimate({ element: event.element, since: performance.now() });
                        }
                        // ONE impact, not two systems: a staged cast fuses its
                        // on-pet detonation with the hero art — bigger, and
                        // timed to the moment the piece ARRIVES (the wave
                        // breaking, the eruption cresting) instead of popping
                        // its own small burst at contact beside the painting.
                        if (!authoredTechnique) later(() => spawnFlipbook(
                            target.id,
                            physicalBasic ? "slash" : impactFlipbookKey(event.element, contactKind ?? event.moveKind, event.super),
                            paint.scale,
                            ((staged ? 620 : 440) + Math.min(1, frac * 2.4) * 380) * contactPaint.duration / speed,
                            paint.height,
                            contactPaint.aspect,
                            physicalBasic ? "#f0dfc2" : elementVfxTint(event.element),
                            false, false, staged ? undefined : strike,
                        ), (staged ? (event.super ? 840 : 460) : 60) / speed);
                        // An authored technique owns its contact, but its
                        // shader burst has no painted body: the element's
                        // painting blooms underneath it, without the frames.
                        else later(() => spawnFlipbook(
                            target.id,
                            impactFlipbookKey(event.element, contactKind ?? event.moveKind, event.super),
                            paint.scale,
                            (560 + Math.min(1, frac * 2.4) * 320) * contactPaint.duration / speed,
                            paint.height,
                            contactPaint.aspect,
                            elementVfxTint(event.element),
                            false,
                            true,
                            strike,
                        ), 40 / speed);
                        // A heavy or lethal blow gets a second, larger shell over
                        // the first — `explosion` and `bighit` ship in the bundle
                        // and nothing used to spawn them.
                        // The KO's SIMULATED body: a Blender-baked Mantaflow
                        // detonation (fireball into turbulent smoke) plays
                        // normal-blended under the flash and the kaboom, the
                        // same division of labour as the plume and the mist —
                        // the sim carries the mass, the procedural layers keep
                        // the crisp hot core.
                        if (target.ko && !target.splash && !reducedMotion) {
                            // Let the element crest first, then roll in the
                            // normal-blended smoke as aftermath. This preserves
                            // both the signature silhouette and the KO read.
                            later(
                                () => spawnFlipbook(target.id, "burst", burst * (staged ? 1.35 : 2.1), 1150 / speed, 1.15, 1, undefined, true),
                                (staged ? 980 : 40) / speed,
                            );
                        }
                        // Close attacks already have a flash on the contacting limb.
                        // A second full-height ring would slice through the arena floor.
                        if (!staged && event.delivery !== "melee" && (target.ko || event.weight === "heavy" || event.super)) {
                            later(() => spawnFlipbook(
                                target.id,
                                target.ko ? "explosion" : "bighit",
                                paint.scale,
                                460 / speed,
                                paint.height,
                                1,
                                elementVfxTint(event.element),
                            ), 70 / speed);
                        }
                        // A signature also detonates its ELEMENT large over the
                        // kaboom, so every super reads as its nature — but only
                        // when reduced-motion suppressed the staged hero piece
                        // that now owns that job.
                        if (event.super && !target.splash && !staged) {
                            const el = event.element.toLowerCase();
                            if (["fire", "water", "earth", "wind", "lightning"].includes(el)) {
                                spawnFlipbook(target.id, el, 4.4, 820);
                            }
                        }
                        if (target.effectiveness === "super") bestEffect = "super";
                        else if (target.effectiveness === "weak" && bestEffect !== "super") bestEffect = "weak";
                        anySynergy = anySynergy || !!target.synergy;
                    }
                    if (target.heal > 0) {
                        addPopup(target.id, `+${target.heal}`, "heal");
                        spawnFlipbook(target.id, "heal", 2.2, 700);
                    }
                    if (target.applied && target.damage === 0 && target.heal === 0) {
                        addPopup(target.id, target.conditionApplied === false ? "RESISTED" : String(target.applied).toUpperCase(), "status");
                        // Preserve the authored kind here. `applied` is the
                        // normalized stored status (barrier -> shield, move ->
                        // haste), which used to erase the move's own identity.
                        // A chained Protect attempt arrives as `failed`: its
                        // windup may begin, but no successful shield should
                        // materialize at contact.
                        if (contactKind && !geometricDefense) {
                            spawnFlipbook(target.id, impactFlipbookKey(event.element, contactKind, false), 1.9, 620 / speed, 1.0, 1, contactKind === "protect" ? "#8ecdf7" : undefined);
                        } else if (contactKind && geometricDefense && target.applied !== "failed") {
                            // The geometric ward keeps its own shape; the
                            // painted ward glows in the element's colour behind it.
                            // Sized like the dome it backs, so a big pet is not cut off.
                            const ward = petWardFit(target.id), top = ward.base + ward.height;
                            const grow = Math.max(1, ward.radius / PET_WARD_MIN_RADIUS, top / (PET_WARD_BASE + PET_WARD_MIN_RADIUS));
                            spawnFlipbook(target.id, "shield", 2.0 * grow, 760 / speed, Math.max(1.0, top * 0.62), 1, elementVfxTint(event.element), false, true);
                        }
                        if (event.moveKind === "weather" && target.applied === "weather") {
                            setWeatherPreview({ element: event.element });
                        }
                    }
                    // Give the condition its own beat just after the hit.
                    // A shield, immunity or a cleanse can separate the two.
                    const paintedHit = authoredTargets.has(target.id);
                    const condition = target.conditionApplied === true && !target.ko && !target.splash;
                    if ((!target.splash || presentation?.area) && contactKind
                        && (!paintedHit || condition || contactKind === "protect")
                        && (target.damage > 0 || target.heal > 0 || (target.applied && target.applied !== "failed"))) {
                        const at = posRef.current.get(target.id);
                        const from = posRef.current.get(event.actorId);
                        if (at) {
                            const [kx, , kz] = at;
                            const len = from ? Math.hypot(kx - from[0], kz - from[2]) || 1 : 1;
                            const dirX = from ? (kx - from[0]) / len : 0;
                            const dirZ = from ? (kz - from[2]) / len : 1;
                            if (contactPaint.accent) {
                                const kKey = popupKey.current++;
                                setKindFx((list) => appendCapped(list, {
                                    key: kKey,
                                    kind: contactKind,
                                    moveName: event.moveName,
                                    element: event.element,
                                    weight: event.weight,
                                    delivery: event.delivery,
                                    superMove: event.super,
                                    x: kx,
                                    z: kz,
                                    dirX,
                                    dirZ,
                                    startedAt: performance.now() + (condition && target.damage > 0 ? 140 / speed : 0),
                                    durationMs: 1000 / speed,
                                    reducedMotion,
                                    ward: petWardFit(target.id),
                                }, Math.max(2, renderQuality.translucentLayers * 2)));
                                effectTimers.schedule(() => setKindFx((list) => list.filter((k) => k.key !== kKey)), 1400 / speed);
                            }
                            if (!paintedHit && event.delivery !== "melee" && target.damage > 0 && (event.super || event.weight === "heavy" || target.ko)) {
                                const sKey = popupKey.current++;
                                setStreakFx((list) => appendCapped(list, { key: sKey, element: event.element, x: kx, z: kz, startedAt: performance.now(), durationMs: 750 / speed, heavy: event.super || target.ko }, Math.max(2, Math.ceil(renderQuality.impactSparks / 2))));
                                effectTimers.schedule(() => setStreakFx((list) => list.filter((s) => s.key !== sKey)), 1100 / speed);
                            }
                            if (!paintedHit && target.damage > 0 && (event.moveKind === "crush" || (event.element === "Earth" && (event.super || event.weight === "heavy")))) {
                                const dKey = popupKey.current++;
                                setDebrisFx((list) => appendCapped(list, { key: dKey, element: event.element, x: kx, z: kz, startedAt: performance.now(), durationMs: 1300 / speed, heavy: event.super || event.weight === "heavy" }, Math.max(2, Math.ceil(renderQuality.impactDebris / 2))));
                                effectTimers.schedule(() => setDebrisFx((list) => list.filter((d) => d.key !== dKey)), 1700 / speed);
                            }
                        }
                    }
                    anyKo = anyKo || target.ko;
                    applyToDisplay(setDisplay, target.id, (d) => ({
                        ...d,
                        hp: Math.max(0, Math.min(stateMaxHp(stateView, target.id), d.hp - target.damage + target.heal)),
                        ko: target.ko,
                    }));
                }
                // Actor resource sync — and the guard shell tracks whoever is
                // actually holding Guard right now.
                applyToDisplay(setDisplay, event.actorId, (d) => ({
                    ...d, stamina: event.staminaAfter, meter: event.meterAfter,
                    guarding: event.moveKind === "guard",
                }));
                const totalDamage = event.targets.reduce((sum, t) => sum + t.damage, 0);
                // Give a knockout its full freeze and fall. The hit itself
                // sounds once, even when both opponents drop together.
                const kill = event.targets.some((t) => t.ko && t.id !== event.actorId);
                playArenaHit(event, kill, presentation?.arena?.style, beatRef.current.startedAt + durationMs - 24);
                if (totalDamage > 0) {
                    const impactNow = performance.now();
                    const peakDamageFraction = event.targets.reduce(
                        (peak, target) => Math.max(peak, target.damage / Math.max(1, stateMaxHp(stateView, target.id))),
                        0,
                    );
                    const cinematic = showdownCinematicImpulse({
                        damageFraction: peakDamageFraction,
                        superMove: event.super,
                        killingBlow: kill,
                        lightning: event.element === "Lightning",
                    });
                    fxRef.current.shakeUntil = performance.now() + (kill ? 620 : event.super ? 460 : 300);
                    // Screen shake is motion; hit-stop is a timing freeze and stays.
                    fxRef.current.shakeAmp = reducedMotion
                        ? 0
                        : kill ? 0.42 : event.super ? 0.34 : Math.min(0.24, 0.08 + totalDamage / 900);
                    // Damage-scaled hit-stop (fighting-game contact freeze),
                    // heavier for Lightning per the electric-hitlag convention.
                    const impactClock = showdownImpactClock(beatRef.current, impactNow, actionRhythm(event).contact, cinematic);
                    beatRef.current.impact = impactClock;
                    fxRef.current.hitStopUntil = impactClock.hitStopUntil;
                    // A shared freeze would rewind every earlier flinch
                    // whenever another fighter made contact across the ring.
                    for (const target of event.targets) {
                        if (target.damage > 0) fxRef.current.reactionHold.set(target.id, impactClock.hitStopUntil);
                    }
                    fxRef.current.slowScale = impactClock.slowScale;
                    fxRef.current.slowUntil = impactClock.slowUntil;
                    fxRef.current.lensStartedAt = impactNow;
                    fxRef.current.lensUntil = impactNow + (kill ? 780 : event.super ? 620 : 380);
                    fxRef.current.lensAmp = reducedMotion ? 0 : cinematic.lensDegrees;
                    if (kill) {
                        petHaptic(60);
                        fxRef.current.crowdBurstAt = performance.now();
                        fxRef.current.crowdBurstKind = "ko";
                        if (!reducedMotion) {
                            setKoImpact(popupKey.current++);
                            later(() => setKoImpact(0), 520);
                        }
                        const finisherKey = popupKey.current++;
                        setFinisher({
                            key: finisherKey,
                            actor: nameOf(stateView, event.actorId),
                            move: event.moveName,
                            element: event.element,
                        });
                        later(() => {
                            setFinisher((current) => current?.key === finisherKey ? null : current);
                        }, 1320);
                    } else if (event.super) {
                        // A landed signature also brings the stands to their feet.
                        fxRef.current.crowdBurstAt = performance.now();
                        fxRef.current.crowdBurstKind = "super";
                    }
                    if (event.super) {
                    // Signature detonation: a light pillar on the primary
                    // target plus a restrained element wash. The element art,
                    // not a white frame, remains the hero.
                        const landedPrimary = event.targets.find(target => target.id === primaryTargetId && !target.splash && target.damage > 0);
                        const primary = landedPrimary ? posRef.current.get(landedPrimary.id) : undefined;
                        if (primary && !presentation?.hero && !reducedMotion) {
                            pillarDrive.current = {
                                startedAt: performance.now(),
                                activeUntil: performance.now() + 750,
                                x: primary[0],
                                z: primary[2],
                                color: ELEMENT_TINT[event.element] ?? "#fbbf24",
                            };
                        }
                        if (!reducedMotion) {
                            setFlashTint(ELEMENT_TINT[event.element] ?? "#ffffff");
                            setFlash(popupKey.current++);
                            later(() => setFlash(0), 560);
                            // The frame BREATHES with the detonation: a dark
                            // vignette clamps the edges and releases.
                            setVignette(popupKey.current++);
                            later(() => setVignette(0), 760);
                        }
                    }
                } else if (event.moveKind === "guard" || event.moveKind === "cover") {
                    spawnFlipbook(event.targetId ?? event.actorId, "eshield", 2.0, 600 / speed);
                }
                // Overdraft: the actor bleeds for the deficit (the reference model's chip).
                if (event.overexertDamage) {
                    addPopup(event.actorId, `-${event.overexertDamage}`, "damage");
                    fxRef.current.hitAt.set(event.actorId, performance.now());
                    applyToDisplay(setDisplay, event.actorId, (d) => ({
                        ...d,
                        hp: Math.max(0, d.hp - (event.overexertDamage ?? 0)),
                        ko: d.hp - (event.overexertDamage ?? 0) <= 0,
                    }));
                }
                // Name the trait/gear that bent the number — these used to
                // mutate damage with nothing on screen to attribute it to.
                const firedProcs = [...new Set(event.targets.flatMap((t) => t.procs ?? []))].filter(proc => proc !== "STAB" && proc !== "Critical" && !proc.startsWith("Partner: "));
                if (firedProcs.length && event.actorSide === "player") {
                    later(() => addPopup(event.actorId, firedProcs[0], "proc"), 180);
                }
                // A critical hit is named over the pet it struck.
                for (const hit of event.targets) {
                    if (hit.procs?.includes("Critical")) later(() => addPopup(hit.id, "Critical", "proc"), 180);
                }
                // Partner bonds read on BOTH sides, so a player learns the
                // pairing from the rival as well. Bulwark protects the target,
                // so its label rises over the pet it covered.
                for (const hit of event.targets) {
                    const bond = hit.procs?.find(proc => proc.startsWith("Partner: "));
                    if (!bond) continue;
                    const name = bond.slice("Partner: ".length);
                    later(() => addPopup(name === "Bulwark" ? hit.id : event.actorId, `${name} bond`, "proc"), 320);
                }
                if (anySynergy && event.actorSide === "player") showBanner("SYNERGY", "effective", 850 / speed);
                else if (bestEffect === "super") {
                    showBanner("Super effective!", "effective", 900 / speed);
                    // "The screen practically vibrates with that classic
                    // super-effective energy" — the type win is a physical
                    // event, not a caption: a harder, longer shake on top of
                    // the contact one.
                    if (!reducedMotion) {
                        fxRef.current.shakeUntil = Math.max(fxRef.current.shakeUntil, performance.now() + 430);
                        fxRef.current.shakeAmp = Math.max(fxRef.current.shakeAmp, 0.3);
                    }
                }
                else if (bestEffect === "weak") showBanner("Not very effective…", "weak", 900 / speed);
                if (anyKo) later(() => showBanner("KO!", "ko", 900 / speed), 220);
                if (event.overexerted) later(() => addPopup(event.actorId, "OVEREXERTED!", "overexert"), 300);
            }, durationMs * actionRhythm(event).contact);
        }

        later(() => setQueueIndex((i) => i + 1), durationMs);
        return clearTimers;
        // `speed` is deliberately NOT a dep: re-running this effect mid-beat
        // would re-apply the strike side effects (double damage numbers). A
        // fast-forward toggle takes effect from the next beat's fresh closure.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase, queue, queueIndex, holdOpening]);

    // ── Command flow ────────────────────────────────────────────────────────
    // The panel follows the lanes. Commands retain server roster order.
    const livingPlayer = stateView.player.filter(p => lineup.playerField.includes(p.id) && !(display[p.id]?.ko ?? p.ko));
    const livingEnemies = stateView.enemy.filter(p => lineup.enemyField.includes(p.id) && !(display[p.id]?.ko ?? p.ko));
    const livingBench = stateView.player.filter(p => lineup.playerBench.includes(p.id) && !(display[p.id]?.ko ?? p.ko));
    // Rules live in lib/showdown-turn.ts so the EMPTY case is testable — see
    // the soft-lock guard below.
    const promptable = promptablePets(livingPlayer, livingBench.length);
    // A fallen companion with reserves behind it: the player must name the
    // next one before anyone can be given an order.
    const outgoing = stateView.awaitingReserve && livingBench.length > 0 ? companionToReplace(stateView.player) : undefined;
    const replacing = !!outgoing && phase === "command" && !journeyEntrance && !spectator && !expired && !failedOrders;
    const choosingReserve = pickingSwitch || replacing;
    const commander = phase === "command" && !outgoing && !journeyEntrance && !spectator ? promptable[draft.length] ?? null : null;
    const commanderMustSwitch = !!commander && commander.skipsNextAction;
    const commanderDisplay = commander ? display[commander.id] : null;
    const waitingVoice = commander && (commanderDisplay?.hp ?? commander.hp) > .28 * commander.maxHp
        ? slots.get(commander.id) : undefined;
    const lastRumble = useRef(-Infinity);
    const listening = !intro && !ranks && !confirmForfeit && !expired && !failedOrders && !inputLocked
        && !choosingReserve && !commanderMustSwitch && !stateView.finished;
    useEffect(() => {
        if (!listening || !waitingVoice?.model) return;
        const id = waitingVoice.model.visualId;
        const strike = petArenaStyle(id)?.strike;
        if (strike !== "bite" && strike !== "pounce") return;
        const timer = window.setTimeout(() => {
            const now = performance.now();
            if (document.hidden || now - lastRumble.current < 28000) return;
            lastRumble.current = now;
            arenaCall(id, waitingVoice.view.rarity, false);
        }, 7300);
        return () => window.clearTimeout(timer);
    }, [listening, waitingVoice]);
    // SOFT-LOCK GUARD. `promptable` can legitimately come back EMPTY — every
    // living pet winded by overdraft (which bars switching) or stunned with no
    // bench to rotate to. The command deck is gated on `commander`, and the
    // only call to submitRound lives inside pushCommand, which the deck owns —
    // so an empty promptable rendered a blank bottom bar with no way to advance
    // the round, and the sole surviving control was Forfeit. The player threw
    // away fights they were winning to escape a UI state the Overdraft rule is
    // *designed* to produce.
    //
    // There is no decision to take here, so don't ask for one: resolve the
    // round on an empty draft. The engine already defaults every missing
    // command to a guard, and its winded/stun branch discards that anyway —
    // the same reasoning pushCommand relies on when it omits skipped pets.
    //
    // A refused submit takes precedence: the auto-resolve would otherwise sit
    // in a silent 900ms retry loop against a server that just said no, and the
    // retry panel is the surface that says so out loud.
    const roundStalled = phase === "command" && promptable.length === 0 && !outgoing && !expired && !failedOrders;

    // Fire the round: called from the LAST pushCommand (event handler, not an
    // effect — every setState here runs in handler/async context).
    const submitRound = useCallback(async (commands: ShowdownCommand[]) => {
        if (inputLocked || submitInFlight.current || !mounted.current) return;
        // Order matters. The stale queue from LAST round is dropped before the
        // phase flips, and the in-flight hold is raised before anything else:
        // the beat player wakes the moment phase changes, and what it must see
        // is "empty script, response pending" — not last round's beats (which
        // it would happily replay) and not "script exhausted, hand control
        // back" (which orphaned the incoming script in the wrong phase).
        submitInFlight.current = true;
        setQueue([]);
        setQueueIndex(0);
        setPhase("playing");
        setFailedOrders(null);
        const response = await submitTurn(commands, stateView.round);
        // A response can arrive after Forfeit/Exit unmounted this battle.
        // Leave settlement recovery to the host; never restart its old UI.
        if (!mounted.current) return;
        submitInFlight.current = false;
        if (response && "expired" in response) {
            // Session lapsed (45-min TTL) — a distinct dead end, not a retry.
            setExpired(true);
            return;
        }
        if (!response || !("ok" in response) || response.ok !== true) {
            // HOLD THE ROUND. A 3v3 draft is six decisions, and throwing them
            // away turns the server's failure into the player's re-entry work.
            // The orders are kept verbatim so the retry sends exactly what was
            // chosen — the deck stands down and the failure takes its place.
            setFailedOrders(commands);
            setPhase("command");
            return;
        }
        settlementRef.current = response;
        setSettlement(response);
        // Tally at INGEST, not during playback — fast-forwarding or leaving
        // early must not change the recap. Every number here is server-sent.
        for (const ev of response.events) {
            if (ev.t === "switch" && ev.side === "player") foughtRef.current.add(ev.inId);
            if (ev.t !== "action") continue;
            const row = tallyRef.current.get(ev.actorId) ?? { dmg: 0, kos: 0, supers: 0 };
            for (const t of ev.targets) {
                if (t.id !== ev.actorId) row.dmg += t.damage;
                if (t.ko && t.id !== ev.actorId) row.kos += 1;
            }
            if (ev.super) row.supers += 1;
            tallyRef.current.set(ev.actorId, row);
        }
        setQueue(showdownPresentationQueue(response.events));
        setQueueIndex(0);
        if (!response.events.length && response.state) {
            // Terminal payout retry or stale-round recovery: refresh without replaying combat.
            setStateView(response.state);
            setWeatherPreview(null);
            setDisplay(buildDisplay(response.state));
            const settled = response.state;
            setLineup(current => lineupFromState(settled, current));
            if (response.state.finished) {
                setPhase("finished");
                setRecap(buildRecap(partyFight ? companionsWhoFought(response.state.player, foughtRef.current) : response.state.player, tallyRef.current));
                if (!finishedNotified.current && response.state.outcome) {
                    finishedNotified.current = true;
                    onFinished(response.state.outcome, response);
                }
            }
        }
    }, [submitTurn, onFinished, stateView.round, inputLocked, partyFight]);

    // Spectator auto-advance: the moment the deck WOULD open, submit empty
    // orders instead. The replay driver ignores the commands and returns the
    // recorded script, so the match narrates itself.
    //
    // Deferred to a timeout rather than called inline: submitRound sets state,
    // and doing that synchronously inside an effect cascades renders. A frame's
    // delay is invisible here (the deck is hidden in spectator mode anyway) and
    // it lets the render that opened the phase finish first.
    useEffect(() => {
        if (inputLocked || !spectator || phase !== "command" || expired || failedOrders) return;
        const id = window.setTimeout(() => { void submitRound([]); }, 0);
        return () => window.clearTimeout(id);
    }, [spectator, phase, expired, failedOrders, submitRound, inputLocked]);

    // Drive the soft-lock guard (see `roundStalled`). Deliberately on a short
    // delay rather than instantly: the player should SEE the "no orders" panel
    // register before the round resolves, otherwise a stunned round looks like
    // the game skipped their turn for no reason.
    useEffect(() => {
        if (inputLocked || !roundStalled) return;
        const t = setTimeout(() => { void submitRound([]); }, 900);
        return () => clearTimeout(t);
    }, [roundStalled, submitRound, inputLocked]);

    // Say whose turn it is. The deck is a list of buttons that names the move
    // but never the pet being asked, nor the shape it is in — both of which a
    // sighted player reads straight off the plate.
    useEffect(() => {
        if (phase !== "command" || !commander) return;
        const line = pickingSwitch
            ? `Choose a reserve to send in for ${commander.name}.`
            : pendingMove
                ? `Choose a target for ${commander.name}.`
                : `${commander.name}'s orders. ${commander.hp} of ${commander.maxHp} health, ${commander.stamina} stamina.${commanderMustSwitch ? " It loses this action. Rotate out or hold the line." : ""}`;
        const t = window.setTimeout(() => setAnnouncement(line), 0);
        return () => window.clearTimeout(t);
    }, [phase, commander, commanderMustSwitch, pendingMove, pickingSwitch]);

    const outgoingName = replacing ? outgoing?.name : undefined;
    useEffect(() => {
        if (!outgoingName) return;
        const t = window.setTimeout(() => setAnnouncement(`${outgoingName} can't go on. Choose who goes in next.`), 0);
        return () => window.clearTimeout(t);
    }, [outgoingName]);

    // Plain handlers (not useCallback): they close over render-derived values
    // (draft, livingPlayer) and only ever run from committed-event contexts.
    const pushCommand = (command: ShowdownCommand) => {
        setPendingMove(null);
        setPickingSwitch(false);
        setFocusRow(0);
        const nextDraft = [...draft, command];
        setDraft(nextDraft);
        // Omitting a skipped pet is safe: the engine defaults any missing
        // command to a guard, which its winded/stun branch discards anyway.
        if (nextDraft.length >= promptable.length) void submitRound(nextDraft);
    };

    const chooseMove = (moveIndex: number, superCast: boolean) => {
        if (!commander) return;
        const move = superCast ? commander.moves.find((m) => m.signature) : commander.moves[moveIndex];
        if (!move) return;
        const needsEnemy = !SELF_MOVE_KINDS.has(move.kind) && !ALLY_MOVE_KINDS.has(move.kind);
        const needsAlly = ALLY_MOVE_KINDS.has(move.kind);
        if (needsEnemy && livingEnemies.length > 1) {
            setPendingMove({ moveIndex, super: superCast });
            return;
        }
        if (needsAlly && livingPlayer.length > 1) {
            setPendingMove({ moveIndex, super: superCast });
            return;
        }
        const targetId = needsEnemy ? (livingEnemies[0]?.id ?? "") : needsAlly ? commander.id : commander.id;
        pushCommand(superCast
            ? { kind: "super", petId: commander.id, targetId, ...(move.abilityId ? { abilityId: move.abilityId } : {}) }
            : { kind: "move", petId: commander.id, moveIndex, targetId, ...(move.abilityId ? { abilityId: move.abilityId } : {}) });
    };


    /** One entry point for every "you clicked a creature" decision. */
    const pickTarget = (targetId: string) => {
        if (replacing && outgoing) {
            playPetSfx("uiConfirm");
            petHaptic(12);
            setHoveredTarget(null);
            void submitRound([{ kind: "switch", petId: outgoing.id, benchPetId: targetId }]);
            return;
        }
        if (!commander) return;
        playPetSfx("uiConfirm");
        petHaptic(12);
        setHoveredTarget(null);
        if (pickingSwitch) {
            pushCommand({ kind: "switch", petId: commander.id, benchPetId: targetId });
            return;
        }
        if (!pendingMove) return;
        const wasSuper = pendingMove.super;
        const moveIndex = pendingMove.moveIndex;
        const move = wasSuper ? commander.moves.find(m => m.signature) : commander.moves[moveIndex];
        setPendingMove(null);
        pushCommand(wasSuper
            ? { kind: "super", petId: commander.id, targetId, ...(move?.abilityId ? { abilityId: move.abilityId } : {}) }
            : { kind: "move", petId: commander.id, moveIndex, targetId, ...(move?.abilityId ? { abilityId: move.abilityId } : {}) });
    };


    /** Hand the kept orders back to the deck, minus the last one — the deck
     *  reopens on the pet whose order the player is most likely rewriting, and
     *  everything before it survives. */
    const reviseOrders = () => {
        if (!failedOrders) return;
        playPetSfx("uiCancel");
        setDraft(failedOrders.slice(0, -1));
        setFailedOrders(null);
        setPendingMove(null);
        setPickingSwitch(false);
        setFocusRow(0);
    };

    const outcome = stateView.outcome;
    /** The fight is DECIDED the instant the server's end event opens: the
     *  result is already banked on the server, so from here a forfeit is a
     *  stale question about a fight that is over. */
    const battleDecided = phase === "finished" || !!endOutcome || stateView.finished;
    const winners = endOutcome && (endOutcome === "win" || stateView.slippedAway ? lineup.playerField : lineup.enemyField)
        .filter(id => !display[id]?.ko);
    /** Exactly ONE full-screen panel, in this order. They used to be
     *  independent siblings, so a forfeit prompt opened during the last
     *  exchange stayed up over the victory screen and its scrim — and the
     *  concede button under it would then throw away a won fight. */
    const panel: "result" | "expired" | "forfeit" | null =
        phase === "finished" ? "result"
            : expired ? "expired"
                : confirmForfeit && !battleDecided ? "forfeit"
                    : null;
    const concede = () => {
        if (forfeitStatus?.pending) return;
        // Guard the action, not just its visibility: a click can still land on
        // the button in the frame where the fight resolves.
        if (battleDecided || expired) { setConfirmForfeit(false); return; }
        onForfeit();
    };
    const targetingAllies = !!pendingMove && !!commander && ALLY_MOVE_KINDS.has((pendingMove.super ? commander.moves.find((m) => m.signature) : commander.moves[pendingMove.moveIndex])?.kind ?? "");
    /** Which creatures may be clicked right now. Targeting an enemy for an
     *  attack, an ally for a heal, or a bench pet for a switch — all three are
     *  done by clicking the MODEL. */
    const isTargetable = (info: FighterSlotInfo): boolean => {
        if (display[info.view.id]?.ko ?? info.view.ko) return false;
        const benched = info.side === "player"
            ? lineup.playerBench.includes(info.view.id)
            : lineup.enemyBench.includes(info.view.id);
        if (choosingReserve) return info.side === "player" && benched;
        if (!pendingMove) return false;
        if (benched) return false;
        return targetingAllies ? info.side === "player" : info.side === "enemy";
    };

    /** A hover only counts while targeting is actually open. r3f deletes a
     *  mesh's handlers the moment `targetable` goes false and its cancelPointer
     *  drops the hovered entry BEFORE the eventCount guard — so a pet that stops
     *  being a legal target under a STATIONARY pointer never fires pointerout,
     *  and the raw state would stay latched (stuck cursor, glowing plate, a
     *  stale "→ target" line). Deriving it closes every exit at once. */
    const activeHover = pendingMove || choosingReserve ? hoveredTarget : null;

    // Pointer feedback: a targetable creature gets the pointer cursor.
    useEffect(() => {
        if (!activeHover || phase !== "command") return;
        document.body.style.cursor = "pointer";
        return () => { document.body.style.cursor = ""; };
    }, [activeHover, phase]);

    const panelArt = useMemo(
        () => Object.fromEntries([...slots.values()].map((i) => [i.view.id, i.cardImage])),
        [slots],
    );
    const playerPanel = lineupPets(stateView.player, lineup.playerField, lineup.playerBench);
    const enemyPanel = lineupPets(stateView.enemy, lineup.enemyField, lineup.enemyBench, true);
    const playerBenchedIds = useMemo(() => new Set(lineup.playerBench), [lineup.playerBench]);
    const enemyBenchedIds = useMemo(() => new Set(lineup.enemyBench), [lineup.enemyBench]);

    // There is deliberately NO turn-order prediction (the old EST. ORDER
    // strip): who acts first is something you LEARN by watching a round —
    // reading the opponent's tempo is part of the game, and it is what makes
    // a speed-trained pet feel trained. Owner ruling, 2026-08-12.
    // Carry each move's REAL index in `pet.moves`. The engine reads
    // `command.moveIndex` against its OWN move list, which the view mirrors with
    // the signature appended last (engine.ts serializes `pet.moves` then
    // concats the signature) — so today the filtered position happens to match.
    // Addressing by real index does not depend on that ordering holding.
    const commanderMoves = (commander?.moves ?? [])
        .map((move, index) => ({ move, index }))
        .filter((entry) => !entry.move.signature);
    const priority = commander && artOrder?.[commander.id];
    if (priority?.length) {
        const rank = (name:string) => priority.includes(name) ? priority.indexOf(name) : priority.length;
        commanderMoves.sort((a,b) => rank(a.move.name)-rank(b.move.name));
    }
    const commanderSignature = commander?.moves.find((m) => m.signature) ?? null;

    // ── Console-style command menu ──────────────────────────────────────────
    const staminaNow = commanderDisplay?.stamina ?? commander?.stamina ?? 0;
    const meterNow = commanderDisplay?.meter ?? commander?.meter ?? 0;
    const commanderElement = commander?.element ?? "None";
    const commanderBonds = stateView.partnerRules && commander ? showdownBondsFor(commander, livingPlayer) : [];
    const partnerNote = commanderBonds.length ? commanderBonds.map(bond => `Partner bond ${bond.name}: ${bond.text}`).join(' ') : undefined;
    const incomingCover = commander && draft.some(order => order.kind === "guard" && order.coverId === commander.id);
    const menuRows = buildMenuRows({
        commander,
        partnerNote,
        coverAlly: stateView.coverRules && !incomingCover ? livingPlayer.find(mate => mate.id !== commander?.id && !(mate.skipsNextAction && livingBench.length)
            && !draft.some(order => order.petId === mate.id && (order.kind === "switch" || order.kind === "guard" && !order.coverId))) : undefined,
        mustSwitch: commanderMustSwitch,
        moves: commanderMoves,
        signature: commanderSignature,
        staminaNow,
        meterNow,
        benchCount: livingBench.length,
        fieldCount: livingPlayer.length,
        commandRound: stateView.round + 1,
    });
    if (incomingCover && !commanderMustSwitch) for (const row of menuRows) {
        if (row.action.t !== "guard" && row.action.t !== "beginSwitch") continue;
        row.disabled = true;
        row.detail.warn = "Undo Cover first. Switching or guarding would waste your partner’s action.";
    }
    const runMenuAction = (action: MenuAction) => {
        if (!commander) return;
        switch (action.t) {
            case "move": return chooseMove(action.moveIndex, action.super);
            case "guard": return pushCommand({ kind: "guard", petId: commander.id });
            case "cover": return pushCommand({ kind: "guard", petId: commander.id, coverId: action.allyId });
            case "rest": return pushCommand({ kind: "rest", petId: commander.id });
            case "beginSwitch": setPickingSwitch(true); setFocusRow(0); return;
        }
    };
    // Display a technique's short name under its owner. The inspector and
    // battle history keep the complete name for disambiguation.
    if (pactOrders && commander) {
        const prefix = commander.name + " ";
        for (const row of menuRows) {
            if (row.chip) continue;
            if (row.label.startsWith(prefix)) row.label = row.label.slice(prefix.length);
            if (row.action.t !== "move") continue;
            const move = row.action.super ? commanderSignature : commander.moves[row.action.moveIndex];
            const element = !row.element || row.element === "None" ? "Neutral" : row.element;
            row.roadHint = row.action.super ? "Signature"
                : !move || move.kind === "damage" ? element : element + " · " + move.kind;
        }
    }
    const focusIndex = Math.min(focusRow, Math.max(0, menuRows.length - 1));
    const pendingMoveView = commander && pendingMove
        ? (pendingMove.super ? commanderSignature : commander.moves[pendingMove.moveIndex]) ?? null
        : null;
    const focusedAction = menuRows[focusIndex]?.action;
    const inspectedMove = pendingMoveView ?? (!pickingSwitch && focusedAction?.t === "move" && commander
        ? focusedAction.super ? commanderSignature : commander.moves[focusedAction.moveIndex]
        : null);
    const matchupElement = phase === "command" ? showdownMatchupElement(inspectedMove, commanderElement) : undefined;
    const inspectorSpec: InspectorSpec | null = pendingMoveView && commander
        ? moveInspector(pendingMoveView, commanderElement, staminaNow, commander.readiness, partnerNote, commander.critChance)
        : pickingSwitch
            ? { title: "Switch", element: commanderElement, category: "Rotation", description: "Choose a reserve to join the fight." }
            : menuRows[focusIndex]?.detail ?? null;
    const hoveredName = activeHover
        ? [...stateView.player, ...stateView.enemy].find((p) => p.id === activeHover)?.name ?? null
        : null;
    const playingEvent = phase === "playing" && !holdOpening ? queue[queueIndex] : undefined;
    const auditedAction = playingEvent?.t === "action" ? playingEvent : null;
    const visualAudit = useMemo(() => JSON.stringify({
        renderer: "PetShowdownBattle",
        quality: renderQuality.id,
        budgets: {
            dpr: renderQuality.dpr,
            modelShadows: renderQuality.modelShadows,
            outline: renderQuality.outline,
            textureAnisotropy: renderQuality.textureAnisotropy,
            ambientParticles: renderQuality.ambientParticles,
            identityParticles: renderQuality.identityParticles,
            setPieceParticles: renderQuality.setPieceParticles,
            dynamicPetLight: renderQuality.dynamicPetLight,
            translucentLayers: renderQuality.translucentLayers,
            distortion: renderQuality.distortion,
            impactDebris: renderQuality.impactDebris,
            impactSparks: renderQuality.impactSparks,
            aftermathLayers: renderQuality.aftermathLayers,
            decalLimit: renderQuality.decalLimit,
            bloomIntensity: renderQuality.bloomIntensity,
        },
        fighters: [...slots.values()].map((info) => {
            const calibration = info.model ? petDuelModelCalibration(info.model) : null;
            const rarityScale = showdownRarityScale(info.view.rarity);
            return {
                id: info.view.id,
                templateId: info.view.templateId,
                rarity: info.view.rarity,
                element: info.view.element,
                modelUrl: info.model?.url ?? null,
                visualId: info.model?.visualId ?? null,
                profile: info.model?.profile ?? null,
                targetHeight: info.model?.targetHeight ?? null,
                calibration,
                rarityScale,
                presentationScale: calibration ? calibration.modelScale * rarityScale : 1,
            };
        }),
        activeAction: auditedAction ? {
            actorId: auditedAction.actorId,
            moveName: auditedAction.moveName,
            element: auditedAction.element,
            delivery: auditedAction.delivery,
            super: auditedAction.super,
            presentation: resolveMovePresentation(fighterMoves.get(auditedAction.actorId), auditedAction),
            authoredTargetIds: showdownTechniqueHitIds(resolveMovePresentation(fighterMoves.get(auditedAction.actorId), auditedAction), auditedAction),
        } : null,
        attackRhythm: auditedAction ? actionRhythm(auditedAction) : null,
        activeEffects: {
            flipbooks: vfx.length,
            setPieces: setPieces.length,
            scars: scars.length,
            residues: residues.length,
            kindAccents: kindFx.length,
            streaks: streakFx.length,
            debris: debrisFx.length,
        },
    }), [auditedAction, debrisFx.length, fighterMoves, kindFx.length, renderQuality, residues.length, scars.length, setPieces.length, slots, streakFx.length, vfx.length]);

    const undoOrder = draft.length > 0 && !pendingMove && !pickingSwitch && (
        <button type="button" className="showdown-chip showdown-undo" onClick={() => {
            playPetSfx("uiCancel");
            setFocusRow(0);
            setDraft((d) => d.slice(0, -1));
        }}>
            <ShowdownIcon name="caret-back" size={13} /> {incomingCover ? "Undo Cover" : "Undo last order"}
        </button>
    );

    const targetChoices = (pendingMove || choosingReserve) && (
        <div className="pet-native-targets" role="group" aria-label={choosingReserve ? 'Reserve choices' : 'Target choices'}>
            {(choosingReserve ? livingBench : targetingAllies ? livingPlayer : livingEnemies).map(pet => {
                const hp = showdownGaugePercent(display[pet.id]?.hp ?? pet.hp, pet.maxHp);
                const attack = !choosingReserve && !targetingAllies && matchupElement;
                const hint = attack && (SHOWDOWN_ELEMENT_BEATS[attack] === pet.element ? "Strong"
                    : SHOWDOWN_ELEMENT_BEATS[pet.element] === attack ? "Resisted" : null);
                return <button type="button" key={pet.id} data-pet-target={pet.id}
                    onMouseEnter={() => setHoveredTarget(pet.id)} onFocus={() => setHoveredTarget(pet.id)}
                    onClick={() => pickTarget(pet.id)}>
                    {panelArt[pet.id] && <img src={panelArt[pet.id]} alt="" />}
                    <span><strong>{pet.name}</strong>
                        {pactOrders && <i className="pact-target-hp" aria-hidden="true"><i style={{width: hp + '%'}}/></i>}
                        <small>{!pactOrders && pet.element + ' · '}{hp}% HP{pactOrders && (hint || pet.element !== 'None') && ' · ' + (hint || pet.element)}</small>
                        {!pactOrders && !choosingReserve && !targetingAllies && <MatchupBadge attack={matchupElement} defense={pet.element} />}
                        {choosingReserve && winPreview?.(pet.id, true)}
                    </span>
                </button>;
            })}
        </div>
    );
    const spriteActor = (id: string) => {
        const info = slots.get(id)!;
        const d = display[id] ?? info.view;
        return {
            id, name: info.view.name, species: info.model?.identityVisualId ?? info.model?.visualId,
            portrait: info.cardImage, ko: d.ko, guarding: d.guarding,
            targetable: !panel && !inputLocked && (!!commander || replacing) && isTargetable(info),
        };
    };
    // Nobody won or lost when the animal left, whatever `outcome` has to say.
    const slippedAway = phase === "finished" && !!stateView.slippedAway;
    const shownOutcome = slippedAway ? null : outcome;
    const closingLine = shownOutcome && (entrance?.result?.[shownOutcome] ?? resultNote?.(shownOutcome));
    // Only a replaced companion is both down and benched. It is no reserve.
    const playerPlates = playerPanel.filter((p) => !(p.ko && p.benched));
    const arrangement = wildBinding ? computeArrangement(lineup, ranks) : null;
    const beat = spriteStage ? playingEvent : undefined;
    const action = beat?.t === 'action' ? beat : undefined;
    const overlay = (
        <div
            ref={takeoverRef}
            className={`pet-combat-takeover showdown-takeover pet-battle-theme pta-hud ${hasExternalControls ? '' : 'pet-native-hud'}`}
            data-testid="pet-showdown-root"
            data-field-pairs={usesPairedLanes(lineup) || undefined}
            data-pact-sprites={spriteStage || undefined}
            data-pact-arriving={waitingForTeam || undefined}
            data-wild-habitat={initialState.journeyWildPlace?.habitat}
            data-battle-place={place?.id}
            data-journey-encounter={initialState.journeyEncounterId}
            data-pet-visual-audit={visualAudit}
            data-wild-binding={wildBinding ? "active" : undefined}
            inert={recalling || inputLocked && !externalControls}
            data-recalling={recalling}
            role={panel ? 'presentation' : 'dialog'}
            aria-modal={panel ? undefined : true}
            aria-label={`${hasExternalControls ? 'Pet Arena' : 'Pet Showdown'} — your team against ${stateView.enemyTeamName}`}
            tabIndex={-1}
        >
            {!journeyEntrance && stateView.journeyTell && phase === "command" && (
                <aside className="journey-battle-tell" role="status">{stateView.journeyTell}</aside>
            )}
            {/* The whole fight, in words. Polite and atomic: a beat replaces the
                last one rather than queuing behind it, which is what keeps the
                readout with the battle instead of minutes behind it. */}
            <div style={SR_ONLY} role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
            {/* preserveDrawingBuffer rides the ?slowfx review flag: it lets the
                dev harness snapshot the WebGL canvas mid-beat (toDataURL reads
                blank without it). Off in normal play — it costs a buffer. */}
            {/* toneMappingExposure 1.12: the filmic curve at default exposure
                sat a hair flat next to the painted arenas — a slight push
                deepens the blacks and lets the VFX (toneMapped:false) pop
                against them without touching any material. */}
            <div className="showdown-scene-viewport" style={{
                position: 'absolute', top: 0, left: 0, right: 0, bottom: 'var(--showdown-command-height, 0px)',
                ...((pactOrders || recordedReplay) && { background: 'url("' + (place || STAGES[stage]).bg + '") center / cover' }),
            }}>
            {webGlAvailable && <Canvas
                // Keep the stage painting behind the VS card while WebGL warms up.
                style={recordedReplay && intro ? { opacity: 0 } : undefined}
                frameloop={battleFrameloop}
                resize={{ debounce: 0 }}
                key={renderQuality.id}
                onCreated={({ gl }) => { gl.debug.checkShaderErrors = import.meta.env.DEV; }}
                shadows={renderQuality.modelShadows ? "percentage" : false}
                dpr={renderer === "software" && qualityId === "low" ? softwareBattleDpr(window.innerWidth, window.innerHeight) : renderQuality.dpr}
                gl={{ antialias: renderQuality.id !== 'low', preserveDrawingBuffer: fxStretch > 1 || captureFlag, toneMappingExposure: 1.12 }}
                camera={{ fov: 48, position: [...WIDE_POS], near: 0.1, far: 80 }}
            >
                <RendererRetirement />
                <StageEnvironment stage={stage} place={place} beatRef={beatRef} fxRef={fxRef} quality={renderQuality} reduced={reducedMotion} />
                <CameraDirector hud={takeoverRef} winners={winners} customPlace={!!place} slots={slots} headerHeight={headerHeight} beatRef={beatRef} fxRef={fxRef} posRef={posRef} lineup={lineup} reduced={reducedMotion} wildBinding={wildBinding}
                    recordedReplay={recordedReplay} journey={ranks} orderLens={framingOrders ? orderLens : undefined}
                    framedCommands={hasExternalControls || (phase === 'command' && !journeyEntrance && !spectator)} />
                {wildBinding && <WildBindingArenaFx
                    cinematic={wildBinding}
                    player={arrangement?.get(wildBinding.playerId) ?? [0, FLOOR_Y, PLAYER_Z]}
                    enemy={arrangement?.get(wildBinding.enemyId) ?? [0, FLOOR_Y, ENEMY_Z]}
                    reduced={reducedMotion}
                />}
                {!reducedMotion && <PetSwitchSealFx beatRef={beatRef} reducedMotion={reducedMotion} dynamicLight={renderQuality.dynamicPetLight} />}
                <BeatDrivenVfx beatRef={beatRef} posRef={posRef} radii={fighterRadii} signatures={fighterSignatures} reducedMotion={reducedMotion} quality={renderQuality} />
                <SuperPillar drive={pillarDrive} />
                <ShowdownVfxLayer spawns={vfx} />
                <ShowdownSetPieceLayer spawns={setPieces} quality={renderQuality} />
                {/* The arena remembers: persistent strike scars, the element
                    residue after each signature, and the CLIMATE the last
                    signature left holding the field. */}
                <ScarLayer scars={scars} />
                {residues.map((r) => <ResidueFx key={r.key} spawn={r} particleBudget={renderQuality.setPieceParticles} />)}
                <ClimateLayer element={climateElement} reduced={reducedMotion} warmElements={[...slots.values()].map(info => info.view.element)} />
                <CastLightFx beatRef={beatRef} posRef={posRef} reduced={reducedMotion} />
                <KindAccentFx spawns={kindFx} layers={renderQuality.translucentLayers} />
                {streakFx.map((s) => <StreakBurstFx key={s.key} spawn={s} budget={renderQuality.impactSparks} />)}
                {debrisFx.map((d) => <DebrisFx key={d.key} spawn={d} budget={renderQuality.impactDebris} />)}
                {renderQuality.bloomIntensity > 0 && (renderQuality.id === "high" || petBloomEnabled()) && !reducedMotion && (
                    <ShowdownPostStack
                        lightSlots={renderQuality.dynamicPetLight ? lightSlots : 0}
                        beatRef={beatRef}
                        fxRef={fxRef}
                        bloomIntensity={renderQuality.bloomIntensity}
                        distortion={renderQuality.distortion}
                    />
                )}
                {[...slots.values()].filter((info) => !slippedAway || info.side === "player").map((info) => (
                    <ShowdownFighter
                        key={info.view.id}
                        info={info}
                        incoming={incoming.has(info.view.id)}
                        displayHp={display[info.view.id]?.hp ?? info.view.hp}
                        ko={display[info.view.id]?.ko ?? info.view.ko}
                        guarding={display[info.view.id]?.guarding ?? false}
                        statuses={display[info.view.id]?.statuses ?? []}
                        // Latches off the END EVENT, not the finished phase: the phase
                        // flips a frame AFTER the result panel mounts, so the winner
                        // used to stand in a plain idle for the whole victory beat.
                        victorious={(endOutcome ?? (phase === "finished" ? shownOutcome : null)) === (info.side === "player" ? "win" : "loss")}
                        pact={ranks}
                        introActive={intro}
                        journeyArrival={journeyArrival}
                        onArrival={waitingForTeam && missing(info.view) ? seeFighter : undefined}
                        onLanded={awaitingLanding && missing(info.view) ? seeFighter : undefined}
                        beatRef={beatRef}
                        fxRef={fxRef}
                        posRef={posRef}
                        radii={fighterRadii}
                        benchedRef={benchedRef}
                        restingTargetId={pairedShowdownOpponentId(
                            info.view.id,
                            info.side === "player" ? lineup.playerField : lineup.enemyField,
                            opposite(info.side === "player" ? lineup.enemyField : lineup.playerField),
                            info.side,
                        )}
                        popups={popups}
                        highlight={pactOrders && activeHover === info.view.id && isTargetable(info) ? "focused"
                            : commander?.id === info.view.id ? "commander"
                            : pendingMove && ((info.side === "enemy" && !targetingAllies) || (info.side === "player" && targetingAllies)) && !(display[info.view.id]?.ko) ? "targeted"
                            : "none"}
                        speed={speed}
                        wild={!!initialState.journeyWildPlace}
                        targetable={!wildBinding && isTargetable(info)}
                        quality={renderQuality}
                        reduced={reducedMotion}
                        wildBinding={wildBinding}
                        onPick={pickTarget}
                        onHover={setHoveredTarget}
                    />
                ))}
            </Canvas>}
            {spriteStage ? <Suspense fallback={null}>
                <JourneySpriteBattle stage={place || STAGES[stage]}
                    players={lineup.playerField.map(spriteActor)} rivals={slippedAway ? [] : lineup.enemyField.map(spriteActor)}
                    commander={commander?.id} hover={activeHover} reduced={reducedMotion}
                    action={action} hitAt={action ? beatDurationMs(action, speed, reducedMotion, slots.get(action.actorId)?.model?.visualId) * actionRhythm(action).contact : 0}
                    popups={popups} pick={pickTarget} aim={setHoveredTarget}/>
            </Suspense> : !webGlAvailable && (
                <div
                    data-testid="pet-showdown-render-fallback"
                    className="showdown-fallback"
                    role="status"
                    style={place ? { background: `linear-gradient(#10141c66, #10141cd9), url("${place.bg}") center / cover` } : undefined}
                >
                    <div aria-hidden="true">
                        {[stateView.player[0], stateView.enemy[0]].map((pet) => pet && panelArt[pet.id] ? (
                            <img key={pet.id} src={panelArt[pet.id]} alt="" />
                        ) : null)}
                    </div>
                    <p>3D arena unavailable. Battle controls and results are still available.</p>
                </div>
            )}

            </div>
            {/* FIELD WEATHER. Driven by the server's standing weather, so it is
                on exactly while the technique's window is, and reduced-motion
                drops it entirely (SceneAmbience animates continuously). */}
            {!reducedMotion && climateElement && ELEMENT_WEATHER[climateElement] && (
                <SceneAmbience
                    biome={ELEMENT_WEATHER[climateElement].biome}
                    weather={ELEMENT_WEATHER[climateElement].weather}
                    intensity={1.14}
                    distantLightning
                    hazeStyle="wisps"
                    className={phase === "playing" && auditedAction?.super && auditedAction.element !== climateElement
                        ? "showdown-sky receding" : "showdown-sky"}
                />
            )}

            {/* Full-frame ELEMENT flash on the signature detonation — the
                whole arena goes the move's color for a beat (the reference
                whiteout/orange-out), soft radial so the victim stays read. */}
            {flash !== 0 && (
                <div
                    key={flash}
                    className="showdown-flash element"
                    style={{ background: `radial-gradient(circle at 50% 45%, ${flashTint}28 0%, ${flashTint}19 48%, ${flashTint}00 100%)` }}
                />
            )}
            {/* The killing blow's impact frame: white core, manga radial
                lines bursting from the edges, the world briefly drained of
                color. Reduced-motion never mounts it. */}
            {koImpact !== 0 && <div key={koImpact} className="showdown-ko-impact" />}
            {vignette !== 0 && <div key={vignette} className="showdown-vignette" />}
            {finisher && (
                <div
                    key={finisher.key}
                    className="showdown-finisher"
                    style={{ "--finisher-tint": ELEMENT_TINT[finisher.element] ?? "#ffffff" } as React.CSSProperties}
                    aria-hidden="true"
                >
                    <span className="showdown-finisher-kicker">Finishing blow</span>
                    <strong>{finisher.move}</strong>
                    <span>{finisher.actor}</span>
                </div>
            )}

            {/* Opening VS card. */}
            {waitingForPair && <div className="showdown-arrival-landscape" aria-hidden="true"
                style={{backgroundImage: `url("${(place || STAGES[stage]).bg}")`}} />}
            {journeyEntrance && entrance && <section className="showdown-journey-entry pact-entrance" data-entrance aria-label="Opponent entrance">
                <EntranceFace entrance={entrance} />
                <div className="pact-entry-words" id={entryWords}>
                    <h2>{entrance.name}</h2>
                    {entrance.line && <p className="pact-entry-line">{entrance.line}</p>}
                    {entrance.calls.map((call, i) => <p key={i} className="pact-entry-call">{call}</p>)}
                </div>
                <button type="button" autoFocus aria-describedby={entryWords} onClick={() => setIntro(false)}>Give orders</button>
            </section>}
            {journeyEntrance && !entrance && <section className="showdown-journey-entry" aria-label="Opponent entrance">
                <div><h2>{stateView.enemyTeamName}</h2>
                    <p>{stateView.enemy.filter(p=>!p.benched && !p.ko).map(p=>p.name).join(' & ')}</p></div>
                <button type="button" autoFocus onClick={()=>setIntro(false)}>Give orders</button>
            </section>}
            {intro && !journeyBattle && !entrance && (
                <div className="showdown-vs-intro">
                    <div className="showdown-vs-side mine">
                        {stateView.player.map((p) => !(partyFight && p.benched) && panelArt[p.id] && <img key={p.id} src={panelArt[p.id]} alt={p.name} />)}
                        <span>Your team</span>
                    </div>
                    <div className="showdown-vs-burst">VS</div>
                    <div className="showdown-vs-side theirs">
                        {stateView.enemy.map((p) => panelArt[p.id] && <img key={p.id} src={panelArt[p.id]} alt={p.name} />)}
                        <span>{stateView.enemyTeamName}</span>
                    </div>
                </div>
            )}

            {/* ── HUD ── */}
            <div className="showdown-hud" data-replay={recordedReplay || undefined} hidden={journeyEntrance}>
                <div className="showdown-topbar" inert={Boolean(panel)}>
                    <TeamPanel
                        side="enemy"
                        pets={enemyPanel}
                        guardId={phase==='command' ? stateView.journeyGuardId : undefined}
                        display={display}
                        targeting={!!pendingMove && !targetingAllies}
                        onPickTarget={pickTarget}
                        hintElement={matchupElement}
                        art={panelArt}
                        benchedIds={enemyBenchedIds}
                        hoveredId={activeHover}
                    />
                    <div className="showdown-topbar-right">
                        {(webGlAvailable || (!pactOrders && !sprites)) && <PetGraphicsQualityControl value={qualityId} onChange={changeGraphicsQuality} compact />}
                        {/* stateView.round reconciles at playback end, so the round
                            IN PROGRESS (command or playing) is always round + 1. */}
                        {(!pactOrders || phase !== "command") &&
                            <div className="showdown-round">R{stateView.finished ? stateView.round : stateView.round + 1}/{stateView.turnCap}</div>}
                        {standingWeather && (
                            <div className="showdown-weather"
                                style={{ "--weather-tint": ELEMENT_TINT[standingWeather.element] } as React.CSSProperties}
                                role="status">
                                <span className="showdown-weather-heading">
                                    <ShowdownIcon name={elementCrest(standingWeather.element)} size={14} />
                                    <strong>{standingWeather.element} field</strong>
                                    {standingWeather.roundsLeft <= stateView.turnCap && <span> · {standingWeather.roundsLeft}R</span>}
                                </span>
                                <span className="showdown-weather-effect">
                                    {stateView.weather?.effect ?? <>{standingWeather.element} +{Math.round((SHOWDOWN_WEATHER_BOOST - 1) * 100)}%
                                    {weatherCounter && <> · {weatherCounter} −{Math.round((1 - SHOWDOWN_WEATHER_DAMPEN) * 100)}%</>}</>}
                                </span>
                            </div>
                        )}
                        {(hostTurnDeadline ?? stateView.turnDeadline) !== undefined && phase === "command" && !spectator && (
                            <TurnTimer deadline={(hostTurnDeadline ?? stateView.turnDeadline)!} onLapse={() => { void submitRound(draft); }} />
                        )}
                        <div className="showdown-vs" title={stateView.enemyTeamName}>{eventLabel ?? stateView.enemyTeamName}</div>
                        <button
                            type="button"
                            className={`showdown-chip icon ${fast ? "on" : ""}`}
                            aria-label={fast ? "Fast playback" : "Normal playback"}
                            title={fast ? "Use normal playback" : "Use fast playback"}
                            onClick={() => setFast((f) => !f)}
                        >
                            <ShowdownIcon name="fast" size={15} title={fast ? "Fast playback" : "Normal playback"} />
                        </button>
                        {!battleDecided && !expired && (recordedReplay ? (
                            <button type="button" className="showdown-chip icon" aria-label="Leave replay"
                                title={`Leave replay · ${exitLabel}`} onClick={onExit}>
                                <ShowdownIcon name="caret-back" size={16} title="Leave replay" />
                            </button>
                        ) : (
                            <button type="button" className="showdown-chip danger icon" aria-label={exitCopy.label} onClick={() => setConfirmForfeit(true)}>
                                <ShowdownIcon name="flag" size={15} title={exitCopy.chip} />
                            </button>
                        ))}
                    </div>
                </div>

                {banner && panel !== "result" && <div key={banner.key} className={`showdown-banner ${banner.cls}`}>{banner.text}</div>}


                {!hidePlayerHud && !(phase === 'command' && (commander || replacing) && !spectator && !hasExternalControls) && <div className="showdown-playerbar">
                    <TeamPanel
                        side="player"
                        pets={playerPlates}
                        threats={phase==='command' ? stateView.journeyThreats : undefined}
                        display={display}
                        targeting={!!pendingMove && targetingAllies}
                        onPickTarget={pickTarget}
                        commanderId={commander?.id ?? null}
                        art={panelArt}
                        benchedIds={playerBenchedIds}
                        benchPicking={pickingSwitch}
                        onPickBench={(benchId) => {
                            if (!commander) return;
                            pushCommand({ kind: "switch", petId: commander.id, benchPetId: benchId });
                        }}
                        hoveredId={activeHover}
                    />
                </div>}

                <div className="showdown-bottombar" inert={Boolean(panel)}>
                    {stateView.commandFeedback?.length ? <div className="showdown-stalled" role="status"><div className="showdown-stalled-title">Order updated</div>{stateView.commandFeedback.map((message, index) => <p key={`${index}-${message}`} className="showdown-stalled-body">{message}</p>)}</div> : null}
                    {/* No pet can be given an order this round. Name the reason
                        and show it resolving — the failure this replaces was a
                        silent empty bar. The button is a manual escape hatch in
                        case the auto-resolve above is ever prevented from
                        firing; it must never be the ONLY way out. */}
                    {roundStalled && (
                        <div className="showdown-stalled" role="status" aria-live="polite">
                            <div className="showdown-stalled-title">No orders possible</div>
                            <div className="showdown-stalled-body">
                                Every pet still standing is winded or stunned. The round resolves itself.
                            </div>
                            <button type="button" className="showdown-chip" onClick={() => { void submitRound([]); }}>
                                Resolve round
                            </button>
                        </div>
                    )}
                    {/* The submit was refused. This stands in the command deck's
                        own slot — the failure is the loudest thing on screen,
                        and the orders it lists are the ones still held, so the
                        panel is also the receipt that nothing was lost. */}
                    {failedOrders && phase === "command" && (
                        <div className="showdown-stalled" role="alert">
                            <div className="showdown-stalled-title">{spectator ? "Playback paused" : "Orders not sent"}</div>
                            <div className="showdown-stalled-body">
                                {spectator ? <>This round could not be loaded. Retry playback when ready.</> : failedOrders.length > 0
                                    ? <>The server refused this round. Your {failedOrders.length === 1 ? "order is" : `${failedOrders.length} orders are`} still here. Send {failedOrders.length === 1 ? "it" : "them"} again.</>
                                    : <>This round could not be confirmed. Retry to check and resolve the same round.</>}
                            </div>
                            {failedOrders.length > 0 && (
                                <ul className="showdown-stalled-body" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                                    {failedOrders.map((command, i) => (
                                        <li key={`${command.petId}-${i}`}>{describeCommand(stateView, command)}</li>
                                    ))}
                                </ul>
                            )}
                            <div className="showdown-result-buttons">
                                <button type="button" className="showdown-cta" autoFocus onClick={() => { void submitRound(failedOrders); }}>
                                    {spectator ? "Retry playback" : "Send again"}
                                </button>
                                {failedOrders.length > 0 && (
                                    <button type="button" className="showdown-chip" onClick={reviseOrders}>
                                        Change the last order
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                    {panel !== 'forfeit' && externalControls}
                    {/* A companion fell. There is no way back from this choice, only
                        the reserves and the exit chip above. */}
                    {!panel && replacing && outgoing && !externalControls && (
                        <section className="pta-console pet-native-console" aria-label="Battle commands">
                            <div className="pta-orders">
                            <header className="pta-orders-heading">
                                <div><span className="pta-kicker">Round {stateView.round + 1} / {stateView.turnCap}</span></div>
                                <span className="pet-native-prompt"><b>{outgoing.name}</b> can&apos;t go on.</span>
                            </header>
                            <div className="pet-native-layout">
                            <aside className="pet-native-team" aria-label="Your squad resources">
                                <TeamPanel side="player" pets={playerPlates} display={display} targeting={false}
                                    art={panelArt} benchedIds={playerBenchedIds} hoveredId={activeHover} />
                            </aside>
                            <div className="pet-native-actions">
                                <TargetingPanel key="replace" title="Choose who goes in next." choices={targetChoices} />
                            </div>
                            </div>
                            </div>
                        </section>
                    )}
                    {!panel && phase === "command" && commander && !failedOrders && !externalControls && (
                        <section className={`pta-console pet-native-console${stateView.coverRules ? " pet-cover-orders" : ""}`} aria-label="Battle commands">
                            <div className="pta-orders">
                            <header className="pta-orders-heading">
                                {pactOrders ? <>
                                    <div><span className="pta-kicker">Round {stateView.round + 1} / {stateView.turnCap}</span></div>
                                    <span className="pet-native-prompt"><b>{commander.name}</b>
                                        {pendingMoveView ? ' · ' + (pendingMoveView.name.startsWith(commander.name + ' ')
                                            ? pendingMoveView.name.slice(commander.name.length + 1) : pendingMoveView.name)
                                            : pickingSwitch ? ' · Switch' : ' · Choose an order'}
                                    </span>
                                </> : <>
                                    <div><span className="pta-kicker">Pet Arena · Round {stateView.round + 1}</span><strong>Plan your next play</strong></div>
                                    <span className="pet-native-prompt">{incomingCover ? "Covered · ½ first hit" : "Choose an order for"} <b>{commander.name}</b></span>
                                    {stateView.coverRules && undoOrder}
                                </>}
                            </header>
                            <div className="pet-native-layout">
                            <aside className="pet-native-team" aria-label="Your squad resources">
                                <TeamPanel side="player" pets={playerPlates} display={display}
                                    threats={stateView.journeyThreats}
                                    targeting={!!pendingMove && targetingAllies} onPickTarget={pickTarget}
                                    commanderId={commander.id} art={panelArt} benchedIds={playerBenchedIds}
                                    hoveredId={activeHover} />
                                {commander.attack != null && <details className="pet-native-stat-details">
                                    <summary>
                                        {winPreview?.(commander.id, false)}
                                        {pactOrders ? 'Battle stats' : 'Sealed combat stats'}
                                    </summary>
                                    <p>Physical ATK {commander.attack} · DEF {commander.defense}<br />Special ATK {commander.spAttack} · DEF {commander.spDefense}<br />Speed {commander.speed} · Stamina {commander.maxStamina}</p>
                                    <p>Special channels follow this companion&apos;s role. Current battle effects may change action order.</p>
                                </details>}
                            </aside>
                            <div className="pet-native-actions">
                            {/* The target plates and the arena both accept a selection. */}
                            {(pendingMove || pickingSwitch) ? (
                                <TargetingPanel
                                    title={pickingSwitch ? "Send in…" : targetingAllies ? "Choose an ally" : "Choose a target"}
                                    choices={pactOrders ? targetChoices : undefined}
                                    sub={pactOrders ? undefined : `${commander.name} · ${pickingSwitch ? "Switch" : pendingMoveView?.name ?? "Technique"}`}
                                    onBack={() => {
                                        if (pickingSwitch) { setPickingSwitch(false); return; }
                                        setPendingMove(null);
                                    }}
                                />
                            ) : (
                                <ActionMenu
                                    key={commander.id}
                                    rows={menuRows}
                                    focus={focusIndex}
                                    onFocusRow={setFocusRow}
                                    onSelect={runMenuAction}
                                />
                            )}
                                {!pactOrders && targetChoices}
                            </div>
                            <div className="showdown-bottombar-right pet-native-detail">
                                {!stateView.coverRules && undoOrder}
                                <MoveInspector spec={inspectorSpec} targetName={hoveredName} />
                            </div>
                            </div>
                            <footer className="pet-native-review"><b>{draft.length}/{promptable.length} orders chosen</b><span>The final choice sends this round. Earlier orders can be undone.</span>
                                <details><summary>Battle rules</summary>{stateView.coverRules && <p>Cover gives your partner half damage on the first direct hit. It ends when you fall or the round ends. Area damage to the second target passes through.</p>}<p>Guard reduces direct-hit damage. Rest restores stamina and uses your action. Switching changes who receives the next attacks.</p>
                                    {stateView.rulesetVersion === 'progression-v3' ? <p>Earned abilities are sealed on entry. Healing and shielding have reuse windows. Mark, Empower or favorable weather prepare stronger signatures; level 75 mastery rewards preparation. Guard, shields and switching offer counterplay.</p> : stateView.damageRules === 'response-v2' && <p>Unprepared signatures approach 60% of maximum HP. Empower, Mark or a favorable field raises that limit to 75%. Guard and shields reduce the hit further; wounded pets can still be finished.</p>}
                                </details>
                            </footer>
                            </div>
                        </section>
                    )}
                </div>

                {panel === "result" && (
                    <div className="showdown-result" role="dialog" aria-modal="true" aria-label={slippedAway ? "It slipped away" : outcome ? resultTitle?.(outcome) ?? (outcome === "win" ? "Victory" : "Defeat") : "Encounter ended"}>
                        <div className={`showdown-result-title ${slippedAway ? "" : outcome === "win" ? "win" : "loss"}`}>
                            {slippedAway ? "It slipped away" : outcome ? resultTitle?.(outcome) ?? (outcome === "win" ? "VICTORY" : "DEFEAT") : "ENCOUNTER ENDED"}
                        </div>
                        {outcome === "win" && (settlement?.reward ?? 0) > 0 && (
                            <div className="showdown-result-reward">+{settlement?.reward} ryo</div>
                        )}
                        {slippedAway && (
                            <p className="showdown-result-note">{slippedAnimalName(stateView)} was still standing after round {stateView.turnCap}, so it got away and nobody won.</p>
                        )}
                        {entrance && shownOutcome && <EntranceFace entrance={entrance} />}
                        {closingLine && (
                            <p className="showdown-result-note">{closingLine}</p>
                        )}
                        {outcome === "win" && victoryDetail}
                        {/* Say it outright. A win that pays nothing and SAYS
                            nothing reads as a bug or a robbery — the player
                            cannot tell "this mode is practice" apart from "the
                            payout failed", and the honest label is also what
                            stops them grinding a mode that will never pay. */}
                        {settlement?.practice && (
                            <div className="showdown-result-practice">
                                Practice match: no ryo, and no daily wins spent.
                            </div>
                        )}
                        {/* Squad recap — who actually carried the fight. */}
                        {recap.length > 0 && (
                            <div className="showdown-recap">
                                {recap.map((r) => (
                                    <div key={r.pet.id} className={`showdown-recap-row ${r.mvp ? "mvp" : ""}`}>
                                        {panelArt[r.pet.id] && <img src={panelArt[r.pet.id]} alt="" />}
                                        <span className="showdown-recap-name">
                                            {r.mvp && <b className="showdown-recap-mvp" title="Most damage dealt"><ShowdownIcon name="mvp" size={13} /></b>}{r.pet.name}
                                        </span>
                                        <span className="showdown-recap-stat"><ShowdownIcon name="strike" size={12} />{r.dmg}</span>
                                        {r.kos > 0 && <span className="showdown-recap-stat"><ShowdownIcon name="ko-stamp" size={12} />{r.kos}</span>}
                                        {r.supers > 0 && <span className="showdown-recap-stat"><ShowdownIcon name="signature" size={12} />{r.supers}</span>}
                                        {partyFight && r.pet.ko && <span className="showdown-recap-stat">Knocked out</span>}
                                    </div>
                                ))}
                            </div>
                        )}
                        {typeof settlement?.dailyPetWins === "number" && (
                            <div className="showdown-result-daily">
                                Daily arena wins {settlement.dailyPetWins}/100
                            </div>
                        )}
                        {outcome === "win" && settlement?.capped && (
                            <div className="showdown-result-reward capped">Daily arena reward cap reached</div>
                        )}
                        <div className="showdown-result-buttons">
                            {!hideRematch && <button type="button" className="showdown-cta" autoFocus onClick={onRematch}>{spectator ? "Watch again" : "Battle again"}</button>}
                            <button type="button" className="showdown-chip" autoFocus={hideRematch} onClick={onExit}>{exitLabel}</button>
                        </div>
                    </div>
                )}

                {panel === "expired" && (
                    <div className="showdown-result" role="dialog" aria-modal="true" aria-label="This Showdown expired">
                        <div className="showdown-result-title loss">This Showdown expired</div>
                        <div className="showdown-result-reward capped">The session timed out on the server. No result was recorded.</div>
                        <div className="showdown-result-buttons">
                            <button type="button" className="showdown-cta" autoFocus onClick={onExit}>Back to the lobby</button>
                        </div>
                    </div>
                )}

                {panel === "forfeit" && (
                    <div className="showdown-result" role="alertdialog" aria-modal="true" aria-label={exitCopy.title} tabIndex={-1}>
                        <div className="showdown-result-title loss">{exitCopy.title}</div>
                        {forfeitStatus?.error && <p role="alert">{forfeitStatus.error}</p>}
                        {/* The safe answer takes the focus: this prompt sits over
                            a live fight, and the destructive one is the reason
                            Escape closes the prompt instead of answering it. */}
                        <div className="showdown-result-buttons">
                            <button type="button" className="showdown-cta danger" disabled={forfeitStatus?.pending} onClick={concede}>{forfeitStatus?.pending ? exitCopy.pending : exitCopy.confirm}</button>
                            <button type="button" className="showdown-cta" disabled={forfeitStatus?.pending} autoFocus onClick={() => setConfirmForfeit(false)}>{exitCopy.cancel}</button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );

    return createPortal(overlay, document.body);
}

// ─── Small pure helpers ──────────────────────────────────────────────────────

/** Squad recap rows, best damage first, MVP crowned. Pure — the caller passes
 *  the tally in, so this never reads a ref during render. */
function buildRecap(
    companions: readonly ShowdownPetView[],
    tally: Map<string, { dmg: number; kos: number; supers: number }>,
): { pet: ShowdownPetView; dmg: number; kos: number; supers: number; mvp: boolean }[] {
    const rows = companions
        .map((pet) => ({ pet, ...(tally.get(pet.id) ?? { dmg: 0, kos: 0, supers: 0 }), mvp: false }))
        .sort((a, b) => b.dmg - a.dmg);
    if (rows.length && rows[0].dmg > 0) rows[0].mvp = true;
    return rows;
}

function buildDisplay(state: ShowdownStateView): Record<string, DisplayEntry> {
    const out: Record<string, DisplayEntry> = {};
    for (const pet of [...state.player, ...state.enemy]) {
        out[pet.id] = { hp: pet.hp, stamina: pet.stamina, meter: pet.meter, ko: pet.ko, guarding: pet.guarding, statuses: pet.statuses };
    }
    return out;
}

function applyToDisplay(
    set: React.Dispatch<React.SetStateAction<Record<string, DisplayEntry>>>,
    petId: string,
    fn: (d: DisplayEntry) => DisplayEntry,
): void {
    set((all) => (all[petId] ? { ...all, [petId]: fn(all[petId]) } : all));
}

function nameOf(state: ShowdownStateView, petId: string): string {
    return [...state.player, ...state.enemy].find((p) => p.id === petId)?.name ?? "The pet";
}

/** The animal that left at the turn cap, for the ending. */
function slippedAnimalName(state: ShowdownStateView): string {
    return (state.enemy.find((p) => !p.ko && !p.benched) ?? state.enemy[0])?.name ?? "The animal";
}

function petViewOf(state: ShowdownStateView, petId: string): ShowdownPetView | undefined {
    return [...state.player, ...state.enemy].find((p) => p.id === petId);
}

/** One beat in plain speech, for the live region. Same figures the popups and
 *  banners paint — nothing here is computed, it is all read off the event. */
/** One drafted order in words. Used where the orders have to be shown back to
 *  the player as proof they were kept. */
function describeCommand(state: ShowdownStateView, command: ShowdownCommand): string {
    const actor = nameOf(state, command.petId);
    switch (command.kind) {
        case "guard":
            return command.coverId ? `${actor} — Cover ${nameOf(state, command.coverId)}` : `${actor} — Guard`;
        case "rest":
            return `${actor} — Catch Breath`;
        case "switch":
            if (petViewOf(state, command.petId)?.ko) return `${nameOf(state, command.benchPetId)} goes in for ${actor}`;
            return `${actor} — switch to ${nameOf(state, command.benchPetId)}`;
        case "super": {
            const signature = petViewOf(state, command.petId)?.moves.find((m) => m.signature);
            return `${actor} — ${signature?.name ?? "signature"} → ${nameOf(state, command.targetId)}`;
        }
        case "move": {
            const move = petViewOf(state, command.petId)?.moves[command.moveIndex];
            const target = command.targetId === command.petId ? "itself" : nameOf(state, command.targetId);
            return `${actor} — ${move?.name ?? "attack"} → ${target}`;
        }
    }
}

function stateMaxHp(state: ShowdownStateView, petId: string): number {
    return [...state.player, ...state.enemy].find((p) => p.id === petId)?.maxHp ?? 9999;
}
