import { test, expect } from '@playwright/test';
import { visiblePageSize } from './helpers/visible-page-size';
import { installUiAuditRuntime, uiAuditSave, expectUiAuditBoot } from './helpers/ui-audit-runtime';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

test('saved find survives dismissal and refresh; exact choice claims once', async ({page}, testInfo) => {
    const save={...uiAuditSave(),currentSector:40};
    const find={id:'gather-browser-001',sector:33,biome:'volcano',rareTrace:true,at:Date.now()};
    // Reload restores the field, where random road encounters otherwise cover
    // the saved-find controls. Keep this claim/reload fixture free of combat.
    save.character={...save.character,unspentStats:0,statPoints:0,gatherIntroSeen:true,pendingGatherFinds:[find],wandererCooldowns:quietRoadCooldowns([40])};
    const runtime=await installUiAuditRuntime(page,save);
    let claims=0;
    let locked=false;
    await page.route('**/api/world/claim-gather',async route=>{
        claims++;
        // Capture the dialog while the request is still outstanding.
        locked=await page.locator('.gather-panel[aria-busy="true"]').evaluate(panel=>{
            const controls = Array.from(panel.querySelectorAll('input, .gather-read, .gather-actions button:first-child'));
            const exits = Array.from(panel.querySelectorAll('.gather-close, .gather-actions button:nth-child(2)'));
            return controls.length >= 6 && controls.every(control => control.matches(':disabled'))
                && exits.length === 2 && exits.every(control => control.matches(':enabled'));
        });
        expect(route.request().postDataJSON()).toEqual({playerName:'AuditNinja',findId:find.id,sector:33,common:'gather-iron-sand',takeTrace:true});
        const character={...save.character,pendingGatherFinds:[],gatherIntroSeen:true,itemStacks:[{itemId:'gather-iron-sand',count:2},{itemId:'gather-ember-ore',count:1}]};
        const version=runtime.currentVersion()+1;
        runtime.commitServerCharacter(character,version);
        await route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,character,_saveVersion:version,rewards:character.itemStacks})});
    });
    await expectUiAuditBoot(page,runtime,'worldMap');
    await page.getByRole('button',{name:'Resume find',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'The Find',exact:true});
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.gather-reward')).toContainText('2 × Field Herb + 1 × Ember Ore');
    await dialog.getByRole('button',{name:'Save for later',exact:true}).click();
    expect(claims).toBe(0);
    await page.reload();
    await page.getByRole('button',{name:'Resume find',exact:true}).click();
    await dialog.getByRole('radio',{name:/Iron Sand/}).check();
    await dialog.getByRole('checkbox').uncheck();
    await expect(dialog.locator('.gather-reward')).toHaveText('YOU WILL RECEIVE3 × Iron Sand');
    await dialog.getByRole('checkbox').check();
    await expect(dialog.locator('.gather-reward')).toContainText('2 × Iron Sand + 1 × Ember Ore');
    const box=await dialog.boundingBox();
    expect(box).not.toBeNull();expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x+box!.width).toBeLessThanOrEqual((await visiblePageSize(page)).width+1);
    const collectBox=await dialog.getByRole('button',{name:'Collect this harvest',exact:true}).boundingBox();
    expect(collectBox!.y).toBeGreaterThanOrEqual(0);
    expect(collectBox!.y+collectBox!.height).toBeLessThanOrEqual((await visiblePageSize(page)).height+1);
    expect((await dialog.getByRole('radio',{name:/Iron Sand/}).boundingBox())!.width).toBeLessThanOrEqual(22);
    await page.screenshot({path:testInfo.outputPath('the-find-choice.png'),fullPage:true});
    await dialog.getByRole('button',{name:'Collect this harvest',exact:true}).click();
    await expect(dialog).toContainText('Gathering complete');
    expect(claims).toBe(1);
    expect(locked).toBe(true);
    await dialog.getByRole('button',{name:'Return to the map',exact:true}).click();
    await expect(page.getByRole('button',{name:'Resume find',exact:true})).toHaveCount(0);
});

