import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../types/character";
import { firstSessionQuiet, firstSessionQuietEndsAt } from "./first-session-quiet";

/**
 * Paces the AUTO-triggered story scenes (the Aura Sphere, creator visual
 * novels, village chapters and interludes). Scenes the player opens on
 * purpose (the Awakening Stone, a chapter chosen in the Story Hall) and
 * aftermaths of a fight they just won are not paced.
 *
 * Two rules, both pure presentation (opening a scene never pays or consumes
 * anything, so a held scene is only shown later, never lost):
 *  1. First-session hold: the Academy Trial lifts a new player to level 10,
 *     which qualifies the Aura Sphere and the first village chapters at once.
 *     They used to fire back to back right after the Academy. They now wait
 *     until the first field-journal step is done (at most 30 minutes; see
 *     first-session-quiet).
 *  2. One per visit: after an auto scene closes, the next one waits until the
 *     player leaves and then arrives back at the village or the Central Hub.
 *     Scenes no longer chain, and a held scene never ambushes the player on
 *     a screen they chose for something else (the Arena, a shop, the Story
 *     Hall archive, a fight).
 *
 * Returns true while auto scenes should wait.
 */
const SCENE_RELEASE_SCREENS = new Set(["village", "centralHub"]);
export function useStoryScenePacing(character: Character | null, screen: string, activeEventId: string | null): boolean {
    // Rule 1. Starts held (safe: a few ms at load) and is settled by timers,
    // never by reading the clock during render.
    const [quiet, setQuiet] = useState(true);
    const onboardingStep = character?.onboardingStep;
    const firstContract = character?.firstContract;
    useEffect(() => {
        const subject = { onboardingStep, firstContract } as Pick<Character, "onboardingStep" | "firstContract">;
        const settle = () => setQuiet(firstSessionQuiet(subject, Date.now()));
        const timers = [window.setTimeout(settle, 0)];
        const endsAt = firstSessionQuietEndsAt(subject);
        if (endsAt !== null && endsAt > Date.now()) timers.push(window.setTimeout(settle, endsAt - Date.now() + 250));
        return () => timers.forEach((timer) => window.clearTimeout(timer));
    }, [onboardingStep, firstContract]);

    // Rule 2. Derived during render (React's "store previous value" pattern):
    // when a scene closes, hold on the screen the player lands on; once they
    // have left it, release on the next village or Central Hub arrival.
    const [pace, setPace] = useState<ScenePace>({ eventId: activeEventId, holdScreen: null, left: false });
    const next = nextScenePace(pace, activeEventId, screen);
    if (next !== pace) setPace(next);
    return quiet || next.holdScreen !== null;
}

/**
 * The Compact reader's claim on the VN stage. Child layout effects claim the
 * reader before this commit's passive triggers run, so App's auto-scene effects
 * read the ref (synchronous) while render paths read the state. Queued
 * deliveries still use the ordinary release rules.
 */
export function useCompactSceneClaim() {
    const [compactSceneActive, setCompactSceneActive] = useState(false);
    const compactClaim = useRef(false);
    const onCompactSceneActive = useCallback((active: boolean) => {
        compactClaim.current = active;
        setCompactSceneActive(active);
    }, []);
    return { compactSceneActive, compactClaim, onCompactSceneActive };
}

export type ScenePace = { eventId: string | null; holdScreen: string | null; left: boolean };

/** Rule 2 as a pure step: returns `pace` itself when nothing changes. */
export function nextScenePace(pace: ScenePace, activeEventId: string | null, screen: string): ScenePace {
    if (pace.eventId !== activeEventId) {
        // A scene just closed (hold here) or a new one opened (nothing to hold).
        return { eventId: activeEventId, holdScreen: activeEventId === null ? screen : null, left: false };
    }
    if (pace.holdScreen === null) return pace;
    if (!pace.left && pace.holdScreen === screen) return pace;
    if (SCENE_RELEASE_SCREENS.has(screen)) return { ...pace, holdScreen: null, left: false };
    return pace.left ? pace : { ...pace, left: true };
}
