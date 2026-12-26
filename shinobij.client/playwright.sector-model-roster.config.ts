import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// NPCs run against the immutable game build. The separate worker and
// staged-object checks still take SECTOR_MODEL_TEST_CONTENT.
export default defineConfig({
    ...base,
    testMatch: 'sector-model-roster.spec.ts',
    testIgnore: [],
    projects: base.projects?.map(project => ({...project, testIgnore: []})),
});
