/** One frame of the sector camera's lean toward `goal`, in tiles.
 *
 *  A sector opens already framed (`placed`: the player was put here rather than walking here).
 *  Its residents and landmarks load a moment later and re-aim the view. That used to jump the
 *  map up to two tiles in one frame, so a tap aimed at a marker landed on the ground beside it.
 *  Those corrections now glide, and wait while a finger is down (`pressed`). */
export function easeLean(lean: number[], goal: number[], dt: number, state: { walked: boolean; moving: boolean; placed: boolean; pressed: boolean }) {
    if (state.placed && !state.walked) return goal;
    if (state.pressed) return lean;
    // Under a standing player one slow frame must not become a jump. On arrival it settles
    // faster than after a walk, so the sector does not look as if it is still settling.
    const share = state.moving ? Math.min(1, dt * 4) : Math.min(.2, dt * (state.walked ? 4 : 8));
    // Settle exactly, so an idle camera stops redrawing.
    return lean.map((v, i) => Math.abs(goal[i] - v) < .01 ? goal[i] : v + (goal[i] - v) * share);
}

/** Recent leans of a standing player's camera, oldest first. */
export type LeanView = { at: number; lean: number[] };
/** Adds this frame, and drops what is too old to matter: `views[0]` is then what the player saw
 *  300 ms ago, about when they aimed the tap that lands now. */
export function recordLean(views: LeanView[], at: number, lean: number[]) {
    const last = views.at(-1)?.lean;
    if (!last || last[0] !== lean[0] || last[1] !== lean[1]) views.push({ at, lean });
    while (views.length > 1 && views[1].at <= at - 300) views.shift();
}
