import { useEffect, useRef, useState } from 'react';
import type { ResourcePublicAttempt } from '../../../shared/resource-gathering';
import { SKYSPLIT_BILLET_GEN, SKYSPLIT_BILLETS, SKYSPLIT_FIELD_ASPECT, SKYSPLIT_LAUNCH_ARM_MS, SKYSPLIT_LAUNCH_LIMIT_MS, SKYSPLIT_MAX_SWIPES, SKYSPLIT_READY_MS, SKYSPLIT_SETTLE_MS,
    SKYSPLIT_SWIPE_GAP_MS, scoreSkysplit, skysplitDemoEvents, skysplitLevel, skysplitLevelSwipe, skysplitOffLevel, skysplitPose, skysplitSeed, skysplitTolerance,
    type SkysplitEvent, type SkysplitPiece, type SkysplitSwipe } from '../../../shared/skysplit';
import { createKunaiElapsedClock } from '../lib/kunai-fishing-clock';
import { playGameSfx, primeGameAudio } from '../lib/game-audio';
import { drawSkysplit, type SkysplitArt, type SkysplitTrail } from './skysplit-renderer';
import './skysplit.css';

const ART = '/assets/woodcutting/';
/** A drag shorter than this (height units) is a tap that picks a piece instead. */
const MIN_SWIPE = 6;
/** Animation mode shows the whole demonstration, but never holds the player longer than this. */
const RELAXED_LIMIT_MS = 12_000;
const clampField = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;

/** Skysplit (docs/plans/gear-schematics-plan.md Part A). The launch and the cuts
 * are scored by the shared module on both sides; the server replays them from
 * its sealed seed and tree level. */
