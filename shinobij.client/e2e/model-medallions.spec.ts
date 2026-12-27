import { test, expect } from "@playwright/test";
import { installBattleModel } from "./helpers/battle-model";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

test("Make Model only offers owned medallions and binds the choice to the portrait check", async ({page}, info) => {
    test.setTimeout(120_000);
    const fitted = await installBattleModel(page, false, "axe");
    fitted.deliver();
    const save = uiAuditSave();
    save.character = { ...save.character, patreon: { active: true, tier: "shinobi-supporter" },
        avatarImage:"/starter-avatar-two.webp?v=2",
        inventory: ["sword-medallion","war-fan-medallion","twin-daggers-medallion"], itemStacks: [{itemId:"axe-medallion",count:2}] };
    const runtime = await installUiAuditRuntime(page, save);
    const token = "085f2011-5fd8-41cc-b912-b15a4564d569";
    const job = {id:"axe-create",month:"2026-12",state:"queued",combatWeapon:"axe"};
    let starts = 0, checks = 0, equips = 0, finished = false;
    await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
        obstaclesEnabled:true, modelArtBase:"/fixture-art", worldModelCreationAvailable:true,
    }}));
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => {
        const recent = new URL(route.request().url()).searchParams.get("recent");
        return route.fulfill({json:finished ? {
            models:[{...fitted.model,month:job.month,combatWeapon:"axe"}], before:null,
            ...(recent === job.id ? {recentAssetId:fitted.model.assetId} : {}),
        } : {models:[], before:null, ...(starts ? {pending:job} : {creationAvailable:true})}});
    });
    await page.route("**/api/avatar-model/equip?snapshot=1", route => {
        expect(route.request().postDataJSON()).toEqual({assetId:fitted.model.assetId});
        equips++;
        const character = {...runtime.serverSave().character,playerModel:fitted.model,playerModelSlots:[fitted.model,null]};
        runtime.commitServerSave({character},102);
        return route.fulfill({json:{character,_saveVersion:102,playerModel:fitted.model}});
    });
    await page.route("**/api/avatar-model/read", route => {
        expect(route.request().postDataJSON()).toEqual({combatWeapon:"axe"});
        checks++;
        return route.fulfill({json:{state:"ready",summary:"Hooded traveller",readToken:token}});
    });
    await page.route("**/api/avatar-model/jobs", route => {
        expect(route.request().postDataJSON()).toEqual({readToken:token,idempotencyKey:token});
        starts++;
        return route.fulfill({status:202,json:{jobId:job.id}});
    });
    await page.route("**/api/avatar-model/jobs/axe-create", route => route.fulfill({json:job}));
    await expectUiAuditBoot(page, runtime, "profile");
    await page.getByRole("button", {name:"Make Model",exact:true}).click();
    const dialog = page.getByRole("dialog", {name:"Make Model"});
    const choice = dialog.getByRole("group", {name:"Combat weapon"});
    await expect(dialog.getByText(/face and outfit/)).toContainText("Upload avatar");
    await expect(choice.getByText(/stays with this model/)).toContainText("only changes combat animations");
    await expect(dialog.getByText(/basic attack is a punch/)).toContainText("Relic Dungeons");
    await expect(dialog.getByRole("img",{name:"Your current portrait"})).toBeVisible();
    for (const action of ["sweeping cut", "straight thrust", "overhead chop", "two-handed sweep", "two crossing cuts", "wide fan strike"])
        await expect(choice.getByText(action,{exact:true})).toBeVisible();
    await expect(choice.getByRole("button", {name:/Unarmed/})).toHaveAttribute("aria-pressed","true");
    await expect(choice.getByRole("button", {name:"Sword Medallion, 1 owned"})).toBeEnabled();
    await expect(choice.getByRole("button", {name:"Spear Medallion, 0 owned"})).toBeDisabled();
    await expect(choice.getByRole("button", {name:"Staff Medallion, 0 owned"})).toBeDisabled();
    await expect(dialog.getByText(/design examples/)).toHaveCount(0);
    await choice.getByRole("button", {name:"War Fan Medallion, 1 owned"}).click();
    await expect(dialog.getByText(/match your portrait/)).toContainText("one War Fan Medallion");
    await dialog.getByText("War Fan design examples").click();
    const examples = dialog.getByRole("img", {name:/ice crystals and copper feathers/});
    await expect(examples).toHaveAttribute("src","/combat/medallions/fan-v1.webp");
    await expect.poll(() => examples.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(704);
    await choice.getByRole("button", {name:"Twin Daggers Medallion, 1 owned"}).click();
    await expect(dialog.getByText(/match your portrait/)).toContainText("one Twin Daggers Medallion");
    await expect(examples).toHaveAttribute("src","/combat/medallions/daggers-v1.webp");
    const axe = choice.getByRole("button", {name:"Axe Medallion, 2 owned"});
    await axe.click();
    await expect(axe).toHaveAttribute("aria-pressed","true");
    await expect(examples).toHaveAttribute("src","/combat/medallions/axe-v1.webp");
    await expect.poll(() => examples.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(704);
    expect({starts,checks}).toEqual({starts:0,checks:0});
    await expect(dialog.getByText(/match your portrait/)).toContainText("one Axe Medallion only when your model is ready");
    await expect.poll(() => choice.locator("img").evaluateAll(images =>
        images.filter(img => (img as HTMLImageElement).naturalWidth > 0).length)).toBe(7);
    expect(await choice.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:info.outputPath("make-model-medallions.png")});
    await dialog.getByRole("button",{name:"Check portrait"}).click();
    const library = page.getByRole("dialog",{name:"World model"});
    await expect(library.getByText(/Queued for creation · Axe/)).toBeVisible();
    await expect(library.getByRole("group",{name:"Combat weapon"})).toHaveCount(0);
    expect({starts,checks}).toEqual({starts:1,checks:1});
    // The player leaves. The server finishes and spends one of the two items.
    runtime.commitServerSave({character:{...runtime.serverSave().character,
        itemStacks:[{itemId:"axe-medallion",count:1}]}},101);
    finished = true;
    await page.reload();
    await page.getByRole("button", {name:"Make Model",exact:true}).click();
    await expect(library.getByText(/Spent one Axe Medallion/)).toBeVisible();
    await expect(library.getByRole("combobox")).toHaveValue(fitted.model.assetId);
    await expect(library.getByRole("group",{name:"Combat weapon"})).toHaveCount(0);
    await library.getByRole("button",{name:"Preview combat"}).click();
    await expect(library.getByRole("region",{name:"Combat preview"}).getByText("Axe",{exact:true})).toBeVisible();
    expect(equips).toBe(0);
    await library.getByRole("button",{name:"Equip",exact:true}).click();
    await expect(library.getByText("World model equipped.")).toBeVisible();
    await page.reload();
    await page.getByRole("button",{name:"Equip Model",exact:true}).click();
    await expect(library.getByRole("combobox")).toHaveValue(fitted.model.assetId);
    await expect(library.getByRole("button",{name:"Equip",exact:true})).toBeDisabled();
    await expect(library.getByText(/Spent one Axe Medallion/)).toHaveCount(0);
    expect(runtime.serverSave().character.itemStacks).toEqual([{itemId:"axe-medallion",count:1}]);
    expect({starts,checks,equips}).toEqual({starts:1,checks:1,equips:1});
});

