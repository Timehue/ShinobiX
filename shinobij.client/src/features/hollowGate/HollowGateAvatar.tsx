/*
 * HollowGateAvatar — the player's avatar as a grounded, walking overlay inside
 * the dungeon board (the SectorAvatar presentation adapted to the shrine).
 *
 * The dungeon board is fixed-pixel (tile size known), so this is simpler than
 * SectorAvatar's grid-measuring version — but unlike sectors the shrine has
 * WALLS, so the sprite must never beeline across the map: every position
 * change is enqueued as a WAYPOINT and the sprite glides through them in
 * order, retracing the actual walked path (cardinal segments). If it falls
 * behind a fast walk it speeds up rather than cutting corners.
 *
 * Renderer-only and self-contained: pointer-events none, never touches run
 * state. Honors prefers-reduced-motion (snaps instantly, no bob).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { HOLLOW_GATE_STEP_MS } from "./use-hollow-gate-walk";
import { SectorModelFigure, type SectorModelHandle } from "../../components/SectorModelFigure";
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import { partySpread, type Nameplate } from '../../components/underground/projection';
import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { footfallAt, restDirection, runningClips, stride } from '../../components/underground/actor-motion';
import { peerStandingKind } from '../../lib/peer-standing-kind';
import type { PlayerModel, SprintStyle } from "../../lib/player-model";
import { glideGraceMs, glidePaceMs } from "../../lib/glide-pace";
import { stepsSince, type ExpeditionPath } from '../../../../shared/expedition-path';

const RESIDENT_STEP_MS = 300;

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined"
        && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export type GroundProjection = (x: number, y: number) => { x: number; y: number };

export function HollowGateAvatar({ project, tileX, tileY, tilePx, name, onSelect, disposition, intent, label, labelSide, nameplate, flank, path,
    facing: { lookRight, lookAway }, atShrine,
    artBase, modelKind, equipped, sprintStyle, self }: {
    project?: GroundProjection;
    tileX: number;
    tileY: number;
    tilePx: number;
    name: string;
    onSelect?: () => void;
    disposition?: 'friendly' | 'hostile';
    intent?: 'hunt' | 'engaged' | 'return' | 'swept';
    label?: string;
    nameplate?: Nameplate;
    facing: { lookRight?: boolean; lookAway?: boolean };
    flank?: 'left' | 'right';
    atShrine?: boolean;
    labelSide?: 'left' | 'right' | 'center';
    path?: ExpeditionPath;
    artBase?: string | null;
    modelKind?: string;
    equipped?: PlayerModel;
    sprintStyle?: SprintStyle;
    /** The player's own avatar (decodes its figure first). */
    self?: boolean;
}) {
    const figRef = useRef<HTMLDivElement | null>(null);
    const spriteRef = useRef<HTMLSpanElement | null>(null);
    const model = useRef<SectorModelHandle>(null);
    const posRef = useRef({ x: tileX, y: tileY });
    const lastSnapshot = useRef({ x: tileX, y: tileY, sequence: path?.sequence ?? 0 });
    const waypointsRef = useRef<Array<{ x: number; y: number }>>([]);
    const facingRef = useRef(1);
    const footfall = useRef(0);
    const track = useRef<HTMLSpanElement>(null);
    const rafRef = useRef(0);
    const lastTsRef = useRef(0);
    const lastQueuedRef = useRef(Number.NEGATIVE_INFINITY);
    const paceRef = useRef(0);
    const tileRef = useRef(tilePx);
    const paint = useCallback((moving = false, snap = false) => {
        const fig = figRef.current;
        if (!fig) return;
        const x = posRef.current.x + .5, y = posRef.current.y + .5;
        const point = project?.(x, y) ?? { x, y };
        const cx = point.x * tileRef.current, cy = point.y * tileRef.current;
        if (project) fig.style.zIndex = String(Math.round(point.y * 10) + (self ? 1000 : 500));
        // Anchor the figure's BASE on the tile centre (the feet, not the head).
        fig.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, var(--hg-avatar-anchor, -88%))`;
        spriteRef.current?.style.setProperty("--face", String(facingRef.current));
        const width = tileRef.current * 12;
        if (snap) model.current?.snap(cx, cy, width);
        // The player paces at the sector run speed, so it plays the run clip.
        // Residents keep choosing their clip from the ground they cover.
        else model.current?.place(cx, cy, width, moving, disposition ? undefined : 'run', moving);
    }, [self, project, disposition]);

    useLayoutEffect(() => { tileRef.current = tilePx; paint(false, true); }, [tilePx, artBase, modelKind, equipped?.assetId, equipped?.version, sprintStyle, paint]);

    function stopGlide() {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
        lastTsRef.current = 0;
        waypointsRef.current = [];
        figRef.current?.classList.remove('is-walking');
    }

    useEffect(() => {
        const prior = lastSnapshot.current;
        const route = path ? stepsSince(path, prior.sequence, prior.y * path.width + prior.x, tileY * path.width + tileX) : null;
        lastSnapshot.current = { x: tileX, y: tileY, sequence: path?.sequence ?? 0 };
        // Resuming a saved room can replace the spawn with a remote tile.
        // Without a recorded path, interpolating that jump crosses walls.
        const jump = !route && Math.abs(tileX - prior.x) + Math.abs(tileY - prior.y) > 1;
        if (document.hidden || prefersReducedMotion() || jump || (path && !route)) {
            stopGlide();
            posRef.current = { x: tileX, y: tileY };
            paint(false, true);
            return;
        }
        // Enqueue the new logical tile as a waypoint (skip exact duplicates).
        const q = waypointsRef.current;
        const tail = q.length > 0 ? q[q.length - 1] : posRef.current;
        const stepMs = disposition ? RESIDENT_STEP_MS : HOLLOW_GATE_STEP_MS;
        if (route && !route.length) return;
        if (route?.length || tail.x !== tileX || tail.y !== tileY) {
            if (path && route) {
                for (const tile of route) q.push({ x: tile % path.width, y: Math.floor(tile / path.width) });
            } else q.push({ x: tileX, y: tileY });
            // The next step is issued only after this one commits and the shrine
            // re-renders, so on a busy device steps land further apart than one
            // glide. Pace the glide to them (lib/glide-pace) instead of braking
            // on every tile.
            const queuedAt = performance.now();
            paceRef.current = glidePaceMs(paceRef.current || stepMs, stepMs, queuedAt - lastQueuedRef.current);
            lastQueuedRef.current = queuedAt;
        }
        if (q.length === 0) {
            // Nothing to glide to — make sure the walk styling is off (also
            // self-heals if a hot-reload interrupted a previous glide loop).
            paint();
            if (!rafRef.current) figRef.current?.classList.remove("is-walking");
            return;
        }
        if (!project) figRef.current?.classList.add("is-walking");
        if (rafRef.current) return;                 // glide or braking loop already running

        lastTsRef.current = performance.now();
        let lastTravel = 0;
        const tick = (ts: number) => {
            const paceMs = Math.max(stepMs, paceRef.current);
            const tilesPerSecond = 1000 / paceMs;
            if (!lastTsRef.current) lastTsRef.current = ts;
            // A slow display can present a whole step in one frame. The single
            // queue head below still prevents crossing a corner in that frame.
            const dt = Math.max(0, Math.min(stepMs, ts - lastTsRef.current)) / 1000;
            lastTsRef.current = ts;
            const queue = waypointsRef.current;
            const head = queue[0];
            if (!head) {
                if ((project || model.current) && ts - lastTravel < glideGraceMs(paceMs, stepMs)) {
                    rafRef.current = requestAnimationFrame(tick);
                    return;
                }
                figRef.current?.classList.remove("is-walking");
                rafRef.current = model.current?.stop() ? requestAnimationFrame(tick) : 0;
                return;
            }
            const p = posRef.current;
            const dx = head.x - p.x;
            const dy = head.y - p.y;
            const dist = Math.hypot(dx, dy);
            // Catch-up: a long queue means the walk is outpacing us — hustle.
            const speed = tilesPerSecond * (queue.length > 2 ? 1.8 : queue.length > 1 ? 1.3 : 1);
            const step = speed * dt;
            const before = footfall.current;
            if (project && step > 0 && dist > 0) {
                footfall.current = stride(figRef.current, footfall.current, dx, dy, Math.min(dist, step));
                figRef.current?.classList.add("is-walking");
            }
            const horizontal = project ? project(dx, dy).x : dx;
            if (Math.abs(horizontal) > 0.02) { facingRef.current = horizontal < 0 ? -1 : 1; }
            if (dist <= step || dist < 0.02) {
                posRef.current = { x: head.x, y: head.y };
                queue.shift();
            } else {
                posRef.current = { x: p.x + (dx / dist) * step, y: p.y + (dy / dist) * step };
            }
            footfallAt(track.current, before, footfall.current, posRef.current, tileRef.current);
            paint(true);
            lastTravel = ts;
            rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        // No cleanup between waypoints — the loop drains the queue and stops
        // itself; unmount cleanup below cancels for real.
    }, [tileX, tileY, tilePx, disposition, paint, path, project]);

    // rAF suspends in hidden tabs, which would freeze a glide mid-stride and
    // replay the backlog on return. Snap to the newest waypoint instead.
    useEffect(() => {
        const snap = () => {
            const q = waypointsRef.current;
            if (q.length > 0) posRef.current = q[q.length - 1];
            stopGlide();
            paint(false, true);
        };
        const onVis = () => { if (document.hidden) snap(); };
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const onMotion = () => { if (motion.matches) snap(); };
        document.addEventListener("visibilitychange", onVis);
        window.addEventListener('pagehide', snap);
        motion.addEventListener('change', onMotion);
        return () => {
            document.removeEventListener("visibilitychange", onVis);
            window.removeEventListener('pagehide', snap);
            motion.removeEventListener('change', onMotion);
            stopGlide();
        };
    }, [paint]);

    const kind = modelKind ?? (disposition === 'friendly' ? 'underground-medic' : 'underground-patrol');
    const pose = atShrine ? 'catacombs-keeper' : peerStandingKind(name, kind);
    const runner = !!project && runningClips.has(pose);
    const figSize = project ? Math.min(64, tilePx * .76) : Math.min(56, tilePx * 0.64);

    return (<>
        {runner && self && <span className="run-track" ref={track} aria-hidden="true"><i/><i/></span>}
        <div data-runner={runner || undefined} className={`hg-avatar${disposition ? ` hg-wanderer is-${disposition}` : ''}${labelSide ? ' hg-party-figure' : ''}`} ref={figRef} data-flank={flank} data-intent={intent}
            style={{ width: figSize, height: figSize * 1.28,
                '--party-offset': labelSide && flank ? partySpread(flank) * 100 + '%' : undefined } as CSSProperties} aria-hidden={onSelect || disposition ? undefined : true}
            role={onSelect ? 'button' : disposition ? 'img' : undefined} tabIndex={onSelect ? 0 : undefined}
            aria-label={onSelect || disposition ? `${name}, ${label}` : undefined}
            onClick={onSelect} onKeyDown={onSelect ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onSelect(); } } : undefined}>
            <span className="hg-avatar-shadow" />
            {artBase && modelKind && <SectorModelFigure key={modelKind} ref={model} idleAtPost={atShrine} kind={modelKind} accountName={name}
                equipped={equipped} style={sprintStyle} artBase={artBase} self={self} restLook={restDirection(lookRight, lookAway)} />}
            <span className="hg-avatar-aura" />
            <span className="hg-avatar-sprite" ref={spriteRef}>
                <WorldStandingFigure kind={kind} name={name} />
                {project && <ExpeditionActor kind={pose}
                    right={lookRight} away={lookAway} seed={name} travel={!atShrine} />}
            </span>
            {label && <span className="hg-avatar-label" data-party-side={labelSide} data-below={nameplate?.below || undefined}
                data-point={nameplate?.shift ? nameplate.shift < 0 ? 'right' : 'left' : undefined}
                style={nameplate ? { marginLeft: nameplate.shift, '--plate-gap': Math.abs(nameplate.shift) + 'px',
                    maxWidth: labelSide ? nameplate.bounds.halfWidth * 2 : undefined } as CSSProperties : undefined}>
                <b>{name}</b><small>{label}</small>
            </span>}
        </div>
    </>);
}
