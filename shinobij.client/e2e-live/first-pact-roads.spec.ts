import {expect,type APIRequestContext,type BrowserContext,type Page,type TestInfo} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {test} from './helpers/reconnecting-request';
import {prepareAtTower} from './helpers/first-pact-traveler';
import {observeFerryWalk} from './helpers/ferry-observation';
import {journeyArea,journeyWalkMask,traceJourneyTrail,type Tile} from '../../shared/first-pact-journey-world';
import {journeyPath} from '../../shared/first-pact-path';
import type {JourneyChoice,JourneyProgress} from '../../shared/first-pact-journey';

async function recordEntryCosts(page: Page, info: TestInfo, phase: string, startMark = phase) {
    const measurement = await page.evaluate(mark => {
        const start = performance.getEntriesByName(mark, 'mark').at(-1)!.startTime;
        const files = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
            .filter(entry => entry.startTime >= start && /\.(?:js|css|json|wasm|glb|bin|ktx2|webp|png|jpe?g|avif|gif|svg|ico|woff2?|ttf|ogg|mp3|wav)$/i.test(new URL(entry.name).pathname));
        return {
            elapsedMs: Math.round(performance.now() - start),
            viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
            completedStaticRequests: files.length,
            encodedBodyBytes: files.reduce((sum, file) => sum + file.encodedBodySize, 0),
            transferBytes: files.reduce((sum, file) => sum + file.transferSize, 0),
            files: files.map(file => ({path: new URL(file.name).pathname, bytes: file.encodedBodySize})),
        };
    }, startMark);
    const path = info.outputPath(phase + '.json');
    await writeFile(path, JSON.stringify(measurement, null, 2));
    await info.attach(phase, {path, contentType:'application/json'});
}

// The field renderer sets its DPR transform once per painted frame. Observe that
// canvas alone, including the retained offscreen painting it actually blits.
async function observeRoadPaints(page: Page) {
    return page.locator('.journey-field > canvas').evaluateHandle(element => {
        const canvas = element as HTMLCanvasElement;
        const context = canvas.getContext('2d')!;
        const transform = context.setTransform, draw = context.drawImage;
        const plates = new Set<HTMLCanvasElement | OffscreenCanvas>();
        const result = {inputAt:0, arrived:false, paintedFrames:0, elapsedMs:0, maxPaintGapMs:0,
            worstGapAtMs:0, peakCanvasBytes:0, peakFieldBytes:0, offscreenPlates:0,
            viewport:[innerWidth,innerHeight], dpr:devicePixelRatio};
        const begin = () => { if (!result.inputAt) result.inputAt = performance.now(); };
        window.addEventListener('keydown',begin,true);
        window.addEventListener('pointerdown',begin,true);
        let previous = 0, plateBytes = 0;
        const sampleBytes = () => {
            const field = canvas.width * canvas.height * 4;
            result.peakFieldBytes = Math.max(result.peakFieldBytes,field);
            result.peakCanvasBytes = Math.max(result.peakCanvasBytes,field + plateBytes);
        };
        context.drawImage = new Proxy(draw,{apply(target,receiver,args) {
            const source = args[0];
            if (result.inputAt && !result.arrived &&
                (source instanceof HTMLCanvasElement || (typeof OffscreenCanvas !== 'undefined' && source instanceof OffscreenCanvas)) &&
                source !== canvas && !plates.has(source)) {
                plates.add(source);
                plateBytes += source.width * source.height * 4;
                result.offscreenPlates = plates.size;
                sampleBytes();
            }
            return Reflect.apply(target,receiver,args);
        }});
        context.setTransform = new Proxy(transform,{apply(target,receiver,args) {
            if (result.inputAt && !result.arrived) {
                const now = performance.now();
                result.paintedFrames++;
                result.elapsedMs = now - result.inputAt;
                if (previous && now - previous > result.maxPaintGapMs) {
                    result.maxPaintGapMs = now - previous;
                    result.worstGapAtMs = result.elapsedMs;
                }
                previous = now;
                sampleBytes();
                result.arrived = canvas.getAttribute('aria-label')?.startsWith('Slipway Road.') === true;
            }
            return Reflect.apply(target,receiver,args);
        }});
        return {result, stop() {
            context.setTransform = transform;
            context.drawImage = draw;
            window.removeEventListener('keydown',begin,true);
            window.removeEventListener('pointerdown',begin,true);
            return result;
        }};
    });
}

