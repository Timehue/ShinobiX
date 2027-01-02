/*
 * Beastbound Warfront — the Rite.
 *
 * FOUR PETS PER BAND, all active, best of three formation clashes. You assign
 * ten open cells on your half; every pet can use every cell. Combat is resolved
 * on a deterministic grid with hard occupancy, cover and line of sight.
 *
 * Kills are the scoreboard: pets standing decides the clash, clashes decide the
 * match. That is the one thing the two lane-war versions never were, and the
 * reason they were boring to watch — `wfVerdictScore` counted only towers, so
 * every takedown on screen was worth zero.
 *
 * Rendering rules inherited from the post-mortem:
 *   - React NEVER re-renders per tick. The playback clock is a ref; the HUD
 *     mutates DOM directly from one rAF loop; the 3D stage reads the same ref
 *     inside useFrame. The old mode re-rendered a 1,100-line component 30x a
 *     second and it cost frame pacing.
 *   - Playback speed EASES. The old director snapped world speed by 2.3x on
 *     every kill with no easing, which reads as a bug rather than a flourish.
 */
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type CSSProperties,
    type PointerEvent as ReactPointerEvent,
    type ReactNode,
    type TransitionEvent as ReactTransitionEvent,
} from "react";
import { createPortal } from "react-dom";
import { containDialogTab } from "../lib/useOverlayFocus";
import { useBodyScrollLock } from "../lib/useBodyScrollLock";
import { useFullScaleViewport } from "../lib/mobile-ui-scale";
import type { Pet } from "../types/pet";
import type { ArenaSlot } from "../lib/pet-arena-sim";
import { DUEL_TPS } from "../lib/pet-duel-sim";
import {
    RITE_BAND_SIZE,
    RITE_CLASHES_TO_WIN,
    RITE_SCOUTED_JOBS,
    WARFRONT_DEFAULT_DEPLOYMENT,
    WARFRONT_DEPLOYMENT_NODES,
    aiRitePlan,
    riteBandProblem,
    tryMoveRitePet,
    type RiteClash,
    type RiteCombatant,
    type RitePlan,
    type RiteResult,
} from "../lib/pet-warfront-rite";
import { petWarfrontPortraitSources } from "../lib/pet-battle-anim";
import { petScenicPortraitImage } from "../lib/pet-scenic-portrait";
import { PET_VISUAL_QUALITY_PRESETS, petVisualQuality } from "../lib/pet-visual-quality";
import { playPetSfx } from "../lib/pet-sfx";
import { playGameSfx } from "../lib/game-audio";
import { petCombatModel } from "../lib/pet-3d-models";
import { petArenaStyle } from "../lib/pet-arena-style";
import { primeArenaSounds } from "../lib/pet-combat-sounds";
import { getAudioVolume, isAudioMuted, setAudioMuted, startBattleMusic, stopBattleMusic, subscribeAudioMute } from "../lib/pet-music";
import { buildWarfrontAudioPlan } from "../lib/pet-warfront-spectacle";
import { warfrontTeamwork } from "../lib/pet-warfront-teamwork";
import {
    advanceRitePlaybackTick,
    boundedRitePlaybackDelta,
    startRitePlaybackPulses,
} from "../lib/pet-rite-playback";
import { createActorPoseSample, RITE_HEALTH_COLOR, RITE_REVEAL_FIGHTER_COUNT, riteTacticalReport, sampleActorInto } from "../lib/pet-warfront-rite-presentation";
import { PetWarfrontRiteStage, preloadRitePetModels, type StageFighter } from "./PetWarfrontRiteStage";
import { withPetSceneRecall, usePetRecallController, usePetSceneIsRecalling } from './PetSceneRecall';
import { PET_KO_HOLD_SECONDS } from '../lib/pet-summon-presentation';
import { resolveRite } from "../lib/pet-rite-worker-client";
import {
    automaticRiteReformChoice,
    finishAutomaticRite,
    lockRiteReform,
    riteHeldFormation,
    type RiteFormationChoice,
} from "../lib/pet-rite-continuity";
import "../styles/pet-warfront-rite.css";
import "../styles/pet-battle-theme.css";

const ELEMENT_COLOR: Readonly<Record<string, string>> = {
    Fire: "#ff7a45", Water: "#4cc2ff", Wind: "#6ff0c8",
    Lightning: "#ffe066", Earth: "#d9a566", None: "#c9d6de",
};
const elColor = (element: string | null | undefined) => ELEMENT_COLOR[String(element ?? "None")] ?? ELEMENT_COLOR.None;

/** The handoff between clashes, beat by beat. A budget, not a guideline: three
 *  slack transitions turn a 2.5-minute match into loading screens. */
const FORMATION_HOLD_MS = 1350;
const INTERLUDE_MS = 4200;

type Phase = "deploy" | "clash" | "interlude" | "result";

/** The line a band takes when nobody chose one — roster order. */
const defaultRitePlan = (): RitePlan => ({
    formation: Array.from({ length: RITE_BAND_SIZE }, (_, i) => i),
    deployment: [...WARFRONT_DEFAULT_DEPLOYMENT],
    reformAfterClash: null,
    reform: null,
    reformDeployment: null,
    reforms: [],
});

export type PetWarfrontRiteProps = {
    blue: ArenaSlot[];
    red: ArenaSlot[];
    seed: number;
    sharedImages?: Record<string, string>;
    onResult?: (result: RiteResult, plan: RitePlan) => void;
    onExit: () => void;
    resultSupplement?: ReactNode;
    resultActionsLocked?: boolean;
    settlementPending?: boolean;
    settlementDetail?: string;
    onRetrySettlement?: () => void;
    /**
     * SHARED REPLAY (co-op). Every client must render the identical match, so a
     * spectator takes no decisions at all: no deployment panel, no re-form, and
     * no settlement. The Rite becomes a pure function of {blue, red, seed} —
     * the same determinism contract the retired co-op renderer relied on.
     */
    spectator?: boolean;
    /** Ranked replays use both server-sealed plans without making new decisions. */
    sealedReplay?: { bluePlan: RitePlan; redPlan: RitePlan };
    /**
     * DEV-HARNESS SCRUB ONLY. Multiplies playback speed so a QA run does not have
     * to sit through a real clash; the simulation is already resolved, so this
     * changes nothing about the outcome. Live callers omit it.
     */
    playbackRate?: number;
};

// ── Small presentational pieces ─────────────────────────────────────────────

function PetPortrait({ pet, sharedImages, size = 56, placementArt = false }: {
    pet: Pet;
    sharedImages: Record<string, string>;
    size?: number;
    placementArt?: boolean;
}) {
    const sources = useMemo(
        // Saved/custom portraits can outlive their upload; retain a reviewed
        // local idle pose as the next source before falling back to an initial.
        () => [...new Set([petScenicPortraitImage(pet, sharedImages), ...petWarfrontPortraitSources(pet, sharedImages, placementArt)].filter(Boolean))],
        [pet, placementArt, sharedImages],
    );
    const sourceKey = sources.join("\u0000");
    const [imageFailures, setImageFailures] = useState<{ sourceKey: string; sources: Set<string> } | null>(null);
    const failedSources = imageFailures?.sourceKey === sourceKey ? imageFailures.sources : EMPTY_FAILED_IMAGES;
    const visibleSource = sources.find((candidate) => !failedSources.has(candidate)) ?? "";
    const needsContrastRim = pet.element === "Wind" || pet.element === "Earth";
    return (
        <span
            className={`wfr-portrait${placementArt ? " is-placement-art" : ""}${needsContrastRim ? " has-neutral-rim" : ""}`}
            data-wfr-portrait-kind={visibleSource ? "image" : "fallback"}
            data-wfr-pet-id={pet.id}
            style={{ width: size, height: size, borderColor: `${elColor(pet.element)}88` }}
        >
            {visibleSource
                ? <img src={visibleSource} alt="" aria-hidden="true" draggable={false} loading={placementArt ? "eager" : "lazy"} decoding="async" onError={() => setImageFailures((current) => {
                    const failed = new Set(current?.sourceKey === sourceKey ? current.sources : []);
                    failed.add(visibleSource);
                    return { sourceKey, sources: failed };
                })} />
                : <span className="wfr-portrait-glyph" style={{ color: elColor(pet.element) }}>{pet.name.slice(0, 1)}</span>}
        </span>
    );
}

const EMPTY_FAILED_IMAGES: ReadonlySet<string> = new Set();

/** Health carried into a clash, drawn as a partial bar. A pet that returns at
 *  45% must LOOK like it returns at 45% before the fighting starts. */
