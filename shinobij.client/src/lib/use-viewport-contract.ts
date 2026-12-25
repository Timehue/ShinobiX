import { useLayoutEffect, useSyncExternalStore } from "react";
import { VIEWPORT_BREAKPOINTS, viewportClassForWidth } from "./viewport-contract";
import { currentViewportBaseScale } from "./mobile-ui-scale";

// Only a change of navigation layout needs a React render. Keyboard and
// visual-viewport movement continue to update the CSS properties directly.
const phoneMenu = typeof window === "undefined" ? undefined
    : window.matchMedia?.(`(max-width: ${VIEWPORT_BREAKPOINTS.md - 1}px)`);
const onMenuChange = (notify: () => void) => {
    phoneMenu?.addEventListener("change", notify);
    return () => phoneMenu?.removeEventListener("change", notify);
};
const usesPhoneMenu = () => phoneMenu?.matches ?? false;

/** Publish the viewport attributes and return the active navigation layout. */
export function useViewportContract() {
    useLayoutEffect(() => {
        let frame = 0;
        const apply = () => {
            frame = 0;
            const root = document.documentElement;
            root.dataset.vp = viewportClassForWidth(window.innerWidth);
            // iOS keeps the layout viewport tall when the keyboard opens. Fixed
            // chat surfaces must follow the visible viewport instead. Pinch zoom
            // must never be mistaken for a keyboard or disable navigation.
            const viewport = window.visualViewport;
            const focused = document.activeElement;
            const editing = focused instanceof HTMLElement
                && (focused.matches('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"])')
                    || focused.isContentEditable);
            // Phones run at a base page scale below 1 (mobile-ui-scale.ts), so
            // "not pinched" means "at the base scale", not "at 1".
            const keyboardOpen = Boolean(viewport && editing && Math.abs(viewport.scale - currentViewportBaseScale()) < 0.05
                && window.innerHeight - viewport.height > 120);
            root.toggleAttribute("data-keyboard-open", keyboardOpen);
            root.style.setProperty("--visual-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
            root.style.setProperty("--visual-viewport-top", `${viewport?.offsetTop ?? 0}px`);
        };
        const schedule = () => {
            if (frame) cancelAnimationFrame(frame);
            frame = requestAnimationFrame(apply);
        };

        apply();
        window.addEventListener("resize", schedule, { passive: true });
        window.visualViewport?.addEventListener("resize", schedule, { passive: true });
        window.visualViewport?.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("pageshow", schedule);
        document.addEventListener("visibilitychange", schedule);
        document.addEventListener("focusin", schedule);
        document.addEventListener("focusout", schedule);
        return () => {
            window.removeEventListener("resize", schedule);
            window.visualViewport?.removeEventListener("resize", schedule);
            window.visualViewport?.removeEventListener("scroll", schedule);
            window.removeEventListener("pageshow", schedule);
            document.removeEventListener("visibilitychange", schedule);
            document.removeEventListener("focusin", schedule);
            document.removeEventListener("focusout", schedule);
            document.documentElement.removeAttribute("data-keyboard-open");
            document.documentElement.style.removeProperty("--visual-viewport-height");
            document.documentElement.style.removeProperty("--visual-viewport-top");
            if (frame) cancelAnimationFrame(frame);
        };
    }, []);
    return useSyncExternalStore(onMenuChange, usesPhoneMenu, usesPhoneMenu);
}