test("a Sword check started in the background opens the existing job without a second submission", async ({page}) => {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    save.character = {...save.character,patreon:{active:true,tier:"shinobi-supporter"},inventory:["sword-medallion"]};
    const runtime = await installUiAuditRuntime(page,save);
    const pending = {id:"server-start",month:"2026-12",state:"render",combatWeapon:"sword"};
    let checks = 0, submissions = 0;
    await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
        obstaclesEnabled:true,modelArtBase:"/fixture-art",worldModelCreationAvailable:true,
    }}));
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{
        models:[],before:null,...(checks ? {pending} : {creationAvailable:true}),
    }}));
    await page.route("**/api/avatar-model/read",route => {
        expect(route.request().postDataJSON()).toEqual({combatWeapon:"sword"});
        return ++checks === 1 ? route.fulfill({status:202,json:{state:"pending"}})
            : route.fulfill({status:409,json:{error:"quota"}});
    });
    await page.route("**/api/avatar-model/jobs",route => { submissions++; return route.abort(); });
    await page.route("**/api/avatar-model/jobs/server-start",route => route.fulfill({json:pending}));
    await expectUiAuditBoot(page,runtime,"profile");
    await page.getByRole("button",{name:"Make Model",exact:true}).click();
    const maker = page.getByRole("dialog",{name:"Make Model"});
    const sword = maker.getByRole("button",{name:"Sword Medallion, 1 owned"});
    await sword.click();
    await maker.getByRole("button",{name:"Check portrait",exact:true}).click();
    await expect(sword).toBeDisabled();
    const library = page.getByRole("dialog",{name:"World model"});
    await expect(library.getByText(/Rendering sprites · Sword/)).toBeVisible({timeout:20_000});
    await expect(library.getByRole("group",{name:"Combat weapon"})).toHaveCount(0);
    expect({checks,submissions}).toEqual({checks:2,submissions:0});
    expect(runtime.serverSave().character.inventory).toContain("sword-medallion");
});