async function enterFromTower(page:Page,request:APIRequestContext,context:BrowserContext,options?:Parameters<typeof prepareAtTower>[3]){
    const traveler=await prepareAtTower(page,request,context,options);
    await page.evaluate(() => { performance.setResourceTimingBufferSize(5000); performance.mark('tower-to-home'); });
    await page.getByRole('button',{name:/The First Pact/}).click();
    return traveler;
}

async function walkTiles(request:APIRequestContext,player:Pick<Awaited<ReturnType<typeof enterFromTower>>,'name'|'headers'>,progress:JourneyProgress,route:Tile[]){
    for(let start=0;start<route.length;start+=24){
        const tiles=route.slice(start,start+24);
        const wait=progress.travelCreditAt+tiles.length*140-Date.now();
        if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait+50));
        const step=await request.post('/api/first-pact/state',{headers:player.headers,data:{
            playerName:player.name,action:'journey-walk',revision:progress.revision,tiles}});
        expect(step.status(),await step.text()).toBe(200);
        progress=(await step.json()).progress.journey;
    }
    return progress;
}

async function reachSlipwayRoad(request:APIRequestContext,player:Awaited<ReturnType<typeof enterFromTower>>){
    await expect.poll(async()=>(await player.state())?.scene?.id).toBe('wake');
    let j:JourneyProgress=await player.state();
    async function act(action:string,extra:Record<string,unknown>={}){
        const response=await request.post('/api/first-pact/state',{headers:player.headers,data:{
            playerName:player.name,action:'journey-'+action,revision:j.revision,...extra}});
        expect(response.status(),await response.text()).toBe(200);
        const body=await response.json();
        j=body.progress.journey;
        return body;
    }
    async function walk(vertices:Tile[]){
        j=await walkTiles(request,player,j,traceJourneyTrail(vertices).slice(1));
    }
    await act('page',{scene:'wake',page:0,skip:true});
    await walk([[3,4],[6,4],[6,8]]);
    await act('interact',{site:'to-home-bank'});
    const bowls=await act('page',{scene:'doorstep',page:0,skip:true});
    await walk([[20,32],[24,32]]);
    const party=(bowls.journeyChoices as JourneyChoice[]).filter(c=>!c.disabled).slice(0,4).map(c=>c.key);
    await act('party',{site:'bowls',party});
    await walk([[24,32],[95,32]]);
    await act('interact',{site:'to-floodbell-road'});
}

type PaintedRoad = Window & { paintedJourneyPoses:Map<string,{x:number;y:number}> };

