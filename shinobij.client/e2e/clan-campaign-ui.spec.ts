import {expect,test} from '@playwright/test';
import {installUiAuditRuntime,uiAuditSave} from './helpers/ui-audit-runtime';
import {createClanWarCampaign,projectClanWarCampaign,CLAN_WAR_RULES,closeClanWarCampaign} from '../../shared/clan-war-campaign';

for(const phase of ['preparing','active','solo only','service'] as const){
test(`clan campaign ${phase} is readable and exposes only available actions`,async({page},info)=>{
    const now=Date.now(),save=uiAuditSave();save.character={...save.character,clan:'Shadow Cell',clanFounder:true};
    await installUiAuditRuntime(page,save);
    const rosters:[{clan:string;members:Array<{name:string;level:number}>},{clan:string;members:Array<{name:string;level:number}>}]=[
        {clan:'Shadow Cell',members:['auditninja','rei','kuro','mei'].map(name=>({name,level:85}))},
        {clan:'Ember',members:['enemy1','enemy2','enemy3','enemy4'].map(name=>({name,level:85}))},
    ];
    const clan={name:'Shadow Cell',village:'Stormveil Village',founderName:'AuditNinja',level:25,xp:300,treasury:{ryo:25000,warSupply:10,provisions:90,items:[]},
        createdAt:now-10*86400000,members:rosters[0].members.map(member=>({...member,village:'Stormveil Village',month:new Date().toISOString().slice(0,7)})),
        roleOverrides:{},joinRequests:[],notices:[],warHistory:[]};
    let campaign=createClanWarCampaign({instanceId:'cw2-ui-audit-00001',now:phase==='preparing'?now:now-CLAN_WAR_RULES.preparationMs,
        rosters,sectors:Array(6).fill(12),offsets:Array(6).fill(0),modes:['pet1v1','tilecards','pvp1v1','pvp1v1','pet1v1','tilecards']});
    if(phase==='service')campaign=closeClanWarCampaign(campaign,now,'service');
        if(phase==='solo only')campaign.days[0]={
            clanUses:{'Shadow Cell':15,Ember:15},
            memberUses:{auditninja:3,rei:4,kuro:4,mei:4,enemy1:5,enemy2:5,enemy3:5},
        };
    const war={id:'ember-vs-shadowcell',clans:['Ember','Shadow Cell'],villages:{},hp:{Ember:1000,'Shadow Cell':1000},startedAt:campaign.declaredAt,updatedAt:now,
        ...(phase==='service'?{endedAt:now}:{}),declaredBy:'auditninja',pendingChallenges:[],completedChallenges:[],campaignView:projectClanWarCampaign(campaign,'Shadow Cell','auditninja',now)};
    await page.route('**/api/save/clan-shadowcell',route=>route.fulfill({json:clan}));
    await page.route('**/api/clan/war/list',route=>route.fulfill({json:{wars:[war]}}));
    await page.route('**/api/clan/program',route=>route.fulfill({json:{view:{clan:clan.name,weekKey:'2026-W42',resetsAt:now+7*86400000,serverNow:now,
        contracts:[{id:'campaign',progress:0,contributors:[],claimed:false,available:true},{id:'operation',progress:0,contributors:[],claimed:false,available:true}],
        project:{progress:0,memberUsed:0,completed:false,completedProjects:0,hallRestored:false},assignments:{}}}}));
    await page.goto('/#/clan',{waitUntil:'domcontentloaded'});await expect(page.locator('.clan-overview')).toBeVisible();
    const dismiss=page.locator('.screen-hint-dismiss');if(await dismiss.isVisible())await dismiss.click();
    await expect(page.getByRole('heading',{name:'Weekly contracts',exact:true})).toBeVisible();
    await page.screenshot({path:info.outputPath(`overview-${phase}.png`),fullPage:true});
    await page.getByRole('button',{name:'Wars',exact:true}).click();
    const panel=page.getByRole('region',{name:'Clan war campaign'});await expect(panel).toBeVisible();
    if(phase==='service'){
        await expect(panel.getByRole('status')).toContainText('Campaign closed for a service failure');
        await expect(panel.getByRole('button',{name:'Join queue',exact:true})).toHaveCount(0);
    }else{
        for(const mode of ['Shinobi Duel','Shinobi Team Battle','Pet Showdown','Chronicle Showdown'])await expect(panel.getByRole('heading',{name:mode,exact:true})).toBeVisible();
        const queues=panel.getByRole('button',{name:'Join queue',exact:true});expect(await queues.count()).toBe(3);
        for(const queue of await queues.all()){if(phase==='preparing')await expect(queue).toBeDisabled();else await expect(queue).toBeEnabled();}
        const teams=panel.getByRole('button',{name:'Find 2v2 match',exact:true});
            if(phase==='active')await expect(teams).toBeEnabled();else await expect(teams).toBeDisabled();
            if(phase==='solo only')await expect(panel.getByText(/Each clan needs two players/)).toBeVisible();
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
    await page.screenshot({path:info.outputPath(`war-${phase}.png`),fullPage:true});
});
}


test('Hall contribution releases a declined order and retries only the recorded payment after reload', async ({ page }) => {
    const now = Date.now(), save = uiAuditSave();
    const itemId = 'gather-field-herb', key = 'clan.project.pending:AuditNinja';
    const clan = {
        name: 'Shadow Cell', village: 'Stormveil Village', founderName: 'AuditNinja',
        level: 25, xp: 300, createdAt: now - 864000000, treasury: { ryo: 0, warSupply: 0, provisions: 0, items: [] },
        members: [{ name: 'auditninja', level: 85, village: 'Stormveil Village', month: new Date().toISOString().slice(0, 7) }],
        roleOverrides: {}, joinRequests: [], notices: [], warHistory: [],
    };
    save.character = { ...save.character, clan: clan.name, clanFounder: true, inventory: [], itemStacks: [{ itemId, count: 5 }] };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/save/clan-shadowcell', route => route.fulfill({ json: clan }));
    await page.route('**/api/clan/war/list', route => route.fulfill({ json: { wars: [] } }));
    const orders: Record<string, unknown>[] = [];
    let used = 0;
    const goals = () => ({
        clan: clan.name, weekKey: '2026-W42', resetsAt: now + 86400000, serverNow: now, contracts: [], assignments: {},
        project: { progress: used, memberUsed: used, completed: false, completedProjects: 0, hallRestored: false },
    });
    await page.route('**/api/clan/program', route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { view: goals() } });
        const { action, ...order } = route.request().postDataJSON();
        if (action !== 'fund') return route.fulfill({ status: 400 });
        orders.push(order);
        if (orders.length === 1) return route.fulfill({ status: 409, json: { contributionDeclined: true, error: 'Check the new allowance.' } });
        if (orders.length === 2) {
            used = order.count;
            runtime.commitServerCharacter({ ...runtime.serverSave().character, itemStacks: [{ itemId, count: 5 - used }] }, runtime.currentVersion() + 1);
        }
        const contribution = orders.length === 2 ? orders[0] : order;
        return route.fulfill({ json: { contribution, view: goals(), character: runtime.serverSave().character, _saveVersion: runtime.currentVersion() } });
    });
    const hall = page.locator('.clan-overview');
    const pending = () => page.evaluate(k => localStorage.getItem(k), key);
    async function ready() {
        await expect(hall).toBeVisible();
        const hint = page.locator('.screen-hint-dismiss');
        if (await hint.isVisible()) await hint.click();
    }
    async function contribute(quantity: number) {
        await hall.getByRole('combobox', { name: 'Material', exact: true }).selectOption(itemId);
        await hall.getByRole('spinbutton', { name: 'Quantity', exact: true }).fill(String(quantity));
        await hall.getByRole('button', { name: 'Contribute materials' }).click();
        await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    }
    await page.goto('/#/clan', { waitUntil: 'domcontentloaded' });
    await ready();
    await expect(hall).toContainText('5 held');
    await contribute(3);
    await expect(hall.getByRole('alert')).toContainText('Check the new allowance');
    expect(await pending()).toBeNull();
    await contribute(2);
    await expect(hall.getByRole('alert')).toContainText('unconfirmed');
    expect(orders[1]).toEqual({ clan: clan.name, itemId, count: 2, weekKey: goals().weekKey, requestId: expect.any(String) });
    expect(orders[1].requestId).not.toEqual(orders[0].requestId);
    expect(JSON.parse((await pending())!)).toEqual(orders[1]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready();
    // A page-exit autosave can still have the pre-payment version. If it
    // raced the server, the stale write must leave the charged save untouched.
    const retry = hall.getByRole('button', { name: 'Retry recorded contribution' });
    await expect(retry).toBeEnabled();
    const beforeRetry = runtime.saveConflictCount();
    expect(runtime.serverSave().character?.itemStacks).toEqual(expect.arrayContaining([expect.objectContaining({ itemId, count: 3 })]));
    await retry.click();
    await expect(hall).toContainText('Your share 2 / 10');
    await expect(hall).toContainText('3 held');
    expect(orders).toHaveLength(3);
    expect(orders[2]).toEqual(orders[1]);
    expect(await pending()).toBeNull();
    expect(runtime.saveConflictCount()).toBe(beforeRetry);
    expect(runtime.serverSave().character?.itemStacks).toEqual(expect.arrayContaining([expect.objectContaining({ itemId, count: 3 })]));
});


