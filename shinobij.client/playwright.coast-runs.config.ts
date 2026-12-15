import { defineConfig } from '@playwright/test';
import base from './playwright.hollow-gate-return.config';

export default defineConfig({
    ...base,
    testMatch: '**/coast-run-field.spec.ts',
    outputDir: 'test-results/coast-runs',
    projects: [
        { name: 'coast-desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
        { name: 'coast-phone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
        { name: 'coast-firefox', use: { browserName: 'firefox', viewport: { width: 1280, height: 800 } } },
        { name: 'coast-webkit', use: { browserName: 'webkit', viewport: { width: 390, height: 844 }, hasTouch: true } },
    ],
});
