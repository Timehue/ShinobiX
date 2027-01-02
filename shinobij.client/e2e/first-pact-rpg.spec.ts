import { expect, test, type Locator, type Page, type Route } from "@playwright/test";

import { readFile, writeFile } from "node:fs/promises";
import { previewRootFor } from '../e2e-ports';
import { canApproachWild, meadowSlot, wildSheetName } from '../../shared/first-pact-meadows';
import { createRequire } from 'node:module';
import starterTwoPin from '../src/data/sector-models/starter-two.json';
import {
    createFirstPactProgress,
    FIRST_PACT_UNBROKEN_ROUNDS,
    FIRST_PACT_EXHIBITION_ROUNDS,
    type FirstPactProgress,
} from "../../shared/first-pact-contract";
import { journeyEncounter, newJourney, recordJourneyResult, JOURNEY_LOANS, JOURNEY_ROADS, JOURNEY_ROUNDS, type JourneyChoice, type JourneyProgress } from "../../shared/first-pact-journey";
import { createJourneyShowdown, journeyCompanionRecords, journeyOrderPlan, journeyTrainingNews } from "../../api/first-pact/_journey-battle";
import { showdownStateView } from "../../api/_pet-showdown/engine";
import { canonicalPetTemplate, createOwnedPet } from "../../api/pet/_owned-pet";
import { allocateJourneyGrowth, chooseJourneyParty, journeyOptions, journeyTeam, resetJourneyGrowth } from "../../api/first-pact/_journey-party";
import { journeyArea, journeyDistance, journeyWalkMask, type Tile } from "../../shared/first-pact-journey-world";
import { journeyPath } from "../../shared/first-pact-path";
import { journeySitePlan, siteFloor } from "../../shared/first-pact-site-tiles";
import { TOWN_ERRANDS, TOWN_WORKERS } from "../../shared/first-pact-town-errands";
import { ROAD_WALKS } from "../../shared/first-pact-road-walks";
import { HABITATS } from "../../shared/first-pact-wildlife";
import {areaSite,findGround,routeWildFight,siteSpot,stepIntoLane,stepTowards,watchedLane} from './helpers/first-pact-field';
import {answer,ask,faceTrainer,finishTalk,hearOut,talkBox,talkChoices} from './helpers/first-pact-talk';
import {groundRegistration,journeySceneryPath,observeJourneyPaint,screenTile} from './helpers/journey-paint';
import { journeyFigure } from "../src/screens/first-pact/journey-figures";
import { terrainStarter } from "../src/lib/terrain-starter";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

/** The entrance card leaves on its own while a slow machine is still loading the fight, so its lines are
 * checked together. A second look can come after it has gone. */
const inOneLook=(...lines:string[])=>new RegExp(lines.map(line=>line.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[^]*'));

test('an incomplete shrine response offers a readable retry that restores the journey', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Check both shell sizes.');
    const runtime = await installUiAuditRuntime(page);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'firstPact'));
    const progress = createFirstPactProgress();
    progress.journey = { ...newJourney(), scene: { id: 'floodbell-entry', page: 0 } };
    let available = false;
    await page.route('**/api/first-pact/state', route => route.fulfill({
        json: available ? { ok: true, progress, journeyChoices: [] } : { ok: true },
    }));
    await expectUiAuditBoot(page, runtime, 'firstPact');
    const loading = page.locator('.journey-loading');
    await expect(loading.getByRole('status')).toHaveText('The journey record is incomplete. Retry the crossing.');
    await expect(loading.getByRole('button', { name: 'Return to the Tower' })).toBeInViewport();
    available = true;
    await loading.getByRole('button', { name: 'Retry crossing' }).click();
    await expect(page.locator('.cvn-root:visible').first()).toBeVisible();
    await expect(loading).toHaveCount(0);
});

test('both wheels can travel from the opened cart bay down the switchback',async({page})=>{
    for(const id of ['cart-yard','shepherd-steps']){
        const plan=journeySitePlan(id,true)!;
        const texture=await readFile(new URL('../src/assets/first-pact/journey/'+id+'-tracks.webp',import.meta.url));
        const sweep=await page.evaluate(async({route,image})=>{
            const track=new Image();
            track.src='data:image/webp;base64,'+image;await track.decode();
            const canvas=document.createElement('canvas');canvas.width=track.width;canvas.height=track.height;
            const ink=canvas.getContext('2d')!;ink.drawImage(track,0,0);
            const pixels=ink.getImageData(0,0,track.width,track.height).data;
            const path=document.createElementNS('http://www.w3.org/2000/svg','path');
            path.setAttribute('d',route);
            const length=path.getTotalLength(),cells=new Set<string>();
            let visibleWheels=0,wheelSamples=0;
            for(let distance=0;distance<=length;distance+=.05){
                const p=path.getPointAtLength(distance);
                const next=path.getPointAtLength(Math.min(length,distance+.01));
                const heading=Math.atan2(next.y-p.y,next.x-p.x);
                for(const offset of [-.42,0,.42]){
                    const x=Math.floor(p.x-offset*Math.sin(heading)),y=Math.floor(p.y+offset*Math.cos(heading));
                    cells.add(x+','+y);
                }
                for(const side of [-.36,.36]){
                    const x=Math.floor((p.x-side*Math.sin(heading))*32),y=Math.floor((p.y+side*Math.cos(heading))*32);
                    if(pixels[(y*track.width+x)*4+3]>16)visibleWheels++;
                    wheelSamples++;
                }
            }
            const start=path.getPointAtLength(0),end=path.getPointAtLength(length);
            return {coverage:visibleWheels/wheelSamples,cells:[...cells],start:[Math.floor(start.x),Math.floor(start.y)],end:[Math.floor(end.x),Math.floor(end.y)]};
        },{route:plan.cartRoute!,image:texture.toString('base64')});
        expect(sweep.coverage,id+' painted wheels follow the same route').toBeGreaterThan(.85);
        for(const cell of sweep.cells){
            const [x,y]=cell.split(',').map(Number);
            expect(siteFloor(plan.rows[y][x]),id+' wheel leaves the shelf at '+cell).toBe(true);
        }
        if(id==='cart-yard'){
            const [x,y]=sweep.start;
            expect(siteFloor(journeySitePlan(id,false)!.rows[y][x])).toBe(false);
            expect(sweep.end).toEqual(journeyArea(id)!.sites.find(s=>s.target?.area==='shepherd-steps')!.tile);
        }else{
            const gate=journeyArea('cart-yard')!.sites.find(s=>s.target?.area===id)!.target!;
            expect(sweep.start).toEqual([gate.x,gate.y]);
            const cart=plan.props.find(([art])=>art==='cart')!;
            expect(sweep.end).toEqual([cart[1],cart[2]+1]);
        }
    }
});

test('the blue kitchen door is visible from the lane and names itself within reach',async({page,isMobile},info)=>{
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(housePath=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        const paint={door:false,house:false};
        Object.assign(window,{wickbridgePaint:paint});
        const proto=CanvasRenderingContext2D.prototype;
        proto.fillText=new Proxy(proto.fillText,{apply(fn,ctx,args){
            if(ctx.canvas.closest('.journey-field')&&args[0]==='Open Siv’s kitchen door')paint.door=true;
            return Reflect.apply(fn,ctx,args);
        }});
        proto.drawImage=new Proxy(proto.drawImage,{apply(fn,ctx,args){
            if(ctx.canvas.closest('.journey-field')&&args[0] instanceof HTMLImageElement&&new URL(args[0].currentSrc).pathname===housePath){
                paint.house=true;
                const [,left,top,width,height]=args;
                Object.assign(window,{blueDoor:{x:left+width*.36,y:top+height*.75}});
            }
            return Reflect.apply(fn,ctx,args);
        }});
    },await journeySceneryPath(page,'siv-house'));
    const progress=createFirstPactProgress();
    const journey=progress.journey={...newJourney(),scene:null,cleared:['floodbell-keeper','lanternwood-keeper'],
        position:{area:'lanternwood-town',x:48,y:44},party:JOURNEY_LOANS.map(id=>'loan:'+id)};
    await page.route('**/api/first-pact/state',r=>{
        const body=r.request().postDataJSON();
        if(body.action==='journey-walk'){
            const [x,y]=body.tiles.at(-1);
            journey.position={...journey.position,x,y};
            journey.revision++;
        }else if(body.action==='journey-interact'&&body.site==='to-siv-kitchen'){
            journey.position={area:'siv-kitchen',x:12,y:8};
            journey.revision++;
        }
        return r.fulfill({json:{ok:true,progress,journeyChoices:[]}});
    });
    const painted=()=>page.evaluate(()=>(window as unknown as {wickbridgePaint:{door:boolean;house:boolean}}).wickbridgePaint);
    await page.goto('/');
    await expect.poll(painted).toEqual({house:true,door:false});
    const door=await page.evaluate(()=>(window as unknown as {blueDoor:{x:number;y:number}}).blueDoor);
    const field=page.locator('.journey-field > canvas');
    await page.screenshot({path:info.outputPath('blue-door-from-the-lane.png')});
    if(isMobile)await field.tap({position:door});else await field.click({position:door});
    await expect(page.getByRole('heading',{name:'Siv’s kitchen',exact:true})).toBeVisible();
    journey.position.area='lanternwood-town';
    journey.position.x=43;
    journey.position.y=45;
    await page.reload();
    await expect.poll(painted).toEqual({house:true,door:true});
    if(isMobile)await page.getByRole('button',{name:'Walk up',exact:true}).tap();
    else await page.locator('.journey-field > canvas').press('ArrowUp');
    await expect(page.getByRole('heading',{name:'Siv’s kitchen',exact:true})).toBeVisible();
});

const ferryPages = [
    ['wake',0,'slipway-dawn'],['doorstep',1,'floodbell-challenge','mara'],['doorstep',4,'four-bowls'],
    ['floodbell-restored',1,'four-bowls'],['floodbell-restored',2,'quiet-bell'],
    ['ferry',0,'first-crossing','fen'],['ferry',1,'first-crossing','mara'],
    ['ferry',2,'first-crossing'],['homecoming',2,'slipway-evening'],
] as const;
for(const [id,pageIndex,art,portrait] of ferryPages){
    test(`the ferry family’s window, bell and crossing resume at ${id} page ${pageIndex+1}`,async({page},info)=>{
        test.slow();
        const save=uiAuditSave();
        save.character={...save.character,level:50};
        const runtime=await installUiAuditRuntime(page,save);
        await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
        const progress=createFirstPactProgress();
        const journey=newJourney();
        progress.journey=journey;
        journey.scene={id,page:pageIndex};
        await page.route('**/api/first-pact/state',r=>r.fulfill({json:{ok:true,progress,journeyChoices:[]}}));
        await expectUiAuditBoot(page,runtime,'firstPact');
        await page.locator('.cvn-root:visible').first().waitFor();
        const backdrop=page.locator('.cvn-backdrop:visible').first();
        const src='/scenes/story/first-pact-'+art+'-v1.webp';
        await expect(backdrop).toHaveCSS('background-image',new RegExp(art+'-v1'));
        const actors=page.locator('.cvn-root:visible .cvn-actor');
        if(portrait){
            const figure=actors.locator('img[src$="/first-pact-'+portrait+'-v1.webp"]').first();
            await expect(figure).toBeVisible();
            await figure.evaluate((el:HTMLImageElement)=>el.decode());
            if(id==='ferry')await page.screenshot({path:info.outputPath(portrait+'-on-the-ferry.png'),animations:'disabled'});
        }else await expect(actors).toHaveCount(0);
        await expect(page.locator('.cvn-speaker:visible')).toHaveText(/Fen|Mara|Eda/);
        await page.evaluate(async url=>{const img=new Image();img.src=url;await img.decode();},src);
        if(['wake','ferry','homecoming'].includes(id)){
            await page.screenshot({path:info.outputPath(id+'-at-the-slipway.png'),animations:'disabled'});
        }
    });
}

test('a damaged crossing can retry and opens the latest road when entry has moved on',async({page})=>{
    const save=uiAuditSave(),progress=createFirstPactProgress();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    let reads=0,lookups=0,cleared=false;
    await page.route('**/api/pet/showdown',route=>{
        lookups++;
        return json(route,{error:'Battle expired.'},404);
    });
    await page.route('**/api/first-pact/state',route=>{
        const action=route.request().postDataJSON().action;
        if(action==='journey-state'){
            if(++reads===1)return json(route,{ok:true,progress:{journey:{}}});
            if(!cleared)return json(route,{ok:true,progress,previousBattle:'expired-court'});
        }
        const journey=newJourney();
        if(action==='journey-enter'){
            journey.revision++;
            journey.scene={id:'floodbell-entry',page:0};
        }
        return json(route,{ok:true,progress:{...progress,journey},journeyChoices:[]});
    });
    await page.goto("/",{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('status').filter({hasText:'crossing record was incomplete'})).toBeVisible();
    const retry=page.getByRole('button',{name:'Retry crossing'});
    await retry.click();
    await expect(page.getByRole('status').filter({hasText:'previous battle is still being cleared'})).toBeVisible();
    expect(reads).toBe(3);
    expect(lookups).toBe(1);
    cleared=true;
    await retry.click();
    await expect(page.getByRole('dialog',{name:'The bell stair visual novel scene'})).toBeVisible();
    expect(reads).toBe(4);
});

test('the Floodbell stair stages each speaker as a character cutout',async({page},info)=>{
    const save=uiAuditSave(),progress=createFirstPactProgress();
    save.character={...save.character,level:50};
    const runtime=await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    progress.journey={...newJourney(),scene:{id:'floodbell-entry',page:0}};
    await page.route('**/api/first-pact/state',route=>{
        if(route.request().postDataJSON()?.action==='journey-page')progress.journey!.scene!.page++;
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await expectUiAuditBoot(page,runtime,'firstPact');
    const scene=page.getByRole('dialog',{name:'The bell stair visual novel scene'});
    for(const name of ['Ona','Tev']){
        const actor=scene.locator('.cvn-actor.is-speaking');
        await expect(actor.locator('figcaption')).toHaveText(name);
        const image=actor.locator(`img[src*="/portraits/cinematic/first-pact/${name.toLowerCase()}-v1.webp"]`);
        await expect(image).toBeVisible();
        await image.evaluate((el:HTMLImageElement)=>el.decode());
        await scene.screenshot({path:info.outputPath(name.toLowerCase()+'-at-floodbell.png'),animations:'disabled'});
        if(name==='Ona')await scene.getByRole('button',{name:'Next',exact:true}).click();
    }
});

test('the saved kitchen conversation restores each sibling with transparent character art',async({page},info)=>{
    const save=uiAuditSave(),progress=createFirstPactProgress();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const journey=newJourney();
    journey.position={area:'siv-kitchen',x:5,y:5};
    progress.journey=journey;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:[]}));
    for(const [index,actor,line] of [[1,'siv-brother','You can use the door now, you know.'],[2,'siv','I know. I wanted that one.']] as const){
        journey.scene={id:'siv-kitchen',page:index};
        await page.goto('/',{waitUntil:'domcontentloaded'});
        const scene=page.locator('.cvn-root:visible');
        await expect(scene.getByText(line,{exact:true})).toBeVisible();
        const figure=scene.locator('.cvn-actor.is-speaking img[src$="/first-pact-'+actor+'-v1.webp"]');
        await expect(figure).toBeVisible();
        const corners=await figure.evaluate(async(img:HTMLImageElement)=>{
            await img.decode();
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=48;
            const c=canvas.getContext('2d')!;
            c.drawImage(img,0,0,48,48);
            return [0,47].map(x=>c.getImageData(x,0,1,1).data[3]);
        });
        expect(corners).toEqual([0,0]);
        await page.screenshot({path:info.outputPath(actor+'-in-the-kitchen.png'),animations:'disabled'});
    }
});

test('Siv and her brother remember separate things when the traveler comes back for lunch',async({page},info)=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress();
    const choices=journeyLoanChoices();
    const moment={name:'Pip',petId:'owned:pip',priority:4,line:'Both of Leth’s leads were watching Pip when you called for the switch.'};
    progress.journey={...newJourney(),scene:null,party:choices.map(c=>c.key),position:{area:'siv-kitchen',x:5,y:5},
        cleared:['floodbell-keeper','lanternwood-keeper'],sawKitchenWindow:true,wickMoment:moment};
    await page.route('**/api/first-pact/state',r=>r.fulfill({json:{ok:true,progress,journeyChoices:choices}}));
    await page.goto('/');
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await hearOut(page)).toMatch(/This one’s for Pip/);
    progress.journey.position.x=10;
    await page.reload();
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await hearOut(page)).toMatch(/I saw you at the cave window/);
    await page.reload();
    await page.getByRole('button',{name:/Journal/}).click();
    await page.getByText(/Restored towns ·/).click();
    await expect(page.getByText(moment.line)).toBeVisible();
    progress.journey={...progress.journey,position:{area:'siv-kitchen',x:5,y:5},wickMoment:{...moment,kind:'withdraw'}};
    await page.reload();
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await hearOut(page)).toMatch(/This one’s for Pip.*Good thing you called that switch/);
    await page.screenshot({path:info.outputPath('siv-remembers-pip.png')});
});

test('a keeper and the companion who faced her recall the same first match after returning',async({page},info)=>{
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(),party=choices.map(c=>c.key),progress=createFirstPactProgress();
    const site=journeyArea('floodbell-shrine')!.sites.find(s=>s.id==='keeper')!;
    const [x,y]=site.approach??site.tile;
    const memory={petId:party[1],name:choices[1].name,priority:4,line:choices[1].name+' hit Ember Ocelot while Eda’s Young Direwolf guarded.',
        reply:'I had Young Direwolf guarding. Your '+choices[1].name+' went straight for Ember Ocelot.'};
    const j=progress.journey={...newJourney(),scene:null,position:{area:'floodbell-shrine',x,y},party,
        members:party.map(key=>({key,level:16})),cleared:['floodbell-keeper'],keeperMoments:{'floodbell-keeper':memory}};
    await page.route('**/api/first-pact/state',r=>json(r,r.request().postDataJSON().action==='journey-companions'
        ?{companions:journeyCompanionRecords(j,{})}:{ok:true,progress,journeyChoices:choices}));
    await page.goto('/');
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await ask(page,'Remember our first match?')).toBe(memory.reply);
    await page.screenshot({path:info.outputPath('eda-remembers.png')});
    await page.reload();
    await page.getByRole('button',{name:'Your companions',exact:true}).click();
    const sheet=page.getByRole('dialog',{name:'Companions'});
    await expect(sheet.getByRole('heading',{name:'Learned arts'})).toBeVisible();
    await expect(sheet).not.toContainText(memory.line);
    await sheet.getByRole('button',{name:choices[1].name,exact:true}).click();
    await expect(sheet).toContainText('Lowbank · '+memory.line);
    await page.reload();
    await page.getByRole('button',{name:/Journal/}).click();
    await page.getByText(/Restored towns ·/).click();
    await expect(page.getByText(memory.line,{exact:true})).toBeVisible();
});

