import type { LifeActor, LifePoint } from '../../../shared/sector-life';
import type { LifeMotion } from '../../../shared/sector-life-motion';
import { lifeActivityAtPosition } from '../../../shared/sector-life-motion';
import fits from '../data/post-joints.json';
import type { Action, Beat } from './post-pose';

export type Post = {
    id: string;
    job: string;
    closeUp?: keyof typeof fits.rooms;
    life?: LifeActor;
    route?: LifeMotion;
    reception?: 'familiar' | 'trusted' | 'pledged';
    sector?: number;
    playerTile?: number;
    workTile?: number;
    finished?: boolean;
    hostile?: boolean;
    leader?: boolean;
    group?: string;
};

// Jobs are assigned before the look allocator substitutes a coat. Someone
// covering for a clerk still checks the ledger, whichever coat they wear.
const duties: Record<string, readonly Action[]> = {
    salvage: ['inspect', 'basket', 'cuff'], assayer: ['sample', 'inspect', 'cuff'],
    surveyor: ['map', 'scan', 'ledger'], handler: ['beckon', 'line', 'scan'],
    aggressive: ['stretch', 'scan', 'cuff'], guardian: ['scan', 'respect', 'fold'],
    trickster: ['cards', 'sash', 'fan'],
    carrier: ['basket', 'stretch', 'sash'], shoreFisher: ['line', 'scan', 'net'],
    scout: ['scan', 'map', 'stretch'],
    merchant: ['count', 'sash', 'ledger'], courier: ['parcel', 'scan', 'map'],
    tracker: ['scan', 'tracks', 'sash'], medic: ['medicine', 'cuff', 'basket'],
    angler: ['line', 'scan', 'sash'], pilgrim: ['pray', 'bow', 'sash'],
    sage: ['ledger', 'bow', 'fold'], wanderingSage: ['map', 'bow', 'sash'],
    gambler: ['cards', 'sash', 'count'], rivalMiner: ['sample', 'inspect', 'stretch'],
    patrol: ['scan', 'cuff', 'fold'], guard: ['scan', 'respect', 'cuff'], bountyHunter: ['fold', 'scan', 'cuff'],
    cook: ['tea', 'basket', 'sash'], scribe: ['ledger', 'cuff', 'ledger'],
    forager: ['basket', 'scan', 'stretch'], caretaker: ['bow', 'sash', 'cuff'],
    'coast-sovereign-smith': ['inspect', 'stretch', 'cuff'],
    'coast-sovereign-artificer': ['inspect', 'ledger', 'cuff'],
    'coast-banner-scout': ['scan', 'map', 'cuff'], 'coast-banner-sentry': ['scan', 'fold', 'sash'],
    'coast-wild-tracker': ['tracks', 'scan', 'cuff'], 'coast-wild-beastkeeper': ['beckon', 'basket', 'bow'],
    'coast-nameless-scribe': ['ledger', 'sash', 'bow'], 'coast-nameless-exile': ['sash', 'fold', 'bow'],
    'coast-veil-gambler': ['cards', 'fan', 'count'], 'coast-veil-smuggler': ['scan', 'parcel', 'fold'],
    'pet-mentor-tomoe': ['pet', 'beckon', 'pet', 'sash'],
    'mapless-ojii': ['map', 'scan', 'stretch'], 'lantern-warden-mei': ['lantern', 'bow', 'cuff'],
    'iron-pilgrim-daigo': ['pray', 'cuff', 'fold'], 'veil-mother-suzu': ['fan', 'bow', 'fold'],
    'storm-caller-ryn': ['scan', 'stretch', 'sash'], 'blade-keeper-hana': ['respect', 'scan', 'cuff'],
    'duel-broker-kesshi': ['ledger', 'count', 'cuff'], 'chronicle-scribe': ['ledger', 'sash', 'ledger'],
    'hollow-warden': ['fold', 'scan', 'cuff'],
    tetsu: ['parcel', 'cuff', 'scan'], nao: ['bow', 'pray', 'sash'],
    gen: ['tea', 'stretch', 'basket'], sumi: ['ledger', 'map', 'cuff'],
};
const chiefs: Record<string, readonly Action[]> = {
    banner: ['fold', 'scan', 'ledger'], sovereigns: ['inspect', 'cuff'],
    wild: ['scan', 'beckon'], nameless: ['ledger', 'bow'],
    veil: ['fan', 'parcel', 'fold'],
};
const residents: Record<string, string> = fits.residents;
// Unfinished and completed jobs use the same server-authoritative progress
// that sets the work label. Put tools away when stepping off the work tile.
const work: Record<string, readonly [Action, Action]> = {
    net: ['net', 'basket'], line: ['line', 'map'], tracks: ['tracks', 'scan'],
    cairn: ['cairn', 'map'], sample: ['sample', 'inspect'],
};

export function assignment(post: Post, atStation: boolean, night: boolean): readonly Action[] {
    const { job, life } = post;
    if (post.closeUp === 'gambler') return ['listen', 'scan', 'attend'];
    if (post.hostile) return ['fold', 'cuff', 'scan'];
    if (post.leader) return chiefs[post.group ?? ''] ?? ['fold', 'scan'];
    if (job === 'resident') return duties[residents[post.id.trim().toLowerCase()]] ?? duties.guard;
    if (job === 'shoreFisher' && post.finished && atStation) return ['basket'];
    if (work[job]) return atStation ? [work[job][Number(!!post.finished)]] : ['scan', 'sash'];
    if (life?.traveler) return duties[life.traveler] ?? duties.courier;
    if (life?.id.startsWith('pilgrim:')) return duties.pilgrim;
    if (life?.id.startsWith('keeper:')) return night ? ['lantern', 'bow'] : ['bow', 'pray', 'sash'];
    if (life?.id.startsWith('crew:')) return night ? ['lantern', 'scan', 'cuff'] : ['scan', 'map', 'sash'];
    if (life?.atRest) return night ? ['warm', 'sash', 'stretch'] : ['sash', 'stretch', 'fold'];
    if (night && (job === 'guard' || job === 'patrol')) return ['scan', 'lantern', 'cuff'];
    return duties[job] ?? ['sash', 'stretch', 'fold'];
}

