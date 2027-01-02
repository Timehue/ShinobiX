/*
 * Sealed-fight presence — "is a server-authoritative fight on screen right now?"
 *
 * Both sealed hosts (components/StoryBossFightHost, components/AiFightHost) render
 * their fight in a BODY PORTAL, so App's `screen` never moves while one is up and
 * every screen-keyed guard reads back "not in a battle". That is how a story
 * chapter's own VN re-opened on top of the boss fight it had just launched: the
 * auto-trigger effect saw `screen === "village"`, re-offered the still-unconsumed
 * chapter (only a boss WIN consumes it), and painted over the live fight at
 * z-index 1000000. Picking a lane again simply restarted the loop, and Skip — the
 * one control that dismisses a scene for the session — revealed the battle that had
 * been running underneath all along. That is the reported "the visual novels just
 * repeat, and then Skip takes you to the battle".
 *
 * Two readings of the same fact, deliberately:
 *   • `engagedRef` — synchronous truth. A host announces from a CHILD effect, and
 *     React flushes child effects before the parent's in the same commit, so the
 *     App effect that would re-open the VN already sees the fight engaged. State
 *     cannot do this: it lands one render late, and one render late is exactly the
 *     window a launch opens.
 *   • `sealedFightOpen` — the render/dependency-visible mirror, so an effect gated
 *     on it re-runs when the fight ends and a genuinely pending scene can fire.
 *
 * Hosts announce from ACCEPTANCE, not from the opened session: the sealed start is
 * a network round-trip, and the VN trigger fires inside it.
 *
 * The AI host also claims a fight while its refresh-recovery probe is pending,
 * from the first account render, so a passive trigger cannot paint over (or
 * navigate away from) a fight that is about to resume. The host is code-split
 * (components/fight-hosts.ts), so until it has announced once, a loaded account
 * reads as that same claim. Its mount announces at once and takes over; nothing
 * changes once it has.
 *
 * That recovery claim is a guess, not a fight. It holds passive triggers back, but
 * it must not refuse navigation: for the second or two after a load, a tap or an
 * automatic return (the hospital sending a discharged player home) used to get
 * "Finish this fight before you leave." with no fight anywhere. `lockedRef` is the
 * reading for navigation: true only for a fight that was accepted or is on screen.
 * A fight the probe does find opens in its body portal over whatever screen is up.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";

export type SealedFightPresence = {
    /** A story-lane sealed fight (chapter boss / academy spar) is engaged. */
    storyFightOpen: boolean;
    /** Either host has a sealed fight engaged: accepted, starting, or on screen. */
    sealedFightOpen: boolean;
    /** A recovery request is holding back an open scene, with no battle covering it. */
    checkingForBattle: boolean;
    /** `sealedFightOpen` read synchronously, before the state commit lands. */
    engagedRef: { readonly current: boolean };
    /** A fight was accepted or is on screen. The recovery probe alone never sets it. */
    lockedRef: { readonly current: boolean };
    setStoryFightOpen: (open: boolean) => void;
    /** `probeOnly`: the host is open only because its refresh-recovery probe is pending. */
    setAiFightOpen: (open: boolean, probeOnly?: boolean) => void;
};

/** `accountLoaded`: a character is in state (the AI host's recovery claim covers it). */
export function useSealedFightPresence(accountLoaded = false): SealedFightPresence {
    const [storyFightOpen, setStoryOpen] = useState(false);
    const [aiPhase, setAiPhase] = useState<"closed" | "checking" | "open">("closed");
    const aiFightOpen = aiPhase !== "closed";
    const [aiHostReported, setAiHostReported] = useState(false);
    const sidesRef = useRef({ story: false, ai: false, aiProbeOnly: false, aiReported: false, account: false });
    const engagedRef = useRef(false);
    const lockedRef = useRef(false);
    const recompute = useCallback(() => {
        const s = sidesRef.current;
        engagedRef.current = s.story || s.ai || (s.account && !s.aiReported);
        lockedRef.current = s.story || (s.ai && !s.aiProbeOnly);
    }, []);
    // A layout effect still runs before App's passive trigger effects in the same commit.
    useLayoutEffect(() => { sidesRef.current.account = accountLoaded; recompute(); }, [accountLoaded, recompute]);
    const announce = useCallback((side: "story" | "ai", open: boolean, probeOnly = false) => {
        sidesRef.current[side] = open;
        if (side === "ai") sidesRef.current.aiProbeOnly = open && probeOnly;
        if (side === "ai" && !sidesRef.current.aiReported) { sidesRef.current.aiReported = true; setAiHostReported(true); }
        recompute();
        if (side === "story") setStoryOpen(open);
        else setAiPhase(!open ? "closed" : probeOnly ? "checking" : "open");
    }, [recompute]);
    const setStoryFightOpen = useCallback((open: boolean) => announce("story", open), [announce]);
    const setAiFightOpen = useCallback((open: boolean, probeOnly?: boolean) => announce("ai", open, probeOnly), [announce]);
    return {
        storyFightOpen,
        sealedFightOpen: storyFightOpen || aiFightOpen || (accountLoaded && !aiHostReported),
        checkingForBattle: !storyFightOpen && aiPhase === "checking",
        engagedRef,
        lockedRef,
        setStoryFightOpen,
        setAiFightOpen,
    };
}
