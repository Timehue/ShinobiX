import { useLayoutEffect, useState, type RefObject } from 'react';

/** Size the existing square grid to the usable shell, never its camera or tiles.
 * Like the atlas layout, use unscrolled coordinates so scrolling cannot grow it. */
export function useSectorHudLayout(ref: RefObject<HTMLDivElement | null>) {
    const [compact, setCompact] = useState(() => matchMedia('(max-width: 979px)').matches);
    useLayoutEffect(() => {
        const hud = ref.current;
        const stage = hud?.parentElement;
        if (!hud || !stage) return;
        const center = stage.closest<HTMLElement>('.center-game');
        const shell = stage.closest('.app-shell');
        let nav: HTMLElement | null = null;
        let frame = 0;
        const measure = () => {
            frame = 0;
            const viewport = window.visualViewport;
            const height = viewport?.scale === 1 ? viewport.height : innerHeight;
            const side = matchMedia('(min-width: 980px), (min-width: 560px) and (max-height: 450px)').matches;
            setCompact(innerWidth < 980);
            const top = stage.getBoundingClientRect().top + scrollY + (center?.scrollTop ?? 0);
            const nextNav = (shell ?? document).querySelector<HTMLElement>('.mobile-bottom-nav');
            if (nav !== nextNav) {
                if (nav) resize.unobserve(nav);
                nav = nextNav;
                if (nav) resize.observe(nav);
            }
            const navBounds = nav?.getBoundingClientRect();
            const chrome = navBounds?.height ? height - navBounds.top : 0;
            const available = Math.max(128, Math.floor(height - top - chrome - 12));
            const context = hud.querySelector<HTMLElement>('.sector-hud-context');
            const contextStyle = context ? getComputedStyle(context) : null;
            const contextHeight = context?.offsetHeight ? context.offsetHeight + parseFloat(contextStyle!.marginBottom) : 0;
            // Desktop budgets the roster beside the map. Mobile scrolls below it.
            const base = (hud.querySelector<HTMLElement>('.sector-hud-top')?.offsetHeight ?? 0) + contextHeight + 2;
            const set = (key: string, value: number) => {
                const px = `${Math.max(0, Math.floor(value))}px`;
                if (stage.style.getPropertyValue(key) !== px) stage.style.setProperty(key, px);
            };
            // Phones retain the full-width map and scroll to their information.
            const boardSize = matchMedia('(max-width: 559px)').matches
                ? stage.clientWidth : Math.max(180, available - (side ? 0 : base + 112));
            set('--sector-board-size', boardSize);
            const mapHeight = stage.querySelector('.sector-image-map')?.getBoundingClientRect().height ?? 0;
            const extra = available - base - (side ? 0 : mapHeight);
            // Always leave a heading, actionable rows and chat below the map.
            // The mobile document owns the extra height instead of clipping it.
            set('--sector-nearby-height', side ? Math.max(0, extra) : Math.max(240, extra));
            set('--sector-stage-height', available);
            stage.setAttribute('data-sector-routes', String(innerWidth >= 980 && available - mapHeight >= 76));
            // The shared help portal occupies a reserved header slot on phones.
            const help = hud.querySelector('.sector-hud-help-slot')?.getBoundingClientRect();
            if (help?.width) {
                document.body.style.setProperty('--sector-tip-top', `${help.top + scrollY}px`);
                document.body.style.setProperty('--sector-tip-left', `${help.left + scrollX}px`);
                const header = document.querySelector('.mobile-top-hud')?.getBoundingClientRect();
                document.body.style.setProperty('--sector-tip-visibility', help.top >= (header?.bottom ?? 0) ? 'visible' : 'hidden');
            }
        };
        const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
        const resize = new ResizeObserver(schedule);
        for (const element of [hud, center]) if (element) resize.observe(element);
        // The phone menu can finish loading after a breakpoint change.
        const menuChanges = new MutationObserver(schedule);
        if (shell) menuChanges.observe(shell, { childList: true });
        // Only a scroll that can move the stage or the help slot changes this
        // layout. Scrolling the chat log or the nearby roster re-ran measure()
        // (matchMedia, getComputedStyle and ~8 rect reads) every frame for nothing.
        const scrolled = (event: Event) => {
            const target = event.target;
            if (target instanceof Element && !target.contains(stage)) {
                const help = hud.querySelector('.sector-hud-help-slot');
                if (!help || !target.contains(help)) return;
            }
            schedule();
        };
        window.addEventListener('resize', schedule);
        window.addEventListener('scroll', scrolled, { capture: true, passive: true });
        window.visualViewport?.addEventListener('resize', schedule);
        measure();
        return () => {
            menuChanges.disconnect(); resize.disconnect(); cancelAnimationFrame(frame);
            window.removeEventListener('resize', schedule);
            window.removeEventListener('scroll', scrolled, true);
            window.visualViewport?.removeEventListener('resize', schedule);
            stage.style.removeProperty('--sector-board-size');
            stage.style.removeProperty('--sector-nearby-height');
            stage.style.removeProperty('--sector-stage-height');
            stage.removeAttribute('data-sector-routes');
            document.body.style.removeProperty('--sector-tip-top');
            document.body.style.removeProperty('--sector-tip-left');
            document.body.style.removeProperty('--sector-tip-visibility');
        };
    }, [ref]);
    return compact;
}
