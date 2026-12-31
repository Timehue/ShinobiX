import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { expect, request as api, type APIRequestContext } from '@playwright/test';
import { API_CONNECTION_RETRIES, test } from './helpers/reconnecting-request';
import { missionPlayer } from './helpers/mission-player';
import { openWorld } from './helpers/world-actor';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo';
import { merchantDueRuns, merchantNextRun } from '../../shared/merchant-run';
import { WORLD_EVENT_DAYS, worldEventStarts, type WorldEventKind, type WorldEventStart } from '../../shared/world-event-calendar';

/*
 * The calendars set their events off by themselves. The shared test server has
 * scheduled jobs off and tells the real time, so each case here runs a server
 * of its own with jobs on and its clock a few minutes past the hour. Nobody
 * starts anything: a player looks, and the event is there.
 */
const EVIDENCE = '../.ci-evidence/event-calendar';
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
/** Where each event's endpoint keeps the event. */
const MODES: Record<WorldEventKind, { path: string; key: string }> = {
    holdout: { path: 'bandit-holdout', key: 'holdout' }, messenger: { path: 'sealed-messenger', key: 'run' }, surge: { path: 'rift-surge', key: 'surge' },
    master: { path: 'wandering-master', key: 'master' }, migration: { path: 'beast-migration', key: 'migration' },
};

async function freePort(): Promise<number> {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise((resolve) => probe.close(resolve));
    return port;
}

/** Run `work` against a server whose clock starts at `at`. */
async function at(start: number, work: (request: APIRequestContext, baseURL: string) => Promise<void>) {
    const port = await freePort(), baseURL = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'test', SHINOBIX_QA_MEMORY_KV: '1', PORT: String(port), TEST_CLOCK_START: String(start),
        SESSION_SECRET: 'live-express-e2e-session-secret-32-bytes-minimum', ADMIN_PASSWORD: 'live-express-e2e-admin',
        DISABLE_SCHEDULED_JOBS: '', DISABLE_REALTIME: '1', DISABLE_SNAPSHOT_CRON: '1', SENTRY_DSN: '', DATABASE_URL: '' };
    const server: ChildProcess = spawn(process.execPath, ['--import', pathToFileURL('e2e-live/helpers/shifted-clock.mjs').href, '../dist/server.js'], { env, stdio: 'ignore' });
    const request = await api.newContext({ baseURL });
    try {
        await expect.poll(async () => (await request.get('/health', { maxRetries: API_CONNECTION_RETRIES }).catch(() => null))?.status() ?? 0, { timeout: 120_000, intervals: [1_000] }).toBe(200);
        await work(request, baseURL);
    } finally {
        await request.dispose();
        server.kill();
    }
}

test('the merchant and the day\'s event are out when their hour comes, and the World tab shows them', async ({ browser }, testInfo) => {
    test.setTimeout(600_000);
    mkdirSync(EVIDENCE, { recursive: true });
    // The day's first merchant. A server that wakes after both have been due sends the first one out first,
    // so between the two hours the next run is not the one it would start.
    const soonest = merchantNextRun(Date.now());
    const next = merchantDueRuns(soonest.at).length > 1 ? merchantNextRun(soonest.at) : soonest;
    const start = next.at + 5 * MINUTE;
    await at(start, async (request, baseURL) => {
        const context = await browser.newContext({ ...testInfo.project.use, baseURL });
        // The browser tells the same time as its server.
        await context.addInitScript((offset) => {
            const RealDate = Date;
            window.Date = class extends RealDate {
                constructor(...args: unknown[]) { super(...(args.length ? args : [RealDate.now() + offset]) as [number]); }
                static now() { return RealDate.now() + offset; }
            } as DateConstructor;
        }, start - Date.now());
        const page = await context.newPage();
        const player = await missionPlayer(request, context, { prefix: 'cal', village: next.guardVillage, sector: VILLAGE_OUTSKIRTS[next.guardVillage]! });
        await openWorld(page);
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(page.locator('[data-merchant-run-card="guard"]')).toBeVisible({ timeout: 60_000 });
        const { run } = await (await request.get(`/api/world/merchant-run?playerName=${player.name}`, { headers: player.headers, maxRetries: API_CONNECTION_RETRIES })).json();
        expect(run).toMatchObject({ status: 'travelling', guardVillage: next.guardVillage, raidVillage: next.raidVillage });
        await expect(page.locator('[data-world-event-today]')).toHaveAttribute('data-world-event-today', worldEventStarts(Math.floor(start / DAY))[0]!.kind);
        await page.locator('[data-merchant-run-card]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-merchant-day.png` });
        await context.close();
    });
});

for (const { kind } of WORLD_EVENT_DAYS) {
    test(`the calendar sets off its ${kind} day by itself`, async ({ browser }) => {
        test.setTimeout(300_000);
        const today = Math.floor(Date.now() / DAY);
        const due = Array.from({ length: WORLD_EVENT_DAYS.length }, (_, day) => worldEventStarts(today + 1 + day)[0]!).find((start: WorldEventStart) => start.kind === kind)!;
        await at(due.at + 5 * MINUTE, async (request) => {
            const context = await browser.newContext();
            const village = due.villages?.defend ?? 'Ashen Leaf Village';
            const player = await missionPlayer(request, context, { prefix: 'cale', village, sector: VILLAGE_OUTSKIRTS[village]!, level: 40 });
            const { path, key } = MODES[kind];
            await expect.poll(async () => Boolean((await (await request.get(`/api/world/${path}?playerName=${player.name}`, { headers: player.headers, maxRetries: API_CONNECTION_RETRIES })).json())[key]),
                { timeout: 60_000, intervals: [2_000] }).toBe(true);
            await context.close();
        });
    });
}
