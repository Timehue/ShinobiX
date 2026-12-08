// Sound is on by default while a new player is in the Academy (the intro
// cinematic through graduation). See setAcademySoundDefault in pet-music.ts.
//
// iPhone: Safari mutes Web Audio while the ring/silent switch is on unless
// the page asks for a "playback" audio session (Safari 16.4+). The intro's
// ambience and cues are Web Audio, so a phone on silent heard nothing. We ask
// for playback only while sound is actually on, so a muted game never
// interrupts the player's own music.
import { useEffect } from "react";
import { isAudioMuted, setAcademySoundDefault, subscribeAudioMute } from "./pet-music";
import { isAcademyOnboardingActive } from "./onboarding-step";
import type { Character } from "../types/character";

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

export function syncPlaybackAudioSession(): void {
    if (typeof navigator === "undefined") return;
    const session = (navigator as AudioSessionNavigator).audioSession;
    if (!session) return;
    const wanted = isAudioMuted() ? "auto" : "playback";
    try {
        if (session.type !== wanted) session.type = wanted;
    } catch {
        // Older Safari exposes the object but rejects some types.
    }
}

/** True for a character that is still in the Academy flow. */
export function academySoundDefaultActive(step: Character["onboardingStep"] | null | undefined, hasCharacter: boolean): boolean {
    return hasCharacter && isAcademyOnboardingActive(step ?? null);
}

export function useAcademySoundDefault(step: Character["onboardingStep"] | null | undefined, hasCharacter: boolean): void {
    const active = academySoundDefaultActive(step, hasCharacter);
    useEffect(() => {
        setAcademySoundDefault(active);
        syncPlaybackAudioSession();
    }, [active]);
    useEffect(() => subscribeAudioMute(syncPlaybackAudioSession), []);
}

/** App's onboarding effects (moved out of App.tsx verbatim, plus the sound
 * default above). */
export function useAcademyOnboardingEffects(
    step: Character["onboardingStep"] | null | undefined,
    hasCharacter: boolean,
    loadCategory: (category: string) => Promise<void>,
): void {
    // The choose-your-companion overlay (onboardingStep === "starter") renders
    // starter portraits from sharedImages['pet:<id>'], but it's not a
    // 'pets'/'petArena' screen, so the screen→category effect never
    // hydrates the pet bucket for a brand-new player. Load it when the overlay
    // is active so the uploaded art shows instead of the emoji fallback.
    // Idempotent — loadCategory's loadedCatsRef guard skips a re-fetch.
    useEffect(() => {
        // academyIntro preloads a beat early so portraits are ready at "Begin".
        if (step === "starter" || step === "academyIntro" || step === "companionIntro") void loadCategory('pet');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step]);
    useAcademySoundDefault(step, hasCharacter);
}