test('a basket carried out to the orchard finds its way back to Siv’s table',async({page},info)=>{
    test.setTimeout(90_000);
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(),town='lanternwood-town';
    const journey={...newJourney(),scene:null,cleared:['floodbell-keeper','lanternwood-keeper'],
        party:JOURNEY_LOANS.map(id=>'loan:'+id),position:{area:'moth-orchard',x:4,y:24},
        townErrands:{[town]:1}};
    const witness=journeyArea(town)!.sites.find(s=>s.id==='witness')!;
    const [x,y]=witness.approach??witness.tile;
    progress.journey={...journey,townErrands:{},position:{area:town,x,y}};
    await page.route('**/api/first-pact/state',r=>r.fulfill({json:{ok:true,progress,journeyChoices:[]}}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const journal=page.getByRole('button',{name:'Journal',exact:true});
    const people=page.getByRole('region',{name:'People on the road'});
    await page.getByRole('button',{name:/Interact E/}).click();
    const talk=page.getByRole('dialog',{name:'Talk'});
    expect(await ask(page,'Can I give you a hand?')).toContain(JOURNEY_ROADS[1].returnInvitation);
    // Following the errand is the end of the conversation.
    await talkChoices(page).filter({hasText:'Follow this errand on the atlas'}).click();
    await expect(talk).toHaveCount(0);
    await journal.click();
    const mark=page.getByRole('region',{name:'Atlas mark'});
    await expect(mark.getByRole('heading',{name:'Siv’s basket'})).toBeVisible();
    await page.getByText('Restored towns · 2/6',{exact:true}).click();
    await page.getByText('Siv · Wickbridge kitchen',{exact:true}).click();
    await expect(page.getByRole('button',{name:'Stop following this errand'})).toHaveAttribute('aria-pressed','true');
    await page.screenshot({path:info.outputPath('siv-invitation.png')});
    progress.journey=journey;
    await page.reload({waitUntil:'domcontentloaded'});
    await journal.click();
    await expect(mark.getByRole('heading',{name:'Kitchen table'})).toBeVisible();
    await people.getByText('Directions from Moth Orchard',{exact:true}).click();
    await expect(people.getByRole('listitem')).toHaveCount(2);
    await expect(people.getByRole('list')).toContainText('Knock at Siv’s back door');
    journey.passages={'pear-gate':{key:'loan:rare-10',name:'Silver Owl'}};
    await page.reload({waitUntil:'domcontentloaded'});await journal.click();
    await people.getByText('Directions from Moth Orchard',{exact:true}).click();
    await expect(people.getByRole('listitem')).toHaveCount(2);
    await expect(people.getByRole('listitem').nth(0)).toContainText('Enter Siv’s pear yard');
    await expect(people.getByRole('listitem').nth(1)).toContainText('Open Siv’s blue door');
    await expect(people).toContainText('Kitchen table');
    await people.screenshot({path:info.outputPath('orchard-errand-directions.png')});
    journey.position={area:'siv-kitchen',x:9,y:6};
    await page.reload({waitUntil:'domcontentloaded'});await journal.click();
    await people.getByText('Directions from Siv’s kitchen',{exact:true}).click();
    await expect(people).toContainText('Within reach.');
    progress.journey={...journey,townErrands:{},seenJobs:[town]};
    await page.reload({waitUntil:'domcontentloaded'});await journal.click();
    await expect(mark).toHaveCount(0);
    await expect(people.locator('summary')).toHaveText('Wickbridge kitchen · Complete');
    await people.locator('summary').click();
    await expect(people).toContainText('Two bowls sit side by side.');
    await expect(people.getByText('Directions from Siv’s kitchen')).toHaveCount(0);
});

/** Opens a road fight on the journey and returns the state the server would send. */
function trainerFight(progress:FirstPactProgress,encounter:string,sessionId='road-'+encounter){
    const j=progress.journey!;
    const session=createJourneyShowdown(journeyEncounter(encounter)!,journeyTeam(j,j.party,{}),'AuditNinja',sessionId,103);
    progress.journey={...j,revision:j.revision+1,fight:{encounter,sessionId,party:j.party}};
    return {...showdownStateView(session),journeyEncounterId:encounter,journeyTell:journeyOrderPlan(session)?.tell};
}

// Native roles are derived from the numeric variant, not a saved role label.
const PACT_IDS = ["pact-rill-0", "pact-moss-1", "pact-kite-2", "pact-bramble-3"] as const;

function pet(id: string, name: string, nickname: string, role: "defender" | "tracker" | "assassin" | "sage") {
    return {
        id,
        name,
        nickname,
        role,
        rarity: "rare",
        level: 70,
        xp: 0,
        maxLevel: 100,
        hp: 500,
        attack: 80,
        defense: 80,
        speed: 80,
        jutsus: [],
        unlockedForPve: true,
        happiness: 90,
    };
}

function completedReturnProgress(): FirstPactProgress {
    const base = createFirstPactProgress(1_700_000_000_000);
    return {
        ...base,
        chapter: 4,
        mainStep: "return-to-threshold",
        courtStanding: 1_600,
        flags: ["crossed-celestial-threshold"],
        lastPosition: { x: 67, y: 16, district: "bell-quarter" },
        mainQuest: {
            omens: ["bell", "aqueduct", "gardens"],
            battleProofs: ["court-menagerie", "lattice-guardian"],
            pactVow: "open-road",
            latticeCompanionIds: [...PACT_IDS],
            pactCompanionIds: [...PACT_IDS],
            pactCompanionNames: ["Rill", "Moss", "Kite", "Bramble"],
        },
        stableQuest: {
            status: "complete",
            tournamentWins: 3,
            battleProofs: ["stable-first-bell", "stable-second-bell", "stable-final-bell"],
        },
        finalTrial: { wins: 4, battleProofs: ["one", "two", "three", "four"] },
        writs: ["writ-silencing", "writ-audit", "writ-pruning", "writ-impound"],
        writProofs: ["silencing", "audit", "pruning", "impound"],
        findings: ["writ-silencing", "writ-audit", "writ-pruning", "writ-impound"],
        aftermathVisits: [],
    };
}

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function journeyLoanChoices() {
    return JOURNEY_LOANS.map(species => {
        const pet = canonicalPetTemplate(species)!;
        return {species, key:'loan:'+species, name:String(pet.name), image:pet.image as string|undefined, owned:false};
    });
}

test('a reserve watches at the Ropewalk and its party sheet remembers the visit',async({page},info)=>{
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(),party=choices.map(c=>c.key),progress=createFirstPactProgress();
    const area=journeyArea('ropewalk')!,animal=area.sites.find(s=>s.kind==='animal')!;
    const [x,y]=animal.approach!;
    progress.journey={...newJourney(),position:{area:area.id,x,y},party,members:party.map(key=>({key,level:7})),scene:null};
    let reads=0;
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-companions'){
            if(++reads===1)return json(route,{error:'offline'},503);
            return json(route,{companions:journeyCompanionRecords(j,{})});
        }
        if(body.action==='journey-swap'){
            expect([body.first,body.second]).toEqual([party[2],party[0]]);
            progress.journey={...j,revision:j.revision+1,party:[party[2],party[1],party[0],party[3]]};
        }
        if(body.action==='journey-interact'){
            expect(body.companion).toBe(party[2]);
            progress.journey={...j,revision:j.revision+1,wildlife:{[area.id]:body.companion}};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/');
    await page.getByRole('button',{name:/Interact E/}).click();
    await answer(page,'Bring another companion');
    const talk=page.getByRole('dialog',{name:'Talk'});
    await talk.getByText('Bring another companion',{exact:true}).click();
    await talk.getByRole('button',{name:'Watch with '+choices[2].name}).click();
    await expect(page.getByRole('status').filter({hasText:'Recorded in your wildlife journal'})).toBeVisible();
    await page.getByRole('button',{name:'Back to the road'}).click();
    const open=page.getByRole('button',{name:'Your companions',exact:true});
    await open.click();
    const sheet=page.getByRole('dialog',{name:'Companions',exact:true});
    await expect(sheet.getByRole('alert')).toBeVisible();
    await sheet.getByRole('button',{name:'Try again'}).click();
    await expect(sheet.getByRole('heading',{name:'Learned arts'})).toBeVisible();
    await expect(sheet.getByText('On the road together',{exact:true})).toHaveCount(0);
    await sheet.getByRole('button',{name:choices[2].name,exact:true}).click();
    await expect(sheet).toContainText(HABITATS.floodbell.habitatMemory);
    await expect(sheet).toContainText('18 Growth Points to spend');
    const record=journeyCompanionRecords(progress.journey!,{}).find(r=>r.key===party[2])!;
    await sheet.locator('.journey-companion-arts .journey-directions:not(:has(.pact-set)) > summary').filter({hasText:record.arts[1].name}).first().click();
    await expect(sheet.getByText(record.arts[1].effect,{exact:true})).toBeVisible();
    await expect(sheet).toContainText('At Lv 10');
    const bounds=await sheet.boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await sheet.screenshot({path:info.outputPath('companion-road-record.png')});
    await sheet.getByRole('button',{name:'Reserve 1 · Switch places'}).click();
    const swaps=sheet.getByRole('group',{name:'Swap '+choices[2].name+' with'});
    await expect(swaps.getByRole('button')).toHaveCount(3);
    await swaps.getByRole('button',{name:new RegExp(choices[0].name)}).click();
    await expect(sheet.getByRole('status')).toHaveText(choices[2].name+' is now Lead 1.');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await page.reload();
    await open.click();
    await expect(sheet.getByRole('button',{name:'Lead 1 · Switch places'})).toBeVisible();
    await expect(sheet.getByRole('region',{name:choices[2].name})).toBeVisible();
    await sheet.getByRole('button',{name:choices[2].name,exact:true}).click();
    await expect(sheet).toContainText(record.arts[1].name);
    await expect(sheet).toContainText(HABITATS.floodbell.habitatMemory);
    expect(reads).toBe(3);
});

test('the first level-up previews the same art the companion learns at the shrine',async({page},info)=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(),party=choices.map(c=>c.key),progress=createFirstPactProgress();
    progress.journey={...newJourney(),position:siteSpot('floodbell-road','stop-2'),scene:null,
        members:party.map(key=>({key,level:1})),party};
    function win(id:string){
        const j=progress.journey!,encounter=journeyEncounter(id)!;
        const team=journeyTeam(j,party,{}), sessionId='growth-'+id;
        const fight={sessionId,encounter:id,party,partyNames:Object.fromEntries(team.map(p=>[p.id,p.name])),
            arts:journeyTrainingNews(j,encounter,team)};
        progress.journey=recordJourneyResult({...j,fight},sessionId,true);
    }
    win('floodbell-handler');
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-ack-result' && body.sessionId===progress.journey!.lastResult?.sessionId)
            progress.journey={...progress.journey!,lastResult:null};
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/');
    const result=page.getByRole('dialog',{name:'Battle result'});
    const rows=result.getByRole('listitem');
    await expect(rows).toHaveCount(4);
    await expect(rows.first()).toContainText('At Lv 5 · Young Direwolf Iron Brace');
    await expect(rows.first()).toContainText('Lv 1 → 4 · +9 Growth Points');
    for(const row of await rows.all())await expect(row).toContainText(/HP \+\d+(?: · Attack \+\d+)?(?: · Defense \+\d+)?(?: · Speed \+\d+)?/);
    await result.getByRole('button',{name:'Continue'}).click();
    await expect(result).toHaveCount(0);
    progress.journey!.position={area:'floodbell-shrine',x:8,y:12};
    win('floodbell-acolyte-a');
    await page.reload();
    await expect(rows.first()).toContainText('Learned Young Direwolf Iron Brace');
    await expect(rows.nth(3)).toContainText('Learned Cyclone Harrier Mend');
    await expect(rows.first()).toContainText('Lv 4 → 7 · +9 Growth Points');
    await rows.nth(3).locator('summary').click();
    await expect(rows.nth(3).getByText(/Restores 17.5% max HP/)).toBeVisible();
    await result.screenshot({path:info.outputPath('learned-shrine-arts.png')});
    await result.getByRole('button',{name:'Continue'}).click();
    await page.reload();
    await expect(page.getByRole('button',{name:/Interact E/})).toBeVisible();
    await expect(result).toHaveCount(0);
});

test('the bank paints the selected starter, Mara and Fen and preserves a custom owner during art loss',async({page},info)=>{
    test.skip(!['chromium-mobile','chromium-desktop'].includes(info.project.name),'Journey canvas on phone and desktop');
    const save=uiAuditSave(),custom=info.project.name==='chromium-desktop';
    save.character={...save.character,level:50,starterWorldModel:'starter-two',
        ...(custom?{playerModel:{assetId:'a'.repeat(32),version:'f'.repeat(64)},avatarImage:'/portraits/toma-reed.webp'}:{})};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        const painted=new Set<string>();
        Object.assign(window,{bankFigures:painted});
        const original=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=new Proxy(original,{apply(fn,ctx,args){
            if(ctx.canvas.closest('.journey-field')&&args[0] instanceof HTMLImageElement)
                painted.add(new URL(args[0].src).pathname);
            return Reflect.apply(fn,ctx,args);
        }});
    });
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,scenes:['wake','doorstep'],position:{area:'home-bank',x:23,y:35}};
    await page.route('**/api/first-pact/state',route=>json(route,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const painted=()=>page.evaluate(()=>[...(window as unknown as {bankFigures:Set<string>}).bankFigures]);
    await expect.poll(painted).toEqual(expect.arrayContaining(['/world-figures/v1/courier.webp',
        '/world-figures/v1/elder-sova.webp',custom?'/portraits/toma-reed.webp':terrainStarter('starter-two','')!.standing]));
    // The traveler wears the painted starter outfit, never the retired still or the other starter.
    for(const old of ['/world-figures/v1/starter-one.webp','/world-figures/v1/starter-two.webp',terrainStarter('starter-one','')!.standing])
        expect(await painted()).not.toContain(old);
    if(custom)expect(await painted()).not.toContain(terrainStarter('starter-two','')!.standing);
});

test('journey paints the equipped walking model and the rope spinner turns and plants her feet',async({page},info)=>{
    const art=process.env.SECTOR_MODEL_TEST_ART_BASE;
    test.skip(!art||!['chromium-desktop','chromium-mobile'].includes(info.project.name),'Requires the published sector motion pages');
    test.setTimeout(120_000);
    await page.emulateMedia({reducedMotion:'no-preference'});
    const assetId='d'.repeat(32), save=uiAuditSave();
    save.character={...save.character,level:50,starterWorldModel:'starter-one',
        playerModel:{assetId,version:starterTwoPin.manifestSha256}};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/world/sector-layout',route=>json(route,{
        obstaclesEnabled:true,playerGaitsEnabled:true,modelArtBase:'/journey-model-check',
    }));
    // Serve a real, pinned model as the equipped slot. A mistaken starter request stays distinct.
    const requested=new Set<string>();
    await page.route('**/journey-model-check/**',async route=>{
        const part=new URL(route.request().url()).pathname.split('/journey-model-check/')[1];
        requested.add(part);
        const source=part.replace('players/'+assetId+'/','starter-two/');
        const response=await route.fetch({url:art+'/'+source});
        await route.fulfill({response});
    });
    const progress=createFirstPactProgress(),choices=journeyLoanChoices();
    progress.journey={...newJourney(),scene:null,position:{area:'ropewalk',x:19,y:11},scenes:['wake','doorstep']};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-walk'){
            let previous:Tile=[j.position.x,j.position.y];
            for(const tile of body.tiles){expect(journeyDistance(previous,tile)).toBe(1);previous=tile;}
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,revision:j.revision+1,position:{...j.position,x,y}};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const actor=page.locator('.journey-field [data-traveler] .sector-model-figure').first();
    const spinner=page.locator('[data-resident="ropewalk/spinner"] .sector-model-figure');
    await expect(actor).toHaveAttribute('data-gait','idle',{timeout:45_000});
    await expect(spinner).toHaveAttribute('data-gait','walk',{timeout:45_000});
    await expect(spinner).toHaveAttribute('data-gait','idle');
    expect(requested.has('players/'+assetId+'/'+starterTwoPin.manifestSha256+'.json')).toBe(true);
    expect([...requested].some(s=>s.startsWith('starter-one/'))).toBe(false);
    const touch=info.project.name==='chromium-mobile'?await page.context().newCDPSession(page):null;
    for(const [direction,facing] of [['Right','2'],['Left','6']]){
        if(touch){
            const button=await page.getByRole('button',{name:'Walk '+direction.toLowerCase(),exact:true}).boundingBox();
            expect(button).toBeTruthy();
            await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:button!.x+button!.width/2,y:button!.y+button!.height/2}]});
        }else await page.keyboard.down('Arrow'+direction);
        try {
            await expect(actor).toHaveAttribute('data-gait','walk');
            await expect(actor).toHaveAttribute('data-facing',facing);
            if(direction==='Right')await page.screenshot({path:info.outputPath('equipped-walking-on-ropewalk.png')});
        } finally {
            if(touch)await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            else await page.keyboard.up('Arrow'+direction);
        }
        await expect(actor).toHaveAttribute('data-clip','idle');
        await expect(actor).toHaveAttribute('data-facing',facing);
    }
    await touch?.detach();
    if(!touch){
        for(const key of ['ArrowRight','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','ArrowLeft']){
            await Promise.all([
                page.waitForResponse(r=>r.url().endsWith('/api/first-pact/state')&&r.request().postDataJSON()?.action==='journey-walk'),
                page.keyboard.press(key),
            ]);
        }
    }
    await page.getByRole('button',{name:'Zoom in on the road'}).click();
    await expect(actor).toHaveAttribute('data-clip','idle');
    await expect(actor).toHaveAttribute('data-facing','6');
    await page.unrouteAll({behavior:'wait'});
});

// Measure the actual pixels painted above the player's ground shadow. An atlas
// frame may include transparent padding and the equipped model has its own scale.
async function readPainting(image:Locator) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(()=>image.evaluate(async (img:HTMLImageElement)=>{
        if (!img.complete || !img.naturalWidth || img.currentSrc!==img.src) return false;
        try { await img.decode(); return true; }
        catch { return false; }
    })).toBe(true);
}

async function reloadJourneyField(page:Page){
    await page.reload({waitUntil:'domcontentloaded'});
    await page.bringToFront();
    await page.locator('.journey-field > canvas').waitFor({state:'visible'});
}

async function paintedAvatarHeight(page:Page) {
    return page.locator('.journey-field > canvas').evaluate(async canvas => {
        const field = canvas as HTMLCanvasElement, ctx = field.getContext('2d')!;
        const ellipse = ctx.ellipse, drawImage = ctx.drawImage;
        let feet: {x:number;y:number} | undefined;
        try {
            return await new Promise<number>((resolve,reject) => {
                const timeout = window.setTimeout(() => reject(new Error('No walking avatar painted')),5000);
                ctx.ellipse = new Proxy(ellipse,{apply(fn,receiver,args){
                    if(Math.abs(args[2]/args[3]-.21/.055)<.01)feet = {x:args[0],y:args[1]};
                    return Reflect.apply(fn,receiver,args);
                }});
                ctx.drawImage = new Proxy(drawImage,{apply(fn,receiver,args){
                    if (!feet || !(args[0] instanceof HTMLImageElement) || !/starter-|\/sector-starters\/|\/world-figures\//.test(args[0].currentSrc)) return Reflect.apply(fn,receiver,args);
                    const ratio = field.height/field.clientHeight;
                    const left = Math.max(0,Math.floor((feet.x-80)*ratio)), top = Math.max(0,Math.floor((feet.y-150)*ratio));
                    const width = Math.min(field.width-left,Math.ceil(160*ratio)), height = Math.min(field.height-top,Math.ceil(155*ratio));
                    feet = undefined;
                    const before = ctx.getImageData(left,top,width,height).data;
                    const result = Reflect.apply(fn,receiver,args);
                    const after = ctx.getImageData(left,top,width,height).data;
                    let min=height,max=-1;
                    for (let i=0;i<before.length;i+=4) {
                        if (Math.max(...[0,1,2].map(k=>Math.abs(before[i+k]-after[i+k])))<14) continue;
                        const y=Math.floor(i/(4*width)); min=Math.min(min,y); max=Math.max(max,y);
                    }
                    if (max>=min) {window.clearTimeout(timeout);resolve((max-min+1)/ratio);}
                    return result;
                }});
            });
        } finally {ctx.ellipse=ellipse;ctx.drawImage=drawImage;}
    });
}

test("a loss at Floodbell brings Mara's line back with the saved home refuge", async ({page}, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'Home refuge dialogue recovery');
    const save = uiAuditSave();
    save.character = {...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1','firstPact'));
    const choices = journeyLoanChoices(), party = choices.map(p => p.key);
    const progress = createFirstPactProgress(), encounter = 'floodbell-keeper';
    progress.journey = {...newJourney(), scene:null, party, members:party.map(key=>({key,level:10})),
        scenes:['wake','doorstep','floodbell-challenge'], cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b'],
        lastKeeperDefeat:encounter, lastResult:{sessionId:'return-home',encounter,won:false,levels:[]}};
    await page.route('**/api/first-pact/state',route => {
        const body = route.request().postDataJSON();
        if (body.action === 'journey-ack-result') {
            expect(body.sessionId).toBe('return-home');
            const j = progress.journey!;
            progress.journey = {...j,lastResult:null,revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const recap = page.getByRole('dialog',{name:'Battle result'});
    await expect(recap).toContainText('Sit down before you take the stairs.');
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(recap).toContainText('I put your bowls out to dry.');
    await page.keyboard.press('Escape');
    await expect(recap.getByRole('button',{name:'Continue'})).toBeFocused();
    await recap.getByRole('button',{name:'Continue'}).click();
    await expect(page.getByRole('button',{name:/Interact E/})).toBeEnabled();
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(page.getByRole('button',{name:/Interact E/})).toBeEnabled();
    await expect(recap).toHaveCount(0);
});

test('a defeated traveler can mark a handler’s exact post from a distant refuge',async({page},info)=>{
    test.slow();
    const save=uiAuditSave(), choices=journeyLoanChoices(), party=choices.map(p=>p.key);
    save.character={...save.character,level:50};
    const runtime=await installUiAuditRuntime(page,save);
    const atlasKey='firstPact.atlasMark.auditninja';
    await page.addInitScript(key=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        if(!localStorage.getItem(key))localStorage.setItem(key,'wick-hollow');
    },atlasKey);
    const progress=createFirstPactProgress(), refuge={area:'lanternwood-rest',x:4,y:5};
    progress.journey={...newJourney(),position:refuge,refuge,scene:null,party,members:party.map(key=>({key,level:20})),
        scenes:['doorstep'],cleared:['floodbell-keeper'],lastResult:{sessionId:'first-stop',encounter:'floodbell-handler',won:false,levels:[]}};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-ack-result'){
            expect(body.sessionId).toBe(j.lastResult?.sessionId);
            progress.journey={...j,lastResult:null,revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await expectUiAuditBoot(page,runtime,'firstPact');
    const recap=page.getByRole('dialog',{name:'Battle result'});
    await recap.waitFor({state:'visible'});
    await expect(recap.getByRole('button',{name:'Mark Tovin on Slipway Road'})).toBeVisible();
    await expect(recap.getByRole('button',{name:'Continue'})).toBeFocused();
    await recap.getByRole('button',{name:'Continue'}).click();
    await expect(recap).toHaveCount(0);
    expect(await page.evaluate(key=>localStorage.getItem(key),atlasKey)).toBe('wick-hollow');
    progress.journey={...progress.journey!,lastResult:{sessionId:'second-stop',encounter:'floodbell-spur-a',won:false,levels:[]}};
    await reloadJourneyField(page);
    const markPost=recap.getByRole('button',{name:'Mark Kes on Slipway Road'});
    await expect(markPost).toBeVisible();
    if(info.project.name==='chromium-mobile')await page.screenshot({path:info.outputPath('kes-at-the-refuge.png')});
    await markPost.click();
    await expect(recap).toHaveCount(0);
    expect(progress.journey.position).toEqual(refuge);
    await reloadJourneyField(page);
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const mark=page.getByRole('region',{name:'Atlas mark'});
    await expect(mark).toContainText('Kes');
    await expect(mark).toContainText('Slipway Road');
    await mark.getByText('Directions from Wickbridge healer house').click();
    await expect(mark).toContainText('Return to Wickbridge');
    expect(await page.evaluate(key=>localStorage.getItem(key),atlasKey)).toBe('floodbell-road/spur-0');
    for(const [encounter,target] of [['wick-hollow-guardian','wick-hollow/pool-guardian'],['sitting-4','tournament/rail']]){
        const j=progress.journey!, tournament=encounter==='sitting-4';
        progress.journey={...j,cleared:tournament?JOURNEY_ROADS.map(r=>r.id+'-keeper'):j.cleared,
            lastResult:{sessionId:encounter,encounter,won:false,levels:[]}};
        await reloadJourneyField(page);
        const opponent=tournament?'Tournament rail':'Ironback Turtle';
        if(tournament)await expect(recap).toContainText('Your next sitting starts with Fen and the ferry crew');
        await recap.getByRole('button',{name:new RegExp('Mark '+opponent+' at ')}).click();
        await expect(recap).toHaveCount(0);
        await reloadJourneyField(page);
        await page.getByRole('button',{name:'Journal',exact:true}).click();
        await expect(mark).toContainText(opponent);
        await mark.getByText('Directions from Wickbridge healer house').click();
        await expect(mark).toContainText('Return to Wickbridge');
        expect(await page.evaluate(key=>localStorage.getItem(key),atlasKey)).toBe(target);
        if(!tournament)await mark.screenshot({path:info.outputPath('route-back-to-the-pool.png')});
    }
    const rematch:JourneyProgress={...progress.journey!,lastResult:null,cleared:[],roadDefeats:['floodbell-handler']};
    const [x,y]=watchedLane(rematch,'floodbell-road','stop-2').at(-1)!;
    progress.journey={...rematch,position:{area:'floodbell-road',x,y}};
    await page.route('**/api/pet/showdown',route=>json(route,{ok:true,state:trainerFight(progress,'floodbell-handler')}));
    await reloadJourneyField(page);
    // He caught the traveler in his lane, so his line is on the card and there is no team sheet.
    await page.getByRole('button',{name:'Face Tovin E'}).click();
    const entrance=page.getByRole('region',{name:'Opponent entrance'});
    await expect(entrance).toContainText(inOneLook('Keep the gloves.','Tovin sends out Tiny Wolf.'),{timeout:45_000});
    await expect(page.getByRole('dialog',{name:'Formation'})).toHaveCount(0);
    if(info.project.name==='chromium-desktop')await page.screenshot({path:info.outputPath('tovin-remembers.png')});
});

test('Sella confirms the saved blue bowl and recognizes it when a defeated traveler returns',async({page})=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(),foot={area:'floodbell-rest',x:4,y:5};
    progress.journey={...newJourney(),scene:null,position:foot};
    await page.route('**/api/first-pact/state',route=>{
        const j=progress.journey!,body=route.request().postDataJSON();
        if(body.action==='journey-interact'&&body.site==='healer')progress.journey={...j,refuge:foot,revision:j.revision+1};
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await answer(page,'Rest here')).toContain('Leave a bowl on that hook');
    await expect(page.getByRole('status').filter({hasText:'Sella · There. Yours is the blue one by the door.'})).toBeVisible();
    await expect(page.getByRole('status').filter({hasText:'Rest point saved · Lowbank'})).toBeVisible();
    expect(progress.journey.refuge).toEqual(foot);
    progress.journey={...progress.journey,lastResult:{sessionId:'healer-return',encounter:'floodbell-keeper',won:false,levels:[]}};
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(page.getByRole('dialog',{name:'Battle result'})).toContainText('Your bowl was where you left it.');
});

test('the painted bowl table opens the party and the healer remembers which house holds your bowl',async({page,isMobile})=>{
    const save=uiAuditSave();save.character={...save.character,level:50};
    await observeJourneyPaint(page);
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(),party=choices.map(p=>p.key),progress=createFirstPactProgress();
    const room=journeyArea('saltwake-rest')!,table=room.sites.find(s=>s.kind==='party')!;
    const [x,y]=table.approach!;
    progress.journey={...newJourney(),scene:null,party,members:party.map(key=>({key,level:61})),
        position:{area:room.id,x,y},refuge:{area:room.id,x:4,y:5}};
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices}));
    await page.goto('/');
    const field=page.locator('.journey-field > canvas');
    await expect(field).toBeVisible();
    const position=await screenTile(page,room.id,table.paint!,.25);
    if(isMobile)await field.tap({position});else await field.click({position});
    await expect(page.getByRole('heading',{name:'Choose your companions'})).toBeVisible();
    progress.journey.position={...progress.journey.refuge};
    await page.reload();
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await hearOut(page)).toContain('I kept that towel for you.');
});

for(const mode of ['audible','muted','rescued','lunch'] as const)test('the quarry knocking signal on the walking approach ('+mode+')',async({page,isMobile,browserName})=>{
    const atShed=mode==='lunch';
    if(atShed)test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(mode=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        localStorage.setItem('audioMuted',mode==='muted'?'1':'0');
        const Context=window.AudioContext??(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
        const probe={available:!!Context,decoded:false,starts:0}, files=new WeakSet<ArrayBuffer>(), sounds=new WeakSet<AudioBuffer>();
        Object.assign(window,{quarryAudio:probe});
        if(!Context)return; // This port still runs the caption, movement and rescue checks.
        const bytes=Response.prototype.arrayBuffer, decode=Context.prototype.decodeAudioData, start=AudioBufferSourceNode.prototype.start;
        Response.prototype.arrayBuffer=async function(){
            const data=await bytes.call(this);
            if(this.url.includes('/quarry-knocks.'))files.add(data);
            return data;
        };
        Context.prototype.decodeAudioData=function(...args){
            const result=decode.apply(this,args);
            if(files.has(args[0]))void result.then(buffer=>{sounds.add(buffer);probe.decoded=true;},()=>{});
            return result;
        };
        AudioBufferSourceNode.prototype.start=function(...args){
            if(this.buffer&&sounds.has(this.buffer))probe.starts++;
            return start.apply(this,args);
        };
    },mode);
    const choices=journeyLoanChoices(),progress=createFirstPactProgress();
    const journey:JourneyProgress={...newJourney(),party:choices.map(c=>c.key),scene:null,
        townErrands:atShed?{'embervault-town':1}:{},cleared:atShed||mode==='rescued'?['embervault-keeper']:[]};
    // The knocking carries six paces from the boards. Start eight paces out, walking toward them.
    const boards=areaSite('embervault-road','field-note').paint!;
    progress.journey={...journey,position:atShed?{area:'embervault-town',x:68,y:50}:findGround(journey,'embervault-road',
        (x,y,open)=>journeyDistance([x-1,y],boards)===7&&journeyDistance([x-2,y],boards)===6&&[1,2,3].every(step=>open(x-step,y)))};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-walk'){
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,position:{...j.position,x,y},revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const canvas=page.locator('.journey-field > canvas');
    const cue=page.getByText(atShed?'Three knocks from the serving hatch, east of the bench.':'Three knocks come from behind the boards.',{exact:true});
    await canvas.focus();
    const audio=()=>page.evaluate(()=>(window as unknown as {quarryAudio:{available:boolean;decoded:boolean;starts:number}}).quarryAudio);
    const {available}=await audio();
    if(browserName==='chromium')expect(available).toBe(true);
    const plays=available&&(mode==='audible'||atShed);
    await expect(cue).toHaveCount(0);
    const first=progress.journey.position.x-1;
    for(const x of [first,first-1,first-2]){
        if(isMobile)await page.getByRole('button',{name:'Walk left',exact:true}).tap();
        else await page.keyboard.press('ArrowLeft');
        await expect.poll(()=>progress.journey?.position.x).toBe(x);
        if(x===first&&plays)await expect.poll(async()=>(await audio()).decoded).toBe(true);
        if(x===first||mode==='rescued')await expect(cue).toHaveCount(0);
        else await expect(cue).toBeVisible();
    }
    await expect.poll(audio).toEqual({available,decoded:plays,starts:plays?1:0});
});

test('three quick directions carry the traveler around a corner while the first step is being saved',async({page,isMobile})=>{
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(), progress=createFirstPactProgress();
    // One pace on, the way north is shut, and the lane turns south and then west.
    const start=findGround({...newJourney(),party:choices.map(p=>p.key)},'embervault-road',
        (x,y,open)=>open(x-1,y)&&!open(x-1,y-1)&&open(x-1,y+1)&&open(x-2,y+1));
    progress.journey={...newJourney(),scene:null,position:start,party:choices.map(p=>p.key)};
    const visited:Tile[]=[];
    let releaseFirst:()=>void=()=>{};
    const firstReply=new Promise<void>(resolve=>{releaseFirst=resolve;});
    await page.route('**/api/first-pact/state',async route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-walk'){
            const first=!visited.length;
            visited.push(...body.tiles);
            if(first)await firstReply;
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,revision:j.revision+1,position:{...j.position,x,y}};
        }
        await json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/');
    await page.locator('.journey-field > canvas').focus();
    async function press(dir:'Left'|'Down'|'Up'){
        if(isMobile)await page.getByRole('button',{name:'Walk '+dir.toLowerCase(),exact:true}).tap();
        else await page.keyboard.press('Arrow'+dir);
    }
    try{
        await press('Left');
        await expect.poll(()=>visited.length).toBe(1);
        // A blocked turn leaves the next press usable.
        await press('Up');
        await press('Down');
        await press('Left');
    }finally{releaseFirst();}
    const {x,y}=start;
    await expect.poll(()=>visited).toEqual([[x-1,y],[x-1,y+1],[x-2,y+1]]);
    await expect.poll(()=>progress.journey?.position).toEqual({area:'embervault-road',x:x-2,y:y+1});
});

