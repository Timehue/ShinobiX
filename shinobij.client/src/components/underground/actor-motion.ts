import { riftCast } from '../../../../shared/rift-guardians';
import { deepFigures } from '../../../../shared/deep-shrine';
import { coastCrews } from './coast-cast';
import { project } from './projection';

export const runningClips = new Set(['starter-one', 'starter-two']);
const defenders = ['moonshadow-defender', 'stormveil-defender', 'ashenleaf-defender', 'frostfang-defender'];
const walkers = [
    'underground-medic', 'underground-wayfarer', 'war-courier', ...runningClips,
    'underground-bandit', 'underground-night-ninja', 'underground-patrol', 'hollow-warden', 'cellar-sentry',
];
export const twoViews = new Set([...defenders, ...walkers]);
export const strideClips = new Set([...walkers, ...coastCrews, 'bell-wraith', 'hollow-hound']);
export const restClips = new Set([
    ...twoViews, ...coastCrews, ...deepFigures.map(([id]) => id),
    'relic-fire-warden', 'relic-water-warden', 'relic-wind-warden', 'relic-earth-warden', 'relic-lightning-warden',
    'bell-wraith', 'hollow-hound', 'escaped-spirit', 'ferryman',
    'vault-seal', 'blood-altar', 'catacombs-keeper', ...Object.values(riftCast).map(([actor]) => actor), 'pet-meeting', 'pet-rival',
    'catacombs-ash-palm-shinobi', 'catacombs-bell-wraith', 'catacombs-doorless-king', 'catacombs-first-interred',
    'catacombs-gravedigger', 'catacombs-hollow-choir', 'catacombs-lamp-eater', 'catacombs-ossuary-warden',
    'catacombs-pale-regent', 'catacombs-shackled-abbot', 'rift-engine-echo', 'rift-gate-heir',
    'rift-hollow-legacy', 'rift-hollow-stalker', 'rift-legacy-echo', 'rift-mirror-shard',
    'rift-warren-alpha', 'thunder-lynx', 'bell-heron', 'gale-abbot',
    'vault-mason', 'kiln-sentinel',
    'coast-boss-emptied-garrison', 'coast-boss-relay-ford', 'coast-boss-antler-run',
    'coast-boss-horned-rim-climb', 'coast-boss-keelroot-descent', 'coast-boss-nameless-hunt',
    'coast-boss-shattered-standard', 'coast-boss-black-covenant', 'coast-boss-throne-of-exiles',
]);

/** Select only from revealed figures, using the same reach at either zoom.
 * An equal distance keeps the first target so the player doesn't flicker
 * between opponents as the residents poll. */
export function nearbyFigure(from: number, width: number, visible: readonly number[]) {
    let nearest = -1, range = 4.5;
    for (const tile of visible) {
        if (tile < 0 || tile === from) continue;
        const distance = Math.hypot(from % width - tile % width, Math.floor(from / width) - Math.floor(tile / width));
        if (distance < range) { nearest = tile; range = distance; }
    }
    return nearest;
}

/** Compare ground positions in the same view as the room, including north/south corridors. */
export function facesRight(from: number, to: number, width: number) {
    return project(to % width - from % width, Math.floor(to / width) - Math.floor(from / width)).x > 0;
}

/** Only attend a visible encounter. Looking at a hidden tile would give away surprises. */
export function attention(from: number, target: number, width: number) {
    if (target < 0 || from === target) return {};
    const delta = project(target % width - from % width, Math.floor(target / width) - Math.floor(from / width));
    return { lookRight: delta.x > 0, lookAway: delta.y < -Math.abs(delta.x) * .5 };
}

/** The resting view for a board direction. The same split stride() makes, so
 * a figure that stops keeps the view it walked in. */
export function looking(dx: number, dy: number) {
    const { x, y } = project(dx, dy);
    return { lookRight: x > 0, lookAway: y < 0 };
}

/** A guard keeps its last bearing until it notices a nearby traveler.
 * A chase or a duel takes priority over a passing bystander. */
export function residentAttention(tile: number, target: number, width: number, alerted: boolean) {
    if (target < 0 || target === tile || width <= 0) return {};
    const near = Math.hypot(tile % width - target % width, Math.floor(tile / width) - Math.floor(target / width)) <= 3.25;
    return near || alerted ? attention(tile, target, width) : {};
}

/** Fitted characters use the matching diagonal in their eight-way poses. */
export function restDirection(right?: boolean, away?: boolean) {
    return right === undefined ? undefined : [right ? 1 : -1, away ? -1 : 1] as const;
}

/** The two sheets share a cycle but have different frame counts. Change
 * sheets at the same point in the stride, even before the next step. */
export function alignStride(root: HTMLElement, phase: number, running = root.dataset.runner !== undefined) {
    const pose = String(Math.floor(phase * (running ? 8 : 4)));
    if (root.dataset.step !== pose) root.dataset.step = pose;
}

/**
 * Advance from the distance actually drawn, including turns and server catch-up.
 * No clock keeps the feet running in place while a step is pending.
 */
export function stride(root: HTMLElement | null, phase: number, dx: number, dy: number, travelled: number) {
    if (!root || travelled <= 0 || !Number.isFinite(travelled)) return phase;
    const heading = project(dx, dy);
    const direction = heading.x > 0 ? 'right' : 'left';
    if (root.dataset.heading !== direction) root.dataset.heading = direction;
    root.toggleAttribute('data-ascending', heading.y < 0);
    // A runner covers one tile per footfall. The second half of the
    // eight-pose cycle leads with the other side, including around turns.
    const running = root.dataset.runner !== undefined;
    const next = (phase + travelled * (running ? .5 : .75)) % 1;
    alignStride(root, next, running);
    return next;
}

/** The two plant poses are one tile apart. A dropped frame can cross the
 * contact without displaying it, so sample the interval, not frame equality. */
export function planted(before: number, phase: number) {
    return (before >= .125 && before < .625) !== (phase >= .125 && phase < .625);
}

/** Keep the contact on the board as the runner and the camera move away.
 * Reuse two marks, one per boot. There is no extra animation loop. */
export function footfallAt(track: HTMLElement | null, before: number, phase: number, p: { x: number; y: number }, px: number) {
    if (!track || !planted(before, phase)) return;
    const side = phase >= .125 && phase < .625 ? 0 : 1;
    const mark = track.children[side] as HTMLElement | undefined;
    if (!mark) return;
    const point = project(p.x + .5, p.y + .5);
    mark.style.left = (point.x * px) + 'px';
    mark.style.top = (point.y * px) + 'px';
    for (const motion of mark.getAnimations()) motion.cancel();
    mark.animate([
        { opacity: .8, scale: '.38' }, { opacity: .48, scale: '.85', offset: .32 }, { opacity: 0, scale: '1.36' },
    ], { duration: 365, easing: 'ease-out' });
}
