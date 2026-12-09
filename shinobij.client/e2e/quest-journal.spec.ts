import { expect, test } from "@playwright/test";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

// The World Quests journal (Missions). Its cards once ran one per row at full
// width, which cropped each 3:2 painting to a strip and set the small print at
// 10px. These cases hold the column layout, the whole painting and the state
// label at desktop and phone widths.

const place = { sector: 104, sectorName: "Saltstair Landing", name: "Tide Office" };
const line = (id: string, title: string, state: string, extra: Record<string, unknown> = {}) => ({
    id, series: "coast-war", title, world: "coast", marks: 1, stages: 5, state, needLevel: 75, needMarks: 0,
    giver: "tide-clerk", giverName: "The Tide Clerk", ...extra,
});
const footingTalk = [
    { speaker: "Urabe", face: "pilgrim", text: "Come down to the slip." },
    { speaker: "Orito", text: "Then sign here." },
];
const lines = [
    line("first-footing", "The Crossing War: First Footing", "done", { art: "first-footing", note: "Finished", talk: footingTalk.slice(-1) }),
    line("found-the-landing", "The Crossing War: Found the Landing", "ready", { art: "found-the-landing", note: "It is done. Take what you earned.", gearChance: 20 }),
    line("split-keel", "The Crossing War: Split Keel", "active", { art: "split-keel", gearChance: 20,
        stage: { index: 2, kind: "gather", text: "Cut pitch pine along the Saltstair and bring it to the slip bench.", place,
            need: { itemId: "pitch-pine", name: "Pitch Pine", have: 7, count: 12 } } }),
    line("shuttered-boat", "The Crossing War: The Shuttered Boat", "open", { art: "shuttered-boat", offerAt: place, note: "The Tide Clerk offers this at Tide Office, Saltstair Landing." }),
    line("bitter-tide", "The Crossing War: Bitter Tide", "locked", { art: "bitter-tide", reason: "quests", note: "An earlier quest comes first.", gearChance: 20 }),
    line("mirror-hold", "The Crossing War: Mirror Hold", "locked", { art: "mirror-hold", reason: "quests", note: "An earlier quest comes first.", gearChance: 20 }),
    line("round-1", "Saltstair Rounds: Nets and Lines", "open", { series: "coast-rounds", offerAt: place, note: "The Tide Clerk offers this at Tide Office, Saltstair Landing." }),
    line("tale-1", "The Lamp Keeper's Debt", "locked", { series: "coast-tales", reason: "level", needLevel: 80, note: "For shinobi of level 80 or higher." }),
];

test("the quest journal lays its cards in columns with whole paintings and a state on each", async ({ page }, info) => {
    // One column on a phone, two on a tablet, three on a desktop. The phone crop follows the stylesheet's 520px rule.
    const width = page.viewportSize()!.width, phone = width <= 520;
    const save = uiAuditSave();
    save.character = { ...save.character, level: 90 };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "missions"));
    await page.route("**/api/quests/lines", route => {
        const action = route.request().postDataJSON()?.action;
        if (action === "recall") return route.fulfill({ json: { ok: true, backdrop: "first-footing", talk: footingTalk } });
        return route.fulfill({ json: { ok: true, marks: 3, lines, sites: [], coast: { level: 90, boat: true, region: 1 } } });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const tab = page.locator("#mission-tab-wandering"), journal = page.locator(".quest-lines--journal");
    // The quest cards only: the coast records above them (Faction standing, the Tide Run) reuse the card frame.
    const card = journal.locator(".quest-line-card:not(.coast-record-card)");
    // A level-90 save on a real village is owed story scenes, which open over the hall. Skip them.
    await expect(async () => {
        const skip = page.getByRole("button", { name: /^Skip/ }).first();
        if (await skip.isVisible()) await skip.click({ timeout: 2000 });
        else if (await tab.isVisible()) await tab.click({ timeout: 2000 });
        await expect(card.first()).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 40_000 });
    await expect(card).toHaveCount(lines.length);

    const quests = journal.getByRole("region", { name: "Quests", exact: true });
    const columns = await quests.evaluate(group => getComputedStyle(group).gridTemplateColumns.split(" ").length);
    expect(columns).toBe(phone ? 1 : width < 1000 ? 2 : 3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    // Each painting is shown at its own shape (3:2, or 16:9 on a phone), edge to edge in its card.
    const painting = card.first().locator(".quest-line-scene");
    await expect.poll(() => painting.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const [art, frame] = [await painting.boundingBox(), await card.first().boundingBox()];
    expect(art!.width / art!.height).toBeCloseTo(phone ? 16 / 9 : 3 / 2, 1);
    expect(Math.abs(art!.width - frame!.width)).toBeLessThanOrEqual(3);

    // The state reads at a glance, and the title is one piece of text with its series set above the name.
    await expect(card.locator(".quest-line-state")).toHaveText(["Finished", "Ready to claim", "Under way", "On offer", "Locked", "Locked", "On offer", "Locked"]);
    await expect(card.nth(4).locator("strong").first()).toHaveText("The Crossing War: Bitter Tide");
    await expect(card.nth(4).getByText("An earlier quest comes first.", { exact: true })).toBeVisible();
    await expect(card.first().getByText("Finished", { exact: true })).toHaveCount(1);
    for (const selector of [".mh-fetch-meta", ".quest-line-reward"])
        expect(await card.nth(4).locator(selector).first().evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12);

    // A quest's actions stay on its card and remain full touch targets.
    const claim = card.nth(1).getByRole("button", { name: "Claim reward", exact: true });
    await claim.scrollIntoViewIfNeeded();
    expect((await claim.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await card.first().getByRole("button", { name: "Hear it again" }).click();
    const scene = page.getByRole("dialog", { name: "The Crossing War: First Footing visual novel scene" });
    for (const [speaker, id] of [["Urabe", "slip-boatwright"], ["Orito", "record-keeper"]]) {
        const actor = scene.locator(".cvn-actor.is-speaking");
        await expect(actor.locator("figcaption")).toHaveText(speaker);
        const image = actor.locator(`img[src*="/portraits/cinematic/coast/${id}-v1.webp"]`);
        await expect(image).toBeVisible();
        expect(await image.evaluate(async (img: HTMLImageElement) => {
            await img.decode();
            return [img.naturalWidth, img.naturalHeight];
        })).toEqual([733, 1100]);
        await scene.screenshot({ path: info.outputPath(`${id}.png`), animations: "disabled" });
        if (speaker === "Urabe") await scene.getByRole("button", { name: "Next", exact: true }).click();
    }
});
