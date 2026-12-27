// When the ink sweep and the door fade cover the view, and when they let go of it.

export type Curtain = {
    /** The painted sweep, with its sound. Resolves once nothing behind it can be seen. */
    ink(): Promise<void>;
    /** The quick dim at a door. Resolves once it is full. */
    fade(): Promise<void>;
    /** Uncover the view. Safe at any time, however often. */
    lift(): void;
};
export type CurtainKind = 'ink' | 'fade';
export type CurtainStep = 'up' | 'covering' | 'covered' | 'lifting';
/** What the curtain needs from the page. */
export interface CurtainStage {
    /** Reduce Motion is on: the view cuts, and nothing is drawn. */
    still(): boolean;
    /** The painting is decoded. Without it the ink falls back to the fade, so no hole ever shows. */
    painted(): boolean;
    sound(): void;
    draw(step: CurtainStep, kind: CurtainKind): void;
}

/** Milliseconds. JourneyCurtain.css repeats these. */
export const CURTAIN_MS = { ink: { cover: 420, reveal: 420 }, fade: { cover: 160, reveal: 220 } } as const;
/** However the screen behind it fares, the view is clear again this long after covering began.
 * The promise is six seconds; the rest is room for late timers. */
export const CURTAIN_LIMIT_MS = 5500;

export function hangCurtain(stage: CurtainStage): Curtain & { drop(): void } {
    let step: CurtainStep = 'up', kind: CurtainKind = 'fade', dropped = false;
    let waiting: (() => void)[] = [];
    let moving: ReturnType<typeof setTimeout> | undefined, limit: ReturnType<typeof setTimeout> | undefined;

    const go = (next: CurtainStep) => { step = next; stage.draw(step, kind); };
    // Nobody may be left waiting on a curtain that has gone.
    const settle = () => { const ready = waiting; waiting = []; for (const resolve of ready) resolve(); };
    function rise() {
        clearTimeout(moving);
        clearTimeout(limit);
        if (step !== 'up') go('up');
        settle();
    }
    function lift() {
        if (step === 'up' || step === 'lifting') return;
        clearTimeout(moving);
        clearTimeout(limit);
        go('lifting');
        moving = setTimeout(rise, CURTAIN_MS[kind].reveal);
        settle();
    }
    function cover(asked: CurtainKind): Promise<void> {
        if (dropped) return Promise.resolve();
        if (asked === 'ink') stage.sound();
        if (stage.still()) { rise(); return Promise.resolve(); }
        if (step === 'covered') return Promise.resolve();
        // A second request joins the first. It must not put off the limit.
        if (step !== 'covering') {
            clearTimeout(moving);
            kind = asked === 'ink' && stage.painted() ? 'ink' : 'fade';
            go('covering');
            moving = setTimeout(() => { go('covered'); settle(); }, CURTAIN_MS[kind].cover);
            limit = setTimeout(lift, CURTAIN_LIMIT_MS - CURTAIN_MS[kind].reveal);
        }
        return new Promise(resolve => { waiting.push(resolve); });
    }
    return { ink: () => cover('ink'), fade: () => cover('fade'), lift, drop() { dropped = true; rise(); } };
}
