import { useEffect, useRef, type RefObject } from 'react';
import { dayCycleDisabled, NOON_SKY, SKY_REFRESH_MS, skyNow } from '../lib/day-cycle';
import { resolveSectorWeather } from '../../../shared/sector-weather';
import type { LifePoint } from '../../../shared/sector-life';
import { serverNow } from '../lib/server-clock';
import type { Biome, WeatherType } from '../types/core';
import { isCoveredByCombat, subscribeCombatCover } from '../lib/combat-cover';
import { figureGroundPosition, observeFigureGroundPositions } from '../lib/figure-ground-position';
import { contactSurface, footfall, lightAt, type Step, type Stride, type Surface } from '../lib/ground-contact';
import excluded from '../../../shared/world-gesture-exclusions.json';

type Props = {
    biome: Biome; weather?: WeatherType; sector: number; mask?: readonly string[];
    player: RefObject<(LifePoint & { sector: number }) | null>;
};
const stride = (): Stride => ({ at: 0, distance: 0, side: -1 });

function mark(layer: HTMLElement, step: Step, surface: Surface, player: boolean) {
    // Leave room in the pool for the player's trail, even on busy roads.
    if (layer.childElementCount >= (player ? 24 : 15)) return;
    const print = document.createElement('i');
    print.className = 'ground-print print-' + surface;
    print.style.left = (step.col + .5) / 12 * 100 + '%';
    print.style.top = (step.row + .5) / 12 * 100 + '%';
    if (surface === 'sand' || surface === 'snow') print.style.rotate = step.direction + 'rad';
    else print.style.setProperty('--drift', step.side * 80 + '%');
    print.onanimationend = event => { if (event.target === print) print.remove(); };
    layer.appendChild(print);
}

/** A small pool of transient contacts inside the existing world transform.
 * Sample published coordinates, never layout boxes or the camera transform. */
export function GroundContact({ sector, biome, weather, player, mask }: Props) {
    const layer = useRef<HTMLDivElement>(null);
    useEffect(() => {
        // The board is the map; the chunk may sit inside the camera's wrapper (continuous-world-mover).
        const node = layer.current, chunk = node?.parentElement, board = chunk?.closest<HTMLElement>('.continuous-world-map') ?? chunk?.parentElement;
        if (!node || !chunk || !board) return;
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        const people = chunk.getElementsByClassName('sector-avatar-figure');
        const coast = chunk.getElementsByClassName('coast-patrol');
        const feet = new WeakMap<HTMLElement, Stride>();
        const self = stride();
        let timer = 0, lightDue = 0, visible = false;
        let sky: string = 'clear';
        const unobserve = observeFigureGroundPositions();

        const contact = (foot: Stride, point: LifePoint | undefined, at: number, main: boolean) => {
            const step = footfall(foot, point, at);
            if (!step || step.col < -.5 || step.row < -.5 || step.col > 11.5 || step.row > 11.5) return;
            const surface = contactSurface(biome, sky, step, mask);
            // On firm ground a passing worker only disturbs the occasional
            // leaf or curl of dust. Soft ground records both feet.
            if (surface === 'leaves' || surface === 'dust') {
                if (step.side < 0 || (!main && (Math.floor(at / 750) & 1))) return;
            }
            mark(node, step, surface, main);
        };

        const tick = () => {
            window.clearTimeout(timer);
            if (!visible || document.hidden || isCoveredByCombat()) {
                board.style.removeProperty('--tide-motion');
                node.replaceChildren();
                return;
            }
            const at = performance.now();
            if (at >= lightDue) {
                const now = serverNow();
                sky = weather ?? resolveSectorWeather(biome, sector, now);
                const day = dayCycleDisabled() ? NOON_SKY : skyNow(now);
                const light = lightAt(day.hour, sky);
                if (mask) {
                    board.style.setProperty('--harbor-light', day.night.toFixed(3));
                    board.style.setProperty('--harbor-flight', day.night < .5 && sky !== 'thunderstorm' ? 'visible' : 'hidden');
                }
                board.style.setProperty('--shadow-x', light.x.toFixed(1) + '%');
                board.style.setProperty('--shadow-y', light.y.toFixed(1) + '%');
                board.style.setProperty('--shadow-strength', light.darkness.toFixed(3));
                lightDue = at + SKY_REFRESH_MS;
            }
            if (motion.matches || board.classList.contains('world-light-effects')) {
                board.style.removeProperty('--tide-motion');
                node.replaceChildren();
                timer = window.setTimeout(tick, 2000);
                return;
            }
            if (mask && !board.style.getPropertyValue('--tide-motion')) board.style.setProperty('--tide-motion', 'running');
            const p = player.current;
            contact(self, p?.sector === sector ? p : undefined, at, true);
            for (const actors of [people, coast]) {
                for (let i = 0; i < actors.length; i++) {
                    const actor = actors[i] as HTMLElement;
                    if (actor.classList.contains('continuous-world-self') || actor.style.visibility === 'hidden'
                        || excluded.includes(actor.dataset.npcLook ?? '')) continue;
                    let foot = feet.get(actor);
                    if (!foot) {
                        foot = stride();
                        feet.set(actor, foot);
                    }
                    const position = figureGroundPosition(actor);
                    if (position) contact(foot, position, at, false);
                }
            }
            timer = window.setTimeout(tick, 94);
        };

        // Observe the viewport itself, not the current chunk. The player can
        // step onto open land while the last painted district is still mounted.
        const observer = new IntersectionObserver(entries => {
            visible = entries[entries.length - 1].isIntersecting;
            tick();
        });
        observer.observe(board);
        motion.addEventListener('change', tick);
        document.addEventListener('visibilitychange', tick);
        const uncover = subscribeCombatCover(tick);
        return () => {
            observer.disconnect();
            uncover();
            unobserve();
            motion.removeEventListener('change', tick);
            document.removeEventListener('visibilitychange', tick);
            window.clearTimeout(timer);
            node.replaceChildren();
            for (const key of ['--shadow-x', '--shadow-y', '--shadow-strength', '--tide-motion', '--harbor-light', '--harbor-flight']) board.style.removeProperty(key);
        };
    }, [biome, sector, weather, player, mask]);
    return <div className="ground-contacts" ref={layer} aria-hidden="true" />;
}