test('the last walking step accepts one interaction and waits for the confirmed tile',async({page},info)=>{
    test.slow(); // Each of the five landings starts from a fresh page and save.
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(), progress=createFirstPactProgress();
    let answer: (()=>void)|undefined, requests=0, correctLanding=false;
    await page.route('**/api/first-pact/state',async route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-walk'){
            requests++;
            await new Promise<void>(resolve=>{answer=resolve;});
            const j=progress.journey!, [x,y]=body.tiles.at(-1);
            progress.journey={...j,position:correctLanding?j.position:{...j.position,x,y},revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    const seasoned:JourneyProgress={...newJourney(),scene:null,cleared:['floodbell-keeper'],party:choices.map(p=>p.key)};
    const tides=stepTowards(seasoned,'floodbell-road','field-note');
    // Already beside the post, the tile the server keeps and the one that was asked for both reach it.
    const {x:px,y:py}=tides.lands;
    for(const [area,x,y,dir,heading,outcome] of [
        ['wick-hollow',28,7,'Right','Bowl in the red shutter','open'],
        ['floodbell-road',tides.from.x,tides.from.y,tides.direction,'Three Tides','open'],
        ['wick-hollow',17,29,'Right','Ironback Turtle','guard'],
        ['floodbell-road',px,py,'Right','Three Tides','corrected'],
        ['floodbell-road',px,py,'Right','Three Tides','blur'],
    ] as const){
        progress.journey={...newJourney(),scene:null,position:{area,x,y},cleared:['floodbell-keeper'],party:choices.map(p=>p.key)};
        const before=requests;
        correctLanding=outcome==='corrected';
        await page.goto('/');
        await page.locator('.journey-field > canvas').first().focus();
        if(info.project.use.isMobile)await page.getByRole('button',{name:'Walk '+dir.toLowerCase(),exact:true}).tap();
        else await page.keyboard.press('Arrow'+dir);
        await expect.poll(()=>requests).toBe(before+1);
        try{
            if(info.project.use.isMobile)await page.getByRole('button',{name:/Interact E/}).tap({timeout:2500});
            else {await page.keyboard.press('e');await page.keyboard.press('e');}
            if(outcome==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
            await expect(page.getByRole('dialog')).toHaveCount(0);
            if(outcome==='blur'||outcome==='corrected'){
                // Hold the reply longer than a full stride and give the adopted save a visible marker.
                await page.waitForTimeout(400);
                progress.journey!.cleared.push('lanternwood-keeper');
            }
        }finally{answer?.();}
        if(outcome==='blur'||outcome==='corrected'){
            // The original and requested tiles can both reach this post. A cancelled
            // interaction must stay closed until the player chooses it again.
            await expect(page.locator('.journey-status')).toContainText('2 / 6 seals');
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await page.getByRole('button',{name:/Interact E/}).click();
        }
        await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
        if(outcome==='guard'){
            await finishTalk(page);
            await expect(page.getByRole('button',{name:'Begin battle'})).toBeEnabled();
        }
        await expect(page.getByRole('dialog')).toHaveCount(1);
        expect(requests).toBe(before+1);
    }
});

test('a tap in the kitchen walks up to each sibling and leaves room to talk',async({page,isMobile},info)=>{
    const save=uiAuditSave(),progress=createFirstPactProgress();
    save.character={...save.character,level:50};
    await observeJourneyPaint(page);
    await installUiAuditRuntime(page,save);
    const art=process.env.SECTOR_MODEL_TEST_ART_BASE;
    if(art){
        await page.route('**/api/world/sector-layout',route=>json(route,{obstaclesEnabled:true,playerGaitsEnabled:true,modelArtBase:'/kitchen-models'}));
        await page.route('**/kitchen-models/**',async route=>{
            const file=new URL(route.request().url()).pathname.slice('/kitchen-models'.length);
            await route.fulfill({response:await route.fetch({url:art+file})});
        });
    }
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const area=journeyArea('siv-kitchen')!,choices=journeyLoanChoices();
    const j=progress.journey={...newJourney(),party:choices.map(c=>c.key),scene:null,scenes:[area.id],
        position:{area:area.id,x:8,y:4}};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-walk'){
            const [x,y]=body.tiles.at(-1);j.position={area:area.id,x,y};j.revision++;
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const field=page.locator('.journey-field > canvas'),talk=page.getByRole('dialog',{name:'Talk'});
    await field.waitFor({state:'visible'});
    for(const id of ['siv','brother']){
        const person=area.sites.find(s=>s.id===id)!;
        if(isMobile && id==='brother'){
            // The brother is beyond the right edge when the camera follows Siv.
            const aisle=await screenTile(page,area.id,[8,4]);
            await field.tap({position:aisle});
            await expect.poll(()=>j.position).toEqual({area:area.id,x:8,y:4});
        }
        if(isMobile){
            // The walk reply can arrive before the next paint. Check the
            // speaker's actual position as the camera returns to the aisle.
            await expect.poll(async()=>{
                const point=await screenTile(page,area.id,person.paint??person.tile);
                const box=await field.boundingBox();
                return box?Math.min(point.x,box.width-point.x,point.y,box.height-point.y):0;
            },{message:person.name+' needs room to tap on the kitchen floor'}).toBeGreaterThanOrEqual(22);
        }
        const position=await screenTile(page,area.id,person.paint??person.tile);
        if(isMobile)await field.tap({position});else await field.click({position});
        await expect(talk.getByRole('heading',{name:person.name})).toBeVisible();
        expect(j.position).toEqual({area:area.id,x:person.approach![0],y:person.approach![1]});
        if(art){
            const speaker=page.locator('[data-resident="siv-kitchen/'+id+'"] .sector-model-figure');
            await expect(speaker).toHaveAttribute('data-facing',id==='siv'?'2':'6',{timeout:30_000});
            await expect(speaker).toHaveAttribute('data-clip','idle');
        }
        await talk.getByRole('button',{name:'Back to the road'}).click();
        await expect(talk).toHaveCount(0);
    }
    await field.screenshot({path:info.outputPath('beside-the-kitchen-table.png')});
    // Walk the aisle, then face the counter. Talking turns the traveler
    // back toward the brother without moving off his approach tile.
    for(const [direction,x] of [['Left',9],['Right',10],['Down',10]] as const){
        if(isMobile)await page.getByRole('button',{name:'Walk '+direction.toLowerCase(),exact:true}).tap();
        else await page.keyboard.press('Arrow'+direction);
        await expect.poll(()=>j.position).toEqual({area:area.id,x,y:4});
    }
    const actor=page.locator('[data-traveler] .sector-model-figure').first();
    if(art)await expect(actor).toHaveAttribute('data-facing','0');
    await page.getByRole('button',{name:/Interact E/}).click();
    await expect(talk.getByRole('heading',{name:'Siv’s brother'})).toBeVisible();
    expect(j.position).toEqual({area:area.id,x:10,y:4});
    if(art){
        await expect(actor).toHaveAttribute('data-facing','2');
        await expect(actor).toHaveAttribute('data-clip','idle');
    }
});

test('the south lamp offers a dry refuge on the way to the pool stones',async({page,isMobile},info)=>{
    test.slow();
    const save=uiAuditSave(),choices=journeyLoanChoices(),progress=createFirstPactProgress();
    save.character={...save.character,level:50};
    const runtime=await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const previous={area:'lanternwood-rest',x:4,y:5},cave=journeyArea('wick-hollow')!;
    const medic=cave.sites.find(s=>s.id==='pool-medic')!,spot={area:cave.id,x:medic.tile[0],y:medic.tile[1]};
    progress.journey={...newJourney(),scene:null,position:{...spot,x:spot.x-2},refuge:previous,
        party:choices.map(p=>p.key),cleared:['floodbell-keeper']};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-walk'){
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,revision:j.revision+1,position:{area:cave.id,x,y}};
        }else if(body.action==='journey-interact' && body.site===medic.id){
            progress.journey={...j,revision:j.revision+1,refuge:spot};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await expectUiAuditBoot(page,runtime,'firstPact');
    const field=page.locator('.journey-field > canvas'),interact=page.getByRole('button',{name:/Interact E/});
    await field.waitFor({state:'visible'});
    for(const x of [spot.x-1,spot.x]){
        if(isMobile)await page.getByRole('button',{name:'Walk right',exact:true}).tap();
        else await field.press('ArrowRight');
        await expect.poll(()=>progress.journey?.position.x).toBe(x);
    }
    if(info.project.name.startsWith('chromium')){
        await paintedAvatarHeight(page);
        await page.screenshot({path:info.outputPath('at-the-south-lamp.png')});
    }
    await interact.click();
    const shelter=page.getByRole('dialog',{name:'Rest'});
    expect(await hearOut(page)).toContain('dry wraps');
    await shelter.getByRole('button',{name:'Back to the road'}).click();
    expect(progress.journey.refuge).toEqual(previous);
    await interact.click();
    await answer(page,'Rest here');
    await expect(page.getByRole('status').filter({hasText:'Rest point saved · Wick Hollow'})).toBeVisible();
    await reloadJourneyField(page);
    expect(progress.journey.refuge).toEqual(spot);
    await expect(interact).toBeEnabled();
    await interact.click();
    expect(await hearOut(page)).toContain('I’ve got your bowl.');
});

test('the pool stones start the turtle encounter on foot and reopen after its defeat',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    const runtime=await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(),party=choices.map(p=>p.key),progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,party,members:party.map(key=>({key,level:16})),
        cleared:['floodbell-keeper'],position:{area:'wick-hollow',x:17,y:29}};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-walk'){
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,position:{area:'wick-hollow',x,y},revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await expectUiAuditBoot(page,runtime,'firstPact');
    const field=page.locator('.journey-field > canvas');
    await field.waitFor({state:'visible'});
    const right=async()=>{if(info.project.use.isMobile)await page.getByRole('button',{name:'Walk right'}).tap();else await page.keyboard.press('ArrowRight');};
    await right();
    await expect(talkBox(page).getByRole('heading',{name:'Ironback Turtle'})).toBeVisible();
    expect(await finishTalk(page)).toBe(journeyEncounter('wick-hollow-guardian')!.intro);
    await expect(page.getByRole('button',{name:'Begin battle'})).toBeEnabled();
    await reloadJourneyField(page);
    await expect(page.getByText('The turtle blocks your way. Interact to face it.')).toBeVisible();
    const revision=progress.journey!.revision;
    await right();
    await expect(talkBox(page).getByRole('heading',{name:'Ironback Turtle'})).toBeVisible();
    await finishTalk(page);
    await expect(page.getByRole('button',{name:'Return to saved refuge'})).toBeEnabled();
    expect(progress.journey!.revision).toBe(revision);
    progress.journey!.cleared.push('wick-hollow-guardian');
    await reloadJourneyField(page);
    await expect(page.getByText(/The Ironback swims beside the south stones/)).toBeVisible();
    await right();
    await expect.poll(()=>progress.journey?.position.x).toBe(19);
    await expect(page.getByRole('button',{name:'Begin battle'})).toHaveCount(0);
});

test('Tovin spots the traveler four tiles out and starts at once, and a missing companion opens the team sheet instead',async({page},info)=>{
    test.skip(!['chromium-desktop','chromium-mobile'].includes(info.project.name),'Desktop pointer and phone touch');
    const touch=info.project.name==='chromium-mobile';
    if(touch)await page.emulateMedia({reducedMotion:'no-preference'});
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        const ctx=CanvasRenderingContext2D.prototype;
        ctx.fillText=new Proxy(ctx.fillText,{apply(draw,brush,args){
            if(brush.canvas.closest('.journey-field')&&args[0]==='Tovin · Watching west'){
                Object.assign(window,{bridgeLabel:{x:args[1],y:args[2]}});
            }
            return Reflect.apply(draw,brush,args);
        }});
    });
    const choices:JourneyChoice[]=journeyLoanChoices(),party=choices.map(p=>p.key),progress=createFirstPactProgress();
    const fresh:JourneyProgress={...newJourney(),scene:null,party,members:party.map(key=>({key,level:1}))};
    const {direction,from,lands}=stepIntoLane(fresh,'floodbell-road','stop-2');
    progress.journey={...fresh,position:from};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-walk'){
            expect(body.tiles).toEqual([[lands.x,lands.y]]);
            const journey=progress.journey!;
            progress.journey={...journey,position:lands,revision:journey.revision+1};
        }else if(body.action==='journey-refuge'){
            const journey=progress.journey!;
            progress.journey={...journey,position:journey.refuge,revision:journey.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    const starts:Record<string,unknown>[]=[];
    await page.route('**/api/pet/showdown',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='first-pact')starts.push(body);
        return json(route,{ok:true,state:trainerFight(progress,'floodbell-handler')});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const field=page.locator('.journey-field > canvas');
    await expect(field).toBeVisible();
    await paintedAvatarHeight(page);
    // At five tiles the player can read his facing before taking the step that starts the battle.
    await page.waitForFunction(()=>Boolean((window as unknown as {bridgeLabel?:unknown}).bridgeLabel));
    const revision=progress.journey.revision,step=page.getByRole('button',{name:'Walk '+direction,exact:true});
    const arrow='Arrow'+direction[0].toUpperCase()+direction.slice(1);
    if(touch)await step.tap();
    else await field.press(arrow);
    await expect(page.getByText('Tovin spotted you!',{exact:true})).toBeVisible();
    if(touch)await expect(step).toBeDisabled();
    // More presses on the road change nothing: he has already called.
    await page.keyboard.press(arrow);
    await page.keyboard.press('e');
    const entrance=page.getByRole('region',{name:'Opponent entrance'});
    await expect(entrance).toContainText(inOneLook(journeyEncounter('floodbell-handler')!.intro,'Go, '+choices[0].name+'!'),{timeout:45_000});
    await page.screenshot({path:info.outputPath('tovin-opening.png')});
    expect(starts).toEqual([expect.objectContaining({journey:true,site:'stop-2',encounterId:'floodbell-handler',revision:revision+1,petIds:party})]);
    // The fight is gone and one companion cannot come. He still stands there, and the team sheet offers the way out.
    progress.journey={...fresh,position:lands,revision:9};
    choices[1]={...choices[1],disabled:'Helping at your house'};
    await page.reload({waitUntil:'domcontentloaded'});
    const face=page.getByRole('button',{name:'Face Tovin E'});
    await expect(face).toBeVisible();
    if(touch){
        const label=()=>page.evaluate(()=>(window as unknown as {bridgeLabel?:{x:number;y:number}}).bridgeLabel);
        await expect.poll(label).toBeTruthy();
        await page.screenshot({path:info.outputPath('tovin-waiting-after-reload.png')});
        await field.tap({position:(await label())!});
    }else await face.click();
    const formation=page.getByRole('dialog',{name:'Formation'});
    await expect(formation).toContainText('A companion is unavailable. Return to your refuge to change party.');
    await expect(formation.getByRole('region',{name:'Tovin’s opening pair'})).toHaveCount(0);
    await expect(formation.getByRole('button',{name:'Begin battle'})).toBeDisabled();
    expect(starts).toHaveLength(1);
    expect(progress.journey?.position).toEqual(lands);
    await formation.getByRole('button',{name:'Return to saved refuge · The slipway house',exact:true}).click();
    await expect(page.getByRole('heading',{name:'The slipway house',exact:true})).toBeVisible();
    expect(progress.journey?.cleared).toEqual([]);
});

test("Eda names the two opening roles on a retry and follows the player's chosen lead", async ({page}, info) => {
    test.skip(!['chromium-desktop','chromium-mobile'].includes(info.project.name), 'Keyboard and touch formation');
    const save = uiAuditSave();
    save.character = {...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1','firstPact'));
    const choices = journeyLoanChoices();
    const party = choices.map(p => p.key);
    const progress = createFirstPactProgress();
    progress.journey = {...newJourney(), scene:null, scenes:['floodbell-challenge'], party,
        members:party.map(key => ({key,level:10})), cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b'],
        position:{area:'floodbell-shrine',x:8,y:5}, lastKeeperDefeat:'floodbell-keeper'};
    await page.route('**/api/first-pact/state',route => json(route,{ok:true,progress,journeyChoices:choices}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    expect(await faceTrainer(page)).toBe('“The water’s at the same step. Shall we try again?”');
    const formation = page.getByRole('dialog',{name:'Formation'});
    // She has just said it, so the sheet does not say it again.
    await expect(formation).not.toContainText('The water’s at the same step.');
    const opening = formation.getByRole('region',{name:'Eda’s opening pair'});
    await expect.poll(() => formation.locator('.journey-team img').evaluateAll(images =>
        images.filter(img => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0).length)).toBe(4);
    await expect(opening).toContainText('Left · Defender');
    await expect(opening).toContainText('Right · Assassin');
    await expect(opening).toContainText('Braces on the first order.');
    await expect(opening).toContainText('Watches '+choices[0].name+'.');
    const change = formation.getByRole('button',{name:'Move '+choices[1].name+' earlier'});
    if (info.project.name === 'chromium-mobile') await change.tap();
    else { await change.focus(); await page.keyboard.press('Enter'); }
    await expect(opening).toContainText('Watches '+choices[1].name+'.');
    await expect(formation.getByRole('button',{name:'Begin battle'})).toBeEnabled();
    await opening.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('eda-opening-pair.png')});
});

for (const release of ['manual','automatic','reduced'] as const) {
    const motion=release==='reduced'?'reduce':'no-preference';
    test(`journey battle entrance and first order with ${motion} motion${release==='automatic'?' (automatic release)':''}`,async({page},info)=>{
        test.setTimeout(120_000);
        await page.emulateMedia({reducedMotion:motion});
        const save=uiAuditSave();
        save.character={...save.character,level:50};
        await installUiAuditRuntime(page,save);
        await page.addInitScript(()=>{
            localStorage.setItem('lastScreen.v1','firstPact');
            new MutationObserver(()=>{
                const entry=document.querySelector('.showdown-journey-entry');
                if(!entry)return;
                const html=document.documentElement.dataset;
                html.firstEntrance=entry.textContent??'';
                // Read while the card is up. It leaves on its own, so a check from outside can come too late.
                if(document.querySelector('.showdown-hud:not([hidden]),.journey-battle-tell'))html.crowdedEntrance='true';
            }).observe(document,{childList:true,subtree:true});
        });
        const choices=journeyLoanChoices(),party=choices.map(p=>p.key),progress=createFirstPactProgress();
        const encounter='floodbell-keeper',sessionId='entrance-order-preview';
        const journey={...newJourney(),scene:null,scenes:['floodbell-challenge'],party,
            members:party.map(key=>({key,level:10})),position:{area:'floodbell-shrine',x:8,y:5},
            cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b']};
        progress.journey=journey;
        const built=createRequire(import.meta.url);
        const {createJourneyShowdown,journeyOrderPlan}:typeof import('../../api/first-pact/_journey-battle')=built('../../dist/api/first-pact/_journey-battle.js');
        const {showdownStateView}:typeof import('../../api/_pet-showdown/engine')=built('../../dist/api/_pet-showdown/engine.js');
        const session=createJourneyShowdown(journeyEncounter(encounter)!,journeyTeam(journey,party,{}),'AuditNinja',sessionId,103);
        const state={...showdownStateView(session),journeyEncounterId:encounter,journeyTell:journeyOrderPlan(session)!.tell};
        await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices}));
        let turns=0;
        await page.route('**/api/pet/showdown',r=>{
            if(r.request().postDataJSON().action==='turn')turns++;
            if(r.request().postDataJSON().action==='first-pact')progress.journey!.fight={encounter,sessionId,party};
            return json(r,{ok:true,state});
        });
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await faceTrainer(page);
        const begin=page.getByRole('button',{name:'Begin battle'});
        let sealRequest:Route|undefined;
        // A cold visual effect must not replace live order controls.
        if(release==='manual')await page.route('**/items/beast-seal-reinforced.webp',route=>{sealRequest=route;},{times:1});
        await begin.press('Enter');
        const entrance=page.getByRole('region',{name:'Opponent entrance'});
        const guard=page.getByRole('button',{name:/^Guard\b/}).first();
        // The card holds the names, so it is there with motion turned down as well.
        const html=page.locator('html');
        await expect(html).toHaveAttribute('data-first-entrance',/Eda sends out Tide Otter and Glacier Marten\./,{timeout:45_000});
        await expect(html).toHaveAttribute('data-first-entrance',new RegExp('Go, '+choices[0].name+' and '+choices[1].name+'!'));
        if(release!=='automatic'){
            const skip=entrance.getByRole('button',{name:'Give orders'});
            await (info.project.use.isMobile?skip.tap({timeout:5_000}):skip.press('Enter',{timeout:5_000})).catch(async error=>{
                if(await entrance.count())throw error;
            });
        }
        await expect(entrance).toHaveCount(0,{timeout:15_000});
        expect(await html.getAttribute('data-crowded-entrance')).toBeNull();
        await expect(guard).toBeEnabled({timeout:45_000});
        await expect(page.locator('.journey-battle-tell')).toHaveText(state.journeyTell!);
        // Eda said her line on the stair, so the card leaves it out.
        expect(await page.locator('html').getAttribute('data-first-entrance')).not.toContain('The one on your left');
        if(release==='manual' && await page.locator('.showdown-scene-viewport canvas').count()){
            await expect.poll(()=>!!sealRequest).toBe(true);
        }
        await guard.click();
        await expect(page.getByRole('button',{name:'Undo last order'})).toBeEnabled();
        await page.getByRole('button',{name:'Undo last order'}).click();
        await expect(page.getByRole('button',{name:'Undo last order'})).toHaveCount(0);
        await expect(guard).toBeEnabled();
        expect(turns).toBe(0);
        await sealRequest?.continue();
        await page.reload({waitUntil:'domcontentloaded'});
        await expect(guard).toBeEnabled({timeout:45_000});
        expect(await page.locator('html').getAttribute('data-first-entrance')).toBeNull();
    });
}

