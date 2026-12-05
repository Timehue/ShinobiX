import {expect,type APIRequestContext,type BrowserContext,type Page,type TestInfo} from '@playwright/test';
import {test} from './helpers/reconnecting-request';
import {uniquePlayerName} from './helpers/player-names';
import {LATEST_PATCH_NOTE} from '../src/data/patch-notes';
import {quietRoadCooldowns} from './helpers/quiet-road';
// This journey reads the real save and objective response families; fields are asserted at use.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json=Record<string,any>;
const admin={'x-admin-password':'live-express-e2e-admin'};
test.use({actionTimeout:30_000});

async function post(request:APIRequestContext,url:string,headers:Record<string,string>,data:Json,status=200){
    const response=await request.post(url,{headers,data}),body=await response.text();expect(response.status(),body).toBe(status);return body.trim()?JSON.parse(body) as Json:{};
}
async function seed(request:APIRequestContext,tag:string){
    const name=uniquePlayerName(stamp=>`co${tag}${stamp}`);
    const registered=await post(request,'/api/player-auth',{}, {action:'register',name,password:'ClanObjectiveJourney!1234'});
    const token=String(registered.token),headers={'x-player-name':name,'x-player-token':token};
    await post(request,`/api/save/${name}?signal=1`,admin,{character:{name,village:'Moonshadow Village',storyVillage:'Moonshadow Village',specialty:'Ninjutsu',bloodline:'None',
        level:24,rankTitle:'Chunin',xp:0,unspentStats:0,storyProgress:99,onboardingStep:'done',academyChecklistClaimed:true,starterCardsClaimed:true,
        examsPassed:['genin','chunin'],profession:'vanguard',professionRank:1,professionXp:0,professionChosenAt:1,hp:500,maxHp:500,chakra:500,maxChakra:500,stamina:500,maxStamina:500,
        stats:Object.fromEntries(['strength','speed','intelligence','willpower','bukijutsuOffense','bukijutsuDefense','taijutsuOffense','taijutsuDefense','genjutsuOffense','genjutsuDefense','ninjutsuOffense','ninjutsuDefense'].map(key=>[key,100])),
        ryo:1000,honorSeals:0,clanPoints:0,inventory:[],itemStacks:[{itemId:'gather-field-herb',count:20},{itemId:'gather-ember-ore',count:2}],equipment:{},weaponElements:{},pets:[],
        tileCards:[],jutsuMastery:[],equippedJutsuIds:[],pendingCombatMissionClaims:[],wandererCooldowns:quietRoadCooldowns([12])},
        worldGeoV:2,currentSector:40,currentTile:65,acceptedMissionIds:[],missionProgress:{},triggeredEvents:['builtin-awakening-lv2','builtin-aura-sphere-lv9','builtin-hidden-dungeon',
            ...[20,30,42,58,70,80,88,92].map(level=>`story-interlude-moonshadow-village-${level}`)]});
    await post(request,`/api/save/${name}?ack=1`,headers,{});return {name,token,headers};
}
type Player=Awaited<ReturnType<typeof seed>>;
async function save(request:APIRequestContext,player:Player){const response=await request.get(`/api/save/${player.name}`,{headers:player.headers});expect(response.status(),await response.text()).toBe(200);return await response.json() as Json;}
async function view(request:APIRequestContext,player:Player){const response=await request.get('/api/clan/objective',{headers:player.headers});expect(response.status(),await response.text()).toBe(200);return (await response.json()).view as Json;}
const herbs=(saved:Json)=>Number(saved.character.itemStacks?.find((stack:Json)=>stack.itemId==='gather-field-herb')?.count??0);
async function install(context:BrowserContext,request:APIRequestContext,player:Player){
    const canonical=await save(request,player);
    await context.addInitScript(({name,token,canonical,patch})=>{
        if(localStorage.getItem('clan-objective-journey'))return;
        localStorage.setItem('clan-objective-journey',name);localStorage.setItem('ninjav-admin-build-v1',JSON.stringify({currentAccountName:name}));
        localStorage.setItem('ninjav-player-accounts-v1',JSON.stringify({[name]:{token}}));localStorage.setItem('shinobix:activePlayerPersist',name);localStorage.setItem('shinobix:activeTokenPersist',token);
        localStorage.setItem(`ninjav-save-preview-v1:${name}`,JSON.stringify(canonical));localStorage.setItem('shinobix:storage-notice-ack','1');
        localStorage.setItem('patchNotes.lastSeenVersion.v1',patch);localStorage.setItem('dailyBriefing.seen.v1',new Date().toISOString().slice(0,10));
    },{...player,canonical,patch:LATEST_PATCH_NOTE?.version??''});
}
async function hall(page:Page){
    await page.goto('/#/clan',{waitUntil:'domcontentloaded'});await expect(page.locator('.clan-overview')).toBeVisible();
    const dismiss=page.locator('.screen-hint-dismiss');if(await dismiss.isVisible())await dismiss.click();
}
async function capture(page:Page,info:TestInfo,name:string){await page.screenshot({path:info.outputPath(`${name}.png`),fullPage:true});}

