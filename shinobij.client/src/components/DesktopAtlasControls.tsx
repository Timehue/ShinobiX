import { useLayoutEffect, useRef, useState } from "react";
import { GameIcon } from "./icons/GameIcon";

type Direction = "west" | "here" | "east" | "arrival";

function pan(controls: HTMLElement | null, direction: Direction) {
    const pane = controls?.parentElement?.querySelector<HTMLElement>(".world-map-scroll");
    if (!pane || pane.clientWidth >= pane.scrollWidth) return;
    const pin = (direction === "arrival" && pane.querySelector(".academy-click-target"))
        || pane.querySelector(".atlas-sector-current, .atlas-current-location");
    let left = 0;
    if (direction === "east") left = pane.scrollWidth - pane.clientWidth;
    else if (direction !== "west" && pin) {
        const target = pin.getBoundingClientRect();
        left = pane.scrollLeft + target.x + target.width / 2 - pane.getBoundingClientRect().x - pane.clientWidth / 2;
    }
    const instant = direction === "arrival" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pane.scrollTo({ left, behavior: instant ? "instant" : "smooth" });
}

/** Desktop sidebars can leave too little space for the travel pins. Keep
 * native horizontal scrolling and offer a whole-chart view on those boards. */
export function DesktopAtlasControls({ currentSector, academyTarget }: {
    currentSector: number;
    academyTarget: number | null;
}) {
    const controls = useRef<HTMLDivElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    const [expanded, setExpanded] = useState(false);
    useLayoutEffect(() => {
        const bar = controls.current;
        const frame = bar?.parentElement;
        const pane = frame?.querySelector<HTMLElement>(".world-map-scroll");
        if (!bar || !pane || !frame) return;
        if (expanded) {
            const restore = (event: KeyboardEvent) => {
                if (event.key !== "Escape" || event.defaultPrevented) return;
                setExpanded(false);
                toggle.current?.focus({ preventScroll: true });
            };
            frame.addEventListener("keydown", restore);
            return () => frame.removeEventListener("keydown", restore);
        }
        // A partially visible pin can keep native Tab navigation from panning
        // far enough. Move only the chart, and leave pointer presses in place.
        const revealPin = () => {
            const pin = document.activeElement;
            if (!pin?.matches("button:focus-visible") || !pane.contains(pin)) return false;
            const edge = pane.getBoundingClientRect();
            const box = pin.getBoundingClientRect();
            if (box.left < edge.left + 4 || box.right > edge.right - 4) {
                pane.scrollBy({ left: box.left - edge.left + (box.width - pane.clientWidth) / 2, behavior: "instant" });
            }
            return true;
        };
        const locate = () => { if (!revealPin()) pan(bar, "arrival"); };
        pane.addEventListener("focusin", revealPin);
        locate();
        const resize = new ResizeObserver(locate);
        resize.observe(pane);
        return () => {
            pane.removeEventListener("focusin", revealPin);
            resize.disconnect();
            pane.scrollLeft = 0;
        };
    }, [currentSector, academyTarget, expanded]);

    return (
        <div ref={controls} className={"desktop-atlas-controls" + (expanded ? " desktop-atlas-expanded" : "")}
            role="group" aria-label="Map view">
            {!expanded && <>
                <button type="button" onClick={() => pan(controls.current, "west")}><span aria-hidden="true">←</span> West</button>
                <button type="button" onClick={() => pan(controls.current, "here")}>
                    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2" fill="currentColor" />
                        <path d="M12 0v6m0 12v6M0 12h6m12 0h6" />
                    </svg>
                    My location
                </button>
                <button type="button" onClick={() => pan(controls.current, "east")}>East <span aria-hidden="true">→</span></button>
            </>}
            <button ref={toggle} type="button" className="desktop-atlas-toggle" aria-expanded={expanded}
                onClick={() => setExpanded(value => !value)}>
                <GameIcon name="map" size={17} /> {expanded ? "Show side menus" : "Full map"}
            </button>
        </div>
    );
}
