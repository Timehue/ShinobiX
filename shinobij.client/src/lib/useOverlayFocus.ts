import { useLayoutEffect, useRef, type KeyboardEvent } from "react";

// Full-screen encounters keep their own stage and dismissal rules. Contain
// keyboard navigation without changing the background or handling Escape.
export function containDialogTab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const root = event.currentTarget;
    const active = document.activeElement;
    if (!root.contains(active)) return; // A separate portal may own focus.
    const controls = Array.from(root.querySelectorAll<HTMLElement>(
        "button, input, select, textarea, a[href], summary, [tabindex]",
    )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled")
        && !el.closest("[inert]") && el.getClientRects().length > 0
        && getComputedStyle(el).visibility === "visible");
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || !last) {
        event.preventDefault();
        root.focus({ preventScroll: true });
    } else if (active === root || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
    }
}

export function useOverlayFocus(open: boolean, step?: string) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const root = ref.current;
        if (!open || !root) return;
        const opener = document.activeElement;
        root.focus({ preventScroll: true });
        return () => {
            if (opener instanceof HTMLElement && opener.isConnected
                && (document.activeElement === document.body || root.contains(document.activeElement))) {
                opener.focus({ preventScroll: true });
            }
        };
    }, [open]);

    // A choice can replace its own button. Keep Enter/Space on the new step
    // without moving focus off a surviving control such as the volume slider.
    useLayoutEffect(() => {
        if (open && document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
    }, [open, step]);

    return { ref, tabIndex: -1, onKeyDown: containDialogTab };
}
