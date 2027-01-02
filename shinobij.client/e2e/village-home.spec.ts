import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { GLOBAL_CHAT_ROOM } from '../../shared/chat-push';
import { rawPetPool } from '../src/data/pet-pool';
import { advanceHome } from '../../api/village/_home';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

test('Home stations, journal and social rooms share one practice until leaving', async ({ page }, testInfo) => {
    test.setTimeout(100_000);
    // CI phones can auto-select lite effects, which hold the courtyard still.
    // Pin full effects so runner hardware cannot change what this certifies.
    await page.addInitScript(() => localStorage.setItem('liteFx.v1', '0'));
    const save = uiAuditSave();
    save.character!.activePetId = 'rare-26:home';
    save.character!.pets = [{ ...rawPetPool.find(p => p.id === 'rare-26')!, id: 'rare-26:home', templateId: 'rare-26', level: 1 }];
    const profession = testInfo.project.name === 'chromium-compact' ? undefined
        : testInfo.project.name.startsWith('webkit') ? 'petTamer'
        : testInfo.project.name === 'chromium-mobile' || testInfo.project.name === 'firefox-desktop' ? 'vanguard' : 'healer';
    save.character!.profession = profession;
    // At level 13 the village elder requires a profession before entering Home.
    if (!profession) save.character!.level = 12;
    const runtime = await installUiAuditRuntime(page, save);
    const cinema = testInfo.project.name === 'chromium-desktop';
    if (cinema) await page.addInitScript(() => localStorage.setItem('shinobij:residence:cinematic', '1'));
    const battleId = 'home-spectator-fixture';
    const fighter = (name: string, pos: number) => ({
        name, pos, hp: 500, maxHp: 500, chakra: 500, maxChakra: 500, stamina: 500, maxStamina: 500,
        shield: 0, statuses: [], character: { name, level: 40, village: 'Ashen Leaf Village' },
    });
    const session = {
        battleId, stateRevision: 1, p1: fighter('Kaya', 10), p2: fighter('Ren', 30),
        round: 1, activePlayer: 'p1', ap: { p1: 100, p2: 100 }, actionsThisTurn: 0,
        cooldowns: { p1: {}, p2: {} }, log: [], status: 'active', winner: null,
        joined: { p1: true, p2: true }, createdAt: Date.now(),
    };
    await page.route('**/api/game-state?activeFights=1', route => route.fulfill({ json: {
        arenaActiveFights: [
            { battleId, mode: 'Ranked', fighters: ['Kaya', 'Ren'], startedAt: Date.now() },
            { battleId, mode: 'Ranked', fighters: ['Kaya', 'Ren'], startedAt: Date.now() },
            { battleId: 'own', mode: 'Spar', fighters: ['AuditNinja', 'Ren'], startedAt: Date.now() },
            { mode: 'Spar', fighters: ['Ko', 'Rei'], startedAt: Date.now() },
        ],
    } }));
    await page.route('**/api/pvp/session?**', route => route.fulfill({ json: session }));
    await page.route('**/api/pvp/spectate?**', route => route.fulfill({ json: [] }));
    await page.route('**/api/pvp/chat?**', route => route.fulfill({ json: [] }));
    const actions: string[] = [];
    let dropStop = false;
    let advanceMinute = false;
    // Keep this visit away from UTC midnight. Only explicit visibility changes
    // advance the test server, so slow asset loads cannot change XP assertions.
    let now = Date.parse('2026-12-14T04:00:00Z');
    await page.route('**/api/village/home', async route => {
        const body = route.request().postDataJSON();
        actions.push(body.action);
        if (body.action === 'stop' && dropStop) {
            dropStop = false;
            return route.fulfill({ status: 503, json: { error: 'Save busy' } });
        }
        const save = runtime.serverSave();
        if (advanceMinute && (body.action === 'pulse' || body.action === 'wake')) now += 60_000;
        const result = advanceHome(save.character!, save, { ...body, owner: body.visit, target: { skill: body.skill, id: body.id } }, now);
        if (!result.ok) return route.fulfill({ status: result.status, json: result });
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(result.character, version);
        return route.fulfill({ json: { ...result.value, character: result.character, _saveVersion: version, serverNow: now } });
    });
    await expectUiAuditBoot(page, runtime, 'village');
    const map = page.getByRole('navigation', { name: 'Village destinations' });
    await expect(map.getByRole('img', { name: 'Safe zone' })).toBeVisible();
    const destinations = map.getByRole('button');
    await expect(destinations).toHaveCount(16);
    const positions = await map.evaluate(nav => {
        const frame = nav.getBoundingClientRect();
        const parts = Array.from(nav.querySelectorAll('button, [role="img"]')).map(el => ({
            name: el.getAttribute('aria-label'),
            rect: el.getBoundingClientRect(),
        }));
        const issues: string[] = [];
        for (const [i, part] of parts.entries()) {
            const a = part.rect;
            if (a.left < frame.left - 1 || a.right > frame.right + 1 || a.top < frame.top - 1 || a.bottom > frame.bottom + 1) {
                issues.push(part.name + ' outside the map');
            }
            for (const other of parts.slice(i + 1)) {
                const b = other.rect;
                if (Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) {
                    issues.push(part.name + ' overlaps ' + other.name);
                }
            }
        }
        const center = (name: string) => {
            const r = parts.find(part => part.name === name)!.rect;
            return { x: (r.left + r.width / 2 - frame.left) / frame.width, y: (r.top + r.height / 2 - frame.top) / frame.height };
        };
        return { issues, home: center('Enter Home'), hall: center('Enter Town Hall'), seal: center('Safe zone') };
    });
    expect(positions.issues).toEqual([]);
    for (const item of [positions.home, positions.hall, positions.seal]) expect(item.x).toBeCloseTo(0.5, 2);
    expect(positions.home.y).toBeCloseTo(0.5, 2);
    expect(positions.hall.y).toBeLessThan(0.25);
    expect(positions.seal.y).toBeGreaterThan(0.9);
    await map.getByRole('button', { name: 'Enter Home', exact: true }).click();
    const home = page.getByRole('region', { name: 'Village Home' });
    await expect(home).toBeVisible();
    const pet = home.locator('.rh-pet .rh-sheet');
    await expect(pet).toHaveAttribute('src', /wild-rare-26\.webp/);
    await expect.poll(() => pet.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([768, 2304]);
    const initial = await pet.evaluate(img => (img as HTMLElement).style.transform);
    await expect.poll(() => pet.evaluate(img => (img as HTMLElement).style.transform)).not.toBe(initial);
    const signs = home.locator('.rh-marker img');
    const markerCount = profession === 'healer' || profession === 'vanguard' ? 8 : 7;
    await expect(signs).toHaveCount(markerCount);
    await expect.poll(() => signs.evaluateAll(nodes => new Set(nodes
        .filter((node): node is HTMLImageElement => node instanceof HTMLImageElement && node.naturalWidth > 0)
        .map(img => img.currentSrc)).size)).toBe(markerCount);
    const badTargets = await home.locator('.rh-pin').evaluateAll(nodes => {
        const pins = nodes.map(el => ({ label: el.getAttribute('aria-label'), box: el.getBoundingClientRect() }));
        return pins.filter(({ box: a }, index) => a.width < 44 || a.height < 44 || pins.slice(index + 1).some(({ box: b }) =>
            Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
        )).map(pin => pin.label);
    });
    expect(badTargets).toEqual([]);
    const click = (name: string) => home.getByRole('button', { name, exact: true }).click();
    const list = home.locator('.rh-list');
    const jobs = { healer: 'Healer', vanguard: 'Vanguard', petTamer: 'Pet Tamer' };
    await expect(list.getByRole('button')).toHaveCount(profession ? 7 : 6);
    await expect(list.locator('.rh-profession')).toHaveText(profession ? [jobs[profession]] : []);
    await expect(home.getByRole('button', { name: 'Training yard' })).toHaveCount(profession === 'vanguard' ? 1 : 0);
    await expect(home.getByRole('button', { name: 'Apothecary' })).toHaveCount(profession === 'healer' ? 1 : 0);
    if (profession) {
        await click(jobs[profession]);
        await expect(home.locator('.rh-focus h3')).toHaveText(jobs[profession]);
        await click('‹ All activities');
    }
    await click('Pet Training');
    await expect(home.getByRole('button', { name: 'Pet Tamer', exact: true })).toHaveCount(profession === 'petTamer' ? 1 : 0);
    await click('‹ All activities');
    await expect(home.getByRole('button', { name: /Cinematic|Sound (on|off)/i })).toHaveCount(0);
    await click('Koi pond');
    await click('Start practice');
    await expect.poll(() => actions[0]).toBe('start');
    if (cinema) {
        await expect(home.getByRole('button', { name: 'Show menus' })).toBeVisible();
        await expect(signs).toHaveCount(0);
        await page.keyboard.press('Escape');
    }
    await expect(home.locator('.rh-status')).toContainText('Fishing');
    const pond = home.getByRole('button', { name: 'Koi pond', exact: true });
    await expect(pond).toHaveAttribute('aria-pressed', 'true');
    await expect(pond.locator('.rh-xp-ring')).toBeVisible();
    await expect.poll(() => home.locator('.rh-actor').evaluate(el => parseFloat((el as HTMLElement).style.left))).toBeCloseTo(25, 0);
    await expect.poll(() => home.locator('.rh-actor').evaluate(el =>
        (el as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,256,256).data.some(value => value > 0))).toBeTruthy();
    await expect(home.locator('.rh-paint').first()).toHaveJSProperty('complete', true);
    expect(await home.evaluate(el => el.scrollWidth <= el.clientWidth + 2)).toBe(true);
    await expect(home.getByText('Up to 50 more XP today with Home visible.')).toBeVisible();
    const picture = testInfo.outputPath('courtyard.png');
    await home.screenshot({ path: picture });
    await testInfo.attach('courtyard', { path: picture, contentType: 'image/png' });
    if (testInfo.project.name === 'chromium-desktop') {
        advanceMinute = true;
        // Alternate visibility, yielding four full-rate and four half-rate
        // minutes. The server must credit exactly one XP and charge all eight.
        for (let minute = 0; minute < 8; minute++) {
            const hidden = minute % 2 === 0;
            const ack = page.waitForResponse(r => r.url().endsWith('/api/village/home'));
            await page.evaluate(value => {
                Object.defineProperty(document, 'hidden', { value, configurable: true });
                document.dispatchEvent(new Event('visibilitychange'));
            }, hidden);
            const response = await ack;
            expect(response.request().postDataJSON()).toMatchObject({ action: hidden ? 'pulse' : 'wake', hidden });
            await response.finished();
        }
        advanceMinute = false;
        await page.evaluate(() => Reflect.deleteProperty(document, 'hidden'));
        await expect(home.locator('.rh-progress')).toContainText('1 / 100 XP');
        expect(runtime.serverSave().character!.residence).toMatchObject({ elapsed: 480_000, earned: 1 });
    }
    if (testInfo.project.name.endsWith('-mobile')) {
        const change = async (hidden: boolean) => {
            const ack = page.waitForResponse(r => r.url().endsWith('/api/village/home'));
            await page.evaluate(value => {
                Object.defineProperty(document, 'hidden', { value, configurable: true });
                document.dispatchEvent(new Event('visibilitychange'));
            }, hidden);
            await (await ack).finished();
        };
        // The OS deferred the hide request, then held the page for two hours.
        now += 12 * 60_000;
        await change(true);
        now += 2 * 3_600_000;
        await change(false);
        await page.evaluate(() => Reflect.deleteProperty(document, 'hidden'));
        await expect(home.locator('.rh-progress')).toContainText('11 / 100 XP');
        await expect(home.getByRole('status')).toContainText('Background practice earned 10 XP');
        expect(runtime.serverSave().character!.residence).toMatchObject({ elapsed: 7_920_000, earned: 11 });
    }
    await click('Tea table · Chat');
    for (const name of ['Global', 'Village']) {
        const channel = home.getByRole('tab', { name, exact: true });
        await channel.click();
        await expect(channel).toHaveAttribute('aria-selected', 'true');
    }
    await home.getByRole('tab', { name: 'Clan', exact: true }).click();
    await expect(home.getByText('Join a clan to use this room.')).toBeVisible();
    await click('Spectate');
    await expect(home.getByRole('heading', { name: 'Live fights', exact: true })).toBeVisible();
    await expect(home.locator('.rh-fights .rh-entry')).toHaveCount(1);
    await expect(home.locator('.rh-fights')).toContainText('Kaya vs Ren');
    await click('Watch');
    await expect(page.locator('.rh-watch')).toContainText('Fishing');
    await page.locator('.rh-watch').getByRole('button', { name: 'Stop practice' }).click({ trial: true });
    await page.getByRole('button', { name: 'Stop watching' }).click();
    await expect(home.locator('.rh-status')).toContainText('Fishing');
    await click('Journal');
    await expect(home.getByText('Trophy shelf')).toBeVisible();
    expect(actions).not.toContain('stop');
    await click('Home');
    await click('Herb garden');
    await expect(pond).toHaveAttribute('aria-pressed', 'false');
    await expect(pond.locator('.rh-xp-ring')).toBeVisible();
    await click('Switch practice');
    if (cinema) await click('Show menus');
    await expect(pond.locator('.rh-xp-ring')).toHaveCount(0);
    await expect(home.getByRole('button', { name: 'Herb garden', exact: true }).locator('.rh-xp-ring')).toBeVisible();
    await expect(home.locator('.rh-status')).toContainText('Harvesting');
    dropStop = true;
    await click('Stop');
    await expect(home.getByRole('status')).toContainText('Practice stopped');
    const retry = page.waitForRequest(r => r.url().endsWith('/api/village/home'));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    expect((await retry).postDataJSON()).toMatchObject({ action: 'stop', interrupted: true });
    await expect(home.locator('.rh-status')).toContainText('At rest');
    await click('Start practice');
    if (cinema) await click('Show menus');
    await expect(home.locator('.rh-status')).toContainText('Harvesting');
    await click('Companion pen');
    await click('Switch practice');
    const trainee = home.locator('.rh-pet.is-training');
    await expect(trainee).toBeVisible();
    await expect.poll(() => trainee.evaluate(el => parseFloat((el as HTMLElement).style.left))).toBe(83);
    await expect.poll(() => trainee.evaluate(el => {
        const box = el.getBoundingClientRect(), court = el.closest('.rh-court')!.getBoundingClientRect();
        return (box.left + box.width / 2 - court.left) / court.width;
    })).toBeCloseTo(.83, 2);
    await expect.poll(() => trainee.evaluate(el => {
        const lift = parseFloat((el as HTMLElement).style.translate.split(' ')[1]);
        const sheet = el.querySelector('img')!;
        const transform = new DOMMatrix(getComputedStyle(sheet).transform);
        const row = Math.round(-transform.m42 / (parseFloat(getComputedStyle(sheet).height) / 24));
        return lift < -4 && row === 23; // bounding towards the thrower, south-west
    }), { timeout: 10000, intervals: [75] }).toBe(true);
    if (cinema) await click('Show menus');
    await click('‹ Village');
    await expect.poll(() => actions.at(-1)).toBe('stop');
});

test('a save refresh does not end practice in any Home room', async ({ page }) => {
    const save = uiAuditSave();
    save.character!.level = 12;
    const runtime = await installUiAuditRuntime(page, save);
    runtime.commitServerCharacter(save.character!, 20);
    // Like the live server, keep an idle visit beside the save, not in it.
    let visit: unknown;
    let saveReads = 0;
    const actions: string[] = [];
    page.on('request', request => {
        if (visit && request.method() === 'GET' && /\/api\/save\/auditninja/i.test(request.url())) saveReads++;
    });
    await page.route('**/api/village/home', async route => {
        const body = route.request().postDataJSON();
        actions.push(body.action);
        const stored = runtime.serverSave();
        const character = { ...stored.character!, ...(visit ? { residence: visit } : {}) };
        const result = advanceHome(character, stored, { ...body, owner: body.visit, target: { skill: body.skill, id: body.id } }, Date.now());
        if (!result.ok) return route.fulfill({ status: result.status, json: result });
        visit = result.character.residence;
        // Another save update overtook this reply, so the client reads the save again.
        return route.fulfill({ json: { ...result.value, character: result.character, _saveVersion: runtime.currentVersion() - 1, serverNow: Date.now() } });
    });
    await expectUiAuditBoot(page, runtime, 'village');
    await page.getByRole('button', { name: 'Enter Home', exact: true }).click();
    const home = page.getByRole('region', { name: 'Village Home' });
    await home.getByRole('button', { name: 'Koi pond', exact: true }).click();
    await home.getByRole('button', { name: 'Start practice', exact: true }).click();
    await expect.poll(() => saveReads).toBeGreaterThan(0);
    const rooms = home.getByRole('navigation', { name: 'Home rooms' });
    for (const room of ['Chat', 'Spectate', 'Journal', 'Home']) {
        await rooms.getByRole('button', { name: room, exact: true }).click();
        await page.waitForTimeout(400);
        await expect(home.locator('.rh-status')).toContainText('Practicing', { timeout: 1000 });
        await expect(home.locator('.rh-status')).toContainText('Fishing', { timeout: 1000 });
    }
    expect(actions).toEqual(['start']);
    await home.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(home.locator('.rh-status')).toContainText('At rest');
});

test('Home reads and sends the two Tavern rooms and clan feed without crossing drafts', async ({ page }, info) => {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    const clan = 'Silver Crane';
    const village = 'Stormveil Village';
    save.character!.clan = clan;
    const runtime = await installUiAuditRuntime(page, save);
    const sent: { room: string | null; body: unknown }[] = [];
    const lines = [
        { author: 'Kiri', text: 'Anyone heading to the forest?', ts: Date.now() - 210_000 },
        { author: 'Aki', text: 'I can meet you at the gate.', ts: Date.now() - 90_000 },
    ];
    await page.route('**/api/village/chat?*', route => {
        const room = new URL(route.request().url()).searchParams.get('village');
        const messages = room === village ? [...lines] : [{ author: 'Sora', text: 'Hello from Frostfang!', ts: Date.now() }];
        if (route.request().method() === 'POST') {
            const body = route.request().postDataJSON();
            sent.push({ room, body });
            if (body.text === 'Try again') return route.fulfill({ status: 429, json: { error: 'Wait a moment.' } });
            messages.push({ ...body, ts: Date.now() });
        }
        return route.fulfill({ json: messages });
    });
    const notes = [{ id: 'a', name: 'Sena', text: 'Clan practice tonight.', ts: Date.now() - 120_000 }];
    await page.route('**/api/clan/chat/get?*', route => {
        const query = new URL(route.request().url()).searchParams;
        return route.fulfill({ json: { messages: query.get('clan') === clan && query.get('playerName') === 'AuditNinja' ? notes : [] } });
    });
    await page.route('**/api/clan/chat/send', route => {
        const body = route.request().postDataJSON();
        sent.push({ room: body.clan, body });
        return route.fulfill({ json: { messages: [...notes, { id: 'b', name: body.playerName, text: body.text, ts: Date.now() }] } });
    });
    await page.route('**/api/game-state?activeFights=1', route => route.fulfill({ json: { arenaActiveFights: [
        { battleId: 'finished', mode: 'Spar', fighters: ['Aki', 'Sora'], startedAt: Date.now() },
        { battleId: 'ranked', mode: 'Ranked', fighters: ['Kiri', 'Ren'], startedAt: Date.now() - 30_000 },
    ] } }));
    await page.route('**/api/pvp/session?id=finished', route => route.fulfill({ status: 404, json: {} }));
    await expectUiAuditBoot(page, runtime, 'village');
    await page.getByRole('button', { name: 'Enter Home', exact: true }).click();
    const home = page.getByRole('region', { name: 'Village Home' });
    const panel = home.locator('.rh-panel');
    const room = (name: string) => panel.getByRole('tab', { name, exact: true }).click();
    const box = panel.getByRole('textbox');
    await panel.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(panel.getByRole('log')).toContainText(lines[0].text);
    const header = home.locator('.rh-title h2');
    expect(await header.evaluate(el => ['::before', '::after'].every(pseudo => {
        const style = getComputedStyle(el, pseudo);
        return style.content === 'none' || style.display === 'none';
    }))).toBe(true);
    await expect(panel).toHaveCSS('background-blend-mode', 'luminosity');
    await expect(panel.getByRole('log')).toHaveCSS('background-color', 'rgb(33, 30, 27)');
    await box.fill("I'll join you.");
    await home.locator('.rh-paint').first().evaluate(el => (el as HTMLImageElement).decode());
    await page.mouse.move(0, 0);
    if (info.project.use.isMobile) {
        await expect(page.locator('.mobile-top-hud')).toBeHidden();
        await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
        await expect.poll(() => home.evaluate(el => {
            const title = el.querySelector('.rh-title')!.getBoundingClientRect();
            const court = el.querySelector('.rh-court')!.getBoundingClientRect();
            const footer = document.querySelector('.mobile-bottom-nav')!.getBoundingClientRect();
            const input = el.querySelector('.rh-write input')!.getBoundingClientRect();
            const visible = Array.from(el.querySelectorAll('.rh-pin')).every(pin => {
                const rect = pin.getBoundingClientRect();
                return pin.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
            });
            return title.top >= -1 && title.bottom <= court.top + 1 && visible && court.bottom <= footer.top
                && input.bottom <= footer.top + 1;
        })).toBe(true);
        await page.screenshot({ path: info.outputPath('chat.png') });
    } else {
        await home.screenshot({ path: info.outputPath('chat.png') });
    }
    await room('Global');
    await expect(box).toHaveValue('');
    await expect(panel.getByRole('log')).toContainText('Hello from Frostfang!');
    await expect(panel.getByRole('log')).not.toContainText(lines[0].text);
    await box.fill('Try again');
    await box.press('Enter');
    await expect(panel.getByRole('alert')).toContainText('Wait a moment.');
    await expect(box).toHaveValue('Try again');
    await box.fill('Welcome!');
    await panel.getByRole('button', { name: 'Send' }).click();
    await expect(panel.getByRole('log')).toContainText('Welcome!');
    await room('Clan');
    await expect(panel.getByRole('log')).toContainText(notes[0].text);
    await expect(panel.getByRole('log')).not.toContainText('Welcome!');
    await box.fill('Count me in.');
    await box.press('Enter');
    await expect(panel.getByRole('log')).toContainText('Count me in.');
    await expect(panel.getByText(notes[0].text)).toHaveCount(1);
    await room('Village');
    await expect(box).toHaveValue("I'll join you.");
    await panel.getByRole('button', { name: 'Reply' }).first().click();
    await panel.getByRole('button', { name: 'Spectate' }).click();
    await expect(panel.getByRole('button', { name: 'Watch' })).toHaveCount(2);
    await page.mouse.move(0, 0);
    await home.screenshot({ path: info.outputPath('spectate.png') });
    await panel.getByRole('button', { name: 'Watch' }).first().click();
    await expect(panel.getByRole('alert')).toContainText('This fight has ended.');
    await expect(panel.getByRole('button', { name: 'Watch' })).toHaveCount(1);
    await panel.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(box).toHaveValue("I'll join you.");
    await box.press('Enter');
    await expect(panel.getByRole('log')).toContainText("I'll join you.");
    expect(sent).toMatchObject([
        { room: GLOBAL_CHAT_ROOM, body: { text: 'Try again' } },
        { room: GLOBAL_CHAT_ROOM, body: { author: 'AuditNinja', text: 'Welcome!' } },
        { room: clan, body: { playerName: 'AuditNinja', clan, text: 'Count me in.' } },
        { room: village, body: { author: 'AuditNinja', text: "I'll join you.", replyTo: { author: 'Kiri', text: lines[0].text } } },
    ]);
});

test('Home preferences live in Settings and guests can only read their clan', async ({ page }) => {
    const save = uiAuditSave();
    save.character!.clan = 'Silver Crane';
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/player/account-status', route => route.fulfill({ json: { ok: true, account: {
        name: 'AuditNinja', guest: true, google: false, hasPassword: false, socialLocked: true,
    } } }));
    let tavernReads = 0;
    await page.route('**/api/village/chat?*', route => { tavernReads++; return route.fulfill({ json: [] }); });
    await page.route('**/api/clan/chat/get?*', route => route.fulfill({ json: {
        messages: [{ id: '1', name: 'Iori', text: 'Meet by the shrine.', ts: Date.now() }],
    } }));
    await expectUiAuditBoot(page, runtime, 'settings');
    const cinematic = page.getByRole('checkbox', { name: 'Cinematic practice' });
    const sounds = page.getByRole('checkbox', { name: 'Courtyard sounds' });
    await expect(sounds).not.toBeChecked();
    await cinematic.check();
    await sounds.check();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(cinematic).toBeChecked();
    await expect(sounds).toBeChecked();
    await page.goto('about:blank');
    await expectUiAuditBoot(page, runtime, 'village');
    await page.getByRole('button', { name: 'Enter Home', exact: true }).click();
    const panel = page.locator('.rh-panel');
    await panel.getByRole('button', { name: 'Chat' }).click();
    await expect(panel.getByText('Locked for guest characters')).toBeVisible();
    await panel.getByRole('tab', { name: 'Global' }).click();
    await expect(panel.getByText('Locked for guest characters')).toBeVisible();
    await panel.getByRole('tab', { name: 'Clan' }).click();
    await expect(panel.getByText('Meet by the shrine.')).toBeVisible();
    await expect(panel.getByRole('textbox')).toHaveCount(0);
    expect(tavernReads).toBe(0);
});
