/*
 * IntroCinematic — the "summoned by the spirit fox" opening that plays once
 * for brand-new accounts, right after the character creator's "Enter the
 * World". It replaces BOTH of the old first-session beats:
 *   - the VillageLoreScreen wall of text (screen === "villageLore", retired) —
 *     the fox now speaks two lines of village lore instead, and
 *   - the StarterPetSelect overlay (onboardingStep === "starter", retired) —
 *     the fox gifts the companion mid-cinematic.
 *
 * Forced overlay, not a screen: gated in App.tsx on the PERSISTED
 * character.onboardingStep ("academyIntro" | "starter" | "companionIntro"), so it survives a
 * refresh mid-cinematic and never shows for veterans (normalizeOnboardingStep
 * maps legacy/absent steps to "done"). Portaled to document.body at z-index
 * 1000000 per the app's overlay ladder.
 *
 * Sequence: awakening/warning dialogue → identity vow → companion choice →
 * confirm → post-gift dialogue (village lore + farewell) → white-out. The white-out fades to full
 * white, hides the scene, then fades back out revealing the village screen
 * already rendered beneath — and only THEN calls onComplete(pet, vow). The
 * first pass grants the pet and advances to the companion's village arrival;
 * that short second pass advances to "training" and unmounts the overlay.
 */
import { sharedAvatarFor } from "../../lib/shared-avatar";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Character } from "../../App";
import type { Pet } from "../../types/pet";
import { STARTER_PETS, type StarterPetOption } from "../../data/starter-pets";
import { petPoseImage } from "../../lib/pet-battle-anim";
import { petScenicPortraitImage } from "../../lib/pet-scenic-portrait";
import { villagePageImage } from "../../lib/village-page-image";
import { isLowEndMobile, prefersReducedMotion } from "../../lib/device-tier";
import { GameArtIcon, type GameArtIconKind } from "../../components/GameArtIcon";
import { useBodyScrollLock } from "../../lib/useBodyScrollLock";
import {
    FOX_ENTRANCE_INDEX,
    FOX_NAME,
    PRE_GIFT_LINES,
    buildCompanionIntroLines,
    buildPostGiftLines,
    buildVowResponseLines,
    resolveCinematicLine,
    type CinematicLine,
} from "./introCinematicScript";

const CINEMATIC_ELEMENT_ART: Record<string, GameArtIconKind> = {
    Fire: "elementFire", Water: "elementWater", Wind: "elementWind", Lightning: "elementLightning", Earth: "elementEarth",
};
import { ACADEMY_VOWS, isAcademyVow, type AcademyVow } from "../../lib/academy-narrative";
import hollowGateArt from "../../assets/card-clash/loc/hollow-gate.webp";
// Bespoke gpt-image art (see project memory: generated via the owner's
// image pipeline): the seated white kitsune deity (transparent cutout) and
// the waterfall-shrine sanctuary backdrops for both orientations.
import shiranuiArt from "./assets/shiranui.webp";
import shiranuiBlink from "./assets/shiranui-blink.webp";
import shiranuiSpeak from "./assets/shiranui-speak.webp";
import shrineFallsLandscape from "./assets/shrine-falls-landscape.webp";
import shrineFallsPortrait from "./assets/shrine-falls-portrait.webp";
import { introCue, startIntroAmbience, stopIntroAmbience } from "./introCinematicSfx";
import { introBloodlineArt, introStandeeFor, introVillageScoreKey, introVillageSceneArt } from "./introPlayerScene";
import { INTRO_FOXFIRE_OVERLAY, INTRO_MIST_OVERLAY, captionHoldMs, introFilmShotFor, introShotPreload } from "./introShots";
import { startVnScore, stopVnScore } from "../../lib/vn-cinematic-score";
import { isAudioMuted, isAudioMutedWithAcademyDefault, setAcademySoundDefault, setAudioMuted, subscribeAudioMute } from "../../lib/pet-music";
import { syncPlaybackAudioSession } from "../../lib/academy-sound-default";
import "./intro-cinematic.css";

const FOX_ART = shiranuiArt;

// Bar scales sized so no starter pegs a bar (Spark Pup's 58 ATK and Pebble
// Tortoise's 400 HP stay visibly distinct from the runners-up).
const STAT_MAX = { hp: 420, attack: 60, defense: 45, speed: 50 } as const;

type Phase =
    | { kind: "dialogue"; stage: "pre" | "vowResponse" | "post"; idx: number }
    | { kind: "vow" }
    | { kind: "choose" }
    | { kind: "confirm"; option: StarterPetOption }
    | { kind: "whiteout"; revealing: boolean };

