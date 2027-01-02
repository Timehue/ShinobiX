import { expect, test, type Page } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

// The Training Hall's jutsu library carries the same grid/list switch as the
// Profile's learned-jutsu page. Phones used to be locked to a one-column list;
// now either view works at every width, and the choice is remembered.

const columns = (page: Page) => page.locator(".jutsu-training-screen .technique-grid").evaluate(
    (grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length,
);

test("the Jutsu Hall library switches between grid and list and remembers the choice", async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await expectUiAuditBoot(page, runtime, "jutsuTraining");

    const toggle = page.getByRole("group", { name: "Library view" });
    const gridButton = toggle.getByRole("button", { name: "Grid view" });
    const listButton = toggle.getByRole("button", { name: "List view" });
    await expect(toggle).toBeVisible();
    const library = page.locator(".jutsu-training-screen .technique-grid");
    await expect(library.locator(".technique-card").first()).toBeVisible();

    await gridButton.click();
    await expect(gridButton).toHaveAttribute("aria-pressed", "true");
    await expect(library).toHaveClass(/is-grid-view/);
    expect(await columns(page), "grid view lays the cards out side by side").toBeGreaterThanOrEqual(2);
    // In grid view the art sits above the name, not beside it.
    const card = library.locator(".technique-card").first();
    const thumb = await card.locator(".technique-thumb").boundingBox();
    const name = await card.locator(".technique-name").boundingBox();
    expect(thumb && name && name.y >= thumb.y + thumb.height - 1, "the name sits under the art").toBe(true);
    await library.screenshot({ path: testInfo.outputPath("library-grid.png") });
    expect(await sidewaysScroll(page), "grid view never scrolls the page sideways").toBeLessThanOrEqual(1);
    expect(await nameCollisions(page), "names stay clear of the AP badge and the info button").toEqual([]);

    await listButton.click();
    await expect(listButton).toHaveAttribute("aria-pressed", "true");
    await expect(library).toHaveClass(/is-list-view/);
    expect(await columns(page), "list view is one row per jutsu").toBe(1);
    const rowThumb = await card.locator(".technique-thumb").boundingBox();
    const rowName = await card.locator(".technique-name").boundingBox();
    expect(rowThumb && rowName && rowName.x >= rowThumb.x + rowThumb.width - 1, "the name sits beside the art").toBe(true);
    await library.screenshot({ path: testInfo.outputPath("library-list.png") });
    expect(await sidewaysScroll(page), "list view never scrolls the page sideways").toBeLessThanOrEqual(1);
    expect(await nameCollisions(page), "names stay clear of the AP badge and the info button").toEqual([]);

    // The choice survives a reload. Both directions, because the first-visit
    // default differs by width (list on phones, grid wider), so a single
    // direction passes without storage on half the projects.
    const pressed = (name: string) => page.getByRole("group", { name: "Library view" }).getByRole("button", { name });
    await page.reload();
    await expect(pressed("List view")).toHaveAttribute("aria-pressed", "true");
    await pressed("Grid view").click();
    await page.reload();
    await expect(pressed("Grid view")).toHaveAttribute("aria-pressed", "true");

    // At both sizes the last letters of a technique used to open its details.
    for (const viewport of [{ width: 320, height: 568 }, { width: 768, height: 1024 }]) {
        await page.setViewportSize(viewport);
        await expect(library.locator(".technique-info-btn").first()).toBeVisible();
        expect(await nameCollisions(page), `title hit areas at ${viewport.width}px`).toEqual([]);
    }
});

const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// The painted question mark only covers part of the button. Check its
// entire hit area against every line, including a long name that wraps.
function nameCollisions(page: Page) {
    return page.evaluate(() => {
        const found: string[] = [];
        const cards = document.querySelectorAll<HTMLElement>(".jutsu-training-screen .technique-card-slot");
        for (const [index, slot] of Array.from(cards).entries()) {
            const name = slot.querySelector<HTMLElement>(".technique-name")!;
            const targets = [".technique-cost", ".technique-info-btn"];
            const check = () => {
                const range = document.createRange();
                range.selectNodeContents(name);
                const lines = Array.from(range.getClientRects());
                for (const selector of targets) {
                    const button = slot.querySelector<HTMLElement>(selector)!;
                    if (!button.getClientRects().length) continue;
                    const box = button.getBoundingClientRect();
                    if (lines.some(line => line.right > box.left && line.left < box.right
                        && line.bottom > box.top && line.top < box.bottom)) {
                        found.push(`${name.textContent} overlaps ${selector}`);
                    }
                }
            };
            check();
            if (index !== 0) continue;
            const original = name.textContent;
            try {
                name.textContent = "Thousand Crimson Mirror Hallucination Nightmare Rupture Technique";
                check();
            } finally {
                name.textContent = original;
            }
        }
        return found;
    });
}
