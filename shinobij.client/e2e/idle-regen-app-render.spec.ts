import { expect, test, type Page } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

// Idle regen ticks once a second for as long as a vital is below its maximum
// (up to 30 minutes after a fight). It used to setCharacter in App, so the whole
// App tree rendered every second. The tick now writes to lib/idle-vitals-store
// and only the components that show vitals follow it.
//
// React reports every commit to a devtools hook when one exists before React
// loads, in production builds too. The hook below walks the fibers a commit
// actually re-rendered (the same walk React DevTools does) and counts them.

const WINDOW_MS = 12_000;
// App is the one component with hundreds of hooks; the next largest has far fewer.
const APP_HOOKS_AT_LEAST = 150;

type RenderCounts = { commits: number; appRenders: number; components: number; largest: number };

async function installRenderCounter(page: Page) {
    await page.addInitScript((appHooks) => {
        const counts = { commits: 0, appRenders: 0, components: 0, largest: 0 };
        type Fiber = { tag: number; flags: number; alternate: Fiber | null; child: Fiber | null; sibling: Fiber | null; memoizedState: { next: unknown } | null };
        const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]); // function, class, forwardRef, memo, simple memo
        const hookCount = (fiber: Fiber) => {
            let hooks = 0;
            for (let hook = fiber.memoizedState as { next: unknown } | null; hook && typeof hook === 'object' && 'next' in hook && hooks < 2_000; hook = hook.next as { next: unknown } | null) hooks += 1;
            return hooks;
        };
        const visit = (fiber: Fiber, commit: { components: number; app: boolean }) => {
            if (COMPONENT_TAGS.has(fiber.tag) && (fiber.flags & 1) === 1) {
                commit.components += 1;
                if (fiber.tag === 0 && !commit.app && hookCount(fiber) >= appHooks) commit.app = true;
            }
            // A subtree React skipped keeps the same child pointer as before the commit.
            if (fiber.alternate && fiber.alternate.child === fiber.child) return;
            for (let child = fiber.child; child; child = child.sibling) visit(child, commit);
        };
        Object.assign(window, {
            __renderCounts: counts,
            __REACT_DEVTOOLS_GLOBAL_HOOK__: {
                supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE() { }, onScheduleFiberRoot() { },
                onCommitFiberUnmount() { }, onPostCommitFiberRoot() { }, setStrictMode() { },
                onCommitFiberRoot(_id: number, root: { current: Fiber }) {
                    const commit = { components: 0, app: false };
                    visit(root.current, commit);
                    counts.commits += 1;
                    counts.components += commit.components;
                    counts.largest = Math.max(counts.largest, commit.components);
                    if (commit.app) counts.appRenders += 1;
                },
            },
        });
    }, APP_HOOKS_AT_LEAST);
}

const readCounts = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __renderCounts: RenderCounts }).__renderCounts }));
const hpShown = (page: Page) => page.locator('.left-profile-card .left-profile-stat').first().evaluate(row => Number((row.textContent ?? '').match(/HP (\d+)\//)?.[1]));

async function idleWindow(page: Page, vitals: 'full' | 'regenerating') {
    const save = uiAuditSave();
    const { maxHp, maxChakra, maxStamina } = save.character;
    const share = vitals === 'regenerating' ? 0.5 : 1;
    save.character = { ...save.character, hp: Math.floor(maxHp * share), chakra: Math.floor(maxChakra * share), stamina: Math.floor(maxStamina * share) };
    await installRenderCounter(page);
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, 'village');
    await expect(page.locator('.left-profile-card .left-profile-stat').first()).toContainText('HP ');
    // Let boot-time loads and their renders finish before the window opens.
    await page.waitForTimeout(6_000);
    const hpBefore = await hpShown(page);
    const versionBefore = runtime.currentVersion();
    const before = await readCounts(page);
    await page.waitForTimeout(WINDOW_MS);
    const after = await readCounts(page);
    const hpAtWindowEnd = await hpShown(page);
    // A key press makes App catch up at once, so the handlers behind it see the live vitals.
    await page.keyboard.press('Shift');
    const onKeyPress = await readCounts(page);
    return {
        appRendersOnKeyPress: onKeyPress.appRenders - after.appRenders,
        commits: after.commits - before.commits,
        appRenders: after.appRenders - before.appRenders,
        components: after.components - before.components,
        hpGained: hpAtWindowEnd - hpBefore,
        savesWritten: runtime.currentVersion() - versionBefore,
    };
}

test('idle regen updates the vitals rows without re-rendering App', async ({ browser }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'render counts, not layout; one browser proves it');
    test.setTimeout(90_000);
    const measure = async (vitals: 'full' | 'regenerating') => {
        // Two isolated contexts, so the two saves never share browser storage.
        const context = await browser.newContext({ ...info.project.use.contextOptions, baseURL: info.project.use.baseURL, viewport: { width: 1366, height: 768 } });
        try { return await idleWindow(await context.newPage(), vitals); } finally { await context.close(); }
    };
    const [full, regenerating] = await Promise.all([measure('full'), measure('regenerating')]);
    const seconds = WINDOW_MS / 1000;
    console.log(`[idle-regen] ${seconds}s idle at full vitals: ${JSON.stringify(full)}`);
    console.log(`[idle-regen] ${seconds}s idle while regenerating: ${JSON.stringify(regenerating)}`);
    await info.attach('idle-regen-render-counts.json', { body: JSON.stringify({ windowSeconds: seconds, full, regenerating }, null, 2), contentType: 'application/json' });

    // The vitals row really is ticking: one step a second, give or take a tick at the window's edges.
    expect(regenerating.hpGained).toBeGreaterThan(0);
    expect(regenerating.commits).toBeGreaterThanOrEqual(seconds - 2);
    expect(full.hpGained).toBe(0);
    // ...and App renders no more often than it does with nothing regenerating.
    // Two renders of slack cover the one catch-up App is allowed every 15 s.
    expect(regenerating.appRenders).toBeLessThanOrEqual(full.appRenders + 2);
    expect(regenerating.appRendersOnKeyPress).toBeGreaterThanOrEqual(1);
    expect(full.appRendersOnKeyPress).toBe(0);
    // Regen alone never writes a save.
    expect(regenerating.savesWritten).toBe(0);
});
