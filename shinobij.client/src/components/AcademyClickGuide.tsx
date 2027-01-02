import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

export type AcademyClickStep = { selector: string; title: string; description: string };

/** A pointer-transparent callout: the real battle control always receives the click. */
export function AcademyClickGuide({ step }: { step: AcademyClickStep }) {
    const bubbleRef = useRef<HTMLDivElement>(null);
    const ringRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const bubble = bubbleRef.current;
        const ring = ringRef.current;
        if (!bubble || !ring) return;
        let target: HTMLElement | null = null;
        let stop: (() => void) | undefined;
        const unavailable = ':disabled, [aria-disabled="true"]';
        const follow = () => {
            // A turn can enable or replace a card without changing the lesson.
            // Avoid querying the board or measuring layout on unrelated updates.
            if (target?.isConnected && target.matches(step.selector) && !target.matches(unavailable)) return;
            stop?.();
            const next = document.querySelector<HTMLElement>(step.selector);
            target = next && !next.matches(unavailable) ? next : null;
            stop = target ? pointAt(target, bubble, ring) : undefined;
        };
        follow();
        const changes = new MutationObserver(follow);
        const combat = document.getElementById("combat");
        changes.observe(combat && (!target || combat.contains(target)) ? combat : document.body, {
            childList: true, subtree: true, attributes: true,
            attributeFilter: ["disabled", "aria-disabled", "id", "data-tile", "data-academy-action"],
        });
        return () => { changes.disconnect(); stop?.(); };
    }, [step.selector, step.title, step.description]);

    return createPortal(<div className="academy-click-guide" data-target={step.selector}>
        <div ref={ringRef} className="academy-click-ring" hidden aria-hidden="true" />
        <div ref={bubbleRef} className="academy-click-bubble" hidden role="status" aria-live="polite" aria-atomic="true">
            <strong>{step.title}</strong>
            <span id="academy-click-description">{step.description}</span>
        </div>
    </div>, document.body);
}

function pointAt(target: HTMLElement, bubble: HTMLElement, ring: HTMLElement) {
    const id = "academy-click-description";
    const descriptions = () => (target.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    const previous = descriptions();
    const added = !previous.includes(id);
    if (added) target.setAttribute("aria-describedby", [...previous, id].join(" "));
    // Reveal a clipped card inside its own tray, never scroll the battle/page.
    const tray = target.closest<HTMLElement>(".combat-action-tray");
    if (tray && getComputedStyle(tray).overflowY === "auto") {
        const rect = target.getBoundingClientRect();
        const bounds = tray.getBoundingClientRect();
        if (rect.bottom > bounds.bottom - 8) tray.scrollTop += rect.bottom - bounds.bottom + 8;
        else if (rect.top < bounds.top + 8) tray.scrollTop -= bounds.top + 8 - rect.top;
    }
    const place = () => {
        const rect = target.getBoundingClientRect();
        const viewport = window.visualViewport;
        const leftEdge = (viewport?.offsetLeft ?? 0) + 8;
        const topEdge = (viewport?.offsetTop ?? 0) + 8;
        const rightEdge = leftEdge + (viewport?.width ?? window.innerWidth) - 16;
        const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight) - 16;
        const clip = tray && getComputedStyle(tray).overflowY === "auto" ? tray.getBoundingClientRect() : null;
        const visible = rect.width > 0 && rect.height > 0 && rect.top >= topEdge - 8 && rect.bottom <= bottomEdge + 8
            && rect.left >= leftEdge - 8 && rect.right <= rightEdge + 8
            && (!clip || (rect.top >= clip.top && rect.bottom <= clip.bottom));
        bubble.hidden = ring.hidden = !visible;
        if (!visible) return;
        Object.assign(ring.style, { left: `${rect.left - 3}px`, top: `${rect.top - 3}px`, width: `${rect.width + 6}px`, height: `${rect.height + 6}px` });
        const width = bubble.offsetWidth;
        const height = bubble.offsetHeight;
        const left = Math.max(leftEdge, Math.min(rect.left + rect.width / 2 - width / 2, rightEdge - width));
        const focused = document.activeElement instanceof HTMLElement && document.activeElement !== target
            && document.activeElement.matches("button, a, input, select, textarea, [tabindex]")
            ? document.activeElement.getBoundingClientRect() : null;
        const coversFocus = (top: number) => focused && left < focused.right + 8 && left + width > focused.left - 8
            && top < focused.bottom + 8 && top + height > focused.top - 8;
        const above = rect.top - height - 14 >= topEdge && !coversFocus(rect.top - height - 14);
        const below = rect.bottom + height + 14 <= bottomEdge && !coversFocus(rect.bottom + 14);
        // A normal control fits above or below; never cover it on a tiny viewport.
        if (!above && !below) { bubble.hidden = true; return; }
        bubble.style.left = `${left}px`;
        bubble.style.top = `${above ? rect.top - height - 14 : rect.bottom + 14}px`;
        bubble.dataset.side = above ? "above" : "below";
        bubble.style.setProperty("--academy-arrow-x", `${Math.max(14, Math.min(width - 14, rect.left + rect.width / 2 - left))}px`);
    };
    place();
    // place() reads layout. Ancestor style/class churn during combat and
    // every scroll anywhere used to run it synchronously; coalesce all of
    // the triggers below to one placement per animation frame.
    let frame = 0;
    const schedule = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => { frame = 0; place(); });
    };
    // Board scale and tray sizing settle after mount; observe both and track scroll.
    const observer = new ResizeObserver(schedule);
    observer.observe(target);
    observer.observe(bubble);
    if (tray) observer.observe(tray);
    const board = document.querySelector("#combat .hex-battlefield");
    if (board) observer.observe(board);
    // CSS transforms can move a tile without changing its layout dimensions.
    const movement = new MutationObserver(schedule);
    for (let parent: HTMLElement | null = target; parent && parent !== document.body; parent = parent.parentElement) {
        movement.observe(parent, { attributes: true, attributeFilter: ["style", "class"] });
    }
    schedule();
    window.addEventListener("resize", schedule);
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
        observer.disconnect();
        movement.disconnect();
        cancelAnimationFrame(frame);
        window.removeEventListener("resize", schedule);
        document.removeEventListener("scroll", schedule, true);
        document.removeEventListener("focusin", schedule);
        document.removeEventListener("focusout", schedule);
        window.visualViewport?.removeEventListener("resize", schedule);
        window.visualViewport?.removeEventListener("scroll", schedule);
        ring.hidden = bubble.hidden = true;
        if (added) {
            const remaining = descriptions().filter(value => value !== id);
            if (remaining.length) target.setAttribute("aria-describedby", remaining.join(" "));
            else target.removeAttribute("aria-describedby");
        }
    };
}
