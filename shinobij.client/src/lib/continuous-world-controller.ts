import { worldFootOrder } from './world-foot-order';
import { crossingAt } from './world-crossing';
import { createWorldWalker } from '../../../shared/continuous-world-navigation';
import type { WorldPoint } from '../../../shared/continuous-world-space';
import { createFishingCameraLimit } from './world-fishing-camera';
import { trailCameraBounds } from './world-trail-camera';
import { easeLean, recordLean, type LeanView } from './world-camera-ease';
import { cameraLean, createContinuousWorldRenderer, worldTilePx, type LeanBox } from './continuous-world-renderer';
import { loadWorldCanvas } from './world-canvas';
import { clampWorldZoom, snapHeading, steppedWorldZoom, storeWorldZoom, storedWorldZoom, wheelZoomFactor } from './world-zoom';
import { loadContinuousWorld, worldAdoptRequest, worldMovementRequest, type WorldMovementReply } from './continuous-world-client';
import { bindContinuousWorldControl } from './continuous-world-control';
import { isRealtimePresenceLive } from './use-presence-socket';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';
import { createTapIndex, throughArch } from './world-tap';
import { createWorldMovePacer } from './world-move-pacing';
import { getLocalWorldPosition, setLocalWorldPosition } from './world-seam-peers';
import { playerGaitPace, playerGaitTilesPerSecond, type GroundStride } from '../../../shared/sector-model-motion';
import { createGaitBrake } from './world-gait-brake';
import { MOVEMENT_KEYS, heldDirection } from './held-direction';
import type { WorldRunWindow } from '../../../shared/world-run';

type Host = { space?: import('../../../shared/continuous-world-space').VersionedWorldSpace; canvas: HTMLCanvasElement; chunk: HTMLDivElement; marker: HTMLDivElement;
    /** An empty wrapper around the chunk that carries the camera's translate. Moving the chunk itself
     *  restyles every tile and resident in it (measured ~20x the cost on a slowed phone); moving a
     *  wrapper with no rules of its own does not. Without one the chunk is moved, as before. */
    mover?: HTMLDivElement | null;
    groundStride?: GroundStride;
    clipPace?: (gait: 'walk' | 'run') => number | undefined;
    sprintStyle?: () => import('../../../shared/player-model-ref').SprintStyle;
    gait?: () => 'walk' | 'run' | undefined;
    onRunWindow?: (run: WorldRunWindow) => void;
    onFigure?: (x: number, y: number, width: number, moving: boolean, gait?: 'walk' | 'run') => void;
    onPosition?: (sector: number, col: number, row: number, crossing: boolean) => void;
    /** A tap on painted ground of the current sector; true when a landmark there took it. */
    onTapTile?: (tile: number, localX: number, localY: number) => boolean;
    blocked: () => boolean;
    /** A fullscreen interior covers the world: stop drawing and sending until it closes. */
    paused?: () => boolean;
    /** Where the player is expected to stand (the arrival tile). The ground there is painted while the
     *  server's position is still on its way; the server's answer then places the player as before. */
    provisional?: { sector: number; tile: number };
    /** Ambient overlays of the mainland canvas (lib/world-ambient): water and leaves under the
     *  day/night veil, lamps above it. Absent on the Coast. */
    ambientMotion?: HTMLCanvasElement | null;
    ambientLights?: HTMLCanvasElement | null;
    /** The sector's weather now, for the strength of the wind in the trees. */
    weather?: () => string | undefined;
    onAuthority: (sector: number, tile: number) => void; onStatus: (status: string) => void; signal: AbortSignal };