for (const lost of [false, true]) {
    test(`a harvest can finish after leaving the map dialog with a ${lost ? 'lost' : 'delayed'} receipt`, async ({ page }) => {
        const save = { ...uiAuditSave(), currentSector: 40 };
        const find = { id: 'gather-delayed-001', sector: 33, biome: 'volcano', rareTrace: true, at: Date.now() };
        save.character = { ...save.character, gatherIntroSeen: true, pendingGatherFinds: [find],
            unspentStats: 0, statPoints: 0, wandererCooldowns: quietRoadCooldowns([40]) };
        const runtime = await installUiAuditRuntime(page, save);
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        const claims: unknown[] = [];
        const choice = { playerName: 'AuditNinja', findId: find.id, sector: 33, common: 'gather-iron-sand', takeTrace: false };
        const rewards = [{ itemId: choice.common, count: 3 }];
        const character = { ...save.character, pendingGatherFinds: [], itemStacks: rewards };
        let version = 0;
        await page.route('**/api/world/claim-gather', async route => {
            claims.push(route.request().postDataJSON());
            if (claims.length === 1) {
                await pending;
                version = runtime.currentVersion() + 1;
                runtime.commitServerCharacter(character, version);
                if (lost) return route.abort('failed');
            }
            await route.fulfill({ json: { ok: true, replayed: lost, character, _saveVersion: version, rewards } });
        });
        await expectUiAuditBoot(page, runtime, 'worldMap');
        const resume = page.getByRole('button', { name: 'Resume find', exact: true });
        const dialog = page.getByRole('dialog', { name: 'The Find', exact: true });
        const collect = dialog.getByRole('button', { name: 'Collect this harvest', exact: true });
        await resume.click();
        await dialog.getByRole('radio', { name: /Iron Sand/ }).check();
        await dialog.getByRole('checkbox').uncheck();
        await collect.click();
        try {
            await expect(dialog.getByRole('button', { name: 'Collecting…' })).toBeDisabled();
            await expect(dialog.getByRole('radio', { name: /Iron Sand/ })).toBeDisabled();
            await expect(dialog.getByRole('checkbox')).toBeDisabled();
            await expect(dialog.getByRole('button', { name: 'Save for later' })).toHaveCount(0);
            if (lost) await page.keyboard.press('Escape');
            else await dialog.getByRole('button', { name: 'Return to the map' }).click();
            await expect(dialog).toHaveCount(0);
            await expect(page.getByLabel('Saved Finds')).toContainText('Confirming your harvest');
            await expect(resume).toHaveCount(0);
            await expect.poll(() => claims).toEqual([choice]);
        } finally {
            release();
        }
        if (lost) {
            await resume.click();
            await expect(dialog.getByRole('alert')).toContainText('Retry the same choice');
            await expect(dialog.getByRole('radio', { name: /Iron Sand/ })).toBeChecked();
            await expect(dialog.getByRole('checkbox')).not.toBeChecked();
            await collect.click();
            await expect(dialog).toContainText('3 × Iron Sand');
            await expect(dialog).toContainText('Gathering complete');
            await dialog.getByRole('button', { name: 'Return to the map' }).click();
        }
        await expect(page.getByLabel('Saved Finds')).toHaveCount(0);
        await expect(dialog).toHaveCount(0);
        expect(claims).toEqual(lost ? [choice, choice] : [choice]);
    });
}

test('first find uses the VN renderer and skipping leaves an explicit unclaimed choice',async({page},testInfo)=>{
    const save={...uiAuditSave(),currentSector:40};save.character={...save.character,unspentStats:0,statPoints:0,gatherIntroSeen:false,wandererCooldowns:quietRoadCooldowns([40]),
        pendingGatherFinds:[{id:'gather-browser-first',sector:12,biome:'forest',rareTrace:false,at:Date.now()}]};
    const runtime=await installUiAuditRuntime(page,save);
    let claims=0;page.on('request',r=>{if(r.url().includes('/world/claim-gather'))claims++;});
    await expectUiAuditBoot(page,runtime,'worldMap');
    await page.getByRole('button',{name:'Resume find',exact:true}).click();
    const story=page.getByRole('dialog',{name:'The Find visual novel scene',exact:true});
    await expect(story).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('the-find-vn.png'),fullPage:true});
    await story.getByRole('button',{name:'Skip',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'The Find',exact:true});
    await expect(dialog).toBeVisible();await expect(dialog.locator('.gather-reward')).toContainText('3 × Field Herb');
    expect(claims).toBe(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'Resume find',exact:true})).toBeVisible();
});

