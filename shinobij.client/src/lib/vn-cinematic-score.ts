/*
 * Story score playback.
 *
 * The visual novel owns a pair of looping HTMLAudioElements so chapter changes
 * can crossfade instead of hard-cutting. Music remains deliberately quiet under
 * dialogue, follows the game's master mute, and retries harmlessly on the next
 * player gesture when browser autoplay policy blocks the initial request.
 */
import { getAudioVolume, isAudioMuted, subscribeAudioMute } from "./pet-music";
import { musicDeliverySrc } from "./audio-delivery";
import { isAudioBackgrounded, subscribeAudioLifecycle } from "./audio-lifecycle";

export type VnScoreKey = "stormveil" | "ashen" | "frostfang" | "moonshadow" | "hollow" | "intro";

export const VN_SCORE_TRACKS: Readonly<Record<VnScoreKey, string>> = {
    stormveil: "/music/vn/stormveil-reasons-in-rain.ogg",
    ashen: "/music/vn/ashen-future-in-fire.ogg",
    frostfang: "/music/vn/frostfang-warmth-we-keep.ogg",
    moonshadow: "/music/vn/moonshadow-name-under-glass.ogg",
    hollow: "/music/vn/hollow-gate-four-debts.ogg",
    // The opening cinematic's song (owner-supplied, 2026-12-07). An MP3, which
    // every browser decodes, so it needs no .m4a sibling.
    intro: "/music/vn/intro-cleave-the-shadow.mp3",
};

const BASE_VOLUME = 0.18;
/** The intro's song is the scene's hook, not a bed under reading, so it sits
 * forward of the story scores. */
const KEY_VOLUME: Partial<Record<VnScoreKey, number>> = { intro: 0.34 };
const CROSSFADE_MS = 1_250;

let decks: [HTMLAudioElement, HTMLAudioElement] | null = null;
const deckVolume: [number, number] = [BASE_VOLUME, BASE_VOLUME];
let activeDeck = 0;
let currentKey: VnScoreKey | null = null;
/** Queued after a track that plays once (startVnScore's `then`). */
let thenKey: VnScoreKey | null = null;
/** The play-once track that already ended and handed over to `currentKey`. */
let finishedKey: VnScoreKey | null = null;
let mix: [number, number] = [0, 0];
let mixFrame: number | null = null;
let listenersInstalled = false;
let unsubscribeMute: (() => void) | null = null;
let unsubscribeLifecycle: (() => void) | null = null;

function normalized(value: string): string {
    return value.toLowerCase().replace(/[_\s]+/g, "-");
}

/** Select only authored story music (the village stories and the coast's quests); unrelated VN events stay silent. */
export function resolveVnScoreKey(eventId: string, eventLabel = ""): VnScoreKey | null {
    const normalizedId = normalized(eventId);
    const normalizedLabel = normalized(eventLabel);
    // A coast quest's scene names its theme after an "@" (lib/coast-quest-scene.ts): the server picks one by
    // region (REGION_SCORES in api/quests/_views.ts). Stormveil's, the harbor the boat leaves from, is the
    // fallback, and the Hollow Gate's is never played there.
    if (normalizedId.startsWith("coast-quest:")) {
        const named = normalizedId.split("@")[1];
        return Object.hasOwn(VN_SCORE_TRACKS, named) && named !== "hollow" && named !== "intro" ? named as VnScoreKey : "stormveil";
    }
    const haystack = `${normalizedId} ${normalizedLabel}`;
    const isStory = normalizedId.startsWith("story-") || normalizedLabel.includes("storyline");
    if (!isStory) return null;
    if (/(?:^|-)100(?:-|$)/.test(normalizedId) || haystack.includes("hollow-gate")) return "hollow";
    if (haystack.includes("stormveil")) return "stormveil";
    if (haystack.includes("ashen-leaf") || haystack.includes("ashen-village")) return "ashen";
    if (haystack.includes("frostfang")) return "frostfang";
    if (haystack.includes("moonshadow")) return "moonshadow";
    return null;
}

function easeInOut(value: number): number {
    return 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, value))) / 2;
}

function renderMix(): void {
    if (!decks) return;
    decks[0].volume = Math.min(1, deckVolume[0] * getAudioVolume() * mix[0]);
    decks[1].volume = Math.min(1, deckVolume[1] * getAudioVolume() * mix[1]);
}

function cancelMixFrame(): void {
    if (mixFrame === null || typeof window === "undefined") return;
    window.cancelAnimationFrame(mixFrame);
    mixFrame = null;
}

function installListeners(): void {
    if (listenersInstalled || typeof document === "undefined") return;
    listenersInstalled = true;
    const syncPlayback = () => {
        if (!decks) return;
        renderMix();
        const muted = isAudioMuted() || isAudioBackgrounded();
        decks.forEach((deck) => {
            // The media-element mute is a hard guard against any pending play()
            // promise resolving after the player has pressed the master switch.
            deck.muted = muted;
        });
        if (muted) {
            cancelMixFrame();
            mix = currentKey ? (activeDeck === 0 ? [1, 0] : [0, 1]) : [0, 0];
            renderMix();
            decks.forEach((deck) => deck.pause());
            return;
        }
        const deck = decks[activeDeck];
        if (currentKey) void deck.play().catch(() => {});
    };
    unsubscribeMute = subscribeAudioMute(syncPlayback);
    unsubscribeLifecycle = subscribeAudioLifecycle(syncPlayback);
}