for (const state of ["ready", "failed", "cancelled"] as const) {
    test(`a War Fan Medallion receipt reports the item outcome when the job is ${state}`, async ({page}) => {
        const save = uiAuditSave();
        save.character = {...save.character, patreon:{active:true,tier:"shinobi-supporter"}};
        const runtime = await installUiAuditRuntime(page, save);
        const pending = {id:"fan-request",month:"2026-12",combatWeapon:"fan",state:"validate"};
        const model = {assetId:"52".repeat(16),version:"ba".repeat(32)};
        await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
            obstaclesEnabled:true, modelArtBase:"/fixture-art", worldModelCreationAvailable:true,
        }}));
        await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{
            models:[], before:null, pending,
        }}));
        await page.route("**/api/avatar-model/jobs/fan-request", route => route.fulfill({json:{
            ...pending, state, ...(state === "ready" ? {model} : {slot:state === "failed" ? "available" : "used"}),
        }}));
        await expectUiAuditBoot(page, runtime, "profile");
        await page.getByRole("button",{name:"Equip Model",exact:true}).click();
        const library = page.getByRole("dialog",{name:"World model"});
        const receipt = state === "ready" ? "Spent one War Fan Medallion." : "You kept your War Fan Medallion.";
        await expect(library.getByText(/Checking the finished model · War Fan/)).toBeVisible();
        // The library just read the pending state. Its next poll is due in 12 seconds, with 10% jitter.
        await expect(library.getByText(receipt,{exact:false})).toBeVisible({timeout:25_000});
        await expect(library.locator("option").filter({hasText:"War Fan"})).toHaveCount(state === "ready" ? 1 : 0);
        await expect(library.getByRole("group",{name:"Combat weapon"})).toHaveCount(0);
    });
}

