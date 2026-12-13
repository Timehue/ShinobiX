import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

/** Keep an off-camera boss reachable without moving it or changing the zoom. */
export function SectorBossBeacon({ target, sheet, name, clan = false, onOpen }: {
    target: RefObject<HTMLButtonElement | null>;
    sheet: string;
    name: string;
    clan?: boolean;
    onOpen: () => void;
}) {
    const [viewport, setViewport] = useState<Element | null>(null);
    useEffect(() => {
        const button = target.current;
        const root = button?.closest(".continuous-world-map");
        if (!button || !root || typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver(entries => {
            // The arrival preview and settled camera can cross the threshold
            // in one delivery. Only the last position of this button matters.
            const entry = entries.at(-1);
            if (entry) setViewport(entry.intersectionRatio < .5 ? root : null);
        }, { root, threshold: .5 });
        observer.observe(button);
        return () => observer.disconnect();
    }, [target]);
    if (!viewport) return null;
    const action = clan ? "Clan lobby" : "Raid queue";
    return createPortal(
        <button type="button" className={`sector-boss-beacon ${clan ? "is-clan" : "is-world"}`}
            onClick={onOpen} aria-label={`${action} for ${name}, off screen`}>
            <span style={{ backgroundImage: `url("${sheet}")` }} />
            {action}
        </button>, viewport,
    );
}