test('a clan picks an objective, members donate into its bars, a leaver drops off the board and no scroll is worn without a win',async({page,context,request},info)=>{
    test.setTimeout(300_000);
    // The QA fixture seeds two clans of four; the second clan only completes the fixture.
    const a:Player[]=[],b:Player[]=[];
    for(let index=0;index<4;index++){a.push(await seed(request,`a${index}`));b.push(await seed(request,`b${index}`));}
    const clanA=uniquePlayerName(value=>`qatestlantern${value}`),clanB=uniquePlayerName(value=>`qatestriver${value}`);
    await post(request,'/api/_qa/clan-campaign',admin,{action:'seed-clans',clans:[{name:clanA,members:a.map(p=>p.name)},{name:clanB,members:b.map(p=>p.name)}]});

    // Only leadership may pick; a plain member is refused by the server.
    const empty=await view(request,a[1]);
    expect(empty.run).toBeFalsy();expect(empty.canPick).toBe(false);
    expect(empty.scrolls).toEqual([]);expect(empty.trophies).toEqual([]);expect(empty.boost).toBeNull();
    // Every locked entry tells the member why.
    for(const entry of empty.board.filter((e:Json)=>e.locked))expect(String(entry.lockReason??'')).not.toBe('');
    const refused=await request.post('/api/clan/objective',{headers:a[1].headers,data:{action:'pick',objectiveId:'festival'}});
    expect(refused.status()).toBeGreaterThanOrEqual(400);

    // The founder picks the Clan Festival from the real Clan Hall.
    await install(context,request,a[0]);await hall(page);
    const card=page.getByRole('region',{name:'Clan objective'});
    await expect(card.getByRole('heading',{name:'Choose this week’s objective'})).toBeVisible();
    await capture(page,info,'objective-board');
    const festival=card.locator('li').filter({has:page.getByText('Clan Festival',{exact:true})});
    await festival.getByRole('button',{name:'Pick',exact:true}).click();
    await expect(card.getByRole('heading',{name:'Clan Festival'})).toBeVisible();
    await expect(card.getByRole('progressbar',{name:'Ingredients progress'})).toBeVisible();
    await expect(card.getByRole('status').filter({hasText:'Finale: locked until all 3 bars are full.'})).toBeVisible();

    // A UI donation consumes the herbs once and adds the founder's share.
    const herbsBefore=herbs(await save(request,a[0]));
    await card.getByRole('spinbutton',{name:'Quantity'}).fill('10');
    await card.getByRole('button',{name:'Donate (+5)',exact:true}).click();
    await page.getByRole('alertdialog',{name:'Donate'}).getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(card.locator('.cobj-b').first()).toContainText('Your share 5');
    expect(herbs(await save(request,a[0]))).toBe(herbsBefore-10);
    await capture(page,info,'objective-donated');

    // A replayed donation request id takes nothing twice.
    const requestId=`clan-objective-${uniquePlayerName(value=>value)}`.replace(/[^a-z0-9-]/gi,'').slice(0,60);
    const first=await post(request,'/api/clan/objective',a[1].headers,{action:'donate',itemId:'gather-ember-ore',count:2,requestId});
    const second=await post(request,'/api/clan/objective',a[1].headers,{action:'donate',itemId:'gather-ember-ore',count:2,requestId});
    const firstBar=first.view.run.bars.find((bar:Json)=>bar.key==='ingredients'),secondBar=second.view.run.bars.find((bar:Json)=>bar.key==='ingredients');
    expect(secondBar.total).toBe(firstBar.total);
    expect(Number((await save(request,a[1])).character.itemStacks?.find((stack:Json)=>stack.itemId==='gather-ember-ore')?.count??0)).toBe(0);

    // A third member donates, then leaves: their points no longer count on the board.
    await post(request,'/api/clan/objective',a[2].headers,{action:'donate',itemId:'gather-field-herb',count:4,requestId:`${requestId}-c`});
    const slug=(player:Player)=>player.name.toLowerCase().replace(/[^a-z0-9_-]/g,'');
    expect((await view(request,a[0])).run.contributors.map((c:Json)=>c.name)).toContain(slug(a[2]));
    await post(request,'/api/clan/leave',a[2].headers,{playerName:a[2].name,clan:clanA});
    const after=await view(request,a[0]);
    expect(after.run.contributors.map((c:Json)=>c.name)).not.toContain(slug(a[2]));
    expect(after.run.contributors.map((c:Json)=>c.name)).toEqual(expect.arrayContaining([slug(a[0]),slug(a[1])]));

    // No objective has been won, so there is no scroll to wear.
    const status=await request.get('/api/clan/objective?scroll=1',{headers:a[0].headers});
    expect(status.status()).toBe(200);expect(Object.keys((await status.json()).scroll?.uses??{})).toEqual([]);
    const equip=await request.post('/api/clan/objective',{headers:a[0].headers,data:{action:'scroll-equip'}});
    expect(equip.status()).toBeGreaterThanOrEqual(400);
    expect((await save(request,a[0])).character.equipment?.scroll).toBeFalsy();

    // The Clan Hall still shows the run after a reload, with both shares on the board.
    await page.reload();await hall(page);
    await expect(card.getByRole('heading',{name:/Contributors · 2/})).toBeVisible();
    await capture(page,info,'objective-contributors');
});