/** The server walks a newer world graph than this tab loaded; only a reload can follow it. */
export const STALE_WORLD_STATUS = 'The world map was updated. Reload to keep exploring.';
const staleReply = (reply: WorldMovementReply, version: string) => Boolean(reply.worldPosition && reply.worldPosition.layoutVersion !== version);
const directions = MOVEMENT_KEYS;
export async function mountContinuousWorld(host: Host) {
    const { chunk, marker } = host;
    // One round trip: the server adopts its own cursor for this player and answers with it.
    const asked = worldAdoptRequest(host.signal);
    asked.catch(() => {}); // awaited below; this only keeps an early failure from going unhandled
    // The mainland canvas (lib/world-canvas.ts) loads beside the layout; without it the sector paintings show.
    const [world] = await Promise.all([loadContinuousWorld(host.space), loadWorldCanvas()]);
    host.signal.throwIfAborted();
    const renderer = createContinuousWorldRenderer(host.canvas, world.space, world.navigation, host);
    /** Lays the DOM layers (figure, landmarks, residents) over a drawn view. */
    // An inline style write restyles the element even when the value is the same, and the chunk holds
    // every tile button, landmark and resident: writing it each frame restyled all of them each frame
    // (most of a slow phone's frame in a busy sector). Only a changed value is written.
    const written = new WeakMap<HTMLElement, Map<string, string>>();
    const setStyle = (el: HTMLElement, property: string, value: string) => {
        let seen = written.get(el);
        if (!seen) written.set(el, seen = new Map());
        if (seen.get(property) === value) return;
        seen.set(property, value);
        el.style.setProperty(property, value);
    };
    const place = (view: ReturnType<typeof renderer.draw>, at: WorldPoint, moving = false, gait?: 'walk' | 'run') => {
        const size = view.tilePx * 12;
        host.onFigure?.(at.x * view.tilePx, at.y * view.tilePx, size, moving, gait);
        setStyle(chunk, 'width', `${size}px`);
        setStyle(chunk, 'height', `${size}px`);
        setStyle(chunk, '--world-tile-px', `${view.tilePx}px`);
        setStyle(host.mover ?? chunk, 'transform', `translate3d(${view.x}px,${view.y}px,0)`);
        if (host.space) {
            const feet = (at.y - view.chunk.y) / 12;
            setStyle(marker, 'left', (at.x - view.chunk.x) * view.tilePx + 'px');
            setStyle(marker, 'top', feet * size + 'px');
            setStyle(marker, 'z-index', chunk.hasAttribute('data-foot-sort') ? String(worldFootOrder(feet)) : '');
        }
        setStyle(marker, '--world-tile-px', `${view.tilePx}px`);
        renderer.foreground(view, at);
    };
    // The arrival tile's ground is on screen while the server's position is on its way (one
    // round trip), instead of an empty canvas. Nothing moves or sends until it answers.
    // The last confirmed cursor is exact; it is used when it names that same tile.
    const known = world.model.read(getLocalWorldPosition()), knownAt = known && world.model.location(known);
    const expected = host.provisional && (knownAt?.sector === host.provisional.sector && knownAt.tile === host.provisional.tile ? known
        : world.model.read(world.model.fallback(host.provisional.sector, host.provisional.tile)));
    // The player's zoom (scroll wheel, pinch), kept between visits. Drawn at its nearest step.
    let zoomWanted = storedWorldZoom(), storedStep = NaN;
    let preview = 0;
    const previewFrame = () => {
        if (!host.paused?.()) {
            const at = world.model.point(expected!);
            // The saved zoom is already on a step; the renderer holds it inside this view's range.
            place(renderer.draw(at, host.provisional!.sector, zoomWanted), at);
            // The player stands on the arrival tile from the first frame (the busy world otherwise hides them).
            marker.style.visibility = 'visible';
        }
        preview = requestAnimationFrame(previewFrame);
    };
    let initial!: WorldMovementReply, initialPosition!: NonNullable<ReturnType<typeof world.model.read>>;
    // A server without the `adopt` action refuses it as a move, with its cursor attached:
    // read that cursor and adopt it the old way (a second request) below.
    let legacyAdoption: boolean;
    try {
        if (expected) previewFrame();
        initial = await asked;
        host.signal.throwIfAborted();
        if (staleReply(initial, world.space.layoutVersion)) throw new Error(STALE_WORLD_STATUS);
        const read = world.model.read(initial.worldPosition);
        legacyAdoption = initial.adopted === undefined;
        if (!read || !(initial.ok || legacyAdoption)) throw new Error('World presence is not ready. Try again.');
        initialPosition = read;
    } catch (error) {
        renderer.dispose();
        marker.style.visibility = '';
        throw error;
    } finally {
        cancelAnimationFrame(preview);
    }
    if (initial.run) host.onRunWindow?.(initial.run);
    const walker = createWorldWalker(world.nodes, initialPosition.from, undefined, !!host.space);
    walker.restore(initialPosition);
    const crossings = worldRoadCrossings(world.space.roads);
    const limitFishingLean = createFishingCameraLimit(world.space.chunks);
    // Built at the first tap, so a tap measures only the nodes near it, not the whole world.
    let tapIndex: ReturnType<typeof createTapIndex> | null = null;
    let sequence = initial.sequence ?? 0, sector = initial.sector!, tile = initial.tile!;
    let held: WorldPoint | null = null, frame = 0, last = 0, lastSend = 0;
    const scene = host.canvas.parentElement;
    let slowFrames = 0, skipFrameSample = true;
    const resetFrameSample = () => { skipFrameSample = true; };
    document.addEventListener('visibilitychange', resetFrameSample);
    let releaseDirection: WorldPoint | null = null, fittedActive = false;
    let playingGait: 'walk' | 'run' | undefined;
    let fittedHeading: WorldPoint | null = null;
    let lastSpeed = 0;
    // Every movement key still down, oldest first. Releasing the newest key
    // returns to the one under it instead of stopping (hold W, tap D, keep W).
    const heldKeys: string[] = [];
    const forgetKey = (key: string) => { const at = heldKeys.indexOf(key); if (at >= 0) heldKeys.splice(at, 1); };
    let brake: ReturnType<typeof createGaitBrake> | null = null;
    let inFlight = false, disposed = false, stale = false, sentCursor = '', resyncing = false, drag: { x: number; y: number; moved: boolean } | null = null;
    let requestedSector = sector, retryAfter = 0, refusedInRow = 0, resumed = false;
    let pendingDestination: string | null = null;
    let startupThrottled = false;
    const pace = createWorldMovePacer(6.5);
    // A phone shows about 7 tiles. The camera leans so that the spot the player is about to use,
    // whoever is talking (with their bubble), the landmark at hand and the nearest resident fit beside them.
    let lean = [0, 0], leanGoal = lean, leanAt = 0, tilePx = 30, aimedFrom = { x: NaN, y: NaN }, aimedAcross = 0, aimUntil = 0, walked = false;
    // A press holds a standing player's view still until its click has landed, so what is under the
    // finger stays there. It lapses by itself: a lift outside the map never reaches this controller.
    let pressedUntil = 0;
    // The arrival preview was drawn unleaned, so that is the first view a tap can have been aimed at.
    let views: LeanView[] = expected ? [{ at: 0, lean: [0, 0] }] : [];
    // The view a tap was aimed at, the landmark or resident it was aimed at if the view has moved off
    // it since, and the one its click presses.
    let seen = lean, aimed: HTMLElement | null = null, pressing: HTMLElement | null = null;
    const aimedTarget = (x: number, y: number) => {
        const dx = (seen[0] - shift[0]) * tilePx, dy = (seen[1] - shift[1]) * tilePx;
        const target = Math.hypot(dx, dy) < 4 ? null : document.elementFromPoint(x + dx, y + dy)?.closest<HTMLElement>('button:not(:disabled),[role=button]');
        return target && chunk.contains(target) ? target : null;
    };
    // Where the camera actually is, off the player: only the lean, so at every zoom the player stays in the middle.
    let shift = [0, 0];
    const leanTargets = (across: number, down: number) => {
        const me = marker.getBoundingClientRect(), x = me.left + me.width / 2, y = me.bottom;
        const box = (r: DOMRect, top = r.top, left = r.left, right = r.right) => [(left - x) / tilePx, (top - y) / tilePx, (right - x) / tilePx, (r.bottom - y) / tilePx];
        const near = (b: LeanBox, d: number) => b[0] < d && b[2] > -d && b[1] < d && b[3] > -d;
        const spots: LeanBox[] = [], speakers: LeanBox[] = [], landmarks: LeanBox[] = [], residents: LeanBox[] = [];
        for (const figure of chunk.querySelectorAll<HTMLElement>('.sector-wanderer-figure')) {
            const r = figure.getBoundingClientRect(), bubble = figure.querySelector<HTMLElement>('.sector-wanderer-bubble'), half = (bubble?.offsetWidth ?? 0) / 2;
            if (!r.width || figure.style.visibility === 'hidden') continue;
            if (bubble) { const b = box(r, r.top - bubble.offsetHeight - 10, Math.min(r.left, r.x + r.width / 2 - half), Math.max(r.right, r.x + r.width / 2 + half)); if (near(b, 4.5)) speakers.push(b); }
            else { const b = box(r); if (near(b, 3.5)) residents.push(b); }
        }
        // A work point or gathering node beside the player is what they are about to use: it comes first,
        // whole, ahead of anyone talking. A landmark at hand comes after the speaker.
        for (const mark of chunk.querySelectorAll('.sector-life-point, .resource-world-node')) { const b = box(mark.getBoundingClientRect()); if (near(b, 1.5)) spots.push(b); }
        for (const mark of chunk.querySelectorAll<HTMLElement>('[data-footprint]')) {
            const b = box(mark.getBoundingClientRect());
            // A road counter can stand across a serving yard from its approach tile.
            if (mark.dataset.paintedApproach === String(tile)) spots.unshift(b);
            else if (near(b, 1.5)) landmarks.push(b);
        }
        residents.sort((a, b) => Math.hypot(a[0] + a[2], a[1] + a[3]) - Math.hypot(b[0] + b[2], b[1] + b[3]));
        const goal = across >= 12 ? [0, 0] : cameraLean([...spots, ...speakers, ...landmarks, ...residents.slice(0, 1)], across, down);
        let bounds = trailCameraBounds(world.space.roads, sector, walker.position, across, down, !!host.space);
        const framed = () => goal.map((value, i) => Math.max(bounds[i], Math.min(value, bounds[i + 2])));
        if (!host.space) return framed();

        // Keep the roof plate of a visible coast entrance in frame. The nearer
        // doorway takes priority when two names and the player cannot fit together.
        const doors = [];
        for (const plate of chunk.querySelectorAll('.coast-door-label')) {
            const door = box(plate.parentElement!.getBoundingClientRect());
            if (door[2] < goal[0] - across / 2 || door[0] > goal[0] + across / 2 ||
                door[3] < goal[1] - down / 2 || door[1] > goal[1] + down / 2) continue;
            doors.push({ label: box(plate.getBoundingClientRect()), distance: Math.hypot((door[0] + door[2]) / 2, door[3]) });
        }
        doors.sort((a, b) => a.distance - b.distance);
        const pad = 1 / tilePx;
        for (const { label } of doors) {
            const next = [Math.max(bounds[0], label[2] - across / 2), Math.max(bounds[1], label[3] - down / 2 + pad),
                Math.min(bounds[2], label[0] + across / 2), Math.min(bounds[3], label[1] + down / 2 - pad)];
            if (next[0] <= next[2] && next[1] <= next[3]) bounds = next;
        }
        return framed();
    };
    const resumable = (reply: WorldMovementReply) => refusedInRow === 1 && (reply.reason === 'speed' || reply.reason === 'busy');
    let coastRefusal = '';
    let arrival: { id: string; done: () => void } | undefined;
    let confirmed = initialPosition;
    function checkArrival() {
        if (arrival && !walker.moving && ((arrival.id === confirmed.from && confirmed.progress < 1e-9)
            || (arrival.id === confirmed.to && confirmed.progress > 1 - 1e-9))) {
            const { done } = arrival;
            arrival = undefined;
            done();
        }
    }
    function accept(reply: WorldMovementReply) {
        if (staleReply(reply, world.space.layoutVersion)) { stale = true; walker.stop(); held = null; host.onStatus(STALE_WORLD_STATUS); return false; }
        const cursor = world.model.read(reply.worldPosition);
        if (!cursor || reply.sequence === undefined || reply.sector === undefined || reply.tile === undefined) return false;
        sequence = reply.sequence; sector = reply.sector; tile = reply.tile;
        refusedInRow = reply.ok ? 0 : refusedInRow + 1;
        if (!reply.ok) {
            // A refused step puts the walker back on the server's cursor. A pace refusal
            // (network jitter ate the speed budget, or a step was still settling) clears on
            // the next update, so the walk goes on from there instead of dropping the
            // destination. Anything else (a fight, a lock, a stale sequence), or a second
            // refusal in a row, stops it.
            if (!resumable(reply)) { walker.stop(); held = null; }
            walker.restore(cursor); pace.reset();
        }
        confirmed = cursor;
        setLocalWorldPosition(reply.worldPosition);
        host.onAuthority(sector, tile);
        if (reply.ok) checkArrival(); else if (!resumable(reply)) arrival = undefined;
        return true;
    }
    async function send(force = false, gait = host.gait?.()) {
        if (inFlight || resyncing || disposed || stale || host.signal.aborted) return false;
        const cursor = walker.cursor(world.space.layoutVersion);
        if (!force && !pace.retrying && JSON.stringify(cursor) === sentCursor) return true;
        inFlight = true; const update = pace.next(cursor, performance.now() / 1000), signature = JSON.stringify(update.cursor), sentSector = sector;
        try {
            const presentation = gait ? { gait, style: host.sprintStyle?.() ?? 'A' } : undefined;
            const reply = await worldMovementRequest(update.cursor, sequence, host.signal, presentation);
            if (disposed || host.signal.aborted) return false;
            startupThrottled = reply.reason === 'throttled';
            if (reply.reason === 'coast-locked') coastRefusal = reply.error ?? 'That trail is closed.';
            if (accept(reply)) {
                if (reply.ok) pace.accepted(update, performance.now() / 1000);
                if (requestedSector === sentSector) requestedSector = sector;
                const stopped = !reply.ok && !resumable(reply);
                if (stopped) {
                    // The server just confirmed the restored position. Stay idle until
                    // fresh input, and give that walk its own transient retry.
                    sentCursor = JSON.stringify(walker.cursor(world.space.layoutVersion));
                    refusedInRow = 0;
                } else sentCursor = reply.ok ? signature : '';
                host.onStatus(coastRefusal || (stopped ? 'Movement paused. Choose a new destination.' : ''));
                return true;
            }
            if (!stale) pace.dropped(update);
            return false;
        } catch { if (!disposed) { pace.dropped(update); walker.stop(); held = null; host.onStatus('Connection interrupted. Movement paused.'); } }
        finally { inFlight = false; }
    }
    // The server adopted the stationary cursor (starting its clock before prediction) with the
    // first request. What a successful adopting send() records, recorded from that answer.
    let adopted: boolean | undefined = !legacyAdoption;
    if (adopted) {
        // The pacer is not given this answer's time: the request left before the world
        // loaded, so it can be seconds, and a slow first sample holds the walk under full
        // speed for several updates. The first step's answer sets it instead.
        sentCursor = JSON.stringify(walker.cursor(world.space.layoutVersion));
        setLocalWorldPosition(initial.worldPosition!);
        host.onAuthority(sector, tile);
    } else adopted = await send(true);
    // A remount can land inside the previous controller's socket throttle window.
    // Retry only that transient refusal, once, after its 80 ms admission window.
    if (!adopted && startupThrottled && !host.signal.aborted) {
        await new Promise<void>(resolve => {
            const timer = setTimeout(done, 125);
            function done() { clearTimeout(timer); host.signal.removeEventListener('abort', done); resolve(); }
            host.signal.addEventListener('abort', done, { once: true });
        });
        adopted = await send(true);
    }
    if (!adopted || host.signal.aborted) { renderer.dispose(); marker.style.visibility = ''; }
    if (!adopted) throw new Error('World presence is not ready. Try again.');
    if (host.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    let crossing = false;
    const chooseDestination = (destination: string, arrived?: () => void) => {
        if (host.blocked()) return;
        coastRefusal = '';
        const goal = world.nodes.get(destination);
        if (goal && (goal.road || goal.sector !== sector)) crossing = true;
        arrival = arrived ? { id: destination, done: arrived } : undefined;
        held = null; brake = null;
        // Closing a modal refreshes authority. Keep an input received during
        // that refresh instead of letting it discard the chosen route.
        if (resumed || resyncing || requestedSector !== sector) { pendingDestination = destination; return; }
        pendingDestination = null; walker.go(destination); checkArrival();
    };
    const go = (targetSector: number, targetTile: number, arrived?: () => void) => {
        const target = world.model.fallback(targetSector, targetTile);
        if (target) chooseDestination(target.from, arrived);
    };
    const unbind = bindContinuousWorldControl(destination => go(destination.sector, destination.tile, destination.arrived));
    function steer(direction: WorldPoint, replace: boolean) {
        coastRefusal = '';
        arrival = undefined;
        const gait=host.gait?.();
        // Only a reversal brakes to a stop and restarts. A 90-degree turn keeps the
        // stride: the walker finishes the tile it is on (walker.step re-routes to
        // that segment's end) and the figure changes facing on the same foot phase.
        const along = fittedHeading ? fittedHeading.x*direction.x+fittedHeading.y*direction.y : 0;
        if (fittedHeading && gait && !brake && along < -.5) {
            releaseDirection=fittedHeading;
            brake=createGaitBrake(lastSpeed,gait,playerGaitPace[gait]);
        } else if (brake && fittedActive && along > .9) {
            // Back to the heading still being travelled (a reverse tap let go, or a
            // key re-pressed while braking): carry on instead of stopping first.
            brake=null; releaseDirection=null;
        } else if (!fittedActive || !brake) {
            brake=null;
            if (replace) walker.stop();
        }
        held=direction; pendingDestination=null;
    }
    function keydown(event: KeyboardEvent) {
        const target = event.target as HTMLElement, key = event.key.toLowerCase();
        if (host.blocked() || target.closest('input,textarea,select,[contenteditable],[data-sector-hud],[role=dialog]')) return;
        if (key.startsWith('arrow') && target.closest('button,a,[role=button],[tabindex]:not(canvas):not([tabindex="-1"])')) return;
        if (key === 'escape' || (key === 'e' && !event.metaKey && !event.ctrlKey && !event.altKey)) { stopTravel(); return; }
        const direction = directions[key]; if (!direction) return;
        // Cmd+D, Ctrl+Arrow and the like are shortcuts, not steps. macOS also sends
        // no keyup for a key let go while Cmd is down, so it would stay "held".
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault(); event.stopImmediatePropagation();
        forgetKey(key); heldKeys.push(key);
        if (!event.repeat || !held) steer(heldDirection(heldKeys)!,true);
    }
    function releaseHeld() {
        if (!held) return;
        const gait = host.gait?.();
        if (!brake && gait && (walker.moving || fittedActive)) {
            releaseDirection = held;
            brake = createGaitBrake(lastSpeed, gait, playerGaitPace[gait]);
        }
        held = null;
    }
    const keyup = (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        // Any key released during the modifier may never report its keyup (macOS
        // Cmd), so nothing in the stack can be trusted afterwards: stop cleanly.
        if (key === 'meta' || key === 'control' || key === 'alt') { heldKeys.length = 0; releaseHeld(); return; }
        if (!directions[key]) return;
        forgetKey(key);
        // Letting go of either key of a diagonal straightens it; of the last key, stops.
        const next = heldDirection(heldKeys);
        if (!next || !held || host.blocked()) { if (!next) releaseHeld(); return; }
        if (next.x !== held.x || next.y !== held.y) steer(next, true);
    };
    // Fingers on the map. Two start a pinch; after a pinch, the finger left behind neither steers nor taps.
    const touches = new Map<number, { x: number; y: number }>();
    let pinch: { distance: number; zoom: number } | null = null, pinchSpent = false;
    // A finger held still on a touch screen keeps the player walking toward it until it lifts.
    let hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number; active: boolean } | null = null, holdAimAt = 0;
    const setZoom = (next: number) => { zoomWanted = clampWorldZoom(next, viewWidth, viewHeight); };
    const fingerSpread = () => { const [a, b] = [...touches.values()]; return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)); };
    // Discard the press as well as the current route. A captured pointer can
    // still lift on the canvas after Escape, a lost window focus or a modal.
    function resetGesture() {
        endHold(false);
        touches.clear(); pinch = null; pinchSpent = false;
        drag = null; aimed = pressing = null; pressedUntil = 0;
    }
    function stopTravel() {
        resetGesture();
        arrival = undefined; heldKeys.length = 0; held = null; brake = null;
        pendingDestination = null; walker.stop();
    }
    const onVisibility = () => { if (document.hidden) stopTravel(); };
    function endHold(release: boolean) {
        if (!hold) return;
        clearTimeout(hold.timer);
        if (hold.active && release) releaseHeld();
        hold = null;
    }
    /** Steers toward the held finger, from where the player stands on screen (the map centre, less the camera's shift). */
    function aimHold() {
        if (!hold?.active || host.blocked()) return;
        const rect = host.canvas.getBoundingClientRect();
        const dx = hold.x - (rect.left + rect.width / 2 - shift[0] * tilePx), dy = hold.y - (rect.top + rect.height / 2 - shift[1] * tilePx);
        // The finger is on the player: stop there, and walk on if it moves off again.
        if (Math.hypot(dx, dy) < tilePx * .4) { releaseHeld(); return; }
        const direction = snapHeading(dx, dy);
        if (held?.x !== direction.x || held?.y !== direction.y) steer(direction, !held);
        heldKeys.length = 0;
    }
    // The terrain and everything painted on it: a pinch or a scroll there zooms, even over a
    // landmark, a resident or a peer. The HUD (its scrolling journal included) keeps its own gestures.
    const surface = scene ?? host.canvas;
    const onWorld = (target: EventTarget | null) => target === host.canvas || chunk.contains(target as Node) || marker.contains(target as Node);
    // A pinch that ends on a landmark button must not also press it.
    let swallowClicksUntil = 0;
    const click = (event: MouseEvent) => {
        // Only the click of that same tap: a long press sends none, and the next one may be on the HUD.
        const target = event.target === host.canvas && performance.now() < pressedUntil ? pressing : null;
        pressing = null;
        if (!target && (!onWorld(event.target) || performance.now() >= swallowClicksUntil)) return;
        event.preventDefault(); event.stopPropagation();
        // Pressed here rather than on the lift, or this same click would land on what it opened.
        if (target?.isConnected) target.click();
    };
    const pointerdown = (event: PointerEvent) => {
        if (event.button !== 0 || !onWorld(event.target) || host.blocked()) return;
        // A new gesture's first finger starts clean. A finger whose landmark was re-rendered
        // mid-press loses its capture and can lift outside the map, so its pointerup never
        // reaches here; left in `touches`, it would turn the next tap into a pinch.
        if (event.isPrimary) {
            if (drag?.moved || hold?.active) releaseHeld();
            resetGesture();
            swallowClicksUntil = 0;
        }
        pressedUntil = performance.now() + 1000;
        aimed = pressing = null;
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size >= 2) {
            // A second finger: whatever the first was doing becomes a pinch.
            if (drag?.moved) releaseHeld();
            endHold(true); drag = null; pinchSpent = true;
            if (touches.size === 2) pinch = { distance: fingerSpread(), zoom: zoomWanted };
            return;
        }
        pinchSpent = false;
        // One finger on a landmark is a tap on it; only the bare terrain walks.
        if (event.target !== host.canvas) { drag = null; return; }
        host.canvas.setPointerCapture(event.pointerId);
        drag = { x: event.clientX, y: event.clientY, moved: false };
        seen = views[0]?.lean ?? shift;
        aimed = event.button === 0 ? aimedTarget(event.clientX, event.clientY) : null;
        if (event.pointerType !== 'mouse') {
            hold = { x: event.clientX, y: event.clientY, active: false, timer: setTimeout(() => {
                // A drag, a second finger or a lift has already cleared this timer.
                if (hold && !host.blocked()) { aimed = null; hold.active = true; aimHold(); }
            }, aimed ? 500 : 280) }; // a slow tap on a landmark that just moved is still a tap
        }
    };
    const pointermove = (event: PointerEvent) => {
        if (!touches.has(event.pointerId)) return;
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pinch) { if (touches.size >= 2) setZoom(pinch.zoom * fingerSpread() / pinch.distance); return; }
        if (hold?.active) { hold.x = event.clientX; hold.y = event.clientY; aimHold(); return; }
        if (!drag || pinchSpent || host.blocked()) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (Math.hypot(dx, dy) < 10) return;
        endHold(false);
        // Snap the drag to the nearest of eight headings, so a drag can walk diagonally too.
        const direction = snapHeading(dx, dy);
        if (!drag.moved || held?.x!==direction.x || held?.y!==direction.y) steer(direction,!drag.moved);
        heldKeys.length=0; drag.moved=true;
    };
    /** Clears a lifted finger's gesture; true when the lift ended a pinch or a hold rather than a tap or drag. */
    function liftFinger(pointerId: number) {
        touches.delete(pointerId);
        pressedUntil = performance.now() + 300;
        // A pinch (always pinchSpent too) ends below two fingers; the last finger off frees the next tap.
        const ended = pinchSpent || !!hold?.active;
        if (pinchSpent) {
            if (touches.size < 2) pinch = null;
            if (!touches.size) pinchSpent = false;
            swallowClicksUntil = performance.now() + 400;
        }
        // An active hold lets the player stop as the finger lifts; a pending one is only cancelled.
        endHold(true);
        if (ended) drag = null;
        return ended;
    }
    const wheel = (event: WheelEvent) => {
        // A trackpad pinch arrives as a ctrl+wheel, so it zooms the map too.
        if (!onWorld(event.target) || host.blocked()) return;
        event.preventDefault();
        setZoom(zoomWanted * wheelZoomFactor(event.deltaY, event.deltaMode));
    };
    const pointerup = (event: PointerEvent) => {
        if (!touches.has(event.pointerId) || liftFinger(event.pointerId) || !drag) return;
        if (!drag.moved && !host.blocked()) {
            if (aimed) { pressing = aimed; drag = null; return; }
            const rect = host.canvas.getBoundingClientRect();
            const under = (view: number[]) => ({ x: walker.position.x + view[0] + (event.clientX - rect.left - rect.width / 2) / tilePx,
                y: walker.position.y + view[1] + (event.clientY - rect.top - rect.height / 2) / tilePx });
            const chunk = renderer.chunks.get(sector)!, point = under(shift);
            // A painted building too is the one that was under the finger when the tap was aimed.
            for (const at of [under(seen), point]) {
                const col = Math.floor(at.x - chunk.x), row = Math.floor(at.y - chunk.y);
                if (col >= 0 && col < 12 && row >= 0 && row < 12 && host.onTapTile?.(row * 12 + col, at.x - chunk.x, at.y - chunk.y)) { drag = null; held = null; return; }
            }
            const index = tapIndex ??= createTapIndex(world.nodes.values());
            const ahead = event.pointerType === 'touch' && viewWidth / tilePx < 12
                ? throughArch(walker.position, walker.node.road, point, crossings, index) : undefined;
            const candidates = ahead ? [ahead] : index(point, crossings);
            const cursor = walker.cursor(world.space.layoutVersion);
            const closest = candidates.find(({ node }) => world.model.distanceWithin(cursor,
                { layoutVersion: cursor.layoutVersion, from: node.id, to: node.id, progress: 0 }, 32) !== null);
            if (closest) chooseDestination(closest.node.id);
        }
        if (drag.moved) releaseHeld();
        drag = null;
    };
    const pointercancel = (event: PointerEvent) => {
        if (!touches.has(event.pointerId)) return;
        if (!liftFinger(event.pointerId) && drag?.moved) releaseHeld();
        drag = null;
    };
    window.addEventListener('keydown', keydown, true); window.addEventListener('keyup', keyup); window.addEventListener('blur', stopTravel);
    document.addEventListener('visibilitychange', onVisibility);
    surface.addEventListener('lostpointercapture', pointercancel, true);
    // Captured on the map, so a finger that lands on a landmark still counts toward a pinch.
    surface.addEventListener('pointerdown', pointerdown, true); surface.addEventListener('pointermove', pointermove, true);
    surface.addEventListener('pointerup', pointerup, true); surface.addEventListener('pointercancel', pointercancel, true);
    surface.addEventListener('click', click, true); surface.addEventListener('wheel', wheel, { passive: false, capture: true });
    /** `force` re-reads the server position in the same sector: the world may have moved this player while paused.
     *  A failed re-read keeps `resumed` set, so the tick retries it after `retryAfter`. */
    async function resync(force = false) {
        if ((!force && requestedSector === sector) || inFlight || resyncing || disposed || host.blocked()) return;
        resyncing = true; walker.stop(); held = null;
        try {
            const reply = await worldMovementRequest(undefined, undefined, host.signal), cursor = world.model.read(reply.worldPosition);
            if (staleReply(reply, world.space.layoutVersion)) { stale = true; resumed = false; host.onStatus(STALE_WORLD_STATUS); }
            else if (reply.ok && cursor && !disposed) {
                if (reply.run) host.onRunWindow?.(reply.run);
                setLocalWorldPosition(reply.worldPosition);
                walker.restore(cursor); confirmed = cursor; sequence = reply.sequence ?? 0; sector = reply.sector!; tile = reply.tile!; resumed = false;
                requestedSector = sector; pace.reset(); sentCursor = ''; host.onAuthority(sector, tile); host.onStatus('');
                const destination = pendingDestination; pendingDestination = null;
                if (destination && !host.blocked()) walker.go(destination);
            } else retryAfter = performance.now() + 1000;
        } catch { if (!disposed) { retryAfter = performance.now() + 1000; host.onStatus('Connection interrupted. Movement paused.'); } }
        finally { resyncing = false; }
    }
    // Read on resize, not per frame (as the renderer does): a per-frame clientWidth,
    // read just after this loop's own style writes, can force a layout each frame.
    let viewWidth = host.canvas.clientWidth, viewHeight = host.canvas.clientHeight;
    const viewResize = typeof ResizeObserver === 'undefined' ? null
        : new ResizeObserver(() => { viewWidth = host.canvas.clientWidth; viewHeight = host.canvas.clientHeight; });
    viewResize?.observe(host.canvas);
    // Standing still, the marker's style and the canvas data-* repeat frame after
    // frame; writing the same values again still dirties style on a phone, so
    // they are written only when one of them changes.
    let lastShown = '';
    function tick(now: number) {
        // A fullscreen interior covers the world: draw and send nothing, but keep
        // the renderer and its decoded maps, so leaving costs one position read
        // (the forced resync below), not a reconnect and a rebuilt renderer.
        if (host.paused?.()) {
            if (!resumed) stopTravel();
            last = 0; resumed = true; frame = requestAnimationFrame(tick); return;
        }
        const gait = host.gait?.();
        // Exclude tab and interior pauses explicitly. Repeated foreground
        // frames over a second need lighter effects most of all.
        if (slowFrames < 5) {
            const visible = last && !skipFrameSample && !document.hidden;
            slowFrames = visible && now - last > 80 ? slowFrames + 1 : 0;
            skipFrameSample = false;
            if (slowFrames === 5) scene?.classList.add('world-light-effects');
        }
        // A lower travel rate can safely integrate a longer phone frame. The walker
        // still bounds distance per update and discards long background pauses.
        const dt = Math.min(gait ? .5 : .05, (now - (last || now)) / 1000); last = now;
        if ((resumed || requestedSector !== sector) && now >= retryAfter) void resync(resumed);
        // Each update must cover less ground than WORLD_UPDATE_TILES, or walking
        // waits between replies even on a fast connection (125 ms = 0.8 tile). The
        // socket drops a world:move that lands within 80 ms of the last one, and
        // phone uplink jitter bunched 100 ms sends under it; 150 ms keeps most clear.
        const interval = isRealtimePresenceLive() ? 150 : 125;
        // host.blocked() scans the whole document for an open modal. Standing idle
        // with no key held and no send due, nothing below acts on `blocked`, so the
        // scan runs only when it can matter (~7/s idle instead of every frame).
        const due = now - lastSend > interval;
        const blocked = stale || document.hidden || requestedSector !== sector
            || ((held !== null || walker.moving || due) && host.blocked());
        if (blocked) {
            if (touches.size) resetGesture();
            heldKeys.length = 0; held = null; brake = null; walker.stop();
        }
        walker.pause(blocked || resyncing);
        // The fitted sheets are authored at 1080 pixels for a 12-tile sector.
        // Express their ground speed in walker seconds before applying the network allowance.
        const strideRate = gait ? playerGaitTilesPerSecond[gait] / 6.5 : 1;
        const before = walker.travelled;
        const figureGait = brake?.gait ?? gait;
        // A slow foreground frame can span several foot contacts or graph segments.
        // Advance in walker-sized steps against one network allowance and paint once.
        const steps = Math.max(1,Math.ceil(dt/.05));
        const slice = dt/steps;
        for (let step=0; step<steps; step++) {
            // Players play their clips faster than authored, at the pace of the clip
            // on screen: a run still changing down to a walk keeps the run's pace.
            // The network allowance can still shorten a step; the fit then trims the
            // clip clock to the ground admitted, so the feet stay planted.
            const clipGait = playingGait ?? figureGait;
            const clipRate = clipGait ? host.clipPace?.(clipGait) ?? playerGaitPace[clipGait] : 1;
            const direction = brake && fittedActive ? releaseDirection : held;
            if (direction && !walker.moving && !blocked && !resyncing) walker.step(direction,!!gait);
            const budget = Math.max(0, Math.min(slice * pace.rate(interval / 1000), pace.room));
            const road = gait && !resyncing && !blocked ? walker.nextSegment() : null;
            // A pivot steps back up to half a tile to turn at the node just left. The
            // figure faces the turn's heading for that step instead of about-facing.
            const turn = road && walker.pivot;
            const segment = road && turn ? { dx: turn.x, dy: turn.y, distance: road.distance } : road;
            const fitted = gait && host.groundStride?.(segment, segment && !brake ? gait : null, slice * clipRate,
                Math.min((segment?.distance ?? 0)*90,budget*585),
                brake && held ? {dx:held.x,dy:held.y} : undefined);
            fittedActive = Boolean(fitted && !fitted.idle);
            playingGait = fittedActive && fitted ? fitted.gait : undefined;
            const travelTime = fitted ? fitted.distance/585 : brake ? brake.advance(slice)/585 : slice*strideRate;
            const start = walker.travelled;
            walker.tick(Math.min(travelTime,budget));
            // The next segment can be empty between road nodes, and a network
            // allowance can hold the actor still for a frame mid-stride.
            if (!fittedActive) fittedHeading=null;
            else if (segment && walker.travelled>start) fittedHeading={x:segment.dx,y:segment.dy};
            pace.advance((walker.travelled-start)/6.5);
            if (brake && (fitted ? fitted.idle : brake.done)) {
                brake = null; walker.stop(); break;
            }
        }
        lastSpeed = dt > 0 ? (walker.travelled - before) * 90 / dt : 0;
        if (!blocked && due) { lastSend = now; void send(false, figureGait); }
        if (!viewResize) { viewWidth = host.canvas.clientWidth; viewHeight = host.canvas.clientHeight; }
        const zoom = steppedWorldZoom(zoomWanted, viewWidth, viewHeight);
        // Saved when the drawn step changes and no pinch is under way: a trackpad's
        // dozens of wheel events a second write a handful of times, not on each. The first
        // frame only notes the step, so a saved zoom held in by a smaller view is kept.
        if (zoom !== storedStep && !pinch) { if (storedStep >= 0) storeWorldZoom(zoom); storedStep = zoom; }
        tilePx = worldTilePx(viewWidth, viewHeight, zoom) || 30;
        const across = viewWidth / tilePx;
        let placed = false;
        // A whole-sector view stays centred unless a coast roof name needs the extra room.
        if (across >= 12 && !host.space) lean = leanGoal = [0, 0];
        else if (now >= leanAt) {
            // The camera aims while the player moves and for a moment after they arrive or stop.
            // Then it holds still, so residents can pace and chat without moving the view.
            leanAt = now + 250; const at = walker.position;
            if (!(Math.hypot(at.x - aimedFrom.x, at.y - aimedFrom.y) < .05) || across !== aimedAcross) { placed = true; aimedFrom = { x: at.x, y: at.y }; aimedAcross = across; aimUntil = now + 1500; }
            if (now < aimUntil) {
                const goal = leanTargets(across, viewHeight / tilePx);
                // A quarter tile or more, so a small shift cannot keep the camera drifting.
                if ((!walked && host.space) || Math.hypot(goal[0] - leanGoal[0], goal[1] - leanGoal[1]) >= .25) leanGoal = goal;
            }
            leanGoal = limitFishingLean(leanGoal, sector, at, viewWidth, viewHeight, tilePx);
        }
        if (walker.travelled > before) walked = true;
        const moving = walker.moving || !!held;
        lean = easeLean(lean, leanGoal, dt, { walked, moving, placed, pressed: now < pressedUntil && !moving });
        if (walker.travelled > before) views = [];
        recordLean(views, now, lean);
        shift = lean;
        const view = renderer.draw({ x: walker.position.x + shift[0], y: walker.position.y + shift[1] }, sector, zoom);
        ambient?.frame(now, view);
        if (hold?.active && now >= holdAimAt) { holdAimAt = now + 120; aimHold(); }
        place(view, walker.position, walker.travelled > before, figureGait);
        const at = walker.position, col = at.x - view.chunk.x - .5, row = at.y - view.chunk.y - .5;
        crossing = crossingAt(col, row, walker.node.road, walker.moving, crossing);
        host.onPosition?.(sector, col, row, crossing);
        const under = view.crossings.some(c => walker.node.road === c.under && Math.abs(walker.position.x - c.x) < .7 && Math.abs(walker.position.y - c.y) < .7);
        marker.classList.toggle('is-walking', walker.moving && !blocked);
        const shown = [`${-shift[0] * tilePx}px ${-shift[1] * tilePx}px`, under ? '.25' : '1', walker.position.x, walker.position.y, sector, renderer.imageCount];
        if (shown.join() !== lastShown) {
            lastShown = shown.join();
            [marker.style.translate, marker.style.opacity] = shown as string[];
            const data = host.canvas.dataset;
            [data.worldX, data.worldY, data.worldSector, data.decodedMaps] = shown.slice(2).map(String);
        }
        frame = requestAnimationFrame(tick);
    }
    // Lamps, water and leaves over the mainland painting, in their own chunk, driven by this tick.
    // Without ambient.json (or on any failure) nothing is drawn and the world is as before.
    let ambient: { frame(now: number, view: import('./world-ambient').AmbientView): void; dispose(): void } | null = null;
    const { ambientMotion, ambientLights } = host;
    if (!host.space && ambientMotion && ambientLights) {
        import('./world-ambient').then(({ createWorldAmbient }) => {
            if (disposed || host.signal.aborted) return;
            ambient = createWorldAmbient({ motion: ambientMotion, lights: ambientLights, terrain: host.canvas, scene, weather: host.weather });
        }).catch(() => {});
    }
    frame = requestAnimationFrame(tick);
    return { go, externalSector(nextSector: number) { requestedSector = nextSector; pendingDestination = null; void resync(); }, dispose() {
        disposed = true; walker.stop(); cancelAnimationFrame(frame); unbind(); renderer.dispose(); viewResize?.disconnect();
        ambient?.dispose(); ambient = null;
        document.removeEventListener('visibilitychange', resetFrameSample);
        scene?.classList.remove('world-light-effects');
        window.removeEventListener('keydown', keydown, true); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', stopTravel);
        document.removeEventListener('visibilitychange', onVisibility);
        surface.removeEventListener('lostpointercapture', pointercancel, true);
        surface.removeEventListener('pointerdown', pointerdown, true); surface.removeEventListener('pointermove', pointermove, true);
        surface.removeEventListener('pointerup', pointerup, true); surface.removeEventListener('pointercancel', pointercancel, true);
        surface.removeEventListener('click', click, true); surface.removeEventListener('wheel', wheel, true); endHold(false);    } };
}
