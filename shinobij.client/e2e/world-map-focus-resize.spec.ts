import { expect, test, type Locator } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

async function expectClearTarget(control: Locator) {
    await expect.poll(() => control.evaluate(el => {
        const box = el.getBoundingClientRect();
        return [box.left + 5, box.left + box.width / 2, box.right - 5].every(x =>
            [box.top + 5, box.top + box.height / 2, box.bottom - 5].every(y => el.contains(document.elementFromPoint(x, y))));
    })).toBe(true);
}

test('a pin near the edge of the desktop map is revealed by keyboard focus', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'firefox-desktop', 'webkit-desktop'].includes(info.project.name), 'Desktop scrolling chart');
    await page.setViewportSize({ width: 1024, height: 768 });
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, 'worldMap');
    const pane = page.getByRole('group', { name: 'World map', exact: true });
    await expect.poll(() => pane.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    await page.keyboard.press('Tab');
    for (const id of [43, 44, 57]) {
        const pin = pane.getByRole('button', { name: new RegExp(`Sector ${id}\\)`) });
        await pane.evaluate(el => { el.scrollLeft = 0; });
        await pin.evaluate(el => (el as HTMLElement).focus({ preventScroll: true }));
        await expect(pin).toBeFocused();
        await expect.poll(() => pin.evaluate(el => {
            const view = el.closest('.world-map-scroll')!.getBoundingClientRect();
            const box = el.getBoundingClientRect();
            return box.left >= view.left && box.right <= view.right
                && el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        })).toBe(true);
    }
});

test('keyboard focus stays tappable while an atlas resize is waiting for its camera commit', async ({ page, isMobile }, info) => {
    test.skip(!isMobile, 'Exercises the mobile transform camera');
    await page.addInitScript(() => {
        const observers: Array<{ observer: ResizeObserver; callback: ResizeObserverCallback; targets: Set<Element> }> = [];
        const NativeObserver = window.ResizeObserver;
        window.ResizeObserver = class extends NativeObserver {
            private readonly record: (typeof observers)[number];
            constructor(callback: ResizeObserverCallback) {
                super(callback);
                this.record = { observer: this, callback, targets: new Set() };
                observers.push(this.record);
            }
            observe(target: Element, options?: ResizeObserverOptions) {
                this.record.targets.add(target);
                super.observe(target, options);
            }
            unobserve(target: Element) { this.record.targets.delete(target); super.unobserve(target); }
            disconnect() { this.record.targets.clear(); super.disconnect(); }
        };
        Object.defineProperty(window, '__atlasResizeObservers', { value: observers });
    });
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, 'worldMap');
    const destination = page.getByRole('button', { name: /Travel to.*\(Sector 39\)/ });
    const viewport = page.getByRole('group', { name: 'World map', exact: true });
    await viewport.evaluate(el => (el as HTMLElement).style.setProperty('height', '340px', 'important'));
    // Let the initial size reach the camera before ordering the racing events.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

    const result = await destination.evaluate(target => {
        const viewport = target.closest<HTMLElement>('.world-map-scroll')!;
        const observers = (window as unknown as { __atlasResizeObservers: Array<{
            observer: ResizeObserver; callback: ResizeObserverCallback; targets: Set<Element>;
        }> }).__atlasResizeObservers.filter(record => record.targets.has(viewport));
        if (observers.length !== 1) throw new Error(`Expected one camera observer, found ${observers.length}`);
        const nativeRequest = window.requestAnimationFrame;
        const nativeCancel = window.cancelAnimationFrame;
        const frames = new Map<number, FrameRequestCallback>();
        let nextId = 1_000_000_000;
        window.requestAnimationFrame = callback => { const id = nextId++; frames.set(id, callback); return id; };
        window.cancelAnimationFrame = id => { if (!frames.delete(id)) nativeCancel.call(window, id); };
        try {
            viewport.style.setProperty('height', '124px', 'important');
            observers[0].callback([], observers[0].observer);
            // Simulate the previous intersection result on all aspect ratios.
            // The camera must reveal the destination before the next observer tick.
            target.setAttribute('data-camera-edge', '');
            (target as HTMLElement).focus({ preventScroll: true });
            // Deliver the pending resize AFTER keyboard focus, exactly the
            // ordering that previously moved a revealed marker off-camera.
            for (let turn = 0; frames.size && turn < 16; turn++) {
                const callbacks = [...frames.values()]; frames.clear();
                callbacks.forEach(callback => callback(performance.now()));
            }
            if (frames.size) throw new Error('Camera frames did not settle');
            const box = target.getBoundingClientRect();
            const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            return { hiddenAtEdge: target.hasAttribute('data-camera-edge'), receivesPointer: hit === target || !!hit && target.contains(hit), target: box.toJSON(), viewport: viewport.getBoundingClientRect().toJSON() };
        } finally {
            window.requestAnimationFrame = nativeRequest;
            window.cancelAnimationFrame = nativeCancel;
        }
    });
    await page.screenshot({ path: info.outputPath('focused-after-resize.png') });
    expect(result.hiddenAtEdge, JSON.stringify(result)).toBe(false);
    expect(result.receivesPointer, JSON.stringify(result)).toBe(true);
    // Exercise the phone's real touch action as well as hit testing.
    await destination.tap();
    await expect(page.locator('.sector-hud-region')).toContainText('Sector 39 ·');
});

