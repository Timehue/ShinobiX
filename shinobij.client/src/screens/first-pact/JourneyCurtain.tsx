import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { prefersReducedMotion } from '../../lib/device-tier';
import { playGameSfx } from '../../lib/game-audio';
import { hangCurtain, type Curtain } from './journey-curtain';
import './JourneyCurtain.css';

export type { Curtain } from './journey-curtain';

const INK = '/first-pact-plates/ink-sweep.webp';
const TRIES = 3;
/** A sign-in or a warning needs an answer, so nothing may hide it. */
const urgent = () => [...document.querySelectorAll('[aria-labelledby="session-expired-title"],[role="alertdialog"][aria-modal="true"]')]
    .some(node => node.getClientRects().length > 0);

/**
 * The ink sweep into a fight and the dim at a door. Mount one beside `<Journey/>`, inside the same portal,
 * so it outlives the swap from the map to the arena:
 *
 *     const curtain = useRef<Curtain>(null);
 *     <Journey curtain={curtain} .../><JourneyCurtain ref={curtain}/>
 *
 * Wait for `ink()` or `fade()`, swap the screen, then call `lift()` once the new one has mounted, and in every
 * catch. A forgotten curtain lifts by itself. Under Reduce Motion both resolve at once and nothing is drawn.
 */
export function JourneyCurtain({ ref }: { ref: Ref<Curtain> }) {
    const cloth = useRef<HTMLDivElement>(null);
    const rig = useRef<ReturnType<typeof hangCurtain>>(null);
    useImperativeHandle(ref, () => ({
        ink: () => rig.current?.ink() ?? Promise.resolve(),
        fade: () => rig.current?.fade() ?? Promise.resolve(),
        lift: () => rig.current?.lift(),
    }), []);
    useEffect(() => {
        const element = cloth.current!, painting = element.querySelector('img')!;
        let painted = false, loading = false, tries = 0, covering = false;
        const held = new Set<string>();

        // Fetched with the first press on the road, long before the first fight.
        const paint = () => {
            if (painted || loading || tries >= TRIES) return;
            loading = true;
            tries++;
            painting.src = INK;
            painting.decode().then(() => { painted = true; }, () => { painting.removeAttribute('src'); })
                .finally(() => { loading = false; });
        };
        // Without popovers the z-index still covers the road and the arena.
        const raised = () => !element.showPopover || element.matches(':popover-open');
        const watcher = new MutationObserver(() => { if (urgent()) curtain.lift(); });
        const curtain = hangCurtain({
            still: () => prefersReducedMotion() || urgent(),
            painted: () => painted,
            sound: () => playGameSfx('battle-transition'),
            draw(step, kind) {
                covering = step === 'covering' || step === 'covered';
                element.dataset.kind = kind;
                if (step === 'covering') {
                    // Open sheets are in the browser's top layer, above any z-index. So is a popover.
                    element.dataset.step = 'ready';
                    if (element.isConnected && !raised()) element.showPopover();
                    void element.offsetWidth;
                    watcher.observe(document.body, { childList: true, subtree: true });
                }
                if (step === 'lifting' || step === 'up') watcher.disconnect();
                if (step === 'up') {
                    delete element.dataset.step;
                    if (element.isConnected && raised()) element.hidePopover?.();
                } else element.dataset.step = step;
            },
        });
        rig.current = curtain;

        const stop = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
        const press = (event: Event) => { if (covering) stop(event); else if (event.type === 'pointerdown') paint(); };
        const keyDown = (event: KeyboardEvent) => {
            if (covering) {
                if (event.key === 'Tab' || event.ctrlKey || event.metaKey || event.altKey || /^F\d/.test(event.key)) return;
                held.add(event.code);
                stop(event);
            // A key held since the cover must not answer the screen that has just appeared.
            } else if (event.repeat && held.has(event.code)) stop(event);
            else { held.delete(event.code); paint(); }
        };
        const keyUp = (event: KeyboardEvent) => { held.delete(event.code); };
        const presses = ['pointerdown', 'mousedown', 'click'];
        for (const type of presses) window.addEventListener(type, press, true);
        window.addEventListener('keydown', keyDown, true);
        window.addEventListener('keyup', keyUp, true);
        return () => {
            curtain.drop();
            rig.current = null;
            for (const type of presses) window.removeEventListener(type, press, true);
            window.removeEventListener('keydown', keyDown, true);
            window.removeEventListener('keyup', keyUp, true);
        };
    }, []);
    return <div className="journey-curtain" popover="manual" aria-hidden="true" ref={cloth}><img alt="" draggable={false}/></div>;
}
