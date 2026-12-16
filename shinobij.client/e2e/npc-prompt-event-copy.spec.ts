import { expect, test } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { rollWanderers, wandererDayBucketFromMs } from '../../shared/wanderer-roster';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

// A verified roster window containing each service under test. The live
// six-hour roll can legitimately contain no merchant or medic anywhere.
const ENCOUNTER_TIME = Date.UTC(2026, 9, 20, 6);
type BanditTravelSample = { x: number; y: number; wallTime: number; motionTime: number; width: number };

for (const reducedMotion of ['no-preference','reduce'] as const) {
    test(`a bandit runs to the player at the authored pace (${reducedMotion})`, async ({page},info) => {
        test.setTimeout(90_000);
        await page.emulateMedia({reducedMotion});
        // Pin the roster date while the browser schedules the frames and timers
        // used to measure the bandit's travel in real elapsed time.
        await page.addInitScript(time => { Date.now = () => time; }, ENCOUNTER_TIME);
        const sector = 24, tile = 61;
        const bandit = rollWanderers(sector,wandererDayBucketFromMs(ENCOUNTER_TIME)).find(w=>w.archetype==='bandit')!;
        expect(bandit.homeTile).toBe(64);
        const save = uiAuditSave();
        save.currentSector=sector; save.currentTile=tile; save.worldGeoV=2;
        const cooldowns=quietRoadCooldowns(Array.from({length:66},(_,i)=>i+1),ENCOUNTER_TIME);
        delete cooldowns[bandit.id];
        save.character={...save.character,wandererCooldowns:cooldowns};
        await installUiAuditRuntime(page,save);
        await page.route('**/api/world/sector-layout',r=>r.fulfill({json:{obstaclesEnabled:true,playerGaitsEnabled:true}}));
        await page.addInitScript(({ name, sector, animated }) => {
            localStorage.setItem('legacyRumors.seen.v1:auditninja','[10,20,30,40,45]');
            const samples: BanditTravelSample[] = [];
            let frameTime: number | undefined;
            let motionTime = 0;
            const requestFrame = window.requestAnimationFrame;
            // Passive, bounded diagnostics only: never change which transforms
            // are sampled. The gate below reads them to spot a suspension.
            const diagnostics = {
                frameGaps: [] as { at: number; elapsed: number; hidden: boolean }[],
                slowCallbacks: [] as { at: number; duration: number; name: string; source: string }[],
                observer: { calls: 0, records: 0, totalMs: 0, maxMs: 0 },
                slowObservers: [] as { at: number; duration: number; records: number }[],
                visibility: [{ at: performance.now(), hidden: document.hidden }],
            };
            const recordVisibility = () => {
                if (diagnostics.visibility.length < 20) diagnostics.visibility.push({ at: performance.now(), hidden: document.hidden });
            };
            document.addEventListener('visibilitychange', recordVisibility);
            if (animated) {
                window.requestAnimationFrame = callback => requestFrame.call(window, time => {
                    if (time !== frameTime) {
                        // A suspension over one second consumes one bounded
                        // 50 ms step. Ordinary late frames keep their full time.
                        const elapsed = frameTime === undefined ? 0 : time - frameTime;
                        if (elapsed > 100 && diagnostics.frameGaps.length < 100) {
                            diagnostics.frameGaps.push({ at: time, elapsed, hidden: document.hidden });
                        }
                        motionTime += elapsed > 1_000 ? 50 : elapsed;
                        frameTime = time;
                    }
                    const started = performance.now();
                    try {
                        callback(time);
                    } finally {
                        const duration = performance.now() - started;
                        if (duration > 50 && diagnostics.slowCallbacks.length < 40) {
                            diagnostics.slowCallbacks.push({
                                at: started, duration, name: callback.name,
                                source: Function.prototype.toString.call(callback).slice(0, 180),
                            });
                        }
                    }
                });
            }
            const chunk = `.continuous-world-chunk[data-world-chunk="${sector}"]`;
            const recorder = new MutationObserver(records => {
                const started = performance.now();
                diagnostics.observer.calls++;
                diagnostics.observer.records += records.length;
                const figures = new Set<HTMLElement>();
                for (const { target } of records) {
                    if (target instanceof HTMLElement && target.classList.contains('sector-wanderer-figure')
                        && target.getAttribute('aria-label') === name) figures.add(target);
                }
                for (const figure of figures) {
                    const grid = figure.closest(chunk);
                    const offset = figure.style.transform.match(/^translate\(([-.\d]+)px,\s*([-.\d]+)px\)/);
                    if (!grid || !offset) continue;
                    const x = Number(offset[1]), y = Number(offset[2]);
                    const last = samples.at(-1);
                    if (last && x === last.x && y === last.y) continue;
                    const width = grid.getBoundingClientRect().width;
                    if (!width) continue;
                    const wallTime = frameTime ?? performance.now();
                    const sample = { x, y, wallTime, motionTime: animated ? motionTime : wallTime, width };
                    if (last?.motionTime === sample.motionTime) samples[samples.length - 1] = sample;
                    else samples.push(sample);
                }
                const duration = performance.now() - started;
                diagnostics.observer.totalMs += duration;
                diagnostics.observer.maxMs = Math.max(diagnostics.observer.maxMs, duration);
                if (duration > 8 && diagnostics.slowObservers.length < 40) {
                    diagnostics.slowObservers.push({ at: started, duration, records: records.length });
                }
            });
            // Capture writes from the moving figure directly. A separate frame
            // callback can miss the figure when the encounter replaces it.
            recorder.observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
            Object.assign(window, { readBanditTravel: () => {
                recorder.disconnect();
                document.removeEventListener('visibilitychange', recordVisibility);
                if (animated) window.requestAnimationFrame = requestFrame;
                return { samples, diagnostics };
            } });
        }, { name: bandit.name, sector, animated: reducedMotion === 'no-preference' });
        await page.goto('/#/worldMap');
        const back=page.getByRole('button',{name:/Return to Sector 24/});
        const map=page.locator('.continuous-world-map');
        await expect.poll(async()=>await map.isVisible()||await back.isVisible(),{timeout:30_000}).toBe(true);
        if (await back.isVisible()) await back.dispatchEvent('click');
        const pay=page.getByRole('button',{name:'Pay 500 ryo',exact:true});
        // Wait for the toll with a plain text scan, not a role query. A role
        // query works out the accessible name of every button on the page on
        // each poll; on CI's CPU-rendered WebKit that held the main thread for
        // 1-2.5 s per poll while the bandit walked (2026-11-18 traces: the
        // stalls began with the walk and ended when the toll resolved), so the
        // probe slowed the very pace this test measures. The pace gate is
        // unchanged; the role check still runs once the bandit has arrived.
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('button'))
            .some(b=>b.textContent?.trim()==='Pay 500 ryo'),undefined,{timeout:40_000,polling:250});
        await expect(pay).toBeVisible();
        const { samples, diagnostics } = await page.evaluate(() => (window as unknown as {
            readBanditTravel: () => { samples: BanditTravelSample[]; diagnostics: Record<string, unknown> };
        }).readBanditTravel());
        const lengths=samples.slice(1).map((b,i)=>{
            const a=samples[i],distance=Math.hypot(b.x-a.x,b.y-a.y)*1080/b.width;
            return {distance,seconds:(b.wallTime-a.wallTime)/1000,motionSeconds:(b.motionTime-a.motionTime)/1000};
        });
        await info.attach('bandit-travel.json',{body:JSON.stringify({samples,lengths,diagnostics}),contentType:'application/json'});
        // Measure the entire final 120 pixels in real elapsed time, including
        // delayed callbacks and waypoint crossings.
        let distance=0, seconds=0, motionSeconds=0;
        for (const step of lengths.reverse()) {
            if (distance>=120) break;
            const used=Math.min(120-distance,step.distance);
            distance+=used;
            seconds+=used/step.distance*step.seconds;
            motionSeconds+=used/step.distance*step.motionSeconds;
        }
        expect(distance).toBe(120);
        // The one exception to real elapsed time: a frame that arrives more than
        // one second late. advanceAuthoredGroundMotion deliberately treats that
        // as a suspension and moves one bounded step instead of catching up, so
        // the wall clock across it is not the authored pace by design. On main
        // run 49642902491 (2026-12-15) WebKit measured 74, 60, 60 and 55 px/s,
        // which is the 120 px/s pace with about one second dropped, in line with
        // the 1-2.5 s main-thread stalls traced on CI WebKit on 2026-11-18. Only
        // then is the pace read from motionTime, which counts every ordinary late
        // frame in full and only that suspension as the game's one 50 ms step; a
        // slow walk with no such frame still fails on the wall clock.
        const windowStart=samples.length>0?samples.at(-1)!.wallTime-seconds*1000:0;
        const gaps=(diagnostics.frameGaps as {at:number;elapsed:number}[]).filter(g=>g.at>=windowStart);
        const suspended=reducedMotion==='no-preference'&&gaps.some(g=>g.elapsed>1_000);
        const pace=distance/(suspended?motionSeconds:seconds);
        const why=`wall ${(distance/seconds).toFixed(1)} px/s, motion ${(distance/motionSeconds).toFixed(1)} px/s, `
            +`gaps over 100 ms in the last 120 px: ${JSON.stringify(gaps.map(g=>Math.round(g.elapsed)))}, `
            +`slow callbacks: ${(diagnostics.slowCallbacks as unknown[]).length}`;
        expect(pace,why).toBeGreaterThan(104);
        expect(pace,why).toBeLessThan(136);
    });
}

