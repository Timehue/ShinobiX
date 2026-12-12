import { expect } from '@playwright/test';
import { worldPositionModel } from '../../shared/continuous-world-layout';
import { sectorExits } from '../../shared/sector-links';
import { test } from './helpers/reconnecting-request';
import { openWorld, seedWorldActor } from './helpers/world-actor';

test("Find people releases the sheet and walks the neighboring road to Ihara", async ({ page, request, context }) => {
    test.setTimeout(150_000);
    const model = worldPositionModel();
    const road = sectorExits(48).find(exit => exit.destinationSector === 50)!;
    const start = model.fallback(48, road.tile)!;
    const actor = await seedWorldActor(request, context, start, model.location(start), {
        character: { level: 20, starterCardsClaimed: false },
    });
    await openWorld(page);
    const field = page.locator(".continuous-world-map > canvas[tabindex]");
    await expect(field).toHaveAttribute("data-world-sector", "48");
    await expect(page.locator('[data-npc-look="chronicle-scribe"]')).toHaveCount(0);
    const shortcuts: string[] = [];
    page.on("request", req => { if (req.url().endsWith("/api/player/travel")) shortcuts.push(req.url()); });
    await page.getByRole("button", { name: /^Sector info/ }).click();
    await page.getByRole("button", { name: "Find people", exact: true }).click();
    await page.getByRole("dialog", { name: "Find people" }).getByRole("button", { name: /Scribe Ihara/ }).click();
    await expect(field).toHaveAttribute("data-world-sector", "50", { timeout: 90_000 });
    await expect(page.locator('[data-npc-look="chronicle-scribe"]')).toHaveCount(1);
    expect(shortcuts).toEqual([]);
    const reply = await request.get("/api/player/world-move", { headers: actor.headers });
    expect((await reply.json()).sector).toBe(50);
});