function MiniStatBar({ label, value, max }: { label: string; value: number; max: number }) {
    const pct = Math.max(4, Math.min(100, Math.round((value / max) * 100)));
    return (
        <div className="icx-statbar">
            <span>{label}</span>
            <div className="icx-statbar-track"><div className="icx-statbar-fill" style={{ width: `${pct}%` }} /></div>
            <span>{value}</span>
        </div>
    );
}

export function IntroCinematic({
    character,
    sharedImages = {},
    onChooseStarter,
    onComplete,
    replay = false,
    onClose,
}: {
    character: Character;
    sharedImages?: Record<string, string>;
    /** Returns the server-owned starter, which may differ after a lost reply. */
    onChooseStarter?: (pet: Pet, vow: AcademyVow) => Promise<Pet | null>;
    onComplete?: (pet: Pet, vow: AcademyVow) => void;
    /** Replay mode (Story Hall): pure viewing — no grant, no step change; the
     *  white-out ends by calling onClose instead of onComplete. */
    replay?: boolean;
    onClose?: () => void;
}) {
    const [phase, setPhase] = useState<Phase>({ kind: "dialogue", stage: "pre", idx: 0 });
    const [chosen, setChosen] = useState<StarterPetOption | null>(null);
    const [committing, setCommitting] = useState(false);
    const [vow, setVow] = useState<AcademyVow>(isAcademyVow(character.academyVow) ? character.academyVow : "unbound");
    const [avatarFailed, setAvatarFailed] = useState(false);
    const [foxArtFailed, setFoxArtFailed] = useState(false);
    // Typewriter progress is keyed to the line it belongs to, so switching lines
    // derives back to 0 without a reset-setState inside the effect body.
    const [typed, setTyped] = useState<{ text: string; count: number }>({ text: "", count: 0 });
    const typeTimerRef = useRef<number | null>(null);
    const completedRef = useRef(false);
    const lastCompleteRef = useRef(0);
    const reduced = prefersReducedMotion();
    const liteFx = isLowEndMobile();

    useBodyScrollLock(true);

    // Opening curtain: hold the first line until the title card peaks (summon)
    // or the village gets one clean beat on screen (companion). Reduced motion
    // starts immediately.
    const [curtainUp, setCurtainUp] = useState(reduced);
    useEffect(() => {
        if (curtainUp) return;
        const t = window.setTimeout(() => setCurtainUp(true), character.onboardingStep === "companionIntro" ? 900 : 2400);
        return () => window.clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);


    // Companion mode — the beat AFTER the shrine cinematic's white-out
    // (onboardingStep === "companionIntro"): the granted pet stands over the
    // live village screen, speaks its own village intro, and hands off to the
    // tutorial. Same overlay component so App.tsx mounts exactly one gate.
    const companionMode = !replay && character.onboardingStep === "companionIntro";
    const companionPet = companionMode
        ? character.pets.find((p) => p.id === character.activePetId) ?? character.pets[0] ?? STARTER_PETS[0].pet
        : null;
    const companionLines = useMemo(
        () => (companionPet ? buildCompanionIntroLines(character.village, companionPet.name, vow) : []),
        [companionPet, character.village, vow],
    );

    const vowResponseLines = useMemo(() => buildVowResponseLines(vow), [vow]);
    const postLines = useMemo(() => buildPostGiftLines(character.village, vow), [character.village, vow]);
    const playerAvatar = character.avatarImage
        || sharedAvatarFor(sharedImages, character.name)
        || "";
    const playerStandee = introStandeeFor(playerAvatar);
    const [standeeFailed, setStandeeFailed] = useState(false);
    const line: CinematicLine | null =
        phase.kind === "dialogue"
            ? (companionMode
                ? companionLines
                : phase.stage === "pre"
                    ? PRE_GIFT_LINES
                    : phase.stage === "vowResponse"
                        ? vowResponseLines
                        : postLines)[phase.idx] ?? null
            : null;
    const fullText = line
        ? resolveCinematicLine(line.text, character.name, chosen?.pet.name ?? companionPet?.name ?? "", {
            village: character.village,
            bloodline: character.bloodline,
        })
        : "";
    const bloodlineArt = introBloodlineArt(character.bloodline);

    // Typewriter: ~83 chars/s, tap-to-complete. Reduced-motion shows lines whole.
    useEffect(() => {
        if (!fullText || reduced || !curtainUp) return;
        let c = 0;
        const id = window.setInterval(() => {
            c = Math.min(fullText.length, c + 2);
            setTyped({ text: fullText, count: c });
            if (c >= fullText.length) {
                window.clearInterval(id);
                if (typeTimerRef.current === id) typeTimerRef.current = null;
            }
        }, 24);
        typeTimerRef.current = id;
        return () => {
            window.clearInterval(id);
            if (typeTimerRef.current === id) typeTimerRef.current = null;
        };
    }, [fullText, reduced, curtainUp]);
    const typedCount = !fullText || reduced
        ? fullText.length
        : !curtainUp ? 0 : typed.text === fullText ? typed.count : 0;
    const typingDone = typedCount >= fullText.length;

    // Mouth flap while the deity's words are being written (frame C alternates
    // with the base at speech cadence; a stale open-mouth flag is harmless
    // because the frame choice also requires foxTalking).
    const foxTalking = !companionMode && line?.speaker === "fox" && !typingDone;
    const [mouthOpen, setMouthOpen] = useState(false);
    useEffect(() => {
        if (!foxTalking || reduced) return;
        const id = window.setInterval(() => setMouthOpen((o) => !o), 150);
        return () => window.clearInterval(id);
    }, [foxTalking, reduced]);

    function completeLine() {
        if (typeTimerRef.current !== null) {
            window.clearInterval(typeTimerRef.current);
            typeTimerRef.current = null;
        }
        lastCompleteRef.current = Date.now();
        setTyped({ text: fullText, count: fullText.length });
    }

    // Sound is on by default for a new player (pet-music's Academy default):
    // App sets it from the onboarding step too, but child effects run before
    // the parent's, so the intro claims it before its first cue. Replays from
    // the Story Hall keep the player's normal setting.
    const [muted, setMuted] = useState(() => (replay ? isAudioMuted() : isAudioMutedWithAcademyDefault(true)));
    useLayoutEffect(() => {
        if (!replay) setAcademySoundDefault(true);
    }, [replay]);
    useEffect(() => subscribeAudioMute(() => setMuted(isAudioMuted())), []);

    // The owner's song plays once (2026-12-07: "use this song for it"), then
    // the village's own theme takes over ("when it finishes the song have it go
    // into the village music"). Both honour the master mute. The companion beat
    // stands over the live village, whose own music plays.
    const villageScore = introVillageScoreKey(character.village);
    const playScore = () => startVnScore("intro", { then: villageScore });
    useEffect(() => {
        if (companionMode || phase.kind === "whiteout") return;
        startVnScore("intro", { then: villageScore });
    }, [companionMode, villageScore, phase.kind]);
    useEffect(() => () => stopVnScore(900), []);

    const toggleSound = () => {
        const next = !isAudioMuted();
        setAudioMuted(next);
        syncPlaybackAudioSession();
        if (!next && !companionMode) {
            startIntroAmbience();
            playScore();
        }
    };

    // Shrine ambience bed for the summon beat (honours the global master mute).
    // The companion beat plays over the village, bed-free.
    // If the browser suspended the AudioContext (mount isn't a gesture), the
    // startIntroAmbience() retry inside advance() picks it up on first click.
    useEffect(() => {
        syncPlaybackAudioSession();
        if (companionMode) return;
        startIntroAmbience();
        introCue("title");
        return () => stopIntroAmbience(600);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Warm the five pose cutouts (picker cards) + the speak/farewell frames
    // during the opening dialogue so none pop in on a cold cache.
    useEffect(() => {
        if (companionMode) return;
        [...introShotPreload(character.village), ...STARTER_PETS.map((o) => petPoseImage(o.pet, sharedImages)), shiranuiSpeak, shiranuiBlink, playerStandee ?? playerAvatar, bloodlineArt?.src ?? ""]
            .filter(Boolean)
            .forEach((src) => { const img = new Image(); img.src = src; void img.decode?.().catch(() => {}); });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Beat cues keyed to the line being shown (once per line, not per keystroke).
    const lineKey = phase.kind === "dialogue" ? `${companionMode ? "c" : phase.stage}-${phase.idx}` : "";
    useEffect(() => {
        if (!lineKey || !line) return;
        if (line.rumble) {
            introCue("omen");
        } else if (!companionMode && phase.kind === "dialogue" && phase.stage === "pre"
            && line.speaker === "fox" && !line.label
            && PRE_GIFT_LINES[phase.idx - 1]?.label === "???") {
            introCue("reveal"); // Shiranui names itself
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lineKey]);

    // White-out choreography: fade to full white, hide the scene, fade the white
    // back out (revealing the village beneath), THEN complete exactly once.
    useEffect(() => {
        if (phase.kind !== "whiteout" || phase.revealing) return;
        introCue("whiteout");
        stopIntroAmbience(1400);
        stopVnScore(1400);
        const whiteInMs = reduced ? 250 : 1500;
        const revealMs = reduced ? 250 : 950;
        const t1 = window.setTimeout(() => setPhase({ kind: "whiteout", revealing: true }), whiteInMs);
        const t2 = window.setTimeout(() => {
            if (completedRef.current) return;
            completedRef.current = true;
            if (replay) { onClose?.(); return; }
            if (chosen) onComplete?.(chosen.pet, vow);
        }, whiteInMs + revealMs);
        return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase.kind, reduced]);

    // Companion mode ends without a white-out — the tutorial UI pops in the
    // instant the overlay unmounts (the step flip is what removes it).
    function finishCompanion() {
        if (completedRef.current || !companionPet) return;
        completedRef.current = true;
        onComplete?.(companionPet, vow);
    }

    function advance() {
        if (phase.kind !== "dialogue" || !curtainUp) return;
        // Gesture-unlocked audio start for browsers that suspended the context
        // at mount (no-op when muted or already running).
        startIntroAmbience();
        if (!typingDone) {
            completeLine();
            return;
        }
        // Double-tap grace: a force-completed line gets a beat to be read
        // before the same gesture can advance past it.
        if (Date.now() - lastCompleteRef.current < 250) return;
        const lines = companionMode
            ? companionLines
            : phase.stage === "pre"
                ? PRE_GIFT_LINES
                : phase.stage === "vowResponse"
                    ? vowResponseLines
                    : postLines;
        if (phase.idx + 1 < lines.length) {
            introCue("advance");
            setPhase({ kind: "dialogue", stage: phase.stage, idx: phase.idx + 1 });
        } else if (companionMode) {
            finishCompanion();
        } else if (phase.stage === "pre") {
            setPhase({ kind: "vow" });
        } else if (phase.stage === "vowResponse") {
            setPhase({ kind: "choose" });
        } else {
            setPhase({ kind: "whiteout", revealing: false });
        }
    }

    // Captions move on by themselves once written, like subtitles: a hold
    // sized to the line (captionHoldMs). A tap still advances at any time.
    // Only the shrine film plays itself: the companion's village beat is the
    // tutorial's first instruction, so it waits for the player.
    const advanceRef = useRef(advance);
    useLayoutEffect(() => { advanceRef.current = advance; });
    useEffect(() => {
        if (companionMode || phase.kind !== "dialogue" || !curtainUp || !typingDone || !fullText) return;
        const t = window.setTimeout(() => advanceRef.current(), captionHoldMs(fullText));
        return () => window.clearTimeout(t);
    }, [companionMode, phase, curtainUp, typingDone, fullText]);

    // The gift is not skippable (the companion doubles as the tutorial guide),
    // so Skip fast-forwards to the choice, then from the choice to the exit.
    function skip() {
        if (phase.kind !== "dialogue") return;
        if (companionMode) finishCompanion();
        else if (phase.stage === "pre") setPhase({ kind: "vow" });
        else if (phase.stage === "vowResponse") setPhase({ kind: "choose" });
        else setPhase({ kind: "whiteout", revealing: false });
    }

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // Leave the keyboard to higher overlays (GameAlert sits above us)
            // and to focused controls (Enter on Skip must not also advance).
            if (e.defaultPrevented) return;
            if ((e.target as HTMLElement | null)?.closest?.("button, input, textarea, select")) return;
            if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") advance();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase, typingDone, fullText, curtainUp]);

    const artFor = (o: StarterPetOption) => petPoseImage(o.pet, sharedImages);
    const revealing = phase.kind === "whiteout" && phase.revealing;
    const departing = phase.kind === "whiteout" && !phase.revealing;
    // Actors stay on stage while the white covers them — unmounting at the
    // whiteout's first frame made the deity blink out of the visible scene.
    const inDialogue = phase.kind === "dialogue";
    // A painted film shot fills the frame; the actors step off while it plays.
    const filmShotId = !companionMode && inDialogue ? line?.shot : undefined;
    const filmShot = filmShotId ? introFilmShotFor(filmShotId, character.village) : null;
    const showActors = (phase.kind === "dialogue" || departing) && !filmShot;
    const barsOn = inDialogue || departing;
    const rumbling = inDialogue && Boolean(line?.rumble);
    const foxFading = Boolean(line?.fading) || departing;
    // The deity materializes on its first spoken line ("???"), not during the
    // narrator establishing shots — the arrival IS the reveal.
    const foxOnStage = phase.kind !== "dialogue" || phase.stage !== "pre" || phase.idx >= FOX_ENTRANCE_INDEX;
    const inVillageScene = !companionMode && inDialogue && Boolean(line?.villageScene);
    const bloodlineFlare = !companionMode && Boolean(line?.bloodlineFlare) && bloodlineArt !== null;
    const showGiftPet = chosen != null && (departing || (phase.kind === "dialogue" && phase.stage === "post"));
    const openingBeat = companionMode
        ? "companion"
        : phase.kind === "vow" || phase.kind === "choose" || phase.kind === "confirm"
            ? "choice"
            : phase.kind === "whiteout"
                ? "departure"
                : phase.stage === "post"
                    ? (line?.fading ? "farewell" : line?.worldReveal ? "world" : "bond")
                    : line?.vision
                        ? "omen"
                        : phase.idx < FOX_ENTRANCE_INDEX
                            ? "awakening"
                            : "encounter";
    const playerPose = openingBeat === "awakening"
        ? "is-awakening"
        : openingBeat === "omen"
            ? "is-braced"
            : openingBeat === "bond" || openingBeat === "farewell" || openingBeat === "departure"
                ? "is-bonded"
                : "is-listening";

    return createPortal(
        <div
            className={`icx-root is-beat-${openingBeat} ${companionMode ? "is-companion" : ""} ${revealing ? "is-revealing" : ""} ${rumbling && !reduced ? "is-rumbling" : ""}`}
            role="dialog"
            tabIndex={-1}
            aria-modal="true"
            aria-label={companionMode ? "Companion introduction" : "Shinobi Journey opening cinematic"}
            data-gamepad-mode="visual-novel"
            style={{
                "--icx-bg-landscape": `url(${shrineFallsLandscape})`,
                "--icx-bg-portrait": `url(${shrineFallsPortrait})`,
                "--icx-village-bg": `url(${villagePageImage(character.village)})`,
                "--icx-home-scene": `url(${introVillageSceneArt(character.village)})`,
            } as React.CSSProperties}
            onClick={advance}
        >
            {!companionMode && <div className="icx-scene"><div className="icx-scene-art" /></div>}
            {/* Opening shot: the player's own village road. It fades to the
                shrine when the white flash line ends. */}
            {!companionMode && <div className={`icx-home-scene ${inVillageScene ? "is-on" : ""}`} aria-hidden="true" />}
            {/* The painted film shot for this line. Keyed by shot, so each cut
                restarts its camera move. */}
            {filmShot && filmShotId && (
                <div
                    key={filmShotId}
                    className={`icx-film-shot is-${filmShot.camera} is-${filmShotId}`}
                    role="img"
                    aria-label={filmShot.alt}
                    style={{ "--icx-shot": `url(${filmShot.src})` } as React.CSSProperties}
                />
            )}
            {/* Painted mist drifting across the shrine for depth. */}
            {!companionMode && inDialogue && (filmShotId === "waking" || (!filmShot && !inVillageScene && !line?.worldReveal)) && (
                <div className="icx-mist-plate" aria-hidden="true" style={{ "--icx-mist-plate": `url(${INTRO_MIST_OVERLAY})` } as React.CSSProperties} />
            )}
            {!companionMode && line?.worldReveal && (
                <div
                    className={`icx-world-reveal is-${character.village.toLowerCase().replaceAll(" village", "").replaceAll(" ", "-")}`}
                    aria-hidden="true"
                >
                    <div className="icx-world-reveal-art" />
                    <div className="icx-world-atmosphere" />
                </div>
            )}
            {!liteFx && !reduced && (
                <div className="icx-motes" aria-hidden="true">
                    {!companionMode && (
                        <>
                            <div className="icx-rays" />
                            <div className="icx-mist" />
                            <div className="icx-mist m2" />
                            {Array.from({ length: 6 }, (_, i) => <span key={`p${i}`} className="icx-petal" />)}
                        </>
                    )}
                    {/* Spirit motes rise in both beats — the companion carries a
                        little of the shrine's light into the village. */}
                    {Array.from({ length: companionMode ? 4 : 7 }, (_, i) => <span key={i} className="icx-mote" />)}
                </div>
            )}

            {/* Beat-driven color grade: violet omen during the Hollow Gate vision,
                pale elegy light while the fox's spirit gutters. */}
            {!companionMode && (
                <div className={`icx-grade ${line?.vision ? "is-omen" : ""} ${foxFading ? "is-elegy" : ""}`} aria-hidden="true" />
            )}

            {/* Cinema letterbox bars — dialogue + departure beats, slide away
                for the companion-choice UI. Hidden on small screens. */}
            <div className={`icx-letterbox top ${barsOn ? "is-on" : ""}`} aria-hidden="true" />
            <div className={`icx-letterbox bottom ${barsOn ? "is-on" : ""}`} aria-hidden="true" />

            {/* One-shot opening title card. */}
            {!companionMode && !reduced && (
                <div className="icx-title" aria-hidden="true">
                    <span className="icx-title-kicker">Beyond the Veil</span>
                    <span className="icx-title-main">The Awakening</span>
                </div>
            )}

            <div className={`icx-stagefill ${inDialogue && line?.speaker === "fox" ? "is-focus" : ""}`}>
                {showActors && companionMode && companionPet && (
                    <div className={`icx-companion-pet ${!typingDone ? "is-talking" : ""}`}>
                        <img
                            src={petPoseImage(companionPet, sharedImages)}
                            alt={companionPet.name}
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                        />
                    </div>
                )}
                {/* The deity keeps watch (dimmed) while the five spirits present
                    themselves on the choose/confirm screens. */}
                {!companionMode && (showActors || phase.kind === "vow" || phase.kind === "choose" || phase.kind === "confirm") && foxOnStage && (
                    <div className={`icx-fox ${foxFading ? "is-fading" : ""} ${foxTalking ? "is-talking" : ""} ${inDialogue && line?.closeUp ? "is-closeup" : ""} ${phase.kind === "vow" || phase.kind === "choose" || phase.kind === "confirm" ? "is-watching" : ""}`}>
                        {/* Two stacked frames: the base is ALWAYS painted; the alt
                            (mouth-open while speaking, eyes-closed while fading) is
                            layered on top and toggled by OPACITY only. Nothing swaps
                            the visible src at the 150ms flap cadence, so there is no
                            decode/flash — the flicker is gone for good. (Idle blink
                            removed entirely.) */}
                        <img
                            className="icx-fox-base"
                            src={foxArtFailed ? shiranuiSpeak : FOX_ART}
                            alt={`${FOX_NAME}, the ancient spirit fox`}
                            onError={() => setFoxArtFailed(true)}
                        />
                        <img
                            className="icx-fox-alt"
                            src={foxFading ? shiranuiBlink : shiranuiSpeak}
                            alt=""
                            aria-hidden="true"
                            style={{ opacity: foxFading || (foxTalking && mouthOpen) ? 1 : 0 }}
                        />
                    </div>
                )}
                {showActors && !companionMode && (
                    <>
                        {playerStandee && !standeeFailed ? (
                            <div className={`icx-avatar is-standee ${playerPose}`}>
                                <img
                                    className="icx-avatar-standee"
                                    src={playerStandee}
                                    alt={`${character.name}, your chosen shinobi`}
                                    onError={() => setStandeeFailed(true)}
                                />
                                <span className="icx-avatar-name">{character.name}</span>
                            </div>
                        ) : (
                        <div className={`icx-avatar ${playerPose}`}>
                            <div className="icx-avatar-portrait">
                                {playerAvatar && !avatarFailed ? (
                                    <img
                                        src={playerAvatar}
                                        alt={`${character.name}, your chosen shinobi`}
                                        onError={() => setAvatarFailed(true)}
                                    />
                                ) : (
                                    <span className="icx-avatar-initial">{(character.name || "?").charAt(0).toUpperCase()}</span>
                                )}
                            </div>
                            <span className="icx-avatar-name">{character.name}</span>
                        </div>
                        )}
                        {line?.worldReveal && (
                            <div className="icx-world-title" aria-hidden="true">
                                <span>YOUR JOURNEY BEGINS</span>
                                <strong>{character.village}</strong>
                            </div>
                        )}
                        {showGiftPet && chosen && (
                            <div className={`icx-gift-pet ${inDialogue && phase.idx === 0 && !typingDone ? "is-talking" : ""}`}>
                                <img
                                    src={artFor(chosen)}
                                    alt={chosen.pet.name}
                                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                                />
                            </div>
                        )}
                        {!reduced && showGiftPet && (
                            <svg
                                className="icx-spirit-bond"
                                viewBox="0 0 1000 500"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                            >
                                <path className="icx-spirit-bond-glow" d="M 245 270 C 420 90, 650 390, 770 270 S 875 220, 900 235" />
                                <path className="icx-spirit-bond-core" d="M 245 270 C 420 90, 650 390, 770 270 S 875 220, 900 235" />
                                <circle className="icx-spirit-bond-spark s1" cx="770" cy="270" r="7" />
                                <circle className="icx-spirit-bond-spark s2" cx="900" cy="235" r="5" />
                            </svg>
                        )}
                        {line?.vision && !line.shot && (
                            <div className="icx-vision">
                                <img src={hollowGateArt} alt="A vision of the Hollow Gate" />
                            </div>
                        )}
                        {bloodlineFlare && bloodlineArt && (
                            <div className="icx-vision icx-bloodline">
                                <img src={bloodlineArt.src} alt={`Your ${character.bloodline} chakra: ${bloodlineArt.alt}`} />
                                <span className="icx-bloodline-name">{character.bloodline}</span>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Farewell: Shiranui's light rises away as painted foxfire. */}
            {!companionMode && foxFading && (
                <div className="icx-foxfire" aria-hidden="true" style={{ "--icx-foxfire": `url(${INTRO_FOXFIRE_OVERLAY})` } as React.CSSProperties} />
            )}

            {phase.kind === "dialogue" && line && curtainUp && (
                <div className="icx-dialogue" role="dialog" aria-live="polite">
                    {line.speaker === "fox" && <span className="icx-speaker">{line.label ?? FOX_NAME}</span>}
                    {/* The animated slice is aria-hidden; screen readers get the
                        whole line once instead of a re-announcement per tick. */}
                    <p
                        key={`${phase.stage}-${phase.idx}`}
                        className={`icx-line ${line.speaker === "narrator" ? "is-narrator" : ""}`}
                        aria-hidden="true"
                    >
                        {fullText.slice(0, typedCount)}
                    </p>
                    <span className="ui-sr-only">{fullText}</span>
                    {typingDone && !companionMode && phase.stage === "pre" && phase.idx === 0 && (
                        <span className="icx-tap-hint">Tap anywhere to continue</span>
                    )}
                    {typingDone && <span className="icx-advance">▼</span>}
                </div>
            )}

            {phase.kind === "dialogue" && (
                <>
                    <button type="button" className="icx-skip" onClick={(e) => { e.stopPropagation(); skip(); }}>
                        Skip ▸
                    </button>
                </>
            )}

            {/* The only other sound switch is in Settings, behind this overlay.
                A streamer asked "is there sound?" and never found it. */}
            {phase.kind !== "whiteout" && (
                <button
                    type="button"
                    className={`icx-sound ${muted ? "is-muted" : ""}`}
                    aria-pressed={!muted}
                    aria-label={muted ? "Turn sound on" : "Turn sound off"}
                    onClick={(e) => { e.stopPropagation(); toggleSound(); }}
                >
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
                    <path d="M3 9h4l5-5v16l-5-5H3z" />
                    <path d={muted ? "M16 9l6 6m0-6-6 6" : "M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"} />
                </svg>
                    <span className="icx-sound-label">{muted ? "Sound off" : "Sound on"}</span>
                </button>
            )}

            {phase.kind === "vow" && (
                <div className="icx-choose icx-vow" onClick={(e) => e.stopPropagation()}>
                    <div className="icx-vow-heading">
                        <p className="icx-choose-kicker">Name it, and the Gate cannot take it quietly</p>
                        <h2 className="icx-choose-title">What matters most to you?</h2>
                        <p className="icx-choose-sub">
                            This shapes later dialogue and your Field Seal. It never changes stats, rewards, or access.
                        </p>
                    </div>
                    <div className="icx-vow-grid">
                        {ACADEMY_VOWS.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                className="icx-vow-card"
                                onClick={() => {
                                    introCue("confirm");
                                    setVow(option.id);
                                    setPhase({ kind: "dialogue", stage: "vowResponse", idx: 0 });
                                }}
                            >
                                <span className="icx-vow-title">{option.title}</span>
                                <q>{option.quote}</q>
                                <span className="icx-vow-meaning">{option.meaning}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {phase.kind === "choose" && (
                <div className="icx-choose" onClick={(e) => e.stopPropagation()}>
                    <div>
                        <p className="icx-choose-kicker">The Fox's Gift</p>
                        <h2 className="icx-choose-title">Choose Your Companion</h2>
                        <p className="icx-choose-sub">
                            One spirit for each nature. Each beats one element and is weak to
                            another: <span style={{ display: "inline-flex", alignItems: "center", gap: 3, verticalAlign: "middle" }}><GameArtIcon kind="elementFire" size={16} /> → <GameArtIcon kind="elementWind" size={16} /> → <GameArtIcon kind="elementLightning" size={16} /> → <GameArtIcon kind="elementEarth" size={16} /> → <GameArtIcon kind="elementWater" size={16} /> → <GameArtIcon kind="elementFire" size={16} /></span>
                        </p>
                    </div>
                    <div className="icx-pet-grid">
                        {STARTER_PETS.map((o) => {
                            const art = petScenicPortraitImage(o.pet, sharedImages);
                            return (
                                <button
                                    key={o.pet.id}
                                    type="button"
                                    className="icx-pet-card"
                                    style={{ "--icx-accent": o.accent } as React.CSSProperties}
                                    onClick={() => setPhase({ kind: "confirm", option: o })}
                                >
                                    <span className="icx-pet-art">
                                        {art ? (
                                            <img src={art} alt={o.pet.name} onError={(e) => { e.currentTarget.style.display = "none"; }} />
                                        ) : (
                                            <span className="icx-pet-emoji"><GameArtIcon kind={CINEMATIC_ELEMENT_ART[o.element] ?? "petTamer"} size={44} /></span>
                                        )}
                                    </span>
                                    <span>
                                        <p className="icx-pet-name">{o.pet.name}</p>
                                        <p className="icx-pet-role"><GameArtIcon kind={CINEMATIC_ELEMENT_ART[o.element] ?? "petTamer"} size={16} /> {o.element} · {o.role}</p>
                                    </span>
                                    <span className="icx-pet-chips">
                                        <span className="icx-chip-good">Strong vs {o.strongVs}</span>
                                        <span className="icx-chip-bad">Weak vs {o.weakVs}</span>
                                    </span>
                                    <p className="icx-pet-blurb">{o.blurb}</p>
                                    <span>
                                        <MiniStatBar label="HP" value={o.pet.hp} max={STAT_MAX.hp} />
                                        <MiniStatBar label="ATK" value={o.pet.attack} max={STAT_MAX.attack} />
                                        <MiniStatBar label="DEF" value={o.pet.defense} max={STAT_MAX.defense} />
                                        <MiniStatBar label="SPD" value={o.pet.speed} max={STAT_MAX.speed} />
                                    </span>
                                    <p className="icx-pet-trait">★ Random trait assigned when chosen</p>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {phase.kind === "confirm" && (
                <div className="icx-choose" onClick={(e) => e.stopPropagation()}>
                    <div className="icx-confirm" style={{ "--icx-accent": phase.option.accent } as React.CSSProperties}>
                        <div className="icx-confirm-pet-stage">
                            <span className="icx-pet-art">
                                <img
                                    src={petScenicPortraitImage(phase.option.pet, sharedImages)}
                                    alt={phase.option.pet.name}
                                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                                />
                            </span>
                        </div>
                        <p className="icx-choose-kicker">Your First Companion</p>
                        <h2>Walk with {phase.option.pet.name}?</h2>
                        <p>
                            <GameArtIcon kind={CINEMATIC_ELEMENT_ART[phase.option.element] ?? "petTamer"} size={16} /> {phase.option.element} · {phase.option.role}.{" "}
                            {phase.option.pet.description}
                        </p>
                        <div className="icx-confirm-actions">
                            <button type="button" className="icx-btn-ghost" disabled={committing} onClick={() => setPhase({ kind: "choose" })}>
                                Back
                            </button>
                            <button
                                type="button"
                                className="icx-btn-take"
                                disabled={committing}
                                onClick={() => {
                                    if (committing) return;
                                    introCue("confirm");
                                    setCommitting(true);
                                    const commit = onChooseStarter?.(phase.option.pet, vow) ?? Promise.resolve(phase.option.pet);
                                    void commit.then((owned) => {
                                        if (completedRef.current) return;
                                        if (!owned) { setChosen(null); setPhase({ kind: "choose" }); return; }
                                        const option = STARTER_PETS.find(entry => entry.pet.id === owned.id) ?? phase.option;
                                        setChosen({ ...option, pet: owned });
                                        setPhase({ kind: "dialogue", stage: "post", idx: 0 });
                                    }).catch(() => { setChosen(null); setPhase({ kind: "choose" }); })
                                        .finally(() => setCommitting(false));
                                }}
                            >
                                {committing ? 'Saving companion…' : `Take ${phase.option.pet.name}`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div className={`icx-whiteout ${phase.kind === "whiteout" ? "is-on" : ""} ${revealing ? "is-revealing" : ""}`} />
        </div>,
        document.body,
    );
}