test("Eda's guard call leaves both teams' badges and the first order visible",async({page},info)=>{
    test.setTimeout(90_000);
    const built=createRequire(import.meta.url);
    const {createJourneyShowdown,journeyOrderPlan}:typeof import('../../api/first-pact/_journey-battle')=built('../../dist/api/first-pact/_journey-battle.js');
    const {showdownStateView}:typeof import('../../api/_pet-showdown/engine')=built('../../dist/api/_pet-showdown/engine.js');
    const party=JOURNEY_LOANS.map(id=>'loan:'+id),progress=createFirstPactProgress();
    const sessionId='eda-order-preview';
    const journey={...newJourney(),scene:null,party,members:party.map(key=>({key,level:10})),
        position:{area:'floodbell-shrine',x:8,y:6},fight:{sessionId,encounter:'floodbell-keeper',party}};
    progress.journey=journey;
    const session=createJourneyShowdown(journeyEncounter('floodbell-keeper')!,journeyTeam(journey,party,{}),'AuditNinja',sessionId,103);
    const state={...showdownStateView(session),journeyEncounterId:session.journeyEncounterId,journeyTell:journeyOrderPlan(session)!.tell,
        journeyGuardId:session.enemy[0].id,journeyThreats:[session.player[0].id]};
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state',r=>r.fulfill({json:{ok:true,progress,journeyChoices:[]}}));
    await page.route('**/api/pet/showdown',r=>r.fulfill({json:{ok:true,state}}));
    // A cold boot can fill the default 250 resource entries before the arena opens.
    await page.addInitScript(()=>performance.setResourceTimingBufferSize(1024));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const warning=page.locator('.journey-battle-tell');
    await expect(warning).toHaveText('Eda’s Tide Otter braces. Glacier Marten aims at your Young Direwolf.',{timeout:45_000});
    const enemy=page.locator('.showdown-plate.enemy:visible').filter({hasText:'Tide Otter'});
    const ally=page.locator('.showdown-plate.player:visible').filter({hasText:'Young Direwolf'}).first();
    await expect(enemy.getByText('Will guard')).toBeVisible();
    await expect(ally.getByText('Targeted')).toBeVisible();
    if ((page.viewportSize()?.width ?? Infinity)<=600) {
        const menu=page.locator('.pet-native-console .showdown-menu');
        const moves=await menu.locator('.showdown-tech-grid').boundingBox();
        const guard=await menu.getByRole('button',{name:/^Guard\b/}).boundingBox();
        expect(moves).toBeTruthy();
        expect(guard).toBeTruthy();
        expect(guard!.x).toBeGreaterThanOrEqual(moves!.x+moves!.width);
        expect(Math.abs(guard!.y-moves!.y)).toBeLessThan(2);
        expect(guard!.y+guard!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    }
    const horizon=() => page.evaluate(()=>performance.getEntriesByType('resource')
        .find(entry=>new URL(entry.name).pathname.endsWith('/floodbell-horizon-v1.webp'))?.name);
    await expect.poll(horizon).toBeTruthy();
    await page.evaluate(async url=>{const image=new Image();image.src=url;await image.decode();},(await horizon())!);
    // Measure all three overlays in the same rendered frame.
    await expect.poll(()=>warning.evaluate(node=>{
        const plate=(side:string,name:string)=>Array.from(document.querySelectorAll('.showdown-plate.'+side))
            .find(el=>el.textContent?.includes(name) && el.getClientRects().length && getComputedStyle(el).visibility==='visible')
            ?.getBoundingClientRect();
        const call=node.getBoundingClientRect(),top=plate('enemy','Tide Otter'),bottom=plate('player','Young Direwolf');
        return !!top && !!bottom && call.height>0 && call.top>=top.bottom && call.bottom<=bottom.top;
    })).toBe(true);
    await page.screenshot({path:info.outputPath('eda-opening.png')});
});

test("the registrar offers a returning player's unfinished Court round with the original roster rules", async ({page}, info) => {
    test.skip(!['chromium-desktop','chromium-mobile'].includes(info.project.name), 'Check the registrar on keyboard and touch');
    const save = uiAuditSave();
    const pets = Array.from({length:4}, (_,i)=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'court-pet-'+i}));
    save.character = {...save.character, level:100, pets};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress = createFirstPactProgress();
    const home = newJourney();
    progress.mainStep = 'complete';
    progress.journey = {...home, veteran:true, veteranEntryChosen:true, scene:null,
        lobbyReturn:{position:home.position,scene:home.scene}, position:{area:'tournament-lobby',x:6,y:4}};
    progress.replays.run = {hard:true,round:2};
    await page.route('**/api/first-pact/state', route=>json(route,{ok:true,progress,journeyChoices:journeyOptions(save.character,progress.journey)}));
    await page.route('**/api/pet/showdown', route=>json(route,{error:'Court formation recorded.'},409));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    await page.getByRole('button',{name:'Unfinished Court run'}).click();
    await expect(page.getByRole('heading',{name:new RegExp(`round 3 of ${FIRST_PACT_UNBROKEN_ROUNDS.length}\\b`)})).toContainText(FIRST_PACT_UNBROKEN_ROUNDS[2].opponent);
    const start = page.getByRole('button',{name:'Resume Court round'});
    await expect(start).toBeEnabled();
    const request = page.waitForRequest(r=>r.url().endsWith('/api/pet/showdown'));
    if (info.project.name==='chromium-mobile') await start.tap();
    else { await start.focus(); await page.keyboard.press('Enter'); }
    expect((await request).postDataJSON()).toMatchObject({action:'first-pact',encounterId:FIRST_PACT_UNBROKEN_ROUNDS[2].id,
        petIds:pets.map(p=>p.id), replay:{hard:true,unbroken:true}});
});

test('the tournament rail reopens a previously won sitting after elimination', async ({page})=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    const party=JOURNEY_LOANS.map(species=>'loan:'+species);
    const progress=createFirstPactProgress();
    const journey={...newJourney(),scene:null,round:0,party,members:party.map(key=>({key,level:95})),
        cleared:[...JOURNEY_ROADS.flatMap(road=>['handler','acolyte-a','acolyte-b','keeper'].map(id=>road.id+'-'+id)),
            'sitting-1','sitting-2'],position:{area:'tournament',x:62,y:26}};
    progress.journey=journey;
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyOptions(save.character,journey)}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await faceTrainer(page);
    const formation=page.getByRole('dialog',{name:'Formation'});
    await expect(formation).toContainText('Win again to advance.');
    await expect(formation.getByText(/On a win · Lv/)).toHaveCount(0);
    await page.route('**/api/pet/showdown',async r=>{
        const body=r.request().postDataJSON();
        expect(body.encounterId).toBe('sitting-1');
        expect(body.site).toBe('rail');
        const team=journeyTeam(journey,body.petIds,save.character);
        const session=createJourneyShowdown(JOURNEY_ROUNDS[0],team,String(save.character.name),'retryqa',103);
        await json(r,{ok:true,state:{...showdownStateView(session),journeyEncounterId:session.journeyEncounterId}});
    });
    await formation.getByRole('button',{name:'Begin battle'}).click();
    await expect(page.getByLabel(/your team against Fen and the ferry crew/)).toBeVisible({timeout:45000});
});

for(const visitor of [
    {name:'Tide Otter',id:'rare-4',rare:true,legacy:true},
    {name:'Brook Newt',id:'standard-30',rare:false,legacy:false},
])test('a '+(visitor.rare?'rare ':'')+visitor.name+' can be approached from the millrace bank after a reload', async({page,isMobile},info)=>{
    test.skip(!['chromium-desktop','chromium-mobile','webkit-mobile'].includes(info.project.name),'Field controls on keyboard and touch');
    const save=uiAuditSave(), own=createOwnedPet('standard-0',{origin:'wild',instanceId:'bank-fox'});
    save.character={...save.character,level:50,pets:[own]};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress();
    const area='reedglass-road',key='owned:'+own.id,seasoned={...newJourney(),cleared:['floodbell-keeper','lanternwood-keeper']};
    const animal=meadowSlot(area,0,visitor.rare?[0]:[],visitor.legacy?undefined:[visitor.id])!;
    expect(animal.name).toBe(visitor.name);
    progress.journey={...seasoned,scene:null,party:[key],members:[{key,level:32}],
        position:findGround(seasoned,area,(x,y)=>canApproachWild(animal,x,y)),
        wildVisit:{enteredAt:1,rareSlots:visitor.rare?[0]:[],slots:{1:'previously-claimed'},
            templates:visitor.legacy?undefined:[visitor.id,'standard-4','standard-8','standard-33','standard-5']}};
    let claimed=false;
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-wild'){
            expect(body).toMatchObject({area,slot:0});
            claimed=true;
            return json(route,{ok:true,progress,journeyChoices:journeyOptions(save.character,progress.journey),
                binding:{pet:{...canonicalPetTemplate(visitor.id),id:visitor.id+'-field'},token:'bank-encounter'}});
        }
        return json(route,{ok:true,progress,journeyChoices:journeyOptions(save.character,progress.journey)});
    });
    const fight=await routeWildFight(page,{playerName:'AuditNinja',team:[own],
        enemy:createOwnedPet(visitor.id,{origin:'wild',instanceId:visitor.id+'-field'}),area,token:'bank-encounter'});
    await page.goto('/');
    const approach=page.getByRole('button',{name:new RegExp((visitor.rare?'Rare · ':'')+visitor.name)});
    await expect(approach).toBeVisible();
    await page.reload();
    await expect(approach).toBeVisible();
    const preview=previewRootFor(new URL(page.url()).port);
    const manifest=JSON.parse(await readFile(new URL('../'+preview+'/.vite/manifest.json',import.meta.url),'utf8'));
    const url=manifest['src/assets/first-pact/journey/'+wildSheetName(visitor.id)+'.webp'].file;
    await expect.poll(()=>page.evaluate(file=>performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname.endsWith('/'+file)),url)).toBe(true);
    await page.screenshot({path:info.outputPath(visitor.id+'-at-the-bank.png')});
    if(isMobile)await approach.tap();
    else await page.keyboard.press('e');
    // The fight opens by itself with the lead. There is no page to press through first.
    const entrance=page.getByRole('region',{name:'Opponent entrance'});
    await expect(entrance).toContainText(inOneLook(visitor.name+' appears!','Go, '+own.name+'!'),{timeout:45_000});
    await expect(page.getByRole('region',{name:'Wild companion encounter'})).toHaveCount(0);
    expect(claimed).toBe(true);
    expect(fight.requests.filter(r=>r.action==='start')).toEqual([expect.objectContaining({token:'bank-encounter',petId:''})]);
});

test("the Avatar's formation previews each finalist’s training and can recover a missing pet at the rail", async ({page}, info) => {
    test.skip(!['chromium-desktop','chromium-mobile'].includes(info.project.name),'Final training on keyboard and touch');
    const save=uiAuditSave();
    const pets=[21,97,100].map((level,i)=>({...createOwnedPet('standard-'+i,{origin:'wild',instanceId:'finalist-'+i}),level}));
    save.character={...save.character,level:50,pets};
    const cleared=['floodbell-habitat'];
    let choices=journeyOptions(save.character,{...newJourney(),cleared});
    const party=choices.map(p=>p.key);
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,round:3,party,scenes:['avatar-challenge'],
        cleared:[...cleared,...JOURNEY_ROADS.map(r=>r.id+'-keeper'),'sitting-1','sitting-2','sitting-3'],
        members:party.map(key=>({key,level:97})),position:{area:'tournament',x:62,y:26}};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state',route=>{
        if(route.request().postDataJSON().action==='journey-refuge'){
            const j=progress.journey!;
            progress.journey={...j,position:j.refuge,revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await faceTrainer(page);
    const formation=page.getByRole('dialog',{name:'Formation'});
    const slots=formation.getByRole('listitem');
    for(const [i,label] of ['Real-world Lv 21 → 31 · +30 Growth Points','Real-world Lv 97 → 100 · +9 Growth Points',
        'Real-world Lv 100 · At cap','Journey only'].entries())await expect(slots.nth(i)).toContainText(label);
    await expect(formation.getByRole('button',{name:'Begin battle'})).toBeEnabled();
    await expect.poll(()=>formation.locator('.journey-team img').evaluateAll(images=>
        images.filter(img=>img instanceof HTMLImageElement&&img.complete&&img.naturalWidth>=42).length)).toBe(4);
    await page.screenshot({path:info.outputPath('avatar-finalist-training.png')});
    choices=choices.filter(option=>option.key!==party[0]);
    await page.reload({waitUntil:'domcontentloaded'});
    await faceTrainer(page);
    await expect(formation.getByRole('button',{name:'Begin battle'})).toBeDisabled();
    await formation.getByRole('button',{name:'Return to saved refuge'}).click();
    await expect(formation).toBeHidden();
    expect(progress.journey.position).toEqual(progress.journey.refuge);
    expect(progress.journey.party).toEqual(party);
    expect(progress.journey.round).toBe(3);
});

for(const berth of [
    {boat:'ferry', district:'floodbell', area:'floodbell-town', destination:'lanternwood-road', start:[79,60]},
    {boat:'rescue skiff', district:'saltwake', area:'saltwake-town', destination:'rescue-skiff', start:[78,56]},
    {boat:'coastal packet', district:'saltwake', area:'saltwake-road', destination:'floodbell-town'},
] as const)test('selecting the moored '+berth.boat+' walks to the pier and waits for boarding confirmation',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    const runtime=await installUiAuditRuntime(page,save);
    const progress=createFirstPactProgress(),area=journeyArea(berth.area)!;
    const crossing=area.sites.find(s=>s.target?.area===berth.destination)!;
    // The coastal packet is part of the Chain Coast painting, moored just off the pilot's landing.
    const packet=berth.boat==='coastal packet',[bx,by]=crossing.tile;
    const [,left,top,width,height]=packet?groundRegistration(area.id):['',0,0,1,1];
    const mark=packet?{paths:['.avif','.avif.webp'].map(ext=>'/first-pact-plates/'+area.id+ext),u:(bx+2.5-left)/width,v:(by+.2-top)/height}
        :{paths:[await journeySceneryPath(page,'ferry-boat')],u:.5,v:.52};
    await page.addInitScript(({paths,u,v})=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=new Proxy(draw,{apply(fn,ctx,args){
            const [image,x,y,w,h]=args;
            if(ctx.canvas.closest('.journey-field')&&image instanceof HTMLImageElement&&paths.includes(new URL(image.currentSrc).pathname)&&args.length===5){
                const p=ctx.getTransform().transformPoint({x:x+w*u,y:y+h*v});
                Object.assign(window,{paintedFerry:{x:p.x*ctx.canvas.clientWidth/ctx.canvas.width,y:p.y*ctx.canvas.clientHeight/ctx.canvas.height}});
            }
            return Reflect.apply(fn,ctx,args);
        }});
    },mark);
    const seasoned:JourneyProgress={...newJourney(),scene:null,cleared:[berth.district+'-keeper'],party:JOURNEY_LOANS.map(id=>'loan:'+id)};
    // Far enough off that the tap has to walk there, near enough that the hull is on a phone's screen.
    const start='start' in berth?{area:area.id,x:berth.start[0],y:berth.start[1]}
        :findGround(seasoned,area.id,(x,y,open)=>x<bx&&open(x+1,y)&&journeyDistance([x,y],crossing.tile)===5);
    const journey=progress.journey={...seasoned,position:start};
    await page.route('**/api/first-pact/state',async route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-walk'){
            const mask=journeyWalkMask(area,true);
            for(const [x,y] of body.tiles)expect(mask[y*area.width+x]).toBe(1);
            const [x,y]=body.tiles.at(-1);journey.position={area:area.id,x,y};journey.revision++;
        }
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await expectUiAuditBoot(page,runtime,'firstPact');
    await page.getByRole('heading',{name:area.name,exact:true}).waitFor({timeout:75_000});
    const marker=()=>page.evaluate(()=>(window as unknown as {paintedFerry?:{x:number;y:number}}).paintedFerry);
    if(packet && info.project.use.hasTouch){
        await page.getByRole('button',{name:'Walk right',exact:true}).tap();
        await expect.poll(()=>journey.position).toEqual({...start,x:start.x+1});
    }
    await expect.poll(async()=>{
        const position=await marker(), field=await page.locator('.journey-field > canvas').boundingBox();
        return !!position && !!field && position.x>=0 && position.x<field.width && position.y>=0 && position.y<field.height;
    }).toBe(true);
    const canvas=page.locator('.journey-field > canvas'),position=(await marker())!;
    if(info.project.use.hasTouch)await canvas.tap({position});else await canvas.click({position});
    await hearOut(page);
    await expect(talkChoices(page).first()).toHaveText(crossing.name);
    expect(journey.position.area).toBe(area.id);
    const distance=journeyDistance([journey.position.x,journey.position.y],crossing.tile);
    expect(distance).toBeLessThanOrEqual(berth.boat==='rescue skiff'?0:1);
});

