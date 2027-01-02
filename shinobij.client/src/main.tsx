import './lib/motion-preference.ts' // FIRST: the player's "Reduce motion" setting answers every later motion query
import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { StorageNotice } from './components/StorageNotice'
import './index.css'
import './styles/screen-status.css'
import './styles/late-normalize.css' // loaded last so cross-cutting chrome (close/back btns) wins the cascade
import './styles/veiled-steel.css' // final player-facing studio theme; intentionally wins legacy skin conflicts
import './styles/layout/adaptive-shell.css' // sole normal-page geometry and scrolling authority
import './styles/layout/adaptive-stages.css' // coordinate-preserving maps and specialized board stages
import './styles/layout/adaptive-tools.css' // responsive admin, creator, and authoring tools
import './styles/input-accessibility.css'
import './styles/lite-fx-compositing.css' // LAST: html.lite-fx drops backdrop-filter on weak devices
import './lib/play-reward-event-inbox.ts' // capture Android receipts before the platform integration chunk loads
import './lib/imageErrorGuard.ts' // install the global broken-image guard before first render
import './lib/perfTelemetry.ts' // register load/refresh perf observers before first paint
import { initSentry } from './lib/sentry.ts' // env-gated crash reporting (no-op without VITE_SENTRY_DSN)
import { applyLiteFxClass } from './lib/device-tier.ts' // tag <html class="lite-fx"> on weak mobiles to drop decorative motion
import { applyDisplayBrightness } from './lib/display-brightness.ts' // the player's saved brightness, before first paint
import { installMobileUiScale } from './lib/mobile-ui-scale.ts' // portrait phones draw menus at 85%; combat + card game hold full scale
import { trackChunkNavigation } from './lib/chunk-load-recovery.ts'
import { registerAssetServiceWorker } from './lib/register-sw.ts' // prod-only SW: hashed assets + offline fallback (never API)
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { LiveCapabilitiesProvider } from './components/LiveCapabilitiesProvider.tsx'
import { liveCapabilitiesStore } from './lib/live-capabilities.ts'
import { legalPageForPath } from './data/legal.ts'
import { hasPlayerIdentity, isActiveTokenExpired } from './authFetch.ts'

trackChunkNavigation(window)

// Keep the mobile-only product layer out of the desktop initial graph. Request
// it immediately on phones/tablets, touch-enabled large screens, and once on a
// later capability/viewport change; after loading, its data-ui-mode gates still
// exclude combat.
// If the stylesheet fails to load, phones keep the adaptive-shell layout above.
// Vite's preload helper never requests a failed stylesheet again in this page,
// so the rejection is dropped instead of escaping unhandled.
const mobileProductViewport = window.matchMedia('(max-width: 979px)')
const coarsePointerViewport = window.matchMedia('(pointer: coarse)')
function ensureMobileProductLayer() {
    if (mobileProductViewport.matches || coarsePointerViewport.matches) void import('./styles/mobile-noncombat-aaa.css').catch(() => {})
}
ensureMobileProductLayer()
mobileProductViewport.addEventListener('change', ensureMobileProductLayer)
coarsePointerViewport.addEventListener('change', ensureMobileProductLayer)

// LegalPage carries all the policy prose (every /terms, /privacy, … document),
// so it is lazy-loaded: keeping it off the entry chunk holds the entry-JS and
// initial-graph size budgets (a static import here regressed both). Only a
// visitor actually on a legal URL fetches it. legalPageForPath stays eager — it
// is a tiny slug lookup with no heavy dependencies.
// eslint-disable-next-line react-refresh/only-export-components -- entry module, not a fast-refresh boundary
const LegalPage = lazy(() => import('./screens/LegalPage.tsx').then((m) => ({ default: m.LegalPage })))
// Explicitly allow production-like QA bundles to retain the isolated preview
// routes without exposing them in ordinary production builds.
// Admin "play as a Cinderhold NPC" bar: only fetched while a takeover is active.
// The key is lib/npc-possession.ts STASH_KEY; read inline to keep that module
// off the startup bundle.
try {
    if (localStorage.getItem('shinobix:npcPossession')) void import('./lib/npc-possession.ts').then((m) => m.mountNpcPossessionBar()).catch(() => {})
} catch { /* storage blocked: no takeover is possible either */ }
const qaPreviewsEnabled = import.meta.env.DEV || import.meta.env.VITE_ENABLE_QA_PREVIEWS === '1'
const IntroCinematicPreview = qaPreviewsEnabled
    ? lazy(() => import('./features/intro-cinematic/IntroCinematicPreview.tsx').then((m) => ({ default: m.IntroCinematicPreview })))
    : null
const CinematicVnPreview = qaPreviewsEnabled
    ? lazy(() => import('./features/cinematic-vn/CinematicVnPreview.tsx').then((m) => ({ default: m.CinematicVnPreview })))
    : null

