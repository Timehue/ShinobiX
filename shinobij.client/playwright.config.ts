import { defineConfig } from '@playwright/test';
import { previewRootFor, smokeE2ePort } from './e2e-ports';

const port = smokeE2ePort();
const baseURL = `http://127.0.0.1:${port}`;
const previewRoot = previewRootFor(port);

// The non-combat screen walk visits ~20 screens per project. Layout-at-viewport
// is what it measures, and the two chromium viewports below cover that, so the
// other projects were paying 31 tests each for the same answer — which is
// what took e2e-responsive from 8 min to 15 min. Mobile WebKit deliberately
// retains the walkthrough: Safari layout and scrolling need their own coverage.
//
// item-artwork-coverage is deliberately NOT in this list: it is only 2 tests and
// it decodes the actual WebP catalog, which is precisely the thing that can
// differ between Chromium, Firefox and WebKit. It keeps running everywhere.
// Source fixtures run through their dedicated Vite configs in CI.
// They are source fixtures, so the immutable production-preview server cannot serve them.
const SOURCE_FIXTURE_SPECS = ['**/village-transfer.spec.ts', '**/profession-change.spec.ts', '**/named-forge.spec.ts', '**/schematic-forge.spec.ts','**/sector-hud.spec.ts', '**/wild-binding.spec.ts', '**/chronicle-packs.spec.ts', '**/tournaments.spec.ts', '**/tournaments-live.spec.ts', '**/pet-gauntlet-board.spec.ts', '**/world-eras.spec.ts', '**/rally-recovery.spec.ts', '**/player-friction-source.spec.ts', '**/dojo-circuit-gamepad.spec.ts'];
SOURCE_FIXTURE_SPECS.push('**/stronghold-model.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/underground-workshop.spec.ts', '**/expedition-perspective.spec.ts', '**/coast-run-field.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/hollow-gate-model.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/weekly-model.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/iphone-experience.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/compact-map-notice.spec.ts', '**/resource-gathering.spec.ts', '**/travel-handoff.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/dungeon-presentation.spec.ts', '**/hollow-gate-return.spec.ts', '**/clan-boss-result.spec.ts', '**/arena-practice.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/sector-life.spec.ts', '**/chronicle-stop.spec.ts', '**/resource-surface.spec.ts', '**/ground-wildlife.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/dock-shipment.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/local-fauna.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/regional-training.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/regional-winter.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/shrine-work.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/shrine-traffic.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/midlands-field.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/festival-work.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/road-visits.spec.ts');
SOURCE_FIXTURE_SPECS.push('**/frontier-work.spec.ts');
// Complete roster qualification mounts the separately staged art objects and
// canonical portrait inventory through playwright.sector-model-roster.config.ts.
// Those local production inputs are not part of the ordinary CI checkout.
const LOCAL_ROSTER_SPECS = ['**/sector-model-roster.spec.ts'];
const SCREEN_WALK_SPEC = ['**/non-combat-ui-audit.spec.ts', ...SOURCE_FIXTURE_SPECS, ...LOCAL_ROSTER_SPECS];

