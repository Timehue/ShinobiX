import type { RefObject } from 'react';
import type { LifePoint } from '../../../shared/sector-life';
import { isWorldNight } from '../../../shared/world-phase';
import { serverNow } from './server-clock';
import { directPost, postRhythm } from './npc-rest';
import { isCoveredByCombat, subscribeCombatCover } from './combat-cover';
import { figureGroundPosition, observeFigureGroundPositions } from './figure-ground-position';
import { acknowledgement, approach, atHandover, closestGreeter, exchange, idleBeat, pauseBeat, postWindow, type Post } from './post-actions';
import { postPose, blendPose, type Pose, type Beat } from './post-pose';
import { setWorkGrip } from './ground-work-tool';
import { paintPost } from './post-paint';
import itemsUrl from '../assets/post-work.svg';
import fits from '../data/post-joints.json';

type Player = RefObject<(LifePoint & { sector: number }) | null> | null;
type Actor = {
    sheet: HTMLImageElement; supplies: HTMLImageElement; surface: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D; host: HTMLElement; board: HTMLElement; kind: string;
    post: RefObject<Post>; player: Player; seed: number; idleSince: number;
    memory: { near: boolean; entered: number; ready: number };
    greeting?: { start: number; side: number; facing: number };
    point?: ReturnType<typeof figureGroundPosition>; handover?: number;
    dialog?: Element | null;
    lastPose?: Pose;
    transition?: { from: Pose; at: number };
    clicked: number; moving: boolean; painted: number;
};

const cast = new Set<Actor>();
const memories = new WeakMap<HTMLElement, Actor['memory']>();
const nextGreeting = new WeakMap<HTMLElement, number>();
const greeters = new Map<HTMLElement, { actor: Actor; gap: number; id: string; point: LifePoint; player: LifePoint }>();
const distance = (a: LifePoint, b: LifePoint) => Math.hypot(b.col - a.col, b.row - a.row);
const tilePoint = (tile: number) => ({ col: tile % 12, row: Math.floor(tile / 12) });
const direction = (a: LifePoint, b: LifePoint) =>
    (Math.round(Math.atan2(b.col - a.col, b.row - a.row) * 4 / Math.PI) + 8) % 8;

function playerNear(actor: Actor) {
    const post = actor.post.current;
    if (post.playerTile !== undefined && actor.board.classList.contains('coast-room-board')) return tilePoint(post.playerTile);
    const player = actor.player?.current;
    if (player) return player.sector === (post.sector ?? Number(actor.board.dataset.worldChunk)) ? player : undefined;
    if (!actor.player && post.playerTile !== undefined) return tilePoint(post.playerTile);
}

function partnerBeat(actor: Actor, now: number) {
    const here = actor.point, post = actor.post.current;
    if (!here || (actor.handover === undefined && !post.group)) return;
    for (const other of cast) {
        if (other === actor || other.board !== actor.board || other.moving || !other.point) continue;
        const there = other.point, peer = other.post.current;
        const side = here.col < there.col ? 1 : -1;
        if (actor.handover !== undefined && other.handover !== undefined && post.sector === peer.sector) {
            return exchange(Math.min(actor.handover, other.handover), post.life!.id.endsWith(':0'), side, post.sector === 31);
        }
        // At a hideout, acknowledge the chief only if both are actually at
        // the same stop. A pair crossing a road does not act out a meeting.
        if (post.group && post.group === peer.group && !!peer.leader !== !!post.leader && distance(here, there) < 2.4) {
            const begin = Math.max(actor.idleSince, other.idleSince);
            const time = now - begin;
            if (begin && time < 4800 && Math.floor(begin / 1000) % 3 === 0) {
                return exchange(time, !post.leader, side);
            }
        }
    }
}

function hidePerformance(host: HTMLElement) {
    if (!host.classList.contains('has-post-gesture')) return;
    host.classList.remove('has-post-gesture');
    host.removeAttribute('data-kuro');
}

function sample(actor: Actor, now: number) {
    const { host, post, surface } = actor;
    const point = actor.point = figureGroundPosition(host);
    actor.handover = undefined;
    actor.moving = !!point?.moving || host.classList.contains('is-walking') || host.classList.contains('has-resident-stride')
        || host.style.visibility === 'hidden' || !surface.isConnected || (actor.board.closest<HTMLElement>('.continuous-world-map') ?? actor.board.parentElement)?.dataset.suspended === 'true';
    if (actor.moving) {
        actor.idleSince = now;
        actor.greeting = undefined;
        if (actor.lastPose) {
            actor.lastPose = actor.transition = undefined;
            setWorkGrip(host);
        }
        directPost(host);
        hidePerformance(host);
        return;
    }
    if (point) actor.handover = atHandover(post.current.life, point, now);
}