test('the west well can be inspected dry and drawn from on the return walk', async ({page}, info) => {
    test.slow();
    const save = uiAuditSave();
    save.character = {...save.character, level:50};
    const runtime = await installUiAuditRuntime(page,save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1','firstPact'));
    const area = journeyArea('reedglass-town')!;
    const [x,y] = area.sites.find(site => site.id === 'job-1')!.approach!;
    const progress = createFirstPactProgress();
    progress.journey = {...newJourney(), scene:null, position:{area:area.id,x,y}, party:JOURNEY_LOANS.map(id => 'loan:'+id)};
    await page.route('**/api/first-pact/state', route => {
        const body = route.request().postDataJSON();
        if(body.action === 'journey-walk'){
            const [nextX,nextY] = body.tiles.at(-1);
            progress.journey!.position = {area:area.id,x:nextX,y:nextY};
            progress.journey!.revision++;
        }
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    const heading = page.getByRole('heading',{name:area.name,exact:true});
    const interact = page.getByRole('button',{name:/Interact E/});
    const talk = page.getByRole('dialog',{name:'Talk'});
    const draw = talk.getByRole('button',{name:'Draw a cup of water'});
    await expectUiAuditBoot(page,runtime,'firstPact');
    await heading.waitFor({timeout:75_000});
    await interact.click();
    expect(await hearOut(page)).toMatch(/sand caught in the seam/);
    await expect(draw).toHaveCount(0);
    await talk.getByRole('button',{name:'Back to the road'}).click();
    progress.journey.cleared.push('reedglass-keeper');
    progress.journey.townErrands = {[area.id]:1};
    await page.locator('.journey-field > canvas').focus();
    for(const [direction,row] of [['Down',y+1],['Up',y]] as const){
        if(info.project.use.hasTouch) await page.getByRole('button',{name:'Walk '+direction.toLowerCase(),exact:true}).tap();
        else await page.keyboard.press('Arrow'+direction);
        await expect.poll(() => progress.journey!.position.y).toBe(row);
    }
    await interact.click();
    await hearOut(page);
    await expect(draw).toBeVisible();
});

test("Fen's sounding pole leads from the market to the bottom step after a reload", async ({page}, info) => {
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Keyboard and touch routes');
    test.setTimeout(120_000);
    const phone = info.project.name === 'chromium-mobile';
    const save = uiAuditSave();
    save.character = {...save.character, level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1','firstPact'));
    const area = journeyArea('floodbell-town')!;
    const [market, landing] = TOWN_ERRANDS.floodbell;
    const progress = createFirstPactProgress();
    const choices = journeyLoanChoices();
    const party = choices.map(p => p.key);
    progress.journey = {...newJourney(), scene:null, party, members:party.map(key => ({key,level:15})),
        cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b','floodbell-keeper'],
        position:{area:area.id,x:market.tile[0],y:market.tile[1]}};
    await page.route('**/api/first-pact/state', route => {
        const body = route.request().postDataJSON();
        const j = progress.journey!;
        if (body.action === 'journey-interact') {
            const done = body.site === 'job-1';
            const target = done ? landing : market;
            expect([j.position.x,j.position.y]).toEqual(target.tile);
            expect(body.site).toBe(j.townErrands?.[area.id] ? 'job-1' : 'job');
            progress.journey = {...j, revision:j.revision+1, townErrands:done ? {} : {[area.id]:1}, seenJobs:done ? [area.id] : []};
        }
        if (body.action === 'journey-walk') {
            const [x,y] = body.tiles.at(-1);
            progress.journey = {...j, revision:j.revision+1, position:{area:area.id,x,y}};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    const interact = page.getByRole('button',{name:/Interact E/});
    const close = page.getByRole('button',{name:'Back to the road'});
    const journal = page.getByRole('button',{name:'Journal',exact:true});
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await expect(page.locator('.journey-status')).toContainText(choices.map(c=>c.name).join(' · '));
    await paintedAvatarHeight(page);
    await page.screenshot({path:info.outputPath('lowbank-market.png')});
    await interact.click();
    expect(await ask(page,market.action)).toBe(landing.directions);
    await page.reload({waitUntil:'domcontentloaded'});
    await journal.click();
    await expect(page.getByRole('dialog',{name:'Journal'})).toContainText(landing.directions);
    const objective=page.getByRole('region',{name:'Current objective'});
    await expect(objective).toContainText('Fen and Mara');
    await expect(objective.locator('details')).not.toHaveAttribute('open','');
    await objective.getByText('Directions from Lowbank').click();
    await expect(objective).toContainText('Walk south for 2 paces, then turn east.');
    await page.screenshot({path:info.outputPath('restored-lowbank-journal.png')});
    await close.click();
    await page.getByRole('button',{name:'Atlas',exact:true}).click();
    const atlas=page.getByRole('dialog',{name:'Atlas'});
    await atlas.getByRole('combobox',{name:'Inspect a district'}).selectOption('1');
    await atlas.getByText('Directions from Lowbank').click();
    const crossings=atlas.getByRole('list',{name:'Open crossings'});
    await expect(crossings.getByRole('listitem')).toHaveCount(2);
    await expect(crossings).toContainText('Cross to Lamp Walk');
    await expect(crossings).toContainText('Enter Wickbridge');
    const destination=atlas.getByRole('combobox',{name:'Walking destination'});
    await destination.selectOption('wick-hollow');
    await expect(crossings).toContainText('Enter Wick Hollow');
    await expect(destination.locator('option[value="siv-kitchen"]')).toHaveCount(0);
    await atlas.getByRole('button',{name:'Mark this place'}).click();
    await atlas.getByRole('button',{name:'Present day'}).click();
    await expect(crossings).toHaveCount(0);
    await close.click();
    await page.reload({waitUntil:'domcontentloaded'});
    await journal.click();
    const mark=page.getByRole('region',{name:'Atlas mark'});
    await expect(mark.getByRole('heading',{name:'Wick Hollow'})).toBeVisible();
    await mark.getByText('Directions from Lowbank').click();
    await expect(mark.getByRole('list',{name:'Open crossings'})).toContainText('Enter Wick Hollow');
    await page.screenshot({path:info.outputPath('wick-hollow-atlas-mark.png')});
    await mark.getByRole('button',{name:'Remove atlas mark'}).click();
    await expect(mark).toHaveCount(0);
    await close.click();
    let last: Tile = market.tile;
    const path = journeyPath(area, journeyWalkMask(area,true), last, landing.tile);
    expect(path.length).toBeGreaterThan(20);
    for (const tile of path) {
        const dir = tile[0] > last[0] ? 'Right' : tile[0] < last[0] ? 'Left' : tile[1] > last[1] ? 'Down' : 'Up';
        await expect(interact).toBeEnabled();
        if (phone) await page.getByRole('button',{name:'Walk '+dir.toLowerCase(),exact:true}).tap();
        else await page.keyboard.press('Arrow'+dir,{delay:last===market.tile?220:0});
        await expect.poll(() => [progress.journey!.position.x,progress.journey!.position.y]).toEqual(tile);
        last = tile;
    }
    await interact.click();
    expect(await hearOut(page)).toBe(landing.text);
    expect(await ask(page,landing.action)).toBe(JOURNEY_ROADS[0].returnLine);
    await close.click();
    const wideHeight=await paintedAvatarHeight(page);
    expect(await page.evaluate(() => performance.getEntriesByType('resource').some(entry =>
        new URL(entry.name).pathname.endsWith('/rare-24-idle.webp')))).toBe(false);
    expect(wideHeight).toBeGreaterThan(phone?39:50);
    await page.screenshot({path:info.outputPath('lowbank-sounding-post.png')});
    const zoomIn = page.getByRole('button', { name: 'Zoom in on the road' });
    if (phone) {
        const zoomSize = await zoomIn.boundingBox();
        expect(zoomSize?.width).toBeGreaterThanOrEqual(44);
        expect(zoomSize?.height).toBeGreaterThanOrEqual(44);
    }
    await zoomIn.click();
    await expect(page.getByRole('button',{name:'Show a wider view of the road'})).toBeVisible();
    await expect.poll(()=>paintedAvatarHeight(page)).toBeGreaterThan(wideHeight*1.25);
    const measurementPath=info.outputPath('visible-avatar-height.json');
    await writeFile(measurementPath,JSON.stringify({
        viewport:page.viewportSize(),wideCssPixels:wideHeight,closeCssPixels:await paintedAvatarHeight(page),
    },null,2));
    await info.attach('visible-avatar-height',{contentType:'application/json',path:measurementPath});
    await page.screenshot({path:info.outputPath('lowbank-sounding-post-close.png')});
    await page.reload({waitUntil:'domcontentloaded'});
    await journal.click();
    await expect(page.getByRole('dialog',{name:'Journal'})).toContainText('Lowbank slip · Complete');
});

test('the local healer marks road practice and the handler shows which reserve can catch up',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50,pets:[]};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress();
    const cleared=[...JOURNEY_ROADS.slice(0,3).flatMap(r=>['handler','acolyte-a','acolyte-b','keeper'].map(s=>r.id+'-'+s)),'reedglass-habitat'];
    const party=[...JOURNEY_LOANS.slice(0,3).map(id=>'loan:'+id),'loan:habitat-reedglass'];
    const choices=journeyOptions(save.character,{...newJourney(),cleared,party});
    const j=progress.journey={...newJourney(),party,scene:null,
        cleared,
        members:party.map((key,i)=>({key,level:i===3?1:46})),position:{area:'reedglass-rest',x:4,y:5}};
    let attempts=0;
    await page.route('**/api/first-pact/state',r=>{
        if(r.request().postDataJSON()?.action==='journey-party'){
            attempts++;
            if(attempts===1)return json(r,{ok:false,error:'Try the bowls again.'},409);
            j.party=r.request().postDataJSON().party;
        }
        return json(r,{ok:true,progress,journeyChoices:choices});
    });
    const interact=page.getByRole('button',{name:/Interact E/});
    j.position={area:'reedglass-rest',x:5,y:5};
    await page.goto('/');await interact.click();
    await expect(page.getByRole('heading',{name:'Choose your companions'})).toBeVisible();
    await expect(page.getByText(/brings your lower-level companions up to journey level 46/)).toBeVisible();
    await page.locator('.journey-roster-picker summary').click();
    await expect(page.getByRole('group',{name:'Available companions'}).getByRole('button',{name:/Young Direwolf/})).toContainText('Journey Lv 46');
    await expect(page.getByRole('group',{name:'Available companions'}).getByRole('button',{name:/Young Direwolf/})).toContainText('Lightning · Defender');
    await expect(page.getByRole('group',{name:'Available companions'}).getByRole('button',{name:/Pool Turtle/})).toContainText('Journey Lv 1');
    await page.getByRole('group',{name:'Available companions'}).screenshot({path:info.outputPath('companions-at-the-bowls.png')});
    const confirmPractice=page.getByRole('button',{name:'Confirm and find Brin'});
    await confirmPractice.click();
    await expect(confirmPractice).toBeEnabled();
    await expect(page.getByRole('dialog',{name:'Atlas'})).toHaveCount(0);
    expect(await page.evaluate(()=>Object.values(localStorage).includes('reedglass-road/stop-2'))).toBe(false);
    await confirmPractice.click();
    await expect(page.getByRole('dialog',{name:'Atlas'})).toBeVisible();
    expect(attempts).toBe(2);
    await expect.poll(()=>page.evaluate(()=>Object.values(localStorage).includes('reedglass-road/stop-2'))).toBe(true);
    j.position={area:'reedglass-rest',x:4,y:5};await page.reload();await interact.click();
    await answer(page,'Something else');
    await page.getByRole('button',{name:'Find Brin on '+JOURNEY_ROADS[2].road}).click();
    await expect(page.getByRole('dialog',{name:'Atlas'})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>Object.values(localStorage).includes('reedglass-road/stop-2'))).toBe(true);
    const road=journeyArea('reedglass-road')!,handler=road.sites.find(s=>s.id==='stop-2')!;
    const [x,y]=handler.approach??handler.tile;
    j.position={area:road.id,x,y};await page.reload();
    // Brin says his line on the road, so the team sheet does not say it again.
    expect(await faceTrainer(page)).toBe(JOURNEY_ROADS[2].handlers[0].restoredPractice);
    const formation=page.getByRole('dialog',{name:'Formation'});
    await expect(formation.getByRole('heading',{name:'Brin'})).toBeVisible();
    await expect(formation).not.toContainText(JOURNEY_ROADS[2].handlers[0].restoredPractice!);
    await expect(formation.getByText('On a win · Lv 46')).toHaveCount(1);
    await expect(formation.getByRole('listitem').nth(3)).toContainText('On a win · Lv 46');
    await expect(formation.getByRole('listitem').nth(3)).toContainText('Field companion · The Fry Pools');
    await expect(formation.getByRole('button',{name:'Begin practice'})).toBeEnabled();
    await page.screenshot({path:info.outputPath('millrace-practice.png')});
    j.members[3].level=46;await page.reload();await faceTrainer(page);
    await expect(formation).toContainText('Your companions are caught up');
    await expect(formation.getByText('On a win · Lv 46')).toHaveCount(0);
    j.finalists=party;j.closed=true;j.finalistNames=Object.fromEntries(choices.map(p=>[p.key,p.name]));
    await page.reload();await page.getByRole('button',{name:'Journal',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Journal'})).toContainText('Pool Turtle · Field companion · The Fry Pools');
    await page.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:'Tower',exact:true}).click();
    await expect(page.getByRole('listitem').filter({hasText:'Pool Turtle'})).toContainText('Field companion · The Fry Pools');
});

test('the registrar calls the next opponent and sends the finalists home after the last sitting',async({page})=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const j=newJourney(),progress=createFirstPactProgress();
    const [x,y]=journeyArea('tournament')!.sites.find(s=>s.id==='desk')!.approach!;
    j.position={area:'tournament',x,y};j.scene=null;j.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    j.cleared=JOURNEY_ROADS.map(r=>r.id+'-keeper');progress.journey=j;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    for(let round=0;round<=JOURNEY_ROUNDS.length;round++){
        j.round=round;
        if(round===JOURNEY_ROUNDS.length)j.finalists=[...j.party];
        await page.goto('/');await page.getByRole('button',{name:/Interact E/}).click();
        await expect(page.getByRole('dialog')).toContainText(JOURNEY_ROUNDS[round]?.name??'Go on home');
        await expect(page.getByRole('button',{name:'Begin field drill'})).toBeVisible();
    }
});

test('Dav offers his drill at the market and the original practice rail still takes entries',async({page})=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const town=journeyArea('embervault-town')!,dav=town.sites.find(s=>s.id==='witness')!,rail=town.sites.find(s=>s.id==='drill')!;
    const progress=createFirstPactProgress(),j=newJourney(),submitted:string[]=[];
    j.scene=null;j.party=JOURNEY_LOANS.map(id=>'loan:'+id);progress.journey=j;
    await page.route('**/api/first-pact/state',r=>{
        const body=r.request().postDataJSON();
        if(body.action==='journey-drill')submitted.push(body.site);
        return json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()});
    });
    const talk=page.getByRole('dialog',{name:'Talk'}),begin=talk.getByRole('button',{name:'Begin field drill'});
    for(const restored of [false,true]){
        if(restored)j.cleared.push('embervault-keeper');
        for(const site of [rail,dav]){
            const [x,y]=site.approach!;
            j.position={area:town.id,x,y};
            await page.goto('/');
            await page.getByRole('button',{name:/Interact E/}).click();
            await expect(talk.getByRole('heading',{name:site.name,exact:true})).toBeVisible();
            const said=await hearOut(page);
            await expect(begin).toHaveCount(restored?1:0);
            if(!restored&&site===rail)expect(said).toBe(site.text);
            if(restored){
                expect(said).toMatch(/A defeat sends you to the hospital\.$/);
                await begin.click();
                await expect.poll(()=>submitted.at(-1)).toBe(site.id);
            }
        }
    }
    j.drillsWon=[town.id];await page.goto('/');
    await page.getByRole('button',{name:/Interact E/}).click();
    expect(await hearOut(page)).toContain('Same two passes?');
    await expect(talk.getByRole('button',{name:'Repeat field drill'})).toBeVisible();
    await talk.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByRole('button',{name:'Find Dav · Chalkstep'}).click();
    await expect(page.getByRole('dialog',{name:'Atlas'})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>Object.values(localStorage).includes('embervault-town/witness'))).toBe(true);
});

test('the orchard family can mark either missing hawk sighting after a conversation',async({page})=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(),j=newJourney();
    progress.journey=j;j.scene=null;j.party=JOURNEY_LOANS.map(id=>'loan:'+id);j.cleared=['floodbell-keeper'];
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    for(const [here,host,there] of [['lanternwood-road','lamp-boy','moth-orchard'],['moth-orchard','fruit','lanternwood-road']]){
        const area=journeyArea(here)!,speaker=area.sites.find(s=>s.id===host)!;
        const [x,y]=speaker.approach??speaker.tile;
        j.position={area:here,x,y};j.wildlife={[here]:j.party[0]};
        const target=journeyArea(there)!.sites.find(s=>s.kind==='animal')!;
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:/Interact E/}).click();
        const talk=page.getByRole('dialog',{name:'Talk'});
        expect(await ask(page,'Ask about the forest hawk')).toContain(host==='fruit'?HABITATS.lanternwood.fromHabitat:HABITATS.lanternwood.fromRoad);
        await talk.getByRole('button',{name:'Mark '+target.name,exact:true}).click();
        await expect(talk).toHaveCount(0);
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Journal',exact:true}).click();
        const mark=page.getByRole('region',{name:'Atlas mark'});
        await expect(mark.getByRole('heading',{name:target.name})).toBeVisible();
        await mark.getByText('Directions from '+area.name,{exact:true}).click();
        await expect(mark.getByRole('list',{name:'Open crossings'})).toBeVisible();
        await mark.getByRole('button',{name:'Remove atlas mark'}).click();
    }
});

test('the wildlife journal can resume a hawk trail from town and retire it after the bout',async({page},info)=>{
    const save=uiAuditSave(),progress=createFirstPactProgress(),j=newJourney();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    j.scene=null;j.party=JOURNEY_LOANS.map(id=>'loan:'+id);j.cleared=['floodbell-keeper'];
    j.position={area:'lanternwood-town',x:18,y:40};
    j.wildlife={'moth-orchard':j.party[0]};
    progress.journey=j;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    async function openBook(){
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Journal',exact:true}).click();
        await page.getByText(/Wildlife journal ·/).click();
    }
    await openBook();
    const mark=page.getByRole('region',{name:'Atlas mark'});
    await page.getByRole('button',{name:'Follow the forest hawk on the atlas'}).click();
    await expect(mark.getByRole('heading',{name:HABITATS.lanternwood.species})).toBeVisible();
    await page.getByText('Another sighting on Lamp Walk').click();
    await page.getByRole('button',{name:'Mark the roadside sighting'}).click();
    const roadAnimal=journeyArea('lanternwood-road')!.sites.find(s=>s.kind==='animal')!;
    await expect(mark.getByRole('heading',{name:roadAnimal.name})).toBeVisible();
    await mark.getByText('Directions from Wickbridge').click();
    await expect(mark.getByRole('list',{name:'Open crossings'})).toBeVisible();
    await mark.screenshot({path:info.outputPath('hawk-trail-from-wickbridge.png')});
    await page.getByRole('button',{name:'Follow the forest hawk on the atlas'}).click();
    j.wildlife['lanternwood-road']=j.party[1];
    await openBook();
    await expect(mark).toContainText('Moth Orchard');
    await expect(mark.getByRole('heading',{name:HABITATS.lanternwood.species})).toBeVisible();
    await expect(page.getByRole('button',{name:'Stop following',exact:true})).toHaveAttribute('aria-pressed','true');
    j.cleared.push('lanternwood-habitat');
    await openBook();
    await expect(mark).toHaveCount(0);
    await expect(page.getByText(HABITATS.lanternwood.partner,{exact:true})).toBeVisible();
});

test('Fen reads all six pages with the traveler at Home Bank after the last sighting',async({page},info)=>{
    test.slow();
    const save=uiAuditSave(),progress=createFirstPactProgress(),j=newJourney();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    j.scene=null;j.party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const fen=journeyArea('home-bank')!.sites.find(s=>s.id==='fen')!;
    j.cleared=JOURNEY_ROADS.map(r=>r.id+'-keeper');
    j.position={area:'home-bank',x:fen.tile[0],y:fen.tile[1]};
    j.wildlife=Object.fromEntries(Object.entries(HABITATS).flatMap(([id,h])=>[[id+'-road',j.party[0]],[h.area,j.party[1]]]));
    j.observerNames={'signal-notch':'Pip'};
    delete j.wildlife['skyweir-road'];progress.journey=j;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    await page.goto('/');
    const interact=page.getByRole('button',{name:/Interact E/}),invitation=page.getByText('Show Fen your wildlife journal',{exact:true});
    await interact.click();await hearOut(page);await expect(invitation).toHaveCount(0);
    j.wildlife['skyweir-road']=j.party[0];
    await page.reload();
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByText('Wildlife journal · 12/12 sightings').click();
    const pages=page.getByRole('combobox',{name:'Habitat page'});
    await expect(pages).toHaveValue('floodbell');
    await expect(pages.getByRole('option')).toHaveCount(6);
    for(const road of JOURNEY_ROADS){
        await pages.selectOption(road.id);
        const plate=page.locator('.journey-habitat-plate');
        await expect(plate).toHaveText(HABITATS[road.id].species);
        await expect(plate.locator('img')).toHaveAttribute('src','/scenes/first-pact/habitats/'+road.id+'.webp');
        await readPainting(plate.locator('img'));
        await expect(page.getByText(road.road+' · Young Direwolf',{exact:true})).toBeVisible();
    }
    await expect(page.getByText('Signal Notch · Pip',{exact:true})).toBeVisible();
    await expect(page.getByText('The Ropewalk · Silver Owl',{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Follow the snow rabbit on the atlas'}).click();
    await page.reload();
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByText('Wildlife journal · 12/12 sightings').click();
    await expect(pages).toHaveValue('skyweir');
    await expect(page.getByRole('button',{name:'Stop following',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{name:'Stop following',exact:true}).click();
    await expect(pages).toHaveValue('skyweir');
    const entry=page.locator('.journey-field-note').filter({has:page.locator('.journey-habitat-plate')});
    await entry.screenshot({path:info.outputPath('notch-journal.png')});
    await pages.selectOption('floodbell');
    await expect(page.getByText('The Ropewalk · Silver Owl',{exact:true})).toBeVisible();
    await entry.screenshot({path:info.outputPath('ropewalk-journal.png')});
    await page.getByRole('button',{name:'Mark Fen on the atlas'}).click();
    await expect(page.getByRole('region',{name:'Atlas mark'})).toContainText('Home Bank');
    await page.getByRole('button',{name:'Back to the road'}).click();
    await interact.click();await answer(page,'Show Fen your wildlife journal');
    await invitation.click();
    for(const habitat of Object.values(HABITATS)){
        await page.getByRole('group',{name:'Choose a page'}).getByRole('button',{name:journeyArea(habitat.area)!.name}).click();
        const observer=j.observerNames?.[habitat.area]??'Silver Owl';
        await expect(page.locator('.journey-home-visit figcaption')).toContainText(habitat.partner+' · Spotted with '+observer);
        await readPainting(page.getByRole('img',{name:habitat.partner,exact:true}));
    }
    await expect(page.locator('.journey-home-visit')).toContainText('somebody’s whole mitten');
    await page.locator('details').filter({has:invitation}).screenshot({path:info.outputPath('fen-reads-the-mountain-page.png')});
});

test('the paper carrier gives the player a way back to the drying rack after the sluice opens',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const worker=TOWN_WORKERS.reedglass,[x,y]=worker.approach;
    const progress=createFirstPactProgress(),j=newJourney();
    j.position={area:'reedglass-town',x,y};j.scene=null;j.cleared=['floodbell-keeper','lanternwood-keeper'];
    j.party=JOURNEY_LOANS.map(id=>'loan:'+id);progress.journey=j;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    await page.goto('/');
    const interact=page.getByRole('button',{name:/Interact E/}),talk=page.getByRole('dialog',{name:'Talk'});
    await interact.click();
    expect(await hearOut(page)).toContain(worker.before);
    await expect(talk.getByText(worker.question,{exact:true})).toHaveCount(0);
    j.cleared.push('reedglass-keeper');
    await page.reload({waitUntil:'domcontentloaded'});
    await interact.click();
    expect(await answer(page,worker.question)).toContain(worker.after);
    const mark=talk.getByRole('button',{name:worker.mark});
    await hearOut(page);
    await page.screenshot({path:info.outputPath('paper-carrier-directions.png')});
    await mark.click();
    await expect(talk).toHaveCount(0);
    await interact.click();
    await ask(page,worker.question);
    await expect(mark).toHaveCount(0);
    await expect(talk.getByRole('button',{name:'Remove destination mark'})).toBeVisible();
    j.seenJobs.push('reedglass-town');
    await page.reload({waitUntil:'domcontentloaded'});
    await interact.click();
    expect(await hearOut(page)).toContain(worker.finished);
    await talk.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const place=page.getByRole('region',{name:'Atlas mark'});
    await place.getByText('Directions from Two Wells').click();
    await expect(place).toContainText('Enter the rag mill');
    await expect(place).toContainText('Ride the paper lift');
    await expect(place).toContainText('Drying rack attendant');
});

test('a landmark marked on foot guides the last stretch from the cave mouth',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(),area=journeyArea('lanternwood-road')!;
    const note=area.sites.find(site=>site.id==='field-note')!;
    const [x,y]=note.approach!;
    const j={...newJourney(),scene:null,party:JOURNEY_LOANS.map(id=>'loan:'+id),cleared:['floodbell-keeper'],position:{area:area.id,x,y}};
    progress.journey=j;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    const talk=page.getByRole('dialog',{name:'Talk'});
    await talk.getByRole('button',{name:'Mark in atlas'}).click();
    await expect(talk.getByRole('button',{name:'Remove atlas mark'})).toHaveAttribute('aria-pressed','true');
    j.position={area:'wick-hollow',x:1,y:15};
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Atlas',exact:true}).click();
    const atlas=page.getByRole('dialog',{name:'Atlas'});
    await expect(atlas.getByRole('button',{name:/marked place Cold Lunch/})).toBeVisible();
    await atlas.getByText('Directions from Wick Hollow').click();
    const caveExit=journeyArea('wick-hollow')!.sites.find(s=>s.target?.area===area.id)!;
    const field=page.locator('.journey-field canvas[tabindex]');
    await expect(field).toHaveAccessibleDescription('To reach Cold Lunch, use '+caveExit.name+'.');
    await expect(atlas.getByRole('list',{name:'Open crossings'})).toContainText(caveExit.name);
    await expect(atlas).toContainText('Lamp Walk · Cold Lunch');
    j.position=findGround(j,area.id,(tx,ty,open)=>ty===y&&tx===x+2&&open(x+1,y));
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const mark=page.getByRole('region',{name:'Atlas mark'});
    await mark.getByText('Directions from Lamp Walk').click();
    await expect(mark).toContainText('Follow the path west.');
    await page.screenshot({path:info.outputPath('marked-lunch-from-the-cave.png')});
    await mark.getByRole('button',{name:'Remove atlas mark'}).click();
    await expect(mark).toHaveCount(0);
    await expect(field).not.toHaveAttribute('aria-description',/.+/);
});

const noteWalks=JOURNEY_ROADS.flatMap((road,district)=>{
    const walk={road,district,missing:false,title:road.fieldNote+' changes on the roadside and can be read by touching the object'};
    return road.id==='reedglass'?[walk,{...walk,missing:true,title:'Two Orders stays clear of the walking pad without the road painting'}]:[walk];
});
for(const {road,district,missing,title} of noteWalks)test(title,async({page,isMobile},info)=>{
    test.slow();
    const save=uiAuditSave();save.character={...save.character,level:50};
    await observeJourneyPaint(page);
    const runtime=await installUiAuditRuntime(page,save);
    const formats=new Set<string>();
    if(road.id==='reedglass')await page.route(/\/first-pact-plates\/reedglass-road\.avif(?:\.webp)?(?:\?|$)/,route=>{
        const file=new URL(route.request().url()).pathname;
        formats.add(file);
        return missing?route.fulfill({status:200,contentType:file.endsWith('.webp')?'image/webp':'image/avif',body:'unreadable'}):route.fallback();
    });
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        const original=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=function(this:CanvasRenderingContext2D,...args:Parameters<typeof original>){
            original.apply(this,args);
            const [sheet,sx,sy,sw,sh,x,y,w,h]=args;
            if(sheet instanceof HTMLImageElement && sheet.naturalWidth===640 && sheet.naturalHeight===480 && sw===160 && sh===160){
                Object.assign(this.canvas,{observation:{frame:sx/sw+4*sy/sh,x:x+w/2,y:y+.7*h,w,h}});
            }
        } as typeof original;
    });
    const area=journeyArea(road.id+'-road')!,note=area.sites.find(s=>s.id==='field-note')!;
    const [x,y]=note.approach??note.tile;
    const choices=journeyLoanChoices(),progress=createFirstPactProgress();
    const j=progress.journey={...newJourney(),party:choices.map(c=>c.key),scene:null,
        position:{area:area.id,x,y},cleared:JOURNEY_ROADS.slice(0,district).map(r=>r.id+'-keeper')};
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices}));
    for(const restored of [false,true]){
        if(restored)j.cleared.push(road.id+'-keeper');
        if(missing&&isMobile&&restored)await page.setViewportSize({width:568,height:320});
        if(restored)await reloadJourneyField(page);
        else await expectUiAuditBoot(page,runtime,'firstPact');
        const field=page.locator('.journey-field > canvas');
        await field.waitFor({state:'visible'});
        type Sample={frame:number;x:number;y:number;w:number;h:number};
        const sample=()=>field.evaluate(canvas=>(canvas as HTMLCanvasElement & {observation?:Sample}).observation);
        if(road.id==='reedglass'){
            await expect.poll(()=>formats.size).toBe(1);
            if(!missing)await expect(field).toHaveAttribute('data-ground',area.id);
        }
        // Echo Cut's painting holds its own boards. The note is drawn over it once they come down.
        const inPainting=road.id==='embervault'&&!restored;
        if(!inPainting)await expect.poll(async()=>(await sample())?.frame).toBe(district*2+Number(restored));
        const prop=inPainting?await screenTile(page,area.id,note.paint??note.tile):(await sample())!,box=(await field.boundingBox())!;
        if(inPainting)expect(await sample()).toBeUndefined();
        const clip={x:Math.max(0,Math.round(box.x+prop.x-100)),y:Math.max(0,Math.round(box.y+prop.y-83)),width:200,height:138};
        await page.screenshot({clip,path:info.outputPath(road.id+(restored?'-restored':'-first')+'.png')});
        const position={x:prop.x,y:prop.y};
        if(road.id==='reedglass'){
            expect(formats.size,'The browser selects a single road format').toBe(1);
            expect(await field.evaluate((el,p)=>{
                const box=el.getBoundingClientRect();
                return [-12,0,12].every(dx=>[-12,0,12].every(dy=>
                    document.elementFromPoint(box.left+p.x+dx,box.top+p.y+dy)===el));
            },position),'The walking pad must leave the note exposed').toBe(true);
        }
        if(isMobile)await field.tap({position});else await field.click({position});
        const talk=page.getByRole('dialog',{name:'Talk'});
        await expect(talk.getByRole('heading',{name:road.fieldNote})).toBeVisible();
        expect(await hearOut(page)).toBe(restored?road.returnObservation:road.fieldObservation);
    }
});

