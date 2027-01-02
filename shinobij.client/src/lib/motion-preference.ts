/*
 * motion-preference: the in-game "Reduce motion" setting (Settings > Display).
 *
 * The game already has a complete reduced-motion presentation, written against
 * the device setting: about 150 `@media (prefers-reduced-motion: reduce)` blocks
 * and about 40 `matchMedia` reads. It is also the presentation the e2e suites
 * run under. This setting turns that same presentation on for a player whose
 * device setting is off (or who cannot find it), without a second copy of any
 * rule in the bundle:
 *
 *   - stylesheets: every media condition that names `prefers-reduced-motion` is
 *     rewritten in place through the CSSOM, so a `reduce` block always applies
 *     and a `no-preference` block never does. Stylesheets that load later (lazy
 *     screen chunks) are rewritten as they arrive. Turning the setting off puts
 *     the original conditions back.
 *   - scripts: `window.matchMedia` answers the same way for those queries.
 *
 * Saved on this device. Cosmetic only: nothing here touches gameplay or saves.
 * No project imports: lib/device-tier reads this, and both load at startup.
 */
const STORAGE_KEY = 'reduceMotion.v1';
const MOTION_FEATURE = /\(\s*prefers-reduced-motion\s*(?::\s*(reduce|no-preference)\s*)?\)/g;

/** The same media query with every reduced-motion test answered "reduce". */
export function forcedReduceQuery(query: string): string {
    // An always-true and an always-false feature, valid wherever the original stood
    // (`screen and (...)`, `not (...)`, a comma list).
    return query.replace(MOTION_FEATURE, (_match, value?: string) => value === 'no-preference' ? '(max-width: 0px)' : '(min-width: 0px)');
}

let enabled = false;
try { enabled = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* private mode */ }

/** True when the player turned "Reduce motion" on in Settings. */
export function reduceMotionEnabled(): boolean {
    return enabled;
}

type GroupRule = CSSRule & { cssRules?: CSSRuleList; media?: MediaList };
const originalMedia = new WeakMap<object, string>();

function rewriteRules(rules: CSSRuleList): void {
    for (const rule of Array.from(rules) as GroupRule[]) {
        if (rule.media) {
            const original = originalMedia.get(rule) ?? rule.media.mediaText;
            if (original.includes('prefers-reduced-motion')) {
                originalMedia.set(rule, original);
                const wanted = enabled ? forcedReduceQuery(original) : original;
                if (rule.media.mediaText !== wanted) rule.media.mediaText = wanted;
            }
        }
        if (rule.cssRules) rewriteRules(rule.cssRules);
    }
}

function rewriteSheet(sheet: StyleSheet | null | undefined): void {
    // A cross-origin sheet throws on cssRules; the game's own are same-origin.
    try { rewriteRules((sheet as CSSStyleSheet).cssRules); } catch { /* unreadable sheet */ }
}

function rewriteAllSheets(): void {
    for (const sheet of Array.from(document.styleSheets)) rewriteSheet(sheet);
}

let installed = false;
function install(): void {
    if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
    installed = true;
    const nativeMatchMedia = window.matchMedia?.bind(window);
    if (nativeMatchMedia) window.matchMedia = (query: string) => nativeMatchMedia(enabled ? forcedReduceQuery(query) : query);
    // Lazy screens add their stylesheet later. A <link> has no rules until it loads.
    new MutationObserver((records) => {
        if (!enabled) return;
        for (const record of records) for (const node of Array.from(record.addedNodes)) {
            if (node instanceof HTMLLinkElement) node.addEventListener('load', () => rewriteSheet(node.sheet), { once: true });
            if (node instanceof HTMLLinkElement || node instanceof HTMLStyleElement) rewriteSheet(node.sheet);
        }
    }).observe(document.head, { childList: true });
    window.addEventListener('load', () => { if (enabled) rewriteAllSheets(); }, { once: true });
}

function apply(): void {
    install();
    if (typeof document === 'undefined') return;
    rewriteAllSheets();
    // The lite presentation rides with reduced motion (lib/device-tier). It is only
    // ever added here: a weak phone keeps it when the player turns this off.
    if (enabled) document.documentElement.classList.add('lite-fx');
}

const motionListeners = new Set<() => void>();
let deviceMotion: MediaQueryList | undefined;

function notifyMotion(): void {
    for (const notify of motionListeners) notify();
}

function watchDeviceMotion(): void {
    deviceMotion?.removeEventListener?.('change', notifyMotion);
    deviceMotion = undefined;
    if (enabled || !motionListeners.size || typeof window === 'undefined') return;
    deviceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    deviceMotion?.addEventListener?.('change', notifyMotion);
}

/** Long-lived map actors share one device listener. The game setting takes precedence. */
export function subscribeMotionPreference(notify: () => void): () => void {
    motionListeners.add(notify);
    if (motionListeners.size === 1) watchDeviceMotion();
    return () => {
        motionListeners.delete(notify);
        if (!motionListeners.size) watchDeviceMotion();
    };
}

/** Save the setting and apply it now. Effects already on screen may finish; the next screen follows it. */
export function setReduceMotion(on: boolean): void {
    const changed = enabled !== on;
    enabled = on;
    try { localStorage.setItem(STORAGE_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    apply();
    if (changed) {
        watchDeviceMotion();
        notifyMotion();
    }
}

// At import, before any other module can read the device setting.
if (enabled) apply();
