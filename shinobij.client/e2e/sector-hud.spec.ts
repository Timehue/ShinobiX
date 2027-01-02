import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { isPlayerModel } from '../../shared/player-model-ref';
import { WORLD_DAY_MS, WORLD_HOUR_MS } from '../../shared/world-clock';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

const evidence = process.env.SECTOR_HUD_EVIDENCE_DIR || '../docs/sector-hud-layout-2026-09-19';
mkdirSync(evidence, { recursive: true });

const sectorInfo = (page: Page) => page.locator('.sector-hud-inline-info, .sector-hud-panel[aria-labelledby$="-info-title"]');
const infoTrigger = (page: Page) => page.getByRole('button', {name:/^Sector info(?: · Claim ready)?$/});

test('a late report receipt leaves the reopened form intact and focus returns to the flag', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const assetId = 'c'.repeat(32);
    const version = 'd'.repeat(64);
    let attempts = 0;
    let release!: () => void;
    const firstReply = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/report', async route => {
        const attempt = ++attempts;
        if (attempt === 1) await firstReply;
        if (attempt === 2) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: { ok: true } });
    });
    await page.route('**/api/world/sector-layout', route => route.fulfill({ json: { obstaclesEnabled: true, modelArtBase: null } }));
    await page.goto('/e2e/fixtures/sector-hud.html?' + new URLSearchParams({ 'model-report': '', assetId, version }));
    const flag = page.getByRole('button', { name: /Report .*world model/ });
    const dialog = page.getByRole('dialog', { name: 'Report' });
    const reason = dialog.getByLabel('Reason');
    const details = dialog.getByLabel('Details');
    const submit = dialog.getByRole('button', { name: 'Submit report' });
    await flag.click();
    await expect(submit).toBeDisabled();
    await reason.selectOption('other');
    await submit.press('Enter');
    await expect.poll(() => attempts).toBe(1);
    await expect(dialog.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(flag).toBeFocused();
    await flag.press('Enter');
    await expect(reason).toHaveValue('');
    await details.fill('A separate draft');
    const reply = page.waitForResponse('**/api/report');
    release();
    await (await reply).finished();
    await page.setViewportSize({ width: 568, height: 320 });
    await reason.selectOption('other');
    await submit.press('Enter');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(submit).toBeFocused();
    await expect(submit).toBeInViewport({ ratio: 1 });
    // The focused button can fit while its gold outline is still cut off.
    await expect.poll(() => submit.evaluate(button => {
        const area = button.closest('.ui-modal-body')!.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return Math.min(box.top - area.top, area.bottom - box.bottom);
    })).toBeGreaterThanOrEqual(6);
    await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await expect(details).toHaveValue('A separate draft');
    await submit.press('Enter');
    await expect(dialog.getByRole('status')).toContainText('moderation team');
    const close = dialog.locator('.ui-modal-body').getByRole('button', { name: 'Close' });
    await expect(close).toBeFocused();
    await close.press('Enter');
    await expect(flag).toBeFocused();
    expect(attempts).toBe(3);
});

test('players report an exact world model and staff can review and remove it', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const rosterPath = process.env.SECTOR_MODEL_TEST_ROSTER;
    const content = process.env.SECTOR_MODEL_TEST_CONTENT;
    const model = rosterPath && content ? JSON.parse(await readFile(rosterPath, 'utf8')).Zayah : null;
    if (rosterPath && content) expect(isPlayerModel(model), 'A staged fitted review asset is required').toBe(true);
    const {assetId, version} = model ?? {assetId:'a'.repeat(32),version:'b'.repeat(64)};
    const base = model ? '/fixture-art' : null;
    if (model && content) {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.route('**/fixture-art/players/' + assetId + '/*', async route => {
            const file = new URL(route.request().url()).pathname.split('/').at(-1)!;
            if (!/^[a-f0-9]{64}\.(?:json|gz|264|webp)$/.test(file)) return route.abort();
            return route.fulfill({body:await readFile(resolve(content,'players',assetId,file))});
        });
    }
    const owner = 'modelreportowner';
    const requests: Array<Record<string, string>> = [];
    const removals: Array<Record<string, string>> = [];
    await page.route('**/api/report', route => {
        if (route.request().method() === 'POST') {
            requests.push(route.request().postDataJSON());
            return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({ json: { reports: [{ id: 'model-report-fixture', createdAt: 1,
            reporter: 'fixtureviewer', targetType: 'player-model', targetName: owner,
            targetId: assetId, targetVersion: version, category: 'other', status: 'open' }] } });
    });
    await page.route('**/api/admin/moderation', route => route.fulfill({ json: {} }));
    await page.route('**/api/world/sector-layout', route => route.fulfill({ json: { obstaclesEnabled: true, modelArtBase: base } }));
    await page.route('**/api/admin/avatar-model/remove', route => {
        removals.push(route.request().postDataJSON());
        return removals.length === 1
            ? route.fulfill({ status: 503, json: { error: 'Unable to confirm removal.' } })
            : route.fulfill({ json: { assetId, cleanupPending: true } });
    });
    await page.goto('/e2e/fixtures/sector-hud.html?' + new URLSearchParams({'model-report':'',assetId,version}));
    const report = page.getByRole('button', { name: /Report .*world model/ });
    await expect(report).toHaveCount(1);
    await report.click();
    const reportDialog = page.getByRole('dialog', { name: 'Report' });
    await reportDialog.getByLabel('Reason').selectOption('other');
    await reportDialog.getByRole('button', { name: 'Submit report' }).click();
    await expect(reportDialog.getByText(/our moderation team will review this/)).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ targetType: 'player-model', targetId: assetId, targetVersion: version });

    await page.goto('/e2e/fixtures/sector-hud.html?staff-model-report');
    await page.getByRole('button', { name: 'Review model' }).click();
    const staffDialog = page.getByRole('dialog', { name: `World model for ${owner}` });
    await expect(staffDialog.getByText(`Revision ${version}`, { exact: false })).toBeVisible();
    if (model) {
        const figure = staffDialog.locator('.sector-model-figure');
        await expect(figure).toHaveAttribute('data-clip','idle');
        await staffDialog.getByRole('button', {name:'Preview walk'}).click();
        await expect(figure).toHaveAttribute('data-gait','walk');
        const frame = await figure.getAttribute('data-frame');
        await expect.poll(() => figure.getAttribute('data-frame')).not.toBe(frame);
        await info.attach('model-review-preview', {body:await staffDialog.screenshot(),contentType:'image/png'});
    }
    const remove = staffDialog.getByRole('button', { name: `Remove ${owner}'s world model` });
    await expect(remove).toBeDisabled();
    await staffDialog.getByLabel('Reason for removal').fill('The outfit breaks the content rules.');
    await remove.click();
    await expect(staffDialog.getByRole('status')).toHaveText('Unable to confirm removal.');
    await remove.click();
    await expect(staffDialog.getByRole('status')).toHaveText('Removed. File cleanup is pending.');
    await expect(staffDialog.locator('.sector-model-figure')).toHaveCount(0);
    expect(removals).toHaveLength(2);
    expect(removals[0]).toMatchObject({ slug: owner, assetId, expectedVersion: version,
        reason: 'The outfit breaks the content rules.' });
    expect(removals[0].idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
    expect(removals[1]).toEqual(removals[0]);
    await info.attach('model-removal-confirmation', { body: await staffDialog.screenshot(), contentType: 'image/png' });
});

test('staff can recover world model activity and distinguish unreported worker time from zero cost', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/admin/moderation', route => route.fulfill({ json: {} }));
    await page.route('**/api/report', route => route.fulfill({ json: { reports: [] } }));
    let requests = 0;
    const empty = { admitted: 0, ready: 0, failed: 0, cancelled: 0 };
    await page.route('**/api/admin/avatar-model/operations', route => {
        requests++;
        if (requests === 1) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: {
            windowDays: 30, creationConfigured: true,
            paths: { A: { ...empty, admitted: 3, ready: 2 }, B: empty, unknown: empty },
            queue: { dispatch: 1, publication: 0, oldestSeconds: 5410 },
            retries: { 'expired-style': 1, 'worker-failure': 0, unknown: 0 },
            failures: {},
            billing: { settledReady: 2, averageReadyMicros: 0, timedJobs: 0, workerMilliseconds: null },
            versions: [{ pipeline: 'pipeline-fixture', kit: 'f'.repeat(64), count: 3 }],
        } });
    });
    await page.goto('/e2e/fixtures/sector-hud.html?staff-model-report');
    const panel = page.getByRole('region', { name: 'World model activity' });
    const load = panel.getByRole('button', { name: 'Load world model activity' });
    await expect(load).toBeVisible();
    expect(requests).toBe(0);
    await load.click();
    await expect(panel.getByRole('alert')).toHaveText('Could not load world model activity. Try again.');
    await load.click();
    await expect(panel.getByRole('table', { name: 'Jobs admitted in the last 30 days' })).toBeVisible();
    await expect(panel.getByText('Oldest queued submission · 1h 30m')).toBeVisible();
    await expect(panel.getByText('Average cost per ready model · $0.00 (2 fully settled)')).toBeVisible();
    await expect(panel.getByText('Recorded Modal worker time · Unavailable (0 jobs with duration)')).toBeVisible();
    await panel.getByText('Retries, failures and versions').click();
    await expect(panel.getByText('Expired style · 1')).toBeVisible();
    await expect(panel.getByText(/pipeline-fixture/)).toBeVisible();
    expect(await panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await panel.screenshot({ path: info.outputPath('world-model-activity.png') });
});

