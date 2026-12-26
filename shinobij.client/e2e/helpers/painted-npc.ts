import { expect, type Locator } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import versions from "../../src/data/painted-npcs.json" with { type: "json" };

/** A room must keep the selected starter across the first paint and movement.
 * Verify the file selected by the actual browser, including its resolution. */
export async function expectPaintedStarter(figure: Locator, kind: string, responses: Set<string>) {
    expect(kind).toMatch(/^starter-(one|two)$/);
    const folder = "/sector-starters/" + kind.slice(8) + "/";
    const received = () => [...responses].map(value => new URL(value, "http://localhost").pathname)
        .filter(path => path.startsWith(folder));
    await expect(figure).toHaveAttribute("data-sheet", new RegExp("^" + folder + "[a-f0-9]{64}\\.webp$"));
    const sheet = (await figure.getAttribute("data-sheet"))!;
    const file = received().find(path => path.endsWith(".json"));
    expect(file).toBeDefined();
    const model = JSON.parse(await readFile(resolve("public", file!.slice(1)), "utf8"));
    expect(received()).toContain(sheet);
    expect(model.banks).toHaveLength(8);
    for (const view of model.banks) {
        for (const gait of ["idle", "walk", "run"]) {
            expect(folder + view[gait].url).toBe(sheet);
            expect(view[gait].count).toBe(gait === "idle" ? 4 : 8);
        }
    }
    await expect(figure.locator("canvas")).toHaveAttribute("width", String(model.banks[0].idle.cell[0]));
    return { sheet, model, revision: file!.slice(folder.length, -5) };
}

/** Check the actual actor's page and the network response, even in a crowd
 * where a different actor might have requested the expected costume. */
export async function expectPaintedNpc(figure: Locator, kind: string, responses?: Set<string>) {
    expect(Object.hasOwn(versions, kind), kind).toBe(true);
    const file = kind + ".webp?v=" + versions[kind as keyof typeof versions];
    const paths = ["idle", "motion", "motion-1x"].map(folder => "/world-figures/painted/" + folder + "/" + file);
    await expect.poll(() => figure.getAttribute("data-sheet"), { timeout: 20_000 }).toEqual(expect.stringContaining(file));
    const visible = await figure.getAttribute("data-sheet");
    expect(paths).toContain(visible);
    if (responses) expect([...responses].some(url => url.endsWith(visible!)), visible!).toBe(true);
    const pixels = await figure.locator("canvas").evaluate(el => {
        const context = (el as HTMLCanvasElement).getContext("2d")!;
        return context.getImageData(0, 0, 144, 144).data.filter((a, index) => index % 4 === 3 && a >= 128).length;
    });
    expect(pixels).toBeGreaterThan(1600);
    return versions[kind as keyof typeof versions];
}