function play(actor: Actor, now: number, night: boolean) {
    if (actor.moving) return;
    const { host, surface, seed, point } = actor, post = actor.post.current;
    const player = playerNear(actor);
    const gap = player && point ? distance(point, player) : Infinity;
    // Keep attention on the conversation that this click opened. Closing it
    // must not let a later inventory or travel dialog call the actor back.
    if (actor.dialog && !actor.dialog.isConnected) {
        actor.dialog = undefined;
        actor.clicked = -Infinity;
    }
    const recent = now - actor.clicked < 1600;
    if (recent && !actor.dialog) actor.dialog = document.querySelector('[aria-modal=true], [role=dialog], .world-wanderer-dialog');
    const engaging = recent || !!actor.dialog;
    const working = host.dataset.working;
    const pause = point?.pause ?? (post.route && postWindow(post.route, now));
    const station = post.workTile === undefined || !!point && distance(point, tilePoint(post.workTile)) < .17;
    const social = partnerBeat(actor, now);
    const accepts = approach(actor.memory, gap, now);
    if (engaging) nextGreeting.set(actor.board, Math.max(nextGreeting.get(actor.board) ?? 0, now + 1800));
    if (accepts && point && player && !social && !working && !post.hostile && !engaging
        && now >= (nextGreeting.get(actor.board) ?? 0) && (!pause || pause.end - now > 1450)) {
        greeters.set(actor.board, closestGreeter(greeters.get(actor.board), { actor, id: post.id, gap, point, player }));
    }

    let beat: Beat;
    let facing: number | undefined;
    const greeting = actor.greeting;
    if (engaging && !working && player && point) {
        facing = direction(point, player);
        beat = { action: 'attend', phase: Math.min(.5, (now - actor.clicked) / 1350), side: player.col < point.col ? -1 : 1 };
    } else if (working) {
        const bank = post.life?.fishing;
        beat = { action: working === 'broom' ? 'sweep' : working === 'hoe' ? 'dig' : 'fish',
            phase: .5, side: bank && bank.water % 12 < bank.bank % 12 ? -1 : 1 };
    } else if (social) {
        beat = social;
    } else if (greeting && now - greeting.start < 1550) {
        const phase = (now - greeting.start) / 1550;
        beat = { action: acknowledgement(post), phase, side: greeting.side };
        if (beat.action === 'attend' && phase > .18 && phase < .88) facing = greeting.facing;
    } else {
        beat = pause ? pauseBeat(post, now, seed, pause, station, night)
            : idleBeat(post, now, seed, actor.idleSince, station, night);
    }

    if (beat.action !== 'rest') facing ??= 0;
    directPost(host, facing);
    // The actual painted turn or multi-frame idle is always in charge of
    // those views. Neither is a rotated copy of the front artwork.
    if (host.classList.contains('has-sector-model') && !host.classList.contains('is-post-front')) {
        setWorkGrip(host);
        // A turn can outlast an action. Do not reveal its last frame on return.
        hidePerformance(host);
        actor.lastPose = actor.transition = undefined;
        return;
    }
    if (post.job === 'pet-mentor-tomoe') {
        const state = (beat.action === 'pet' || beat.action === 'beckon') && beat.phase > .1 && beat.phase < .88 ? 'listening' : 'waiting';
        if (host.dataset.kuro !== state) host.dataset.kuro = state;
    }
    if (beat.action === 'rest' && now >= actor.painted && now - actor.painted < 120 && surface.dataset.pose === 'rest' && !actor.transition && host.classList.contains('has-post-gesture')) return;
    const pose = postPose(beat, now / 1000, seed);
    if (working && engaging && player && point) pose.gaze = player.col < point.col ? -.84 : .84;
    if (surface.dataset.pose !== beat.action && actor.lastPose && now - actor.painted < 300) {
        actor.transition = { from: actor.lastPose, at: now };
    }
    if (actor.transition) {
        const t = (now - actor.transition.at) / 225;
        if (t >= 1 || t < 0) actor.transition = undefined;
        else blendPose(actor.transition.from, pose, t);
    }
    const grip = paintPost(actor.ctx, actor.kind, actor.sheet, actor.supplies, pose, working ? beat.side : undefined, post.closeUp);
    setWorkGrip(host, grip);
    actor.lastPose = pose;
    actor.painted = now;
    if (surface.dataset.pose !== beat.action) surface.dataset.pose = beat.action;
    if (!host.classList.contains('has-post-gesture')) host.classList.add('has-post-gesture');
}