test('a remembered field note can be marked for a return walk after the shrine',async({page},info)=>{
    test.slow();
    const progress=createFirstPactProgress(),j=newJourney();
    const road=journeyArea('reedglass-road')!,note=road.sites.find(s=>s.id==='field-note')!;
    const [x,y]=note.approach??note.tile;
    j.position={area:road.id,x,y};j.scene=null;j.notes=['reedglass'];
    j.party=JOURNEY_LOANS.map(id=>'loan:'+id);j.cleared=['floodbell-keeper','lanternwood-keeper'];
    progress.journey=j;
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const journal=page.getByRole('button',{name:'Journal',exact:true});
    const pin=page.getByRole('button',{name:'Mark Two Orders on the map'});
    await journal.click();
    await expect(pin).toHaveCount(0);
    j.cleared.push('reedglass-keeper');await page.reload({waitUntil:'domcontentloaded'});await journal.click();
    await pin.click();
    const sheet=page.getByRole('dialog',{name:'Journal'});
    await sheet.getByRole('button',{name:'Back to the road'}).click();
    const field=page.locator('.journey-field canvas[tabindex]');
    await expect(field).toHaveAccessibleDescription('Atlas mark: Two Orders.');
    // Both the pin and the player's dot must be legible on the same tile.
    await expect.poll(()=>field.evaluate((element,{x,y,width})=>{
        const canvas=element as HTMLCanvasElement,scale=canvas.width/canvas.clientWidth;
        const mw=canvas.clientWidth<600?94:134;
        const cx=Math.round(scale*(canvas.clientWidth-12-mw+x*mw/width)),cy=Math.round(scale*(12+y*mw/width));
        const radius=Math.ceil(8*scale),pixels=canvas.getContext('2d')!.getImageData(cx-radius,cy-radius,2*radius+1,2*radius+1).data;
        let gold=false,blue=false;
        for(let i=0;i<pixels.length;i+=4){
            if(pixels[i]>240&&pixels[i+1]>185&&pixels[i+1]<222&&pixels[i+2]<135)gold=true;
            if(pixels[i]===198&&pixels[i+1]===230&&pixels[i+2]===255)blue=true;
        }
        return gold&&blue;
    },{x,y,width:road.width})).toBe(true);
    await page.screenshot({path:info.outputPath('two-orders-return-mark.png')});
    await page.reload({waitUntil:'domcontentloaded'});await expect(field).toHaveAccessibleDescription('Atlas mark: Two Orders.');
    await journal.click();
    await page.getByRole('region',{name:'Atlas mark'}).getByRole('button',{name:'Remove atlas mark'}).click();
    await expect(field).not.toHaveAttribute('aria-description',/.+/);
});

test('the Lowbank ferry appears as a working crossing after Floodbell falls silent',async({page})=>{
    test.slow();
    const save=uiAuditSave(),progress=createFirstPactProgress(),j=newJourney();
    save.character={...save.character,level:50};j.scene=null;j.position={area:'floodbell-town',x:56,y:54};
    progress.journey=j;
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state',route=>json(route,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    for(const restored of [false,true]){
        if(restored)j.cleared.push('floodbell-keeper');
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Atlas',exact:true}).click();
        const crossing=page.getByRole('dialog',{name:'Atlas'}).locator('.journey-atlas-map path').first();
        await expect(crossing).toHaveClass(restored?'ferry':'closed');
    }
});

test('an atlas mark follows the traveler to another area and stays private on a shared device',async({page},info)=>{
    // Checking the saved mark after travel loads the full campaign twice.
    test.slow(/webkit|firefox/.test(info.project.name));
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        localStorage.setItem('firstPact.atlasMark.another-traveler','gull-rock');
    });
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,party:JOURNEY_LOANS.map(id=>'loan:'+id),
        cleared:['floodbell-keeper'],position:siteSpot('lanternwood-road','to-wick-hollow')};
    await page.route('**/api/first-pact/state',route=>json(route,{ok:true,progress,journeyChoices:journeyLoanChoices()}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Atlas',exact:true}).click();
    const atlas=page.getByRole('dialog',{name:'Atlas'});
    const painting=atlas.getByRole('img',{name:/Painted map/});
    await expect.poll(()=>painting.evaluate(el=>el instanceof HTMLImageElement ? el.naturalWidth : 0)).toBeGreaterThan(500);
    await expect(painting).toBeVisible();
    const tracks=await atlas.locator('svg path').evaluateAll(paths=>paths.map(el=>{
        const path=el as SVGPathElement,point=(length:number)=>{
            const p=path.getPointAtLength(length);return [Math.round(p.x),Math.round(p.y)];
        };
        return {from:point(0),to:point(path.getTotalLength())};
    }));
    const pins=[...JOURNEY_ROADS.map(road=>road.pin),[459,485]];
    expect(tracks[0].from).toEqual(pins[0]);
    expect(tracks[0].to).toEqual(tracks[1].from);
    expect(tracks.slice(1,pins.length).map(track=>track.to)).toEqual(pins.slice(1));
    await atlas.getByRole('combobox',{name:'Walking destination'}).selectOption('wick-hollow');
    await atlas.getByRole('button',{name:'Mark this place'}).click();
    await atlas.getByText('Directions from Lamp Walk').click();
    await expect(atlas.getByRole('button',{name:/Wickbridge.*marked place Wick Hollow/})).toHaveAttribute('data-marked','true');
    await expect(atlas).toContainText('Within reach.');
    await page.screenshot({path:info.outputPath('atlas-at-the-wick-hollow-fork.png')});
    progress.journey.position={area:'wick-hollow',x:1,y:15};
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const mark=page.getByRole('region',{name:'Atlas mark'});
    await mark.getByText('Directions from Wick Hollow').click();
    await expect(mark).toContainText('You are in Wick Hollow.');
    await mark.getByRole('button',{name:'Remove atlas mark'}).click();
    await expect(mark).toHaveCount(0);
    expect(await page.evaluate(()=>localStorage.getItem('firstPact.atlasMark.another-traveler'))).toBe('gull-rock');
});

test("six restored places have their own field and replayable conversation",async({page},info)=>{
    test.slow();
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await observeJourneyPaint(page);
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
    });
    const progress=createFirstPactProgress(), choices=journeyLoanChoices();
    await page.route('**/api/first-pact/state',route=>json(route,{ok:true,progress,journeyChoices:choices}));
    async function showField(id:string,restored:boolean) {
        const area=journeyArea(id)!;
        const sealCount=area.district+Number(restored);
        const party=choices.map(choice=>choice.key);
        const [x,y]=area.sites.find(site=>site.kind==='door')!.tile;
        progress.journey={...newJourney(),scene:null,scenes:['wake','doorstep',...(restored?[id]:[])],position:{area:id,x,y},
            party,members:party.map(key=>({key,level:1+15*sealCount})),
            cleared:JOURNEY_ROADS.slice(0,sealCount).flatMap(road=>['handler','acolyte-a','acolyte-b','keeper'].map(suffix=>road.id+'-'+suffix))};
        await page.goto('/',{waitUntil:'domcontentloaded'});
        const field=page.locator('.journey-field > canvas');
        await field.waitFor({state:'visible'});
        await expect(field).toHaveAttribute('aria-label',new RegExp(area.name));
        await expect.poll(()=>page.evaluate(key=>!!window.journeyPaint.bounds[key],groundRegistration(id)[0])).toBe(true);
        await page.screenshot({path:info.outputPath(id+'-field.png')});
    }
    for (const entry of ['letter-steps','rag-mill','cart-yard']) await showField(entry,false);
    for (const [id,title,firstLine] of [
        ['siv-kitchen','First one out of the pan','A cake sits on the windowsill'],
        ['west-shaft','Three dents','Show me where you hit it'],
        ['rescue-skiff','The low seat','Was it you who pulled me in?'],
        ['gull-rock','One more row','There’s one for you.'],
        ['sheet-loft','Hold it up','Take the bottom corners.'],
        ['shepherd-steps','Tea at the bend','Is that my cup?'],
    ]) {
        await showField(id,true);
        await page.getByRole('button',{name:/Journal/}).click();
        const journal=page.getByRole('dialog',{name:'Journal'});
        await journal.getByRole('button',{name:title,exact:true}).click();
        await expect(page.getByRole('dialog').getByText(firstLine,{exact:false}).filter({visible:true}).first()).toBeVisible();
        await expect(page.locator('.cvn-backdrop').filter({visible:true}).first()).toHaveCSS('background-image',new RegExp('first-pact-'+id+'-v1'));
        const portrait=page.locator('.cvn-root:visible .cvn-actor.is-speaking img');
        if (await portrait.count()) await portrait.first().evaluate(img=>(img as HTMLImageElement).decode());
        await page.screenshot({path:info.outputPath(id+'-scene.png'),animations:'disabled'});
    }
});

test('the painted roads lead from the fork to six inhabited detours',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await observeJourneyPaint(page);
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        const paint=new Set<string>();
        Object.assign(window,{roadPaint:paint});
        const label=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=new Proxy(label,{apply(target,context,args){
            if(context.canvas.closest('.journey-field'))paint.add('resident-'+args[0]);
            return Reflect.apply(target,context,args);
        }});
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=new Proxy(draw,{apply(target,context,args){
            const img=args[0];
            if(img instanceof HTMLCanvasElement && img.dataset.journeyTileMap && context.canvas.closest('.journey-field')){
                paint.add(img.dataset.journeyTileMap);
            }else if(img instanceof HTMLImageElement && args.length===5 && context.canvas.closest('.journey-field')){
                paint.add(new URL(img.currentSrc).pathname.split('/').pop()??'');
            }
            return Reflect.apply(target,context,args);
        }});
    });
    const choices=journeyLoanChoices(),party=choices.map(p=>p.key),progress=createFirstPactProgress();
    await page.route('**/api/first-pact/state',route=>json(route,{ok:true,progress,journeyChoices:choices}));
    for(const [district,road] of JOURNEY_ROADS.entries()){
        const walk=ROAD_WALKS[road.id],roadArea=journeyArea(road.id+'-road')!,place=journeyArea(walk.id)!;
        for(const [area,authored] of [[roadArea,walk.cue],[place,walk.sites[0]]] as const){
            const site=area.sites.find(s=>s.id===authored.id)!;
            progress.journey={...newJourney(),scene:null,party,members:party.map(key=>({key,level:1+15*district})),
                position:{area:area.id,x:site.tile[0],y:site.tile[1]},scenes:['wake','doorstep',...(area===place?[walk.id]:[])],
                cleared:JOURNEY_ROADS.slice(0,district).flatMap(r=>['handler','acolyte-a','acolyte-b','keeper'].map(s=>r.id+'-'+s))};
            await page.goto('/',{waitUntil:'domcontentloaded'});
            await page.locator('.journey-field > canvas').waitFor({state:'visible'});
            await expect(page.getByRole('heading',{name:area.name,exact:true})).toBeVisible();
            // The road's own painting holds the marker at the fork, so the road and the person there
            // must both be drawn. At the far end the resident is in view.
            const required=[journeyFigure(site)+'.webp','resident-'+site.name,
                ...(area===roadArea||place.kind==='visit'?[groundRegistration(area.id)[0]]:[])];
            await expect.poll(()=>page.evaluate(keys=>{
                const painted=(window as unknown as {roadPaint:Set<string>}).roadPaint;
                if(!keys.every(key=>painted.has(key)||!!window.journeyPaint.bounds[key]))return false;
                const field=document.querySelector<HTMLCanvasElement>('.journey-field > canvas')!;
                const sample=document.createElement('canvas');
                sample.width=12;sample.height=12;
                const ctx=sample.getContext('2d')!;
                ctx.drawImage(field,0,0,12,12);
                const pixels=ctx.getImageData(0,0,12,12).data;
                let ground=0;
                for(let i=0;i<pixels.length;i+=4)if(pixels[i]+pixels[i+1]+pixels[i+2]>135)ground++;
                return ground>72;
            },required),{message:area.name+' shows the ground and '+site.name}).toBe(true);
            await page.screenshot({path:info.outputPath(area.id+'.png')});
            await page.getByRole('button',{name:/Interact E/}).click();
            expect(await hearOut(page)).toBe(site.text);
        }
        if(place.kind==='visit' && walk.onward){
            const [x,y]=walk.onward.tile;
            const current=progress.journey!;
            progress.journey={...current,position:{area:walk.id,x,y},cleared:[...current.cleared,road.id+'-keeper']};
            await page.reload({waitUntil:'domcontentloaded'});
            await expect.poll(()=>page.evaluate(id=>[...(window as unknown as {roadPaint:Set<string>}).roadPaint]
                .some(key=>key===id)||!!window.journeyPaint.bounds[id],groundRegistration(walk.id)[0])).toBe(true);
            await page.screenshot({path:info.outputPath(walk.id+'-exit.png')});
            await page.getByRole('button',{name:/Interact E/}).click();
            await hearOut(page);
            await expect(page.getByRole('dialog').getByRole('button',{name:walk.onward.out,exact:true})).toBeVisible();
        }
    }
});

test('walking into the Floodbell gateway enters the shrine and walking onto its mat leaves again',async({page,isMobile})=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const choices=journeyLoanChoices(),party=choices.map(p=>p.key),progress=createFirstPactProgress();
    const town=journeyArea('floodbell-town')!,shrine=journeyArea('floodbell-shrine')!;
    const gate=town.sites.find(s=>s.target?.area===shrine.id)!,mat=shrine.sites.find(s=>s.target?.area===town.id)!;
    const acolytes=['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b'];
    progress.journey={...newJourney(),scene:null,party,scenes:['wake','doorstep','floodbell-entry'],cleared:acolytes,
        position:{area:town.id,x:gate.tile[0],y:gate.tile[1]+2}};
    const crossed:string[]=[];
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-walk'){
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,revision:j.revision+1,position:{...j.position,x,y}};
        }else if(body.action==='journey-interact'){
            const door=journeyArea(j.position.area)!.sites.find(s=>s.id===body.site)!;
            crossed.push(door.id);
            progress.journey={...j,revision:j.revision+1,position:{...door.target!}};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:town.name,exact:true})).toBeVisible();
    const walk=async(direction:'up'|'down',row:number)=>{
        if(isMobile)await page.getByRole('button',{name:'Walk '+direction,exact:true}).tap();
        else await page.keyboard.press(direction==='up'?'ArrowUp':'ArrowDown');
        await expect.poll(()=>progress.journey?.position.y).toBe(row);
    };
    await walk('up',gate.tile[1]+1);
    // The second step lands on the sill with the gateway wall ahead, and goes through.
    if(isMobile)await page.getByRole('button',{name:'Walk up',exact:true}).tap();
    else await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('heading',{name:shrine.name,exact:true})).toBeVisible();
    expect(crossed).toEqual([gate.id]);
    expect(progress.journey!.position).toEqual({area:shrine.id,x:mat.tile[0],y:mat.tile[1]});
    // Arriving on the mat does not send the traveler back. Stepping in and then down onto it does.
    await walk('up',mat.tile[1]-1);
    if(isMobile)await page.getByRole('button',{name:'Walk down',exact:true}).tap();
    else await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('heading',{name:town.name,exact:true})).toBeVisible();
    expect(crossed).toEqual([gate.id,mat.id]);
});

test("the hill bell sounds once at the doorstep and its caption survives master mute",async({page},info)=>{
    const muted=info.project.name==='chromium-mobile';
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(({muted})=>{
        localStorage.setItem('lastScreen.v1','firstPact');
        localStorage.setItem('audioMuted',muted?'1':'0');
        const strikes:number[]=[];
        Object.assign(window,{observedDoorstepStrikes:strikes});
        if(typeof AudioBufferSourceNode==='undefined')return;
        const original=AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start=new Proxy(original,{apply(target,source,args){
            if(source.buffer && Math.abs(source.buffer.duration-2.3)<.04 && !source.loop)strikes.push(performance.now());
            return Reflect.apply(target,source,args);
        }});
    },{muted});
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,scenes:['wake'],position:{area:'home',x:6,y:8}};
    const audioFiles:string[]=[];
    page.on('response',response=>{if(response.ok() && /\/floodbell\.(ogg|m4a|wav)$/.test(response.url()))audioFiles.push(response.url());});
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-interact' && body.site==='to-home-bank')
            progress.journey={...progress.journey!,revision:progress.journey!.revision+1,position:{area:'home-bank',x:20,y:32},scene:{id:'doorstep',page:0}};
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    await answer(page,'Open the front door');
    // The stage no longer draws the scene's setting line, so the doorstep is
    // proven by Fen's first line.
    const opening=page.getByRole('dialog').getByText(/See that cut in the post/).filter({visible:true});
    await expect(opening.first()).toBeVisible();
    const webAudio=await page.evaluate(()=>typeof AudioContext!=='undefined'||'webkitAudioContext' in window);
    if(!webAudio)info.annotations.push({type:'Audio support',description:'This browser build exposes no Web Audio context. Checked the doorstep scene and silent fallback.'});
    const count=()=>page.evaluate(()=>(window as unknown as {observedDoorstepStrikes:number[]}).observedDoorstepStrikes.length);
    await expect.poll(count).toBe(muted||!webAudio?0:1);
    if(muted||!webAudio)expect(audioFiles).toEqual([]);
    else expect(audioFiles.length).toBeGreaterThan(0);
});

test("healer training previews the journey bonus, keeps drafts per companion and saves only confirmed points", async ({page},info) => {
    const save=uiAuditSave();
    save.character={...save.character,level:50,pets:[]};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(), choices=journeyLoanChoices(), party=choices.map(c=>c.key);
    progress.journey={...newJourney(),scene:null,scenes:['wake','doorstep'],party,
        members:party.map(key=>({key,level:4,allocation:{power:1}})),position:{area:'floodbell-rest',x:4,y:5}};
    const writes:string[]=[];
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-growth') {
            const updated=allocateJourneyGrowth(progress.journey!,body.key,body.allocation,save.character);
            progress.journey={...updated,revision:updated.revision+1};
            writes.push(body.key);
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    async function train() {
        await page.getByRole('button',{name:/Interact E/}).click();
        await answer(page,'Something else');
        await page.getByRole('button',{name:'Spend Growth Points'}).click();
    }
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await train();
    const power=page.getByRole('spinbutton',{name:'Power',exact:true});
    const apply=page.getByRole('button',{name:'Save training'});
    await expect(apply).toBeDisabled();
    await power.fill('0');
    await expect(page.getByRole('status').filter({hasText:'Power must be a whole number of 1 or more.'})).toBeVisible();
    await power.fill('12');
    await expect(page.getByText('Remove 3 points to fit this companion’s budget.')).toBeVisible();
    await expect(apply).toBeDisabled();
    await page.getByRole('button',{name:'Undo edits'}).click();
    await page.getByRole('button',{name:'Add one Power point'}).click();
    await expect(page.getByText('+2% of base attack',{exact:true})).toBeVisible();
    const companion=page.getByRole('combobox',{name:'Companion'});
    await companion.selectOption(party[1]);
    await expect(power).toHaveValue('1');
    await companion.selectOption(party[0]);
    await expect(power).toHaveValue('2');
    await page.screenshot({path:info.outputPath('healer-training.png')});
    await apply.click();
    await expect(page.getByText('Training saved for '+choices[0].name+'.')).toBeVisible();
    await expect(apply).toBeDisabled();
    expect(writes).toEqual([party[0]]);
    await page.reload({waitUntil:'domcontentloaded'});
    await train();
    await expect(power).toHaveValue('2');
    await expect(page.getByText('7 points available')).toBeVisible();
});

