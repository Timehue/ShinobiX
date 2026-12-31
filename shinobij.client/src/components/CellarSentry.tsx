import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { INFIL_DIRS, type InfiltrationView } from '../../../shared/infiltration';
import { prefersReducedMotion } from '../lib/device-tier';
import { glideGraceMs } from '../lib/glide-pace';
import { ExpeditionActor } from './underground/ExpeditionActor';
import { looking, stride } from './underground/actor-motion';
import { scenePosition } from './underground/projection';
import { WorldStandingFigure } from './WorldStandingFigure';

/** How long one step takes to walk, for the sentries, the player and the camera, when the server answers quickly. */
export const CELLAR_STEP_MS = 300;

/** A sentry of the cellars. Display only: he walks from the tile he was seen on to the one the server put him on. */
export function CellarSentry({ guard, x, y, tile, size, pace, zIndex, label }: {
    guard: InfiltrationView['guards'][number]; x: number; y: number; tile: number; size: number; zIndex: number; label: string;
    /** How long a step takes now, in ms. */
    pace: RefObject<number>;
}) {
    const root = useRef<HTMLSpanElement>(null);
    const drawn = useRef({ x, y }), goal = useRef({ x, y }), queue = useRef<Array<{ x: number; y: number }>>([]);
    const frame = useRef(0), phase = useRef(0), scale = useRef(tile);
    useLayoutEffect(() => {
        const node = root.current!;
        scale.current = tile;
        const paint = () => {
            const { left, top } = scenePosition(drawn.current.x, drawn.current.y, scale.current);
            node.style.left = `${left}px`; node.style.top = `${top}px`;
        };
        const before = goal.current;
        goal.current = { x, y };
        // Whole tiles: sharing the player's tile sets him a little to one side, and that is not a longer step.
        const gap = Math.abs(Math.floor(x) - Math.floor(before.x)) + Math.abs(Math.floor(y) - Math.floor(before.y));
        const place = () => { drawn.current = goal.current; queue.current = []; node.classList.remove('is-walking'); paint(); };
        if (gap > 1 || queue.current.length > 3 || document.hidden || prefersReducedMotion()) { place(); return; }
        if (x !== before.x || y !== before.y) queue.current.push(goal.current);
        paint();
        if (frame.current || !queue.current.length) return;
        let last = performance.now(), moved = last;
        const tick = (now: number) => {
            const dt = Math.max(0, Math.min(100, now - last)), head = queue.current[0], at = drawn.current;
            last = now;
            if (head) {
                const ax = head.x - at.x, ay = head.y - at.y, left = Math.hypot(ax, ay);
                const step = Math.min(left, dt / pace.current * (queue.current.length > 1 ? 1.5 : 1));
                if (step > 0) { phase.current = stride(node, phase.current, ax, ay, step); node.classList.add('is-walking'); }
                if (left - step < .001) { drawn.current = head; queue.current.shift(); }
                else drawn.current = { x: at.x + ax / left * step, y: at.y + ay / left * step };
                paint();
                moved = now;
            } else if (now - moved > glideGraceMs(pace.current, CELLAR_STEP_MS)) { node.classList.remove('is-walking'); frame.current = 0; return; }
            frame.current = requestAnimationFrame(tick);
        };
        frame.current = requestAnimationFrame(tick);
    }, [x, y, tile, pace]);
    useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
    const [dx, dy] = INFIL_DIRS[guard.facing], { lookRight, lookAway } = looking(dx, dy);
    return <span ref={root} className="stronghold-motion-avatar" role="img" aria-label={label} data-infiltration-guard={guard.id} data-cell={guard.pos}
        style={{ width: size, height: size, zIndex }}>
        <span className="stronghold-avatar" style={{ width: size, height: size }}>
            <WorldStandingFigure kind="cellar-sentry" />
            <ExpeditionActor kind="cellar-sentry" seed={guard.name} right={lookRight} away={lookAway} travel />
        </span>
    </span>;
}