function EntryPip({ hp }: { hp: number }) {
    const pct = Math.round(hp * 100);
    const tone = hp > 0.6 ? "#98b892" : hp > 0.3 ? "#dcb568" : "#c44c37";
    return (
        <span className="wfr-pip" title={`${pct}% health`}>
            <span className="wfr-pip-fill" style={{ width: `${Math.max(4, pct)}%`, background: tone }} />
        </span>
    );
}

// ── Deploy ──────────────────────────────────────────────────────────────────

const DEPLOYMENT_DISPLAY_ORDER = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const deploymentLabel = (nodeId: number): string => {
    const node = WARFRONT_DEPLOYMENT_NODES[nodeId];
    if (!node) return "Unplaced";
    const file = node[1] <= -5 ? "North edge" : node[1] < -1 ? "North" : node[1] > 5 ? "South edge" : node[1] > 1 ? "South" : "Center";
    const depth = node[0] > 8 ? "rear" : "forward";
    return `${file} ${depth}`;
};

function PlacementBoard({ band, deployment, onChange, sharedImages, healthBySlot, inert }: {
    inert?: boolean;
    band: Pet[];
    deployment: number[];
    onChange: (next: number[]) => void;
    sharedImages: Record<string, string>;
    healthBySlot?: Map<number, number>;
}) {
    const [selectedSlot, setSelectedSlot] = useState(0);
    const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
    const [dragOverNode, setDragOverNode] = useState<number | null>(null);
    const [announcement, setAnnouncement] = useState("");
    const shellRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{
        pointerId: number;
        slot: number;
        startX: number;
        startY: number;
        lastX: number;
        lastY: number;
        active: boolean;
    } | null>(null);
    const suppressClickRef = useRef(false);
    const occupied = useMemo(
        () => new Map(deployment.map((node, slot) => [node, slot] as const)),
        [deployment],
    );
    const move = useCallback((slot: number, nodeId: number) => {
        if (occupied.has(nodeId)) return false;
        const next = tryMoveRitePet(deployment, slot, nodeId, band.length);
        if (!next) return false;
        onChange(next);
        setSelectedSlot(slot);
        setAnnouncement(`${band[slot]?.name ?? "Pet"} moved to ${deploymentLabel(nodeId)}.`);
        return true;
    }, [band, deployment, occupied, onChange]);
    const place = (nodeId: number) => {
        const otherSlot = occupied.get(nodeId);
        // Occupied cells select their owner; only a clearly open cell performs
        // a move. This keeps one tap equal to one pet move and prevents a second
        // pet being silently displaced.
        if (otherSlot !== undefined) { setSelectedSlot(otherSlot); return; }
        move(selectedSlot, nodeId);
    };
    const openNodeAt = useCallback((clientX: number, clientY: number): number | null => {
        const hit = document.elementFromPoint(clientX, clientY);
        const cell = hit?.closest<HTMLElement>("[data-wfr-node-id]");
        if (!cell || !shellRef.current?.contains(cell)) return null;
        const nodeId = Number(cell.dataset.wfrNodeId);
        return Number.isInteger(nodeId) && !occupied.has(nodeId) ? nodeId : null;
    }, [occupied]);
    const beginDrag = (event: ReactPointerEvent<HTMLButtonElement>, slot: number) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        setSelectedSlot(slot);
        dragRef.current = {
            pointerId: event.pointerId,
            slot,
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastY: event.clientY,
            active: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const updateDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
        if (!drag.active && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 8) {
            drag.active = true;
            setDraggingSlot(drag.slot);
        }
        if (!drag.active) return;
        event.preventDefault();
        setDragOverNode(openNodeAt(event.clientX, event.clientY));
    };
    const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (drag.active) {
            event.preventDefault();
            // Chromium reports (0, 0) for a synthetic touchEnd because that
            // event has no active touch point. The last touchMove is the true
            // drop coordinate for both device and release-harness gestures.
            const nodeId = openNodeAt(drag.lastX, drag.lastY);
            if (nodeId !== null) move(drag.slot, nodeId);
            suppressClickRef.current = true;
            window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        }
        dragRef.current = null;
        setDraggingSlot(null);
        setDragOverNode(null);
    };
    const cancelDrag = () => {
        const drag = dragRef.current;
        // Mobile Chromium may end a captured touch stream with pointercancel
        // (for example after a compositor handoff). If the last sampled point
        // is still a legal highlighted cell, honour the player's clear drop
        // instead of creating a touch-only dead zone.
        if (drag?.active) {
            const nodeId = openNodeAt(drag.lastX, drag.lastY);
            if (nodeId !== null) move(drag.slot, nodeId);
        }
        dragRef.current = null;
        setDraggingSlot(null);
        setDragOverNode(null);
    };

    return (
        <div
            ref={shellRef}
            inert={inert}
            className={`wfr-placement-shell${draggingSlot !== null ? " is-dragging" : ""}`}
            onPointerMove={updateDrag}
            onPointerUp={finishDrag}
            onPointerCancel={cancelDrag}
        >
            <div className="wfr-pet-picker" role="group" aria-label="Choose a pet to place">
                {band.map((pet, slot) => (
                    <button
                        key={pet.id}
                        type="button"
                        className={`${slot === selectedSlot ? "is-selected" : ""} ${slot === draggingSlot ? "is-dragging" : ""}`.trim() || undefined}
                        aria-pressed={slot === selectedSlot}
                        title={`Level ${pet.level ?? 1} · HP ${Math.round(pet.hp)} · ATK ${Math.round(pet.attack)} · DEF ${Math.round(pet.defense)} · SPD ${Math.round(pet.speed)}`}
                        data-wfr-drag-slot={slot}
                        draggable={false}
                        onPointerDown={(event) => beginDrag(event, slot)}
                        onClick={(event) => {
                            if (suppressClickRef.current) { event.preventDefault(); return; }
                            setSelectedSlot(slot);
                        }}
                    >
                        <PetPortrait pet={pet} sharedImages={sharedImages} size={42} placementArt />
                        <span><strong>{pet.name}</strong><small>Lv {pet.level ?? 1} · {deploymentLabel(deployment[slot])}</small></span>
                        {healthBySlot ? <EntryPip hp={healthBySlot.get(slot) ?? 0} /> : null}
                    </button>
                ))}
            </div>

            <div className="wfr-placement-board" role="group" aria-label="Your deployment grid">
                <div className="wfr-depth-labels" aria-hidden="true">
                    <span>Rear guard</span><span>Forward line</span>
                </div>
                <div className="wfr-placement-grid">
                    {DEPLOYMENT_DISPLAY_ORDER.map((nodeId) => {
                        const slot = occupied.get(nodeId);
                        const pet = slot === undefined ? null : band[slot];
                        const selected = slot === selectedSlot;
                        return (
                            <button
                                key={nodeId}
                                type="button"
                                className={`${pet ? "is-occupied" : ""} ${selected ? "is-selected" : ""} ${dragOverNode === nodeId ? "is-drag-over" : ""}`.trim()}
                                aria-label={pet
                                    ? `${deploymentLabel(nodeId)} occupied by ${pet.name}${selected ? ", selected" : ", tap to select"}`
                                    : `Place ${band[selectedSlot]?.name ?? "selected pet"} at ${deploymentLabel(nodeId)}`}
                                data-wfr-node-id={nodeId}
                                data-wfr-legal-drop={pet ? "false" : "true"}
                                draggable={false}
                                onPointerDown={pet && slot !== undefined ? (event) => beginDrag(event, slot) : undefined}
                                onClick={(event) => {
                                    if (suppressClickRef.current) { event.preventDefault(); return; }
                                    place(nodeId);
                                }}
                            >
                                {pet ? <PetPortrait pet={pet} sharedImages={sharedImages} size={38} placementArt /> : <span className="wfr-empty-node" />}
                            </button>
                        );
                    })}
                </div>
                <div className="wfr-route-labels" aria-hidden="true"><span>North edge</span><span>North</span><span>Center</span><span>South</span><span>South edge</span></div>
            </div>
            <output className="wfr-placement-status" aria-live="polite">{announcement}</output>
        </div>
    );
}

