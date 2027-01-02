import { expect, test, type Page } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";
import { CLAN_WAR_RULES, createClanWarCampaign, projectClanWarCampaign } from "../../shared/clan-war-campaign";
import { NPC_CLAN_NAMES } from "../../shared/npc-clan-names";

const clan = "Snow Reed";
const rival = NPC_CLAN_NAMES[0];
const members = ["AuditNinja", "Juniper", "Tarn", "Pine"].map(name => ({ name, level: 52 }));

async function council(page: Page) {
    const save = uiAuditSave();
    save.character = { ...save.character, clan, honorSeals: 320, clanFounder: false };
    const live = await installUiAuditRuntime(page, save);
    await page.route("**/api/save/clan-snowreed", route => route.fulfill({ json: {
        name: clan, members, founderName: members[0].name, roleOverrides: {}, village: "Stormveil Village",
    } }));
    return live;
}

async function openCouncil(page: Page) {
    await page.goto("/#/shinobiCouncil", { waitUntil: "domcontentloaded" });
    const tab = page.getByRole("button", { name: "Clan Battles", exact: true });
    await expect(tab).toBeVisible();
    const hint = page.locator(".screen-hint-dismiss");
    if (await hint.isVisible()) await hint.click();
    return tab;
}

function campaignRow(phase: "preparing" | "active") {
    const now = Date.now();
    const campaign = createClanWarCampaign({
        now: phase === "preparing" ? now : now - CLAN_WAR_RULES.preparationMs,
        instanceId: "cw2-council-review",
        rosters: [{ clan, members }, { clan: rival, members: ["Bay", "Leaf", "Pebble", "Bough"].map(name => ({ name, level: 48 })) }],
        sectors: Array(6).fill(12), offsets: Array(6).fill(0),
        modes: ["pet1v1", "tilecards", "pvp1v1", "pvp1v1", "pet1v1", "tilecards"],
    });
    if (phase === "active") campaign.scores = { [clan]: 420, [rival]: 230 };
    return {
        id: "winter-road", clans: [rival, clan], villages: {}, hp: { [clan]: 1000, [rival]: 1000 },
        startedAt: campaign.declaredAt, updatedAt: now, declaredBy: "auditninja",
        pendingChallenges: [], completedChallenges: [],
        campaignView: projectClanWarCampaign(campaign, clan, "auditninja", now),
    };
}

test("the council preserves a paid declaration through a missing receipt and shows the confirmed balance", async ({page}) => {
    const live = await council(page);
    const calls: Array<{ requestId: string; toClan: string; funding: string }> = [];
    let officeOnline = false;
    let active: ReturnType<typeof campaignRow> | undefined;
    await page.route("**/api/clan/war/list", route => route.fulfill({
        json: { wars: !officeOnline ? [{id:"incomplete"}] : active ? [active] : [] },
    }));
    await page.route("**/api/clan/war/declare", async route => {
        calls.push(route.request().postDataJSON());
        if (calls.length === 1) return route.fulfill({ json: { war: { id:"winter-road" } } });
        active = campaignRow("preparing");
        const character = { ...live.serverSave().character, honorSeals: 220 };
        const _saveVersion = live.currentVersion() + 1;
        live.commitServerCharacter(character, _saveVersion);
        return route.fulfill({ json: { war: active, character, _saveVersion } });
    });
    const tab = await openCouncil(page);
    await expect(page.getByText(/Live clan-war data is temporarily unavailable/)).toBeVisible();
    await expect(page.getByText("No active clan wars.")).toHaveCount(0);
    await tab.click();
    const declare = page.getByRole("button", { name: "Declare Clan War" });
    const retry = page.getByRole("button", { name:"Retry war list" });
    await expect(retry).toBeVisible();
    await expect(declare).toHaveCount(0);
    officeOnline = true;
    await retry.click();
    await page.getByLabel("Enemy clan").selectOption(rival);
    const confirm = page.getByRole("alertdialog", {name:"Confirm"});
    const seals = page.locator(".left-currency-row").filter({hasText:"Honor Seals"}).locator(".left-currency-value").first();
    await declare.click();
    await expect(confirm).toContainText("your personal Seals");
    await confirm.getByRole("button",{name:"Cancel"}).click();
    await expect(declare).toBeEnabled();
    expect(calls).toHaveLength(0);
    for (let attempt = 1; attempt <= 2; attempt++) {
        await declare.click();
        await confirm.getByRole("button",{name:"Confirm"}).click();
        if (attempt === 1) {
            await expect(page.getByRole("alert").filter({hasText:/may not have gone through/})).toBeVisible();
            await expect(declare).toBeEnabled();
            if (await seals.count()) await expect(seals).toHaveAttribute("title","320");
        }
    }
    await expect(page.getByRole("region", { name: "Clan war campaign" })).toContainText("Fighting begins");
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[1]).toMatchObject({ toClan:rival, funding:"personal", requestId:expect.any(String) });
    if ((page.viewportSize()?.width ?? 0) >= 1200 || await seals.count()) {
        await expect(seals).toHaveAttribute("title", "220");
    }
    await page.getByRole("button",{name:"Active wars",exact:true}).click();
    await expect(page.locator(".council-war-card")).toContainText("Preparation");
    await expect(page.locator(".council-war-card")).not.toContainText("HP");
    expect(live.saveConflictCount()).toBe(0);
});