// The two mobile WebKit Chronicle Snare cases (390x844 and 1366x768) run in
// their own one-worker CI job, `CI / e2e-responsive-chronicle-webkit`, against
// the same verified release build. On main run 44654347768 the 1366x768 case
// lost its WebKit page ("Target crashed") inside a crowded matrix shard, while
// the identical tree passed on its PR. The cases and the layout are unchanged;
// only where they run moved. webkit-mobile always skips them, and the lane
// project below runs exactly those two. The matrix shards set
// E2E_EXCLUDE_CHRONICLE_WEBKIT_LANE=1 so the lane project does not run there
// as well; a plain local `npm run test:e2e` still runs both.
// Main run 44818321539 (fabe78f1b2) then lost the SAME 1366x768 case in the
// webkit-desktop copy, still inside a crowded shard: the page crashed on the
// first attempt, and on the retry it hung right after the board rendered (no
// frames for 10 s, so the 700 ms Snare prompt timer never ran). The lane on
// that run passed. So the desktop WebKit copies run in the same lane, and
// webkit-desktop skips them the same way.
const CHRONICLE_SNARE_TITLE = /Snare response, battle preview and result stay usable at /;
const CHRONICLE_WEBKIT_LANE = {
    name: 'webkit-mobile-chronicle-snare',
    testMatch: '**/chronicle-duel-ux.spec.ts',
    grep: CHRONICLE_SNARE_TITLE,
    use: { browserName: 'webkit' as const, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const CHRONICLE_WEBKIT_DESKTOP_LANE = {
    name: 'webkit-desktop-chronicle-snare',
    testMatch: '**/chronicle-duel-ux.spec.ts',
    grep: CHRONICLE_SNARE_TITLE,
    use: { browserName: 'webkit' as const, viewport: { width: 1366, height: 768 } },
};
// The bandit pace test measures the bandit's run in real elapsed time, so a
// frame held back by other work on the machine counts against it. In a smoke
// shard two workers share the runner and WebKit draws on the CPU there. On
// run 49874275127 (shard 6) the webkit-desktop copy measured 102.8 against the
// 104 minimum while a World Map test ran on the other worker, then passed on
// its retry. The test and its limits are unchanged; its WebKit copies run in
// the same one-worker lane, and webkit-mobile and webkit-desktop skip them.
const BANDIT_PACE_TITLE = /a bandit runs to the player at the authored pace \(/;
const BANDIT_PACE_WEBKIT_LANE = {
    name: 'webkit-mobile-bandit-pace',
    testMatch: '**/npc-prompt-event-copy.spec.ts',
    grep: BANDIT_PACE_TITLE,
    use: { browserName: 'webkit' as const, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const BANDIT_PACE_WEBKIT_DESKTOP_LANE = {
    name: 'webkit-desktop-bandit-pace',
    testMatch: '**/npc-prompt-event-copy.spec.ts',
    grep: BANDIT_PACE_TITLE,
    use: { browserName: 'webkit' as const, viewport: { width: 1366, height: 768 } },
};
// The Moonshadow mist test opens the village panels, the heaviest screen in
// the game, with full motion. Its webkit-desktop copy lost the page on every
// attempt inside a crowded smoke shard on PR #260 (shard 6 of run on a0d72c0d,
// and four runs before it), while the webkit-mobile copy and the other
// browsers passed. The test is unchanged; its desktop WebKit copy runs in the
// same one-worker lane, and webkit-desktop skips it.
const MOONSHADOW_MIST_TITLE = /Moonshadow mist follows the open village and the selected character preview/;
const MOONSHADOW_WEBKIT_DESKTOP_LANE = {
    name: 'webkit-desktop-moonshadow-mist',
    testMatch: '**/landing-reveal-stability.spec.ts',
    grep: MOONSHADOW_MIST_TITLE,
    use: { browserName: 'webkit' as const, viewport: { width: 1366, height: 768 } },
};
const WEBKIT_MOBILE_LANE_TITLES = [CHRONICLE_SNARE_TITLE, BANDIT_PACE_TITLE];
const WEBKIT_DESKTOP_LANE_TITLES = [CHRONICLE_SNARE_TITLE, BANDIT_PACE_TITLE, MOONSHADOW_MIST_TITLE];
const chronicleWebkitLane = process.env.E2E_EXCLUDE_CHRONICLE_WEBKIT_LANE === '1' ? [] : [CHRONICLE_WEBKIT_LANE, CHRONICLE_WEBKIT_DESKTOP_LANE, BANDIT_PACE_WEBKIT_LANE, BANDIT_PACE_WEBKIT_DESKTOP_LANE, MOONSHADOW_WEBKIT_DESKTOP_LANE];

export default defineConfig({
    testDir: './e2e',
    testIgnore: [...SOURCE_FIXTURE_SPECS, ...LOCAL_ROSTER_SPECS],
    timeout: 45_000,
    expect: { timeout: 10_000 },
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    // Full RPG clients compete for decoding, layout and browser startup on this
    // host. Match CI's concurrency locally instead of scaling to every CPU;
    // higher parallelism caused unrelated navigation and artwork timeouts.
    // Playwright's --workers flag remains available for deliberate load checks.
    workers: 2,
    reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'line',
    use: {
        baseURL,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
        // Reduced motion lives in contextOptions because Playwright Test has no
        // top-level `reducedMotion` option and silently ignores one. Every config
        // that asked for it sat on that ignored key, and so ran with full motion,
        // until 2026-09-10. In this app the setting selects the whole lite
        // presentation, not just stopped animation: html.lite-fx, no WebGL
        // backdrops, trimmed combat VFX (src/lib/device-tier.ts). A spec that
        // certifies a motion-only surface opts back out with
        // test.use({ contextOptions: { reducedMotion: 'no-preference' } }), which
        // REPLACES this whole object, so repeat any other key you add here.
        // scripts/playwright-context-options.test.mjs keeps the key where
        // Playwright reads it.
        contextOptions: { reducedMotion: 'reduce' },
        // Block the asset service worker (public/sw.js) during e2e. It caches only
        // hashed /assets/ files in production, but once it controls the page,
        // requests bypass Playwright's page.route() network stubs — on WebKit that
        // let the stubbed /api/perf-beacon fall through to the backend-less preview
        // server and 404, failing the runtime-failure assertions. These smoke tests
        // exercise the landing/creator journey and rely on deterministic mocking,
        // not SW behaviour, so disabling registration here is the standard fix.
        serviceWorkers: 'block',
    },
    webServer: {
        // Vite serves files directly from its output directory. A build in a
        // parallel task briefly empties dist, which used to blank live pages
        // and fail image/CSS checks mid-run. Snapshot the certified artifact
        // first so every browser worker sees one immutable release candidate.
        command: `node scripts/prepare-e2e-preview.mjs ${previewRoot} && npm run preview -- --host 127.0.0.1 --port ${port} --outDir ${previewRoot}`,
        url: baseURL,
        env: { VITE_SKIP_HTTPS: '1' },
        // Never certify an unrelated dev/preview process that happens to own
        // the port; the immutable snapshot above is part of the test contract.
        reuseExistingServer: false,
        // This command SNAPSHOTS the whole build (484 MB / 5,553 files on
        // 2026-09-10, copied then hash-verified) before vite preview binds, so the
        // budget covers far more than server boot. Raised to 300s because the gate
        // has died here with a bare "Timed out waiting ..." and no specs executed,
        // which reads like a browser catastrophe rather than a slow step. A leftover
        // .playwright-dist-* or an orphaned port both fail FAST with an explicit
        // error instead, so neither explains that signature.
        // If it DOES time out, look at the [WebServer] lines just above the error:
        // the script names each phase (hashing source / copying / verifying copy)
        // on stderr with its duration, so the last one printed is the step that was
        // still running. Those lines were invisible until 2026-09-10 — the script
        // wrote them to stdout, which Playwright discards for a webServer command.
        timeout: 300_000,
    },
    projects: [
        { name: 'chromium-desktop', use: { browserName: 'chromium', viewport: { width: 1366, height: 768 } } },
        { name: 'firefox-desktop', testIgnore: SCREEN_WALK_SPEC, use: { browserName: 'firefox', viewport: { width: 1366, height: 768 } } },
        { name: 'webkit-desktop', testIgnore: SCREEN_WALK_SPEC, grepInvert: WEBKIT_DESKTOP_LANE_TITLES, use: { browserName: 'webkit', viewport: { width: 1366, height: 768 } } },
        { name: 'chromium-compact', testIgnore: SCREEN_WALK_SPEC, use: { browserName: 'chromium', viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true } },
        { name: 'chromium-mobile', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
        { name: 'webkit-mobile', grepInvert: WEBKIT_MOBILE_LANE_TITLES, use: { browserName: 'webkit', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
        { name: 'chromium-tablet', testIgnore: SCREEN_WALK_SPEC, use: { browserName: 'chromium', viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true } },
        ...chronicleWebkitLane,
    ],
});