export default function Skysplit({ attempt, busy, resolve }: {
    attempt: ResourcePublicAttempt; busy: boolean; resolve: (input: Record<string, unknown>) => void;
}) {
    const seed = skysplitSeed(attempt), level = skysplitLevel(attempt.wood?.level), relaxed = attempt.mode === 'relaxed';
    const key = `outpost-skysplit:${attempt.id}`;
    const [demo] = useState(() => skysplitDemoEvents(seed, level));
    const [readElapsed] = useState(() => createKunaiElapsedClock(attempt.startedAt));
    const [events, setEvents] = useState<SkysplitEvent[]>(() => {
        try {
            const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
            return scoreSkysplit(seed, level, saved, Number.POSITIVE_INFINITY, true) ? saved as SkysplitEvent[] : [];
        } catch { return []; }
    });
    const [elapsed, setElapsed] = useState(readElapsed);
    const [selected, setSelected] = useState(1);
    const canvas = useRef<HTMLCanvasElement>(null), drag = useRef<{ id: number; x: number; y: number } | null>(null);
    const trail = useRef<SkysplitTrail | null>(null), inputRef = useRef(events), selectedRef = useRef(selected);
    const resolveRef = useRef(resolve), submitted = useRef(false);
    useEffect(() => { resolveRef.current = resolve; }, [resolve]);
    useEffect(() => { inputRef.current = events; }, [events]);
    const release = () => { drag.current = null; trail.current = null; };

    const shown = relaxed ? demo.filter(event => event.at <= elapsed) : events;
    const live = scoreSkysplit(seed, level, shown, elapsed, true)!;
    const launch = live.launch, lastAt = shown.at(-1)?.at ?? -Infinity;
    const open = live.pieces.filter(piece => piece.state === 'whole' && piece.gen < SKYSPLIT_BILLET_GEN && piece.bornAt < elapsed);
    const landed = Boolean(launch && elapsed >= launch.landAt);
    // `over` ends play; `done` submits. A finished run waits for the stack to
    // settle first, which also lets the server's clock pass the last cut (the
    // client clock is only an estimate of server time).
    const over = relaxed ? elapsed >= RELAXED_LIMIT_MS || (live.finished && elapsed - lastAt >= SKYSPLIT_SETTLE_MS) : live.finished || landed;
    const done = relaxed ? over && elapsed >= 3000 : landed || (live.finished && elapsed - lastAt >= SKYSPLIT_SETTLE_MS);
    const waiting = !launch, canLaunch = !relaxed && waiting && !busy && elapsed >= SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_ARM_MS;
    const swipes = events.length - (events[0]?.kind === 'launch' ? 1 : 0);
    // A log that went up on its own (nobody threw it) cannot be cut.
    const canCut = !relaxed && Boolean(launch) && !launch?.auto && !over && !busy && swipes < SKYSPLIT_MAX_SWIPES;
    const target = open.find(piece => piece.id === selected) ?? open[0];
    useEffect(() => { selectedRef.current = target?.id ?? 0; }, [target]);

    useEffect(() => {
        if (done) return;
        const timer = window.setInterval(() => setElapsed(readElapsed()), 50);
        return () => clearInterval(timer);
    }, [readElapsed, done]);
    useEffect(() => {
        if (!done || submitted.current) return;
        submitted.current = true;
        resolveRef.current(relaxed ? {} : { events: inputRef.current });
    }, [done, relaxed]);
    useEffect(() => { if (!relaxed) canvas.current?.focus(); }, [relaxed]);

    useEffect(() => {
        const element = canvas.current, ctx = element?.getContext('2d');
        if (!element || !ctx) return;
        const load = (src: string) => { const image = new Image(); image.src = src; return image; };
        const art: SkysplitArt = { backdrop: load(`${ART}skysplit-grove.webp`), knot: load(`${ART}log-knot-v1.webp`),
            ring: load(`${ART}skysplit-ring-v1.webp`), slash: load(`${ART}skysplit-slash-v1.webp`), splinters: load(`${ART}skysplit-splinters-v1.webp`),
            pieces: ['log-whole', 'log-half', 'log-quarter', 'log-billet'].map(name => load(`${ART}${name}-v1.webp`)) };
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        let frame = 0, width = 0, height = 0;
        const observer = new ResizeObserver(() => {
            const box = element.getBoundingClientRect(); width = box.width; height = box.height;
            const dpr = Math.min(2, devicePixelRatio || 1);
            element.width = Math.round(width * dpr); element.height = Math.round(height * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        });
        observer.observe(element);
        function paint() {
            const at = readElapsed();
            const current = relaxed ? demo.filter(event => event.at <= at) : inputRef.current;
            const state = scoreSkysplit(seed, level, current, at, true)!;
            const chosen = state.launch && state.pieces.find(piece => piece.id === selectedRef.current && piece.state === 'whole' && piece.gen < SKYSPLIT_BILLET_GEN);
            if (width && height) drawSkysplit(ctx!, width, height, art, {
                seed, at, launch: state.launch, pieces: state.pieces, cuts: state.cuts, trail: trail.current, reduced: motion.matches,
                swipes: current.filter((event): event is SkysplitSwipe => event.kind === 'swipe'),
                guide: !relaxed && chosen && state.launch && at < state.launch.landAt ? { pieceId: chosen.id, line: skysplitLevelSwipe(chosen, state.launch, at) } : null,
            });
            if (!document.hidden) frame = requestAnimationFrame(paint);
        }
        function visible() { cancelAnimationFrame(frame); if (!document.hidden) paint(); release(); }
        document.addEventListener('visibilitychange', visible); window.addEventListener('blur', release); paint();
        return () => { cancelAnimationFrame(frame); observer.disconnect(); document.removeEventListener('visibilitychange', visible); window.removeEventListener('blur', release); };
    }, [readElapsed, seed, level, demo, relaxed]);

    function point(clientX: number, clientY: number) {
        const box = canvas.current!.getBoundingClientRect();
        return { x: clampField((clientX - box.left) / box.width * 100), y: clampField((clientY - box.top) / box.height * 100) };
    }
    function commit(updated: SkysplitEvent[], at: number) {
        if (!scoreSkysplit(seed, level, updated, Number.POSITIVE_INFINITY, true)) return false;
        inputRef.current = updated; setElapsed(at); setEvents(updated);
        try { sessionStorage.setItem(key, JSON.stringify(updated)); } catch { /* memory only */ }
        return true;
    }
    function launchLog() {
        const at = Math.floor(readElapsed());
        if (!canLaunch || inputRef.current.length || at > SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_LIMIT_MS) return;
        if (!commit([{ kind: 'launch', at }], at)) return;
        primeGameAudio(['evade', 'impact-light']); playGameSfx('evade', { gain: .8, playbackRate: .8, channel: 'woodcutting' });
    }
    /** `stroke` is a drag; null is the button, which cuts level through the chosen piece. */
    function cut(stroke: SkysplitTrail | null) {
        const at = Math.floor(readElapsed()), current = inputRef.current;
        const state = scoreSkysplit(seed, level, current, at, true);
        if (!canCut || !state?.launch || state.launch.auto || at >= state.launch.landAt || at - (current.at(-1)?.at ?? -Infinity) < SKYSPLIT_SWIPE_GAP_MS) return;
        const chosen = state.pieces.find(piece => piece.id === selectedRef.current && piece.state === 'whole' && piece.gen < SKYSPLIT_BILLET_GEN && piece.bornAt < at);
        const next: SkysplitSwipe | undefined = stroke ? { kind: 'swipe', at, ...stroke } : chosen && skysplitLevelSwipe(chosen, state.launch, at);
        if (!next || !commit([...current, next], at)) return;
        primeGameAudio(['evade', 'impact-light']); playGameSfx('evade', { gain: .7, playbackRate: 1.5, channel: 'woodcutting' });
        const after = scoreSkysplit(seed, level, [...current, next], Number.POSITIVE_INFINITY, true)!;
        if (after.tally.splits > state.tally.splits) playGameSfx('impact-light', { gain: .5, playbackRate: 1.1, channel: 'woodcutting' });
    }
    /** The piece nearest a tap. */
    function nearestPiece(x: number, y: number) {
        if (!launch || !open.length) return selected;
        const at = readElapsed(), far = (piece: SkysplitPiece) => {
            const pose = skysplitPose(piece, launch, at);
            return Math.hypot((pose.x - x) * SKYSPLIT_FIELD_ASPECT, pose.y - y);
        };
        return open.reduce((best, piece) => far(piece) < far(best) ? piece : best, open[0]).id;
    }
    function moveSelection(step: number) {
        if (!open.length) return;
        const position = Math.max(0, open.findIndex(piece => piece.id === target?.id));
        setSelected(open[(position + step + open.length) % open.length].id);
    }

    const level0 = target && launch ? skysplitOffLevel(target, launch, elapsed) <= skysplitTolerance(level) : false;
    const billets = live.tally.billets;
    const message = relaxed ? 'Watch the log go up and come down as eight billets.'
        : over ? live.failed ? live.tally.splinters ? 'Cut across the grain, the log splintered. Your attempt is being recorded.' : 'The log came down whole. Your attempt is being recorded.'
            : billets === SKYSPLIT_BILLETS ? 'Eight clean billets. Stacking your timber…' : `${billets} of ${SKYSPLIT_BILLETS} billets. Stacking your timber…`
        : elapsed < SKYSPLIT_READY_MS ? 'Set your feet…'
        : waiting ? 'Tap as the ring closes on the log to throw it high.'
        : launch?.auto ? 'The log slipped from your grip. Throw it yourself next time.'
        : live.tally.splits ? 'Good. Split each piece again along its pale grain line.' : 'Swipe along the pale grain line to split the log. A cut across the grain splinters it.';
    const heading = relaxed ? 'Felling technique' : over ? live.failed ? 'The log is wasted' : 'Timber stacked' : waiting ? 'Read the ring' : 'Read the grain';
    return <div className="skysplit-game" data-done={done || undefined}>
        <div className="gather-game-heading"><div><p className="resource-kicker">Woodcutting · Skysplit</p><h3>{heading}</h3></div>
            <span className="gather-game-method">{relaxed ? 'Watch animation' : 'Launch · Split · Stack'}</span></div>
        <div className="skysplit-field">
            <canvas ref={canvas} tabIndex={relaxed ? -1 : 0} role="application" aria-label="Skysplit: a log to throw and split in the air" aria-describedby="skysplit-help skysplit-pieces"
                onPointerDown={event => {
                    if (!event.isPrimary || event.button !== 0) return;
                    event.preventDefault(); event.currentTarget.focus();
                    if (waiting) { launchLog(); return; }
                    if (!canCut) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const start = point(event.clientX, event.clientY);
                    drag.current = { id: event.pointerId, ...start }; trail.current = { x1: start.x, y1: start.y, x2: start.x, y2: start.y };
                }}
                onPointerMove={event => {
                    if (drag.current?.id !== event.pointerId) return;
                    const end = point(event.clientX, event.clientY);
                    trail.current = { x1: drag.current.x, y1: drag.current.y, x2: end.x, y2: end.y };
                }}
                onPointerUp={event => {
                    const start = drag.current;
                    if (start?.id !== event.pointerId) return;
                    release();
                    const end = point(event.clientX, event.clientY);
                    if (Math.hypot((end.x - start.x) * SKYSPLIT_FIELD_ASPECT, end.y - start.y) >= MIN_SWIPE) cut({ x1: start.x, y1: start.y, x2: end.x, y2: end.y });
                    else setSelected(nearestPiece(end.x, end.y));
                }}
                onPointerCancel={release} onLostPointerCapture={release}
                onKeyDown={event => {
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); moveSelection(event.key === 'ArrowLeft' ? -1 : 1); }
                    else if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); if (waiting) launchLog(); else cut(null); }
                }} />
            {!relaxed && <div className="skysplit-tally" aria-label={`${billets} of ${SKYSPLIT_BILLETS} billets cut`}>
                <img src={`${ART}log-billet-v1.webp`} alt="" /><span>{billets} of {SKYSPLIT_BILLETS} billets</span>
                {launch && <time>{Math.max(0, Math.ceil((launch.landAt - elapsed) / 1000))}s</time>}</div>}
        </div>
        <p className="skysplit-status" role="status">{message}</p>
        <p className="skysplit-help" id="skysplit-help">{relaxed ? 'Animation mode uses your skill’s baseline success rate.'
            : 'Tap to throw · swipe along a piece’s grain to split it · or tap a piece and press Cut while its grain lies level · Arrows + Space'}</p>
        <span className="ui-sr-only" id="skysplit-pieces">{launch ? `${open.length} ${open.length === 1 ? 'piece' : 'pieces'} still to split.${target ? ` The chosen piece is ${level0 ? 'level' : 'turning'}.` : ''}` : 'The log is on the stump.'}</span>
        {!relaxed && !over && waiting && <button type="button" className="resource-primary" disabled={!canLaunch} onClick={launchLog}>Throw the log</button>}
        {!relaxed && !over && !waiting && <button type="button" className="resource-primary" data-level={level0 || undefined} disabled={!canCut || !target || elapsed - lastAt < SKYSPLIT_SWIPE_GAP_MS} onClick={() => cut(null)}>Cut while level</button>}
        {done && <button type="button" autoFocus className="resource-primary" disabled={busy} onClick={() => resolve(relaxed ? {} : { events: inputRef.current })}>{busy ? 'Recording result…' : 'Recover result'}</button>}
    </div>;
}
