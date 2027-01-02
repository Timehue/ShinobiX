import { useEffect, useEffectEvent, useState } from "react";
import { serverNow } from "../lib/server-clock";
import { formatBreedingDuration } from "../lib/pet-breeding";

export function BreedingCountdown({ readyAt, onElapsed }: { readyAt: number; onElapsed: () => void }) {
    const [now, setNow] = useState(serverNow);
    const elapsed = useEffectEvent(onElapsed);
    const valid = Number.isSafeInteger(readyAt) && readyAt >= 0 && readyAt <= 8.64e15;
    useEffect(() => {
        if (!valid) return;
        // Re-read the server clock on wake. Parent renders must not postpone
        // the deadline and there is nothing to poll once it has been reached.
        const tick = () => {
            const current = serverNow();
            setNow(current);
            if (current >= readyAt) elapsed();
            else timer = window.setTimeout(tick, Math.min(1_000, readyAt - current));
        };
        let timer = window.setTimeout(tick, 0);
        return () => window.clearTimeout(timer);
    }, [readyAt, valid]);
    if (!valid) return <span className="breeding-countdown">Time unavailable</span>;
    return <time className="breeding-countdown" dateTime={new Date(readyAt).toISOString()}>{formatBreedingDuration(readyAt - now)}</time>;
}