test('optional map notices reopen for new content, sector changes and visible re-entry', async ({ page }) => {
    await page.goto('/e2e/fixtures/map-notification.html');
    const collapse = () => page.getByRole('button', { name: 'Collapse field lesson notice' }).click();
    const expand = page.getByRole('button', { name: 'Expand field lesson notice' });
    await collapse(); await expect(expand).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(expand).toBeVisible();
    await page.getByRole('button', { name: 'New lesson' }).click();
    await expect(page.getByRole('button', { name: 'Study lesson 2 in sector 14' })).toBeVisible();
    await collapse(); await page.getByRole('button', { name: 'Change sector' }).click();
    await expect(page.getByRole('button', { name: 'Study lesson 2 in sector 15' })).toBeVisible();
    await page.getByRole('button', { name: 'Change sector' }).click();
    await expect(page.getByRole('button', { name: 'Study lesson 2 in sector 14' })).toBeVisible();
    await collapse(); await page.getByRole('button', { name: 'Toggle notice presence' }).click();
    await expect(expand).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle notice presence' }).click();
    await expect(page.getByRole('button', { name: 'Study lesson 2 in sector 14' })).toBeVisible();
});

async function boot(page: Page, count = 8, configure?: () => Promise<void>, sector = 22, now = Date.now()) {
    const save = uiAuditSave();
    save.currentSector = sector;
    // Wanderers are shared world state rolled per 6h window. When the window puts a
    // hunter in this sector, its Fight/Flee encounter covers the HUD under test
    // (2026-10-08 12:00-18:00 UTC rolled one into sector 22). Its own anti-farm
    // cooldown is the supported way to keep it off the road.
    save.character = { ...save.character, wandererCooldowns: quietRoadCooldowns([sector], now) };
    await installUiAuditRuntime(page, save);
    await page.route('**/api/img?**', route => {
        const id = new URL(route.request().url()).searchParams.get('id');
        return id?.startsWith('avatar:')
            ? route.fulfill({ contentType: 'image/webp', path: 'public/portraits/corvo-latch.webp' })
            : route.fallback();
    });
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', JSON.stringify([10,20,30,40,45])));
    await page.route('**/api/player/heartbeat', route => route.fulfill({ json: {
        ok: true, sector, sectorMates: Array.from({length: count}, (_, i) => ({
            name: `Shinobi${String(i + 1).padStart(3, '0')}`, level: 40 + i, currentSector: sector,
            village: 'Ashen Leaf Village', character: {avatarImage:i%2?'/portraits/deni-cros.webp':'/portraits/corvo-latch.webp'}, tile: 38 + i % 50,
            inBattle: i === 1, travelingUntil: i === 2 ? Date.now() + 60000 : 0,
        })),
    }}));
    await configure?.();
    await page.goto('/#/worldMap');
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap', {timeout: 60_000});
    const returnButton = page.getByRole('button', {name: `Return to Sector ${sector}`, exact: false});
    await expect.poll(async () => await returnButton.isVisible() || await page.locator('.sector-image-map').isVisible(), {timeout: 60_000}).toBe(true);
    if (await returnButton.isVisible()) await returnButton.click();
    await expect(page.locator('.sector-image-map')).toBeVisible({timeout: 60_000});
}

// A healthy full heartbeat legitimately restores a current roster. Keep those
// snapshots out of unavailable-state assertions, as the empty-roster test does.
// Beats are serialized through response processing, so the first held beat also
// flushes earlier full snapshots. Keep this override through explicit recovery.
async function holdHeartbeatRosters(page: Page) {
    let heldBeats = 0;
    await page.route('**/api/player/heartbeat', route => {
        heldBeats++;
        return route.fulfill({json:{ok:true,sector:22}});
    });
    await expect.poll(() => heldBeats).toBeGreaterThan(0);
    return async () => {
        const previous = heldBeats;
        await expect.poll(() => heldBeats).toBeGreaterThan(previous);
    };
}

for (const [width,height] of [[360,560],[412,800],[390,664]]) test(`mobile scrolls below map for details at ${width}x${height}`, async ({page}, testInfo) => {
    await page.setViewportSize({width,height});
    await boot(page,100,async()=>{await chatServer(page);});
    await expect(page.locator('.sector-hud-scroll-cue')).toBeVisible();
    const initialWidth = (await page.locator('.sector-image-map').boundingBox())!.width;
    expect(initialWidth).toBeGreaterThan(width - 40);
    const original = await page.locator('.sector-player-tile').getAttribute('aria-label');
    await page.locator('.sector-nearby-heading').evaluate(element => window.scrollTo(0, scrollY + element.getBoundingClientRect().top - 80));
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    await expect(page.getByRole('button',{name:'Attack Shinobi001',exact:true})).toBeInViewport();
    await page.locator('.sector-nearby-scroll').evaluate(element=>{element.scrollTop=element.scrollHeight;});
    const last = page.getByRole('button',{name:'Attack Shinobi100',exact:true});
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    const nav = (await page.locator('.mobile-bottom-nav').boundingBox())!;
    expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThan(nav.y);
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original!);
    await page.screenshot({path:testInfo.outputPath(`scroll-roster-${width}x${height}.png`)});
    await page.getByRole('button',{name:'Sector info',exact:true}).click();
    await expect(page.locator('.sector-hud-inline-info')).toBeVisible();
    await expect(page.getByRole('dialog',{name:'Sector Info',exact:true})).toHaveCount(0);
    await page.locator('.sector-hud-inline-info').scrollIntoViewIfNeeded();
    expect((await page.locator('.sector-image-map').boundingBox())!.width).toBeCloseTo(initialWidth,0);
    await page.screenshot({path:testInfo.outputPath(`scroll-info-${width}x${height}.png`)});
    await page.getByRole('button',{name:'Close Sector Info'}).click();
    await openChat(page);
    await expect(page.locator('.sector-chat')).toHaveAttribute('data-layout','inline');
    await expect(page.getByRole('dialog',{name:'Sector chat',exact:true})).toHaveCount(0);
    await page.getByRole('textbox',{name:/Message everyone in/}).scrollIntoViewIfNeeded();
    await expect(page.getByRole('textbox',{name:/Message everyone in/})).toBeInViewport();
});

test('lightweight phones walk through intermediate positions', async ({page})=>{
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.setViewportSize({width:360,height:560});
    await page.goto('/e2e/fixtures/sector-hud.html?motion');
    await page.evaluate(()=>document.documentElement.classList.add('lite-fx'));
    const self=page.locator('.sector-avatar-overlay .sector-avatar-figure'), peer=page.locator('.sector-peer');
    await expect(peer).toBeVisible();
    await expect(self).not.toHaveClass(/is-walking/);
    await expect(peer).not.toHaveClass(/is-walking/);
    const start = await Promise.all([self.boundingBox(),peer.boundingBox()]);
    await page.evaluate(()=>window.sectorFixture.configure({tile:82,peerTile:82}));
    await expect(self).toHaveClass(/is-walking/);
    await expect(peer).toHaveClass(/is-walking/);
    const samples=await page.evaluate(async()=>{
        const nodes=[document.querySelector('.sector-avatar-overlay .sector-avatar-figure')!,document.querySelector('.sector-peer')!];
        const result:string[][]=[];
        for(let i=0;i<8;i++){await new Promise(requestAnimationFrame);result.push(nodes.map(node=>getComputedStyle(node).transform));}
        return result;
    });
    await expect(self).not.toHaveClass(/is-walking/);
    await expect(peer).not.toHaveClass(/is-walking/);
    const end=await Promise.all([self.boundingBox(),peer.boundingBox()]);
    for(let i=0;i<2;i++){
        expect(new Set(samples.map(row=>row[i])).size).toBeGreaterThan(1);
        expect(end[i]!.x).toBeGreaterThan(start[i]!.x+20);
    }
    await expect(page.locator('.sector-avatar-dust')).toHaveCount(0);
});

async function expectUncoveredControl(page: Page, control: ReturnType<Page['locator']>) {
    await control.evaluate(element => element.scrollIntoView({block:'center', inline:'nearest'}));
    await expect(control).toBeInViewport();
    const result = await control.evaluate(element => {
        const r = element.getBoundingClientRect();
        const top = document.querySelector('.mobile-top-hud')?.getBoundingClientRect().bottom ?? 0;
        const nav = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect();
        const bottom = nav?.height ? nav.top : innerHeight;
        return {covered: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') !== element,
            horizontal: r.left >= 0 && r.right <= innerWidth, vertical: r.top >= top && r.bottom <= bottom};
    });
    expect(result).toEqual({covered:false, horizontal:true, vertical:true});
}

test('touch scrolling past the last nearby player continues down to chat',async({page},info)=>{
    test.skip(info.project.name!=='chromium-touch');
    await page.setViewportSize({width:568,height:320});
    await boot(page,100,async()=>{await chatServer(page);});
    await expect(page.locator('.sector-player-row')).toHaveCount(100);
    const roster=page.locator('.sector-nearby-scroll');
    await roster.evaluate(element=>element.scrollIntoView({block:'center'}));
    await roster.evaluate(element=>{element.scrollTop=element.scrollHeight;});
    const before=await page.evaluate(()=>scrollY);
    const original=await page.locator('.sector-player-tile').getAttribute('aria-label');
    const cdp=await page.context().newCDPSession(page);
    const r=(await roster.boundingBox())!;
    const point={x:r.x+r.width/2,y:Math.min(240,r.y+r.height-24)};
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    for(let i=1;i<=6;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y-i*20}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(before);
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original!);
    await expectUncoveredControl(page,page.locator('.sector-chat-toggle'));
});

