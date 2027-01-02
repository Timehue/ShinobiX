// Battle music + the global audio master-mute.
//
// Authored battle tracks stream through one HTMLAudioElement. Phase changes
// alter only the score mix and playback pressure; sound design lives in the
// shared sample engine rather than a procedural oscillator layer.

import { musicDeliverySrc } from "./audio-delivery";
import { isAudioBackgrounded, subscribeAudioLifecycle } from "./audio-lifecycle";

const MASTER_MUTE_KEY = "audioMuted";
const MASTER_VOLUME_KEY = "audioVolume.v1";

// Pet battles and shinobi PvP/PvE draw from the same combat playlist.
export const BATTLE_MUSIC_TRACKS = [
    "/music/world/wind-blade-jutsu.mp3",
    "/music/showdown-lantern-duel.mp3",
] as const;
const HOLLOW_GATE_TRACK = BATTLE_MUSIC_TRACKS[0];

export type BattleMusicTheme = "standard" | "hollow-gate" | "showdown";
export type BattleMusicIntensity = "calm" | "pressure" | "climax";

export function hollowGateMusicMix(intensity: BattleMusicIntensity): {
    musicVolume: number;
    playbackRate: number;
    droneGain: number;
    droneFrequency: number;
} {
    if (intensity === "climax") return { musicVolume: 0.22, playbackRate: 1.04, droneGain: 0.038, droneFrequency: 61 };
    if (intensity === "pressure") return { musicVolume: 0.19, playbackRate: 1, droneGain: 0.023, droneFrequency: 55 };
    return { musicVolume: 0.16, playbackRate: 0.97, droneGain: 0.011, droneFrequency: 49 };
}

export function standardBattleMusicMix(intensity: BattleMusicIntensity): {
    musicVolume: number;
    playbackRate: number;
} {
    if (intensity === "climax") return { musicVolume: 0.22, playbackRate: 1.035 };
    if (intensity === "pressure") return { musicVolume: 0.19, playbackRate: 1.012 };
    return { musicVolume: 0.16, playbackRate: 0.985 };
}

let audioEl: HTMLAudioElement | null = null;
let lastTrackIndex = -1;
let battleVolume = 0.4;
let fadeTimer: number | null = null;
let currentTheme: BattleMusicTheme | null = null;
let pendingTrack = false;
let currentIntensity: BattleMusicIntensity = "calm";
let duckRestoreTimer: number | null = null;
const muteListeners = new Set<() => void>();
const battleMusicListeners = new Set<() => void>();
let unsubscribeLifecycle: (() => void) | null = null;

/** True while a battle score owns the music (between start and stop). */
export function isBattleMusicActive(): boolean {
    return currentTheme !== null;
}

/** Called whenever a battle score starts or stops. The world score yields to
 * it, so a pet battle shown on any screen never plays two tracks at once. */
export function subscribeBattleMusic(callback: () => void): () => void {
    battleMusicListeners.add(callback);
    return () => { battleMusicListeners.delete(callback); };
}

function notifyBattleMusicListeners(): void {
    for (const callback of battleMusicListeners) {
        try {
            callback();
        } catch {
            // Another audio subsystem failing must not stop the battle score.
        }
    }
}

function syncBattlePlayback(): void {
    if (!audioEl) return;
    const blocked = isAudioMuted() || isAudioBackgrounded();
    audioEl.muted = blocked;
    if (blocked) {
        clearFade();
        if (duckRestoreTimer !== null) {
            window.clearTimeout(duckRestoreTimer);
            duckRestoreTimer = null;
        }
        audioEl.pause();
    } else if (currentTheme !== null) {
        if (pendingTrack) {
            pendingTrack = false;
            audioEl.loop = currentTheme === "hollow-gate";
            audioEl.src = musicDeliverySrc(audioEl.loop ? HOLLOW_GATE_TRACK : nextBattleTrack());
            audioEl.currentTime = 0;
        }
        applyBattleMix(currentIntensity);
        void audioEl.play().catch(() => {});
    }
}

// While a new player is in the Academy (the intro cinematic through
// graduation), a player who has never touched the switch hears the game.
// A first-time streamer asked "is there sound?" over a silent intro.
// After graduation the muted default returns.
let academySoundDefault = false;
// A full or blocked store must not prevent silencing the current session.
let sessionMute: boolean | undefined;
let sessionVolume: number | undefined;

/** App sets this from the character's onboarding step. It only changes the
 * default for a player with no saved choice; an explicit choice always wins. */
export function setAcademySoundDefault(active: boolean): void {
    if (academySoundDefault === active) return;
    academySoundDefault = active;
    syncBattlePlayback();
    notifyMuteListeners();
}

// With no saved choice, audio is muted except during the Academy. Only an
// explicit "0" counts as unmuted; any other saved value is muted.
export function isAudioMuted(): boolean {
    return isAudioMutedWithAcademyDefault(academySoundDefault);
}

/** isAudioMuted as it would read with the given Academy default (pure). */
export function isAudioMutedWithAcademyDefault(academyDefault: boolean): boolean {
    if (sessionMute !== undefined) return sessionMute;
    let saved: string | null;
    try { saved = localStorage.getItem(MASTER_MUTE_KEY); } catch { saved = null; }
    if (saved === null) return !academyDefault;
    return saved !== "0";
}