test.describe("Combat preview", () => {
    test.use({contextOptions:{reducedMotion:"no-preference"}});
    for (const [title, weapon, legacy] of [
        ["an owned spear model thrusts and casts without offering a weapon change", "spear", false],
        ["an unarmed fighter punches and reacts to hits", undefined, false],
        ["an older fighter can heal, cast and take hits without a new build", undefined, true],
    ] as const) test(title, async ({page}, info) => {
        test.setTimeout(120_000);
        const fitted = await installBattleModel(page, false, weapon, legacy);
        fitted.deliver();
        const save = uiAuditSave();
        save.character = {...save.character, playerModel:fitted.model, playerModelSlots:[fitted.model,null],
            patreon:{active:true,tier:"shinobi-supporter"},inventory:["axe-medallion"]};
        const runtime = await installUiAuditRuntime(page, save);
        await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
            obstaclesEnabled:true, playerGaitsEnabled:true, modelArtBase:fitted.base,
        }}));
        await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{
            models:[{...fitted.model,month:"2026-11",combatWeapon:weapon}],before:null,creationAvailable:true,
        }}));
        await page.clock.install();
        await expectUiAuditBoot(page,runtime,"profile");
        await page.getByRole("button",{name:"Equip Model",exact:true}).click();
        const library = page.getByRole("dialog",{name:"World model"});
        await expect(library.getByRole("group",{name:"Combat weapon"})).toHaveCount(0);
        await library.getByRole("button",{name:"Preview combat"}).click();
        const preview = library.getByRole("region",{name:"Combat preview"});
        const canvas = preview.getByRole("img",{name:"Combat stance"}).locator("canvas");
        const strokes = preview.locator(".battlefield-strokes");
        await expect(preview.getByText(weapon ? "Spear" : "Unarmed",{exact:true})).toBeVisible();
        await expect(canvas).toHaveAttribute("data-page","vanguard");
        await preview.evaluate(element => element.scrollIntoView({block:"center",behavior:"instant"}));
        await expect(preview).toBeInViewport({ratio:0.95});
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 3000));
        const button = (name: string) => preview.getByRole("button",{name,exact:true});
        const attack = weapon ? "Strike" : "Punch";
        await expect(preview.getByRole("button")).toHaveText([attack, "Cast", "Heal", "Hit", "Heavy hit", "Defeat"]);
        expect(await preview.getByRole("button").evaluateAll(buttons => buttons.every(el =>
            el.clientWidth >= el.scrollWidth && el.getBoundingClientRect().height >= 44))).toBe(true);
        // Cropping a fixed dialog can resize a mobile viewport mid-capture.
        // Check the fighter and controls where the player actually sees them.
        const capture = async (name: string) => {
            await expect(canvas).toBeInViewport({ratio:0.95});
            await expect(preview).toBeInViewport({ratio:0.95});
            await page.screenshot({path:info.outputPath(name)});
        };
        await button(attack).click();
        await page.clock.runFor(110);
        await expect(canvas).toHaveAttribute("data-cell","2");
        await expect(strokes).toBeVisible();
        await capture(weapon ? "spear-thrust.png" : "punch.png");
        await page.clock.runFor(200);
        await expect(canvas).toHaveAttribute("data-action","idle");
        const pose = async (delay: number, action: string, sheet: string, index: number) => {
            await page.clock.runFor(delay);
            await expect(canvas).toHaveAttribute("data-action", action);
            await expect(canvas).toHaveAttribute("data-page", sheet);
            await expect(canvas).toHaveAttribute("data-cell", String(index));
        };
        await button("Hit").click();
        await pose(54, "hit", "vanguard", legacy ? 0 : 4);
        await expect(strokes).toBeVisible();
        await capture("hit.png");
        await pose(71, "hit", legacy ? "hunter" : "vanguard", legacy ? 4 : 6);
        await page.clock.runFor(160);
        await expect(canvas).toHaveAttribute("data-action","idle");
        await button("Heavy hit").click();
        await pose(91, "heavy", legacy ? "hunter" : "vanguard", legacy ? 4 : 5);
        await capture("recoil.png");
        await pose(136, "heavy", legacy ? "hunter" : "vanguard", legacy ? 5 : 7);
        await page.clock.runFor(185);
        await expect(canvas).toHaveAttribute("data-action","idle");
        await button("Defeat").click();
        await pose(365, "ko", legacy ? "hunter" : "vanguard", legacy ? 5 : 7);
        await capture("defeat.png");
        await button("Heal").click();
        await pose(135, "heal", "healer", 2);
        await expect(strokes).toBeVisible();
        await capture("heal.png");
        await page.clock.runFor(420);
        await button("Cast").click();
        await page.clock.runFor(120);
        await expect(canvas).toHaveAttribute("data-page","jutsu");
        await expect(canvas).toHaveAttribute("data-cast-phase","seal");
        await expect(strokes).toBeVisible();
        await capture("seal.png");
        await pose(120, "cast", "jutsu", 7);
        await expect(canvas).toHaveAttribute("data-cast-phase","flight");
        await capture("release.png");
        await page.clock.runFor(900);
        await expect(canvas).toHaveAttribute("data-page","vanguard");
        await button("Defeat").click();
        await page.clock.runFor(1100);
        await expect(canvas).toHaveAttribute("data-action","idle");
        await page.emulateMedia({reducedMotion:"reduce"});
        await expect(canvas).toBeHidden();
        await expect(preview.locator("img")).toBeVisible();
        await expect(button("Hit")).toBeHidden();
        await expect(strokes).toHaveCount(0);
    });
});