test('mobile rotation preserves the Info surface, chat draft and current tile', async ({page},info) => {
    await page.setViewportSize({width:390,height:664});
    await boot(page,8,async()=>{await chatServer(page);});
    const original = await page.locator('.sector-player-tile').getAttribute('aria-label');
    await page.getByRole('button',{name:'Sector info',exact:true}).click();
    await expect(page.locator('.sector-hud-inline-info')).toBeVisible();
    await page.setViewportSize({width:844,height:390});
    await expect(page.locator('.sector-hud-inline-info')).toBeVisible();
    await expectUncoveredControl(page,page.getByRole('button',{name:'Close Sector Info'}));
    await page.setViewportSize({width:1366,height:768});
    const dialog = page.getByRole('dialog',{name:'Sector Info',exact:true});
    await expect(dialog).toBeVisible();
    await expect(page.locator('.sector-hud-inline-info')).toHaveCount(0);
    await expectUncoveredControl(page,page.getByRole('button',{name:'Close Sector Info'}));
    await page.setViewportSize({width:360,height:560});
    await expect(page.locator('.sector-hud-inline-info')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button',{name:'Close Sector Info'}).click();
    await openChat(page);
    const box = page.getByRole('textbox',{name:/Message everyone in/});
    await box.fill('Keep this draft while rotating.');
    await page.setViewportSize({width:844,height:390});
    await openChat(page);
    await expect(box).toHaveValue('Keep this draft while rotating.');
    await page.setViewportSize({width:390,height:664});
    await openChat(page);
    await expect(box).toHaveValue('Keep this draft while rotating.');
    await expectUncoveredControl(page,page.getByRole('button',{name:'Send message'}));
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original!);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('rotated-chat.png')});
});

for (const [width,height] of [[360,560],[412,800],[390,664],[844,390],[568,320]]) test(`Lavafront information and actions stay unclipped at ${width}x${height}`,async({page},info)=>{
    await page.setViewportSize({width,height});
    await page.goto('/e2e/fixtures/sector-hud.html');
    await expect(page.locator('.sector-hud')).toBeVisible();
    await page.evaluate(()=>window.sectorFixture.configure({sector:99}));
    await expect(page.locator('.sector-hud-heading')).toContainText('The Lavafront Gate');
    await page.getByRole('button',{name:'Sector info · Claim ready'}).click();
    await expect(page.locator('.sector-hud-inline-info')).toBeVisible();
    for (const control of await page.locator('.sector-hud button').all()) await expectUncoveredControl(page,control);
    expect(await page.locator('.sector-hud').evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
    await page.getByRole('button',{name:'Claim 288 ryo'}).click();
    await page.getByRole('button',{name:'Attack garrison'}).click();
    await page.getByRole('button',{name:'Raid controlled sector'}).click();
    expect(await page.evaluate(()=>window.sectorFixture.events)).toEqual(['claim','garrison','raid-sector']);
    await page.screenshot({path:info.outputPath(`lavafront-${width}x${height}.png`)});
});

test('capture sector baseline', async ({page}) => {
    test.skip(process.env.SECTOR_HUD_BASELINE !== '1');
    for (const [width, height] of [[1366,768],[390,844]]) {
        await page.setViewportSize({width, height});
        await boot(page);
        await expect(page.getByText('Shinobi001', {exact: true}).first()).toBeVisible();
        await page.screenshot({path: `${evidence}/before-${width}x${height}.png`, fullPage: true});
    }
});

for (const [width, height] of [[320,568],[360,800],[390,844],[430,932],[667,375],[844,390],[768,800],[768,1024],[1366,768],[1920,1080]]) {
    test(`HUD fits ${width}x${height}`, async ({page}) => {
        await page.setViewportSize({width, height});
        await boot(page, 25);
        const compact = width < 980;
        if (compact) await page.locator('.sector-hud').scrollIntoViewIfNeeded();
        const trigger = infoTrigger(page);
        await expect(trigger).toBeVisible();
        await expect(page.getByRole('button',{name:/Players Here|^Actions$|^Recover$|^Leave$/})).toHaveCount(0);
        await expect(page.getByRole('list',{name:'Sector players'})).toBeVisible();
        for (const control of await page.locator('.sector-hud-controls > button').all()) {
            await expect(control).toBeVisible();
            expect(await control.evaluate(element => {
                const r = element.getBoundingClientRect();
                return document.elementFromPoint(r.right - 5, r.bottom - 5)?.closest('button') === element;
            })).toBe(true);
        }
        if (width === 320) {
            await page.getByRole('button', {name: 'Review World Map tip'}).click();
            await expect(page.getByRole('dialog', {name: 'World Map tip', exact: true})).toBeVisible();
            await page.keyboard.press('Escape');
        }
        await page.locator('.sector-image-map img').evaluateAll(images=>Promise.all(images.map(image=>(image as HTMLImageElement).decode().catch(()=>{}))));
        const closedMap = await page.locator('.sector-image-map').boundingBox();
        const closedHud = await page.locator('.sector-hud').boundingBox();
        await expect(page.locator('.mobile-bottom-nav')).toHaveCount(compact ? 1 : 0);
        if (!compact) {
            const gap = height - (closedHud!.y + closedHud!.height);
            expect(gap).toBeGreaterThanOrEqual(-1);
            expect(gap).toBeLessThanOrEqual(14);
            await expect(page.getByRole('list', {name: 'Sector players'})).toBeVisible();
        }
        await expect(page.locator('.sector-hud-art')).toHaveCount(0);
        if (width === 1366) await expect(page.locator('.sector-stage-routes')).toContainText('Moonstone Rise');
        await page.screenshot({path: `${evidence}/after-${width}x${height}-closed.png`});
        await trigger.click();
        const panel = sectorInfo(page);
        await expect(panel).toBeVisible();
        await expect(page.locator('.sector-player-row')).toHaveCount(25);
        const bounds = await panel.boundingBox();
        expect(bounds!.y).toBeGreaterThanOrEqual(0);
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        if (!compact) expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height);
        const controls = await page.locator('.sector-hud-controls button, .sector-hud-panel-heading button, .sector-roster-action').evaluateAll(elements =>
            elements.map(element => { const r = element.getBoundingClientRect(); return [r.width, r.height]; }));
        for (const [w,h] of controls) { expect(w).toBeGreaterThanOrEqual(44); expect(h).toBeGreaterThanOrEqual(44); }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const stage = await page.locator('.sector-image-map').boundingBox();
        expect(stage!.width).toBeCloseTo(closedMap!.width, 0);
        const hud = await page.locator('.sector-hud').boundingBox();
        if (!compact) expect(stage!.y + stage!.height).toBeLessThanOrEqual(height);
        if (width >= 980 || (width >= 560 && height <= 450)) {
            expect(hud!.x).toBeGreaterThanOrEqual(stage!.x + stage!.width);
            if (width >= 980 && await page.locator('.continuous-world-map').count()) {
                const panel = await page.locator('.sector-stage-panel').boundingBox();
                expect(stage!.x - panel!.x).toBeLessThanOrEqual(16);
                expect(hud!.x - stage!.x - stage!.width).toBeLessThanOrEqual(20);
            }
            if (height <= 450) expect(stage!.width).toBeGreaterThanOrEqual(height - 150);
        }
        else {
            expect(hud!.y).toBeGreaterThanOrEqual(stage!.y + stage!.height);
            expect(hud!.y - (stage!.y + stage!.height)).toBeLessThanOrEqual(2);
            expect(bounds!.y).toBeGreaterThan(hud!.y);
            expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(height);
        }
        await page.screenshot({path: `${evidence}/after-${width}x${height}-info.png`});
    });
}

test('nearby roster uses explicit actions and the shared current-roster gate', async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await boot(page,25);
    const preview = page.getByRole('list', {name:'Sector players'});
    await expect(preview).toBeVisible();
    const original = await page.locator('.sector-player-tile').getAttribute('aria-label');
    let attacks = 0;
    await page.route('**/api/player/attack',route=>{attacks++;return route.fulfill({status:409,json:{error:'Fixture: preview refusal.'}});});
    await preview.getByText('Shinobi001', {exact:true}).click();
    expect(attacks).toBe(0);
    const attack = preview.getByRole('button', {name:'Attack Shinobi001',exact:true});
    await attack.focus();
    await page.keyboard.press('d');
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original!);
    const nextRosterlessBeat = await holdHeartbeatRosters(page);
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.markSectorRosterUnavailable(22);});
    await nextRosterlessBeat();
    await expect(attack).toBeDisabled();
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.pushLiveSectorPlayers(store.getLiveSectorPlayers(),22);});
    await expect(attack).toBeEnabled();
    await attack.click();
    await expect.poll(()=>attacks).toBe(1);
    await expect(page.getByText('Fixture: preview refusal.', {exact:true})).toBeVisible();
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original!);
});

