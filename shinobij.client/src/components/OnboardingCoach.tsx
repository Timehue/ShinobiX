/*
 * OnboardingCoach - the forced first-session "Academy Path" shown to brand-new
 * shinobi. Every beat advances on the REAL action (teach-by-doing), never a
 * click-through, and the player can always Skip. Canonical flow:
 *
 *   academyIntro  -> choose a vow and companion, then meet the guide in the village
 *   inventory     -> equip both starter gear pieces
 *   academySpar   -> the first win reveals a Hollow Gate omen
 *   cafeteria     -> recover to full HP
 *   training      -> start the first stat training
 *   jutsu         -> learn a technique beyond the starter set
 *   jutsuLoadout  -> equip four distinct jutsu
 *   firstMission  -> claim first mission; advances when academyTrialClaimed
 *   logbook       -> open Logbook; advances when the Logbook is opened
 *   sectorReturn  -> follow foxfire to a numbered sector, acknowledge the authored
 *                    Hollow Gate trace (then latch academySectorVisited), and return
 *                    for the village-specific Field Seal ceremony. Choosing a real
 *                    next activity advances to "done". The trace and seal are
 *                    persisted, so refreshes resume the current narrative beat.
 *
 * The chosen companion IS the guide, presented as a talking character: the
 * pet's full-body 2.5D pose standee (the coliseum cutout art via petPoseImage)
 * stands beside a speech bubble with a typewriter line — not a flat menu bar.
 * guidePet is resolved by App from activePetId; with no pet (skipped grant /
 * legacy save) the bubble runs alone under a plain "Academy Guide" label.
 *
 * State lives on character.onboardingStep (persisted, normalized via
 * normalizeOnboardingStep so legacy "spar"/"tour"/"storyUnlocked" saves keep
 * working). Rendered as an overlay alongside the ProfessionPicker in App.tsx.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "../lib/useBodyScrollLock";
import { observeServerDeadline } from "../lib/server-clock";
import { useLiveVitals } from "../lib/idle-vitals-store";
import {
    ACADEMY_STARTER_GEAR_TARGET,
    academyEquippedItemCount,
    academyStepAfterLoadout,
    academyStepAfterRecovery,
    hasAcademyJutsuLoadoutComplete,
    hasAcademyStarterGearEquipped,
    hasAcademyTrainedExtraJutsu,
    normalizeOnboardingStep,
} from "../lib/onboarding-step";
import { companionStepMeta } from "../lib/journey-guide";
import { trainingRecommendation } from "../lib/training-recommendation";
import { useAcademyGuideVisibility } from "../lib/use-academy-guide-visibility";
import type { SavedBloodline } from "../types/combat";
import { academyStoryMomentFor, academyVowDefinition } from "../lib/academy-narrative";
import { commitAcademyNarrativeAction, type AcademyNarrativeAction } from "../lib/academy-narrative-api";
import { petPoseImage } from "../lib/pet-battle-anim";
import { requestAcademyTrailFocus } from "../lib/academy-trail-focus";
import { ACADEMY_EXPLORE_EVENT, reportAcademyBearArrived, setAcademyAmbushActive, setAcademyExploreCue, setAcademyFirstTripQuiet, useAcademyBearArrived } from "../lib/academy-explore-cue";
import { prefersReducedMotion } from "../lib/device-tier";
import { preloadAcademyStepScreens } from "../lib/academy-screen-preload";
import type { Pet } from "../types/pet";
import type { Character, Screen } from "../App";
import type { VersionedCharacterCommit } from "../types/character";
import { AcademyFieldTrace, AcademyReturnCeremony, AcademySparOmen } from "./AcademyStoryMoments";
import { ACADEMY_BEAR_CHARGE_FALLBACK_MS, academyAmbushDue } from "../lib/academy-ambush";
import "./onboarding-coach.css";

// The bear fight pulls in the whole Showdown renderer; load it only when due.
const AcademyAmbush = lazy(() => import("./AcademyAmbush").then((m) => ({ default: m.AcademyAmbush })));

function TutorialCompanionModel({
    fallbackSrc,
    className,
    label,
}: {
    fallbackSrc: string;
    className: string;
    label: string;
}) {
    return (
        <img
            className={`${className} coach-guide-pet-fallback`}
            src={fallbackSrc}
            alt={label}
        />
    );
}

const overlayStyle: React.CSSProperties = {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.72)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 9000,
    padding: 16,
};

const cardStyle: React.CSSProperties = {
    maxWidth: 460,
    width: "100%",
    maxHeight: "86vh",
    overflowY: "auto",
    textAlign: "center",
};

// Fixed anchor for the talking-companion banner. Centered like the old pill
// bar (the left edge belongs to the desktop profile rail, z 10000 > our 9000);
// index.css's `.onboarding-coach-banner` mobile override lifts `bottom` above
// the bottom nav.
const guideWrapStyle: React.CSSProperties = {
    position: "fixed",
    left: "50%",
    bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
    transform: "translateX(-50%)",
    maxWidth: 620,
    width: "calc(100% - 24px)",
    zIndex: 9000,
};

// The World Map chip shares the banner's anchor but sizes to its content, so a
// narrow phone wraps its buttons onto a second row instead of clipping them.
const trailChipWrapStyle: React.CSSProperties = {
    ...guideWrapStyle,
    width: "max-content",
    maxWidth: "calc(100% - 16px)",
};

const skipStyle: React.CSSProperties = {
    background: "none",
    border: "none",
    color: "#9ca3af",
    textDecoration: "underline",
    cursor: "pointer",
    fontSize: 12,
    marginLeft: "auto",
};

export function OnboardingCoach({
    character: committedCharacter,
    savedBloodlines = [],
    screen,
    activeTraining,
    currentSector,
    guidePet = null,
    sharedImages = {},
    setScreen,
    onReturnToVillage,
    updateCharacter,
    onVersionedCharacter,
    commitNarrativeAction,
    onStartSpar,
    onOpenAwakening,
}: {
    character: Character;
    savedBloodlines?: SavedBloodline[];
    screen: Screen;
    activeTraining: unknown;
    currentSector: number;
    guidePet?: Pet | null;
    sharedImages?: Record<string, string>;
    setScreen: (s: Screen) => void;
    onReturnToVillage?: () => void;
    updateCharacter: (c: Character) => void;
    onVersionedCharacter?: VersionedCharacterCommit;
    commitNarrativeAction?: (action: AcademyNarrativeAction, sector?: number, route?: import('../../../shared/first-contract').FirstContractRoute) => Promise<void>;
    onStartSpar: () => void | Promise<void>;
    onOpenAwakening?: (character: Character) => void;
}) {
    // The "rest until healed" step advances on full HP, so it follows idle regen as it ticks, not App's next render.
    const character = useLiveVitals(committedCharacter);
    const step = normalizeOnboardingStep(character.onboardingStep);
    const coachMeta = companionStepMeta(step);
    const [confirmingSkip, setConfirmingSkip] = useState(false);
    const [skipBusy, setSkipBusy] = useState(false);
    const [skipError, setSkipError] = useState("");
    const skipDismissed = useRef(false);
    const skipPending = useRef(false);
    const [sparBusy, setSparBusy] = useState(false);
    const sparPending = useRef(false);
    const jutsuBaselineRef = useRef<{ name: string; ids: Set<string> } | null>(null);
    const reduced = prefersReducedMotion();
    const persistNarrativeAction = async (action: AcademyNarrativeAction, sector?: number, route?: import('../../../shared/first-contract').FirstContractRoute): Promise<void> => {
        if (skipBusy) throw new Error("Your Academy choice is still saving.");
        if (commitNarrativeAction) {
            await commitNarrativeAction(action, sector, route);
            return;
        }
        const result = await commitAcademyNarrativeAction(character.name, action, sector, route);
        if (!onVersionedCharacter?.(result.character, result._saveVersion)) {
            throw new Error("A newer Academy save is already active. Reopen this moment and try again.");
        }
    };

    // Fetch the next tutorial screens while the player reads this step.
    useEffect(() => preloadAcademyStepScreens(step), [step]);

    useEffect(() => {
        if (step === "training" && activeTraining) {
            updateCharacter({ ...character, onboardingStep: "jutsu" });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, activeTraining]);

    useEffect(() => {
        if (step !== "jutsu") {
            jutsuBaselineRef.current = null;
            return;
        }
        if (jutsuBaselineRef.current?.name !== character.name) {
            const moves = Array.isArray(character.jutsuMastery) ? character.jutsuMastery : [];
            jutsuBaselineRef.current = { name: character.name, ids: new Set(moves.map(move => move?.jutsuId)) };
        }
        if (hasAcademyTrainedExtraJutsu(character, jutsuBaselineRef.current.ids)) {
            updateCharacter({ ...character, onboardingStep: "jutsuLoadout" });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, character.name, character.bloodline, character.jutsuMastery]);

    useEffect(() => {
        if (step === "jutsuLoadout" && hasAcademyJutsuLoadoutComplete(character)) {
            updateCharacter({ ...character, onboardingStep: academyStepAfterLoadout(character) });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, character.equippedJutsuIds, character.academySparClaimed]);

    useEffect(() => {
        if (step === "inventory" && hasAcademyStarterGearEquipped(character.equipment)) {
            updateCharacter({ ...character, onboardingStep: "academySpar" });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, character.equipment]);

    useEffect(() => {
        if (step === "cafeteria" && character.academyIncidentSeen && character.hp >= character.maxHp) {
            updateCharacter({ ...character, onboardingStep: academyStepAfterRecovery(character) });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, character.academyIncidentSeen, character.hp, character.maxHp]);

    useEffect(() => {
        if (step === "firstMission" && character.academyTrialClaimed) {
            updateCharacter({ ...character, onboardingStep: "logbook" });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, character.academyTrialClaimed]);

    const logbookCommitInFlight = useRef(false);
    const [logbookError, setLogbookError] = useState("");
    const [logbookBusy, setLogbookBusy] = useState(false);
    const saveLogbook = () => {
        if (step !== "logbook" || screen !== "logbook" || logbookCommitInFlight.current || skipBusy) return;
        logbookCommitInFlight.current = true;
        setLogbookBusy(true);
        setLogbookError("");
        void persistNarrativeAction("logbook")
            .catch((error) => setLogbookError(error instanceof Error ? error.message : "The Academy Logbook step could not be saved."))
            .finally(() => { logbookCommitInFlight.current = false; setLogbookBusy(false); });
    };
    useEffect(() => {
        saveLogbook();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, screen]);

    // A knocked-out player gets the non-blocking banner instead of the spar modal (see
    // the academySpar branch below), so they must keep page scroll — the Hospital's free
    // checkout button sits below the fold on a phone, and locking scroll here would put
    // the one recovery action out of reach.
    const sparKnockedOut = character.hospitalized === true || character.hp <= 0;
    useBodyScrollLock(confirmingSkip || (step === "academySpar" && !sparKnockedOut));

    // The first 15-minute training usually finishes mid-tutorial, and nothing
    // said so until the field journal after the Academy. Flip a flag when the
    // timer ends (one timeout, no per-second re-render of the coach).
    const trainingEndsAt = Number((activeTraining as { endsAt?: unknown } | null)?.endsAt) || 0;
    const [trainingReadyAt, setTrainingReadyAt] = useState(0);
    useEffect(() => observeServerDeadline(trainingEndsAt, ready => {
        setTrainingReadyAt(ready ? trainingEndsAt : 0);
    }), [trainingEndsAt]);
    const trainingReady = trainingEndsAt > 0 && trainingReadyAt === trainingEndsAt;

    // First sector visit: arriving lights the sector HUD's Explore button, and
    // pressing it uncovers the trace. Remembered per sector for this session
    // only; a refresh simply asks for Explore again.
    const [traceSearchedSector, setTraceSearchedSector] = useState<number | null>(null);
    const traceSearched = traceSearchedSector === currentSector;
    // The Crystal Bear charges first (AcademyAmbush). Explore waits until the
    // fight is over and the companion has said to look around.
    // ambushClosed: the player has closed the last card. It holds even if the
    // save that clears the bear was lost, so the cards can never trap them.
    const [ambushClosed, setAmbushClosed] = useState(false);
    const ambushDue = !ambushClosed && academyAmbushDue({ character, screen, currentSector, hasCompanion: Boolean(guidePet) });
    const [ambushAftermath, setAmbushAftermath] = useState(false);
    const ambushShowing = ambushDue || ambushAftermath;
    const awaitingExplore = step === "sectorReturn" && screen === "worldMap" && currentSector >= 1
        && !character.academySectorVisited && !traceSearched && !ambushShowing;
    // Road hostiles stand down for the whole first trip: the bear, Explore, the
    // trace, and the walk home. They come back once the Field Seal is accepted.
    const firstTripQuiet = step === "sectorReturn" && screen === "worldMap" && currentSector >= 1 && !character.academyFieldSeal;
    useEffect(() => {
        setAcademyFirstTripQuiet(firstTripQuiet);
        return () => setAcademyFirstTripQuiet(false);
    }, [firstTripQuiet]);
    // The World Map runs the bear at the player first; the fight opens when it
    // reaches them, or after a short wait if the charge cannot be shown.
    const bearArrived = useAcademyBearArrived();
    const ambushCharging = ambushDue && !bearArrived;
    useEffect(() => {
        setAcademyAmbushActive(ambushShowing);
        if (!ambushShowing) return;
        const fallback = window.setTimeout(reportAcademyBearArrived, ACADEMY_BEAR_CHARGE_FALLBACK_MS);
        return () => { window.clearTimeout(fallback); setAcademyAmbushActive(false); };
    }, [ambushShowing]);
    useEffect(() => {
        setAcademyExploreCue(awaitingExplore);
        if (!awaitingExplore) return;
        const onExplore = () => setTraceSearchedSector(currentSector);
        window.addEventListener(ACADEMY_EXPLORE_EVENT, onExplore);
        return () => {
            window.removeEventListener(ACADEMY_EXPLORE_EVENT, onExplore);
            setAcademyExploreCue(false);
        };
    }, [awaitingExplore, currentSector]);

    const storyMoment = academyStoryMomentFor({
        step,
        screen,
        currentSector,
        incidentSeen: Boolean(character.academyIncidentSeen),
        sectorVisited: Boolean(character.academySectorVisited),
        traceSearched,
    });
    const showSparOmen = storyMoment === "sparOmen";
    const showFieldTrace = storyMoment === "fieldTrace";
    const showReturnCeremony = storyMoment === "returnCeremony";

    // While the bottom coaching banner is on screen, reserve space under the
    // scroll area on mobile so the current screen's OWN bottom controls (e.g.
    // Training's timer tiles) sit ABOVE the banner — visible and tappable, not
    // hidden behind it. The modal steps (spar / skip-confirm) don't need it.
    const bannerVisible =
        !confirmingSkip && !showSparOmen && !showFieldTrace && !showReturnCeremony &&
        (step === "training" || step === "jutsu" || step === "jutsuLoadout" ||
         step === "inventory" || step === "cafeteria" || step === "firstMission" ||
         step === "logbook" || step === "sectorReturn" ||
         (step === "academySpar" && sparKnockedOut));
    useAcademyGuideVisibility(bannerVisible, screen, step);
    useEffect(() => {
        if (!bannerVisible) return;
        document.body.classList.add("coach-banner-open");
        const guide = document.querySelector<HTMLElement>(".onboarding-coach-banner");
        const reserveSpace = () => {
            if (!guide) return;
            const clearance = Math.ceil(window.innerHeight - guide.getBoundingClientRect().top + 12);
            document.documentElement.style.setProperty("--academy-guide-clearance", `${clearance}px`);
        };
        const observer = new ResizeObserver(reserveSpace);
        if (guide) observer.observe(guide);
        const notice = document.querySelector(".storage-notice");
        if (notice) observer.observe(notice);
        window.addEventListener("resize", reserveSpace);
        reserveSpace();
        return () => {
            document.body.classList.remove("coach-banner-open");
            document.documentElement.style.removeProperty("--academy-guide-clearance");
            observer.disconnect();
            window.removeEventListener("resize", reserveSpace);
        };
    }, [bannerVisible, screen, step]);

    // Bring an off-screen Academy target into view after navigation. Observe for
    // late targets as well: lazy screen chunks can take longer than one timeout,
    // and the Hospital swaps its countdown for the free-checkout button after a
    // minute. Screens may expose several valid actions, but only one should opt
    // into preferred auto-scroll.
    useEffect(() => {
        if (!bannerVisible) return;
        const screenOwnsTarget =
            (step === "training" && screen === "training")
            || (step === "jutsu" && screen === "jutsuTraining")
            || (step === "jutsuLoadout" && screen === "profile")
            || (step === "inventory" && screen === "inventory")
            || (step === "academySpar" && sparKnockedOut && screen === "hospital")
            || (step === "cafeteria" && screen === "cafeteria")
            || (step === "firstMission" && screen === "missions")
            || (step === "sectorReturn" && !character.academySectorVisited && screen === "worldMap");
        if (!screenOwnsTarget) return;
        let observer: MutationObserver | null = null;
        let observedTarget: HTMLElement | undefined;
        const layoutObserver = new ResizeObserver(() => { revealTarget(); });
        const revealTarget = () => {
            const targets = Array.from(document.querySelectorAll<HTMLElement>(
                ".academy-click-target[data-academy-autoscroll='true']",
            )).filter((candidate) => candidate.offsetParent !== null);
            const target = targets[0];
            if (!target) return false;
            if (target !== observedTarget) {
                if (observedTarget) layoutObserver.unobserve(observedTarget);
                observedTarget = target;
            }
            for (const candidate of targets) layoutObserver.observe(candidate);
            // Some lessons require more than one action (the two starter gear
            // pieces, for example). Keep the whole highlighted group clear of
            // the guide instead of revealing only its first member and leaving
            // a later action trapped beneath the banner.
            const rects = targets.map((candidate) => candidate.getBoundingClientRect());
            const rect = {
                top: Math.min(...rects.map((bounds) => bounds.top)),
                bottom: Math.max(...rects.map((bounds) => bounds.bottom)),
                left: Math.min(...rects.map((bounds) => bounds.left)),
                right: Math.max(...rects.map((bounds) => bounds.right)),
                get height() { return this.bottom - this.top; },
            };
            // Measure the banner rather than assume it. Its height follows the
            // length of the current coaching line — 148px to 218px at 390x844 —
            // and on a phone it floats ~80px above the viewport bottom, so it
            // owns 228-298px of screen. The flat 180px reserve this used to
            // subtract could therefore call a target "comfortably visible"
            // while the speech bubble was sitting directly on top of it: the
            // same failure as the bubble covering the Inventory popup's Equip
            // button, arrived at by scroll position instead of by z-index.
            const bannerTop = document
                .querySelector<HTMLElement>(".onboarding-coach-banner")
                ?.getBoundingClientRect().top ?? window.innerHeight - 180;
            // Clamped so a banner taller than the viewport (or one not mounted
            // yet) degrades to "scroll it to the middle", never to a dead zone.
            const clearOfBanner = Math.max(120, Math.min(window.innerHeight - 16, bannerTop - 12));
            const hudBottom = document.querySelector<HTMLElement>(".mobile-top-hud")?.getBoundingClientRect().bottom ?? 0;
            const clearTop = Math.max(16, hudBottom + 12);
            const comfortablyVisible = rect.top >= clearTop
                && rect.bottom <= clearOfBanner
                && rect.left >= 16
                && rect.right <= window.innerWidth - 16;
            if (!comfortablyVisible) {
                target.scrollIntoView({ behavior: "instant", block: "center" });
                // Viewport-centering alone can put a tall target behind the
                // guide. Center in the space between the mobile HUD and guide,
                // allowing nested scroll areas to pass any remaining movement
                // to their parent when they reach a scroll limit.
                for (let parent = target.parentElement; parent; parent = parent.parentElement) {
                    // The document still scrolls when its computed overflow is
                    // visible, unlike an ordinary nested container.
                    if (parent.scrollHeight <= parent.clientHeight || (parent !== document.scrollingElement && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY))) continue;
                    const bounds = targets.map((candidate) => candidate.getBoundingClientRect());
                    const groupTop = Math.min(...bounds.map((item) => item.top));
                    const groupBottom = Math.max(...bounds.map((item) => item.bottom));
                    const groupHeight = groupBottom - groupTop;
                    const desiredTop = Math.max(clearTop, (clearTop + clearOfBanner - groupHeight) / 2);
                    parent.scrollTop += groupTop - desiredTop;
                    const moved = targets.map((candidate) => candidate.getBoundingClientRect());
                    if (Math.min(...moved.map((item) => item.top)) >= clearTop
                        && Math.max(...moved.map((item) => item.bottom)) <= clearOfBanner) break;
                }
            }
            return true;
        };
        const guideElement = document.querySelector(".onboarding-coach-banner");
        const noticeElement = document.querySelector(".storage-notice");
        if (guideElement) layoutObserver.observe(guideElement);
        if (noticeElement) layoutObserver.observe(noticeElement);
        observer = new MutationObserver(() => {
            if (revealTarget()) observer?.disconnect();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        const timeout = window.setTimeout(() => {
            if (revealTarget()) observer?.disconnect();
        }, 180);
        // A rotation can move a previously revealed target behind the guide.
        // Recheck after responsive layout settles, without fighting user scroll.
        let resizeTimeout: number | undefined;
        const revealAfterResize = () => {
            window.clearTimeout(resizeTimeout);
            resizeTimeout = window.setTimeout(revealTarget, 180);
        };
        window.addEventListener("resize", revealAfterResize);
        // Dialog scroll-lock restoration can move the stat back under the guide.
        // Re-aim once when a dialog closes, never on ordinary user scrolling.
        let modalWasOpen = document.body.classList.contains("ui-scroll-locked");
        const modalObserver = new MutationObserver(() => {
            const modalOpen = document.body.classList.contains("ui-scroll-locked");
            if (modalWasOpen && !modalOpen) revealAfterResize();
            modalWasOpen = modalOpen;
        });
        modalObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
        return () => {
            window.clearTimeout(timeout);
            window.clearTimeout(resizeTimeout);
            window.removeEventListener("resize", revealAfterResize);
            modalObserver.disconnect();
            observer?.disconnect();
            layoutObserver.disconnect();
        };
    // awaitingExplore re-arms the reveal on arrival: the map pin target gives
    // way to the sector HUD's Explore button without any screen change.
    }, [awaitingExplore, bannerVisible, character.academySectorVisited, reduced, screen, sparKnockedOut, step]);

    // The field discovery, not merely arriving on a map tile, commits this
    // milestone. That keeps the final route authored while remaining refresh-safe.
    const visitedSector = Boolean(character.academySectorVisited);
    const vow = academyVowDefinition(character.academyVow);

    // The companion's coaching line for the current banner step. Plain strings
    // so the speech-bubble typewriter can slice them.
    const bannerText: string | null = (() => {
        switch (step) {
            // One or two short sentences each. A first-time streamer quit on
            // these screens saying the opening "feels like work"; the screen's
            // gold pulse already shows WHERE, so the line only says WHAT.
            case "training": return `Start training ${trainingRecommendation(character, savedBloodlines).label}. It keeps running while we go.`;
            case "jutsu": return "Learn the glowing jutsu. The first level is free.";
            case "jutsuLoadout": {
                // Every new character starts with 20 unspent stat points, and
                // this beat is on the Profile screen where they are spent.
                const points = Math.max(0, Math.floor(Number(character.unspentStats) || 0));
                return points > 0
                    ? `Put your new jutsu on your battle bar. Spend your ${points} free stat point${points === 1 ? "" : "s"} here too.`
                    : "Put your new jutsu on your battle bar.";
            }
            case "inventory": {
                const equipped = academyEquippedItemCount(character.equipment);
                return `Put on your kunai and vest, then we fight. ${Math.min(equipped, ACADEMY_STARTER_GEAR_TARGET)} of ${ACADEMY_STARTER_GEAR_TARGET} on.`;
            }
            case "academySpar": return "You're knocked out. Rest in the Hospital until checkout is free.";
            case "cafeteria": return character.hp >= character.maxHp
                ? "You're at full HP. Let's keep going."
                : "Eat at the Noodle Den to get your HP back.";
            case "firstMission": return "Claim your Academy Trial reward. That dummy knew your vow. How?";
            case "logbook": return screen === "logbook"
                ? logbookError || "Recording this step in your Logbook…"
                : "Open your Logbook. It always shows your next goal.";
            case "sectorReturn": return visitedSector
                ? "We found the Gate's mark. Let's go home and report it."
                : awaitingExplore
                    ? `Press Explore to search Sector ${currentSector}.`
                    : "Follow the foxfire on the World Map to any numbered sector.";
            default: return null;
        }
    })();

    // Speech-bubble typewriter, keyed to the line it belongs to (same
    // interval-only pattern as the intro cinematic — no setState in the effect
    // body). Step changes re-type; reduced motion shows lines whole.
    const [typed, setTyped] = useState<{ text: string; count: number }>({ text: "", count: 0 });
    useEffect(() => {
        if (!bannerText || reduced) return;
        let c = 0;
        const id = window.setInterval(() => {
            c = Math.min(bannerText.length, c + 2);
            setTyped({ text: bannerText, count: c });
            if (c >= bannerText.length) window.clearInterval(id);
        }, 18);
        return () => window.clearInterval(id);
    }, [bannerText, reduced]);
    const typedCount = !bannerText || reduced
        ? bannerText?.length ?? 0
        : typed.text === bannerText ? typed.count : 0;

    // academyIntro/starter/companionIntro belong to the intro cinematic and
    // the companion's village-intro beat, not the coach.
    if (step === "done" || step === "starter" || step === "academyIntro" || step === "companionIntro") return null;

    // Skipping wipes the WHOLE tutorial, so it always goes through a confirm —
    // an accidental tap (e.g. reaching for a control the banner overlaps on
    // mobile) must never silently end onboarding.
    const doSkip = async () => {
        if (skipPending.current || logbookCommitInFlight.current) return;
        skipPending.current = true;
        setSkipError("");
        setSkipBusy(true);
        try {
            await persistNarrativeAction("skip");
            setConfirmingSkip(false);
        } catch (error) {
            const message = error instanceof Error ? error.message : "The Academy choice could not be saved. Try again.";
            if (skipDismissed.current) alert(message);
            else setSkipError(message);
        } finally {
            skipPending.current = false;
            setSkipBusy(false);
        }
    };
    const beginSpar = async () => {
        if (sparPending.current) return;
        sparPending.current = true;
        setSparBusy(true);
        try {
            await onStartSpar();
        } finally {
            sparPending.current = false;
            setSparBusy(false);
        }
    };
    const requestSkip = () => {
        skipDismissed.current = false;
        setSkipError("");
        setConfirmingSkip(true);
    };
    const dismissSkip = () => {
        skipDismissed.current = true;
        setConfirmingSkip(false);
    };
    const guideArt = guidePet ? petPoseImage(guidePet, sharedImages) : "";
    const guideLabel = guidePet ? `${guidePet.name}, your companion` : "Academy Guide";
    const guideProgressLabel = coachMeta
        ? `${guideLabel} · Step ${coachMeta.current.index}/${coachMeta.totalCount}`
        : guideLabel;
    const guideProgressPercent = coachMeta
        ? Math.round((coachMeta.completedCount / coachMeta.totalCount) * 100)
        : 0;
    const talking = bannerText !== null && typedCount < bannerText.length;

    if (confirmingSkip) {
        return createPortal(
            <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="skip-academy-title"
                onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); dismissSkip(); } }}>
                <div className="card" style={{ ...cardStyle, maxWidth: 380 }}>
                    <h2 id="skip-academy-title" style={{ marginTop: 0 }}>Skip the Academy tutorial?</h2>
                    <p style={{ lineHeight: 1.5, color: "var(--slate-300)" }}>
                        {skipBusy ? "Your choice has been sent. Closing this window won't cancel it." : <>
                            You can&apos;t restart the tutorial.
                            {!character.academyTrialClaimed && " You give up the Academy Trial's ryo."}
                            {character.level < 10 && " You give up the graduation boost to level 10."}
                        </>}
                    </p>
                    {skipError && <p role="alert">{skipError}</p>}
                    <button type="button" autoFocus className="start-primary-btn" style={{ width: "100%" }} onClick={dismissSkip}>
                        {skipBusy ? "Close" : "Keep going"}
                    </button>
                    <button disabled={skipBusy || logbookBusy} style={{ ...skipStyle, marginLeft: 0, marginTop: 10, display: "inline-block" }} onClick={() => { void doSkip(); }}>
                        {skipBusy || logbookBusy ? "Saving…" : "Yes, skip the tutorial"}
                    </button>
                </div>
            </div>,
            document.body,
        );
    }

    if (showSparOmen) {
        return (
            <AcademySparOmen
                character={character}
                guidePet={guidePet}
                sharedImages={sharedImages}
                commitMilestone={persistNarrativeAction}
                onSkip={requestSkip}
            />
        );
    }

    // While the bear is still running in, the World Map chip below carries the warning.
    if (ambushShowing && !ambushCharging && step === "sectorReturn") {
        return (
            <Suspense fallback={null}>
                <AcademyAmbush
                    character={character}
                    guidePet={guidePet}
                    sharedImages={sharedImages}
                    onVersionedCharacter={(next, version) => {
                        // Hold the aftermath card open across the save that
                        // clears the ambush, so the popup is not cut short.
                        if (next.academyAmbushCleared) setAmbushAftermath(true);
                        return onVersionedCharacter?.(next, version) ?? false;
                    }}
                    onDone={() => { setAmbushAftermath(false); setAmbushClosed(true); }}
                />
            </Suspense>
        );
    }

    if (showFieldTrace) {
        return (
            <AcademyFieldTrace
                character={character}
                currentSector={currentSector}
                guidePet={guidePet}
                sharedImages={sharedImages}
                commitMilestone={persistNarrativeAction}
                onSkip={requestSkip}
            />
        );
    }

    if (showReturnCeremony) {
        return (
            <AcademyReturnCeremony
                character={character}
                guidePet={guidePet}
                sharedImages={sharedImages}
                setScreen={setScreen}
                onOpenAwakening={() => onOpenAwakening?.(character)}
                commitMilestone={persistNarrativeAction}
                onSkip={requestSkip}
            />
        );
    }

    // The talking-companion banner: pet standee + speech bubble + actions.
    const renderGuideBanner = (action?: React.ReactNode) => createPortal(
        <div className="onboarding-coach-banner coach-guide" style={guideWrapStyle}>
            {guideArt && guidePet && (
                <TutorialCompanionModel
                    fallbackSrc={guideArt}
                    label={`${guidePet.name}, your Academy guide`}
                    className={`coach-guide-pet ${talking ? "is-talking" : ""}`}
                />
            )}
            <div className="coach-guide-bubble">
                <div className="coach-guide-head">
                    <span className="coach-guide-label">{guideProgressLabel}</span>
                    {/* Skip lives up here, clear of the primary button below, and
                        opens a confirm — so it can't be fat-fingered into ending
                        the whole tutorial. */}
                    <button className="coach-skip-link" onClick={requestSkip}>Skip</button>
                </div>
                {coachMeta && (
                    <div
                        className="coach-guide-progress"
                        role="progressbar"
                        aria-label={`${coachMeta.completedCount} of ${coachMeta.totalCount} Academy steps complete`}
                        aria-valuemin={0}
                        aria-valuemax={coachMeta.totalCount}
                        aria-valuenow={coachMeta.completedCount}
                    >
                        <i style={{ width: `${guideProgressPercent}%` }} />
                    </div>
                )}
                <p className="coach-guide-line" aria-hidden="true">
                    {(bannerText ?? "").slice(0, typedCount)}
                </p>
                <span className="coach-guide-sr" aria-live="polite">{bannerText}</span>
                <span className="coach-guide-target-key" aria-hidden="true"><i /> Follow the gold pulse</span>
                {trainingReady && step !== "training" && screen !== "training" && (
                    <p className="coach-guide-next coach-guide-training-ready"><strong>Training done:</strong> collect it at the Training Grounds when you have a moment.</p>
                )}
                {action && <div className="coach-guide-actions">{action}</div>}
            </div>
        </div>,
        document.body,
    );

    // The World Map beat is the one screen where the bubble has nothing to say
    // that the map is not already saying: the target sector wears the pulsing
    // "Next · travel here" badge and the camera opens on it. On a phone the
    // 148-218px bubble sat over the bottom ~40% of the map viewport and hid the
    // region chips under it entirely, so here the banner collapses to a one-line
    // chip. "Find the trail" re-aims the camera for a player who panned away; it
    // never travels them (menus never move you). Same .onboarding-coach-banner
    // class, so the bottom-nav clearance, the dialog stand-down and the coach's
    // own reveal measurement all keep working unchanged.
    const renderTrailChip = () => createPortal(
        <div className="onboarding-coach-banner coach-trail-chip" style={trailChipWrapStyle} role="group" aria-label={guideProgressLabel}>
            <div className="coach-trail-chip-pill">
                {guideArt && guidePet && (
                    <img className="coach-trail-chip-pet" src={guideArt} alt="" />
                )}
                <p className="coach-trail-chip-line" aria-hidden="true">
                    <i /><span>{ambushCharging
                        ? "Look out! Something is running at us!"
                        : awaitingExplore
                        ? "Press Explore to search this sector."
                        : "Follow the foxfire to any numbered sector."}</span>
                </p>
                <span className="coach-guide-sr" aria-live="polite">{bannerText}</span>
                {!awaitingExplore && !ambushCharging && (
                    <button type="button" className="coach-trail-chip-find" onClick={requestAcademyTrailFocus}>Find the trail</button>
                )}
                <button type="button" className="coach-skip-link" onClick={requestSkip}>Skip</button>
            </div>
        </div>,
        document.body,
    );

    if (step === "training") {
        return renderGuideBanner(screen !== "training" && (
            <button className="start-primary-btn" onClick={() => setScreen("training")}>Go to Training Grounds</button>
        ));
    }

    if (step === "jutsu") {
        return renderGuideBanner(screen !== "jutsuTraining" && (
            <button className="start-primary-btn" onClick={() => setScreen("jutsuTraining")}>Go to Jutsu Training</button>
        ));
    }

    if (step === "jutsuLoadout") {
        return renderGuideBanner(screen !== "profile" && (
            <button className="start-primary-btn" onClick={() => setScreen("profile")}>Open Profile</button>
        ));
    }

    if (step === "inventory") {
        return renderGuideBanner(screen !== "inventory" && (
            <button className="start-primary-btn" onClick={() => setScreen("inventory")}>Open Inventory</button>
        ));
    }

    if (step === "academySpar") {
        // A knocked-out player cannot spar, so the blocking modal must stand down.
        //
        // Losing the spar itself no longer does this — a spar never hospitalizes
        // (api/missions/_ai-fight-outcome.ts sessionIsSpar) — but a player admitted
        // by any OTHER fight during this step still arrives here at 0 HP.
        //
        // This beat is the only hard full-screen overlay in onboarding, and an admitted
        // player returns to the village — where the modal covered everything again,
        // offering only "Begin Your First Spar" (which the server refuses while
        // admitted) or "Skip tutorial" (which permanently ends onboarding and forfeits
        // the Academy Trial). Hospitalized players do not regen, the one recovery hint
        // lives in the Daily Briefing (suppressed for the whole tutorial), and paid
        // discharge costs 2,500 ryo against 100 starting ryo. So the only exit was to
        // abandon the tutorial.
        //
        // Falling back to the NON-blocking banner is what actually unsticks it: the modal
        // is `position: fixed; inset: 0`, so it also covered the Hospital screen the
        // player needed to reach. The banner leaves the Hospital usable (the free
        // 60-second checkout is there), and once HP is back the modal returns for the spar.
        if (sparKnockedOut) {
            return renderGuideBanner(screen !== "hospital" && (
                <button className="start-primary-btn" onClick={() => setScreen("hospital")}>Go to Hospital</button>
            ));
        }
        return createPortal(
            <div style={overlayStyle}>
                <div className="card" style={cardStyle}>
                    {guideArt && guidePet && (
                        <TutorialCompanionModel
                            fallbackSrc={guideArt}
                            label={`${guidePet.name}, your Academy sparring guide`}
                            className="coach-guide-pet coach-guide-pet-modal"
                        />
                    )}
                    <div style={{ color: "var(--gold)", fontWeight: 800, fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 8 }}>
                        {guideProgressLabel}
                    </div>
                    <h2 style={{ marginTop: 0 }}>The Resonance Trial</h2>
                    {/* Kept short: the fight's own guide teaches Move, jutsu and
                        targeting at the moment each one is needed. */}
                    {/* No stat-point detour here any more: the spar is now the
                        first coach beat, and the dummy is tuned for a fresh
                        level-1 kit. Points are pointed out on the Profile beat. */}
                    <p style={{ lineHeight: 1.5 }}>
                        Knock the training dummy&apos;s <strong>HP</strong> to zero.
                        I&apos;ll show you each move as we go. <em>“{vow.quote}”</em>
                    </p>
                    <button
                        className="start-primary-btn academy-click-target"
                        data-academy-hint="Next · begin trial"
                        style={{ width: "100%" }}
                        disabled={sparBusy}
                        aria-busy={sparBusy}
                        onClick={beginSpar}
                    >
                        {sparBusy ? "Starting trial…" : "Begin the Resonance Trial"}
                    </button>
                    <button disabled={sparBusy} style={{ ...skipStyle, marginLeft: 0, marginTop: 10, display: "inline-block" }} onClick={requestSkip}>
                        Skip tutorial
                    </button>
                </div>
            </div>,
            document.body,
        );
    }

    if (step === "cafeteria") {
        return renderGuideBanner(screen !== "cafeteria" && (
            <button className="start-primary-btn" onClick={() => setScreen("cafeteria")}>Go to Noodle Den</button>
        ));
    }

    if (step === "firstMission") {
        return renderGuideBanner(screen !== "missions" && (
            <button className="start-primary-btn" onClick={() => setScreen("missions")}>Go to Mission Hall</button>
        ));
    }

    if (step === "logbook") {
        if (screen === "logbook") return renderGuideBanner(logbookError && (
            <button type="button" className="start-primary-btn" aria-label="Retry Logbook save" aria-busy={logbookBusy} disabled={logbookBusy || skipBusy} onClick={saveLogbook}>Retry Logbook save</button>
        ));
        return renderGuideBanner(
            <button className="start-primary-btn" onClick={() => setScreen("logbook")}>Open Logbook</button>
        );
    }

    if (step === "sectorReturn") {
        if (!visitedSector && screen === "worldMap") return renderTrailChip();
        return renderGuideBanner(
            <>
                {!visitedSector && (
                    <button className="start-primary-btn" onClick={() => setScreen("worldMap")}>Open World Map</button>
                )}
                {visitedSector && (
                    <button className="start-primary-btn" onClick={() => { if (onReturnToVillage) onReturnToVillage(); else setScreen("village"); }}>Return to village</button>
                )}
            </>,
        );
    }

    return null;
}
