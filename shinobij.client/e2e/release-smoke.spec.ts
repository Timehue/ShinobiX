import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { visiblePageSize } from './helpers/visible-page-size';
import { openLandingLogin } from './helpers/landing-navigation';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewRootFor, smokeE2ePort } from '../e2e-ports';

let sentryBundlePresent = false;
let sentryBundleEnabled = false;
// A lazy Sentry chunk is part of the module graph even when Vite was built
// without VITE_SENTRY_DSN. Only an enabled build should run the network smoke;
// otherwise a normal local build would fail while correctly omitting capture.
test.beforeAll(() => {
    const previewRoot = previewRootFor(smokeE2ePort());
    const assetsDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', previewRoot, 'assets');
    if (!existsSync(assetsDirectory)) return;
    const assets = readdirSync(assetsDirectory);
    sentryBundlePresent = assets.some((name) => /^sentry-vendor-.*\.js$/.test(name));
    sentryBundleEnabled = assets
        .filter((name) => /^index-.*\.js$/.test(name))
        .some((name) => /public@example\.invalid/.test(readFileSync(join(assetsDirectory, name), 'utf8')));
});

test.beforeEach(async ({ page }) => {
    // Vite preview is intentionally static; the real Express server owns this
    // best-effort telemetry endpoint. Stub it so frontend smoke tests do not
    // mistake the absent backend for a browser regression.
    await page.route('**/api/perf-beacon', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/player/capabilities', (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
            ok: true,
            capabilities: Object.fromEntries([
                'gameplay', 'gameplayMutations', 'registrations', 'googleSignIn', 'guestPlay',
                'villageWar', 'hushInfiltration', 'clanBoss',
                'clanBossParties', 'legacy', 'petBreedingStarts', 'weeklyBossGuardCycle',
            ].map((id) => [id, { state: 'available', reason: 'available' }])),
        }),
    }));
});

function captureRuntimeFailures(page: Page): string[] {
    const failures: string[] = [];
    page.on('pageerror', (error) => failures.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
        if (message.type() === 'error' && !message.text().includes('Failed to load resource')) failures.push(`console: ${message.text()}`);
    });
    page.on('response', (response) => {
        if (response.status() >= 400) failures.push(`http ${response.status()}: ${response.url()}`);
    });
    return failures;
}

function startCreateButton(page: Page): Locator {
    // The visible marketing copy can evolve without changing this journey.
    return page.getByTestId('start-create');
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
    const dimensions = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
    }));
    expect(dimensions.scrollWidth, `page overflowed by ${dimensions.scrollWidth - dimensions.clientWidth}px`).toBeLessThanOrEqual(dimensions.clientWidth + 1);
}

async function expectLoadedVisibleImages(page: Page): Promise<void> {
    const images = page.locator('img');
    for (let index = 0; index < await images.count(); index++) {
        await images.nth(index).scrollIntoViewIfNeeded();
    }
    await expect.poll(async () => images.evaluateAll((nodes) => nodes.filter((image) =>
        !(image as HTMLImageElement).complete || (image as HTMLImageElement).naturalWidth === 0).length), { timeout: 10_000 }).toBe(0);
    const broken = await images.evaluateAll((images) => images
        .filter((image) => !(image as HTMLImageElement).complete || (image as HTMLImageElement).naturalWidth === 0)
        .map((image) => (image as HTMLImageElement).currentSrc || (image as HTMLImageElement).src));
    expect(broken).toEqual([]);
}

