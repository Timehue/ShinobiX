import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { MerchantRunView } from '../../../shared/merchant-run';
import { CART_SPEED, cartDistance, pointOnRoad } from '../../../shared/merchant-road';
import { cartRoad, tracedRoads, type Traced } from '../lib/merchant-cart-road';
import { CART_SHEET, CART_STRIDE, cartFacing, drawMerchantCart, drawRobbedCart, ROBBED_CART, type CartFacing } from '../lib/merchant-cart-art';
import { cellCentre, sectorGridSpacing, WORLD_FIGURE_SCALE } from '../lib/sector-marker';
import { inNpcLayer, layerNpcByDepth, npcBoard, useSectorNpcLayer } from '../lib/sector-npc-layer';
import { isCoveredByCombat, subscribeCombatCover } from '../lib/combat-cover';
import { WorldCrossing } from '../lib/world-player-position';
import { layoutWandererLabels } from '../lib/wanderer-label-layout';

const sheets = new Map<string, Promise<HTMLImageElement>>();
function cartSheet(name: string): Promise<HTMLImageElement> {
    const known = sheets.get(name);
    if (known) return known;
    const image = new Image();
    image.src = `/world-figures/cart/${name}`;
    const load = image.decode().then(() => image, (error) => { sheets.delete(name); throw error; });
    sheets.set(name, load);
    return load;
}

/** Sheet pixels to a tile: the driver comes out the size of the other people on the road. */
const PER_TILE = 290 / WORLD_FIGURE_SCALE, WIDE = 860, HIGH = 760, GROUND = 520;

/**
 * The merchant's horse and cart, rolling along the painted road. Where he is
 * comes from the run's clock. When a read moves that clock (the guards hurry
 * him, or a fight held him), he catches up at a quicker walk, never in a jump.
 */