test('the village directory preserves pending clan requests through failed reads and late refreshes', async ({ page }) => {
    const now = Date.now(), save = uiAuditSave();
    save.character = { ...save.character, clan: '', clanFounder: false };
    await installUiAuditRuntime(page, save);
    const village = 'Stormveil Village';
    const clan = {
        name: 'Cloud Pass', village, founderName: 'Dara', level: 7, xp: 50, createdAt: now - 86400000,
        members: [{ name: 'Dara', village, level: 77 }], joinRequests: [],
    };
    const earlier = { name: 'Orchid Rise', village, members: [], joinRequests: [{ name: 'auditninja', requestedAt: now }] };
    const neighbor = { name: 'Ari', village, requestedAt: now - 6000, level: 84 };
    const posts: Record<string, unknown>[] = [];
    await page.route('**/api/save/clan-cloudpass', route => {
        if (route.request().method() === 'POST') {
            posts.push(route.request().postDataJSON());
            return route.fulfill({ json: { ok: true, persisted: true } });
        }
        return route.fulfill({ json: { ...clan, joinRequests: [neighbor] } });
    });
    let mode = 'normal', release!: () => void, began!: () => void;
    const waiting = new Promise<void>(resolve => { began = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/clans/list', async route => {
        if (mode === 'fail') return route.fulfill({ status: 503, json: { error: 'Try again.' } });
        if (mode === 'stale') { began(); await resume; }
        await route.fulfill({ json: [earlier, clan] });
    });
    await page.goto('/#/clan', { waitUntil: 'domcontentloaded' });
    const panel = page.locator('.clan-browse-panel');
    const card = panel.locator('.clan-request-card').filter({ hasText: clan.name });
    const refresh = panel.getByRole('button', { name: 'Refresh' });
    await expect(card).toBeVisible();
    const hint = page.locator('.screen-hint-dismiss');
    if (await hint.isVisible()) await hint.click();
    await expect(panel.locator('.clan-request-card').filter({ hasText: earlier.name }).getByRole('button', { name: 'Request sent' })).toBeDisabled();
    mode = 'fail';
    await refresh.click();
    await expect(panel.getByRole('alert')).toContainText('refresh');
    await expect(card).toBeVisible();
    await expect(panel).not.toContainText('No clans');
    mode = 'stale';
    await refresh.click();
    await waiting;
    try {
        await card.getByRole('button', { name: 'Request join' }).click();
        await expect(card.getByRole('button', { name: 'Request sent' })).toBeDisabled();
        expect(posts).toEqual([{
            _clanBase: { createdAt: clan.createdAt, joinRequests: [neighbor] },
            joinRequests: [neighbor, expect.objectContaining({ name: 'AuditNinja', isFounder: false })],
        }]);
    } finally { release(); }
    await expect(refresh).toBeEnabled();
    await expect(card.getByRole('button', { name: 'Request sent' })).toBeDisabled();
});