initSentry()
applyLiteFxClass()
applyDisplayBrightness()
installMobileUiScale()
// Keep the controller runtime off the startup graph for touch/mouse players.
// Gamepad connection is exposed by the browser as devices are connected, and
// the current list handles controllers already present when the game launches.
let gamepadNavigationLoading = false
function enableGamepadNavigation() {
    if (gamepadNavigationLoading) return
    gamepadNavigationLoading = true
    void import('./lib/gamepad-navigation.ts')
        .then(({ installGamepadNavigation }) => installGamepadNavigation())
        .catch(() => { gamepadNavigationLoading = false })
}
function enableGamepadNavigationIfConnected() {
    try {
        if (typeof navigator.getGamepads === 'function'
            && navigator.getGamepads().some(gamepad => gamepad?.connected && gamepad.mapping === 'standard')) {
            enableGamepadNavigation()
        }
    } catch { /* Browser privacy settings can deny Gamepad API access. */ }
}
window.addEventListener('gamepadconnected', (event) => {
    if ((event as GamepadEvent).gamepad?.mapping === 'standard') enableGamepadNavigation()
})
window.addEventListener('focus', enableGamepadNavigationIfConnected)
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') enableGamepadNavigationIfConnected()
})
enableGamepadNavigationIfConnected()
registerAssetServiceWorker()

// Legal/policy URLs (/privacy, /terms, /cookies, …) render the policy directly,
// independent of login state. Without this they only rendered for logged-out
// visitors (via StartScreen), so a signed-in player, a shared deep link, or a
// crawler hitting /privacy got the game instead of the policy. The app itself is
// hash-routed, so these exact pathnames are never used for anything else.
const legalSlug = (() => {
    try { return legalPageForPath(window.location.pathname); } catch { return null; }
})()
const introPreview = qaPreviewsEnabled && new URLSearchParams(window.location.search).get('preview') === 'intro'
const cinematicVnPreview = qaPreviewsEnabled && new URLSearchParams(window.location.search).get('preview') === 'vn'

// Will a refresh restore straight into the game? Only with a session that can:
// an expired token lands on the start screen. public/boot-watchdog.js makes the
// same test for the landing hero preload (full-game audit 2026-11-29, L6).
const willRestore = hasPlayerIdentity() && !isActiveTokenExpired()
// The first-time landing is the only place that needs landing-home.css during
// cold boot. Start fetching it as soon as the entry module evaluates instead of
// waiting for React to resolve StartScreen's lazy chunk; authenticated restores
// and standalone policy/preview routes keep the stylesheet out of their path.
if (!willRestore && !legalSlug && !introPreview && !cinematicVnPreview) {
    void import('./styles/landing-home.css').catch(() => {})
}
// The session restore waits on capability truth, and the provider would only
// ask after App's first render and commit. Ask now; the provider's first poll
// joins this same in-flight request (LiveCapabilitiesStore.refresh dedupes).
if (!legalSlug && !introPreview && !cinematicVnPreview) {
    void liveCapabilitiesStore.refresh().catch(() => {})
}
// A returning player lands in the world: start the fitted-figure flags and model
// registry now, so the first figure does not wait on them one after the other.
if (willRestore && !legalSlug && !introPreview && !cinematicVnPreview) {
    void import('./styles/signed-in').catch(() => {})
    void import('./lib/sector-model-prefetch.ts').then((m) => m.prefetchSectorModels()).catch(() => {})
}

function mountGame() {
    const root = createRoot(document.getElementById('root')!)
    root.render(
        <StrictMode>
            {cinematicVnPreview && CinematicVnPreview ? (
                <Suspense fallback={null}>
                    <CinematicVnPreview />
                </Suspense>
            ) : introPreview && IntroCinematicPreview ? (
                <Suspense fallback={null}>
                    <IntroCinematicPreview />
                </Suspense>
            ) : legalSlug ? (
                <Suspense fallback={null}>
                    <LegalPage slug={legalSlug} />
                </Suspense>
            ) : (
                <LiveCapabilitiesProvider>
                    <ErrorBoundary>
                        <App />
                    </ErrorBoundary>
                    {/* Measure the fixed notice in the first commit so the phone's play buttons stay put. */}
                    <StorageNotice />
                </LiveCapabilitiesProvider>
            )}
        </StrictMode>,
    )

    // React has accepted its first render. Data and session recovery run independently.
    ;(window as Window & { __shinobiBootReady?: () => void }).__shinobiBootReady?.()
}

const mountWhenStyled = (window as Window & {
    __shinobiMountWhenStyled?: (mount: () => void) => void
}).__shinobiMountWhenStyled
if (mountWhenStyled) mountWhenStyled(mountGame)
else mountGame()