export function MerchantCart({ run, at, sector, onEngage }: {
    run: MerchantRunView;
    /** When `run` was read, on this device's clock. */
    at: number;
    sector: number;
    onEngage: () => void;
}) {
    const layer = useSectorNpcLayer(), crossing = useContext(WorldCrossing);
    const wrap = useRef<HTMLDivElement>(null), figure = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
    const [art, setArt] = useState<{ traced: Traced; sheet: HTMLImageElement; name: string } | null>(null);
    const picture = run.wreck ? ROBBED_CART : CART_SHEET;
    const clock = useRef({ run, at });
    useLayoutEffect(() => { clock.current = { run, at }; }, [run, at]);
    useEffect(() => {
        let gone = false, retry = 0;
        const begin = () => Promise.all([tracedRoads(), cartSheet(picture)]).then(
            ([traced, sheet]) => { if (!gone) setArt({ traced, sheet, name: picture }); },
            () => { if (!gone) retry = window.setTimeout(begin, 5000); });
        void begin();
        return () => { gone = true; window.clearTimeout(retry); };
    }, [picture]);

    useEffect(() => {
        const board = npcBoard(wrap.current, layer), fig = figure.current, view = canvas.current, ctx = view?.getContext('2d');
        if (!art || !board || !fig || !view || !ctx) return;
        let frame = 0, last = 0, along = -1, slipCol = 0, slipRow = 0, strides = 0, rolled = 0, speed = 0, key = '', drawn = '', guarded = false;
        let facing: CartFacing | undefined, road: ReturnType<typeof cartRoad> | undefined;
        let size = { w: 0, h: 0, padX: 0, padY: 0, gapX: 0, gapY: 0 }, tile = 0, scale = 1;
        const observer = new ResizeObserver(() => {
            const box = board.getBoundingClientRect(), gaps = sectorGridSpacing(getComputedStyle(board));
            size = { w: box.width, h: box.height, ...gaps };
            tile = (box.width - 2 * gaps.padX - 11 * gaps.gapX) / 12;
            scale = Math.min(2, window.devicePixelRatio || 1) * tile / PER_TILE;
            view.width = Math.round(WIDE * scale);
            view.height = Math.round(HIGH * scale);
            Object.assign(view.style, { width: `${WIDE * tile / PER_TILE}px`, height: `${HIGH * tile / PER_TILE}px` });
            Object.assign(fig.style, { width: `${tile * 2 * WORLD_FIGURE_SCALE}px`, height: `${tile * 1.2 * WORLD_FIGURE_SCALE}px` });
            drawn = '';
        });
        observer.observe(board);
        const paint = (way: CartFacing) => {
            const next = `${way.view}${way.mirror}:${strides.toFixed(3)}:${guarded}`;
            if (next === drawn) return;
            drawn = next;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, view.width, view.height);
            ctx.setTransform(scale, 0, 0, scale, WIDE / 2 * scale, GROUND * scale);
            if (art.name === ROBBED_CART) drawRobbedCart(ctx, art.sheet);
            else drawMerchantCart(ctx, art.sheet, way, strides, rolled, guarded);
        };
        const tick = (now: number) => {
            frame = requestAnimationFrame(tick);
            const { run, at } = clock.current, passed = Date.now() - at, live = run.status === 'travelling', { wreck } = run;
            if (live) guarded = run.stop.npcGuards + run.stop.riders > 0;
            if (!tile || !size.h) return;
            const next = wreck?.next ?? run.next, which = `${run.previous}>${next ?? ''}`;
            if (!road || which !== key) {
                const was = road && pointOnRoad(road.line, along);
                road = cartRoad(art.traced, sector, run.previous, next); key = which;
                // The other road can run a little beside this one: he drifts across to it.
                if (was) { const is = pointOnRoad(road.line, along); slipCol += was.col - is.col; slipRow += was.row - is.row; }
            }
            const { line, fork } = road;
            const target = wreck ? cartDistance(line, fork, wreck.hereMs, wreck.hopInMs) : live ? cartDistance(line, fork, run.hereMs + passed, Math.max(0, run.hopInMs - passed))
                : Math.min(line.length, (run.hereMs + passed) / 1000 * CART_SPEED);
            const dt = Math.min(.1, (now - last) / 1000), gap = target - along;
            // First sight, or back from a hidden tab or a fight: he is where the clock says.
            const seenAnew = along < 0 || now - last > 1500 || !!wreck;
            last = now;
            let step = 0;
            if (seenAnew) { along = target; speed = slipCol = slipRow = 0; }
            else {
                // Ease in and out of the walk. He never backs up.
                const want = gap <= .002 ? 0 : Math.min(CART_SPEED * 2.4, gap * 2.5);
                speed += Math.max(-dt * .5, Math.min(dt * .35, want - speed));
                step = Math.max(0, Math.min(gap, speed * dt));
                along += step;
            }
            // The direction of the road under the whole cart, not of one bend in it.
            const a = pointOnRoad(line, along - .7), b = pointOnRoad(line, along + .7), way = cartFacing(b.col - a.col, b.row - a.row, facing);
            facing = way;
            strides += step * PER_TILE / CART_STRIDE(way.view);
            rolled += step * PER_TILE;
            const slip = Math.hypot(slipCol, slipRow), kept = slip > .001 ? Math.max(0, 1 - CART_SPEED * dt / slip) : 0;
            slipCol *= kept; slipRow *= kept;
            const on = pointOnRoad(line, along), spot = { col: on.col + slipCol, row: on.row + slipRow };
            fig.style.transform = `translate(${cellCentre(size.w, 12, spot.col, size.padX, size.gapX)}px, ${cellCentre(size.h, 12, spot.row, size.padY, size.gapY)}px) translate(-50%, -82%)`;
            fig.dataset.cartAt = `${spot.col.toFixed(3)},${spot.row.toFixed(3)}`;
            fig.dataset.cartView = `${way.view}${way.mirror ? 'm' : ''}`;
            layerNpcByDepth(wrap.current, spot.row);
            layoutWandererLabels(fig);
            paint(way);
        };
        const start = () => {
            cancelAnimationFrame(frame);
            if (!document.hidden && !isCoveredByCombat()) frame = requestAnimationFrame(tick);
        };
        const uncover = subscribeCombatCover(start);
        document.addEventListener('visibilitychange', start);
        start();
        return () => { cancelAnimationFrame(frame); observer.disconnect(); uncover(); document.removeEventListener('visibilitychange', start); };
    }, [art, layer, sector]);

    return inNpcLayer(layer, <div className="sector-wanderer-overlay" ref={wrap}>
        <div className="sector-avatar-figure sector-wanderer-figure merchant-cart" ref={figure} role="button" tabIndex={0} aria-label="Merchant's Cart" inert={crossing} hidden={!art}
            onClick={onEngage} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); if (!event.repeat) onEngage(); } }}>
            <canvas ref={canvas} aria-hidden="true" />
            <span className="sector-wanderer-label" style={{ borderBottomColor: '#fbbf24' } as CSSProperties}>Merchant's Cart</span>
        </div>
    </div>);
}
