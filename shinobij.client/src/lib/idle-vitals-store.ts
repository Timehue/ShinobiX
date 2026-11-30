/**
 * Idle-regenerated vitals, kept OUT of App's React state.
 *
 * The once-a-second regen tick used to `setCharacter`, which re-rendered the
 * whole App tree every second for as long as any vital was below its maximum
 * (up to REGEN_FULL_BAR_SEC after every fight). The tick now writes here
 * instead. The regenerated character is a sibling object of the one in React
 * state: same fields, raised hp/chakra/stamina.
 *
 * Who sees the live values, and when:
 * - Components that SHOW vitals subscribe with `useLiveVitals` and re-render
 *   alone on each tick.
 * - App reads `liveIdleVitals(state)` while rendering, so every App render for
 *   any other reason carries the live values to every screen.
 * - A functional `setCharacter(prev => ...)` receives the live character, so a
 *   real change is always computed on top of the regen already earned.
 * - Refs and the save snapshot are refreshed per tick by their owners
 *   (`subscribeIdleVitals`), exactly as the per-second render used to do.
 * - App itself catches up on the next tap or key press, and at the latest
 *   after IDLE_VITALS_COMMIT_MS, so a closure never holds vitals older than that.
 *
 * Regen amounts, caps and the hospital rule are unchanged: the tick still
 * calls `regenerateIdleVitals` once a second with the same arguments.
 *
 * ⛔ Keep this file free of project imports. Lazy screens import it and so does
 * App; anything it imports is pulled out of the entry chunk into new startup
 * chunks (measured: four extra files and +1.4 KB gzip at startup).
 */
import { useLayoutEffect, useMemo, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from "react";

/** Longest App may go without rendering regen it has not shown yet. Matches the self roster row's own throttle. */
export const IDLE_VITALS_COMMIT_MS = 15_000;

/** A regenerated character -> the React-state object its regen started from. */
const roots = new WeakMap<object, object>();
const listeners = new Set<() => void>();
let liveRoot: object | null = null;
let live: object | null = null;
/** The character object App last committed to React state, when it rendered it, and how to make App render the live one. */
let committed: object | null = null;
let committedAt = 0;
let commit: (() => void) | undefined;
/** App's "latest character" ref, kept on the live character between renders. */
let latest: { current: unknown } | undefined;

// WeakMap.get answers undefined for null and primitives, so any value may be asked.
const rootOf = (value: object) => roots.get(value) ?? value;

/** App reports the character it committed; the next tick regenerates from it. */
export function setIdleVitalsCharacter(character: object | null, renderLive?: () => void, latestRef?: { current: unknown }): void {
    committed = character;
    committedAt = Date.now();
    commit = renderLive;
    latest = latestRef;
}

/** The regenerated version of `value`, or `value` itself when no regen is pending for it. */
export function liveIdleVitals<T>(value: T): T {
    return live && rootOf(value as object) === liveRoot ? live as T : value;
}

export function subscribeIdleVitals(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** One regen tick against the character App currently holds. Renders nothing in App, except the catch-up below. */
export function tickIdleVitals<T extends object>(regenerate: (current: T) => T): void {
    if (!committed) return;
    const current = liveIdleVitals(committed) as T, next = regenerate(current);
    if (next === current) return;
    liveRoot = rootOf(current);
    roots.set(next, liveRoot);
    live = next;
    if (latest) latest.current = liveIdleVitals(latest.current);
    listeners.forEach(listener => listener());
    if (Date.now() - committedAt >= IDLE_VITALS_COMMIT_MS) commit?.();
}

// A tap or key press makes App render the live character first. A state update
// made inside a native listener is flushed before the next listener runs, and a
// capture listener on window runs ahead of React's own at the root, so the
// handlers that follow already close over the live vitals. With no regen
// pending the update returns the same object and React renders nothing.
if (typeof window < "u") for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => commit?.(), true);

/**
 * A `setCharacter` argument whose updater receives the live character. A plain
 * value passes through untouched: it replaces the character, pending regen
 * included, exactly as it replaced the last tick's vitals before.
 */
export function withLiveVitals<T>(update: T | ((prev: T) => T)): T | ((prev: T) => T) {
    if (typeof update !== "function") return update;
    return (prev: T) => {
        const current = liveIdleVitals(prev), next = (update as (prev: T) => T)(current);
        // An updater that changed nothing must stay a no-op, or it would commit the regen and re-render App.
        return next === current ? prev : next;
    };
}

/** True when the two characters differ only by regen this store produced (see `isIdleRegenOnlyChange` in ./loaded-vitals). */
export function sameIdleVitalsRoot(prev: unknown, next: unknown): boolean {
    return prev !== next && rootOf(prev as object) === rootOf(next as object);
}

/** The character with its live vitals; re-renders the caller on each regen tick. */
export function useLiveVitals<T>(character: T): T {
    const read = () => liveIdleVitals(character);
    return useSyncExternalStore(subscribeIdleVitals, read, read);
}

/**
 * App's character state. Returns the live character and a setter whose updaters
 * receive it. `latestRef` is App's characterRef: App still assigns it on render,
 * and the store keeps it on the live character on every tick in between.
 */
export function useIdleVitalsCharacter<T extends object>(state: T | null, setState: Dispatch<SetStateAction<T | null>>, latestRef: RefObject<T | null>): [T | null, Dispatch<SetStateAction<T | null>>] {
    const character = liveIdleVitals(state);
    useLayoutEffect(() => setIdleVitalsCharacter(state, () => setState(liveIdleVitals), latestRef), [state, character, setState, latestRef]);
    return [character, useMemo(() => update => setState(withLiveVitals(update)), [setState])];
}