function ensureDecks(): [HTMLAudioElement, HTMLAudioElement] | null {
    if (typeof window === "undefined") return null;
    if (!decks) {
        decks = [new Audio(), new Audio()];
        for (const deck of decks) {
            deck.loop = true;
            deck.preload = "auto";
            deck.volume = 0;
            deck.muted = isAudioMuted() || isAudioBackgrounded();
            deck.onended = () => handOver(deck);
        }
        installListeners();
    }
    return decks;
}

function animateMix(
    target: [number, number],
    durationMs: number,
    onComplete?: () => void,
): void {
    if (typeof window === "undefined") return;
    cancelMixFrame();
    const from: [number, number] = [...mix];
    const startedAt = performance.now();
    const frame = (now: number) => {
        const progress = durationMs <= 0 ? 1 : Math.min(1, (now - startedAt) / durationMs);
        const eased = easeInOut(progress);
        mix = [
            from[0] + (target[0] - from[0]) * eased,
            from[1] + (target[1] - from[1]) * eased,
        ];
        renderMix();
        if (progress < 1) {
            mixFrame = window.requestAnimationFrame(frame);
            return;
        }
        mixFrame = null;
        onComplete?.();
    };
    mixFrame = window.requestAnimationFrame(frame);
}

/**
 * Start the chapter score, preserving playback when the route has not changed.
 * With `then`, the track plays once instead of looping and crossfades into
 * `then` when it ends (the intro's song hands over to the village's theme).
 * Asking again for a track that already played out keeps what followed it.
 */
export function startVnScore(key: VnScoreKey | null, options: { then?: VnScoreKey } = {}): void {
    try {
        if (!key || isAudioMuted()) {
            stopVnScore(key ? 250 : 650);
            return;
        }
        const audioDecks = ensureDecks();
        if (!audioDecks) return;
        if (currentKey === key || (key === finishedKey && currentKey !== null)) {
            if (!isAudioBackgrounded()) void audioDecks[activeDeck].play().catch(() => {});
            return;
        }
        finishedKey = null;
        thenKey = options.then ?? null;
        crossfadeTo(audioDecks, key);
    } catch {
        // Music is optional. It must never interrupt the story.
    }
}

/** A track that plays once has ended: hand over to the one queued after it. */
function handOver(deck: HTMLAudioElement): void {
    try {
        if (!decks || deck !== decks[activeDeck] || currentKey === null || thenKey === null) return;
        const next = thenKey;
        finishedKey = currentKey;
        thenKey = null;
        crossfadeTo(decks, next);
    } catch {
        // Optional audio.
    }
}

function crossfadeTo(audioDecks: [HTMLAudioElement, HTMLAudioElement], key: VnScoreKey): void {
    const incomingIndex = currentKey === null ? activeDeck : 1 - activeDeck;
    const outgoingIndex = 1 - incomingIndex;
    const incoming = audioDecks[incomingIndex];
    const outgoing = audioDecks[outgoingIndex];
    incoming.pause();
    // WebKit decodes no Ogg container, so on Safari/iOS this resolves to the
    // .m4a sibling. Without it the entire VN score was silent on iPhone/iPad.
    incoming.src = musicDeliverySrc(VN_SCORE_TRACKS[key]);
    incoming.currentTime = 0;
    incoming.playbackRate = 1;
    incoming.loop = thenKey === null;
    deckVolume[incomingIndex] = KEY_VOLUME[key] ?? BASE_VOLUME;
    currentKey = key;
    activeDeck = incomingIndex;
    if (isAudioBackgrounded()) {
        cancelMixFrame();
        mix = incomingIndex === 0 ? [1, 0] : [0, 1];
        audioDecks.forEach((deck) => { deck.muted = true; deck.pause(); });
        renderMix();
        return;
    }
    void incoming.play().catch(() => {
        // Autoplay policy: advance(), unmute, or another stage gesture retries.
    });

    const target: [number, number] = incomingIndex === 0 ? [1, 0] : [0, 1];
    animateMix(target, CROSSFADE_MS, () => {
        outgoing.pause();
        outgoing.currentTime = 0;
    });
}

/** Fade and pause both decks without discarding their preloaded sources. */
export function stopVnScore(fadeMs = 900): void {
    try {
        currentKey = null;
        thenKey = null;
        finishedKey = null;
        if (!decks) return;
        if (fadeMs <= 0 || isAudioMuted() || isAudioBackgrounded()) {
            cancelMixFrame();
            mix = [0, 0];
            renderMix();
            decks.forEach((deck) => { deck.pause(); deck.currentTime = 0; });
            return;
        }
        animateMix([0, 0], fadeMs, () => {
            decks?.forEach((deck) => {
                deck.pause();
                deck.currentTime = 0;
            });
        });
    } catch {
        // Optional audio.
    }
}

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        unsubscribeMute?.();
        unsubscribeLifecycle?.();
        stopVnScore(0);
    });
}
