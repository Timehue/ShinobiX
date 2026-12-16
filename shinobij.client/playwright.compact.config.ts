import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import live from './playwright.live.config';

// Explicit opt-in, built game + real Express routes on isolated memory storage.
// This is intentionally not part of any production or enabled-by-default suite.
const web = live.webServer as Exclude<PlaywrightTestConfig['webServer'], undefined | unknown[]>;
export default defineConfig({
    ...live,
    testDir: './e2e-compact',
    timeout: 360_000, workers: 1, retries: 0, outputDir: 'test-results/compact',
    use: {
        ...live.use, actionTimeout: 25_000, navigationTimeout: 30_000, video: 'off', trace: 'retain-on-failure',
        ...(process.env.COMPACT_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.COMPACT_CHROMIUM_PATH,
            args: ['--disable-dev-shm-usage'] } } : {}),
    },
    webServer: { ...web, command: process.env.COMPACT_CHECKPOINT_CONTROL
        ? 'node --import ./e2e-compact/checkpoint-clock.mjs ../dist/server.js' : 'node ../dist/server.js',
        env: { ...web.env, COMPACT_STORY_PREVIEW: process.env.COMPACT_FLAG_OFF === '1' ? '0' : '1' } },
    projects: [
        { name: 'compact-desktop', use: { browserName: 'chromium', viewport: { width: 1366, height: 768 } } },
        { name: 'compact-mobile', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    ],
});