function DeployPanel({ band, enemyBand, enemyPlan, sharedImages, onBegin, onExit, preparing, preparationError }: {
    band: Pet[];
    enemyBand: Pet[];
    enemyPlan: RitePlan;
    sharedImages: Record<string, string>;
    onBegin: (plan: RitePlan) => void;
    onExit: () => void;
    preparing: boolean;
    preparationError: string | null;
}) {
    const [deployment, setDeployment] = useState<number[]>(() => [...WARFRONT_DEFAULT_DEPLOYMENT]);
    const [formation] = useState<number[]>(() => Array.from({ length: RITE_BAND_SIZE }, (_, index) => index));
    const landscape = useRiteMedia("(orientation: landscape) and (max-height: 560px)");
    const [landscapeInspectAcknowledged, setLandscapeInspectAcknowledged] = useState(false);
    const [landscapeDrawer, setLandscapeDrawer] = useState<"guide" | "scout" | null>(null);
    const problem = useMemo(() => riteBandProblem(band), [band]);
    const compact = landscape && landscapeInspectAcknowledged;
    const covered = compact && landscapeDrawer !== null;
    const toggleLandscapeDrawer = (drawer: "guide" | "scout") => {
        setLandscapeDrawer((current) => current === drawer ? null : drawer);
    };

    return (
        <div
            className={`wfr-deploy${landscapeInspectAcknowledged ? " is-landscape-compact" : ""}`}
            data-landscape-inspect-state={landscapeInspectAcknowledged ? "acknowledged" : "pending"}
            data-landscape-open-drawer={landscapeDrawer ?? "none"}
            onKeyDown={(event) => {
                if (!covered) return;
                containDialogTab(event);
                if (event.key === "Escape") {
                    event.currentTarget.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
                    setLandscapeDrawer(null);
                }
            }}
        >
            <button
                type="button"
                className="wfr-landscape-drawer-trigger is-guide"
                aria-label={`${landscapeDrawer === "guide" ? "Close" : "Open"} deployment guide`}
                aria-controls="wfr-deploy-guide"
                aria-expanded={landscapeDrawer === "guide"}
                onClick={() => toggleLandscapeDrawer("guide")}
            >
                <span aria-hidden="true">?</span>
                <span>Guide</span>
            </button>

            <div
                id="wfr-deploy-guide"
                className={`wfr-guide-drawer${landscapeDrawer === "guide" ? " is-open" : ""}`}
                aria-hidden={compact && landscapeDrawer !== "guide"}
                tabIndex={compact && landscapeDrawer === "guide" ? 0 : undefined}
            >
                <header className="wfr-deploy-head">
                    <p className="wfr-eyebrow">Beastbound Warfront</p>
                    <h2>Set your formation</h2>
                    <p className="wfr-deploy-copy">
                        <strong>Starting cells decide first contact.</strong> Stone islands block paths and shots. Sheltered terraces reduce ranged damage. Mist obscures fire. Place defenders forward, protect casters, or flank outside. First to {RITE_CLASHES_TO_WIN} clashes wins.
                    </p>
                </header>

                <ol className="wfr-onboarding" aria-label="Deployment steps">
                    <li><span>1</span><span><strong>Inspect matchup</strong><small>Read their two revealed starts.</small></span></li>
                    <li className="is-current"><span>2</span><span><strong>Drag or tap any pet</strong><small>Drop it on any glowing open cell.</small></span></li>
                    <li><span>3</span><span><strong>Lock formation</strong><small>The clash proves your read.</small></span></li>
                </ol>
            </div>

            <section
                id="wfr-deploy-scout"
                className={`wfr-scout${landscapeDrawer === "scout" ? " is-open" : ""}`}
                aria-label="Enemy revealed deployment"
                aria-hidden={compact && landscapeDrawer !== "scout"}
                tabIndex={compact && landscapeDrawer === "scout" ? 0 : undefined}
            >
                <h3>Inspect matchup <span>2 starts revealed</span></h3>
                <div className="wfr-scout-body">
                    {enemyPlan.formation.slice(0, RITE_SCOUTED_JOBS).map((slot) => {
                        const pet = enemyBand[slot];
                        if (!pet) return null;
                        return (
                            <span key={pet.id} className="wfr-scout-pet">
                                <PetPortrait pet={pet} sharedImages={sharedImages} size={42} placementArt />
                                <span className="wfr-scout-meta">
                                    <strong>{pet.name}</strong>
                                    <small className="wfr-scout-job">{deploymentLabel(enemyPlan.deployment?.[slot] ?? -1)}</small>
                                    <small className="wfr-el" style={{ color: elColor(pet.element) }}>{pet.element ?? "None"}</small>
                                </span>
                            </span>
                        );
                    })}
                </div>
                <p className="wfr-scout-note">Two enemy starting positions are shown. The other two are hidden until combat.</p>
                <button
                    type="button"
                    className="wfr-inspect-ack"
                    aria-label="Acknowledge matchup and position your band"
                    onClick={(event) => {
                        const panel = event.currentTarget.closest(".wfr-deploy");
                        setLandscapeInspectAcknowledged(true);
                        setLandscapeDrawer(null);
                        window.requestAnimationFrame(() => panel?.querySelector<HTMLButtonElement>(".wfr-pet-picker button")?.focus());
                    }}
                >
                    <span>Matchup read</span>
                    <strong>Position band</strong>
                </button>
            </section>

            <button
                type="button"
                className="wfr-landscape-drawer-trigger is-scout"
                aria-label={`${landscapeDrawer === "scout" ? "Close" : "Open"} matchup scout`}
                aria-controls="wfr-deploy-scout"
                aria-expanded={landscapeDrawer === "scout"}
                onClick={() => toggleLandscapeDrawer("scout")}
            >
                <span aria-hidden="true">◎</span>
                <span>Scout</span>
            </button>

            <PlacementBoard inert={covered} band={band} deployment={deployment} onChange={setDeployment} sharedImages={sharedImages} />

            {problem ? <p className="wfr-problem" role="alert">{problem}</p> : null}
            {preparationError ? <p className="wfr-problem" role="alert">{preparationError}</p> : null}

            <div className="wfr-deploy-actions" inert={covered}>
                <button type="button" className="wfr-btn-ghost" onClick={onExit}>Withdraw</button>
                <button
                    type="button"
                    className="wfr-btn-primary"
                    disabled={Boolean(problem) || preparing}
                    aria-busy={preparing}
                    onClick={() => onBegin({
                        formation,
                        deployment,
                        reformAfterClash: null,
                        reform: null,
                        reformDeployment: null,
                        reforms: [],
                    })}
                >
                    {preparing ? "Preparing battle…" : "Lock formation"}
                </button>
            </div>
        </div>
    );
}

// ── Live HUD ────────────────────────────────────────────────────────────────

// A muted game and a game with its volume at zero need different labels.
function soundLevel() {
    return isAudioMuted() ? null : getAudioVolume();
}

/**
 * Eight active health bars and the clock, driven by ONE rAF that writes straight to the
 * DOM. Putting these in React state would re-render the whole match tree 30+
 * times a second, which is the mistake that cost the lane war its frame pacing.
 */