test('dismissal consumes the gesture, isolates shortcuts and keeps the canvas mounted', async ({page}) => {
    await page.setViewportSize({width: 1366, height: 768});
    await boot(page);
    // The info panel opens to the left of the HUD and overlaps the map. Its height follows
    // how its text wraps, which differs by platform fonts: it was 281px here, so the click
    // below (324px down) reached the map, but CI's taller panel covered it and swallowed
    // the click. Pin the height so the click point never depends on font metrics.
    await page.addStyleTag({content: '.sector-hud-panel{height:240px!important;min-height:0!important;max-height:240px!important}'});
    const trigger = infoTrigger(page);
    await expect(trigger).toBeVisible();
    const world = page.locator('.continuous-world-map');
    await expect(world).toHaveAttribute('aria-busy', 'false');
    const canvas = world.locator(':scope > canvas');
    const map = await canvas.elementHandle();
    const tile = page.locator('.sector-player-tile');
    const original = await tile.getAttribute('aria-label');
    await trigger.click();
    await page.keyboard.press('d');
    await page.keyboard.press('e');
    await expect(tile).toHaveAttribute('aria-label', original!);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(sectorInfo(page)).toHaveCount(0);
    await trigger.click();
    // The camera follows the avatar. Pointer destinations belong to the canvas;
    // semantic tile buttons remain available to keyboard/assistive navigation.
    const bounds = await canvas.boundingBox();
    const east = {x: bounds!.width * 7 / 12, y: bounds!.height / 2};
    await canvas.click({position:east});
    await expect(sectorInfo(page)).toHaveCount(0);
    await expect(tile).toHaveAttribute('aria-label', original!);
    await canvas.click({position:east});
    await expect(tile).toHaveAttribute('aria-label', 'Current tile row 7 column 8');
    await expect(page.locator('.continuous-world-self')).not.toHaveClass(/is-walking/);
    const authorityCaughtUp = async () => {
        await expect.poll(async () => {
            const current = await tile.boundingBox(), viewport = await canvas.boundingBox();
            return Math.hypot(current!.x + current!.width / 2 - viewport!.x - viewport!.width / 2,
                current!.y + current!.height / 2 - viewport!.y - viewport!.height / 2);
        }).toBeLessThan(1);
    };
    // Continuous controls require a held direction, rather than a one-frame tap.
    const holdUntilMoved = async (key: string) => {
        const before = await tile.getAttribute('aria-label');
        await page.keyboard.down(key);
        try { await expect(tile).not.toHaveAttribute('aria-label', before!); }
        finally { await page.keyboard.up(key); }
        await expect(page.locator('.continuous-world-self')).not.toHaveClass(/is-walking/);
        await authorityCaughtUp();
    };
    const beforeNorth = Number(await canvas.getAttribute('data-world-y'));
    await holdUntilMoved('w');
    expect(Number(await canvas.getAttribute('data-world-y'))).toBeLessThan(beforeNorth);
    // Android can forward an unhandled controller D-pad press as an arrow
    // key. It should move the sector avatar when the world owns input, while
    // leaving arrow keys alone when a native control owns focus.
    await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const beforeWest = Number(await canvas.getAttribute('data-world-x'));
    await holdUntilMoved('ArrowLeft');
    expect(Number(await canvas.getAttribute('data-world-x'))).toBeLessThan(beforeWest);
    const settled = await tile.getAttribute('aria-label');
    const info = infoTrigger(page);
    await info.focus();
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(350);
    await page.keyboard.up('ArrowRight');
    await expect(tile).toHaveAttribute('aria-label', settled!);
    for (let i=0; i<10; i++) { await trigger.click(); await page.getByRole('button',{name:'Close Sector Info'}).click(); }
    expect(await map!.evaluate(element => element.isConnected)).toBe(true);
});

test('empty and unknown presence are distinct', async ({page}) => {
    await boot(page, 0);
    const heading = page.locator('.sector-nearby-heading');
    await expect(page.getByText('No other players are here.', {exact:false})).toBeVisible();
    await expect(heading).toContainText('0 in sector');
    await page.screenshot({path:`${evidence}/empty.png`});
    // Every fixture heartbeat carries a full snapshot, and a snapshot rightly
    // makes the roster current again. Hold the beats roster-less while the
    // unknown state is checked. Beats run one at a time, so once a held beat
    // arrives, every earlier snapshot has already been applied.
    let heldBeats = 0;
    const holdRoster = (route: Route) => { heldBeats++; return route.fulfill({json:{ok:true,sector:22}}); };
    await page.route('**/api/player/heartbeat', holdRoster);
    await expect.poll(() => heldBeats).toBeGreaterThan(0);
    await page.evaluate(async () => {
        const store = await import('/src/lib/presence-store.ts');
        store.markSectorRosterUnavailable(22);
    });
    await expect(page.getByText('Reconnecting.', {exact:false})).toBeVisible();
    await expect(heading).not.toContainText('in sector');
    // The next full snapshot shows the empty roster and its count again.
    await page.unroute('**/api/player/heartbeat', holdRoster);
    await expect(heading).toContainText('0 in sector');
    await expect(page.getByText('No other players are here.', {exact:false})).toBeVisible();

    // The sidebar carries the exits when the map has no room for a list below it.
    const exits = page.getByRole('region', { name: 'Sector exits', exact: true });
    for (const width of [1366, 390, 1366]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
        const expected = width === 390 ? '.sector-nearby-conditions .sector-routes' : '.sector-stage-routes';
        await expect(page.locator(expected)).toBeVisible();
        await expect(exits).toHaveCount(1);
        await expect(exits).toContainText('Moonstone Rise');
    }
});

test('stable rows, scrolling, status updates and target departure', async ({page}) => {
    await boot(page,100);
    await expect(page.locator('.sector-player-row')).toHaveCount(100);
    // This case drives presence directly; later fixture heartbeats must not
    // replace its status delta with the original boot snapshot.
    await page.route('**/api/player/heartbeat', route => route.fulfill({json:{ok:true,sector:22}}));
    const lastAction=page.locator('.sector-player-row').last().getByRole('button');
    await lastAction.focus();
    await expect(lastAction).toBeInViewport();
    const scrolling = page.locator('.sector-nearby-scroll');
    await scrolling.evaluate(element => {element.scrollTop=400;});
    const before = await scrolling.evaluate(element => element.scrollTop);
    await page.evaluate(async () => {
        const store = await import('/src/lib/presence-store.ts');
        const rows=store.getLiveSectorRoster();
        store.pushLiveSectorPlayers(rows.map(p => ({...p,inBattle:p.name==='Shinobi040'})).reverse(),22);
    });
    expect(await scrolling.evaluate(element=>element.scrollTop)).toBe(before);
    await expect(page.locator('[data-player-key=shinobi040]')).toContainText('Fighting');
    await expect(page.getByRole('button',{name:'Spectate Shinobi040'})).toBeEnabled();
    await expect(page.locator('.sector-player-row').first()).toHaveAttribute('data-player-key','shinobi001');
    await scrolling.evaluate(element => {element.scrollTop=0;});
    const target = page.getByRole('button',{name:'Attack Shinobi001',exact:true});
    let attacks=0;
    await page.route('**/api/player/attack',route=>{attacks++;return route.fulfill({status:409,json:{error:'Fixture refusal'}});});
    const r=await target.boundingBox();
    await page.mouse.move(r!.x+r!.width/2,r!.y+r!.height/2);
    await page.mouse.down();
    await page.evaluate(async()=>{ const store=await import('/src/lib/presence-store.ts'); store.removeLiveSectorPlayers(['Shinobi001']); });
    await page.mouse.up();
    expect(attacks).toBe(0);
});

test('a failed roster update is read only and recovery does not reopen a closed panel',async({page})=>{
    await boot(page,1);
    // Hold this failed roster state until the test explicitly restores it.
    // A periodic heartbeat would otherwise replace it before the UI assertion.
    await page.route('**/api/player/heartbeat', route => route.fulfill({json:{ok:true,sector:22}}));
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.markSectorRosterUnavailable(22);});
    await expect(page.getByRole('button',{name:'Attack Shinobi001'})).toBeDisabled();
    await expect(page.getByText('Waiting for a current sector roster.')).toBeVisible();
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.pushLiveSectorPlayers(store.getLiveSectorPlayers(),22);});
    await expect(infoTrigger(page)).toHaveAttribute('aria-expanded','false');
    await expect(page.getByRole('button',{name:'Attack Shinobi001'})).toBeEnabled();
});

test('pending action is exclusive and rejection leaves the sector usable',async({page})=>{
    await boot(page);
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    let attacks=0;
    await page.route('**/api/player/attack',async route=>{attacks++;await gate;await route.fulfill({status:409,json:{error:'Fixture: target moved sectors.'}});});
    await page.getByRole('button',{name:'Attack Shinobi001',exact:true}).click();
    await expect(page.getByRole('button',{name:'Attack Shinobi001',exact:true})).toHaveText('Starting…');
    await expect(page.getByRole('button',{name:'Attack Shinobi004',exact:true})).toBeDisabled();
    await page.screenshot({path:`${evidence}/pending.png`});
    release();
    await expect(page.getByText('Fixture: target moved sectors.',{exact:true})).toBeVisible();
    expect(attacks).toBe(1);
    await expect(page.locator('.sector-image-map')).toBeVisible();
});

const cardWar=(page:Page)=>page.route('**/api/sector/merc-roam',route=>route.fulfill({json:{mercs:[],contest:{
    id:'fixture-card-war',sector:22,winCondition:'card',attackerVillage:'Stormveil Village',
    defenderVillage:'Ashen Leaf Village',endsAt:Date.now()+3_600_000,garrisonReady:true,
}}}));

// Owner ruling 2026-10-08: attacking an enemy in a Card war is a card duel with
// THAT player (the server's `engage`), not a seat at the war's table.
test('real sector contest attack is a card duel with that player, retaining the war context',async({page})=>{
    let normalAttacks=0;
    const engages:Array<Record<string,unknown>>=[];
    await boot(page,1,async()=>{
        await cardWar(page);
        await page.route('**/api/player/attack',route=>{normalAttacks++;return route.fulfill({status:409,json:{error:'Wrong route'}});});
        await page.route('**/api/village/sector-card',route=>{
            const body=route.request().postDataJSON() as Record<string,unknown>;
            if(body.action!=='engage')return route.fallback();
            engages.push(body);
            return route.fulfill({json:{engageId:'0123456789abcdef01234567',session:{status:'awaiting-target',viewerSide:'p1',opponent:'Shinobi001',initiator:'AuditNinja'}}});
        });
    });
    await expect(page.getByRole('button',{name:'Contested · Card Battle'})).toBeVisible();
    await page.screenshot({path:`${evidence}/contest.png`});
    const attack = page.getByRole('button',{name:'Attack Shinobi001'});
    await expect(attack).toHaveAttribute('title', 'Card battle');
    await attack.click();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen','sectorCard');
    expect(normalAttacks).toBe(0);
    expect(engages).toEqual([{action:'engage',playerName:'AuditNinja',sectorWarId:'fixture-card-war',target:'Shinobi001'}]);
    expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('sectorWarCard.v1')!))).toEqual({sectorWarId:'fixture-card-war',engageId:'0123456789abcdef01234567'});
});

test('a refused card duel says why on that player\'s row and leaves the sector usable',async({page})=>{
    await boot(page,1,async()=>{
        await cardWar(page);
        await page.route('**/api/village/sector-card',route=>route.fulfill({status:409,json:{error:'That shinobi just lost a battle and is recovering. You can challenge them in 2 min.'}}));
    });
    const attack = page.getByRole('button',{name:'Attack Shinobi001'});
    await expect(attack).toHaveAttribute('title', 'Card battle');
    await attack.click();
    await expect(page.getByText('That shinobi just lost a battle and is recovering. You can challenge them in 2 min.',{exact:true})).toBeVisible();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen','worldMap');
    await expect(page.locator('.sector-image-map')).toBeVisible();
    expect(await page.evaluate(()=>sessionStorage.getItem('sectorWarCard.v1'))).toBeNull();
});