test('Explore Tile reaches The Find after discovery probes and a lost claim reply retries safely',async({page})=>{
    const save={...uiAuditSave(),currentSector:40};
    // Keep road hostiles from stopping the explorer mid-journey (they hunt and block).
    let character={...save.character,unspentStats:0,statPoints:0,gatherIntroSeen:true,pendingGatherFinds:[],wandererCooldowns:quietRoadCooldowns([40])} as Record<string,unknown>;
    save.character=character;
    const runtime=await installUiAuditRuntime(page,save);
    const stages:string[]=[];
    const claimBodies:unknown[]=[];
    let requestId='';
    let find:Record<string,unknown>;
    const versioned=()=>{
        const version=runtime.currentVersion()+1;
        runtime.commitServerCharacter(character,version);
        return {character,_saveVersion:version};
    };
    await page.route('**/api/dungeon/run',async route=>{
        const body=route.request().postDataJSON();requestId=body.requestId;
        expect(body).toMatchObject({action:'probe-free',playerName:'AuditNinja',sector:40});
        stages.push('dungeon');
        await route.fulfill({json:{ok:true,found:false,token:'',requestId,sector:40,resolved:false,...versioned()}});
    });
    await page.route('**/api/pet/encounter-start',async route=>{
        expect(route.request().postDataJSON()).toMatchObject({requestId,sector:40});
        stages.push('pet');
        await route.fulfill({json:{ok:true,requestId,sector:40,pet:null,replayed:false}});
    });
    await page.route('**/api/world/explore',async route=>{
        expect(route.request().postDataJSON()).toEqual({playerName:'AuditNinja',sector:40,credit:'tile',requestId,resolveOutcome:true});
        stages.push('explore');
        find={id:requestId,sector:40,biome:'central',rareTrace:false,at:Date.now()};
        character={...character,pendingGatherFinds:[find],serverExploreDate:new Date().toISOString().slice(0,10),serverExploresToday:1};
        await route.fulfill({json:{ok:true,outcome:{kind:'gather',find},reward:{sector:40,xp:0,ryo:0},fieldProgress:[],...versioned()}});
    });
    await page.route('**/api/world/claim-gather',async route=>{
        const request=route.request();
        expect(request.headers()['x-player-name']).toBe('AuditNinja');
        expect(request.headers()['x-player-token']).toBe('ui-audit-token');
        const body=request.postDataJSON();claimBodies.push(body);
        expect(body).toEqual({playerName:'AuditNinja',findId:requestId,sector:40,common:'gather-binding-fiber',takeTrace:false});
        if(claimBodies.length===1){
            character={...character,pendingGatherFinds:[],itemStacks:[{itemId:'gather-binding-fiber',count:3}]};
            versioned();
            await route.abort('failed'); // Server committed, but the client never got its acknowledgement.
            return;
        }
        await route.fulfill({json:{ok:true,replayed:true,character,_saveVersion:runtime.currentVersion(),rewards:[{itemId:'gather-binding-fiber',count:3}]}});
    });
    await expectUiAuditBoot(page,runtime,'worldMap');
    await page.getByRole('button',{name:/Return to Sector 40/}).click();
    await expect(page.locator('.sector-stage-panel')).toBeVisible();
    await page.keyboard.press('e');
    const dialog=page.getByRole('dialog',{name:'The Find',exact:true});
    await expect(dialog).toBeVisible();
    expect(stages).toEqual(['dungeon','pet','explore']);
    await dialog.getByRole('radio',{name:/Binding Fiber/}).check();
    await expect(dialog.locator('.gather-reward')).toContainText('3 × Binding Fiber');
    // Check the shipped scene and icons decode in each browser, rather than accepting a fallback.
    await expect.poll(()=>dialog.locator('img').evaluateAll(images=>images.every(img=>img.complete&&img.naturalWidth===256))).toBe(true);
    expect(await dialog.locator('.gather-art').evaluate(async node=>{
        const src=getComputedStyle(node).backgroundImage.slice(5,-2);
        const image=new Image();image.src=src;await image.decode();return [image.naturalWidth,image.naturalHeight];
    })).toEqual([1600,900]);
    await dialog.getByRole('button',{name:'Collect this harvest',exact:true}).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button',{name:'Collect this harvest',exact:true}).click();
    await expect(dialog).toContainText('Gathering complete');
    expect(claimBodies).toHaveLength(2);expect(claimBodies[0]).toEqual(claimBodies[1]);
    await dialog.getByRole('button',{name:'Return to the map',exact:true}).click();
    await page.reload();
    await expect(page.locator('.app-shell[data-screen="worldMap"]')).toBeVisible();
    await expect(page.getByRole('button',{name:'Resume find',exact:true})).toHaveCount(0);
    expect(character.ryo).toBe(9_999_999);
    expect(character.itemStacks).toEqual([{itemId:'gather-binding-fiber',count:3}]);
});