// One low-rate clock for every visible actor. Ground movement, arrival,
// dialogue and the encounter checks never depend on this timer or on art.
let timer = 0;
let release: (() => void) | undefined;
function tick() {
    clearTimeout(timer);
    if (!cast.size || document.hidden || isCoveredByCombat()) return;
    const now = serverNow(), night = isWorldNight(now);
    for (const actor of cast) sample(actor, now);
    for (const actor of cast) play(actor, now, night);
    // Wait for every visible worker, including one already in conversation,
    // before allowing a single nearby greeting to start on the next frame.
    for (const [board, { actor, point, player }] of greeters) {
        if (now < (nextGreeting.get(board) ?? 0)) continue;
        actor.greeting = { start: now, side: player.col < point.col ? -1 : 1, facing: direction(point, player) };
        actor.memory.ready = now + 28000;
        nextGreeting.set(board, now + 4200);
    }
    greeters.clear();
    timer = window.setTimeout(tick, 65);
}

async function loadSheet(src: string) {
    const image = new Image();
    image.fetchPriority = 'low';
    image.src = src;
    await image.decode();
    return image;
}
let supplies: Promise<HTMLImageElement> | undefined;
export async function preparePost(surface: HTMLCanvasElement, kind: string, post: RefObject<Post>, player: Player) {
    if (!Object.hasOwn(fits.joints, kind)) return;
    const room = post.current.closeUp;
    const [sheet, items] = await Promise.all([
        loadSheet(room ? '/world-figures/room-gestures/' + room + '.webp?v=' + fits.rooms[room].revision
            : '/world-figures/gestures/' + kind + '.webp?v=' + fits.revision),
        supplies ??= loadSheet(itemsUrl).catch(error => { supplies = undefined; throw error; }),
    ]);
    return () => {
        const host = surface.parentElement;
        const board = host?.closest<HTMLElement>('.pixel-map, .coast-room-board');
        const ctx = surface.getContext('2d');
        if (!host || !board || !ctx || !sheet.naturalWidth || sheet.naturalWidth !== sheet.naturalHeight) return;
        const height = sheet.naturalWidth / 3 - 2;
        // The room rigs are already at close-up resolution. Match their size
        // on the map to the same standing cell, even on high-density phones.
        surface.style.setProperty('--post-height', (room ? 102 : height) + 'px');
        surface.width = surface.height = room ? height : 2 * height;
        const timing = postRhythm(post.current.id);
        const actor: Actor = { surface, host, board, ctx, kind, sheet, supplies: items, post, player,
            seed: timing.offset + timing.period, idleSince: 0, clicked: -Infinity, moving: false, painted: 0,
            memory: memories.get(host) ?? { near: false, entered: 0, ready: 0 } };
        memories.set(host, actor.memory);
        function focus() {
            for (const peer of cast) if (peer.board === board) {
                peer.clicked = -Infinity;
                peer.dialog = undefined;
                peer.greeting = undefined;
            }
            actor.clicked = serverNow();
        }
        host.addEventListener('click', focus, true);
        host.addEventListener('keydown', press, true);
        function press(e: KeyboardEvent) {
            if (e.key === 'Enter' || e.key === ' ') focus();
        }
        cast.add(actor);
        if (cast.size === 1) {
            const stop = observeFigureGroundPositions(), uncover = subscribeCombatCover(tick);
            release = () => { stop(); uncover(); };
            document.addEventListener('visibilitychange', tick);
            tick();
        }
        return () => {
            cast.delete(actor);
            setWorkGrip(host);
            directPost(host);
            host.removeEventListener('click', focus, true);
            host.removeEventListener('keydown', press, true);
            hidePerformance(host);
            if (!cast.size) {
                clearTimeout(timer);
                document.removeEventListener('visibilitychange', tick);
                release?.();
                release = undefined;
            }
        };
    };
}
