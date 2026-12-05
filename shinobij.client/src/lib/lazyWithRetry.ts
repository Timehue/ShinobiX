import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { Screen } from "../types/core";

/** Share an optional module's warm-up with its real load, including rejection.
 * Vite skips an already-linked stylesheet on a second factory call even when
 * that stylesheet failed. Keeping the first promise lets retryDynamicImport
 * recognise that failure instead of accepting an unstyled feature. The page's
 * module map already retains failed JS imports until reload. */
export function cacheDynamicImport<T>(factory: () => Promise<T>): () => Promise<T> {
    let pending: Promise<T> | undefined;
    return () => pending ??= factory();
}

/**
 * Drop-in replacement for React.lazy that keeps a HUNG chunk load from
 * stranding a screen.
 *
 * Plain `React.lazy` caches the FIRST promise its factory returns. A fetch that
 * *hangs* (connection lost mid-download) leaves that promise un-settled, so the
 * "Loading…" fallback shows forever with nothing to recover from — the classic
 * "the page sometimes just doesn't load on mobile" failure. A chunk that fails
 * outright (a dropped request, or a 404 while a deploy rotates the hashes) is
 * no better: the lazy component re-throws that rejection on every render.
 *
 * What the retry loop below can and cannot do, measured 2026-09-13 against a
 * real `npm run build` in Playwright's Chromium, Firefox and WebKit, with the
 * first request for a screen chunk aborted and every later one allowed:
 *
 *  - It CANNOT rescue a chunk whose fetch failed. The browser keeps the failed
 *    fetch in the page's module map, so every later import() of that URL
 *    rejects at once without a network request. The chunk was requested
 *    exactly once; all four attempts rejected, and the module never loaded in
 *    that page. import() itself holds the failure (a bare import() with no
 *    preload link behaves the same), a 404 is held the same way, and in
 *    Chromium and Firefox the `<link rel=modulepreload>` that Vite's preload
 *    helper inserts first is enough to poison it too. So on a failed fetch the
 *    retries only hold the error back for the backoff, ~3.6 s at the defaults.
 *  - It DOES settle a hung fetch: the per-attempt timeout turns the stall into
 *    a failure, and an attempt made while the first download is still in
 *    flight can still succeed. (A click landing mid-download on a warmed
 *    screen attached to that same request in all three engines.)
 *  - One failure a retry does get past is a screen's own CSS file. Vite's
 *    preload helper rejects when that stylesheet fails, but it remembers every
 *    dep it has linked and skips it on the next attempt, so attempt two
 *    resolves and the screen renders WITHOUT that CSS: no reload, no error.
 *    (Measured with HallOfLegends' stylesheet in all three engines.) The guard
 *    below treats that preload failure as terminal immediately, so the existing
 *    bounded reload recovery runs before an unstyled screen can be accepted.
 *
 * The real recovery is a page reload, which starts a fresh module map. After
 * the last attempt, the error is re-thrown with a chunk-load-shaped message so
 * components/ScreenErrorBoundary or the top-level ErrorBoundary recognises it
 * and does its automatic reload (lib/chunk-load-recovery). In WebKit a reload
 * onto the SAME chunk URL was not always enough: on this lazy-screen path,
 * later reloads kept getting the failure without a request (~30 s after an
 * aborted request; still failing 100 s later after a no-store 404). A real
 * deploy recovers in one reload, because the reloaded page names new chunk
 * URLs.
 */
/**
 * Exported because the timeout and the chunk-shaped final error are NOT
 * specific to React.lazy: any bare `import()` can hang, and a caller that
 * awaits it then never settles either. Library-level deferrals — e.g.
 * lib/hollow-gate-generator-loader — route through this for the same timeout.
 * Outside React.lazy no error boundary sees the rejection, so nothing reloads
 * on its own and the caller has to handle it. Letting the player try again in
 * the same page can work after a timeout, but after a failed fetch nothing
 * short of a reload can load the chunk.
 */
export function retryDynamicImport<T>(
    factory: () => Promise<T>,
    retries = 3,
    backoffMs = 600,
    timeoutMs = 12_000,
): Promise<T> {
    let lastErr: unknown;
    const attempt = (n: number): Promise<T> =>
        withTimeout(factory(), timeoutMs).catch((err) => {
            lastErr = err;
            // Vite remembers a linked CSS URL even when its load fails. Retrying
            // the factory skips that dependency and can render an unstyled,
            // unusable screen. Only a fresh document can request its CSS again.
            const cssPreloadFailed = /Unable to preload CSS for /i.test(
                err instanceof Error ? err.message : String(err),
            );
            if (cssPreloadFailed || n >= retries) {
                // Surface a message the ErrorBoundary's chunk-error detector
                // matches, so a persistent failure takes the benign auto-reload
                // path rather than being reported as a render crash.
                throw new Error(
                    `error loading dynamically imported module (after ${n + 1} attempts): ${
                        lastErr instanceof Error ? lastErr.message : String(lastErr)
                    }`,
                );
            }
            return delay(backoffMs * (n + 1)).then(() => attempt(n + 1));
        });
    return attempt(0);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(
            () => reject(new Error("dynamically imported module timed out")),
            ms,
        );
        promise.then(
            (value) => {
                window.clearTimeout(timer);
                resolve(value);
            },
            (err) => {
                window.clearTimeout(timer);
                reject(err);
            },
        );
    });
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
        window.setTimeout(resolve, ms);
    });
}

const lazyWarmers = new Map<string, () => Promise<unknown>>();

/**
 * Load the lazy component registered under `key` (see lazyWithRetry's
 * `warmKeys`) so its first render does not suspend. Returns undefined when no
 * component is registered under that key.
 */
export function warmLazyComponent(key: string): Promise<unknown> | undefined {
    return lazyWarmers.get(key)?.();
}

// Mirror React.lazy's own generic exactly so per-screen prop types are
// preserved at every <Screen /> call site. React types this with
// ComponentType<any>; matching it keeps the single justified `any`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
    factory: () => Promise<{ default: T }>,
    warmKeys?: Screen | readonly Screen[],
): LazyExoticComponent<T> {
    let loaded: { default: T } | undefined;
    let pending: Promise<{ default: T }> | undefined;
    const load = () => pending ??= retryDynamicImport(factory).then(
        (module) => (loaded = module),
        (err: unknown) => {
            // Forget the failure so a later render starts its own attempt,
            // exactly as it did before warming existed.
            pending = undefined;
            throw err;
        },
    );
    for (const key of warmKeys === undefined ? [] : [warmKeys].flat()) lazyWarmers.set(key, load);
    // React.lazy suspends on the first render even when the chunk is already
    // downloaded, because a native promise never resolves synchronously. The
    // Screen boundary then shows its "Loading" card for React's fallback
    // throttle (~0.3 s). Once this component's module has loaded (warmed by
    // preloadScreen, or an earlier mount), hand React a thenable that settles
    // synchronously, so lazy() resolves inside the same render and never
    // suspends.
    return lazy(() => loaded
        ? ({ then: (resolve: (module: { default: T }) => void) => resolve(loaded!) } as unknown as Promise<{ default: T }>)
        : load());
}