export function acknowledgement(post: Post): Action {
    if (post.hostile) return 'attend';
    if (post.reception === 'pledged') return 'respect';
    if (post.reception === 'trusted') return 'bow';
    if (post.reception === 'familiar') return 'greet';
    if (post.leader) return 'attend';
    if (post.job === 'pet-mentor-tomoe') return 'beckon';
    if (post.job === 'pilgrim' || post.job === 'caretaker') return 'bow';
    return 'attend';
}

/** Time since BOTH workers were due at the same handover. An actor still
 * approaching, already drilling, sheltering or leaving cannot participate. */
export function atHandover(life: LifeActor | undefined, point: LifePoint, now: number) {
    if (!life?.id.startsWith('crew:') || !life.motion?.repeat || !life.cyclePhases) return;
    const phase = lifeActivityAtPosition(life, point, now);
    if (!('workTile' in phase) || phase.workTile === undefined || phase.workTile !== life.restTile) return;
    if (!('at' in phase) || typeof phase.at !== 'number') return;
    return (now - life.motion.start) % life.motion.repeat - phase.at;
}

export function exchange(ms: number, first: boolean, side: number, brazier = false): Beat | undefined {
    // Two turns separated by room to listen. The answer starts as the other
    // hand falls. The second exchange reverses speaker and listener.
    const later = ms >= 13000;
    const speaks = first !== later;
    const time = ms - (later ? 13000 : 0) - (speaks ? 580 : 2100);
    const duration = speaks ? 2600 : 2300;
    if (time < 0 || time >= duration) return;
    return { action: brazier ? (speaks ? 'warm' : 'listen') : speaks ? 'report' : later ? 'reply' : 'listen',
        phase: time / duration, side };
}

/** When several workers notice a stop together, arrival order of their
 * artwork must not decide who responds. Break equal distances by post id. */
export function closestGreeter<T extends { gap: number; id: string }>(current: T | undefined, candidate: T): T {
    if (!current || candidate.gap < current.gap || (candidate.gap === current.gap && candidate.id < current.id)) return candidate;
    return current;
}

export type Attention = { near: boolean; entered: number; ready: number };
export function approach(memory: Attention, distance: number, now: number) {
    if (distance > 2.45) memory.near = false;
    if (distance > 1.85) return false;
    if (!memory.near) {
        memory.near = true;
        memory.entered = now;
    }
    // Ignore passers-by. A player standing still never triggers a second greeting.
    return now >= memory.ready && now - memory.entered >= 320 && now - memory.entered < 1800;
}

export function idleBeat(post: Post, now: number, seed: number, since: number, atStation: boolean, night: boolean): Beat {
    const options = assignment(post, atStation, night);
    const working = atStation && !!work[post.job];
    const interval = (post.leader ? 13600 : working ? 4900 : 8700) + seed % 2950;
    const cycle = Math.floor((now + seed * 101) / interval);
    const action = options[Math.abs(cycle + seed) % options.length];
    const duration = (post.leader ? 4200 : working ? 3250 : 2730) + (seed + cycle * 71) % 470;
    const side = (cycle + seed) % 2 ? 1 : -1;
    const time = (now + seed * 101) % interval;
    if (time > duration || now - since < time) return { action: 'rest', phase: 0, side };
    return { action, phase: time / duration, side };
}

/** Adjacent stops on the same tile form one pause, including where a
 * Coast round wraps. Never start a long prop action just before departure. */
export function postWindow(route: LifeMotion, now: number) {
    const { frames, repeat, start } = route;
    if (!repeat || frames.length < 3 || now < start) return;
    const time = (now - start) % repeat;
    const next = frames.findIndex(([ms]) => ms > time);
    if (next < 1 || frames[next][1] !== frames[next - 1][1]) return;
    const tile = frames[next][1], count = frames.length - 1;
    const stamp = (i: number) => frames[(i + count) % count][0] + Math.floor(i / count) * repeat;
    let a = next - 1, b = next;
    while (b - a < count && frames[(a + count - 1) % count][1] === tile) a--;
    while (b - a < count && frames[(b + 1) % count][1] === tile) b++;
    if (b - a === count) return;
    return { start: now - time + stamp(a), end: now - time + stamp(b) };
}

export function pauseBeat(post: Post, now: number, seed: number, pause: { start: number; end: number },
    atStation: boolean, night: boolean): Beat {
    const options = assignment(post, atStation, night);
    const span = pause.end - pause.start;
    const turn = Math.floor(pause.start / 3700) + seed;
    // Keep selection independent of the rests. A modulo-three pause on a
    // three-action job would otherwise always drop the very same gesture.
    const choice = Math.abs(Math.floor(turn * .61803398875) + seed);
    const side = (turn % 2 ? 1 : -1);
    const rest: Beat = { action: 'rest', phase: 0, side };
    const duty = atStation && work[post.job];
    if (!duty && (Math.abs(turn) % 3 === 0 || (post.leader && Math.abs(turn) % 2))) return rest;
    const duration = Math.min(span - 650, (post.leader ? 3800 : 2750) + seed % 520);
    const phase = (now - pause.start - (span - duration) * .46) / duration;
    if (duration < 1300 || phase < 0 || phase > 1) return rest;
    return { action: options[choice % options.length], side, phase };
}