function ClashHud({ active, clash, blueBand, redBand, clockRef, sharedImages, rounds, audioArmed, audioDispatches, onArmAudio }: {
    active: boolean;
    clash: RiteClash;
    blueBand: Pet[];
    redBand: Pet[];
    clockRef: { current: number };
    sharedImages: Record<string, string>;
    rounds: { blue: number; red: number };
    audioArmed: boolean;
    audioDispatches: { current: number };
    onArmAudio: () => void;
}) {
    const bars = useRef<Record<string, HTMLSpanElement | null>>({});
    const rosterRows = useRef<Record<string, HTMLLIElement | null>>({});
    const standing = useRef<HTMLSpanElement>(null);
    const clockOut = useRef<HTMLOutputElement>(null);
    const audioProbe = useRef<HTMLButtonElement>(null);
    const volume = useSyncExternalStore(subscribeAudioMute, soundLevel, () => null);
    const soundOn = audioArmed && volume !== null;
    const atZero = soundOn && volume === 0;
    const hud = useRef<HTMLDivElement>(null);
    const tacticBadge = useRef<HTMLElement>(null);
    const teamwork = useMemo(() => warfrontTeamwork(clash.result), [clash]);
    useLayoutEffect(() => {
        const element = hud.current;
        const root = element?.parentElement;
        if (!element || !root) return;
        const measure = () => root.style.setProperty("--wfr-hud-height", `${Math.ceil(element.getBoundingClientRect().height)}px`);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => { observer.disconnect(); root.style.removeProperty("--wfr-hud-height"); };
    }, []);
    const poseSlots = useMemo(() => Array.from({ length: 8 }, createActorPoseSample), []);

    useEffect(() => {
        let raf = 0;
        const snaps = clash.result.snapshots;
        const paint = () => {
            const t = Math.max(0, Math.min(snaps.length - 1, clockRef.current));
            const tactic = teamwork.find(cue => t >= cue.tick && t < cue.until);
            if (tacticBadge.current) {
                const text = tactic ? `${tactic.side === "player" ? "AZURE" : "CRIMSON"} · ${tactic.label}` : "FORMATION LIVE · 28s VERDICT";
                if (tacticBadge.current.textContent !== text) tacticBadge.current.textContent = text;
                tacticBadge.current.dataset.side = tactic?.side ?? "";
            }
            let poseIndex = 0;
            let blueStanding = 0;
            let redStanding = 0;
            for (const [team, side] of [["player", clash.blue], ["enemy", clash.red]] as const) {
                for (const combatant of side) {
                    const actor = sampleActorInto(clash.result, team, combatant.lane, t, poseSlots[poseIndex++]);
                    const frac = Math.max(0, actor.maxHp > 0 ? actor.hp / actor.maxHp : 0) * combatant.entryHp;
                    const alive = actor.hp > 0;
                    if (alive) {
                        if (team === "player") blueStanding++;
                        else redStanding++;
                    }
                    const row = rosterRows.current[`${team}-${combatant.lane}`];
                    if (row && row.dataset.fallen !== String(!alive)) row.dataset.fallen = String(!alive);
                    if (row) row.dataset.tactic = tactic?.allies.includes(`${team}-${combatant.lane}`) ? "ally"
                        : tactic?.target === `${team}-${combatant.lane}` ? "target" : "";
                    const bar = bars.current[`${team}-${combatant.lane}`];
                    if (bar) {
                        bar.style.width = `${(frac * 100).toFixed(1)}%`;
                        bar.style.background = frac > 0.5 ? "" : frac > 0.2 ? "#dcb568" : "#c44c37";
                    }
                }
            }
            if (standing.current) {
                const count = `${blueStanding} vs ${redStanding} standing`;
                if (standing.current.textContent !== count) standing.current.textContent = count;
            }
            // The playback clock, surfaced for tests. A frozen tick is the single
            // clearest symptom of the mode breaking, and it is otherwise
            // invisible because everything it drives is painted imperatively.
            if (clockOut.current) clockOut.current.dataset.tick = t.toFixed(2);
            if (audioProbe.current) audioProbe.current.dataset.riteAudioEvents = String(audioDispatches.current);
            if (active) raf = requestAnimationFrame(paint);
        };
        raf = requestAnimationFrame(paint);
        return () => cancelAnimationFrame(raf);
    }, [active, audioDispatches, clash, clockRef, poseSlots, teamwork]);

    const row = (side: RiteCombatant[], band: Pet[], team: "player" | "enemy", label: string) => (
        <ul className={`wfr-roster is-${team === "player" ? "blue" : "red"}`} aria-label={label}>
            {side.map((c) => {
                const pet = band[c.slot];
                if (!pet) return null;
                const position = deploymentLabel(c.node);
                return (
                    <li key={`${team}-${c.lane}`} ref={(node) => { rosterRows.current[`${team}-${c.lane}`] = node; }} data-actor-id={`${team}-${c.lane}`} data-fallen="false" aria-label={`${pet.name}, deployed ${position}`} title={`Deployed ${position}`}>
                        <PetPortrait pet={pet} sharedImages={sharedImages} size={34} />
                        <span className="wfr-roster-meta">
                            <strong>{pet.name}</strong>
                            <span className="wfr-bar">
                                <span
                                    ref={(node) => { bars.current[`${team}-${c.lane}`] = node; }}
                                    className={`wfr-bar-fill is-${team === "player" ? "blue" : "red"}`}
                                    style={{ width: `${c.entryHp * 100}%` }}
                                />
                            </span>
                        </span>
                        <span className="wfr-roster-ko" aria-hidden="true">KO</span>
                    </li>
                );
            })}
        </ul>
    );

    return (
        <div className="wfr-hud" ref={hud} inert={!active} aria-hidden={!active} data-testid="wfr-premium-hud" data-audio-armed={audioArmed ? "true" : "false"}>
            <output ref={clockOut} data-testid="wfr-clock" data-tick="0" hidden />
            {row(clash.blue, blueBand, "player", "Your band")}
            <div className="wfr-hud-center">
                <span className="wfr-duel-no">BEASTBOUND · CLASH {clash.index + 1}</span>
                <span className="wfr-rounds" role="group" aria-label="Clashes won">
                    <b>{rounds.blue}</b><i>—</i><b>{rounds.red}</b>
                </span>
                <span ref={standing} className="wfr-standing" aria-live="polite" aria-atomic="true">{clash.blue.length} vs {clash.red.length} standing</span>
                <span className="wfr-rule-state" role="group" aria-label="Formation combat rules">
                    <strong ref={tacticBadge} data-testid="wfr-teamwork">FORMATION LIVE · 28s VERDICT</strong>
                </span>
            </div>
            {row(clash.red, redBand, "enemy", "Their band")}
            <button
                ref={audioProbe}
                type="button"
                className="wfr-sound-gate"
                data-testid="wfr-audio-gate"
                data-rite-audio-events="0"
                data-rite-audio-overlap-cap="1"
                aria-pressed={soundOn}
                aria-label={atZero ? "Game sound at zero volume" : "Game sound"}
                title={atZero ? "Raise master volume in Settings" : soundOn ? "Mute game sound" : "Enable game sound"}
                onClick={() => {
                    if (soundOn) setAudioMuted(true);
                    else {
                        if (volume === null) setAudioMuted(false);
                        onArmAudio();
                    }
                }}
            >
                Game sound <span>{soundOn ? atZero ? "0%" : "On" : "Off"}</span>
            </button>
        </div>
    );
}

// ── Interlude ───────────────────────────────────────────────────────────────