test("current clan campaigns use War Points in both council tabs",async ({page}) => {
    await council(page);
    const war = campaignRow("active");
    await page.route("**/api/clan/war/list", route => route.fulfill({ json: { wars:[war] } }));
    const tab = await openCouncil(page);
    const card = page.locator(".council-war-card");
    await expect(card).toContainText("Campaign ends");
    await expect(card.locator(".council-mine")).toContainText("420 War Points");
    await expect(card).toContainText("230 War Points");
    await expect(card.getByRole("meter")).toHaveCount(0);
    await tab.click();
    await expect(page.locator(".clan-campaign-score strong")).toHaveText(["420","230"]);
});

test("older clan wars count both queues and release the partner slot on leaving",async ({page}) => {
    await council(page);
    const now = Date.now();
    const base = { status:"pending", createdAt:now, expiresAt:now + 3600000 };
    const queued = { ...base, mode:"pvp2v2", id:"defend", fromClan:rival, fromPlayer:"", acceptedPlayer:"auditninja" };
    const war = {
        id:"old-road", clans:[rival,clan], villages:{}, hp:{[clan]:870,[rival]:940},
        startedAt: now, updatedAt:now, declaredBy:"auditninja", completedChallenges:[],
        pendingChallenges:[
            queued,
            { ...base, id:"open", mode:"pvp1v1", fromClan:rival, fromPlayer:"" },
            { ...base, id:"partner", mode:"pet2v2", fromClan:clan, fromPlayer:"Juniper", fromPlayer2:"AuditNinja" },
        ],
    };
    const actions: object[] = [];
    await page.route("**/api/clan/war/list", route => route.fulfill({json:{wars:[war]}}));
    await page.route("**/api/clan/war/challenge", route => {
        actions.push(route.request().postDataJSON());
        queued.acceptedPlayer = "";
        war.updatedAt++;
        return route.fulfill({json:{war, challenge:queued}});
    });
    const tab = await openCouncil(page);
    const card = page.locator(".council-war-card");
    await expect(card.getByRole("meter")).toHaveCount(2);
    await expect(card).toContainText("870");
    await tab.click();
    await expect(page.getByRole("button",{name:"Slot cap reached"})).toBeDisabled();
    const accept = page.getByRole("button",{name:"Accept",exact:true});
    await expect(accept).toBeDisabled();
    await page.getByRole("button",{name:/Leave accept queue/}).click();
    await expect(accept).toBeEnabled();
    expect(actions).toEqual([{ action:"leave-accept", warId:war.id, challengeId:queued.id }]);
    for (const mode of ["pvp2v2","pet2v2"]) {
        await page.getByLabel("Challenge mode").selectOption(mode);
        await expect(page.getByRole("button",{name:"Open 2v2 queue"})).toBeEnabled();
        await expect(page.getByText(/A clanmate has to join/)).toBeVisible();
    }
    await page.getByLabel("Challenge mode").selectOption("pvp1v1");
    await expect(page.getByRole("button",{name:"Send challenge"})).toBeEnabled();
});

test("Arena District opens the scored Clan Battles tab with the current campaign", async ({ page }) => {
    const runtime = await council(page);
    const war = campaignRow("active");
    await page.route("**/api/clan/war/list", route => route.fulfill({ json: { wars: [war] } }));
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Arena District" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "arenaDistrict");
    await page.getByRole("button", { name: "Clan War", exact: true }).click();
    await expect(page.getByRole("button", { name: /\+(25|50|100)$/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Open Clan Battles" }).click();
    await expect(page.getByRole("button", { name: "Clan Battles", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".clan-campaign-score strong")).toHaveText(["420", "230"]);
});
