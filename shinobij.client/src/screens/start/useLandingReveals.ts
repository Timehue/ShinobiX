import { useEffect, useRef } from 'react';

/** One-time entrances. Content is visible by default, even without observation. */
export function useLandingReveals() {
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const root = rootRef.current;
        if (!root || !('IntersectionObserver' in window)) return;
        const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-landing-reveal]'));
        // Decorative loops pause and resume with the viewport. Entrances
        // below are one-shot and must never replay when scrolling back.
        const loops = root.querySelectorAll('.landing-hero-fx, .landing-feature-card > img, .landing-companion-art img, .landing-cta--primary');
        const visibility = new IntersectionObserver(entries => {
            for (const entry of entries) entry.target.toggleAttribute('data-landing-offscreen', !entry.isIntersecting);
        });
        for (const element of loops) visibility.observe(element);
        const seen = new WeakSet<Element>();
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        // Fire while the section is still just below the fold. Waiting until a
        // slice was on screen made it visible, snap to opacity 0, then fade in,
        // which reads as a flicker (worst on phones, where sections are tall).
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                seen.add(entry.target);
                if (!reducedMotion.matches) entry.target.classList.add('is-revealed');
                observer.unobserve(entry.target);
            }
        }, { rootMargin: '0px 0px 120px 0px', threshold: 0 });

        function syncMotion() {
            observer.disconnect();
            // Batch style writes before geometry reads. Interleaving a class
            // removal and getBoundingClientRect for each section forces a
            // synchronous style/layout pass for every section on landing boot.
            for (const element of elements) element.classList.remove('is-revealed');
            const viewportHeight = window.innerHeight;
            for (const element of elements) {
                // Never animate content already on screen (including restored
                // scroll positions), or replay a section the visitor has seen.
                if (element.getBoundingClientRect().top < viewportHeight) seen.add(element);
            }
            if (!reducedMotion.matches) {
                for (const element of elements) if (!seen.has(element)) observer.observe(element);
            }
        }

        function revealFocusedContent(event: FocusEvent) {
            const target = event.target;
            if (!(target instanceof Element) || target === root) return;
            for (const element of elements) {
                if (!element.contains(target) && !target.contains(element)) continue;
                seen.add(element);
                observer.unobserve(element);
                element.classList.remove('is-revealed');
            }
        }

        syncMotion();
        reducedMotion.addEventListener('change', syncMotion);
        root.addEventListener('focusin', revealFocusedContent);
        return () => {
            observer.disconnect();
            visibility.disconnect();
            for (const element of loops) element.removeAttribute('data-landing-offscreen');
            reducedMotion.removeEventListener('change', syncMotion);
            root.removeEventListener('focusin', revealFocusedContent);
            for (const element of elements) element.classList.remove('is-revealed');
        };
    }, []);

    return rootRef;
}