for (const enoughRyo of [true, false]) test(`road bandit replaces Flee with a 500 ryo toll (${enoughRyo ? 'paid' : 'insufficient funds'})`, async ({ page }, info) => {
    const now = ENCOUNTER_TIME;
    await page.clock.setFixedTime(now);
    const bucket = wandererDayBucketFromMs(now);
    const sector = Array.from({ length: 60 }, (_, i) => i + 1).find(sector => rollWanderers(sector, bucket).some(w => w.archetype === 'bandit'))!;
    const bandit = rollWanderers(sector, bucket).find(w => w.archetype === 'bandit')!;
    const save = uiAuditSave();
    save.currentSector = sector; save.currentTile = bandit.homeTile; save.worldGeoV = 2;
    const cooldowns = quietRoadCooldowns(Array.from({ length: 66 }, (_, i) => i + 1), now);
    delete cooldowns[bandit.id];
    save.character = { ...save.character, ryo: enoughRyo ? 1500 : 499, wandererCooldowns: cooldowns };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', JSON.stringify([10, 20, 30, 40, 45])));
    let payments = 0;
    await page.route('**/api/sector/road-flee', async route => {
        payments++;
        expect(route.request().postDataJSON()).toMatchObject({ kind: 'toll', sector, wandererId: bandit.id });
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(enoughRyo
            ? { ok: true, cost: { hp: 0, ryo: 500 }, totals: { hp: Number(save.character!.hp), ryo: 1000 }, _saveVersion: 2 }
            : { ok: false, reason: 'no-ryo', error: 'You need 500 ryo on hand to pay the toll.' }) });
    });
    await page.goto('/#/worldMap');
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap');
    const returnButton = page.getByRole('button', { name: new RegExp('Return to Sector ' + sector) });
    await expect.poll(async () => await returnButton.isVisible() || await page.locator('.sector-image-map').isVisible()).toBe(true);
    if (await returnButton.isVisible()) await returnButton.click();
    const pay = page.getByRole('button', { name: 'Pay 500 ryo', exact: true });
    // Open this NPC's copy through its real interaction handler. Map camera
    // hitboxes are covered by connected-sector-world; this checks the modal.
    if (!await pay.isVisible()) await page.locator('.sector-wanderer-figure').filter({ has: page.locator(`img[alt="${bandit.name}"]`) }).dispatchEvent('click');
    await expect(pay).toBeVisible();
    const card = page.locator('.card').filter({ has: pay });
    await expect(card).toHaveCSS('background-color', 'rgb(34, 32, 32)');
    await expect(card.getByRole('button', { name: 'Flee', exact: true })).toHaveCount(0);
    await expect(card).toContainText('You will not lose HP.');
    await page.screenshot({ path: info.outputPath('bandit-toll-choice.png'), fullPage: true });
    await pay.click();
    if (enoughRyo) await expect(pay).toBeHidden();
    else {
        await expect(card.getByRole('alert')).toHaveText('You need 500 ryo on hand to pay the toll.');
        await expect(card.getByRole('button', { name: 'Fight', exact: true })).toBeEnabled();
    }
    expect(payments).toBe(1);
});