test('points saved before critical hits can be taken back once', async ({page},info) => {
    test.skip(!['chromium-desktop','chromium-mobile'].includes(info.project.name),'One desktop and one phone sheet');
    test.slow();
    const save=uiAuditSave();
    save.character={...save.character,level:50,pets:[]};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress(), choices=journeyLoanChoices(), party=choices.map(c=>c.key);
    progress.journey={...newJourney(),scene:null,scenes:['wake','doorstep'],party,position:{area:'floodbell-rest',x:4,y:5},
        members:party.map((key,i)=>({key,level:20,allocation:{vitality:20,power:20,guard:17},...(i===1&&{pointRules:2 as const})}))};
    const resets:string[]=[];
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-growth') {
            const updated=body.reset===true?resetJourneyGrowth(progress.journey!,body.key,save.character)
                :allocateJourneyGrowth(progress.journey!,body.key,body.allocation,save.character);
            if(body.reset===true)resets.push(body.key);
            progress.journey={...updated,revision:updated.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    await answer(page,'Something else');
    await page.getByRole('button',{name:'Spend Growth Points'}).click();
    const offer=page.getByRole('group',{name:'Free point reset'}), power=page.getByRole('spinbutton',{name:'Power',exact:true});
    const agility=page.getByRole('spinbutton',{name:'Agility',exact:true});
    await expect(offer).toContainText(choices[0].name+' has one free point reset.');
    await expect(page.getByText(/Saved points stay fixed/)).toHaveCount(0);
    // The whole offer stays clear of the save bar, which sticks to the bottom of the sheet.
    const clear=async()=>{
        const block=(await offer.boundingBox())!, bar=(await page.locator('.pact-training-save').boundingBox())!;
        expect(block.y).toBeGreaterThanOrEqual(0);
        expect(block.y+block.height).toBeLessThanOrEqual(bar.y);
    };
    await clear();
    await page.screenshot({path:info.outputPath('reset-offer.png')});
    await offer.getByRole('button',{name:'Reset points'}).click();
    await expect(offer).toContainText('Take back all 57 saved points from '+choices[0].name+'?');
    await expect(offer.getByRole('button',{name:'Keep them'})).toBeFocused();
    await clear();
    await page.screenshot({path:info.outputPath('reset-confirm.png')});
    await offer.getByRole('button',{name:'Keep them'}).click();
    expect(resets).toEqual([]);
    await expect(power).toHaveValue('20');
    await offer.getByRole('button',{name:'Reset points'}).click();
    await offer.getByRole('button',{name:'Take back points'}).click();
    await expect(page.getByText(choices[0].name+' has every point back.')).toBeVisible();
    await expect(page.getByRole('combobox',{name:'Companion'})).toBeFocused();
    await expect(page.getByText(/Saved points stay fixed/)).toBeVisible();
    await expect(offer).toHaveCount(0);
    await expect(power).toHaveValue('0');
    await agility.fill('20');
    await expect(page.getByText(/20% chance of a critical hit/)).toBeVisible();
    await page.screenshot({path:info.outputPath('reset-agility.png')});
    await page.getByRole('button',{name:'Save training'}).click();
    await expect(page.getByText('Training saved for '+choices[0].name+'.')).toBeVisible();
    await expect(offer).toHaveCount(0);
    // The second companion was trained under today's rules, so it has nothing to take back.
    await page.getByRole('combobox',{name:'Companion'}).selectOption(party[1]);
    await expect(power).toHaveValue('20');
    await expect(offer).toHaveCount(0);
    expect(resets).toEqual([party[0]]);
});

test("the visible upper body of a traveler opens the right conversation on the map", async ({page,isMobile},info) => {
    test.skip(!isMobile&&info.project.name!=='chromium-desktop','Desktop pointer and phone touch');
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const area=journeyArea('floodbell-town')!,fen=area.sites.find(s=>s.id==='witness')!;
    const [readerX,readerY]=fen.approach!, [fenX,fenY]=fen.paint!;
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,cleared:['floodbell-keeper'],
        position:{area:area.id,x:readerX,y:readerY}};
    const walks:unknown[]=[];
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-walk')walks.push(body.tiles);
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const field=page.locator('.journey-field > canvas');
    await expect(field).toBeVisible();
    await paintedAvatarHeight(page);
    const box=(await field.boundingBox())!, tile=box.width<600?23:30;
    // Her head projects into the tile north of the one she stands on.
    const position={x:box.width/2+(fenX-readerX)*tile,y:box.height/2+(fenY-readerY-1.40)*tile};
    await page.screenshot({path:info.outputPath('beside-fen-on-the-quay.png')});
    if(isMobile)await field.tap({position});
    else await field.click({position});
    const talk=page.getByRole('dialog',{name:'Talk'});
    // The words take the focus while they are read. The first answer takes it at the end.
    await expect(talk.locator('.pact-say-text')).toBeFocused();
    expect(await hearOut(page)).toBe(JOURNEY_ROADS[0].witnessAfter);
    await expect(talkChoices(page).first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(talk).toBeHidden();
    await expect(field).toBeFocused();
    expect(walks).toEqual([]);
});

test("the journal preserves the Court's sealed names and a discovered field note after reloading", async ({page})=>{
    const save=uiAuditSave();
    save.character={...save.character,level:100,pets:[pet(PACT_IDS[0],"Riverback Hound","Rook","defender")]};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem("lastScreen.v1","firstPact"));
    const area=journeyArea('floodbell-road')!;
    const note=area.sites.find(s=>s.kind==='note')!;
    const progress=completedReturnProgress();
    progress.journey={...newJourney(),scene:null,scenes:['wake'],party:PACT_IDS.map(id=>'owned:'+id),
        position:{area:area.id,x:note.tile[0],y:note.tile[1]}};
    const received:string[]=[];
    await page.route("**/api/first-pact/state",route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-interact' && body.site===note.id){
            received.push(note.id);
            progress.journey={...progress.journey!,notes:['floodbell'],revision:progress.journey!.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await page.goto("/",{waitUntil:"domcontentloaded"});
    const journal=page.getByRole('dialog',{name:'Journal'});
    const opener=page.getByRole('button',{name:'Journal',exact:true});
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(journal).toContainText('Rill · Moss · Kite · Bramble');
    await expect(journal).not.toContainText('Rook');
    await expect(journal).toContainText('Field notes · 0/6');
    // A press still held from the road must not close the journal, so the way out never has first focus.
    const first=journal.locator('button:enabled:not(.journey-back),summary').filter({visible:true}).first();
    await expect(first).toBeFocused();
    await page.locator('.journey-header button').first().evaluate(button=>button.focus());
    await expect(first).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'Journal',exact:true})).toBeFocused();
    await page.getByRole('button',{name:/Interact E/}).click();
    await answer(page,'Record field note');
    await expect.poll(()=>received).toEqual([note.id]);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await expect(journal).toContainText('Field notes · 1/6');
    await expect(journal).toContainText(JOURNEY_ROADS[0].fieldNote);
    await expect(journal).toContainText(note.text!);
    await expect(journal).toContainText('Rill · Moss · Kite · Bramble');
    // Focus Skip as soon as the replay mounts, before its opening frame.
    // The stage's default focus must respect that keyboard choice.
    await page.evaluate(()=>{
        const observer=new MutationObserver(()=>{
            const skip=document.querySelector<HTMLButtonElement>('.cvn-skip');
            if(!skip)return;
            observer.disconnect();
            skip.focus();
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
                document.documentElement.dataset.replayKeptFocus=String(document.activeElement===skip);
            }));
        });
        observer.observe(document.body,{childList:true,subtree:true});
    });
    await journal.getByRole('button',{name:'The boat outside'}).click();
    await expect(journal).toBeHidden();
    const skip=page.getByRole('dialog').getByRole('button',{name:/^Skip(?: visual novel scene)?$/});
    await expect(page.locator('html')).toHaveAttribute('data-replay-kept-focus','true');
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(skip).toBeHidden();
    await expect(first).toBeFocused();
    await journal.getByRole('button',{name:'The boat outside'}).press('Enter');
    const stage=page.getByRole('dialog',{name:/visual novel scene$/});
    await expect(stage).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(stage).toBeHidden();
    await expect(first).toBeFocused();
});

test('the girl at Millrace draws water after the sluice is restored',async({page},info)=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const area=journeyArea('reedglass-road')!, resident=area.sites.find(s=>s.id==='stop-3')!;
    const [x,y]=resident.approach??resident.tile;
    const progress=createFirstPactProgress(), choices=journeyLoanChoices();
    progress.journey={...newJourney(),scene:null,position:{area:area.id,x,y},party:choices.map(c=>c.key),
        cleared:['floodbell-keeper','lanternwood-keeper','reedglass-handler']};
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const interact=page.getByRole('button',{name:/Interact E/});
    await interact.click();
    expect(await finishTalk(page)).toContain('pulls it back dusty');
    await expect(talkBox(page)).toHaveCount(0);
    progress.journey.cleared.push('reedglass-keeper');
    await page.reload({waitUntil:'domcontentloaded'});
    await interact.click();
    expect(await hearOut(page)).toContain('Water spills onto her shoes.');
    await page.screenshot({path:info.outputPath('millrace-water-returns.png')});
});

test('the sixth field note opens a keepsake and the journal remembers the cave viewpoint',async({page,isMobile},info)=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,notes:['chalk',...JOURNEY_ROADS.filter(r=>r.id!=='lanternwood').map(r=>r.id)],
        roadNotes:{floodbell:'both',saltwake:'after'},
        position:{area:'wick-hollow',x:30,y:7}};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        const j=progress.journey!;
        if(body.action==='journey-interact'&&body.site==='shutter'){
            j.notes=[...new Set([...j.notes,'lanternwood'])];j.sawKitchenWindow=true;j.revision++;
        }
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await page.route('**/assets/first-pact-scenes-*.json',route=>route.fulfill({status:503}),{times:1});
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const journal=page.getByRole('dialog',{name:'Journal'});
    const openJournal=page.getByRole('button',{name:'Journal',exact:true});
    const unfold=journal.getByRole('button',{name:'Unfold the illustrated route page'});
    await expect(page.getByRole('status')).toContainText('journey conversations could not be loaded');
    await page.getByRole('button',{name:'Retry crossing'}).click();
    await openJournal.click();
    await expect(journal).toContainText('Field notes · 5/6');
    await expect(unfold).toHaveCount(0);
    await journal.getByRole('button',{name:'Back to the road'}).click();
    // Tap the painted opening up on the rock face from the original viewing tile.
    const field=page.locator('.journey-field > canvas'),box=(await field.boundingBox())!;
    const cave=journeyArea('wick-hollow')!;
    const tileSize=Math.max(box.width<600?26:38,Math.min(box.width/(cave.width+1),box.height/(cave.height+1),68));
    const camera=(n:number,count:number,extent:number)=>count*tileSize<=extent?(count-extent/tileSize)/2:Math.max(0,Math.min(count-extent/tileSize,n+.5-extent/tileSize/2));
    const position={x:(30.5-camera(30,cave.width,box.width))*tileSize,y:(5.1-camera(7,cave.height,box.height))*tileSize};
    if(isMobile)await field.tap({position});else await field.click({position});
    await answer(page,'Wave across the ravine');
    const pageArt=page.getByRole('dialog',{name:'Illustrated route page'});
    await expect(pageArt.getByRole('listitem')).toHaveCount(6);
    await expect(pageArt).toContainText('Siv’s brother held the white bowl');
    const flood=pageArt.getByRole('listitem').filter({has:page.getByRole('heading',{name:'Three Tides'})});
    const harbor=pageArt.getByRole('listitem').filter({has:page.getByRole('heading',{name:'Spare Berth'})});
    await expect(flood).toContainText('A fourth chalk mark');
    await expect(harbor).toContainText('Two wet socks');
    await expect(harbor.getByText('Earlier sketch')).toHaveCount(0);
    await expect(harbor.locator('.journey-note-sketch')).toHaveAttribute('data-return','true');
    await flood.getByText('Earlier sketch').click();
    await expect(flood.getByText('Three chalk lines.',{exact:false})).toBeVisible();
    await expect(flood.locator('details .journey-note-sketch')).toBeVisible();
    await flood.getByText('Earlier sketch').click();
    const size=await pageArt.locator('.journey-note-sketch').first().evaluate(async el=>{
        const img=new Image();img.src=getComputedStyle(el).backgroundImage.slice(5,-2);
        await img.decode();return [img.naturalWidth,img.naturalHeight];
    });
    expect(size).toEqual([960,1440]);
    expect(await pageArt.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await pageArt.screenshot({path:info.outputPath('illustrated-route-page.png')});
    await page.reload({waitUntil:'domcontentloaded'});
    await openJournal.click();
    const entry=journal.getByRole('region',{name:'Field notes'});
    await expect(entry).toContainText('Field notes · 6/6');
    await expect(entry).toContainText('Wick Hollow');
    await expect(entry).not.toContainText('Follow the little lamp');
    await unfold.click();
    await expect(pageArt.getByRole('heading',{name:'The six roads'})).toBeVisible();
    await expect(harbor).toContainText('Two wet socks');
    await pageArt.getByRole('button',{name:'Return to journal'}).click();
    await expect(unfold).toBeVisible();
});

test('the Saltwake return entry remembers the skiff in port alongside the original sighting',async({page})=>{
    const save=uiAuditSave();save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const area=journeyArea('saltwake-road')!,note=area.sites.find(s=>s.id==='field-note')!;
    const progress=createFirstPactProgress();
    progress.journey={...newJourney(),scene:null,notes:['saltwake'],cleared:['saltwake-keeper'],
        position:{area:area.id,x:note.tile[0],y:note.tile[1]}};
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-interact'&&body.site==='field-note')progress.journey!.roadNotes={saltwake:'both'};
        return json(route,{ok:true,progress,journeyChoices:[]});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const interact=page.getByRole('button',{name:/Interact E/});
    await interact.click();
    expect(await answer(page,'Add a return entry')).toBe(note.after);
    await expect(page.getByRole('status')).toContainText('1 of 6 field notes');
    await interact.click();
    await hearOut(page);
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Recorded in your field journal');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const notes=page.getByRole('region',{name:'Field notes'});
    await expect(notes).toContainText('Field notes · 1/6');
    await expect(notes).toContainText(note.text!);
    await expect(notes).toContainText(note.after!);
});

test('watching at the orchard records the lead companion and survives reload', async ({page}) => {
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const area=journeyArea('moth-orchard')!;
    const habitat=area.sites.find(site=>site.id==='habitat')!;
    const progress=createFirstPactProgress();
    const party=JOURNEY_LOANS.map(species=>'loan:'+species);
    progress.journey={...newJourney(),party,scene:null,position:{area:area.id,x:habitat.tile[0],y:habitat.tile[1]}};
    const choices=journeyOptions(save.character,progress.journey);
    const lead=choices.find(p=>p.key===party[0])!.name;
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON();
        if(body.action==='journey-interact'){
            expect(body.site).toBe(habitat.id);
            progress.journey={...progress.journey!,wildlife:{[area.id]:party[0]}};
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    await ask(page,'Watch with '+lead);
    await expect(page.getByRole('status',{name:''}).filter({hasText:'Recorded in your wildlife journal'})).toBeVisible();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByText('Wildlife journal · 1/12 sightings').click();
    await expect(page.locator('.journey-habitat-plate')).toHaveCount(0);
    await expect(page.locator('.journey-wildlife-heading img')).toBeVisible();
    await expect(page.getByText(area.name+' · '+lead,{exact:true})).toBeVisible();
    await expect(page.getByText(/A moth flits out from under a pear leaf/)).toBeVisible();
});

test('the orchard grower remembers the bout winner and welcomes the hawk home',async({page},info)=>{
    test.slow();
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const habitat=HABITATS.lanternwood, area=journeyArea(habitat.area)!;
    const grower=area.sites.find(site=>site.id===habitat.resident)!;
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const progress=createFirstPactProgress(), winner=party[2];
    const j={...newJourney(),scene:null,party,position:{area:area.id,x:grower.tile[0],y:grower.tile[1]},
        cleared:['lanternwood-habitat'],wildlife:{'lanternwood-road':party[0],[area.id]:party[1]},
        habitatFriends:{lanternwood:{key:winner,name:'Brine Cormorant'}}};
    progress.journey=j;
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyOptions(save.character,j)}));
    await page.goto('/');
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByText(/Wildlife journal · 2\/12/).click();
    const record=page.locator('.journey-field-note').filter({hasText:'Orchard Hawk'});
    await expect(record).toContainText('Brine Cormorant won the first friendly bout.');
    await expect(record).toContainText(journeyOptions(save.character,j).find(o=>o.key==='loan:habitat-lanternwood')!.battleStyle+' · Journey Lv 1');
    await record.getByRole('button',{name:'Mark the bowls at Wickbridge healer house'}).click();
    const destination=page.getByRole('region',{name:'Atlas mark'});
    await expect(destination).toContainText('Change companions');
    await expect(destination).toContainText('Wickbridge healer house');
    await destination.getByText('Directions from Moth Orchard').click();
    await expect(destination.getByRole('list',{name:'Open crossings'})).toContainText('Return to Lamp Walk');
    await destination.screenshot({path:info.outputPath('route-to-the-bowls.png')});
    await record.getByRole('button',{name:'Remove bowls mark'}).click();
    await record.locator('summary').click();
    await expect(record).toContainText('Within reach.');
    await readPainting(record.locator('img'));
    await record.screenshot({path:info.outputPath('orchard-journal.png')});
    await page.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:/Interact E/}).click();
    // One question is left to ask, and asking it brings the hawk straight in.
    await answer(page,'Watch the Orchard Hawk');
    await expect(page.getByRole('dialog')).toContainText(habitat.returningPartner);
    await expect(page.locator('.journey-home-visit img')).toHaveAttribute('src','/scenes/first-pact/habitats/lanternwood.webp');
    j.party=['loan:habitat-lanternwood',...party.slice(1)];
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact E/}).click();
    await answer(page,'Watch the Orchard Hawk');
    await expect(page.getByRole('dialog')).toContainText(habitat.returningPartner);
    await readPainting(page.locator('.journey-home-visit img'));
    await page.getByRole('dialog').screenshot({path:info.outputPath('orchard-homecoming.png')});
});

test('six habitat residents show the companion visiting their own workplace',async({page})=>{
    const save=uiAuditSave(), progress=createFirstPactProgress();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:journeyOptions(save.character,progress.journey)}));
    for(const [district,habitat] of Object.entries(HABITATS)){
        const area=journeyArea(habitat.area)!, resident=area.sites.find(s=>s.id===habitat.resident)!;
        const [x,y]=resident.tile;
        progress.journey={...newJourney(),scene:null,party:['loan:habitat-'+district,...JOURNEY_LOANS.slice(1).map(id=>'loan:'+id)],
            cleared:[district+'-habitat'],position:{area:area.id,x,y}};
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:/Interact E/}).click();
        await answer(page,'Watch the '+habitat.partner);
        const memory=page.locator('.journey-home-visit');
        await expect(memory).toContainText(habitat.returningPartner);
        const art=memory.locator('img');
        await expect(art).toHaveAttribute('src','/scenes/first-pact/habitats/'+district+'.webp');
        await readPainting(art);
        await expect(art).toHaveJSProperty('naturalWidth',623);
    }
});

test('a full owned party can visit with the bout winner and choose the recruit at the bowls',async({page},info)=>{
    const save=uiAuditSave(), progress=createFirstPactProgress();
    const pets=[0,1,2,3,4,5].map(i=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'visit-'+i}));
    pets[2].nickname='Pip';
    save.character={...save.character,level:50,pets};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const party=pets.map(p=>'owned:'+p.id), habitat=HABITATS.embervault;
    const area=journeyArea(habitat.area)!, resident=area.sites.find(s=>s.id===habitat.resident)!;
    const [x,y]=resident.tile;
    progress.journey={...newJourney(),scene:null,party,cleared:['embervault-habitat'],wildlife:{[area.id]:party[1]},
        position:{area:area.id,x,y},habitatFriends:{embervault:{key:party[2],name:'Pip'}}};
    const choices=journeyOptions(save.character,progress.journey);
    expect(choices.filter(p=>p.owned && !p.disabled)).toHaveLength(6);
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices}));
    await page.goto('/');
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByText(/Wildlife journal · 1\/12/).click();
    await expect(page.getByRole('button',{name:/Mark the bowls/})).toBeVisible();
    await page.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:/Interact E/}).click();
    // The trail and the visit are both worth asking about, so one answer opens them together.
    await answer(page,'Ask something else');
    await expect(page.getByRole('dialog')).toContainText('turns over a roof tile for Pip');
    await page.getByRole('button',{name:'Watch the Kiln Fox'}).click();
    await expect(page.getByRole('dialog')).toContainText(habitat.returningPartner);
    const painting=page.locator('.journey-home-visit img');
    await expect(painting).toHaveAttribute('src','/scenes/first-pact/habitats/embervault.webp');
    await readPainting(painting);
    progress.journey.position={area:'embervault-rest',x:5,y:5};
    await page.reload();await page.getByRole('button',{name:/Interact E/}).click();
    const invitation=page.getByRole('group',{name:'Kiln Fox at the bowls'});
    // All six places are taken, so any of the six can make room.
    await expect(invitation.getByRole('button')).toHaveCount(6);
    await invitation.screenshot({path:info.outputPath('kiln-fox-at-the-bowls.png')});
    await page.locator('.journey-roster-picker summary').click();
    const picker=page.getByRole('group',{name:'Available companions'});
    await picker.getByRole('button',{name:/Pip/}).click();
    await picker.getByRole('button',{name:/Kiln Fox/}).click();
    await expect(page.getByRole('list',{name:'Your formation'})).toContainText('Kiln Fox');
    await expect(page.getByRole('button',{name:'Confirm companions'})).toBeEnabled();
});

test('a newly recruited Orchard Hawk can travel from the field or wait for the bowls',async({page},info)=>{
    const save=uiAuditSave(),progress=createFirstPactProgress(),habitat=HABITATS.lanternwood;
    const pets=[0,1,2,3].map(i=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'field-seat-'+i}));
    pets[2].nickname='Pip';
    save.character={...save.character,level:50,pets};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const party=pets.map(p=>'owned:'+p.id), [x,y]=habitat.approach;
    const sessionId='orchard-first',hawk='loan:habitat-lanternwood';
    const victory=recordJourneyResult({...newJourney(),scene:null,party,members:party.map(key=>({key,level:18})),
        cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b','floodbell-keeper'],
        position:{area:habitat.area,x,y},fight:{sessionId,encounter:'lanternwood-habitat',party:[party[0]]}},sessionId,true);
    progress.journey=victory;
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-ack-result'){
            expect(body.sessionId).toBe(sessionId);
            const order=body.addPartner===true?[...j.party,hawk]:body.restingKey?j.party.map(k=>k===body.restingKey?hawk:k):undefined;
            const next=order?chooseJourneyParty(j,order,journeyOptions(save.character,j)):j;
            progress.journey={...next,lastResult:null,revision:j.revision+1};
        }
        return json(route,{ok:true,progress,journeyChoices:journeyOptions(save.character,progress.journey)});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const result=page.getByRole('dialog',{name:'Battle result'});
    // A party of four has two open places, so the hawk is offered the next one.
    await expect(result.getByRole('button',{name:'Add the Orchard Hawk to Reserve 3'})).toBeVisible();
    await result.getByRole('button',{name:'Meet at the bowls later',exact:true}).click();
    expect(progress.journey.party).toEqual(party);
    progress.journey={...victory,party:party.slice(0,2)};
    await page.reload({waitUntil:'domcontentloaded'});
    await result.getByRole('button',{name:'Add the Orchard Hawk to Reserve 1'}).click();
    await expect(result).toHaveCount(0);
    await expect(page.getByRole('status').filter({hasText:'Orchard Hawk joined you in Reserve 1.'})).toBeVisible();
    expect(progress.journey.party).toEqual([party[0],party[1],hawk]);
    progress.journey=victory;
    await page.reload({waitUntil:'domcontentloaded'});
    await result.getByText('Travel with the Orchard Hawk',{exact:true}).click();
    const bring=result.getByRole('button',{name:'Bring the Orchard Hawk'});
    await expect(bring).toBeDisabled();
    await result.getByLabel('Who will rest at the bowls?').selectOption(party[2]);
    expect(progress.journey.party).toEqual(party);
    await result.screenshot({path:info.outputPath('choose-orchard-hawk.png')});
    await bring.click();
    await expect(result).toHaveCount(0);
    await expect(page.getByRole('status').filter({hasText:'Orchard Hawk joined you in Reserve 1. Pip is resting at the bowls.'})).toBeVisible();
    expect(progress.journey.party).toEqual([party[0],party[1],hawk,party[3]]);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Your companions'}).click();
    await page.getByRole('group',{name:'Traveling companions'}).getByRole('button',{name:'Orchard Hawk'}).click();
    await expect(page.getByRole('region',{name:'Orchard Hawk'})).toContainText('Journey Lv 1');
    // Otta is still waiting on Lamp Walk. Tovin is already open for practice across the ferry.
    await page.getByRole('button',{name:'Find Tovin on Slipway Road'}).click();
    const atlas=page.getByRole('dialog',{name:'Atlas',exact:true});
    await expect(atlas.getByRole('figure')).toContainText('Marked · Tovin');
    await atlas.getByText('Directions from Moth Orchard').click();
    await expect(atlas.getByRole('list',{name:'Open crossings'})).toContainText('Return to Lamp Walk');
    await atlas.screenshot({path:info.outputPath('orchard-to-practice.png')});
});