test('sleepers retain the existing confirmation and Strike Down endpoint',async({page})=>{
    let strikes=0;
    await boot(page,0,async()=>{
        await page.route('**/api/player/roster',route=>route.fulfill({json:{players:[{
            name:'SleepingNinja',level:50,village:'Ashen Leaf Village',currentSector:22,sleeping:true,
            character:{...uiAuditSave().character,name:'SleepingNinja'},
        }]}}));
        await page.route('**/api/player/sleeper-kill',route=>{strikes++;return route.fulfill({status:409,json:{error:'Fixture: sleeper has moved.'}});});
    });
    await page.getByRole('button',{name:'Strike Down SleepingNinja'}).click();
    expect(strikes).toBe(0);
    await expect(page.getByRole('button',{name:'Strike',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Strike',exact:true}).click();
    await expect(page.getByText('Fixture: sleeper has moved.',{exact:true})).toBeVisible();
    expect(strikes).toBe(1);
});

test('sector info, hunt and depleted exploration preserve their callbacks',async({page})=>{
    await page.goto('/e2e/fixtures/sector-hud.html');
    await page.getByRole('button',{name:'Explore',exact:true}).click();
    await page.getByRole('button',{name:'Track Trail Beast'}).click();
    await page.getByRole('button',{name:'Contested · Card Battle'}).click();
    await page.getByRole('button',{name:'Sector info · Claim ready'}).click();
    await expect(page.getByText('River Guard',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Claim 288 ryo'}).click();
    await page.getByRole('button',{name:'Attack garrison'}).click();
    await page.getByRole('button',{name:'Raid controlled sector'}).click();
    await page.screenshot({path:`${evidence}/details-fixture.png`});
    await page.getByRole('button',{name:'Close Sector Info'}).click();
    await page.evaluate(()=>window.sectorFixture.configure({depleted:true}));
    await page.getByRole('button',{name:'Find richer ground'}).click();
    expect(await page.evaluate(()=>window.sectorFixture.events)).toEqual(['explore','hunt','contest','claim','garrison','raid-sector','richer']);
});

test('scouting, blocked actions, image recovery, fullscreen and authoritative completion',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/e2e/fixtures/sector-hud.html');
    await expect(page.getByRole('button',{name:'Explore',exact:true})).toBeVisible();
    await page.evaluate(()=>window.sectorFixture.configure({present:false,contest:false,hunt:false}));
    await expect(page.getByRole('button',{name:'Explore',exact:true})).toBeDisabled();
    await expect(page.locator('.sector-player-row')).toHaveCount(0);
    await page.screenshot({path:`${evidence}/scouting-fixture.png`});
    await page.evaluate(()=>window.sectorFixture.configure({present:true,blocked:true,broken:true}));
    await expect(page.locator('.sector-player-row').first().locator('button')).toBeDisabled();
    await expect(page.locator('.sector-roster-portrait img')).toHaveCount(0);
    await expect(page.locator('.sector-roster-portrait').first()).toHaveText('A ');
    await page.screenshot({path:`${evidence}/blocked-broken-image-fixture.png`});
    await page.evaluate(()=>window.sectorFixture.configure({blocked:false,broken:false,pending:true}));
    await expect(page.locator('.sector-roster-portrait img').first()).toBeVisible();
    await page.locator('.sector-player-row').first().locator('button').click();
    await expect(page.locator('.sector-player-row').first().locator('button')).toHaveText('Starting…');
    await page.evaluate(()=>window.sectorFixture.finish());
    await expect.poll(()=>page.evaluate(()=>window.sectorFixture.events)).toEqual([
        'attack:A Very Long Shinobi Name From the Northern Watch','reconciled:A Very Long Shinobi Name From the Northern Watch']);
    await infoTrigger(page).click();
    await page.evaluate(()=>window.sectorFixture.configure({sector:23}));
    await expect(sectorInfo(page)).toHaveCount(0);
    await infoTrigger(page).click();
    await page.evaluate(()=>window.sectorFixture.configure({suspended:true}));
    await expect(page.locator('.sector-hud')).toHaveCount(0);
    await page.evaluate(()=>window.sectorFixture.configure({suspended:false}));
    await expect(infoTrigger(page)).toHaveAttribute('aria-expanded','false');
});

test('bright terrain, enlarged text and keyboard navigation',async({page})=>{
    await page.setViewportSize({width:360,height:800});
    await boot(page,1,undefined,28);
    await page.evaluate(()=>{document.documentElement.style.fontSize='20px';});
    await infoTrigger(page).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button',{name:'Close Sector Info'})).toBeFocused();
    await page.screenshot({path:`${evidence}/snow-enlarged-text.png`});
    await page.keyboard.press('Escape');
    await expect(infoTrigger(page)).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('HUD accessibility',async({page})=>{
    await boot(page);
    expect((await new AxeBuilder({page}).include('.sector-hud').analyze()).violations).toEqual([]);
    await infoTrigger(page).click();
    const results=await new AxeBuilder({page}).include('.sector-hud').analyze();
    expect(results.violations).toEqual([]);
});

// Use the same world time in source fixtures and built previews. The
// development-only hour override is intentionally absent in a release build.
async function setWorldHour(page: Page, hour: number) {
    const stamp = Math.floor(Date.now() / WORLD_DAY_MS) * WORLD_DAY_MS + hour * WORLD_HOUR_MS;
    await page.clock.setFixedTime(new Date(stamp));
    return stamp;
}

test('the existing day and night vista leaves HUD text unchanged',async({page})=>{
    await page.setViewportSize({width:1366,height:768});
    const colors=[];
    for(const hour of [12,21]) {
        await setWorldHour(page, hour);
        await page.goto('/e2e/fixtures/sector-hud.html');
        await expect(page.locator('.sector-hud')).toBeVisible();
        await page.evaluate(()=>window.sectorFixture.configure({vista:true,contest:false,hunt:false}));
        await expect(page.locator('.day-night-tint')).toHaveCSS('opacity',hour===12?'0':'0.44');
        colors.push(await page.locator('.sector-hud').evaluate(element=>{
            const style=getComputedStyle(element);return [style.color,style.backgroundColor,style.filter];
        }));
        await infoTrigger(page).click();
        await page.screenshot({path:`${evidence}/vista-${hour===12?'day':'night'}-fixture.png`});
    }
    expect(colors[0]).toEqual(colors[1]);
});

// Every wild sector paints a floor, and the wash used to ride only the retired
// vista branch, so the sector view players actually stand on showed noon at
// every hour of the world's day.
for(const [hour,opacity] of [[12,'0'],[21,'0.44']] as const) {
    test(`the painted sector floor carries the world's ${hour===12?'noon':'night'} sky under the tiles`,async({page})=>{
        const now = await setWorldHour(page, hour);
        await boot(page, 8, undefined, 22, now);
        await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy','false');
        await expect(page.locator('.continuous-world-map > canvas')).toHaveCount(1);
        await expect(page.locator('.sector-image-map .day-night-tint')).toHaveCSS('opacity',opacity);
        // The wash stays above the painted terrain and below actors/landmarks.
        const layers = await page.locator('.continuous-world-map').evaluate(element => {
            const z = (selector: string) => Number(getComputedStyle(element.querySelector(selector)!).zIndex);
            return {terrain:z(':scope > canvas'),sky:z(':scope > .day-night-sky'),actors:z('.continuous-world-chunk')};
        });
        expect(layers.sky).toBeGreaterThan(layers.terrain);
        expect(layers.sky).toBeLessThan(layers.actors);
    });
}

test('ten sector and menu cycles release listeners and renderers',async({page,browserName})=>{
    test.skip(browserName!=='chromium');
    // Pending image loads keep their detached panel and its listeners alive.
    // Compare settled measurements while still exercising rapid open/close cycles.
    const pendingImages = new Set<import('@playwright/test').Request>();
    page.on('request', request => { if (request.resourceType() === 'image') pendingImages.add(request); });
    page.on('requestfinished', request => { pendingImages.delete(request); });
    page.on('requestfailed', request => { pendingImages.delete(request); });
    await page.goto('/e2e/fixtures/sector-hud.html');
    const cdp=await page.context().newCDPSession(page);
    const samples=[];
    for(let i=0;i<11;i++) {
        await page.getByRole('button',{name:'Sector info · Claim ready'}).click();
        await page.getByRole('button',{name:'Close Sector Info'}).click();
        if (i === 1 || i === 10) await expect.poll(() => pendingImages.size).toBe(0);
        // Let frame-scheduled appends, observer callbacks and passive cleanup
        // finish before counting retained resources, rather than pending work.
        await page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
        await cdp.send('HeapProfiler.collectGarbage');
        samples.push({...await cdp.send('Memory.getDOMCounters'),canvas:await page.locator('canvas').count()});
        if(i<10) {
            await page.evaluate(()=>window.sectorFixture.configure({suspended:true}));
            await expect(page.locator('.sector-hud')).toHaveCount(0);
            await page.evaluate(()=>window.sectorFixture.configure({suspended:false}));
        }
    }
    writeFileSync(`${evidence}/resource-cycles.json`,JSON.stringify(samples,null,2));
    expect(samples.at(-1)!.jsEventListeners).toBeLessThanOrEqual(samples[1].jsEventListeners+8);
    expect(samples.at(-1)!.nodes).toBeLessThanOrEqual(samples[1].nodes+100);
    expect(samples.at(-1)!.canvas).toBe(samples[1].canvas);
});

test('nearby roster touch scrolling stays inside its own area',async({page},testInfo)=>{
    test.skip(testInfo.project.name!=='chromium-touch');
    await boot(page,100);
    const panel=page.locator('.sector-nearby-scroll');
    await panel.scrollIntoViewIfNeeded();
    await expect(page.getByRole('list', {name:'Sector players'})).toBeVisible();
    const r=await panel.boundingBox();
    const cdp=await page.context().newCDPSession(page);
    const point={x:r!.x+r!.width*.5,y:r!.y+r!.height-16};
    const pageScroll=await page.evaluate(()=>scrollY);
    const original=await page.locator('.sector-player-tile').getAttribute('aria-label');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    for(let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y-i*20}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>panel.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(()=>scrollY)).toBe(pageScroll);
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original!);
});

test('sector information follows mobile page scrolling without moving the player',async({page},testInfo)=>{
    test.skip(testInfo.project.name!=='chromium-touch');
    await boot(page);
    await page.getByRole('button',{name:'Sector info',exact:true}).tap();
    const info=page.locator('.sector-hud-inline-info');
    await info.scrollIntoViewIfNeeded();
    const original=await page.locator('.sector-player-tile').getAttribute('aria-label');
    const r=await info.boundingBox();
    const cdp=await page.context().newCDPSession(page);
    const point={x:r.x+r.width*.5,y:Math.min(400,r.y+100)};
    const before=await page.evaluate(()=>scrollY);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    for(let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y-i*20}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(before);
    await expect(info).toBeVisible();
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label',original);
});

test('mobile inline information stays expanded when the player returns to the map',async({page},testInfo)=>{
    test.skip(!testInfo.project.use.hasTouch);
    await page.setViewportSize({width:390,height:844});
    await boot(page);
    await infoTrigger(page).tap();
    await page.evaluate(()=>scrollTo(0,0));
    await expect(sectorInfo(page)).toBeVisible();
    await expect(page.getByRole('dialog',{name:'Sector Info',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Close Sector Info'}).tap();
    await expect(sectorInfo(page)).toHaveCount(0);
});


function spectatorBattle() {
    const battleId='sector-spectator-fixture';
    const fighter=(name:string,pos:number)=>({name,pos,hp:500,maxHp:500,chakra:500,maxChakra:500,stamina:500,maxStamina:500,shield:0,statuses:[],character:{name,level:40,village:'Ashen Leaf Village'}});
    const session={battleId,stateRevision:1,p1:fighter('Shinobi002',10),p2:fighter('RivalNinja',30),round:1,activePlayer:'p1',ap:{p1:100,p2:100},actionsThisTurn:0,cooldowns:{p1:{},p2:{}},log:[],status:'active',winner:null,joined:{p1:true,p2:true},createdAt:Date.now()};
    return {battleId,session};
}

test('a spectator recovers the verdict when the stream ends without a final board',async({page})=>{
    const {battleId,session}=spectatorBattle();
    const verdict={...session,stateRevision:2,status:'done',winner:'p2'};
    let finished=false, reads=0, connections=0;
    let settle!:()=>void;
    const finish=new Promise<void>(resolve=>{settle=resolve;});
    await boot(page,8,async()=>{
        await page.route('**/api/game-state*',route=>route.fulfill({json:{
            villageStates:{},arenaActiveFights:[{id:'fixture',battleId,title:'Shinobi002 vs RivalNinja',
                fighters:['Shinobi002','RivalNinja'],mode:'Ranked',startedAt:session.createdAt}],
        }}));
        await page.route('**/api/pvp/session?**',route=>{
            reads++;
            return route.fulfill({json:finished?verdict:session});
        });
        await page.route('**/api/pvp/spectate?**',route=>route.fulfill({json:[]}));
        await page.route('**/api/pvp/chat?**',route=>route.fulfill({json:[]}));
        await page.route('**/api/pvp/stream?**',async route=>{
            connections++;
            await finish;
            // The final position never arrived. The stream only announces the result.
            await route.fulfill({contentType:'text/event-stream',body:'event: end\ndata: {"reason":"session-done"}\n\n'});
        });
    });
    try {
        await page.getByRole('button',{name:'Spectate Shinobi002'}).click();
        await expect(page.getByText("Watching Shinobi002's turn · Round 1",{exact:true})).toBeVisible();
        await expect.poll(()=>connections).toBeGreaterThan(0);
        await expect.poll(()=>reads).toBeGreaterThanOrEqual(2);
    } finally {
        finished=true;
        settle();
    }
    await expect(page.getByText('Spectators receive no rewards.',{exact:true})).toBeVisible({timeout:15_000});
    expect(reads).toBeGreaterThan(2);
});

for (const width of [390,1366]) test(`Spectate opens live fight and chat and returns to sector at ${width}`,async({page})=>{
    await page.setViewportSize({width,height:width===390?844:768});
    const {battleId,session}=spectatorBattle();
    const mutations:string[]=[];
    const chatPosts:{author:string;text:string;role:string}[]=[];
    const chatMessages=[{author:'RivalNinja',text:'Fixture battle chat is live.',ts:Date.now(),role:'fighter'}];
    let rejectChat=true, sessionReads=0, joins=0;
    let parkRead=false, blocked=false;
    let releaseRead!:()=>void;
    const release=new Promise<void>(resolve=>{releaseRead=resolve;});
    await boot(page,25,async()=>{
        // Exercise the existing live-poll fallback deterministically.
        await page.addInitScript(()=>Object.defineProperty(window,'EventSource',{value:undefined,configurable:true}));
        await page.route('**/api/game-state*',route=>{
            if(route.request().method()==='POST') mutations.push('game-state');
            return route.fulfill({json:{villageStates:{},arenaActiveFights:[{id:'fixture',battleId,title:'Shinobi002 vs RivalNinja',fighters:['Shinobi002','RivalNinja'],mode:'Ranked',startedAt:Date.now()}]}});
        });
        await page.route('**/api/pvp/session?**',route=>{
            // Spectating checks the fight once before navigation. The next
            // two reads simulate the battle still reaching this replica.
            sessionReads++;
            if(sessionReads===2 || sessionReads===3) return route.fulfill({status:404,json:{}});
            return route.fulfill({json:session});
        });
        await page.route('**/api/pvp/spectate?**',route=>{
            if(route.request().method()==='POST' && route.request().postDataJSON().action==='join') joins++;
            return route.fulfill({json:[{name:'AuditNinja',joinedAt:Date.now()}]});
        });
        await page.route('**/api/player/account-status',route=>route.fulfill({json:{ok:true,account:{name:'AuditNinja',guest:false,google:false,hasPassword:true,socialLocked:false}}}));
        await page.route('**/api/pvp/chat?**',async route=>{
            if(route.request().method()==='POST') {
                const body=route.request().postDataJSON() as {author:string;text:string;role:string};
                chatPosts.push(body);
                if(rejectChat) return route.fulfill({status:403,json:{error:'Fixture: message refused.'}});
                if(chatPosts.length===2) return route.fulfill({json:[]});
                chatMessages.push({...body,ts:Date.now()});
            } else if(parkRead) {
                parkRead=false;
                blocked=true;
                const oldFeed=[...chatMessages];
                await release;
                return route.fulfill({json:oldFeed,headers:{'X-Fixture-Read':'earlier'}});
            }
            return route.fulfill({json:chatMessages});
        });
        await page.route('**/api/pvp/move',route=>{mutations.push('move');return route.fulfill({json:session});});
        await page.route('**/api/player/attack',route=>{mutations.push('attack');return route.fulfill({status:409,json:{error:'Unexpected attack'}});});
    });
    await page.getByRole('button',{name:'Spectate Shinobi002'}).click();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen','pvpBattle');
    await expect(page.getByRole('button',{name:'Stop watching'})).toBeVisible();
    const showChat=page.getByRole('button',{name:'Show battle chat'});
    const liveChat=page.getByText('Fixture battle chat is live.',{exact:true});
    await expect.poll(async()=>await showChat.isVisible() || await liveChat.isVisible()).toBe(true);
    if(await showChat.isVisible()) await showChat.click();
    await expect(liveChat).toBeVisible();
    const compose=page.getByPlaceholder('Chat as spectator…');
    await expect(compose).toBeEnabled();
    await compose.fill('Local spectator test message');
    await page.getByRole('button',{name:'Send',exact:true}).click();
    await expect(page.getByText('Fixture: message refused.',{exact:true})).toBeVisible();
    await expect(compose).toHaveValue('Local spectator test message');
    await expect(page.getByText('Local spectator test message',{exact:true})).toHaveCount(0);
    rejectChat=false;
    await page.getByRole('button',{name:'Send',exact:true}).click();
    await expect(page.getByText('Message could not be sent. Try again.',{exact:true})).toBeVisible();
    await expect(compose).toHaveValue('Local spectator test message');
    await expect(liveChat).toBeVisible();
    await expect.poll(()=>joins).toBeGreaterThan(0);
    const previousJoins=joins;
    parkRead=true;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(()=>blocked).toBe(true);
    await expect.poll(()=>joins).toBeGreaterThan(previousJoins);
    const earlier=page.waitForResponse(r=>r.url().includes('/api/pvp/chat?') && r.headers()['x-fixture-read']==='earlier');
    await page.getByRole('button',{name:'Send',exact:true}).click();
    const posted=page.getByText('Local spectator test message',{exact:true});
    await expect(posted).toBeVisible();
    await expect(compose).toHaveValue('');
    releaseRead();
    await (await earlier).finished();
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    expect(await posted.isVisible()).toBe(true);
    expect(chatPosts).toEqual(Array(3).fill({author:'AuditNinja',text:'Local spectator test message',role:'spectator'}));
    session.stateRevision=2; session.round=2; session.activePlayer='p2';
    await expect(page.getByText("Watching RivalNinja's turn · Round 2",{exact:true})).toBeVisible();
    expect(mutations).toEqual([]);
    await page.screenshot({path:`${evidence}/spectator-${width}.png`});
    if(await page.getByRole('button',{name:'Hide battle chat'}).isVisible()) await page.getByRole('button',{name:'Hide battle chat'}).click();
    await page.getByRole('button',{name:'Stop watching'}).click();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen','worldMap');
    await expect(page.locator('.sector-image-map')).toBeVisible();
    await expect(page.locator('.sector-hud-heading')).toContainText('Moonlit Cove Cliffs');
});

test('unavailable and stale spectator targets stay in the sector without attacking',async({page})=>{
    await boot(page,8);
    const spectate=page.getByRole('button',{name:'Spectate Shinobi002'});
    await spectate.click();
    await expect(page.getByText('This fight is not available to spectate. Try again shortly.')).toBeVisible();
    const nextRosterlessBeat = await holdHeartbeatRosters(page);
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.markSectorRosterUnavailable(22);});
    await nextRosterlessBeat();
    await expect(spectate).toBeDisabled();
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.pushLiveSectorPlayers(store.getLiveSectorPlayers(),22);});
    await expect(spectate).toBeEnabled();
    let attacks=0;
    await page.route('**/api/player/attack',route=>{attacks++;return route.fulfill({status:409,json:{error:'Unexpected attack'}});});
    const r=await spectate.boundingBox();
    await page.mouse.move(r!.x+r!.width/2,r!.y+r!.height/2); await page.mouse.down();
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.pushLiveSectorPlayers(store.getLiveSectorRoster().map(p=>({...p,inBattle:false})),22);});
    await page.mouse.up();
    expect(attacks).toBe(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen','worldMap');
});


test('a late spectator lookup cannot navigate after its target leaves',async({page})=>{
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const fighter=(name:string,pos:number)=>({name,pos,hp:500,maxHp:500,chakra:500,maxChakra:500,stamina:500,maxStamina:500,shield:0,statuses:[],character:{name}});
    const session={battleId:'late-fixture',stateRevision:1,status:'active',p1:fighter('Shinobi002',10),p2:fighter('Rival',30),round:1,activePlayer:'p1',ap:{p1:100,p2:100},actionsThisTurn:0,cooldowns:{p1:{},p2:{}},log:[],winner:null};
    await boot(page,8,async()=>{
        await page.route('**/api/game-state*',route=>route.fulfill({json:{arenaActiveFights:[{battleId:'late-fixture',fighters:['Shinobi002','Rival'],startedAt:Date.now()}]}}));
        await page.route('**/api/pvp/session?**',async route=>{await gate;await route.fulfill({json:session});});
    });
    await page.getByRole('button',{name:'Spectate Shinobi002'}).click();
    await expect(page.getByRole('button',{name:'Spectate Shinobi002'})).toHaveText('Opening…');
    await expect(page.getByRole('button',{name:'Attack Shinobi001'})).toBeDisabled();
    await page.evaluate(async()=>{const store=await import('/src/lib/presence-store.ts');store.removeLiveSectorPlayers(['Shinobi002']);});
    release();
    await expect(page.getByText('This player is no longer available to spectate.',{exact:true})).toBeVisible();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen','worldMap');
    await expect(page.getByRole('button',{name:'Attack Shinobi001'})).toBeEnabled();
});


test('a hidden sector HUD retires its pending spectator navigation even after reopening',async({page})=>{
    await page.goto('/e2e/fixtures/sector-hud.html');
    await expect(page.locator('.sector-hud')).toBeVisible();
    await page.evaluate(()=>window.sectorFixture.configure({contest:false,hunt:false,fighting:true,pending:true}));
    await page.getByRole('button',{name:'Spectate A Very Long Shinobi Name From the Northern Watch'}).click();
    await expect(page.getByRole('button',{name:'Spectate A Very Long Shinobi Name From the Northern Watch'})).toHaveText('Opening…');
    await page.evaluate(()=>window.sectorFixture.configure({suspended:true}));
    await expect(page.locator('.sector-hud')).toHaveCount(0);
    await page.evaluate(()=>window.sectorFixture.configure({suspended:false}));
    await expect(page.locator('.sector-hud')).toBeVisible();
    await page.evaluate(()=>window.sectorFixture.finish());
    await expect.poll(()=>page.evaluate(()=>window.sectorFixture.events.at(-1))).toBe('spectator-cancelled');
});

// The World Map keeps one HUD across sectors, so crossing must retire what the
// last sector started, as remounting the HUD used to.
test('crossing into another sector retires a pending spectator navigation',async({page})=>{
    await page.goto('/e2e/fixtures/sector-hud.html');
    await expect(page.locator('.sector-hud')).toBeVisible();
    await page.evaluate(()=>window.sectorFixture.configure({contest:false,hunt:false,fighting:true,pending:true}));
    await page.getByRole('button',{name:'Spectate A Very Long Shinobi Name From the Northern Watch'}).click();
    await expect(page.getByRole('button',{name:'Spectate A Very Long Shinobi Name From the Northern Watch'})).toHaveText('Opening…');
    await page.evaluate(()=>window.sectorFixture.configure({sector:23}));
    // The same HUD now names the new sector, so the crossing has committed
    // before the pending navigation is allowed to finish.
    await expect(page.locator('.sector-hud-heading')).toContainText(/Sector 23\b/);
    await expect(page.locator('.sector-hud')).toHaveCount(1);
    await page.evaluate(()=>window.sectorFixture.finish());
    await expect.poll(()=>page.evaluate(()=>window.sectorFixture.events.at(-1))).toBe('spectator-cancelled');
});


type ChatLine = {id:string;name:string;text:string;ts:number;village?:string;level?:number};
async function chatServer(page: Page, options: {refuseFirstPost?: boolean} = {}) {
    const messages: ChatLine[] = [
        {id:'c1',name:'Shinobi001',village:'Stormveil Village',level:41,text:'Anyone hunting near the cove?',ts:Date.now()-5*60_000},
        {id:'c2',name:'Shinobi002',village:'Moonshadow Village',level:42,text:'Heading to the north gate now.',ts:Date.now()-60_000},
    ];
    const posts: unknown[] = [];
    let refuse = options.refuseFirstPost ?? false;
    await page.route('**/api/sector/chat**', route => {
        const request = route.request();
        if (request.method() !== 'POST') return route.fulfill({json:{messages,now:Date.now()}});
        const body = request.postDataJSON() as {sector:number;text:string};
        posts.push(body);
        if (refuse) { refuse = false; return route.fulfill({status:429,json:{error:'Slow down.',code:'RATE_LIMITED',retryAfterMs:4000}}); }
        const message = {id:`p${posts.length}`,name:'AuditNinja',village:'Ashen Leaf Village',level:40,text:body.text,ts:Date.now()};
        messages.push(message);
        return route.fulfill({json:{ok:true,message}});
    });
    return {posts,messages};
}
// The chat decides open-or-folded once the HUD has measured its column, which
// can land between a read of aria-expanded and the click that follows (seen on
// WebKit). Retry the whole read-then-click rather than trusting one read.
async function openChat(page: Page) {
    const toggle = page.getByRole('button', {name: /^Sector chat/});
    await expect(toggle).toBeVisible();
    await expect(async () => {
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true', {timeout: 1_000});
    }).toPass({timeout: 15_000});
}

for (const [width,height] of [[1366,768],[390,844]]) test(`sector chat listens and speaks from the foot of the roster at ${width}x${height}`,async({page})=>{
    await page.setViewportSize({width,height});
    let server!: Awaited<ReturnType<typeof chatServer>>;
    await boot(page,3,async()=>{ server = await chatServer(page); });
    const chat = page.locator('.sector-nearby > .sector-chat');
    await expect(chat).toBeVisible();
    // It sits under everything else in the column, inside the HUD's own budget.
    expect((await chat.boundingBox())!.y).toBeGreaterThan((await page.locator('.sector-nearby-heading').boundingBox())!.y);
    await openChat(page);
    await expect(page.getByText('Heading to the north gate now.', {exact:true})).toBeVisible();
    const box = page.getByRole('textbox', {name: /Message everyone in/});
    await box.fill('  Holding the east torii.  ');
    await box.press('Enter');
    await expect(page.getByText('Holding the east torii.', {exact:true})).toBeVisible();
    await expect(box).toHaveValue('');
    expect(server.posts).toEqual([{sector:22,text:'Holding the east torii.'}]);
    await expect(page.locator('.sector-chat-line.is-own')).toHaveCount(1);
    const hud = await page.locator('.sector-hud').boundingBox();
    await expect(page.locator('.mobile-bottom-nav')).toHaveCount(width < 980 ? 1 : 0);
    if (width >= 980) expect(hud!.y + hud!.height).toBeLessThanOrEqual(height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const log = page.locator('.sector-chat-log');
    expect(await log.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('on a phone chat and Sector Info expand below the map',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await boot(page,3,async()=>{await chatServer(page);});
    await expect(page.locator('.sector-chat')).toHaveAttribute('data-layout','inline');
    await openChat(page);
    await expect(page.getByText('Heading to the north gate now.',{exact:true})).toBeVisible();
    const box=page.getByRole('textbox',{name:/Message everyone in/});
    await box.scrollIntoViewIfNeeded();
    expect(await box.evaluate(element=>{const r=element.getBoundingClientRect();return document.elementFromPoint(r.x+20,r.y+r.height/2)===element;})).toBe(true);
    await infoTrigger(page).click();
    await expect(sectorInfo(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(box).toBeVisible();
});

test('a refused line keeps its draft, and the retry lands',async({page})=>{
    await page.setViewportSize({width:1366,height:768});
    let server!: Awaited<ReturnType<typeof chatServer>>;
    await boot(page,1,async()=>{ server = await chatServer(page,{refuseFirstPost:true}); });
    await openChat(page);
    const box = page.getByRole('textbox', {name: /Message everyone in/});
    await box.fill('Too fast?');
    await page.getByRole('button',{name:'Send message'}).click();
    await expect(page.getByText(/speaking too fast/)).toBeVisible();
    await expect(box).toHaveValue('Too fast?');
    await page.getByRole('button',{name:'Send message'}).click();
    await expect(page.locator('.sector-chat-text').getByText('Too fast?',{exact:true})).toBeVisible();
    await expect(box).toHaveValue('');
    expect(server.posts).toHaveLength(2);
});

test('a server without sector chat shows none',async({page})=>{
    await boot(page,1,async()=>{
        await page.route('**/api/sector/chat**',route=>route.fulfill({status:404,json:{error:'Sector chat is unavailable.',disabled:true}}));
    });
    await expect(page.locator('.sector-nearby-heading')).toBeVisible();
    await expect(page.locator('.sector-chat')).toHaveCount(0);
});

test('typing in sector chat never walks, explores or crosses',async({page})=>{
    await page.setViewportSize({width:1366,height:768});
    let explores=0;
    await boot(page,1,async()=>{
        await chatServer(page);
        await page.route('**/api/world/explore',route=>{explores++;return route.fulfill({json:{ok:true}});});
    });
    await openChat(page);
    const tile = page.locator('.sector-player-tile');
    const original = await tile.getAttribute('aria-label');
    const box = page.getByRole('textbox', {name: /Message everyone in/});
    await box.click();
    await page.keyboard.type('wasd e wwww dddd');
    await expect(box).toHaveValue('wasd e wwww dddd');
    await expect(tile).toHaveAttribute('aria-label', original!);
    expect(explores).toBe(0);
});

test('sector chat accessibility',async({page})=>{
    await page.setViewportSize({width:1366,height:768});
    await boot(page,2,async()=>{ await chatServer(page); });
    await openChat(page);
    await expect(page.getByText('Heading to the north gate now.', {exact:true})).toBeVisible();
    expect((await new AxeBuilder({page}).include('.sector-chat').analyze()).violations).toEqual([]);
});

test('a sleeper waking during a click never changes Strike Down into Attack',async({page})=>{
    await page.goto('/e2e/fixtures/sector-hud.html');
    await expect(page.locator('.sector-hud')).toBeVisible();
    await page.evaluate(()=>window.sectorFixture.configure({contest:false,hunt:false}));
    const strike=page.getByRole('button',{name:'Strike Down SleepingNinja'});
    await strike.scrollIntoViewIfNeeded();
    const r=await strike.boundingBox();
    await page.mouse.move(r!.x+r!.width/2,r!.y+r!.height/2);
    await page.mouse.down();
    await page.evaluate(()=>window.sectorFixture.configure({awake:true}));
    await expect(page.getByRole('button',{name:'Attack SleepingNinja'})).toBeVisible();
    await page.mouse.up();
    expect(await page.evaluate(()=>window.sectorFixture.events)).toEqual([]);
    await page.getByRole('button',{name:'Attack SleepingNinja'}).click();
    expect(await page.evaluate(()=>window.sectorFixture.events)).toEqual(['attack:SleepingNinja','reconciled:SleepingNinja']);
});

test('Explore clearly uses the shared fishing and mining allowance at the daily cap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/e2e/fixtures/sector-hud.html?capped');
    const explore = page.getByRole('button', { name: 'Explore', exact: true });
    await expect(explore).toBeDisabled();
    await expect(explore).toContainText('100/100');
    await expect(explore).toHaveAttribute('aria-description', /Explores: 100\/100 daily explores/);
    await page.getByRole('button', { name: 'Sector info · Claim ready', exact: true }).click();
    await expect(page.getByText(/Explores: 100\/100 daily explores/)).toBeVisible();
});

const traceFixture = '/e2e/fixtures/sector-hud.html?traces';
const shrine = (total: number, sector = 15) => ({
    id: sector === 15 ? 'heartwood' : 'tide', name: 'Field shrine', region: 'Grove', theme: 'village', tier: 0,
    blessing: 'Quiet', lore: 'Rest here', total, weekTotal: total, topWeek: [], lastWeek: null,
});
const traces = (total: number, sector = 15) => ({ ok: true, sector, footfallToday: 2, signs: [], mySparked: [], shrine: shrine(total, sector) });
const paid = { ok: true, ryo: 0, _saveVersion: 2, shrine: shrine(1000) };

test('a late shrine response cannot replace the new visit, even after returning', async ({ page }) => {
    let pending!: Route;
    let reads = 0;
    await page.route('**/api/sector/traces**', route => {
        const url = new URL(route.request().url());
        const sector = Number(url.searchParams.get('sector'));
        return route.fulfill({ json: traces(++reads * 10, sector) });
    });
    await page.route('**/api/sector/shrine-offer', route => { pending = route; });
    await page.goto(traceFixture);
    const total = page.getByTestId('shrine-total');
    await expect(total).toHaveText('10');
    await page.getByRole('button', { name: 'Open shrine' }).click();
    await page.getByRole('button', { name: 'Offer 1,000', exact: true }).click();
    await expect.poll(() => Boolean(pending)).toBe(true);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const travel = page.getByRole('button', { name: 'Travel' });
    await travel.click();
    await expect(total).toHaveText('20');
    await travel.click();
    await expect(total).toHaveText('30');
    await pending.fulfill({ json: paid });
    await expect(page.getByTestId('balance')).toHaveText('0');
    await expect(total).toHaveText('30');
});

test('opening the shrine while loading keeps the confirmed offering when the old read finishes', async ({ page }) => {
    let initial: Route | undefined;
    await page.route('**/api/sector/traces**', route => {
        if (!initial) { initial = route; return; }
        return route.fulfill({ json: traces(0) });
    });
    await page.route('**/api/sector/shrine-offer', route => route.fulfill({ json: paid }));
    await page.goto(traceFixture);
    await expect.poll(() => Boolean(initial)).toBe(true);
    await page.getByRole('button', { name: 'Open shrine' }).click();
    await page.getByRole('button', { name: 'Offer 1,000', exact: true }).click();
    const total = page.getByTestId('shrine-total');
    await expect(total).toHaveText('1000');
    const read = page.waitForResponse(response => response.url().includes('/api/sector/traces'));
    await initial!.fulfill({ json: traces(0) });
    await (await read).finished();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(total).toHaveText('1000');
    await page.getByRole('button', { name: 'Open shrine' }).click();
    await expect(page.getByRole('dialog')).toContainText('1,000 ryo offered');
});

test('a shrine preset can retry its original offering with no ryo after reload', async ({ page }) => {
    const orders: unknown[] = [];
    await page.route('**/api/sector/traces**', route => route.fulfill({ json: traces(orders.length ? 1000 : 0) }));
    await page.route('**/api/sector/shrine-offer', route => {
        orders.push(route.request().postDataJSON());
        return orders.length === 1 ? route.fulfill({ status: 200, body: '{' }) : route.fulfill({ json: paid });
    });
    await page.goto(traceFixture);
    const open = page.getByRole('button', { name: 'Open shrine' });
    await expect(page.getByTestId('shrine-total')).toHaveText('0');
    await open.click();
    const button = page.getByRole('button', { name: /^(Offer|Retry) 1,000$/ });
    await button.click();
    await expect.poll(() => orders.length).toBe(1);
    await expect(button).toBeEnabled();
    await page.goto(traceFixture + '&spent');
    await expect(page.getByTestId('shrine-total')).toHaveText('1000');
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Field shrine' });
    await expect(sheet).toBeInViewport();
    expect(await sheet.evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.left >= -1 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
    })).toBe(true);
    await expect(page.getByRole('button', { name: 'Offer 100', exact: true })).toBeDisabled();
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => orders.length).toBe(2);
    expect(orders[1]).toEqual(orders[0]);
    await expect(page.getByRole('button', { name: 'Offer 1,000', exact: true })).toBeDisabled();
});

test('per-player sign data and the open shrine stay with the original visitor', async ({ page }) => {
    let next!: Route;
    await page.route('**/api/sector/traces**', route => {
        if (new URL(route.request().url()).searchParams.get('player') === 'Briar') { next = route; return; }
        return route.fulfill({ json: { ...traces(20), mySparked: ['own'] } });
    });
    await page.goto(traceFixture);
    const total = page.getByTestId('shrine-total');
    const sparks = page.getByTestId('sparks');
    await expect(total).toHaveText('20');
    await expect(sparks).toHaveText('own');
    await page.getByRole('button', { name: 'Open shrine' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // Account switches can be initiated by a different part of the app while the panel is open.
    await page.getByRole('button', { name: 'Switch player' }).evaluate(button => (button as HTMLButtonElement).click());
    await expect.poll(() => Boolean(next)).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(sparks).toBeEmpty();
    await expect(total).toHaveText('loading');
    await next.fulfill({ json: traces(30) });
    await expect(total).toHaveText('30');
    await expect(sparks).toBeEmpty();
});

test('a late shrine response leaves a spark made in the reopened panel intact', async ({ page }) => {
    let pending!: Route;
    const sign = { id: 'east', name: 'Reed', text: 'Turn east', tile: 25, at: Date.now(), sparks: 4 };
    await page.route('**/api/sector/traces**', route => route.fulfill({ json: { ...traces(0), signs: [sign] } }));
    await page.route('**/api/sector/shrine-offer', route => { pending = route; });
    await page.route('**/api/sector/trail-sign', route => route.fulfill({ json: { ok: true, sparks: 5 } }));
    await page.goto(traceFixture);
    await expect(page.getByTestId('shrine-total')).toHaveText('0');
    await page.getByRole('button', { name: 'Open shrine' }).click();
    await page.getByRole('button', { name: 'Offer 1,000', exact: true }).click();
    await expect.poll(() => Boolean(pending)).toBe(true);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Trail signs' }).click();
    await page.getByTitle('Appreciate this sign').click();
    await expect(page.getByTitle('You appreciated this')).toHaveText('5');
    await pending.fulfill({ json: paid });
    await expect(page.getByTestId('shrine-total')).toHaveText('1000');
    await expect(page.getByTestId('sparks')).toHaveText('east');
    await expect(page.getByTitle('You appreciated this')).toBeDisabled();
});
