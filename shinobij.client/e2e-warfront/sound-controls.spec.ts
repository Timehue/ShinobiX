import { expect, test } from "@playwright/test";

const match = "/petvfx.html?rite=1&riteqa=1&petQuality=low&seed=23&ritespeed=0.3";

test("the sound switch follows mute without changing master volume", async ({ page }, info) => {
    const phone = info.project.name === "phone";
    test.skip(!phone && info.project.name !== "desktop");
    test.setTimeout(180_000);
    const start = phone ? { mute: "1", volume: "0.4" } : { mute: "0", volume: "0" };
    await page.addInitScript(({ mute, volume }) => {
        // Seed only the first visit so a reload reads the actual saved setting.
        if (localStorage.getItem("audioMuted") !== null) return;
        localStorage.setItem("audioMuted", mute);
        localStorage.setItem("audioVolume.v1", volume);
    }, start);
    await page.goto(match);
    await page.getByRole("button", { name: "Lock formation" }).click();
    await expect(page.getByTestId("wfr-stage-curtain")).toHaveClass(/is-open/, { timeout: 90_000 });

    const sound = page.getByRole("button", { name: /^Game sound/ });
    const check = async (mute: string) => {
        await expect(sound).toHaveAttribute("aria-pressed", String(mute === "0"));
        await expect(sound).toHaveText(mute === "1" ? "Game sound Off" : phone ? "Game sound On" : "Game sound 0%");
        expect(await page.evaluate(() => ({
            mute: localStorage.getItem("audioMuted"),
            volume: localStorage.getItem("audioVolume.v1"),
        }))).toEqual({ mute, volume: start.volume });
    };
    await check(start.mute);
    if (phone) await sound.tap();
    else await sound.press("Space");
    await check(phone ? "0" : "1");
    await page.reload();
    await page.getByRole("button", { name: "Lock formation" }).click();
    await expect(page.getByTestId("wfr-stage-curtain")).toHaveClass(/is-open/, { timeout: 90_000 });
    await check(phone ? "0" : "1");
    await sound.press("Enter");
    await check(start.mute);
    await expect(sound).toBeFocused();
});

test("sound and Skip to result have separate touch targets in a narrow replay", async ({ page }, info) => {
    test.skip(info.project.name !== "phone");
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(match + "&autostart=1");
    await expect(page.getByTestId("wfr-stage-curtain")).toHaveClass(/is-open/, { timeout: 90_000 });
    for (const name of ["Game sound", "Skip to result"]) {
        const button = page.getByRole("button", { name });
        await expect(button).toBeInViewport({ ratio: 1 });
        const hits = await button.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const xs = [r.left + 4, r.left + r.width / 2, r.right - 4];
            const ys = [r.top + 4, r.top + r.height / 2, r.bottom - 4];
            return r.width >= 48 && r.height >= 48 && xs.every(x => ys.every(y => el.contains(document.elementFromPoint(x, y))));
        });
        expect(hits).toBe(true);
    }
});