for (const [archetype, action] of [['merchant', 'Buy bone charms'], ['medic', 'Pay for treatment'], ['tracker', 'Accept delivery']] as const) {
    test(`${archetype} prompt names the actual service`, async ({ page }, info) => {
        const now = ENCOUNTER_TIME;
        await page.clock.setFixedTime(now);
        const bucket = wandererDayBucketFromMs(now);
        const sector = Array.from({ length: 60 }, (_, i) => i + 1).find(sector => rollWanderers(sector, bucket).some(w => w.archetype === archetype))!;
        const npc = rollWanderers(sector, bucket).find(w => w.archetype === archetype)!;
        const save = uiAuditSave();
        save.currentSector = sector; save.currentTile = npc.homeTile; save.worldGeoV = 2;
        const cooldowns = quietRoadCooldowns(Array.from({ length: 66 }, (_, i) => i + 1), now);
        delete cooldowns[npc.id];
        save.character = { ...save.character, wandererCooldowns: cooldowns };
        await installUiAuditRuntime(page, save);
        await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', JSON.stringify([10, 20, 30, 40, 45])));
        await page.goto('/#/worldMap');
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap');
        const back = page.getByRole('button', { name: new RegExp('Return to Sector ' + sector) });
        await expect.poll(async () => await back.isVisible() || await page.locator('.sector-image-map').isVisible()).toBe(true);
        if (await back.isVisible()) await back.click();
        await page.locator('.sector-wanderer-figure').filter({ has: page.locator(`img[alt="${npc.name}"]`) }).dispatchEvent('click');
        await expect(page.getByRole('button', { name: action, exact: true })).toBeVisible();
        await page.screenshot({ path: info.outputPath(`${archetype}-service.png`), fullPage: true });
    });
}