test('two travelers meet on one road, recover the same challenge, and return to their own tiles',async({page,context,browser,request,baseURL},info)=>{
    test.setTimeout(180_000);
    const second=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    try{
        const other=await second.newPage();
        await context.addInitScript(()=>{
            localStorage.setItem('worldAvatarMode.v1','2d');
            localStorage.setItem('petVisualQuality','high');
            performance.setResourceTimingBufferSize(5000);
            const original=CanvasRenderingContext2D.prototype.drawImage;
            const poses=new Map<string,{x:number;y:number}>();
            Object.assign(window,{paintedJourneyPoses:poses});
            CanvasRenderingContext2D.prototype.drawImage=function(image:CanvasImageSource,...coordinates:number[]){
                if(coordinates.length===4 && image instanceof HTMLImageElement && this.canvas.closest('.journey-field') && image.src.includes('/world-figures/v1/')){
                    const [left,top,width,height]=coordinates;
                    poses.set(new URL(image.src).pathname,{x:left+width/2,y:top+height*.32});
                }
                return Reflect.apply(original,this,[image,...coordinates]);
            };
        });
        const [left,right]=await Promise.all([enterFromTower(page,request,context,{owned:4}),enterFromTower(other,request,second,{starter:'starter-two',owned:4})]);
        await reachSlipwayRoad(request,left);
        await page.reload({waitUntil:'domcontentloaded'});
        await expect(page.getByRole('heading',{name:'Slipway Road',exact:true})).toBeVisible();
        await page.getByRole('button',{name:'Journal',exact:true}).click();
        await expect(page.getByRole('button',{name:right.name,exact:true})).toHaveCount(0);
        await reachSlipwayRoad(request,right);
        await other.reload({waitUntil:'domcontentloaded'});
        await expect(other.getByRole('heading',{name:'Slipway Road',exact:true})).toBeVisible();
        const challenger=page.getByRole('button',{name:right.name,exact:true});
        await expect(challenger).toBeVisible({timeout:30_000});
        await expect.poll(()=>page.evaluate(()=>[...(window as PaintedRoad).paintedJourneyPoses.keys()].filter(path=>path.includes('/starter-')).sort()))
            .toEqual(['/world-figures/v1/starter-one.webp','/world-figures/v1/starter-two.webp']);
        await page.getByRole('button',{name:'Back to the road'}).click();
        const field=page.locator('.journey-field canvas');
        const position=await page.evaluate(()=>(window as PaintedRoad).paintedJourneyPoses.get('/world-figures/v1/starter-two.webp')!);
        if(info.project.name==='chromium-mobile-live')await field.tap({position});
        else await field.click({position});
        await expect(page.getByRole('dialog',{name:'Traveler'}).getByRole('heading',{name:right.name})).toBeVisible();
        await page.getByRole('button',{name:'Challenge companions'}).click();
        await other.getByRole('button',{name:'Accept challenge'}).click({timeout:30_000});
        const joined=await right.state();
        expect(joined.spar.room).toEqual((await left.state()).spar.room);
        await Promise.all([page.reload({waitUntil:'domcontentloaded'}),other.reload({waitUntil:'domcontentloaded'})]);
        await expect(page.getByRole('button',{name:'Concede',exact:true})).toBeVisible({timeout:30_000});
        await expect(other.getByRole('button',{name:'Concede',exact:true})).toBeVisible({timeout:30_000});
        const formation=page.getByRole('region',{name:'Opening formation',exact:true});
        await expect(formation.getByRole('heading',{name:'Your companions'})).toBeVisible();
        const cards=formation.locator('.muster-card');
        await expect(cards).toHaveCount(4);
        await cards.nth(2).focus();
        await page.keyboard.press('Space');
        await expect(cards.nth(2)).toHaveAttribute('aria-pressed','true');
        await expect(formation.locator('.muster-card[aria-pressed="true"]')).toHaveCount(2);
        const viewport=page.viewportSize()!;
        expect(await formation.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        const lock=await formation.getByRole('button',{name:'Lock opening pair'}).boundingBox();
        expect(lock!.y).toBeGreaterThanOrEqual(0);
        expect(lock!.y+lock!.height).toBeLessThanOrEqual(viewport.height);
        await page.emulateMedia({reducedMotion:'no-preference'});
        await page.screenshot({path:info.outputPath('paired-road-arena.png')});
        await page.evaluate(() => performance.mark('formation-to-battle'));
        await Promise.all([page,other].map(p=>p.getByRole('button',{name:'Lock opening pair'}).click()));
        const arena=page.getByTestId('pet-showdown-root');
        await expect(arena).toBeVisible({timeout:35_000});
        await expect(arena.locator('canvas').first()).toBeVisible({timeout:30_000});
        await recordEntryCosts(page,info,'formation-to-battle');
        await expect(page.getByRole('button',{name:/^Guard\b/i}).first()).toBeEnabled({timeout:30_000});
        await recordEntryCosts(page,info,'formation-to-orders','formation-to-battle');
        await expect(arena.getByTestId('pet-showdown-render-fallback')).toHaveCount(0);
        await expect.poll(()=>page.evaluate(()=>new Set(
            (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
                .filter(file=>file.decodedBodySize>0)
                .map(file=>new URL(file.name).pathname)
                .filter(path=>/\/roster\/rare-(?:10|24|33|35)\.glb$/.test(path))
        ).size),{timeout:30_000}).toBe(4);
        await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        await page.screenshot({path:info.outputPath('paired-road-battle.png')});
        await other.getByRole('button',{name:'Forfeit the battle',exact:true}).click();
        await other.getByRole('button',{name:'Yes, concede',exact:true}).click();
        await expect.poll(async()=>(await right.state()).sparResult?.outcome).toBe('loss');
        expect((await left.state()).sparResult.outcome).toBe('win');
        expect((await right.state()).position).toEqual(joined.refuge);
        expect((await left.state()).position.area).toBe('floodbell-road');
        expect((await left.state()).cleared).toEqual([]);
        await other.reload({waitUntil:'domcontentloaded'});
        const recap=other.getByRole('dialog',{name:'Spar result'});
        await expect(recap.getByRole('heading',{name:'You lost the spar'})).toBeVisible();
        await recap.getByRole('button',{name:'Continue'}).click();
        await expect.poll(async()=>(await right.state()).sparResult).toBeUndefined();
        expect((await left.state()).sparResult.outcome).toBe('win');
    }finally{await second.close();}
});

test('a returning Pactbound player can visit the registrar and resume the slipway opening',async({page,request,context},info)=>{
    const {state}=await enterFromTower(page,request,context,{veteran:true});
    await expect(page.getByRole('button',{name:'Begin the six shrines'})).toBeVisible();
    await page.getByRole('button',{name:'Tournament postgame'}).click();
    const lobby=page.getByRole('heading',{name:'Tournament lobby'});
    await expect(lobby).toBeVisible();
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(lobby).toBeVisible();
    await page.screenshot({path:info.outputPath('returning-player-lobby.png')});
    await page.getByRole('button',{name:'Tower',exact:true}).click();
    await page.getByRole('button',{name:'Return to your journey'}).click();
    await expect(page.getByRole('dialog').getByRole('button',{name:/^Skip(?: visual novel scene)?$/})).toBeVisible();
    const resumed=await state();
    expect(resumed.position.area).toBe('home');
    expect(resumed.scene).toEqual({id:'wake',page:0});
    expect(resumed.cleared).toEqual([]);
});

test('the Tower opens the historical map, walks on input and restores the same tile',async({page,request,context},info)=>{
    const owned=info.project.name==='chromium-mobile-live'?2:4;
    const {state,name,headers}=await enterFromTower(page,request,context,{owned});
    const skip=page.getByRole('dialog').getByRole('button',{name:/^Skip(?: visual novel scene)?$/}),canvas=page.locator('.journey-field canvas');
    await expect(skip).toBeVisible({timeout:60_000});await skip.click();
    await expect(skip).toBeHidden();await expect(canvas).toBeVisible();
    await expect(page.getByRole('button',{name:/Interact/})).toBeEnabled();
    await recordEntryCosts(page,info,'tower-to-home');
    const viewport=page.viewportSize()!;
    const field=await canvas.boundingBox();
    expect(field!.width).toBeCloseTo(viewport.width,0);
    expect(field!.height/viewport.height).toBeGreaterThan(.77);
    await page.getByRole('button',{name:'Atlas',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Atlas of the Sunken Court'})).toBeVisible();
    await page.getByRole('button',{name:'Present day',exact:true}).click();
    await page.getByRole('button',{name:'First Pact era',exact:true}).click();
    await page.screenshot({path:info.outputPath('past-and-present-atlas.png')});
    await page.getByRole('button',{name:'Back to the road'}).click();
    const start=(await state()).position;
    const timeline=info.outputPath('keyboard-step.jsonl');
    const stopObservation=observeFerryWalk(page,timeline);
    await canvas.focus();await page.keyboard.press('ArrowRight');
    await expect.poll(async()=>(await state()).position.x).toBe(start.x+1);
    const moved=(await state()).position;
    await page.reload({waitUntil:'domcontentloaded'});await expect(canvas).toBeVisible({timeout:45_000});
    expect((await state()).position).toEqual(moved);
    await stopObservation(false);
    const events=(await readFile(timeline,'utf8')).trim().split('\n').map(row=>JSON.parse(row));
    expect(events).toEqual(expect.arrayContaining([
        expect.objectContaining({event:'input',input:'journey-walk',tiles:[[moved.x,moved.y]]}),
        expect.objectContaining({event:'reply',input:'journey-walk',status:200,position:moved}),
    ]));
    expect(events.at(-1)).toMatchObject({event:'observation stopped',position:moved});
    await page.screenshot({path:info.outputPath('home-restored-tile.png')});
    async function step(direction:string){
        await expect(page.getByRole('button',{name:/Interact/})).toBeEnabled();
        const accepted=page.waitForResponse(r=>r.url().includes('/api/first-pact/state')&&r.request().postDataJSON()?.action==='journey-walk'&&r.ok());
        const pad=page.getByRole('button',{name:'Walk '+direction,exact:true});
        if(await pad.isVisible())await pad.tap();
        else await page.keyboard.press('Arrow'+direction[0].toUpperCase()+direction.slice(1));
        await accepted;
    }
    for(const direction of ['right','right','down','down','down'])await step(direction);
    if(info.project.name==='chromium-mobile-live'){
        // From the adjacent tile the prompt offers an explicit crossing.
        await page.getByRole('button',{name:/Interact/}).click();
        await page.getByRole('dialog',{name:'Talk'}).getByRole('button',{name:'Open the front door',exact:true}).click();
    }else{
        // Walking onto the threshold takes the traveler straight through.
        await step('down');
    }
    await expect.poll(async()=>(await state()).position).toEqual({area:'home-bank',x:20,y:32});
    expect((await state()).scene?.id).toBe('doorstep');
    await expect(skip).toBeVisible();await skip.click();await expect(skip).toBeHidden();
    await expect(page.getByRole('heading',{name:'Home Bank'})).toBeVisible();
    const harbor=await canvas.boundingBox();
    expect(harbor!.width).toBeCloseTo(viewport.width,0);
    expect(harbor!.height/viewport.height).toBeGreaterThan(.77);
    await page.screenshot({path:info.outputPath('home-bank-on-foot.png')});
    for(let i=0;i<4;i++)await step('right');
    await page.evaluate(() => performance.mark('bowls-to-party'));
    await page.getByRole('button',{name:/Interact/}).click();
    const selection=page.getByRole('dialog',{name:'Party',exact:true});
    const slots=selection.getByRole('list',{name:'Your formation'}).getByRole('listitem');
    const commit=selection.getByRole('button',{name:'Confirm companions'});
    await expect(slots).toHaveCount(owned);
    await expect(commit).toBeEnabled();
    await recordEntryCosts(page,info,'bowls-to-party');
    for(const [index,label] of ['Lead 1','Lead 2','Reserve 1','Reserve 2'].slice(0,owned).entries()){
        await expect(slots.nth(index)).toContainText(label+' · Journey Lv 1');
        await expect(slots.nth(index)).toContainText('Real-world Lv '+((index+1)*12));
    }
    const commitBox=(await commit.boundingBox())!;
    expect(commitBox.y+commitBox.height).toBeLessThanOrEqual(viewport.height);
    await page.screenshot({path:info.outputPath('mara-party-bowls.png')});
    const change=selection.locator('summary').filter({hasText:'Change companions'});
    await change.click();
    const options=selection.getByRole('group',{name:'Available companions'});
    const pick=(name:string)=>options.getByRole('button').filter({has:page.getByText(name,{exact:true})});
    const oldName=await slots.last().locator('strong').innerText();
    await expect(options.getByRole('button')).toHaveCount(owned);
    await pick(oldName).click();
    await expect(slots).toHaveCount(owned-1);
    await expect(commit).toBeEnabled();
    await pick(oldName).click();
    await change.click();
    await commit.click();
    await expect(page.getByRole('status').filter({hasText:'Mara · The path follows the scrape the keel made.'})).toBeVisible();
    const firstParty:JourneyProgress=await state();
    expect(firstParty.party.filter(key=>key.startsWith('owned:'))).toHaveLength(owned);
    expect(firstParty.members.map(m=>m.level)).toEqual(Array(owned).fill(1));
    const movedKey=firstParty.party[0];
    const transfer=await request.post('/api/pet/sanctuary/transfer',{headers,
        data:{playerName:name,action:'to-sanctuary',petId:movedKey.slice('owned:'.length)}});
    expect(transfer.status(),await transfer.text()).toBe(200);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Interact/}).click();
    await expect(commit).toBeDisabled();
    await expect(selection.getByRole('status')).toHaveText('Remove the unavailable companion to continue.');
    await selection.getByRole('button',{name:'Remove unavailable companion'}).click();
    await expect(slots).toHaveCount(owned-1);
    expect((await state()).party).toEqual(firstParty.party);
    await change.click();
    await expect(options.getByText(/Borrow for this journey/)).toHaveCount(0);
    await expect(commit).toBeEnabled();
    await commit.click();
    await expect(selection).toBeHidden();
    const repaired:JourneyProgress=await state();
    expect(repaired.party).toEqual(firstParty.party.slice(1));
    expect(repaired.members.find(member=>member.key===movedKey)).toEqual(firstParty.members[0]);
    await expect(page.getByRole('button',{name:/Interact/})).toBeEnabled();
    const right=page.getByRole('button',{name:'Walk right',exact:true});
    const touch=await right.isVisible()?await context.newCDPSession(page):null;
    const paints=await observeRoadPaints(page);
    if(touch){
        const bounds=(await right.boundingBox())!;
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2}]});
    } else await page.keyboard.down('ArrowRight');
    try{await expect(page.getByRole('heading',{name:'Slipway Road',exact:true})).toBeVisible({timeout:50_000});}
    finally{
        if(touch){await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();}
        else await page.keyboard.up('ArrowRight');
    }
    await expect.poll(()=>paints.evaluate(probe=>probe.result.arrived)).toBe(true);
    const traversal=await paints.evaluate(probe=>probe.stop());
    await paints.dispose();
    expect(traversal.paintedFrames).toBeGreaterThan(2);
    expect(traversal.peakFieldBytes).toBeGreaterThan(0);
    expect(traversal.maxPaintGapMs).toBeGreaterThan(0);
    const tracePath=info.outputPath('home-bank-to-road.json');
    await writeFile(tracePath,JSON.stringify(traversal,null,2));
    await info.attach('home-bank-to-road',{path:tracePath,contentType:'application/json'});
    await page.screenshot({path:info.outputPath('slipway-road-on-foot.png')});
    let road:JourneyProgress=await state();
    const area=journeyArea(road.position.area)!;
    const bridge=area.sites.find(site=>site.forced)!;
    const path=journeyPath(area,journeyWalkMask(area,false),[road.position.x,road.position.y],bridge.tile);
    expect(path.length).toBeGreaterThan(0);
    road=await walkTiles(request,{name,headers},road,path);
    const stored=await request.post('/api/pet/sanctuary/transfer',{headers,data:{
        playerName:name,action:'to-sanctuary',petId:repaired.party[0].slice('owned:'.length)}});
    expect(stored.status(),await stored.text()).toBe(200);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/Face Tovin/}).click();
    const formation=page.getByRole('dialog',{name:'Formation'});
    await expect(formation.getByRole('button',{name:'Begin battle'})).toBeDisabled();
    await expect(formation.getByRole('status')).toHaveText('A companion is unavailable. Return to your refuge to change party.');
    await formation.getByRole('button',{name:'Return to saved refuge'}).click();
    await expect(formation).toBeHidden();
    expect((await state()).position).toEqual(road.refuge);
});