function Interlude({ clash, blueBand, redBand, sharedImages }: {
    clash: RiteClash;
    blueBand: Pet[];
    redBand: Pet[];
    sharedImages: Record<string, string>;
}) {
    const fallen = [
        ...clash.blue.filter((c) => c.exitHp <= 0).map((c) => blueBand[c.slot]),
        ...clash.red.filter((c) => c.exitHp <= 0).map((c) => redBand[c.slot]),
    ].filter(Boolean);
    // Final-clash survivors and their exact exit health.
    const survivors = clash.blue
        .filter((c) => c.exitHp > 0)
        .map((c) => ({ pet: blueBand[c.slot], hp: c.exitHp }))
        .filter((entry) => Boolean(entry.pet));
    const won = clash.winner === "blue";
    const report = riteTacticalReport(clash);
    const firstKo = report.firstKo
        ? (report.firstKo.team === "player" ? blueBand : redBand)[report.firstKo.slot]
        : null;
    return (
        <div className="wfr-interlude">
            <div className="wfr-interlude-victor">
                <p className="wfr-eyebrow">Clash {clash.index + 1}</p>
                <h3 className={won ? "is-win" : clash.winner === "red" ? "is-loss" : undefined}>
                    {clash.winner === null ? "The formation holds" : won ? "Their formation broke" : "Your formation broke"}
                </h3>
                <p>{clash.blueStanding} standing · {clash.redStanding} of theirs</p>
                <div className="wfr-interlude-edge">
                    <span>Final result</span>
                    <strong>{won ? "Your band won the final clash" : clash.winner === "red" ? "Their band won the final clash" : "The final clash was drawn"}</strong>
                    <p>{firstKo ? `First KO: ${firstKo.name} at tick ${report.firstKo?.tick}` : "No knockout was recorded before the verdict."}</p>
                </div>
            </div>
            {fallen.length ? (
                <div className="wfr-interlude-ko">
                    <span className="wfr-next-label">Fallen in final clash</span>
                    <div className="wfr-next-pair">
                        {fallen.slice(0, 6).map((pet, i) => (
                            <span key={`${pet.id}-${i}`}><PetPortrait pet={pet} sharedImages={sharedImages} size={44} /></span>
                        ))}
                    </div>
                </div>
            ) : null}
            {survivors.length ? (
                <div className="wfr-interlude-next">
                    <span className="wfr-next-label">Your band · final health</span>
                    {survivors.map((entry) => (
                        <span key={entry.pet.id} className="wfr-survivor">
                            <PetPortrait pet={entry.pet} sharedImages={sharedImages} size={34} />
                            <EntryPip hp={entry.hp} />
                        </span>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

/** The evidence → re-form → explicit rematch decision after every non-terminal
 * clash. Facts come straight from the clash transcript and the panel makes no
 * forecast; the next authoritative clash is still the only outcome authority. */
function ReformPanel({ clash, band, enemyBand, formation, deployment, sharedImages, automatic = false, recorded = false, onCommit, preparing, preparationError }: {
    clash: RiteClash;
    band: Pet[];
    enemyBand: Pet[];
    formation: number[];
    deployment: number[];
    sharedImages: Record<string, string>;
    automatic?: boolean;
    recorded?: boolean;
    onCommit: (next: { formation: number[]; deployment: number[] }) => void;
    preparing: boolean;
    preparationError: string | null;
}) {
    const [next, setNext] = useState<number[]>(() => [...deployment]);
    const [reportAcknowledged, setReportAcknowledged] = useState(false);
    const [reportOpen, setReportOpen] = useState(true);
    // The report sits above the board only on narrow or short screens.
    const drawer = useRiteMedia("(max-width: 560px), (max-height: 560px)");
    const covered = drawer && reportOpen;
    const panelRef = useRef<HTMLDivElement>(null);
    const reportTriggerRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!automatic) panelRef.current?.focus();
    }, [automatic, drawer]);
    const changed = next.some((node, i) => node !== deployment[i]);
    const changes = band.flatMap((pet, slot) => next[slot] === deployment[slot] ? [] : [{
        pet,
        from: deploymentLabel(deployment[slot]),
        to: deploymentLabel(next[slot]),
    }]);
    const healthBySlot = useMemo(
        () => new Map(band.map((_, slot) => [slot, clash.blue.find((c) => c.slot === slot)?.exitHp ?? (slot === clash.blueReserveSlot ? 1 : 0)])),
        [band, clash.blue, clash.blueReserveSlot],
    );
    const report = useMemo(() => riteTacticalReport(clash), [clash]);
    const firstKoPet = report.firstKo
        ? (report.firstKo.team === "player" ? band : enemyBand)[report.firstKo.slot]
        : null;
    const threatPet = report.highestDamageThreat ? enemyBand[report.highestDamageThreat.slot] : null;
    const winnerLabel = report.winner === "player" ? "Your band" : report.winner === "enemy" ? "Their band" : "Draw";
    const reportId = `wfr-reform-report-${clash.index}`;
    const closeReport = () => {
        setReportAcknowledged(true);
        setReportOpen(false);
        window.requestAnimationFrame(() => reportTriggerRef.current?.focus());
    };

    return (
        <div
            ref={panelRef}
            className={`wfr-reform${reportAcknowledged ? " is-report-acknowledged" : ""}`}
            role={automatic ? "status" : "dialog"}
            aria-modal={automatic ? undefined : "true"}
            aria-label="Tactical report and re-form"
            data-mobile-report-state={reportAcknowledged ? (reportOpen ? "open" : "available") : "required"}
            tabIndex={-1}
            onKeyDown={(event) => {
                if (automatic) return;
                containDialogTab(event);
                if (event.key === "Escape") {
                    if (covered && reportAcknowledged) closeReport();
                    else if (changed) setNext([...deployment]);
                }
            }}
        >
            <section
                id={reportId}
                className={`wfr-reform-evidence${reportOpen ? " is-open" : ""}`}
                aria-label={`Clash ${clash.index + 1} tactical report`}
                tabIndex={covered && !automatic ? 0 : undefined}
                inert={drawer && !reportOpen}
                aria-hidden={drawer && !reportOpen}
            >
                <p className="wfr-eyebrow">Tactical report · Clash {clash.index + 1}</p>
                <h3>Read. Re-form. Rematch.</h3>
                <div className="wfr-report-facts" role="group" aria-label="Clash details">
                    <span><small>Winner</small><strong>{winnerLabel}</strong></span>
                    <span><small>First KO</small><strong>{firstKoPet?.name ?? "None"}</strong></span>
                    <span><small>Highest damage threat</small><strong>{threatPet ? `${threatPet.name} · ${Math.round(report.highestDamageThreat?.damage ?? 0)}` : "None"}</strong></span>
                </div>
                <section className="wfr-fought-formation" aria-label="Opponent formation just fought">
                    <span className="wfr-next-label">Opponent formation just fought</span>
                    <ul>
                        {report.opponentFormation.map((entry) => {
                            const pet = enemyBand[entry.slot];
                            return pet ? (
                                <li key={entry.petId}>
                                    <PetPortrait pet={pet} sharedImages={sharedImages} size={30} placementArt />
                                    <span><strong>{pet.name}</strong><small>{deploymentLabel(entry.node)}</small></span>
                                </li>
                            ) : null;
                        })}
                    </ul>
                </section>
                <p className="wfr-reform-copy">Move a pet to an open cell or keep your formation. Select an occupied cell to choose that pet.</p>
                <p className="wfr-no-prediction">No outcome prediction. Lock your formation to start the rematch.</p>
                {!automatic ? (
                    <button type="button" className="wfr-report-ack" aria-label="Report read, re-form band" onClick={closeReport}>
                        <span>Report read</span>
                        <strong>Re-form band</strong>
                    </button>
                ) : null}
            </section>
            {automatic ? (
                <div className="wfr-auto-reform">
                    {/* A seat that takes no decisions never waits on one: an
                        unpreparable re-form holds the line it just fought. */}
                    {preparationError
                        ? <p role="alert">RE-FORM UNAVAILABLE · holding the current formation…</p>
                        : <p>{recorded ? "MATCH REPLAY · revealing the next saved formation…" : "AUTO RE-FORM · locking a deterministic response from this public clash…"}</p>}
                </div>
            ) : (
                <>
                    <button
                        ref={reportTriggerRef}
                        type="button"
                        className="wfr-reform-drawer-trigger"
                        aria-label={`${reportOpen ? "Close" : "Open"} tactical report`}
                        aria-controls={reportId}
                        aria-expanded={reportOpen}
                        onClick={() => setReportOpen((current) => !current)}
                    >
                        <span aria-hidden="true">≡</span>
                        <span>Report</span>
                    </button>
                    <PlacementBoard
                        band={band}
                        deployment={next}
                        onChange={setNext}
                        sharedImages={sharedImages}
                        healthBySlot={healthBySlot}
                        inert={covered}
                    />
                    <div className="wfr-reform-footer" inert={covered}>
                        {preparationError ? <p className="wfr-problem" role="alert">This formation could not be prepared. Hold the line you just fought to continue the match, or change it and lock again.</p> : null}
                        <output className="wfr-formation-diff" aria-live="polite" tabIndex={drawer && changed ? 0 : undefined}>
                            <span>Changes vs previous formation</span>
                            {changes.length ? changes.map((entry) => <strong key={entry.pet.id}>{entry.pet.name}: {entry.from} → {entry.to}</strong>) : <strong>No changes. Holding the line.</strong>}
                        </output>
                        <div className="wfr-deploy-actions">
                            {/* Holding needs no new simulation, so it is the
                                way forward that cannot fail to prepare. */}
                            {preparationError
                                ? <button type="button" className="wfr-btn-ghost" disabled={preparing} onClick={() => onCommit({ formation: [...formation], deployment: [...deployment] })}>Hold formation</button>
                                : <button type="button" className="wfr-btn-ghost" disabled={!changed} onClick={() => setNext([...deployment])}>Reset changes</button>}
                            <button type="button" className="wfr-btn-primary" disabled={preparing} aria-busy={preparing} onClick={() => onCommit({ formation: [...formation], deployment: [...next] })}>
                                {preparing ? "Preparing rematch…" : "Lock & rematch"}
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

// ── Match ───────────────────────────────────────────────────────────────────

function useRiteMedia(query: string): boolean {
    const [matches, setMatches] = useState(
        () => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches),
    );
    useEffect(() => {
        if (typeof window === "undefined" || !window.matchMedia) return;
        const media = window.matchMedia(query);
        const sync = () => setMatches(media.matches);
        sync();
        media.addEventListener?.("change", sync);
        return () => media.removeEventListener?.("change", sync);
    }, [query]);
    return matches;
}

export const PetWarfrontRite = withPetSceneRecall(PetWarfrontRiteView, ['onExit']);
function PetWarfrontRiteView(props: PetWarfrontRiteProps) {
    useBodyScrollLock(true);
    // A pet fight keeps its full-size layout on phones; only menus shrink.
    useFullScaleViewport();
    // Escape the lobby's relative-positioned children and clipping ancestors.
    return typeof document === "undefined" ? null : createPortal(<WarfrontRiteMatch {...props} />, document.body);
}

function WarfrontRiteMatch({
    blue, red, seed, sharedImages = {}, onResult, onExit,
    resultSupplement, resultActionsLocked = false, settlementPending = false,
    settlementDetail, onRetrySettlement,
    spectator = false, sealedReplay, playbackRate = 0.78,
}: PetWarfrontRiteProps) {
    const recallScene = usePetRecallController();
    const recalling = usePetSceneIsRecalling();
    const blueBand = useMemo(() => blue.slice(0, RITE_BAND_SIZE).map((slot) => slot.pet), [blue]);
    const redBand = useMemo(() => red.slice(0, RITE_BAND_SIZE).map((slot) => slot.pet), [red]);
    const sealedRedPlan = sealedReplay?.redPlan;
    useEffect(() => {
        void preloadRitePetModels([...blueBand, ...redBand]).catch(() => undefined);
    }, [blueBand, redBand]);
    const quality = useMemo(() => {
        const requested = petVisualQuality();
        if (typeof window === "undefined") return requested;
        const compactTouch = window.innerWidth <= 720 && Boolean(window.matchMedia?.("(pointer: coarse)").matches);
        const params = new URLSearchParams(window.location.search);
        const explicitQaOverride = params.has("petQuality") && params.get("riteqa") === "1";
        // Six animated rigs plus postprocessing are a different workload from
        // a Coliseum duel. Phone Warfront defaults to the low scene profile even
        // if the global pet setting—or a shared desktop preview URL—says High.
        // Only the release harness's explicit riteqa=1 flag may override this.
        if (compactTouch && !explicitQaOverride && requested.id !== "low") return PET_VISUAL_QUALITY_PRESETS.low;
        return requested;
    }, []);
    const reducedMotion = useRiteMedia("(prefers-reduced-motion: reduce)");
    const effectivePlaybackRate = useMemo(() => {
        const requested = Math.max(0.1, Math.min(30, playbackRate));
        if (typeof window === "undefined") return Math.min(1, requested);
        // Production and normal visual previews never exceed real-time. The old
        // `ritespeed=3` share URL compressed dashes into apparent teleports and
        // made the VFX live for only a few frames. Fast scrub remains available
        // only to the explicit release-test harness.
        const qaScrub = new URLSearchParams(window.location.search).get("riteqa") === "1";
        return qaScrub ? requested : Math.min(1, requested);
    }, [playbackRate]);

    // Two enemy positions are public while the remaining placements stay sealed.
    const enemyPlan = useMemo(() => sealedReplay?.redPlan ?? aiRitePlan(redBand, seed), [redBand, seed, sealedReplay?.redPlan]);
    const automaticPlan = useMemo(() => sealedReplay?.bluePlan ?? aiRitePlan(blueBand, seed), [blueBand, seed, sealedReplay?.bluePlan]);

    // A spectator starts mid-match on the default deployment — there is no
    // deploy step to take, and both clients must derive the same one.
    const [phase, setPhase] = useState<Phase>(spectator ? "clash" : "deploy");
    const [result, setResult] = useState<RiteResult | null>(null);
    const [preparing, setPreparing] = useState(false);
    const [preparationError, setPreparationError] = useState<string | null>(null);
    const simulationRef = useRef<AbortController | null>(null);
    useEffect(() => () => { simulationRef.current?.abort(); }, []);
    // A replay viewer's jump to the verdict. Once taken, no interlude, lock or
    // in-flight simulation may move the match again.
    const skippedRef = useRef(false);
    const skipControllerRef = useRef<AbortController | null>(null);
    const [skipping, setSkipping] = useState(false);
    useEffect(() => () => { skipControllerRef.current?.abort(); }, []);
    const resolveFormation = useCallback(async (chosen: RitePlan): Promise<RiteResult | null> => {
        if (simulationRef.current) return null;
        const controller = new AbortController();
        simulationRef.current = controller;
        setPreparing(true);
        setPreparationError(null);
        try {
            const outcome = await resolveRite({ blue: blueBand, red: redBand, seed, bluePlan: chosen, redPlan: sealedRedPlan }, controller.signal);
            return controller.signal.aborted ? null : outcome;
        } catch (error) {
            if (!controller.signal.aborted) setPreparationError(error instanceof Error ? error.message : "Unable to prepare the battle. Please retry.");
            return null;
        } finally {
            if (simulationRef.current === controller) simulationRef.current = null;
            if (!controller.signal.aborted) setPreparing(false);
        }
    }, [blueBand, redBand, seed, sealedRedPlan]);
    const [replayAttempt, setReplayAttempt] = useState(0);
    useEffect(() => {
        if (!spectator) return;
        let active = true;
        // Paint the preparation state first; StrictMode's discarded mount never
        // starts a worker, and cleanup cancels this pending task as well.
        const start = window.setTimeout(() => {
            void resolveFormation(automaticPlan).then((outcome) => {
                if (active && outcome) setResult(outcome);
            });
        }, 0);
        return () => {
            active = false;
            window.clearTimeout(start);
            simulationRef.current?.abort();
            simulationRef.current = null;
        };
    }, [spectator, automaticPlan, resolveFormation, replayAttempt]);
    const [plan, setPlan] = useState<RitePlan | null>(() => (spectator ? automaticPlan : null));
    const [clashIndex, setClashIndex] = useState(0);
    const [formationHold, setFormationHold] = useState(spectator);
    const [stageReady, setStageReady] = useState(false);
    const [formationRevealed, setFormationRevealed] = useState(false);
    const [summonsSettled, setSummonsSettled] = useState(false);
    const [modelsReady, setModelsReady] = useState(0);
    const [rendererAvailable, setRendererAvailable] = useState(true);

    const clockRef = useRef(0);
    const rateRef = useRef(1);
    const winnerRefs = useRef({ player: false, enemy: false });
    const reportedRef = useRef(false);
    const audioCursorRef = useRef(0);
    const audioDispatchesRef = useRef(0);
    const [audioArmed, setAudioArmed] = useState(false);

    const clash: RiteClash | null = result && phase !== "deploy" ? result.clashes[clashIndex] ?? null : null;
    const armAudio = useCallback(() => {
        primeArenaSounds();
        setAudioArmed(true);
    }, []);

    useEffect(() => {
        audioCursorRef.current = 0;
        audioDispatchesRef.current = 0;
    }, [clash]);

    const fighters: StageFighter[] = useMemo(() => {
        if (!clash) return [];
        return [
            ...clash.blue.map((c) => ({ team: "player" as const, lane: c.lane, pet: blueBand[c.slot], entryHp: c.entryHp })),
            ...clash.red.map((c) => ({ team: "enemy" as const, lane: c.lane, pet: redBand[c.slot], entryHp: c.entryHp })),
        ].filter((f) => Boolean(f.pet));
    }, [clash, blueBand, redBand]);
    const audioPlan = useMemo(() => buildWarfrontAudioPlan(clash?.result.events ?? [],
        new Map(fighters.map(fighter => [
            `${fighter.team}-${fighter.lane}`, petArenaStyle(petCombatModel(fighter.pet)?.visualId),
        ]))), [clash, fighters]);
    // The line the blue band just fought. Holding it needs no new simulation.
    const heldFormation = useMemo<RiteFormationChoice>(() => clash
        ? riteHeldFormation(clash, plan, RITE_BAND_SIZE)
        : {
            formation: [...(plan?.formation ?? defaultRitePlan().formation)],
            deployment: Array.from({ length: RITE_BAND_SIZE }, (_, slot) => plan?.deployment?.[slot] ?? WARFRONT_DEFAULT_DEPLOYMENT[slot]),
        }, [clash, plan]);
    const currentFormation = heldFormation.formation;
    const currentDeployment = heldFormation.deployment;

    const rounds = useMemo(() => {
        if (!result) return { blue: 0, red: 0 };
        let b = 0;
        let r = 0;
        for (let i = 0; i < Math.min(clashIndex + (phase === "interlude" || phase === "result" ? 1 : 0), result.clashes.length); i++) {
            if (result.clashes[i].winner === "blue") b++;
            else if (result.clashes[i].winner === "red") r++;
        }
        return { blue: b, red: r };
    }, [result, clashIndex, phase]);

    const begin = useCallback(async (chosen: RitePlan) => {
        armAudio();
        const outcome = await resolveFormation(chosen);
        if (!outcome) return;
        setPlan(chosen);
        setResult(outcome);
        setClashIndex(0);
        clockRef.current = 0;
        winnerRefs.current.player = false;
        winnerRefs.current.enemy = false;
        setStageReady(false);
        setFormationRevealed(false);
        setSummonsSettled(false);
        setModelsReady(0);
        setFormationHold(true);
        setPhase("clash");
        startBattleMusic?.();
    }, [armAudio, resolveFormation]);

    /** Lock the current decision, then and only then start the rematch. A changed
     * layout is appended to the replay transcript; a hold needs no combat
     * command but still passes through this explicit lock boundary. */
    const commitReform = useCallback(async (nextChoice: RiteFormationChoice) => {
        if (!plan || !clash || simulationRef.current || skippedRef.current) return;
        const locked = lockRiteReform(plan, clash, clashIndex, blueBand.length, nextChoice);
        let nextResult = result;
        if (locked.changed && !sealedReplay) {
            nextResult = await resolveFormation(locked.plan);
            if (!nextResult || skippedRef.current) return;
            setPlan(locked.plan);
            setResult(nextResult);
        }
        // Whatever failed to prepare before this lock no longer describes the match.
        setPreparationError(null);
        if (!nextResult || clashIndex >= nextResult.clashes.length - 1) { setPhase("result"); return; }
        setClashIndex(clashIndex + 1);
        clockRef.current = 0;
        rateRef.current = 1;
        winnerRefs.current.player = false;
        winnerRefs.current.enemy = false;
        setStageReady(false);
        setFormationRevealed(false);
        setSummonsSettled(false);
        setModelsReady(0);
        setFormationHold(true);
        setPhase("clash");
    }, [plan, clash, blueBand, result, clashIndex, resolveFormation, sealedReplay]);

    const handleStageReady = useCallback(() => {
        setStageReady(true);
        if (reducedMotion) setFormationRevealed(true);
    }, [reducedMotion]);
    const handleModelProgress = useCallback((readyCount: number) => setModelsReady(readyCount), []);
    const handleSummonsSettled = useCallback(() => setSummonsSettled(true), []);
    const handleRouteTransition = useCallback(() => {
        // Pause at the current authoritative tick and put the opaque formation
        // veil back before Stage swaps all eight presentation actors. The clock
        // resumes from this same tick once the replacement family has painted.
        setStageReady(false);
        setFormationRevealed(false);
        setSummonsSettled(false);
    }, []);
    const handleRendererAvailability = useCallback((available: boolean) => setRendererAvailable(available), []);
    const handleCurtainTransitionEnd = useCallback((event: ReactTransitionEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity" && stageReady) {
            setFormationRevealed(true);
        }
    }, [stageReady]);

    // CSS transition events can be coalesced while a software WebGL renderer is
    // monopolising the main thread. Stage readiness still means all eight rigs
    // painted atomically, so this bounded fallback completes that same reveal.
    useEffect(() => {
        if (!stageReady || formationRevealed) return;
        const id = window.setTimeout(() => setFormationRevealed(true), reducedMotion ? 0 : 360);
        return () => window.clearTimeout(id);
    }, [stageReady, formationRevealed, reducedMotion]);

    useEffect(() => {
        // The tableau is part of the match contract, not a loading screen. Hold
        // tick zero for a full beat AFTER the atomic reveal, then let the player
        // read the cells they committed before any route begins.
        if (!formationHold || !formationRevealed || !summonsSettled) return;
        const id = window.setTimeout(() => setFormationHold(false), reducedMotion ? 500 : FORMATION_HOLD_MS);
        return () => window.clearTimeout(id);
    }, [formationHold, formationRevealed, summonsSettled, reducedMotion]);

    // ── Playback clock ──────────────────────────────────────────────────────
    // Fractional ticks in a ref. Nothing here calls setState per frame.
    useEffect(() => {
        if (recalling || skipping || phase !== "clash" || !clash || formationHold || !formationRevealed || !rendererAvailable) return;
        const total = clash.result.ticks;
        let koTick: number | null = null;
        for (let i = clash.result.events.length - 1; i >= 0; i--) {
            if (clash.result.events[i].type === "ko") { koTick = clash.result.events[i].t; break; }
        }
        let last = performance.now();
        let stopPulses = () => {};
        let ending = false;
        let departureTimer: number | null = null;
        const step = (now: number) => {
            if (document.visibilityState !== "visible") {
                last = now;
                return;
            }
            const delta = boundedRitePlaybackDelta(now - last);
            last = now;
            // Savour the final knockout, and EASE into it — never a step change.
            const nearLethal = koTick !== null
                && clockRef.current > koTick - DUEL_TPS * 0.55
                && clockRef.current < koTick + DUEL_TPS * 1.1;
            const target = reducedMotion ? 1 : nearLethal ? 0.45 : 1;
            rateRef.current += (target - rateRef.current) * (1 - Math.pow(0.02, delta));
            const scrub = effectivePlaybackRate;
            clockRef.current = advanceRitePlaybackTick(
                clockRef.current,
                total,
                delta,
                DUEL_TPS,
                rateRef.current,
                scrub,
            );
            let foreground: typeof audioPlan[number] | undefined;
            while (audioCursorRef.current < audioPlan.length
                && audioPlan[audioCursorRef.current].tick <= clockRef.current) {
                const cue = audioPlan[audioCursorRef.current++];
                if (!foreground || cue.priority >= foreground.priority) foreground = cue;
            }
            if (audioArmed && foreground) {
                const cue = foreground;
                try { playGameSfx(cue.sfx === "ko" ? "duel-collapse" : cue.sfx, {
                    gain: cue.gain,
                    playbackRate: cue.playbackRate,
                    pan: cue.pan,
                    channel: "warfront-combat",
                    nativeFallback: true,
                    priority: cue.priority,
                }); } catch { /* Audio device failure must not stop the battle clock. */ }
                audioDispatchesRef.current++;
            }
            if (clockRef.current >= total && !ending) {
                ending = true;
                winnerRefs.current.player = clash.winner === "blue";
                winnerRefs.current.enemy = clash.winner === "red";
                departureTimer = window.setTimeout(() => {
                    if (recallScene) void recallScene.run(() => setPhase("interlude"));
                    else setPhase("interlude");
                }, reducedMotion ? 0 : PET_KO_HOLD_SECONDS * 1000);
                stopPulses();
            }
        };
        const scheduler = {
            now: () => performance.now(),
            requestFrame: (callback: (now: number) => void) => requestAnimationFrame(callback),
            cancelFrame: (handle: number) => cancelAnimationFrame(handle),
            setTimer: (callback: () => void, delayMs: number) => window.setTimeout(callback, delayMs),
            clearTimer: (handle: number) => window.clearTimeout(handle),
        };
        const syncVisibility = () => {
            stopPulses();
            last = performance.now();
            if (document.visibilityState === "visible" && clockRef.current < total) {
                stopPulses = startRitePlaybackPulses(scheduler, step);
            }
        };
        document.addEventListener("visibilitychange", syncVisibility);
        syncVisibility();
        return () => {
            stopPulses();
            if (departureTimer !== null) window.clearTimeout(departureTimer);
            document.removeEventListener("visibilitychange", syncVisibility);
        };
    }, [phase, clash, formationHold, formationRevealed, rendererAvailable, reducedMotion, effectivePlaybackRate, audioArmed, audioPlan, recalling, recallScene, skipping]);

    // Every non-terminal clash enters the same decision state. Interactive play
    // has no timeout; spectator/autostart traverses it through the deterministic
    // short auto-lock effect below.
    const reformOpen = phase === "interlude"
        && Boolean(result)
        && clashIndex < result!.clashes.length - 1;

    useEffect(() => {
        if (!spectator || !reformOpen || !clash || preparing || skipping) return;
        // A seat that takes no decisions cannot be left waiting on one: when its
        // re-form could not be prepared, it holds the line it just fought.
        const choice = preparationError
            ? heldFormation
            : automaticRiteReformChoice(clash, heldFormation, Boolean(sealedReplay));
        const id = window.setTimeout(() => commitReform(choice), reducedMotion ? 350 : 900);
        return () => window.clearTimeout(id);
    }, [spectator, reformOpen, clash, heldFormation, commitReform, reducedMotion, sealedReplay, preparationError, preparing, skipping]);

    /** Replays and shared spectating carry no settlement, so a viewer may jump
     * straight to the verdict. The remaining interludes resolve exactly as they
     * would have played (see finishAutomaticRite), so the verdict is the one the
     * full playback reaches. The player's own Warfront never offers this. */
    const skipToResult = useCallback(async () => {
        if (!spectator || !result || !plan || skippedRef.current) return;
        skippedRef.current = true;
        setSkipping(true);
        simulationRef.current?.abort();
        simulationRef.current = null;
        setPreparing(false);
        setPreparationError(null);
        const controller = new AbortController();
        skipControllerRef.current = controller;
        try {
            const finished = await finishAutomaticRite({
                plan,
                result,
                clashIndex,
                bandSize: blueBand.length,
                sealed: Boolean(sealedReplay),
                resolve: (nextPlan) => resolveRite({ blue: blueBand, red: redBand, seed, bluePlan: nextPlan, redPlan: sealedRedPlan }, controller.signal),
            });
            if (controller.signal.aborted) return;
            const showVerdict = () => {
                setPlan(finished.plan);
                setResult(finished.result);
                setClashIndex(finished.result.clashes.length - 1);
                setPhase("result");
            };
            if (recallScene) await recallScene.run(showVerdict);
            else showVerdict();
        } catch {
            // Only an abort reaches here: the viewer closed the replay.
        }
    }, [spectator, result, plan, clashIndex, blueBand, redBand, seed, sealedReplay, sealedRedPlan, recallScene]);

    useEffect(() => {
        if (phase !== "interlude" || !result || reformOpen) return;
        const id = window.setTimeout(() => {
            setPhase("result");
        }, reducedMotion ? 900 : INTERLUDE_MS);
        return () => window.clearTimeout(id);
    }, [phase, clashIndex, result, reducedMotion, reformOpen]);

    // Settlement is reported exactly once, with the plan the player committed.
    // The match is decided the moment its final clash ends — no re-form panel
    // follows it, so the plan can no longer change — so report at the START of
    // that closing interlude. The authority round trip then runs under the
    // interlude's victory beat; it used to start only once the result card was
    // up, which then sat on "Recording the result…" with Leave locked.
    const finalClashDecided = Boolean(result) && ((phase === "interlude" && !reformOpen) || phase === "result");
    useEffect(() => {
        // A shared co-op replay settles nowhere — it has no reward token and no
        // per-client authority, so reporting from it would be meaningless.
        if (spectator || !finalClashDecided || !result || !plan || reportedRef.current) return;
        reportedRef.current = true;
        onResult?.(result, plan);
    }, [finalClashDecided, result, plan, onResult, spectator]);

    const resultCueRef = useRef(false);
    useEffect(() => {
        if (spectator || phase !== "result" || !result || resultCueRef.current) return;
        resultCueRef.current = true;
        stopBattleMusic?.();
        if (!audioArmed) return;
        try { playPetSfx(result.winner === "blue" ? "victory" : "crowd", { gain: .76 }); } catch { /* Results remain usable if the audio device fails. */ }
    }, [phase, result, spectator, audioArmed]);

    useEffect(() => () => { stopBattleMusic?.(); }, []);

    if (phase === "deploy") {
        return (
            <div className="wfr-root pet-battle-theme">
                <DeployPanel
                    band={blueBand}
                    enemyBand={redBand}
                    enemyPlan={enemyPlan}
                    sharedImages={sharedImages}
                    onBegin={begin}
                    onExit={onExit}
                    preparing={preparing}
                    preparationError={preparationError}
                />
            </div>
        );
    }

    if (phase === "result" && result) {
        const won = result.winner === "blue";
        const mvp = result.mvpSlot === null ? null : blueBand[result.mvpSlot] ?? null;
        return (
            <div className="wfr-root pet-battle-theme">
                <div className="wfr-result">
                    <p className="wfr-eyebrow">Beastbound Warfront</p>
                    <h2 className={won ? "is-win" : "is-loss"}>{won ? "The Rite is yours" : "The Rite is lost"}</h2>
                    <p className="wfr-result-line">
                        Clashes {result.blueRounds}&ndash;{result.redRounds} &middot; {result.clashes.length} fought &middot; {Math.round(result.totalSeconds)}s
                    </p>
                    {mvp ? (
                        <div className="wfr-mvp">
                            <PetPortrait pet={mvp} sharedImages={sharedImages} size={64} />
                            <div>
                                <span className="wfr-eyebrow">Took the most down</span>
                                <strong>{mvp.name}</strong>
                            </div>
                        </div>
                    ) : null}
                    <ol className="wfr-recap">
                        {result.clashes.map((c) => (
                            <li key={c.index} className={c.winner === "blue" ? "is-win" : c.winner === "red" ? "is-loss" : undefined}>
                                <span className="wfr-recap-no">{c.index + 1}</span>
                                <span className="wfr-recap-pair">
                                    {c.blueStanding} <em>vs</em> {c.redStanding} standing
                                </span>
                                <span className="wfr-recap-out">
                                    {c.winner === "blue" ? "won" : c.winner === "red" ? "lost" : "drawn"} &middot; {c.seconds.toFixed(0)}s
                                </span>
                            </li>
                        ))}
                    </ol>
                    {resultSupplement}
                    {settlementPending ? (
                        <div className="wfr-settling" role={onRetrySettlement ? "alert" : "status"}>
                            <p>{settlementDetail || "Recording the result…"}</p>
                            {onRetrySettlement ? <button type="button" className="wfr-btn-ghost" onClick={onRetrySettlement}>Try again</button> : null}
                        </div>
                    ) : null}
                    <div className="wfr-deploy-actions">
                        <button type="button" className="wfr-btn-primary" onClick={onExit} disabled={resultActionsLocked}>
                            Leave the Warfront
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (!clash || !result) return <div className="wfr-root pet-battle-theme"><div className="wfr-result" role="status">
        <p>{preparationError ?? "Preparing Beastbound Warfront…"}</p>
        {preparationError ? <button type="button" className="wfr-btn-primary" onClick={() => setReplayAttempt((attempt) => attempt + 1)}>Retry battle</button> : null}
        <button type="button" className="wfr-btn-ghost" onClick={onExit}>Leave the Warfront</button>
    </div></div>;

    return (
        <div className="wfr-root pet-battle-theme" data-recalling={recalling} inert={recalling}
            style={{ "--wfr-azure": RITE_HEALTH_COLOR.player, "--wfr-crimson": RITE_HEALTH_COLOR.enemy } as CSSProperties}>
            <div className="wfr-stage">
                <PetWarfrontRiteStage
                    sceneKey={clash.index}
                    paused={phase !== "clash" || recalling || skipping}
                    entrancePlaying={formationRevealed && phase === 'clash'}
                    onSummonsComplete={handleSummonsSettled}
                    result={clash.result}
                    fighters={fighters}
                    clockRef={clockRef}
                    quality={quality}
                    winnerRef={winnerRefs}
                    reducedMotion={reducedMotion}
                    onReady={handleStageReady}
                    onLoadProgress={handleModelProgress}
                    onRouteTransition={handleRouteTransition}
                    onRendererAvailability={handleRendererAvailability}
                />
            </div>

            <ClashHud
                active={phase === "clash"}
                key={`hud-${clash.index}`}
                clash={clash}
                blueBand={blueBand}
                redBand={redBand}
                clockRef={clockRef}
                sharedImages={sharedImages}
                rounds={rounds}
                audioArmed={audioArmed}
                audioDispatches={audioDispatchesRef}
                onArmAudio={armAudio}
            />

            <div
                className={`wfr-stage-curtain${stageReady ? " is-open" : ""}`}
                role="status"
                data-testid="wfr-stage-curtain"
                data-models-ready={modelsReady}
                data-stage-ready={stageReady ? "true" : "false"}
                aria-hidden={stageReady ? "true" : undefined}
                onTransitionEnd={handleCurtainTransitionEnd}
                onTransitionCancel={handleCurtainTransitionEnd}
            >
                <div>
                    <strong>PREPARING BOTH FORMATIONS</strong>
                    <span>{modelsReady}/{RITE_REVEAL_FIGHTER_COUNT} combatants ready</span>
                </div>
            </div>

            {formationHold && formationRevealed ? (
                <div className="wfr-formation-hold" role="status" data-stage-ready="true">
                    <strong>CLASH {clash.index + 1} · FORMATIONS LOCKED</strong>
                    <span>Eight committed cells · routes begin here</span>
                </div>
            ) : null}

            {phase === "interlude" ? (
                reformOpen && plan ? (
                    <div className="wfr-interlude">
                        <ReformPanel
                            key={`reform-${clash.index}`}
                            clash={clash}
                            band={blueBand}
                            enemyBand={redBand}
                            formation={currentFormation}
                            deployment={currentDeployment}
                            sharedImages={sharedImages}
                            automatic={spectator}
                            recorded={Boolean(sealedReplay)}
                            onCommit={commitReform}
                            preparing={preparing}
                            preparationError={preparationError}
                        />
                    </div>
                ) : (
                    <Interlude clash={clash} blueBand={blueBand} redBand={redBand} sharedImages={sharedImages} />
                )
            ) : null}

            {/* Replay and shared-spectator viewers only. This is not an exit:
                it jumps to the same verdict the playback reaches, whose result
                screen then offers Leave. A rewarded Warfront never shows it. */}
            {spectator ? (
                <button
                    type="button"
                    className="wfr-skip"
                    onClick={() => { void skipToResult(); }}
                    disabled={skipping}
                    aria-busy={skipping}
                >
                    {skipping ? "Skipping…" : "Skip to result"}
                </button>
            ) : null}
        </div>
    );
}