test('landing and creator journey render without runtime, image, or responsive failures', async ({ page }) => {
    const runtimeFailures = captureRuntimeFailures(page);
    // Firefox can retain unfinished duplicate image requests after the visible
    // assets load. Certify the rendered page instead of global network idleness.
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(startCreateButton(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expectNoHorizontalOverflow(page);
    await expectLoadedVisibleImages(page);

    await startCreateButton(page).click();
    // The creator opens straight on the village choice.
    await expect(page.getByRole('heading', { name: 'Where your record begins' })).toBeVisible();
    const creatorProgress = page.getByRole('list', { name: 'Character creation progress' });
    await expect(creatorProgress.locator('[aria-current="step"]')).toHaveText('Village');
    const firstVillage = page.locator('.cc-village-card').first();
    const firstVillageBox = await firstVillage.boundingBox();
    const viewport = await visiblePageSize(page);
    expect(firstVillageBox, 'the first village choice must render').not.toBeNull();
    expect(viewport, 'the release-smoke project must define a viewport').not.toBeNull();
    expect(firstVillageBox!.y, 'the first village choice must start without scrolling')
        .toBeLessThan(viewport!.height);
    await firstVillage.click();
    await page.getByRole('button', { name: 'Choose bloodline' }).click();
    await page.locator('.cc-bloodline-card').first().click();
    await page.getByRole('button', { name: 'Choose avatar' }).click();
    await page.locator('.cc-avatar-card').first().click();
    await page.getByRole('button', { name: 'Preview shinobi' }).click();
    await page.getByRole('button', { name: 'Name and password' }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.locator('#cc-password')).toBeVisible();
    await expect(page.locator('#cc-confirm-password')).toBeVisible();
    await expect(page.locator('#cc-password-requirements')).toHaveText(
        'Use 8 to 128 characters with at least one letter and one number.',
    );
    await expectNoHorizontalOverflow(page);
    expect(runtimeFailures).toEqual([]);
});

test('phone and open-fold storage notice dismissal preserves landing actions', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-mobile', 'this geometry check runs in the mobile Chromium project');
    await page.addInitScript(() => localStorage.removeItem('shinobix:storage-notice-ack'));

    for (const viewport of [{ width: 390, height: 844 }, { width: 195, height: 422 }, { width: 852, height: 795 }]) {
        await page.setViewportSize(viewport);
        await page.goto('/');

        const notice = page.locator('.storage-notice');
        await expect(notice).toBeVisible();
        const actions = page.locator('#landing-home .landing-hero-actions .landing-cta');
        await expect(actions).toHaveCount(2);
        await expect(actions.last()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const measureActions = () => page.evaluate(() => {
            const notice = document.querySelector<HTMLElement>('.storage-notice')?.getBoundingClientRect();
            const actions = [...document.querySelectorAll<HTMLElement>('#landing-home .landing-hero-actions .landing-cta')]
                .map((element) => {
                    const rect = element.getBoundingClientRect();
                    return { label: element.textContent?.trim() ?? '', top: rect.top, bottom: rect.bottom };
                });
            return {
                actions,
                overlap: Boolean(notice && actions.some((action) => action.top < notice.bottom && action.bottom > notice.top)),
            };
        });

        const before = await measureActions();
        expect(before.actions).toHaveLength(2);
        expect(before.overlap).toBe(false);
        await page.getByRole('button', { name: 'Got it' }).click();
        await expect(notice).toHaveCount(0);

        const after = await measureActions();
        expect(after.actions.map((action) => action.label)).toEqual(before.actions.map((action) => action.label));
        for (let index = 0; index < before.actions.length; index++) {
            expect(Math.abs(after.actions[index].top - before.actions[index].top)).toBeLessThanOrEqual(1);
        }

        for (let index = 0; index < await actions.count(); index++) {
            const action = actions.nth(index);
            await action.scrollIntoViewIfNeeded();
            await expect(action).toBeInViewport();
            const receivesTap = await action.evaluate((element) => {
                const rect = element.getBoundingClientRect();
                return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === element;
            });
            expect(receivesTap, 'each landing action must remain tappable after dismissing the notice').toBe(true);
        }
    }
});

for (const viewport of [{ width: 842, height: 641 }, { width: 844, height: 390 }]) {
    test(`landing entry action clears the storage notice at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.route('**/api/**', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
        await page.goto('/');

        const enterWorld = page.getByTestId('start-create');
        const notice = page.locator('.storage-notice');
        await expect(enterWorld).toBeInViewport();
        await expect(notice).toBeVisible();
        const placement = await page.evaluate(() => {
            const button = document.querySelector<HTMLElement>('[data-testid="start-create"]')!;
            const notice = document.querySelector<HTMLElement>('.storage-notice')!;
            const action = button.getBoundingClientRect();
            const banner = notice.getBoundingClientRect();
            const hitTarget = document.elementFromPoint(action.left + action.width / 2, action.top + action.height / 2);
            return { actionBottom: action.bottom, noticeTop: banner.top, hitTarget: hitTarget === button };
        });
        expect(placement.actionBottom).toBeLessThanOrEqual(placement.noticeTop + 1);
        expect(placement.hitTarget).toBe(true);
        await enterWorld.click();
        await expect(page.getByRole('heading', { name: 'Where your record begins' })).toBeVisible();
    });

    test(`creator next step stays reachable in a short window at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.route('**/api/**', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
        await page.goto('/');
        await startCreateButton(page).click();

        const nextStep = page.getByRole('button', { name: 'Choose bloodline', exact: true });
        const notice = page.locator('.storage-notice');
        await expect(nextStep).toBeInViewport();
        await expect(notice).toBeVisible();
        const placement = await nextStep.evaluate((button) => {
            const rect = button.getBoundingClientRect();
            const banner = document.querySelector<HTMLElement>('.storage-notice')!.getBoundingClientRect();
            const hitTarget = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return { top: rect.top, bottom: rect.bottom, noticeTop: banner.top, hitTarget: hitTarget === button };
        });
        expect(placement.bottom).toBeLessThanOrEqual(placement.noticeTop + 1);
        expect(placement.top).toBeGreaterThan(0);
        expect(placement.hitTarget).toBe(true);
        await nextStep.click();
        await expect(page.getByRole('heading', { name: 'Your first jutsu kit' })).toBeVisible();
    });

    test(`account fields and submit action stay clear at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.route('**/api/**', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
        await page.goto('/');
        await startCreateButton(page).click();
        await page.locator('.cc-village-card').first().click();
        await page.getByRole('button', { name: 'Choose bloodline', exact: true }).click();
        await page.locator('.cc-bloodline-card').first().click();
        await page.getByRole('button', { name: 'Choose avatar', exact: true }).click();
        await page.locator('.cc-avatar-card').first().click();
        await page.getByRole('button', { name: 'Preview shinobi', exact: true }).click();
        await page.getByRole('button', { name: 'Name and password', exact: true }).click();

        const confirmation = page.locator('#cc-confirm-password');
        const consent = page.locator('.cc-legal-consent');
        const enterWorld = page.getByRole('button', { name: 'Enter the world', exact: true });
        await expect(confirmation).toBeVisible();
        await expect(consent).toBeVisible();
        const flow = await page.evaluate(() => {
            const confirmation = document.querySelector<HTMLElement>('#cc-confirm-password')!.getBoundingClientRect();
            const consent = document.querySelector<HTMLElement>('.cc-legal-consent')!.getBoundingClientRect();
            const action = document.querySelector<HTMLElement>('.cc-actions')!.getBoundingClientRect();
            return { confirmationBottom: confirmation.bottom, consentBottom: consent.bottom, actionTop: action.top };
        });
        expect(flow.confirmationBottom, 'the dock must not cover the confirmation field').toBeLessThanOrEqual(flow.consentBottom);
        // Touching normal-flow edges can differ by less than 0.001 CSS px in Firefox DOMRects.
        expect(flow.actionTop + 0.001, 'submit follows the readable consent text').toBeGreaterThanOrEqual(flow.consentBottom);

        // A fixed notice can cover a button that is already fully inside the
        // viewport. Conditional scrolling then does nothing (notably in Firefox).
        // Exercise the intended scroll-to-submit interaction before checking it.
        await enterWorld.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(enterWorld).toBeInViewport();
        const placement = await enterWorld.evaluate((button) => {
            const rect = button.getBoundingClientRect();
            const notice = document.querySelector<HTMLElement>('.storage-notice')!.getBoundingClientRect();
            const hitTarget = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return { actionBottom: rect.bottom, noticeTop: notice.top, hitTarget: hitTarget === button };
        });
        expect(placement.actionBottom, 'the scrolled submit action must clear the notice').toBeLessThanOrEqual(placement.noticeTop + 1);
        expect(placement.hitTarget).toBe(true);
    });
}

test('landing and creator have no serious WCAG A/AA axe violations', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const landing = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect(landing.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([]);

    await startCreateButton(page).click();
    await expect(page.getByRole('heading', { name: 'Where your record begins' })).toBeVisible();
    const creator = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect(creator.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([]);
});

// The sign-in gate is the screen every player meets before anything else, and
// it is the one route out of a lost session — so it gets the same accessibility
// bar as the landing, and its layout is asserted rather than assumed. It grew
// past the viewport once already: the container clipped its own overflow, and
// the password-recovery line fell off the bottom with no way to scroll to it.
test('the sign-in gate is reachable, complete, and accessible', async ({ page }) => {
    await page.addInitScript(() => {
        // A returning player with several shinobi — the tallest the card gets.
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({
            kaze: { token: 'e2e' }, rill: { token: 'e2e' },
        }));
        localStorage.setItem('shinobix:guestResume', 'e2e-resume');
        localStorage.setItem('shinobix:guestName', 'Wanderer');
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    await openLandingLogin(page);
    await expect(page.getByRole('heading', { name: 'Enter the village' })).toBeVisible();

    // Every door the capability probe reported is present and pressable.
    await expect(page.getByRole('button', { name: 'Continue as kaze' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Continue as wanderer \(guest character\)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play as a guest' })).toBeVisible();

    // The recovery route must be reachable, not merely present in the DOM.
    const recovery = page.getByText('Forgotten your password?');
    await recovery.scrollIntoViewIfNeeded();
    await expect(recovery).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const gate = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect(gate.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([]);
});

// A new visitor can start as a guest straight from the landing page, without
// finding the guest door under Log in. It opens the same guest-mode creator
// the gate does: no password fields, the guest note, and the same consent step.
test('landing offers guest play that opens the guest creator', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const guest = page.getByTestId('start-guest');
    await expect(guest).toBeVisible();
    await expect(guest).toHaveText('Play as a guest');
    // The two hero buttons are unchanged; guest play sits outside that row.
    await expect(page.locator('#landing-home .landing-hero-actions .landing-cta')).toHaveCount(2);

    await guest.click();
    await expect(page.getByRole('heading', { name: 'Where your record begins' })).toBeVisible();
    await page.locator('.cc-village-card').first().click();
    await page.getByRole('button', { name: 'Choose bloodline', exact: true }).click();
    await page.locator('.cc-bloodline-card').first().click();
    await page.getByRole('button', { name: 'Choose avatar', exact: true }).click();
    await page.locator('.cc-avatar-card').first().click();
    await page.getByRole('button', { name: 'Preview shinobi', exact: true }).click();
    await page.getByRole('button', { name: 'Name your shinobi', exact: true }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByText('You are playing as a guest', { exact: false })).toBeVisible();
    await expect(page.locator('#cc-password')).toHaveCount(0);
    await expect(page.locator('.cc-legal-consent')).toBeVisible();
    await expectNoHorizontalOverflow(page);
});

test('landing hides guest play when the server reports it unavailable', async ({ page }) => {
    let guestOpen = false;
    await page.route('**/api/player/capabilities', (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
            ok: true,
            // Registration stays open throughout. Only guest availability changes.
            capabilities: Object.fromEntries([
                'gameplay', 'gameplayMutations', 'registrations', 'googleSignIn',
                'villageWar', 'hushInfiltration', 'clanBoss',
                'clanBossParties', 'legacy', 'petBreedingStarts', 'weeklyBossGuardCycle',
            ].map((id): [string, object] => [id, { state: 'available', reason: 'available' }]).concat([
                ['guestPlay', guestOpen ? { state: 'available', reason: 'available' }
                    : { state: 'temporarily-unavailable', reason: 'configuration-unavailable' }],
            ])),
        }),
    }));
    const capabilities = () => page.waitForResponse('**/api/player/capabilities');
    const first = capabilities();
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(startCreateButton(page)).toBeVisible();
    expect((await (await first).json()).capabilities.guestPlay.state).toBe('temporarily-unavailable');
    const guest = page.getByTestId('start-guest');
    await expect(guest).toHaveCount(0);

    // Exercise the live refresh too. A button hidden throughout startup alone
    // would also pass if the client ignored every response.
    for (const available of [true, false]) {
        guestOpen = available;
        const refresh = capabilities();
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        expect((await (await refresh).json()).capabilities.guestPlay.state)
            .toBe(available ? 'available' : 'temporarily-unavailable');
        if (available) await expect(guest).toBeVisible();
        else await expect(guest).toHaveCount(0);
        await expect(startCreateButton(page)).toBeEnabled();
    }
});

// Signing up with Google is the longest new path in the app and the only one
// that crosses a redirect: Google bounces back to `/?gauth=…`, the client trades
// the ticket for a verdict, and a first-time Google user has to land in the
// creator with the password fields gone. Every link in that chain is somewhere
// different, so nothing but an end-to-end walk proves it holds together. The
// two network calls are stubbed; everything between them is the real client.
test('a first-time Google user lands in the creator and registers without a password', async ({ page }) => {
    await page.route('**/api/auth/google/claim', (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, needsSignup: true, suggestedName: 'Kaze', signupTicket: 'tkt-123' }),
    }));
    let registration: Record<string, unknown> | null = null;
    await page.route('**/api/player-auth', async (route) => {
        registration = route.request().postDataJSON() as Record<string, unknown>;
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, name: 'kaze', token: 'v2.e2e.token' }),
        });
    });
    // The nonce this browser generated before it was sent to Google.
    await page.addInitScript(() => sessionStorage.setItem('shinobix:googleNonce', 'nonce-from-this-browser'));

    // The creator can be ready while background asset requests are still active.
    // Assert the ticket cleanup and rendered creator below instead of network idle.
    await page.goto('/?gauth=signup&gticket=abc123', { waitUntil: 'domcontentloaded' });

    // The ticket is credential-shaped and must not survive in the address bar.
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect(page.getByRole('heading', { name: 'Where your record begins' })).toBeVisible();

    await page.locator('.cc-village-card').first().click();
    await page.getByRole('button', { name: 'Choose bloodline', exact: true }).click();
    await page.locator('.cc-bloodline-card').first().click();
    await page.getByRole('button', { name: 'Choose avatar', exact: true }).click();
    await page.locator('.cc-avatar-card').first().click();
    await page.getByRole('button', { name: 'Preview shinobi', exact: true }).click();

    // The step must not promise a password it will never ask for.
    await page.getByRole('button', { name: 'Name your shinobi', exact: true }).click();
    await expect(page.locator('#cc-name')).toHaveValue('Kaze');
    await expect(page.locator('#cc-password')).toHaveCount(0);
    await expect(page.locator('#cc-confirm-password')).toHaveCount(0);

    await page.locator('#cc-birth-year').selectOption('1995');
    await page.getByRole('button', { name: 'Enter the world', exact: true }).click();
    await expect.poll(() => registration).not.toBeNull();
    // The Google identity rides the server-side ticket, never the request body.
    expect(registration).toMatchObject({
        action: 'register-google',
        name: 'kaze',
        signupTicket: 'tkt-123',
        nonce: 'nonce-from-this-browser',
    });
    expect(registration).not.toHaveProperty('password');
});

test('footer policy links open public, responsive, accessible pages', async ({ page }) => {
    const runtimeFailures = captureRuntimeFailures(page);
    // Firefox can retain duplicate image requests after the visible page loads.
    // The storage notice and policy-link assertions below certify readiness.
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // The first-visit storage notice is intentionally fixed above the viewport
    // edge. Acknowledge it before exercising links that sit in the page footer;
    // mobile browsers correctly report the notice as the top pointer target.
    const storageNotice = page.getByRole('region', { name: 'Data storage notice' });
    await expect(storageNotice).toBeVisible();
    await storageNotice.getByRole('button', { name: 'Got it', exact: true }).click();
    await expect(storageNotice).toHaveCount(0);

    const policyNav = page.getByRole('navigation', { name: 'Legal and player policies' });
    await expect(policyNav.getByRole('link', { name: 'Terms', exact: true })).toBeVisible();
    await expect(policyNav.getByRole('link', { name: 'Privacy', exact: true })).toBeVisible();
    await expect(policyNav.getByRole('link', { name: 'Rules', exact: true })).toBeVisible();
    await expect(policyNav.getByRole('link', { name: 'Privacy request', exact: true })).toBeVisible();

    await policyNav.getByRole('link', { name: 'Terms', exact: true }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Shinobi Journey home' })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const termsAccessibility = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect(termsAccessibility.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))).toEqual([]);

    await page.goto('/privacy', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(runtimeFailures).toEqual([]);
});

test('themed alerts trap focus and restore the invoking control', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const opener = startCreateButton(page);
    await opener.focus();

    await page.evaluate(() => window.alert('Focus safety check'));
    const dialog = page.getByRole('alertdialog', { name: 'Notice' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'OK', exact: true })).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'OK', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');

    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
});

test('production error reporting stays lazy and fails open', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'one production-bundle assertion is sufficient');
    test.skip(!process.env.CI && (!sentryBundlePresent || !sentryBundleEnabled), 'local bundle was built without VITE_SENTRY_DSN; CI always exercises the enabled path');

    const sentryChunks: string[] = [];
    const envelopes: string[] = [];
    page.on('request', (request) => {
        if (/\/assets\/sentry-(?:runtime|vendor)-/.test(request.url())) sentryChunks.push(request.url());
    });
    await page.route('https://example.invalid/**', (route) => {
        envelopes.push(route.request().url());
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(startCreateButton(page)).toBeVisible();
    expect(sentryChunks).toEqual([]);

    await page.evaluate(() => {
        window.dispatchEvent(new ErrorEvent('error', {
            message: 'release-sentry-smoke',
            error: new Error('release-sentry-smoke'),
        }));
    });

    await expect.poll(() => sentryChunks.some((url) => url.includes('/assets/sentry-vendor-'))).toBe(true);
    await expect.poll(() => envelopes.length).toBeGreaterThan(0);
    await expect(startCreateButton(page)).toBeVisible();
});