test('the Orchard Hawk can take a borrowed place at the Wickbridge bowls',async({page})=>{
    const save=uiAuditSave(), progress=createFirstPactProgress();
    const pets=[0,1,2].map(i=>createOwnedPet('standard-'+i,{origin:'wild',instanceId:'bowls-'+i})),[pet]=pets;
    pet.nickname='Bean';
    save.character={...save.character,level:50,pets};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const original=['owned:'+pet.id,...JOURNEY_LOANS.slice(0,3).map(id=>'loan:'+id),...pets.slice(1).map(p=>'owned:'+p.id)], hawk='loan:habitat-lanternwood';
    const j=progress.journey={...newJourney(),scene:null,party:original,cleared:['lanternwood-habitat'],
        position:{area:'lanternwood-rest',x:5,y:5},members:[{key:hawk,level:12}]};
    const expected=[...original];expected[2]=hawk;
    await page.route('**/api/first-pact/state',r=>{
        const body=r.request().postDataJSON();
        if(body.action==='journey-party'){
            expect(body.site).toBe('bowls');
            expect(body.party).toEqual(expected);
            j.party=body.party;
        }
        return json(r,{ok:true,progress,journeyChoices:journeyOptions(save.character,j)});
    });
    await page.goto('/');
    const interact=page.getByRole('button',{name:/Interact E/}), offer=page.getByRole('group',{name:'Orchard Hawk at the bowls'});
    const swap=offer.getByRole('button',{name:/Take Silver Owl’s place/});
    await interact.click();
    await expect(offer).toContainText('Journey Lv 12');
    await expect(offer.getByRole('button')).toHaveCount(6);
    await expect(offer.getByRole('button',{name:/Take Bean/})).toBeEnabled();
    await swap.click();
    await expect(offer).toContainText('Ready in Reserve 1');
    await page.getByRole('button',{name:'Back to the road'}).click();
    await interact.click();
    await expect(swap).toBeVisible();
    expect(j.party).toEqual(original);
    await swap.click();
    await page.getByRole('button',{name:'Confirm companions'}).click();
    await expect.poll(()=>j.party).toEqual(expected);
    await page.reload();
    await interact.click();
    await expect(offer).toHaveCount(0);
    await expect(page.getByRole('list',{name:'Your formation'}).getByRole('listitem').nth(2)).toContainText('Orchard Hawk');
});

for(const {id,firstKey} of [{id:'moth-orchard'},{id:'tile-yard'},{id:'tile-yard',firstKey:true}])test(
    firstKey?'the first keyboard step crosses the kiln sill as soon as the tiles are lowered'
        :id+' remembers who opened the service lane after crossing and reload',async({page,isMobile,browserName})=>{
    test.skip(firstKey&&(browserName!=='webkit'||isMobile),'desktop WebKit keyboard timing');
    // The round trip includes a cold reload inside the kitchen or yard.
    test.slow(browserName==='firefox'||browserName==='webkit');
    const save=uiAuditSave(),area=journeyArea(id)!,gate=area.sites.find(s=>s.workSide)!;
    save.character={...save.character,level:50};
    await observeJourneyPaint(page);
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>{
        localStorage.setItem('lastScreen.v1','firstPact');
    });
    const progress=createFirstPactProgress(), party=JOURNEY_LOANS.map(k=>'loan:'+k);
    const far=journeyArea(gate.target!.area)!, back=far.sites.find(s=>s.passage===gate.passage)!;
    const start=id==='tile-yard'?gate.approach!:gate.tile;
    progress.journey={...newJourney(),scene:null,party,scenes:[id,far.id],cleared:[JOURNEY_ROADS[area.district].id+'-keeper'],
        position:{area:id,x:start[0],y:start[1]}};
    const choices=journeyOptions(save.character,progress.journey),helper=choices.find(c=>c.key===party[2])!;
    let returned=false;
    await page.route('**/api/first-pact/state',route=>{
        const body=route.request().postDataJSON(),j=progress.journey!;
        if(body.action==='journey-open-passage'){
            expect(body.site).toBe(gate.id);
            expect(body.helper).toBe(helper.key);
            progress.journey={...j,revision:j.revision+1,passages:{[gate.passage!]:{key:helper.key,name:helper.name}}};
        }else if(body.action==='journey-walk'){
            if(!returned){
                expect(id).toBe('moth-orchard');
                expect(body.tiles).toEqual([gate.approach]);
            }
            const [x,y]=body.tiles.at(-1);
            progress.journey={...j,revision:j.revision+1,position:{area:id,x,y}};
        }else if(body.action==='journey-interact'){
            const exit=j.position.area===id?gate:back;
            expect(body.site).toBe(exit.id);
            progress.journey={...j,revision:j.revision+1,position:{...exit.target!}};
            returned=exit===back;
        }
        return json(route,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const interact=page.getByRole('button',{name:/Interact E/});
    if(id==='moth-orchard')await expect(page.locator('.journey-field > canvas')).toHaveAttribute('data-pear-gate','shut');
    await interact.click();
    if(firstKey)await page.evaluate(()=>{
        // Deliver one key at the first DOM commit in which the road is usable.
        const observer=new MutationObserver(()=>{
            const message=document.querySelector('.journey-field-reply')?.textContent;
            if(!message||!document.querySelector('.journey-talk:enabled')||document.querySelector('dialog[open]'))return;
            observer.disconnect();
            document.documentElement.dataset.kilnReply=message;
            const target=document.activeElement??document.body;
            for(const type of ['keydown','keyup'])target.dispatchEvent(new KeyboardEvent(type,{key:'ArrowUp',bubbles:true,cancelable:true}));
        });
        observer.observe(document.body,{childList:true,subtree:true,attributes:true});
    });
    await answer(page,'Ask a companion to help');
    await page.getByRole('button',{name:helper.name,exact:true}).click();
    if(firstKey)await expect(page.locator('html')).toHaveAttribute('data-kiln-reply',helper.name+' holds the brake. You lower the tiles onto their blocks.');
    else{
        await expect(page.locator('.journey-field-reply')).toContainText(helper.name);
        if(id==='moth-orchard')await expect(page.locator('.journey-field > canvas')).toHaveAttribute('data-pear-gate','open');
        const up=page.getByRole('button',{name:'Walk up',exact:true});
        if(await up.isVisible())await up.click();
        else await page.keyboard.press('ArrowUp');
    }
    await expect(page.getByRole('heading',{name:far.name,exact:true})).toBeVisible();
    await page.reload({waitUntil:'domcontentloaded'});
    await interact.click();
    await expect(page.getByRole('heading',{name:area.name,exact:true})).toBeVisible();
    const field=page.locator('.journey-field > canvas');
    if(id==='moth-orchard')await expect(field).toHaveAttribute('data-pear-gate','open');
    const {x,y}=back.target!,goal={area:id,x:x+2,y:y-1};
    const position=await screenTile(page,id,[goal.x,goal.y]);
    if(isMobile)await field.tap({position});else await field.click({position});
    await expect.poll(()=>progress.journey?.position).toEqual(goal);
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    await page.getByText('Paths your companions opened',{exact:true}).click();
    await expect(page.getByRole('dialog')).toContainText(helper.name+' '+(id==='moth-orchard'?'held the loop':'helped lower'));
});

test('turning at the Two Wells counter selects the bowls or the healer without taking a step',async({page,isMobile},info)=>{
    const save=uiAuditSave(),progress=createFirstPactProgress(),choices=journeyLoanChoices();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    progress.journey={...newJourney(),scene:null,position:{area:'reedglass-rest',x:4,y:4},
        party:choices.map(o=>o.key),cleared:['floodbell-keeper','lanternwood-keeper']};
    let walks=0;
    await page.route('**/api/first-pact/state',r=>{
        if(r.request().postDataJSON().action==='journey-walk')walks++;
        return json(r,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const field=page.locator('.journey-field > canvas');
    const interact=page.getByRole('button',{name:/Interact E/});
    await expect(interact).toContainText('Ira');
    if(isMobile)await page.getByRole('button',{name:'Walk right',exact:true}).tap();
    else await field.press('ArrowRight');
    await expect(interact).toContainText('Change companions');
    if(isMobile)await interact.tap();else await field.press('e');
    await expect(page.getByRole('heading',{name:'Choose your companions'})).toBeVisible();
    await page.getByRole('button',{name:'Back to the road'}).click();
    if(isMobile)await page.getByRole('button',{name:'Walk left',exact:true}).tap();
    else await field.press('ArrowLeft');
    await expect(interact).toContainText('Ira');
    await page.screenshot({path:info.outputPath('ira-at-the-counter.png')});
    if(isMobile)await interact.tap();else await field.press('e');
    await hearOut(page);
    await expect(talkChoices(page).first()).toHaveText('Rest here');
    expect(walks).toBe(0);
});

test('watching the roaming orchard hawk opens a single-companion bout from the trail', async ({page},info) => {
    // This covers two visits to the trail and a cold entry into the 3D arena.
    test.slow();
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const area=journeyArea('moth-orchard')!, site=area.sites.find(s=>s.kind==='animal')!;
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const progress=createFirstPactProgress();
    const j={...newJourney(),scene:null,cleared:['floodbell-keeper'],party,members:party.map(key=>({key,level:18})),
        position:{area:area.id,x:site.approach![0],y:site.approach![1]}};
    progress.journey=j;
    const choices=journeyOptions(save.character,j);
    const observer=choices.find(o=>o.key===party[3])!;
    await page.route('**/api/first-pact/state',r=>{
        const body=r.request().postDataJSON();
        if(body.action==='journey-interact'){
            expect(body.site).toBe(site.id);
            expect(body.companion).toBe(observer.key);
            progress.journey={...j,wildlife:{[area.id]:body.companion}};
        }
        return json(r,{ok:true,progress,journeyChoices:choices});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const interact=page.getByRole('button',{name:/Interact E/});
    await expect(interact).toContainText(site.name);
    await interact.click();
    await answer(page,'Bring another companion');
    await page.getByText('Bring another companion',{exact:true}).click();
    await page.getByRole('button',{name:'Watch with '+observer.name}).click();
    const bout=page.getByRole('button',{name:'Try a friendly bout'});
    await expect(page.getByRole('dialog')).toContainText('hawk');
    await expect(page.getByRole('dialog')).toContainText('recruit the Orchard Hawk');
    await bout.click();
    const sheet=page.getByRole('dialog');
    await expect(sheet.getByRole('button',{name:new RegExp(observer.name)})).toHaveAttribute('aria-pressed','true');
    await expect(sheet).toContainText('drops a pear stem in front of '+observer.name);
    await expect(sheet).toContainText('Opponent Lv '+journeyEncounter('lanternwood-habitat')!.level);
    await sheet.screenshot({path:info.outputPath('orchard-hawk-bout.png'),animations:'disabled'});
    const selected=choices.find(o=>o.key===party[2])!;
    const member=sheet.getByRole('button',{name:new RegExp(selected.name)});
    await expect(member).toContainText(selected.battleStyle!);
    await member.click();
    await expect(member).toHaveAttribute('aria-pressed','true');
    await expect(sheet).not.toContainText('in front of '+observer.name);
    await expect(page.getByRole('status').filter({hasText:selected.name+' on a win · Lv 19'})).toBeVisible();
    await page.route('**/api/pet/showdown',async r=>{
        const body=r.request().postDataJSON();
        expect(body.encounterId).toBe('lanternwood-habitat');
        expect(body.site).toBe(site.id);
        expect(body.petIds[0]).toBe(selected.key);
        const team=journeyTeam(j,body.petIds,save.character);
        const session=createJourneyShowdown(journeyEncounter(body.encounterId)!,team,String(save.character.name),'orchardqa',103);
        expect(session.enemy[0].level).toBe(journeyEncounter(body.encounterId)!.level);
        await json(r,{ok:true,state:{...showdownStateView(session),journeyEncounterId:session.journeyEncounterId}});
    });
    await page.getByRole('button',{name:'Begin bout'}).click();
    await expect(page.getByLabel(/your team against Orchard Hawk/)).toBeVisible({timeout:45000});
});

test('the orchard hawk remembers its first opponent on a return visit',async({page})=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const party=JOURNEY_LOANS.map(id=>'loan:'+id), observer=party[3], winner=party[1];
    const habitat=HABITATS.lanternwood, [x,y]=habitat.approach;
    const progress=createFirstPactProgress();
    const journey=progress.journey={...newJourney(),scene:null,cleared:['floodbell-keeper','lanternwood-habitat'],
        position:{area:habitat.area,x,y},party,members:party.map(key=>({key,level:18})),
        wildlife:{[habitat.area]:observer},habitatFriends:{lanternwood:{key:winner,name:'Silver Owl'}}};
    const choices=journeyOptions(save.character,journey);
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices}));
    for(const [remembered,seen,expected] of [[winner,observer,winner],['owned:away',observer,observer],['owned:away','owned:away',party[0]]]){
        journey.habitatFriends.lanternwood.key=remembered;
        journey.wildlife[habitat.area]=seen;
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:/Interact E/}).click();
        await answer(page,'Spar again');
        const name=choices.find(c=>c.key===expected)!.name,sheet=page.getByRole('dialog');
        await expect(sheet.getByRole('button',{name:new RegExp(name)})).toHaveAttribute('aria-pressed','true');
        await expect(sheet).toContainText(seen===observer?'drops a pear stem in front of '+name:habitat.invitation);
    }
});

test('the two recruited Snow Rabbits take turns hosting a practice bout at home',async({page},info)=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress();
    const choices=()=>journeyOptions(save.character,progress.journey);
    await page.route('**/api/first-pact/state',r=>json(r,{ok:true,progress,journeyChoices:choices()}));
    const [lead,reserve]=JOURNEY_LOANS.map(id=>'loan:'+id);
    for(const district of ['floodbell','skyweir']){
        const habitat=HABITATS[district],host='loan:habitat-'+district,guest=habitat.visitingPartner!.key;
        const [x,y]=habitat.approach;
        const party=[host,lead,guest,reserve];
        const j=progress.journey={...newJourney(),scene:null,position:{area:habitat.area,x,y},party,
            members:party.map(key=>({key,level:key===host?37:29})),
            cleared:[...JOURNEY_ROADS.map(road=>road.id+'-keeper'),'floodbell-habitat','skyweir-habitat'],
            wildlife:{[habitat.area]:lead},habitatFriends:{[district]:{key:lead,name:'Young Direwolf'}}};
        await page.goto('/',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Journal',exact:true}).click();
        await page.getByText(/Wildlife journal ·/).click();
        await expect(page.getByRole('dialog')).toContainText('Take both rabbits to the Ropewalk or Signal Notch');
        await page.getByRole('button',{name:'Back to the road'}).click();
        await page.getByRole('button',{name:/Interact E/}).click();
        await answer(page,'Practice with '+habitat.partner);
        const sheet=page.getByRole('dialog'),picker=sheet.getByRole('group',{name:'Choose a sparring partner'});
        await expect(sheet).toContainText('Opponent Lv 37');
        await expect(sheet).toContainText(habitat.homePractice);
        await expect(picker.getByRole('button')).toHaveCount(3);
        await expect(picker.getByRole('button',{name:new RegExp(habitat.partner)})).toHaveCount(0);
        const guestName=choices().find(c=>c.key===guest)!.name;
        await picker.getByRole('button',{name:new RegExp(guestName)}).click();
        await expect(sheet).toContainText(habitat.visitingPartner!.greeting);
        await sheet.screenshot({path:info.outputPath(district+'-rabbits.png'),animations:'disabled'});
        await page.route('**/api/pet/showdown',async r=>{
            const body=r.request().postDataJSON();
            expect(body.petIds[0]).toBe(guest);
            const encounter=journeyEncounter(body.encounterId)!;
            const match=createJourneyShowdown(encounter,journeyTeam(j,body.petIds,save.character),String(save.character.name),'rabbitpractice',103);
            expect(match.player.map(p=>p.name)).toEqual([guestName]);
            expect(match.enemy.map(p=>[p.name,p.level])).toEqual([[habitat.partner,37]]);
            await json(r,{ok:true,state:{...showdownStateView(match),journeyEncounterId:match.journeyEncounterId}});
        });
        await sheet.getByRole('button',{name:'Begin bout'}).click();
        await expect(page.getByLabel(new RegExp('your team against '+habitat.partner))).toBeVisible({timeout:45000});
        await page.unroute('**/api/pet/showdown');
    }
});

test("a completed crossing repairs its authoritative grant on reload and applies the returned character", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and phone certify First Pact completion recovery");
    const save = uiAuditSave();
    const currentPets = [
        pet(PACT_IDS[0], "Before the repair", "Rook", "defender"),
        {...pet(PACT_IDS[1], "Mosswing Owl", "Moss", "tracker"),level:100},
        pet(PACT_IDS[2], "Gale Lynx", "Kite", "assassin"),
        pet(PACT_IDS[3], "Cedar Tortoise", "Bramble", "sage"),
    ];
    save.character = { ...save.character, level: 100, activePetId: PACT_IDS[0], pets: currentPets };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "firstPact"));
    const progress = {
        ...completedReturnProgress(),
        mainStep: "complete" as const,
        journey:{...newJourney(),scene:null,closed:true,party:PACT_IDS.map(id=>'owned:'+id),finalProof:'final-repair',
            finalists:['owned:'+PACT_IDS[0],'owned:'+PACT_IDS[1],'loan:rare-10','owned:away'],
            finalistNames:{['owned:'+PACT_IDS[0]]:'Rook',['owned:'+PACT_IDS[1]]:'Moss','loan:rare-10':'Silver Owl','owned:away':'Bramble'}},
        flags: [...completedReturnProgress().flags, "first-pact-complete"],
        mainQuest: { ...completedReturnProgress().mainQuest, completedAt: 1_700_000_100_000 },
    };
    const repairedCharacter = {
        ...save.character,
        pets: [
            { ...currentPets[0], level:80 },
            { ...currentPets[1],level:100 },...currentPets.slice(2),
        ],
        firstPactJourneyTraining:{proof:'final-repair',owed:['away'],receipts:[
            {petId:PACT_IDS[0],from:70,to:80,points:30,statGains:{hp:34,attack:5,defense:3,speed:2}},
            {petId:PACT_IDS[1],from:100,to:100,points:0},
        ]},
        auraStones: Number(save.character.auraStones ?? 0) + 15,
        serverTitles: ["Pactbound", "Road Unclosed"],
    };
    let stateReads = 0;
    await page.route("**/api/first-pact/state", async (route) => {
        const body = route.request().postDataJSON() as { action?: string };
        if (body.action !== "journey-state") return json(route, { ok: true, progress });
        stateReads += 1;
        if (stateReads === 1) {
            return json(route, {
                error: "The crossing is preserved, but its reward could not be recorded. Try again.",
                progress,
            }, 503);
        }
        return json(route, { ok: true, progress, character: repairedCharacter, _saveVersion: 991 });
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/reward could not be recorded/)).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const journal=page.getByRole('dialog',{name:'Journal'});
    await expect(journal).toContainText('Rook · Real-world Lv 80');
    await expect(journal).toContainText('Moss · Real-world Lv 100');
    await journal.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:'Tower',exact:true}).click();
    const training=page.getByRole('region',{name:'Real-world training'});
    await expect(training.getByRole('listitem')).toHaveCount(4);
    await expect(training.getByRole('listitem').filter({hasText:'Rook'})).toContainText('Real-world Lv 70 → 80 · +30 Growth Points');
    await expect(training).toContainText('HP +34 · Attack +5 · Defense +3 · Speed +2');
    await expect(training.getByRole('listitem').filter({hasText:'Moss'})).toContainText('At cap');
    await expect(training.getByRole('listitem').filter({hasText:'Silver Owl'})).toContainText('Returned to the stable');
    await expect(training.getByRole('listitem').filter({hasText:'Bramble'})).toContainText('Bring this companion back from Sanctuary');
    await page.screenshot({path:testInfo.outputPath('homecoming-training.png')});
    expect(stateReads).toBe(2);
});

test('the registrar launches only the rental order confirmed for the active Exhibition', async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, level: 100 };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'firstPact'));
    const progress = createFirstPactProgress();
    const home = newJourney();
    progress.mainStep = 'complete';
    progress.journey = { ...home, revision: 2, veteran: true, veteranEntryChosen: true, scene: null,
        lobbyReturn: { position: home.position, scene: home.scene }, position: { area: 'tournament-lobby', x: 6, y: 4 } };
    const team = Array.from({ length: 4 }, (_, i) => ({ id: 'rental-' + i, name: 'Companion ' + (i + 1) }));
    const exhibition = { runId: 'stable-entry', status: 'active', round: 0, length: FIRST_PACT_EXHIBITION_ROUNDS.length,
        pool: [], team, offered: null, nextRoundId: FIRST_PACT_EXHIBITION_ROUNDS[0].id };
    const result = { ok: true, progress, exhibition, journeyChoices: journeyOptions(save.character, progress.journey) };
    let refused = true;
    const orders: Array<Record<string, unknown>> = [];
    const starts: Array<Record<string, unknown>> = [];
    await page.route('**/api/first-pact/state', route => {
        const request = route.request().postDataJSON();
        if (request.action === 'journey-interact' && refused) {
            refused = false;
            return json(route, { error: 'The registrar is unavailable.' }, 409);
        }
        if (request.action === 'exhibition-order') {
            orders.push(request);
            if (orders.length === 1) return json(route, { ...result, exhibition: { ...exhibition, team: [...team].reverse() } });
            if (orders.length === 2) return json(route, { ...result, progress: { ...progress, journey: { ...progress.journey, revision: 1 } } });
        }
        return json(route, result);
    });
    await page.route('**/api/pet/showdown', route => {
        const body = route.request().postDataJSON();
        if (body.action === 'first-pact') starts.push(body);
        return json(route, { error: 'No active match.' }, 409);
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const interact = page.getByRole('button', { name: /Interact E/ });
    await interact.click();
    await expect(page.locator('.journey-error').first()).toContainText('registrar is unavailable');
    await expect(page.getByRole('heading', { name: 'Tournament registrar' })).toHaveCount(0);
    await interact.click();
    await page.getByRole('button', { name: 'Stable Exhibition' }).click();
    const begin = page.getByRole('button', { name: 'Begin round' });
    await begin.click();
    await expect(page.locator('.journey-error').first()).toContainText('Check your rental order');
    expect(starts).toHaveLength(0);
    await expect(begin).toBeEnabled();
    await begin.click();
    await expect(page.locator('.journey-error').first()).toContainText('journey changed');
    expect(starts).toHaveLength(0);
    await begin.click();
    await expect.poll(() => starts.length).toBe(1);
    expect(orders).toHaveLength(3);
    for (const order of orders) expect(order).toMatchObject({ runId: exhibition.runId, petIds: team.map(p => p.id) });
    expect(starts[0]).toMatchObject({ runId: exhibition.runId, encounterId: exhibition.nextRoundId, rentalOrder: team.map(p => p.id) });
});

test('road challenges keep the current invitation through a failed reply and ignore damaged travelers', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Desktop and phone controls');
    const save = uiAuditSave();
    save.character = { ...save.character, level: 100 };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'firstPact'));
    const progress = createFirstPactProgress();
    const choices = journeyLoanChoices();
    const party = choices.map(row => row.key);
    const onRoad = { ...newJourney(), scene: null, party, members: party.map(key => ({ key, level: 5 })) };
    // The road is drawn again from time to time, so stand on any open ground nobody watches.
    progress.journey = { ...onRoad, position: findGround(onRoad, 'floodbell-road', () => true) };
    const offered = { from: 'maplecarrier', expires: Date.now() + 120_000 };
    let declined = false;
    const answers: Array<Record<string, unknown>> = [];
    await page.route('**/api/first-pact/state', route => {
        const body = route.request().postDataJSON();
        if (body.action === 'journey-answer') {
            answers.push(body);
            if (answers.length === 1) return json(route, { error: 'The bridge did not answer.' }, 503);
            declined = true;
        }
        if (body.action === 'journey-heartbeat') return json(route, { invitation: declined ? null : offered,
            sparRoom: null, roster: { area: 'floodbell-road', travelers: [null] } });
        return json(route, { ok: true, progress, journeyChoices: choices, ...(declined ? { invitation: null } : {}) });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const challenge = page.getByRole('dialog', { name: 'Companion challenge' });
    const decline = challenge.getByRole('button', { name: 'Decline' });
    await expect(decline).toBeEnabled();
    await decline.click();
    await expect(challenge.getByRole('alert')).toContainText('The bridge did not answer');
    await decline.click();
    await expect(challenge).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Interact E/ })).toBeVisible();
    expect(answers).toHaveLength(2);
    for (const answer of answers) expect(answer).toMatchObject({ ...offered, accept: false });
});
