export type VnTypedState = { key: string; count: number };

/** Shared by the story stage and the road's talk box, so one setting covers both. */
export type VnTextSpeed = "normal" | "fast" | "instant";
const SPEED_KEY = "vnTextSpeed.v1";

export function initialTextSpeed(): VnTextSpeed {
    if (typeof window === "undefined") return "normal";
    try {
        const saved = window.localStorage.getItem(SPEED_KEY);
        if (saved === "fast" || saved === "instant") return saved;
    } catch { /* private mode */ }
    return "normal";
}

export function nextTextSpeed(speed: VnTextSpeed): VnTextSpeed {
    if (speed === "normal") return "fast";
    if (speed === "fast") return "instant";
    return "normal";
}

export function saveTextSpeed(speed: VnTextSpeed): void {
    try { window.localStorage.setItem(SPEED_KEY, speed); } catch { /* private mode */ }
}

/** Characters written per tick, and the milliseconds between ticks. */
export function vnTypingPace(speed: VnTextSpeed): { characters: number; interval: number } {
    return speed === "fast" ? { characters: 3, interval: 14 } : { characters: 2, interval: 23 };
}

/**
 * Keep typewriter progress monotonic for the active line. A timer tick can be
 * queued immediately before the player taps to reveal the complete line; that
 * stale tick must never replace the completed count with an earlier count.
 */
export function advanceVnTypewriter(
    current: VnTypedState,
    key: string,
    timerCount: number,
    lineLength: number,
): VnTypedState {
    if (current.key === key && current.count >= lineLength) return current;
    const currentCount = current.key === key ? current.count : 0;
    return {
        key,
        count: Math.min(lineLength, Math.max(currentCount, timerCount)),
    };
}
