import { expect, test, type Route } from "@playwright/test";
import { createFirstPactProgress, type FirstPactProgress } from "../../shared/first-pact-contract";
import { newJourney } from "../../shared/first-pact-journey";
import { PET_TACTICS_IDENTITIES } from "../../shared/pet-tactics-catalog";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const ROLES = ["defender", "sage", "tracker", "assassin", "defender", "assassin"] as const;
const TEMPLATES = ["standard-0", "standard-1", "standard-2", "standard-3", "standard-4", "rare-1"];
const rental = (index: number) => {
    const [templateId, name, element, rarity, role] = PET_TACTICS_IDENTITIES.find(([id])=>id===TEMPLATES[index])!;
    return { id: `rental-${index}-${templateId}`, templateId, name, rarity, level: 100, element, role,
        hp: 900, attack: 140, defense: 120, speed: 110, jutsus: [] };
};

function ownPet(id: string, role: string) {
    return { id, name: id, role, rarity: "rare", level: 90, xp: 0, maxLevel: 100, hp: 500, attack: 80, defense: 80, speed: 80, jutsus: [], unlockedForPve: true, happiness: 90 };
}

test("Orin's Stable Exhibition drafts four rentals through the squad dialog", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and phone certify the First Pact postgame");
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const save = uiAuditSave();
    save.character = { ...save.character, level: 100, pets: ["own-a", "own-b", "own-c", "own-d"].map((id, i) => ownPet(id, ROLES[i])), activePetId: "own-a" };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "firstPact"));

    const base = createFirstPactProgress(1_700_000_000_000);
    const progress: FirstPactProgress = {
        ...base, chapter: 4, mainStep: "complete", courtStanding: 1_600,
        flags: ["crossed-celestial-threshold", "first-pact-complete"],
        journey:{...newJourney(),veteran:true,veteranEntryChosen:true,scene:null,position:{area:'tournament-lobby',x:6,y:4},
            lobbyReturn:{position:newJourney().position,scene:null}},
        lastPosition: { x: 44, y: 43, district: base.lastPosition.district },
        stableQuest: { status: "complete", tournamentWins: 3, battleProofs: [] },
        finalTrial: { wins: 4, battleProofs: [] },
    };
    const pool = TEMPLATES.map((_, index) => rental(index));
    let exhibition: Record<string, unknown> | null = null;
    const bodies: Array<Record<string, unknown>> = [];
    await page.route("**/api/first-pact/state", async (route) => {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        bodies.push(body);
        if (body.action === "exhibition-start") {
            exhibition = { runId: "run-e2e", status: "drafting", round: 0, length: 7, pool, team: [], offered: null, nextRoundId: null };
        }
        if (body.action === "exhibition-draft") {
            const ids = body.petIds as string[];
            exhibition = { runId: "run-e2e", status: "active", round: 0, length: 7, pool: [], team: ids.map((id) => pool.find((pet) => pet.id === id)), offered: null, nextRoundId: "exhibition-1" };
        }
        return json(route, { ok: true, progress, ...(exhibition ? { exhibition } : {}) });
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole('heading',{name:/Tournament/i})).toBeVisible({timeout:30_000});
    await page.getByRole('button',{name:/Interact E/}).click();
    const squad=page.getByRole('dialog',{name:'Desk'});
    await squad.getByRole('button',{name:'Stable Exhibition'}).click();
    await expect(squad).toContainText('Draft four of the stable’s six rentals');
    await squad.getByRole('button',{name:'Start a draft'}).click();
    const rentals=squad.getByRole('group',{name:'Leads first, then reserves'}).getByRole('button');
    await expect(rentals).toHaveCount(6);
    await expect(rentals.first()).toContainText(pool[0].element+' · '+pool[0].role[0].toUpperCase()+pool[0].role.slice(1));
    await expect(rentals.nth(2)).toContainText('Lv 100');
    await expect.poll(()=>rentals.locator('img').evaluateAll(images=>
        images.filter(image=>image instanceof HTMLImageElement && image.naturalWidth>0).length)).toBe(6);
    const seal=squad.getByRole('button',{name:'Seal these four rentals'});
    await expect(seal).toBeDisabled();
    for (const i of [0,1,2,3]) await rentals.nth(i).click();
    await expect(rentals.nth(4)).toBeDisabled();
    await expect(rentals.first()).toContainText('Lead 1');
    await expect(rentals.nth(2)).toContainText('Reserve 1');
    await expect(squad.getByRole('status')).toContainText('4 of 4 selected');
    await squad.getByRole('button',{name:'Stable Exhibition'}).click();
    await expect(seal).toBeEnabled();
    await rentals.nth(1).click();
    await expect(rentals.nth(2)).toContainText('Lead 2');
    await expect(seal).toBeDisabled();
    await rentals.nth(1).click();
    await expect(rentals.nth(1)).toContainText('Reserve 2');
    expect(await squad.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.screenshot({path:testInfo.outputPath('draft.png')});
    await seal.click();
    await expect(squad.getByRole('button',{name:'Begin round'})).toBeEnabled();
    await expect(squad).toContainText('Exhibition round 1 of 7');
    expect(bodies.find((body) => body.action === "exhibition-draft")?.petIds).toEqual([0,2,3,1].map(i=>pool[i].id));
    await expect(rentals.nth(1)).toContainText('Lead 2');
    await expect(rentals.nth(1)).toContainText(pool[2].name);
    await page.screenshot({ path: testInfo.outputPath(`first-pact-exhibition-${testInfo.project.name}.png`), fullPage: true });
    expect(pageErrors).toEqual([]);
});
