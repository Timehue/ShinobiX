import { defineConfig } from '@playwright/test';
import { liveE2ePort } from './e2e-ports';

const port = liveE2ePort();
const modelAccounts = Boolean(process.env.SECTOR_MODEL_LIVE_RECEIPT) || process.env.SECTOR_MODEL_OUTCOME_QA === '1';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
    testDir: './e2e-live',
    timeout: 180_000,
    expect: { timeout: 15_000 },
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: 'line',
    outputDir: 'test-results/live-express',
    use: {
        baseURL,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
        // In contextOptions or not at all: a top-level `reducedMotion` is
        // silently ignored (see playwright.config.ts).
        contextOptions: { reducedMotion: 'reduce' },
        serviceWorkers: 'block',
    },
    webServer: {
        command: process.env.SECTOR_MODEL_CREATION_QA ? 'node ../scripts/sector-model-creation-qa.mjs'
            : process.env.SECTOR_MODEL_DETAIL_QA ? 'node ../scripts/sector-model-detail-qa.mjs' : modelAccounts
            ? 'node ../scripts/sector-model-account-qa.mjs'
            : 'node ../dist/server.js',
        url: `${baseURL}/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
            NODE_ENV: 'test',
            SHINOBIX_QA_MEMORY_KV: '1',
            SHINOBIX_QA_PIN_RESOURCE_NODES: '1',
            CLAN_CAMPAIGN_QA:'1',
            // catacombs-express.spec.ts: a floor 1 with a way to a boss that no mob's road or room touches.
            SHINOBIX_QA_CATACOMBS_SEED: 'live-e2e-catacombs-6',
            PORT: port,
            SESSION_SECRET: 'live-express-e2e-session-secret-32-bytes-minimum',
            ADMIN_PASSWORD: 'live-express-e2e-admin',
            DISABLE_SCHEDULED_JOBS: '1',
            DISABLE_REALTIME: process.env.LIVE_E2E_REALTIME === '1' ? '0' : '1',
            DISABLE_SNAPSHOT_CRON: '1',
            // Both default ON (api/_release-flags.ts kills them only on '1'),
            // but village-stores-express.spec.ts asserts the Cafeteria kitchen,
            // the Town Hall Provisions/Materials rows and the Supply log — all
            // of which vanish when either switch is set. Spelled out so an
            // ambient DISABLE_VILLAGE_* in a developer's shell cannot silently
            // turn the loop's whole surface off and leave the failure looking
            // like a missing element.
            DISABLE_VILLAGE_WAR: '',
            DISABLE_VILLAGE_STORES: '',
            SENTRY_DSN: '',
        },
    },
    projects: process.env.LIVE_E2E_COMPACT === '1' ? [
        { name: 'chromium-compact-live', use: { browserName: 'chromium', viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } },
    ] : [
        { name: 'chromium-desktop-live', use: { browserName: 'chromium', viewport: { width: 1366, height: 768 } } },
        { name: 'chromium-mobile-live', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
        ...(process.env.LIVE_E2E_MISSION_FIREFOX === '1' ? [{
            name: 'firefox-mission-live',
            testMatch: 'solo-pve-express.spec.ts',
            grep: /wins and claims the E-Rank Drill after a remembered sign-in/,
            use: { browserName: 'firefox' as const, viewport: { width: 1440, height: 900 } },
        }] : []),
        ...(process.env.SECTOR_MODEL_TEST_PORTRAITS || process.env.SECTOR_MODEL_CREATION_QA ? [{
            name: 'webkit-mobile-portrait-live',
            testMatch: 'profile-world-model.spec.ts',
            use: { browserName: 'webkit' as const, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
        }] : []),
    ],
});