function notifyMuteListeners(): void {
    for (const callback of muteListeners) {
        try {
            callback();
        } catch {
            // One optional audio subsystem must never prevent the remaining
            // subscribers from honoring the master switch.
        }
    }
}

export function setAudioMuted(muted: boolean): void {
    try {
        localStorage.setItem(MASTER_MUTE_KEY, muted ? "1" : "0");
        sessionMute = undefined;
    } catch { sessionMute = muted; }
    syncBattlePlayback();
    notifyMuteListeners();
}

export function getAudioVolume(): number {
    if (sessionVolume !== undefined) return sessionVolume;
    try {
        const saved = localStorage.getItem(MASTER_VOLUME_KEY);
        const value = saved === null ? 1 : Number(saved);
        return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    } catch { return 1; }
}

export function setAudioVolume(value: number): void {
    if (!Number.isFinite(value)) return;
    const clamped = Math.max(0, Math.min(1, value));
    try {
        localStorage.setItem(MASTER_VOLUME_KEY, String(clamped));
        sessionVolume = undefined;
    } catch { sessionVolume = clamped; }
    if (audioEl) audioEl.volume = battleVolume * getAudioVolume();
    notifyMuteListeners();
}

export function subscribeAudioMute(callback: () => void): () => void {
    muteListeners.add(callback);
    return () => { muteListeners.delete(callback); };
}

function ensureEl(): HTMLAudioElement | null {
    if (typeof window === "undefined") return null;
    if (!audioEl) {
        const el = new Audio();
        audioEl = el;
        el.preload = "auto";
        el.volume = 0.4 * getAudioVolume();
        el.muted = isAudioMuted() || isAudioBackgrounded();
        el.onended = () => {
            if (currentTheme === null || pendingTrack || el.loop) return;
            el.src = musicDeliverySrc(nextBattleTrack());
            el.currentTime = 0;
            syncBattlePlayback();
        };
        unsubscribeLifecycle = subscribeAudioLifecycle(syncBattlePlayback);
    }
    return audioEl;
}

function nextBattleTrack(): string {
    let index = Math.floor(Math.random() * BATTLE_MUSIC_TRACKS.length);
    if (BATTLE_MUSIC_TRACKS.length > 1 && index === lastTrackIndex) index = (index + 1) % BATTLE_MUSIC_TRACKS.length;
    lastTrackIndex = index;
    return BATTLE_MUSIC_TRACKS[index];
}

function clearFade(): void {
    if (fadeTimer !== null) {
        window.clearInterval(fadeTimer);
        fadeTimer = null;
    }
}

function applyBattleMix(intensity: BattleMusicIntensity): void {
    const hollowMix = hollowGateMusicMix(intensity);
    const standardMix = standardBattleMusicMix(intensity);
    if (audioEl) {
        const mix = currentTheme === "hollow-gate" ? hollowMix : standardMix;
        battleVolume = mix.musicVolume;
        audioEl.volume = battleVolume * getAudioVolume();
        audioEl.playbackRate = mix.playbackRate;
    }
}

/** Shift the Hollow Gate score between exploration, danger, and Alpha climax. */
export function setBattleMusicIntensity(intensity: BattleMusicIntensity): void {
    currentIntensity = intensity;
    applyBattleMix(intensity);
}

/** Start (or restart) battle music from the same gesture that primes SFX. */
export function startBattleMusic(theme: BattleMusicTheme = "standard"): void {
    if (!ensureEl()) return;
    clearFade();
    currentTheme = theme;
    currentIntensity = "calm";
    // Own the scene immediately, but only load a track once audible.
    pendingTrack = true;
    syncBattlePlayback();
    notifyBattleMusicListeners();
}

/** Fade out and stop the current score. */
export function stopBattleMusic(): void {
    const el = audioEl;
    if (!el) return;
    clearFade();
    if (duckRestoreTimer !== null) {
        window.clearTimeout(duckRestoreTimer);
        duckRestoreTimer = null;
    }
    const wasActive = currentTheme !== null;
    currentTheme = null;
    pendingTrack = false;
    if (wasActive) notifyBattleMusicListeners();

    if (isAudioMuted() || isAudioBackgrounded()) {
        el.pause();
        el.currentTime = 0;
        el.playbackRate = 1;
        return;
    }

    const startVolume = battleVolume;
    const steps = 12;
    let step = 0;
    fadeTimer = window.setInterval(() => {
        step += 1;
        battleVolume = Math.max(0, startVolume * (1 - step / steps));
        el.volume = battleVolume * getAudioVolume();
        if (step >= steps) {
            clearFade();
            el.pause();
            el.currentTime = 0;
            el.playbackRate = 1;
            battleVolume = startVolume;
            el.volume = battleVolume * getAudioVolume();
        }
    }, 40);
}

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        unsubscribeLifecycle?.();
        clearFade();
        if (duckRestoreTimer !== null) window.clearTimeout(duckRestoreTimer);
        audioEl?.pause();
    });
}