test('a focused landmark keeps its touch target beside a sector', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Counter-scaled markers on a phone');
    await page.setViewportSize({ width: 320, height: 568 });
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, 'worldMap');
    const central = page.getByRole('button', { name: 'Enter Central', exact: true });
    await page.keyboard.press('Tab');
    await central.focus();
    await expect(central).toBeFocused();

    // West Gardens sits beside the left edge of Central. Switching from a
    // keyboard to touch should activate the landmark under the focus ring.
    await expect.poll(() => central.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.left + 4, box.top + box.height / 2));
    })).toBe(true);
    await central.tap({ position: { x: 4, y: 24 } });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'centralHub');
    await expect(page.locator('.central-card').first()).toBeVisible();
});

for (const ownerVillage of [undefined, 'Stormveil Village']) {
    test(`sector exits move with the layout and a clan ${ownerVillage ? 'with' : 'without'} a village keeps its name`, async ({ page, isMobile }) => {
        // Exercise the exit list without a timed encounter taking control of the map.
        // Road rumors retire at level 50, so the audit player is level 45 here.
        const save = uiAuditSave();
        save.character = { ...save.character, level: 45, wandererCooldowns: quietRoadCooldowns([46]) };
        const runtime = await installUiAuditRuntime(page, save);
        runtime.placeOnWorldTile(46, 66);
        await page.route('**/api/world/resource', route => {
            const request = route.request();
            if (request.method() !== 'POST' || request.postDataJSON().action !== 'status') {
                return route.fallback();
            }
            return route.fulfill({ json: {
                ok: true, character: runtime.serverSave().character, _saveVersion: runtime.currentVersion(),
            } });
        });
        if (ownerVillage) {
            await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', '[10,20,30,40,45]'));
        }
        await page.route('**/api/world-state**', route => route.fulfill({ json: {
            territories: [{ sector: 46, ownerClan: 'Amber Cranes', ownerVillage, weather: 'clear', hp: 100 }],
            wars: [], standings: [],
        } }));
        await page.setViewportSize({ width: 1100, height: 900 });
        await expectUiAuditBoot(page, runtime, 'worldMap');
        const back = page.getByRole('button', { name: /Return to Sector 46\b/ });
        const map = page.locator('.continuous-world-map');
        await expect(back.or(map).first()).toBeVisible();
        if (await back.isVisible()) await back.click();
        await expect(map).toHaveAttribute('aria-busy', 'false');
        const owner = ownerVillage ? 'Amber Cranes (Stormveil Village)' : 'Amber Cranes';
        const summary = page.locator('.sector-hud-summary').filter({ hasText: 'Amber Cranes' });
        const exits = page.getByRole('region', { name: 'Sector exits' });
        const stage = page.locator('.sector-stage-routes');
        await expect(stage).toBeVisible();
        await expect.soft(exits).toHaveCount(1);
        await expect.soft(summary).toHaveText(owner);
        await stage.focus();
        await expect.soft(stage).toBeFocused();
        const roads = await stage.getByRole('listitem').allTextContents();
        expect(roads.length).toBeGreaterThan(0);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(stage).toBeHidden();
        await expect(exits).toHaveCount(1);
        await expect(exits.getByRole('listitem')).toHaveText(roads);
        const info = page.getByRole('button', { name: /^Sector info/ });
        let narrowWidth = 0;
        if (!ownerVillage) {
            const note = page.getByRole('button', { name: /^Read road message/ });
            await expect(note).toBeVisible();
            await info.focus();
            const explore = page.getByRole('button', { name: 'Explore', exact: true });
            await expectClearTarget(info);
            await expectClearTarget(explore);
            await note.click();
            const message = page.getByRole('dialog', { name: 'A whisper on the road' });
            await expect(message).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(message).toBeHidden();
            await expect(note).toBeFocused();
            // In landscape the floating tip used to take the lower corner
            // of Sector info even though its center remained clickable.
            await page.setViewportSize({ width: 568, height: 320 });
            await page.locator('.sector-hud-help-slot').evaluate(slot => slot.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await info.focus();
            const help = page.getByRole('button', { name: 'Review World Map tip' });
            await expect(help).toBeVisible();
            await expectClearTarget(info);
            await expectClearTarget(help);
            await expectClearTarget(explore);
            // Do this before scrolling or clicking the note. The bottom
            // navigation used to catch its lower edge on short phones.
            await expectClearTarget(note);
            const corner = await info.evaluate(el => {
                const { width, height } = el.getBoundingClientRect();
                return { x: width - 5, y: height - 5 };
            });
            await info.click({ position: corner });
            await expect(info).toHaveAttribute('aria-expanded', 'true');
            await info.click();
            await expect(info).toHaveAttribute('aria-expanded', 'false');
            await help.click();
            const tip = page.getByRole('dialog', { name: 'World Map tip' });
            await expect(tip).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(tip).toBeHidden();
            await expect(help).toBeFocused();
            // A focus ring on a scrolling region must fit between the
            // resource and navigation bars, including its last row.
            await note.focus();
            await page.keyboard.press('Tab');
            const nearby = page.getByRole('region', { name: 'Scroll nearby players' });
            await expect(nearby).toBeFocused();
            await expectClearTarget(nearby);
            await page.keyboard.press('End');
            await expect.poll(() => nearby.evaluate(list => list.scrollHeight - list.clientHeight - list.scrollTop)).toBeLessThanOrEqual(1);
            await expectClearTarget(nearby.getByRole('listitem').last());
            await page.keyboard.press('Tab');
            const chat = page.getByRole('button', { name: /^Sector chat,/ });
            await expect(chat).toBeFocused();
            await expectClearTarget(chat);
            await page.keyboard.press('Enter');
            await expect(chat).toHaveAttribute('aria-expanded', 'true');
            await page.keyboard.press('Tab');
            const log = page.getByRole('log', { name: /^Messages in / });
            await expect(log).toBeFocused();
            await expectClearTarget(log);
            await expectClearTarget(map);
            await page.keyboard.press('Shift+Tab');
            await expect(chat).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(chat).toHaveAttribute('aria-expanded', 'false');
            const book = page.getByRole('button', { name: /^Work book/ });
            await book.focus();
            await expectClearTarget(book);
            await expectClearTarget(map);
            // On touchscreens the browser can open a dialog without
            // focusing the button. Escape still needs a return target.
            if (isMobile) await book.tap();
            else await book.click();
            const record = page.getByRole('dialog', { name: 'Your road book' });
            await expect(record).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(record).toBeHidden();
            await expect(book).toBeFocused();
            await expectClearTarget(book);
            await expectClearTarget(map);
            // Escape must mark the return point even when Firefox still
            // treats a tap on the resource as pointer input.
            const marker = page.getByRole('button', { name: /^Stormglass heart, mining/ });
            if (isMobile) await marker.tap();
            else await marker.click();
            const site = page.getByRole('dialog', { name: 'Stormglass heart' });
            await expect(site).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(site).toBeHidden();
            await expect(marker).toBeFocused();
            await expect(marker).toHaveCSS('outline-style', 'solid');
            await expectClearTarget(map);
            await page.setViewportSize({ width: 320, height: 568 });
            await info.focus();
            await page.keyboard.press('Tab');
            await expect(note).toBeFocused();
            await expectClearTarget(note);
            narrowWidth = await map.evaluate(el => el.parentElement!.clientWidth);
            await page.setViewportSize({ width: 390, height: 844 });
        }
        await info.click();
        await expect(page.locator('.sector-territory-card .sector-owner-line span')).toHaveText(owner);
        if (!ownerVillage) {
            // Replay the previous measurement and the next animation frame
            // synchronously. Neither may move a phone control under a press.
            const shift = await info.evaluate((button, previous) => {
                const stage = button.closest<HTMLElement>('.sector-stage-panel')!;
                const saved = stage.style.getPropertyValue('--sector-board-size');
                const measure = (width: number) => {
                    stage.style.setProperty('--sector-board-size', width + 'px');
                    return button.getBoundingClientRect().top - stage.getBoundingClientRect().top;
                };
                try {
                    const width = stage.clientWidth;
                    return { previous, width, movement: Math.abs(measure(previous) - measure(width)) };
                } finally {
                    stage.style.setProperty('--sector-board-size', saved);
                }
            }, narrowWidth);
            expect(shift.width).toBeGreaterThan(shift.previous);
            expect(shift.movement).toBeLessThanOrEqual(1);
        }
    });
}

test('the timed road message stays available while its Dismiss button has focus', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Tall phone atlas');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    // A level 45 player still has an unheard road rumor. They retire at level 50.
    const save = uiAuditSave();
    save.character = { ...save.character, level: 45 };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, 'worldMap');
    const dismiss = page.getByRole('button', { name: 'Dismiss road message' });
    await dismiss.focus();
    await expect(dismiss).toBeFocused();
    await page.clock.fastForward(10_000);
    await expect(dismiss).toBeFocused();
    await expectClearTarget(dismiss);
    await page.keyboard.press('Shift+Tab');
    await expect(dismiss).not.toBeFocused();
    await expect(dismiss).toBeVisible();
    await page.clock.fastForward(10_000);
    await expect(dismiss).toHaveCount(0);
});
