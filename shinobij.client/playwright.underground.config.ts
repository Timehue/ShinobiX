import { defineConfig } from '@playwright/test';
import base from './playwright.hollow-gate-return.config';
export default defineConfig({
    ...base, testMatch: ['**/underground-workshop.spec.ts', '**/expedition-perspective.spec.ts'], outputDir: 'test-results/underground',
    projects: [
        { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
        { name: 'phone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
        { name: 'forge-firefox', grep: /Fire hall|Water hall|Wind hall|Earth hall|Lightning hall|Drowned Prison|Three-quarter/, use: { browserName: 'firefox', viewport: { width: 1280, height: 800 } } },
        { name: 'forge-webkit', grep: /Fire hall|Water hall|Wind hall|Earth hall|Lightning hall|Drowned Prison|Three-quarter/, use: { browserName: 'webkit', viewport: { width: 390, height: 844 }, hasTouch: true } },
    ],
});
