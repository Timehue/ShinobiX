import { test, expect, type Locator, type Page, type Request } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { playerGaitPace, playerGaitTilesPerSecond } from "../../shared/sector-gait-rates";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { expectPaintedNpc } from "./helpers/painted-npc";
import paintedVersions from "../src/data/painted-npcs.json" with { type: "json" };
import { basename, resolve } from "node:path";
import { lifeSceneView, lifeWanderer, parseLifeState, type LifeActor } from "../../shared/sector-life";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave, type UiAuditSave } from "./helpers/ui-audit-runtime";
import { worldPositionModel } from "../../shared/continuous-world-layout";
import { WORLD_GEO_VERSION } from "../../shared/sector-geo";
import { rollTradeWanderer } from "../../shared/wanderer-extra-slots";
import { nightWandererAt, wandererDayBucketFromMs } from "../../shared/wanderer-roster";
import { quietRoadCooldowns } from "../e2e-live/helpers/quiet-road";
import { isWorldPositionRead } from "./helpers/world-move-read";
import type { MotionClip } from "../../shared/sector-model-motion";
import { storyInterludesByVillage } from "../src/data/story-interludes";
import { storyReckonings } from "../src/data/story-reckonings";
import { villageOutskirtsSectorNumber } from "../src/data/sectors";
import { defaultVnPortrait } from "../src/lib/vn";
import { prefersStandardSectorSprites } from "../src/lib/sector-model-tier";
import { WORLD_FIGURE_SCALE } from "../src/lib/sector-marker";
import type { PackedMotion } from "../src/lib/sector-pose-delivery";

type PilotManifest = PackedMotion & {styles1x?: PackedMotion["styles"]};
async function pilotStyles(page: Page, manifest: PilotManifest) {
    return manifest.styles1x && await page.evaluate(prefersStandardSectorSprites) ? manifest.styles1x : manifest.styles;
}

async function equippedBank(page: Page, folder: string, manifest: PilotManifest, style: keyof PackedMotion["styles"], view: number) {
    const styles = await pilotStyles(page,manifest);
    const {clips,pages} = JSON.parse(gunzipSync(await readFile(resolve(folder,styles[style][view]))).toString());
    const prefix = clips["player-run"] && clips["player-walk"] ? "player-" : "";
    // A facing can carry both resident and player gaits. Follow the equipped actor's authored exits.
    const brakeNames = (gait:string) => Object.keys(clips).filter(name => {
        const clip = clips[name];
        return (clip.source ?? clip.entryGait) === prefix+gait && clip.target === "idle";
    });
    return {clips,pages,prefix,brakeNames,mapWidth:styles===manifest.styles ? manifest.mapWidth : 1080};
}

// Bound a release from the actual displayed source frame, using the authored
// travel tables. The compact portrait brake has a different distance limit.
function releaseTravelBound(bank:Record<string,MotionClip>,source:string,cell:number,dx:number) {
    let distance=0;
    const at=(clip:MotionClip,index:number)=>clip.travel?.[index] ?? index/clip.count*clip.period*(clip.speed??0);
    for(let hops=0;hops<3;hops++) {
        const clip=bank[source];
        expect(clip,'The release must identify an authored source clip').toBeTruthy();
        const contact=Object.values(bank).filter(c=>(c.source??c.entryGait)===source && c.target==='idle' && c.entry!==undefined)
            .sort((a,b)=>a.entry!-b.entry!).find(c=>c.entry!>=cell);
        if(contact) return distance+Math.max(0,at(clip,contact.entry!)-at(clip,cell))
            +contact.travel!.at(-1)!-contact.travel![0]+(contact.correction?.[0]??0)*dx;
        distance+=(clip.travel?.at(-1)??clip.period*(clip.speed??0))-at(clip,cell);
        source=clip.target??source;cell=clip.exitFrame??0;
    }
    throw Error('Release has no reachable authored contact');
}

const content = resolve(process.env.SECTOR_MODEL_TEST_CONTENT ?? "../.ci-evidence/sector-models");
const pinFolder = resolve("src/data/sector-models");
const npcRevisions = new Map(readdirSync(pinFolder).filter(file => file.endsWith(".json")).map(file => {
    const {manifestSha256} = JSON.parse(readFileSync(resolve(pinFolder,file),"utf8"));
    return [file.slice(0,-5), String(manifestSha256)] as const;
}));
const roster: Record<string,{assetId:string; version:string}> | undefined = process.env.SECTOR_MODEL_TEST_ROSTER
    ? JSON.parse(readFileSync(process.env.SECTOR_MODEL_TEST_ROSTER, "utf8")) : undefined;
const uploadId = process.env.SECTOR_MODEL_TEST_PLAYER_ID ?? "";
if (process.env.SECTOR_MODEL_CAPTURE) test.use({video:'off',trace:'off'});
let artServer: Server | undefined;
let artBase = process.env.SECTOR_MODEL_TEST_ART_BASE ?? "";
const receivedModelObjects = new WeakMap<Page,Set<string>>();
test.beforeEach(({page}) => {
    const received=new Set<string>();
    receivedModelObjects.set(page,received);
    page.on("response",response=>{
        if(response.ok() && (response.url().startsWith(artBase+"/") || response.url().includes("/world-figures/painted/"))) received.add(response.url());
        if (response.ok() && response.url().includes("/sector-starters/")) received.add(new URL(response.url()).pathname);
    });
});
/** Hold one sector under clear skies. Scheduled weather follows the real clock, so without this a test that
 * measures walking speed also measures whatever sky happens to be drawn in the hour it runs. */
async function holdClearSkies(page: Page, sector: number) {
    await page.route("**/api/world-state**", route => route.fulfill({json:{
        territories:[{sector,ownerClan:"ReviewHolding",weather:"clear",hp:100}],wars:[],standings:[]}}));
}
const expectClearSkies = (page: Page) =>
    expect(page.locator(".sector-sky-current").first()).toHaveText("Clear Skies",{timeout:20_000});
async function installPilotResidents(page: Page, sector: number, now: () => number = Date.now, weather = "clear", kinds: readonly ("patrol" | "medic" | "merchant" | "bell-wraith" | "riftspawn" | "beast" | "raiju-storm-hound" | "hollow-hound")[] = ["patrol", "medic"], routePattern?:{tile:number;repeat:number;frames:[number,number][]}) {
    const customPortraits:Record<string,string>={};
    for(const [kind,prefix] of [["riftspawn","riftspawn"],["beast","demo-emberfox"],["raiju-storm-hound","raiju-storm-hound"]]){
        if(!kinds.includes(kind as typeof kinds[number]))continue;
        const matches=readdirSync(resolve("dist/assets")).filter(file=>file.startsWith(prefix+'-')&&file.endsWith('.webp'));
        expect(matches).toHaveLength(1);customPortraits[kind]='/assets/'+matches[0];
    }
    if(kinds.includes("bell-wraith"))customPortraits["bell-wraith"]="/portraits/quest-bosses/bell-wraith.webp";
    if(kinds.includes("hollow-hound"))customPortraits["hollow-hound"]="/hollow-gate/hollow-hound-idle.webp";
    let routeStart: number | undefined;
    await page.route("**/api/sector/life**", async route => {
        const serverNow = now();
        const start = routeStart ??= serverNow;
        const scene = lifeSceneView(sector, parseLifeState(null, serverNow), serverNow, weather);
        const actors = kinds.map((kind, i) => {
            const creature=kind==='riftspawn'||kind==='beast'||kind==='raiju-storm-hound'||kind==='hollow-hound';
            const tile = routePattern?.tile ?? (creature ? (kind==='beast'||kind==='hollow-hound'?66:65) : 65 + 12*i);
            const actor: LifeActor = { id: "pilot-"+kind, name: {patrol:"Patrol",medic:"Medic",merchant:"Merchant","bell-wraith":"Bell Wraith",riftspawn:"Riftspawn",beast:"Ember Fox","raiju-storm-hound":"Raiju Storm Hound","hollow-hound":"Hollow Hound"}[kind],
                art: "guard", tile, restTile: tile, workTile: tile+1, activity: kind === "bell-wraith" ? "Resting" : "Walking", line: "The road is clear.",
                motion: { start, repeat: routePattern?.repeat ?? (creature?17000:6500), frames: routePattern?.frames ?? (kind === "bell-wraith" ? [[0,tile],[6500,tile]] : creature ?
                    (kind==='beast'||kind==='hollow-hound'?[[0,66],[4000,65],[8000,53],[12000,65],[16000,66],[17000,66]]:
                    [[0,65],[4000,66],[8000,65],[12000,77],[16000,65],[17000,65]]) : [[0,tile],[3000,tile+1],[6000,tile],[6500,tile]]) } };
            return { ...actor, wanderer: { ...lifeWanderer(sector,actor), avatarKey: kind === "bell-wraith" ? "nemesis" : kind,
                ...(customPortraits[kind] ? {avatarImage:customPortraits[kind]} : {}) } };
        });
        await route.fulfill({ json: { ok: true, serverNow, view: { ...scene, actors } } });
    });
}
async function pauseWorldClock(page: Page) {
    // The page clock keeps running until it is paused, so on a loaded WebKit
    // runner more than the one-second margin could pass between reading it
    // and pausing ("Cannot fast-forward to the past"). Take a fresh reading.
    for (let attempt = 1; ; attempt++) {
        try { await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000)); break; }
        catch (error) { if (attempt >= 5 || !/past/i.test(String(error))) throw error; }
    }
}

async function returnToTerrain(back: Locator) {
    if (!await back.isVisible()) return;
    try { await back.click({timeout:15000}); }
    catch (error) {
        // The login restore can finish the same navigation while the button is settling.
        if (!await back.isVisible()) {
            if (await back.page().locator(".continuous-world-map > canvas").isVisible()) return;
            throw error;
        }
        // On CI's software-rendered WebKit the actionability click has stalled at
        // "scrolling into view if needed" for the whole timeout, with the button
        // already reported visible, enabled and stable (PR #150, 2026-11-22). The
        // button is plainly there, so activate it directly, the way the Run toggle
        // is clicked in the walk/run test.
        await back.evaluate((button: HTMLElement) => button.click());
    }
}

// Default players use the bundled painted sheet. Check its exact tier and files
// independently of the previous fitted packages used to exercise authored stops.
async function paintedStarter(page: Page, kind: string) {
    expect(kind).toMatch(/^starter-(one|two)$/);
    const folder = "/sector-starters/" + kind.slice(8) + "/";
    const root = resolve("public", folder.slice(1));
    const width = await page.evaluate(prefersStandardSectorSprites) ? 1080 : 1620;
    const matches = readdirSync(root).filter(file => file.endsWith(".json")).map(file => {
        const bytes = readFileSync(resolve(root, file));
        expect(file).toBe(createHash("sha256").update(bytes).digest("hex") + ".json");
        return { file, manifest: JSON.parse(bytes.toString()) };
    }).filter(asset => asset.manifest.mapWidth === width);
    expect(matches).toHaveLength(1);
    const { file, manifest } = matches[0]!;
    const sheet = manifest.banks[2]["player-run"].url;
    expect(sheet).toMatch(/^[a-f0-9]{64}\.webp$/);
    expect(createHash("sha256").update(readFileSync(resolve(root, sheet))).digest("hex") + ".webp").toBe(sheet);
    return { folder, file, sheet, manifest };
}

async function expectStarterArtwork(page: Page, figure: Locator, kind: string) {
    const { folder, file, sheet } = await paintedStarter(page, kind);
    for (const asset of [file, sheet])
        await expect.poll(() => receivedModelObjects.get(page)?.has(folder + asset)).toBe(true);
    await expect(figure).toHaveAttribute("data-sheet", folder + sheet);
    return { revision:file.slice(0,-5), sheet };
}

// Keep checking the fitted model's authored contacts using a pinned,
// public sample as an equipped player, without requiring a private portrait.
async function fittedSample(page: Page, kind: string) {
    const version = npcRevisions.get(kind)!;
    const registries = readdirSync(resolve("dist/assets")).filter(file => /^sector-model-pins-.+\.json$/.test(file));
    expect(registries).toHaveLength(1);
    const built = new Map<string,string>(JSON.parse(await readFile(resolve("dist/assets", registries[0]!), "utf8")));
    expect(built.get(kind)).toBe(version);
    const assetId = version.slice(0,32);
    const base = artBase + "/players/" + assetId + "/";
    await page.route(base + "**", route => {
        const file = basename(new URL(route.request().url()).pathname);
        if (!/^[a-f0-9]{64}\.(json|webp|gz|264)$/.test(file)) return route.abort();
        return route.fulfill({ path:resolve(content,kind,file), headers:{"Access-Control-Allow-Origin":"*"} });
    });
    return { assetId, version };
}

async function enterEquippedSector(page: Page, account: string, model: {assetId:string;version:string}, style: string, tile = 66) {
    const save = uiAuditSave();
    save.currentSector = 46;
    save.currentTile = tile;
    save.character = {...save.character, name:account, starterCardsClaimed:true, playerModel:model,
        wandererCooldowns:quietRoadCooldowns([46])};
    await installUiAuditRuntime(page,save,false,account);
    await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
        obstaclesEnabled:true, playerGaitsEnabled:true, modelArtBase:artBase,
    }}));
    await page.addInitScript(({owner, sprintStyle}) => {
        localStorage.setItem("legacyRumors.seen.v1:"+owner.toLowerCase(),"[10,20,30,40,45]");
        localStorage.setItem("worldSprintStyle.v1",sprintStyle);
    }, {owner:account, sprintStyle:style});
    await page.goto("/#/worldMap");
    const back = page.getByRole("button",{name:/Return to Sector 46/});
    const canvas = page.locator(".continuous-world-map > canvas");
    await expect(back.or(canvas).first()).toBeVisible({timeout:60000});
    await returnToTerrain(back);
    const actor = page.locator("[data-world-self] .sector-model-figure");
    await expect(actor).toHaveAttribute("data-clip","idle",{timeout:15000});
    return {canvas, actor};
}

async function tapWalkThenRun(page: Page, canvas: Locator, actor: Locator) {
    const toggle = page.getByRole("button",{name:"Run",exact:true});
    await expect(toggle).toHaveAttribute("aria-pressed","true");
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-pressed","false");
    // Recharge before starting the road so the walk-to-run input lands during travel.
    await expect(toggle).toBeEnabled({timeout:25_000});
    await canvas.scrollIntoViewIfNeeded();
    const start = Number(await canvas.getAttribute("data-world-x"));
    const world = worldPositionModel();
    const center = world.point(world.fallback(46,66)!).x;
    const direction = start > center ? -1 : 1;
    const destination = await canvas.evaluate((el,heading) => {
        const rect = el.getBoundingClientRect();
        // The keyboard leg can end near either sector edge. Use the longer side of its road.
        const x = rect.left + rect.width / 2 + heading * rect.width * .46;
        const y = rect.top + rect.height / 2;
        for (const offset of [0, -5, 5]) {
            if (document.elementFromPoint(x,y+offset) === el) return {x,y:y+offset};
        }
        throw new Error("The test road is covered by another touch target");
    },direction);
    const button = await toggle.boundingBox();
    if (!button) throw new Error("Missing Run touch target");
    await actor.evaluate(el=>{
        delete el.dataset.touchRunFrames;
        const frames=new Set<string>();
        const observer=new MutationObserver(()=>{
            if(el.getAttribute('data-clip')==='run' && el.parentElement?.classList.contains('has-sector-model')) {
                frames.add(el.getAttribute('data-frame')!);
                el.dataset.touchRunFrames=JSON.stringify([...frames]);
            }
            if(frames.size>=3 && el.getAttribute('data-clip')==='idle')observer.disconnect();
        });
        observer.observe(el,{attributes:true,attributeFilter:['data-frame','data-clip']});
    });
    await page.touchscreen.tap(destination.x,destination.y);
    await page.waitForFunction(() => document.querySelector('[data-world-self] .sector-model-figure')?.getAttribute('data-clip')==='walk',
        undefined,{timeout:10_000});
    await page.touchscreen.tap(button.x+button.width/2,button.y+button.height/2);
    await expect(toggle).toHaveAttribute("aria-pressed","true");
    await expect.poll(async()=>JSON.parse(await actor.getAttribute('data-touch-run-frames')??'[]').length,
        {timeout:10_000,message:'The touch route must paint three distinct fitted run poses'}).toBeGreaterThanOrEqual(3);
    await expect(actor).toHaveAttribute("data-clip","idle",{timeout:12_000});
    const landed = Number(await canvas.getAttribute("data-world-x"));
    expect((landed-start)*direction).toBeGreaterThan(2);
    await page.waitForTimeout(180);
    expect(Number(await canvas.getAttribute("data-world-x"))).toBe(landed);
}
test.beforeAll(async () => {
    if (artBase || !existsSync(content)) return;
    const server = createServer(async (req, res) => {
        const path = req.url?.match(/^\/sector-models\/([a-z0-9]+(?:-[a-z0-9]+)*|players\/[a-f0-9]{32})\/([a-f0-9]{64}\.(json|webp|gz|264))$/);
        if (!path || (!path[1]!.startsWith("players/") && !npcRevisions.has(path[1]!))) {
            res.writeHead(404).end(); return;
        }
        try {
            const data = await readFile(resolve(content, path[1]!, path[2]!));
            res.writeHead(200, { "Content-Type": path[3] === "json" ? "application/json" : path[3] === "webp" ? "image/webp" : "application/octet-stream",
                "Content-Length":data.length, "Cache-Control":"public, max-age=31536000, immutable", "Access-Control-Allow-Origin":"*",
                "Timing-Allow-Origin":"*" }).end(data);
        } catch { res.writeHead(404).end(); }
    });
    await new Promise<void>((done, reject) => server.once("error", reject).listen(0, "127.0.0.1", done));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing local content port");
    artServer = server;
    artBase = "http://127.0.0.1:"+address.port+"/sector-models";
});
test.afterAll(async () => {
    if (artServer) {
        artServer.closeAllConnections();
        await new Promise<void>(done => artServer!.close(() => done()));
        artServer = undefined;
        artBase = "";
    }
});

async function enterNamedNpcSector(page: Page, sector: number, tile: number, now: number, save: UiAuditSave) {
    await page.clock.setFixedTime(now);
    save.currentSector = sector;
    save.currentTile = tile;
    save.worldGeoV = WORLD_GEO_VERSION;
    const runtime = await installUiAuditRuntime(page, save);
    await page.route("**/api/world/sector-layout", route => route.fulfill({ json: { obstaclesEnabled: true, modelArtBase: artBase } }));
    await page.addInitScript(() => localStorage.setItem("legacyRumors.seen.v1:auditninja", "[10,20,30,40,45]"));
    await expectUiAuditBoot(page, runtime, "worldMap");
    const back = page.getByRole("button", { name: new RegExp(`Return to Sector ${sector}\\b`) });
    await expect(back.or(page.locator(".continuous-world-map")).first()).toBeVisible({ timeout: 60_000 });
    await returnToTerrain(back);
    await expect(page.locator(".continuous-world-map")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
}

async function expectNamedNpcModel(page: Page, name: string, slug: string) {
    const actor = page.locator(".sector-wanderer-figure").filter({ has: page.getByAltText(name, { exact: true }) });
    await expect(actor).toHaveClass(/has-sector-model/, { timeout: 30_000 });
    await expectPaintedNpc(actor.locator(".sector-model-figure"), slug, receivedModelObjects.get(page));
    return actor;
}

test("the rival miner renders his painted model and keeps his encounter portrait", async ({ page }) => {
    test.skip(!artBase, "Requires the staged or hosted NPC model files");
    test.setTimeout(90_000);
    const sector = 29;
    const now = Date.parse("2026-11-15T18:01:00Z");
    const ganzo = rollTradeWanderer(sector, wandererDayBucketFromMs(now));
    expect(ganzo?.name).toBe("Old Ganzo Ironhand");
    const save = uiAuditSave();
    const cooldowns = quietRoadCooldowns([sector], now);
    delete cooldowns[ganzo!.id];
    save.character = { ...save.character, starterCardsClaimed: true, wandererCooldowns: cooldowns };
    await enterNamedNpcSector(page, sector, 113, now, save);
    const miner = await expectNamedNpcModel(page, ganzo!.name, "rival-miner");
    await miner.dispatchEvent("click");
    await expect(page.locator('.world-wanderer-dialog img[alt="Old Ganzo Ironhand"]'))
        .toHaveAttribute("src", "/portraits/pve/rivalMiner.webp");
});

test.describe("named world NPC models", () => {
    for (const reckoning of storyReckonings) test(reckoning.npcName, async ({ page }, info) => {
        test.skip(!artBase, "Requires the staged or hosted NPC model files");
        test.setTimeout(90_000);
        const village = reckoning.crossVillage ? "Frostfang Village" : reckoning.village;
        const sector = villageOutskirtsSectorNumber(village);
        const now = Date.parse("2026-11-14T18:01:00Z");
        const save = uiAuditSave();
        save.triggeredEvents = [...save.triggeredEvents, ...storyInterludesByVillage[village].map(entry => entry.id)];
        save.character = { ...save.character, starterCardsClaimed: true, level: reckoning.levelReq,
            village, storyVillage: village, storyProgress: 9,
            storyTraits: storyReckonings.filter(arc => arc.id !== reckoning.id).map(arc => arc.completionTrait),
            riftCooldownUntil: now + 60_000, wandererCooldowns: quietRoadCooldowns([sector], now) };
        const slug = basename(defaultVnPortrait(reckoning.npcName), ".webp");
        await enterNamedNpcSector(page, sector, 64, now, save);
        await expectNamedNpcModel(page, reckoning.npcName, slug);
        if (process.env.SECTOR_MODEL_CAPTURE) await page.screenshot({ path: info.outputPath(`${slug}-sector.png`) });
    });

    test("Tsukika the Quiet Blade", async ({ page }, info) => {
        test.skip(!artBase, "Requires the staged or hosted NPC model files");
        test.setTimeout(90_000);
        const sector = 64;
        const now = Date.parse("2026-11-14T05:40:00Z");
        const tsukika = nightWandererAt(sector, wandererDayBucketFromMs(now), now);
        expect(tsukika?.name).toBe("Tsukika the Quiet Blade");
        const save = uiAuditSave();
        const cooldowns = quietRoadCooldowns([sector], now);
        delete cooldowns[tsukika!.id];
        save.character = { ...save.character, starterCardsClaimed: true, wandererCooldowns: cooldowns };
        await enterNamedNpcSector(page, sector, 38, now, save);
        await expectNamedNpcModel(page, tsukika!.name, "tsukika");
        if (process.env.SECTOR_MODEL_CAPTURE) await page.screenshot({ path: info.outputPath("tsukika-sector.png") });
    });
});

// Full package qualification runs once per proposed release. Normal gameplay tests fetch on demand.
if (process.env.SECTOR_MODEL_DECODE_REVIEW) test.describe("complete pilot sprite decode", () => {
    for (const [actor, ref] of Object.entries(roster ?? {})) {
        test(actor, async ({page}, info) => {
            test.setTimeout(15*60_000);
            if (!artBase) throw Error("Missing staged pilot content");
            const files=readdirSync(resolve("dist/assets")).filter(n=>/^sector-pose\.worker-.+\.js$/.test(n));
            expect(files).toHaveLength(1);
            // A colon selects a resident pin explicitly. Player rows use their immutable owner asset.
            const folder=actor.startsWith("npc:") ? actor.slice(4) : "players/"+ref.assetId;
            if (actor.startsWith("npc:")) expect(npcRevisions.get(folder)).toBe(ref.version);
            await page.goto("/health");
            const result=await page.evaluate(async ({root,workerPath,revision})=>{
                const decoder=new Worker(workerPath,{type:"module"});
                const checked = new Map<string,{file:string;cell:[number,number];cols:number;frames:number}>();
                const verified=async (name:string)=>{
                    const response=await fetch(root+name,{credentials:"omit"});
                    if (!response.ok) throw Error("Missing sprite file "+name);
                    const bytes=await response.arrayBuffer();
                    const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
                        b=>b.toString(16).padStart(2,"0")).join("");
                    if (name.split(".")[0]!==digest) throw Error("Wrong sprite file "+name);
                    return bytes;
                };
                const indexes=new Set<string>();
                let headings=0, clips=0, frames=0, peakAtlasBytes=0;
                try {
                    const model=JSON.parse(new TextDecoder().decode(await verified(revision+".json")));
                    for (const style of ["A","B","C"]) {
                        if (model.styles[style]?.length!==8) throw Error("Missing heading "+style);
                        for (const file of model.styles[style]) {headings++; indexes.add(file);}
                    }
                    for (const name of indexes) {
                        const bytes=await verified(name);
                        const index=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
                        for (const clip of Object.values(index.clips) as Array<{file:string;count:number;firstCell?:number}>) {
                            const p=index.pages[clip.file];
                            if (!p || clip.count<1 || (clip.firstCell??0)+clip.count>p.frames) throw Error("Missing visible poses "+name);
                            checked.set([p.file,p.cols,...p.cell,p.frames].join("/"),p);
                            clips++;
                        }
                    }
                    for (const p of checked.values()) {
                        const bytes=await verified(p.file);
                        const [w,h]=p.cell;
                        const width=p.cols*w,height=Math.ceil(p.frames/p.cols)*h;
                        const decoded=await new Promise<Uint8ClampedArray>((done,fail)=>{
                            const timer=setTimeout(()=>fail(Error("Decode timed out "+p.file)),30000);
                            decoder.onerror=e=>{clearTimeout(timer);fail(Error(e.message));};
                            decoder.onmessage=({data})=>{
                                clearTimeout(timer);
                                if (data.error || data.width!==width || data.height!==height) fail(Error(data.error || "Wrong dimensions"));
                                else done(data.pixels);
                            };
                            decoder.postMessage({...p,bytes},[bytes]);
                        });
                        if (decoded.length!==width*height*4) throw Error("Incomplete decoded page");
                        peakAtlasBytes=Math.max(peakAtlasBytes,decoded.byteLength);
                        for(let n=0;n<p.frames;n++) {
                            const offset=((n%p.cols)*w+Math.floor(n/p.cols)*h*width)*4;
                            let opaque=0;
                            for(let y=0;y<h && opaque<32;y++) for(let x=0;x<w;x++)
                                if (decoded[offset+4*(y*width+x)+3]>=128) opaque++;
                            if (opaque<32) throw Error("Empty character in "+p.file+" frame "+n);
                        }
                        frames+=p.frames;
                    }
                    return {revision,headings,indexes:indexes.size,clips,pages:checked.size,frames,peakAtlasBytes};
                } finally {decoder.terminate();}
            },{root:artBase+"/"+folder+"/",workerPath:"/assets/"+files[0],revision:ref.version});
            expect(result.headings).toBe(24);
            expect(result.peakAtlasBytes).toBeLessThanOrEqual(12*1024**2);
            const path=info.outputPath("complete-decode.json");
            await writeFile(path,JSON.stringify(result));
            await info.attach("complete-decode",{path,contentType:"application/json"});
        });
    }
});

if (process.env.SECTOR_MODEL_LIGHTING_REVIEW) test.describe("Frostfang pilot review", () => {
    test.use({ contextOptions: { reducedMotion: "no-preference" } });
    // These instants produce clear midday, clear midnight and midday rain in Sector 27.
    for (const [scene, hour, weather] of [["day",11,"clear"],["night",0,"clear"],["rain",1,"rain"]] as const) {
        test(scene, async ({page}, info) => {
            const model = roster?.Zayah;
            if (!model || !artBase) throw new Error("Mount Zayah, Patrol and Medic for the lighting review");
            const manifests = new Set<string>();
            const artResponses: Array<{path:string; bytes:number}> = [];
            page.on("response",response => {
                if (response.ok() && response.url().startsWith(artBase+"/")) {
                    const path = response.url().slice(artBase.length+1);
                    if (path.endsWith(".json")) manifests.add(path);
                    artResponses.push({path,bytes:Number(response.headers()["content-length"])});
                }
            });
            const instant = Date.UTC(2026, 10, 8, hour);
            await page.clock.setSystemTime(new Date(instant));
            const save = uiAuditSave();
            const sector = 27;
            save.currentSector = sector;
            save.currentTile = 66;
            save.character = { ...save.character, name: "Zayah", playerModel: model, starterCardsClaimed: true,
                wandererCooldowns: quietRoadCooldowns([sector]) };
            await installUiAuditRuntime(page, save, false, "Zayah");
            await installPilotResidents(page, sector, () => instant, weather);
            // Exercise another player's equipped art through the normal nearby-player poll.
            const peer = roster?.Raccoon;
            if (peer) {
                const world = worldPositionModel();
                const position = world.fallback(sector, 67);
                if (!position || position.from !== sector+":67") throw new Error("Missing peer review tile");
                await page.route("**/api/player/world-move", route => !isWorldPositionRead(route.request())
                    ? route.fallback() : route.fulfill({json:{ok:true, adopted:true, sector, tile:66, sequence:0,
                        worldPosition:world.fallback(sector,66), players:[{name:"Raccoon", level:1, currentSector:sector,
                            tile:67, movementSequence:0, worldPosition:position, character:{playerModel:peer}}]}}));
            }
            await page.route("**/api/world/sector-layout", route => route.fulfill({
                json: { obstaclesEnabled: true, playerGaitsEnabled: true, modelArtBase: artBase },
            }));
            await page.addInitScript(() => localStorage.setItem("legacyRumors.seen.v1:zayah", "[10,20,30,40,45]"));
            if (process.env.SECTOR_MODEL_RECORD_ROAD) await page.addInitScript(() => localStorage.setItem('worldSprintStyle.v1','C'));
            await page.goto("/#/worldMap");
            const back = page.getByRole("button", { name: /Return to Sector 27/ });
            const map = page.locator(".continuous-world-map");
            await expect(back.or(map).first()).toBeVisible({timeout:60_000});
            await returnToTerrain(back);
            await expect(page.locator(".sector-sky-current").first()).toHaveText(weather === "rain" ? "Rainstorm" : "Clear Skies");
            const opacity = () => map.locator(".day-night-tint").evaluate(el => Number(getComputedStyle(el).opacity));
            if (scene === "night") await expect.poll(opacity).toBeGreaterThan(.4);
            else await expect.poll(opacity).toBeLessThan(.02);
            const bounds = await map.boundingBox();
            if (!bounds) throw new Error("Missing sector viewport");
            const selectors = ["[data-world-self]", '[data-life-resident="pilot-patrol"]', '[data-life-resident="pilot-medic"]'];
            if (peer) selectors.push('.continuous-world-peer[title^="Raccoon ("]');
            for (const selector of selectors) {
                const figure = map.locator(selector + " .sector-model-figure");
                const npc = selector.match(/pilot-(patrol|medic)/)?.[1];
                if (npc) await expectPaintedNpc(figure, npc, receivedModelObjects.get(page));
                else await expect(figure).toHaveAttribute("data-sheet", /[a-f0-9]{64}\.264$/, {timeout:20_000});
                const box = await figure.boundingBox();
                if (!box) throw new Error("Missing fitted character " + selector);
                expect(box.x).toBeGreaterThanOrEqual(bounds.x);
                expect(box.y).toBeGreaterThanOrEqual(bounds.y);
                expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
                expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
            }
            const path = info.outputPath(scene + ".png");
            if (peer) {
                const nameplate = map.locator('.continuous-world-peer .sector-peer-label').filter({hasText:'Raccoon'});
                await expect(nameplate).toBeVisible();
                expect(await nameplate.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            }
            const expected = [`players/${model.assetId}/${model.version}.json`];
            if (peer) expected.push(`players/${peer.assetId}/${peer.version}.json`);
            for (const revision of expected) expect(manifests.has(revision),revision).toBe(true);
            await info.attach("visible-revisions",{body:JSON.stringify(expected),contentType:"application/json"});
            await map.screenshot({path});
            await info.attach("sector-" + scene, {path, contentType:"image/png"});
            // Compare the cold scene's requested art with the complete local actor packages.
            // Count repeat responses as well. The local art server supplies exact lengths.
            if (!process.env.SECTOR_MODEL_TEST_ART_BASE) {
                const sizes = [];
                for (const revision of expected) {
                    const folder = revision.slice(0,revision.lastIndexOf("/")+1);
                    const header = JSON.parse(await readFile(resolve(content,revision),"utf8"));
                    const facings = new Set<string>(Object.values(header.styles).flat() as string[]);
                    const requests = artResponses.filter(r => r.path.startsWith(folder));
                    expect(requests.every(r=>Number.isSafeInteger(r.bytes) && r.bytes>0)).toBe(true);
                    const opened = new Set(requests.filter(r=>r.path.endsWith(".gz")).map(r=>r.path.slice(folder.length)));
                    expect(opened.size).toBeGreaterThan(0);
                    expect(opened.size).toBeLessThan(facings.size);
                    expect(requests.some(r=>r.path.endsWith(".264"))).toBe(true);
                    sizes.push({revision,requests:requests.length,bytes:requests.reduce((sum,r)=>sum+r.bytes,0),
                        facingIndexes:opened.size,availableIndexes:facings.size});
                }
                await writeFile(info.outputPath("art-load.json"),JSON.stringify(sizes,null,2));
            }
            if (process.env.SECTOR_MODEL_RECORD_ROAD && scene === 'day' && info.project.name === 'chromium-desktop') {
                await map.scrollIntoViewIfNeeded();
                const crop=await map.boundingBox(), viewport=page.viewportSize();
                if (!crop || !viewport || crop.y<0 || crop.x<0 || crop.y+crop.height>viewport.height+1)
                    throw Error('The complete sector must be visible to capture gameplay');
                const actor=map.locator('[data-world-self] .sector-model-figure');
                const canvas=map.locator('canvas').first();
                const toggle=page.getByRole('button',{name:'Run',exact:true});
                if (await toggle.getAttribute('aria-pressed')==='true') await toggle.click();
                const observations: {gait:string;facing:string|null;frame:string|null}[]=[];
                const travel=async (key:string,gait:string,ms:number) => {
                    await canvas.focus();
                    await page.keyboard.down(key);
                    try {
                        await expect(actor).toHaveAttribute('data-clip',gait,{timeout:10000});
                        observations.push({gait,facing:await actor.getAttribute('data-facing'),frame:await actor.getAttribute('data-frame')});
                        await page.waitForTimeout(ms);
                    } finally { await page.keyboard.up(key); }
                    await expect(actor).toHaveAttribute('data-clip','idle',{timeout:10000});
                };
                await page.screencast.start({path:info.outputPath('sector-road.webm'),size:viewport});
                try {
                    await travel('ArrowRight','walk',1250);
                    await toggle.click();
                    await travel('ArrowLeft','run',1050);
                    await travel('ArrowRight','run',1050);
                    await page.waitForTimeout(800);
                } finally { await page.screencast.stop(); }
                expect(observations.map(row=>row.facing)).toEqual(['2','6','2']);
                await writeFile(info.outputPath('sector-road.json'),JSON.stringify({crop,viewport,style:'C',observations,expected}));
            }
        });
    }
});

// Players cannot cancel a model (owner, 2026-11-20): a started model runs to its end.
test("Profile shows a model in progress with no way to cancel it", async ({page}) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
        obstaclesEnabled:true, modelArtBase:'https://models.test/sector-models',
    }}));
    const pending = {id:'progress-profile-job', month:'2026-12', state:'queued'};
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{models:[],before:null,pending}}));
    await page.route("**/jobs/progress-profile-job", route => route.fulfill({json:pending}));
    await expectUiAuditBoot(page,runtime,"profile");
    await page.getByRole("button",{name:"Equip Model",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"World model"});
    await expect(dialog.getByText(/Queued for creation/)).toBeVisible();
    await expect(dialog.getByRole('button',{name:/cancel/i})).toHaveCount(0);
});

// The server finishes a check and starts the model after the player closes the window.
test("Profile follows a portrait check the server finishes on its own", async ({page}) => {
    const save = uiAuditSave();
    save.character = {...save.character, patreon:{active:true,tier:'shinobi-supporter'}};
    const runtime = await installUiAuditRuntime(page, save);
    await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
        obstaclesEnabled:true,modelArtBase:'https://models.test/sector-models',worldModelCreationAvailable:true,
    }}));
    const job = {id:'background-profile-job', month:'2026-12', state:'queued'};
    let started = false;
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{models:[],before:null,
        ...(started ? {pending:job} : {creationAvailable:true,check:'checking'})}}));
    await page.route("**/jobs/background-profile-job", route => route.fulfill({json:job}));
    let checks = 0;
    await page.route("**/api/avatar-model/read", route => { checks++; return route.abort(); });
    await expectUiAuditBoot(page,runtime,"profile");
    await page.locator('.profile-avatar-upload').getByRole("button",{name:"Make Model",exact:true}).click();
    const dialog = page.getByRole("dialog",{name:"Make Model"});
    await expect(dialog.getByText('Checking your portrait… You can close this window. Your model starts on its own.')).toBeVisible();
    await expect(dialog.getByRole("button",{name:"Check portrait",exact:true})).toHaveCount(0);
    started = true;
    const library = page.getByRole("dialog",{name:"World model"});
    await expect(library.getByText(/Queued for creation/)).toBeVisible({timeout:40_000});
    await expect(library.getByRole("button",{name:"Check portrait",exact:true})).toHaveCount(0);
    expect(checks, 'a running check needs no second press').toBe(0);
});

test("Profile recovers a refunded request after the player leaves", async ({page}) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await page.route("**/api/world/sector-layout", route => route.fulfill({ json: {
        obstaclesEnabled: true, modelArtBase: artBase || 'https://models.test/sector-models',
    } }));
    const job = { id: 'refunded-profile-job', month: '2026-12' };
    let processing = true;
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => {
        const recent = new URL(route.request().url()).searchParams.get('recent');
        const outcome = processing ? { pending: { ...job, state: 'render' } }
            : recent === job.id ? { ended: { ...job, state: 'failed', slot: 'available' } } : {};
        return route.fulfill({ json: { models: [], before: null, ...outcome } });
    });
    await expectUiAuditBoot(page, runtime, "profile");
    const opener = page.getByRole('button', { name: 'Equip Model', exact: true });
    const dialog = page.getByRole('dialog', { name: 'World model' });
    await opener.click();
    await expect(dialog.getByText(/Rendering sprites/)).toBeVisible();
    processing = false;
    await page.reload();
    await opener.click();
    await expect(dialog.getByText(/Model creation failed.*creation was returned/)).toBeVisible();
    await expect(dialog.getByRole('combobox')).toHaveValue('');
    await expect(dialog.getByRole('button', { name: 'Equip', exact: true })).toBeDisabled();
});

test("the bottom-left run button expires and refills automatically", async ({page}, info) => {
    await page.clock.install();
    const save = uiAuditSave();
    save.currentSector = 46;
    save.currentTile = 66;
    save.character = {...save.character, starterCardsClaimed:true, wandererCooldowns:quietRoadCooldowns([46]),
        storyFieldRecords: {'story-reckoning-mira-marker': {
            version: 1, visits: [{pointId: 'sv-ridge-gate', choiceId: 'sv-take-high-line'}],
        }},
    };
    const runtime = await installUiAuditRuntime(page, save);
    if (!artBase) await page.route('https://models.test/**', route => route.abort());
    await page.route('**/api/world/sector-layout', route => route.fulfill({json:{
        obstaclesEnabled:true, playerGaitsEnabled:true, modelArtBase:artBase || 'https://models.test/sector-models',
    }}));
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja','[10,20,30,40,45]'));
    await expectUiAuditBoot(page,runtime,'worldMap');
    const back = page.getByRole('button',{name:/Return to Sector 46/});
    const map = page.locator('.continuous-world-map');
    await expect(back.or(map).first()).toBeVisible();
    await returnToTerrain(back);
    const run = map.getByRole('button',{name:'Run',exact:true});
    await expect(run).toBeEnabled();
    if (artBase) await expect(map.locator('[data-world-self]')).toHaveClass(/has-sector-model/);
    const mapBounds = (await map.boundingBox())!, buttonBounds = (await run.boundingBox())!;
    expect(buttonBounds.x - mapBounds.x).toBeCloseTo(8, 0);
    expect(mapBounds.y + mapBounds.height - buttonBounds.y - buttonBounds.height).toBeCloseTo(8, 0);
    // Firefox reports this exact 44px button as 43.99999809px inside the scaled
    // map board; round like the other 44px touch-target checks (android-qa-report).
    expect(Math.round(buttonBounds.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(buttonBounds.height)).toBeGreaterThanOrEqual(44);
    const journal = map.getByRole('complementary', {name:'Personal quest'});
    const disclosure = journal.locator('.story-field-journal-disclosure');
    await disclosure.locator('summary').first().click();
    await expect(disclosure).toHaveAttribute('open', '');
    // Rendering the active and refill screenshots must not spend either timer.
    await pauseWorldClock(page);
    await run.click();
    await expect(run).toHaveAttribute('data-run-state','running');
    await expect(run).toHaveAttribute('aria-pressed','true');
    await map.screenshot({path:info.outputPath('run-active.png')});
    await page.clock.fastForward(30_100);
    await expect(run).toHaveAttribute('data-run-state','refilling');
    await expect(run).toHaveAttribute('aria-pressed','false');
    await expect(run).toBeDisabled();
    await run.screenshot({path:info.outputPath('run-refilling.png')});
    await page.clock.fastForward(10_100);
    await expect(run).toHaveAttribute('data-run-state','ready');
    await expect(run).toBeEnabled();
});

test("Profile opens Make Model next to Upload avatar and creates one monthly model from one accepted check", async ({page}, info) => {
    const save = uiAuditSave();
    save.character = {...save.character, patreon:{active:true,tier:'shinobi-supporter'}};
    const runtime = await installUiAuditRuntime(page, save);
    const token = 'f0d4ad57-c199-4a75-bf80-1cd8ace412f0';
    const job = {id:'profile-create',month:'2026-11',state:'queued'};
    let checks = 0, submissions = 0;
    await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
        obstaclesEnabled:true,modelArtBase:'https://models.test/sector-models',worldModelCreationAvailable:true,
    }}));
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{models:[],before:null,
        ...(submissions ? {pending:job} : {creationAvailable:true})}}));
    // A busy server (the model loop holding the check, a start that cannot save yet) is waited out, never
    // reported as a failure: the server finishes the check without the page (Mayari, 2026-11-25). Each wait is
    // the page's real 5 s poll, so this flow takes ~15 s longer than the default 45 s allows on WebKit.
    test.setTimeout(90_000);
    await page.route("**/api/avatar-model/read", route => {
        expect(route.request().postDataJSON()).toEqual({});
        return ++checks === 1 ? route.fulfill({status:202,json:{state:'pending'}}) :
            checks === 2 ? route.fulfill({status:503,json:{error:'unavailable'}}) :
            route.fulfill({json:{state:'ready',summary:'Warrior in a hooded jacket',readToken:token}});
    });
    let starts = 0;
    await page.route("**/api/avatar-model/jobs", route => {
        expect(route.request().postDataJSON()).toEqual({readToken:token,idempotencyKey:token});
        if (++starts === 1) return route.fulfill({status:503,json:{error:'busy'}});
        submissions++;
        return route.fulfill({status:202,json:{jobId:job.id}});
    });
    await page.route("**/api/avatar-model/jobs/profile-create", route => route.fulfill({json:job}));
    await expectUiAuditBoot(page,runtime,"profile");
    const avatarActions = page.locator('.profile-avatar-upload');
    const opener = avatarActions.getByRole("button",{name:"Make Model",exact:true});
    await expect(avatarActions.getByRole("button",{name:"Upload avatar",exact:true})).toBeVisible();
    await expect(opener).toBeVisible();
    const avatarStack = page.locator('.sic-avatar-stack').filter({ has: avatarActions });
    const stackBox = (await avatarStack.boundingBox())!;
    const buttonBox = (await opener.boundingBox())!;
    expect(buttonBox.x).toBeGreaterThanOrEqual(stackBox.x);
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(stackBox.x + stackBox.width);
    const equip = page.locator('.sic-stat-grid').getByRole('button', {name:'Equip Model', exact:true});
    await expect(equip).toBeVisible();
    await page.locator('.shinobi-identity-card').filter({has: avatarActions})
        .screenshot({path: info.outputPath('profile-model-placement.png')});
    await opener.click();
    const dialog = page.getByRole("dialog",{name:"Make Model"});
    await expect(dialog.getByText(/One model per month/)).toContainText("Failed attempts don’t count.");
    await expect(dialog.getByText(/Happy with your choice|OpenAI|Modal/)).toHaveCount(0);
    expect(checks).toBe(0);
    await dialog.getByRole("button",{name:"Check portrait",exact:true}).click();
    await expect(dialog.getByRole('status')).toHaveText(/^Checking your portrait…/);
    // An accepted portrait submits its model with no second click.
    const library = page.getByRole("dialog",{name:"World model"});
    await expect(dialog.getByRole('status')).toHaveText('Accepted. Starting your model…', {timeout:15000});
    await expect(library.getByText(/Queued for creation/)).toBeVisible({timeout:15000});
    await page.reload();
    await equip.click();
    await expect(library.getByText(/Queued for creation/)).toBeVisible();
    expect(checks).toBe(3);
    expect(starts).toBe(2);
    expect(submissions).toBe(1);
});

test("Profile switches between both saved Supporter slots", async ({page}) => {
    const first = {assetId:'a'.repeat(32), version:'b'.repeat(64)};
    const second = {assetId:'c'.repeat(32), version:'d'.repeat(64)};
    const save = uiAuditSave();
    save.character = {...save.character, playerModel:first, playerModelSlots:[first,second],
        patreon:{active:true,tier:'shinobi-supporter'}};
    const runtime = await installUiAuditRuntime(page, save);
    const origin = 'https://models.test/sector-models';
    await page.route(origin + '/**', route => route.abort());
    await page.route('**/api/world/sector-layout', route => route.fulfill({json:{obstaclesEnabled:false,modelArtBase:origin}}));
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({json:{models:[],before:null}}));
    await page.route('**/api/avatar-model/equip?snapshot=1', route => {
        expect(route.request().postDataJSON()).toEqual({assetId:second.assetId,slot:2});
        const character = {...save.character,playerModel:second};
        runtime.commitServerSave({character},100);
        return route.fulfill({json:{character,_saveVersion:100,playerModel:second}});
    });
    await expectUiAuditBoot(page,runtime,'profile');
    await expect(page.locator('.sic-stat-grid').getByText('2/2 slots saved')).toBeVisible();
    const opener = page.getByRole('button',{name:'Equip Model',exact:true});
    const dialog = page.getByRole('dialog',{name:'World model'});
    await opener.click();
    const slot = dialog.getByRole('button',{name:'Slot 2 · saved',exact:true});
    await slot.click();
    await expect(dialog.getByRole('combobox')).toHaveValue(second.assetId);
    await dialog.getByRole('button',{name:'Equip',exact:true}).click();
    await expect(dialog.getByRole('status')).toHaveText(['World model equipped.']);
    await expect(dialog.getByRole('button', { name: 'Preview walk' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Equip', exact: true })).toBeDisabled();
    await page.reload();
    await opener.click();
    await expect(slot).toHaveAttribute('aria-pressed','true');
    await expect(dialog.getByRole('combobox')).toHaveValue(second.assetId);
});

test("Profile previews an owned model, equips it after a lapse and restores the default", async ({page}) => {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    save.character = { ...save.character, patreon: null };
    const runtime = await installUiAuditRuntime(page, save);
    const ref = roster?.Patrol ?? { assetId: 'e'.repeat(32), version: 'd'.repeat(64) };
    const origin = artBase || 'https://models.test/sector-models';
    if (!artBase || !roster?.Patrol) await page.route(origin + '/**', route => route.abort());
    await page.route("**/api/world/sector-layout", route => route.fulfill({ json: { obstaclesEnabled: true, modelArtBase: origin } }));
    const pending = { id: 'profile-job', month: '2026-11', state: 'render' };
    let ready = false;
    await page.route(/\/api\/avatar-model\/models(?:\?.*)?$/, route => route.fulfill({ json: ready ?
        { models: [{ ...ref, month: pending.month }], before: null } : { models: [], pending, before: null } }));
    await page.route("**/api/avatar-model/jobs/profile-job", route => route.fulfill({ json: ready ?
        { ...pending, state: 'ready', model: ref } : pending }));
    const choices: (string | null)[] = [];
    let version = 100;
    await page.route("**/api/avatar-model/equip?snapshot=1", async route => {
        const id = route.request().postDataJSON().assetId;
        choices.push(id);
        const char = { ...runtime.serverSave().character, playerModel: id ? ref : undefined };
        runtime.commitServerSave({ character: char }, ++version);
        await route.fulfill({ json: { character: char, _saveVersion: version, playerModel: id ? ref : null } });
    });
    await expectUiAuditBoot(page,runtime,"profile");
    const opener = page.getByRole("button", {name:"Equip Model",exact:true});
    const dialog = page.getByRole("dialog",{name:"World model"});
    const select = dialog.getByRole("combobox",{name:"World character"});
    await opener.click();
    await expect(dialog.getByText(/Rendering sprites/)).toBeVisible();
    await expect(dialog.getByRole("button", {name:"Equip",exact:true})).toBeDisabled();
    await page.reload();
    await opener.click();
    await expect(dialog.getByText(/Rendering sprites/)).toBeVisible();
    ready = true;
    await expect(dialog.getByText('Your new world model is ready to preview and equip.')).toBeVisible({timeout:25_000});
    await select.selectOption(ref.assetId);
    if (artBase && roster?.Patrol) {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        const sprite = dialog.locator(".sector-model-figure");
        await expect(sprite).toHaveAttribute("data-gait","idle",{timeout:20000});
        await dialog.getByRole("button",{name:"Preview walk"}).click();
        await expect(sprite).toHaveAttribute("data-clip","walk",{timeout:20000});
        await expect(sprite).toHaveAttribute("data-facing","2");
        const folder = resolve(content, "players", ref.assetId);
        const manifest = JSON.parse(await readFile(resolve(folder, ref.version + ".json"), "utf8"));
        const fitted = manifest.format === "sector-motion-v2" ? await equippedBank(page,folder,manifest,"A",2) : undefined;
        const walk = fitted ? fitted.clips[fitted.prefix+"walk"] : manifest.banks[2].walk;
        const count = walk.count ?? walk.origins.length;
        const pace = fitted?.prefix ? 1 : playerGaitPace.walk;
        const rate = await sprite.evaluate(async (el, clip: { count: number; period: number }) => {
            const nextFrame = () => new Promise<number>(done => requestAnimationFrame(done));
            const start = await nextFrame();
            let now = start, previous = Number(el.dataset.frame), frames = 0;
            while (now - start < 1000) {
                now = await nextFrame();
                const current = Number(el.dataset.frame);
                frames += (current - previous + clip.count) % clip.count;
                previous = current;
            }
            return frames / clip.count * clip.period * 1000 / (now - start);
        }, { count, period: walk.period });
        expect(rate).toBeGreaterThan(pace * .75);
        expect(rate).toBeLessThan(pace * 1.1);
        await dialog.getByRole("button",{name:"Preview walk"}).click();
        await expect(sprite).toHaveAttribute("data-clip","idle",{timeout:20000});
        await expect(sprite).toHaveAttribute("data-facing","2");
    }
    await dialog.getByRole("button",{name:"Equip",exact:true}).click();
    // The preview can announce its own loading status while equip completes.
    // Wait for exactly one final status, including on a cold preview import.
    await expect(dialog.getByRole("status")).toHaveText(["World model equipped."]);
    await expect(dialog.getByRole("button", { name: "Preview walk" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeDisabled();
    await page.reload();
    await opener.click();
    await expect(select).toHaveValue(ref.assetId);
    await select.selectOption('');
    await dialog.getByRole("button",{name:"Equip",exact:true}).click();
    await expect(dialog.getByRole("status")).toHaveText(["Default character equipped."]);
    await expect(dialog.getByRole("img", { name: "World model standing" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeDisabled();
    await page.reload();
    await opener.click();
    await expect(select).toHaveValue("");
    await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeDisabled();
    await dialog.getByRole("button",{name:/close/i}).click();
    await expect(dialog).toHaveCount(0);
    expect(choices).toEqual([ref.assetId,null]);
});

test.describe("equipped player upload", () => {
    test.use({ contextOptions: { reducedMotion: "no-preference" } });
    test("a missing player model still walks and runs at the configured ground speeds", async ({ page }) => {
        // World startup and the frame-by-frame measurements both use real browser time on CI.
        test.setTimeout(180_000);
        const save = uiAuditSave();
        save.currentSector = 46;
        save.currentTile = 66;
        save.character = { ...save.character, starterCardsClaimed: true, wandererCooldowns: quietRoadCooldowns([46]) };
        await installUiAuditRuntime(page, save);
        const art = 'https://models.test/sector-models';
        await page.route(art + '/**', route => route.fulfill({ status: 404, body: '' }));
        await page.route('**/api/world/sector-layout', route => route.fulfill({ json: {
            obstaclesEnabled: true, playerGaitsEnabled: true, modelArtBase: art,
        } }));
        await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', '[10,20,30,40,45]'));
        // Everything that can stop the walker mid-step from outside the clock
        // (lib/continuous-world-controller.ts: window blur, a hidden page), with
        // page time, for the diagnostics attached when a measured step comes up short.
        await page.addInitScript(() => {
            const log: string[] = [];
            (window as unknown as { __walkEvents: string[] }).__walkEvents = log;
            for (const type of ['blur', 'focus', 'keydown', 'keyup', 'visibilitychange'])
                addEventListener(type, (event) => { if (log.length < 200) log.push(`${Math.round(performance.now())} ${type}${event instanceof KeyboardEvent ? ' ' + event.key : ''}`); }, true);
        });
        await page.clock.install();
        // A player with no model of their own wears the painted starter, which ships
        // with the game. Lose its motion pages too; its standing pose still loads.
        await page.route('**/sector-starters/**/*.json', route => route.fulfill({ status: 404, body: '' }));
        const missing = page.waitForResponse(response => /\/sector-starters\/(one|two)\/[a-f0-9]{64}\.json$/.test(new URL(response.url()).pathname) && response.status() === 404);
        await page.goto('/#/worldMap');
        const back = page.getByRole('button', { name: /Return to Sector 46/ });
        const canvas = page.locator('.continuous-world-map > canvas');
        await expect(back.or(canvas).first()).toBeVisible();
        await returnToTerrain(back);
        await missing;
        // The missing manifest can arrive while the world is still building its navigation.
        // The player is intentionally hidden until the controller has placed the figure.
        await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
        const marker = page.locator('[data-world-self]');
        // On CI's WebKit this has failed with the body "hidden" although every model
        // manifest 404'd and the standing figure loaded (PR #150, 2026-11-22). The
        // body's box comes from the marker, which the world controller sizes on its
        // first frame, so record the state that would say why before failing.
        await expect(marker.locator('.sector-avatar-body')).toBeVisible().catch(async (error: unknown) => {
            const state = await page.evaluate(() => {
                const box = (el: Element | null) => { const r = el?.getBoundingClientRect(); return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null; };
                const self = document.querySelector('[data-world-self]');
                const body = self?.querySelector('.sector-avatar-body') ?? null;
                const map = document.querySelector('.continuous-world-map');
                const canvas = map?.querySelector('canvas') ?? null;
                return {
                    marker: { box: box(self), className: self?.className, style: self?.getAttribute('style') },
                    body: { box: box(body), visibility: body ? getComputedStyle(body).visibility : null, display: body ? getComputedStyle(body).display : null },
                    sprite: { box: box(self?.querySelector('.sector-avatar-sprite') ?? null), visibility: self?.querySelector('.sector-avatar-sprite') ? getComputedStyle(self.querySelector('.sector-avatar-sprite')!).visibility : null },
                    world: { busy: map?.getAttribute('aria-busy'), status: document.querySelector('.continuous-world-status')?.textContent, x: canvas?.dataset.worldX, sector: canvas?.dataset.worldSector },
                    page: { visibility: document.visibilityState, now: Date.now(), perf: Math.round(performance.now()) },
                };
            }).catch((evaluateError: unknown) => ({ evaluateError: String(evaluateError) }));
            await test.info().attach('world-self-state', { body: JSON.stringify(state, null, 2), contentType: 'application/json' });
            throw error;
        });
        await expect(marker).not.toHaveClass(/has-sector-model/);
        const run = page.getByRole('button', { name: 'Run', exact: true });
        await expect(run).toBeEnabled();
        await pauseWorldClock(page);
        // The walker paces itself on the answers to its world-move updates
        // (lib/world-move-pacing.ts): a slow answer lowers its rate, and too many
        // unanswered tiles hold it still. Those answers arrive over the real
        // network while page time is frozen, so a reply landing late in the
        // measured window used to shorten the step on a busy runner. Advance a
        // frame at a time and let each in-flight update be answered first, the
        // round trip this assertion assumes.
        let movesInFlight = 0;
        const isMove = (request: Request) => request.method() === 'POST' && request.url().includes('/api/player/world-move');
        page.on('request', request => { if (isMove(request)) movesInFlight++; });
        const answered = (request: Request) => { if (isMove(request)) movesInFlight--; };
        page.on('requestfinished', answered);
        page.on('requestfailed', answered);
        // One sample per frame of what can stop the walker: CI's WebKit still came up
        // short (0.56 and 0.71 of a 0.8-tile run) after the replies were settled.
        let frames: unknown[] = [];
        const settleAndSample = () => page.evaluate(async () => {
            // Give the page two real task turns to apply a reply before sampling.
            // Keep both turns and the read in one browser call for each simulated frame.
            const turn = () => new Promise<void>(done => {
                const channel = new MessageChannel();
                channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); done(); };
                channel.port2.postMessage(0);
            });
            await turn();
            await turn();
            const world = document.querySelector<HTMLCanvasElement>('.continuous-world-map > canvas');
            const active = document.activeElement;
            return { t: Math.round(performance.now()), x: Number(world?.dataset.worldX), hasFocus: document.hasFocus(),
                active: active ? `${active.tagName.toLowerCase()}.${active.className}` : null,
                modal: Boolean(document.querySelector('[aria-modal=true],dialog[open]')),
                status: document.querySelector('.continuous-world-status')?.textContent ?? '' };
        });
        const advance = async (ms: number) => {
            for (let elapsed = 0; elapsed < ms; elapsed += 16) {
                await page.clock.runFor(Math.min(16, ms - elapsed));
                await expect.poll(() => movesInFlight, { timeout: 10_000 }).toBe(0);
                frames.push({ ...await settleAndSample(), inFlight: movesInFlight });
            }
        };
        const x = async () => Number(await canvas.getAttribute('data-world-x'));
        // The pacer's round trip is smoothed (each answer weighs 0.3), and the first
        // answer sets it outright. One slow answer while the page was still loading
        // keeps rate() under the run's share of full speed for several updates: CI's
        // WebKit then ran a uniform 0.47 or 0.65 of the 0.8 tiles, and delaying only
        // the first local reply by 1.5 s ran 0.44. That is the pacer doing its job on
        // a slow link, not the speed this test measures. Walk five updates left and
        // five back first, at the walk's pace (under the pacer's slowest rate, so
        // unaffected), so each answer, given while page time is frozen, settles the
        // estimate: ten answers shrink it to 3% of a first reply, which has taken
        // 5.4 s on a loaded CI runner. Each step runs frames only until an update
        // leaves, then answers it with page time held, so it adds a frame at most;
        // and it skips the per-frame sampling, which outran the test's time there.
        let acceptedMoves = 0, movesSent = 0;
        page.on('request', request => { if (isMove(request)) movesSent++; });
        page.on('response', response => {
            if (!isMove(response.request()) || !response.ok()) return;
            void response.json().then((body: { ok?: boolean }) => { if (body?.ok) acceptedMoves++; }, () => undefined);
        });
        const step = async () => {
            const sent = movesSent;
            for (let frame = 0; frame < 30 && movesSent === sent; frame++) await page.clock.runFor(16);
            await expect.poll(() => movesInFlight, { timeout: 10_000 }).toBe(0);
            await settleAndSample();
        };
        await canvas.focus();
        for (const key of ['ArrowLeft', 'ArrowRight']) {
            const target = acceptedMoves + 5;
            await page.keyboard.down(key);
            try {
                for (let steps = 0; acceptedMoves < target; steps++) {
                    if (steps >= 40) throw new Error(`pacer warm-up: ${acceptedMoves} movement updates answered after ${steps} steps ${key}`);
                    await step();
                }
            } finally {
                await page.keyboard.up(key);
            }
            await step();
        }
        for (const gait of ['walk', 'run'] as const) {
            if (gait === 'run') await run.evaluate(button => button.click());
            await expect(run).toHaveAttribute('aria-pressed', String(gait === 'run'));
            await canvas.focus();
            await page.keyboard.down('ArrowRight');
            try {
                frames = [];
                await advance(16);
                const start = await x();
                await advance(160);
                // Road nodes sit at every tile centre here, and a stride ends at one, so
                // the frame that reaches a node walks only the rest of its segment (27 of
                // a run frame's 80 thousandths). A 0.8-tile run crosses one unless it
                // starts just past a node, so where the warm-up left the walker used to
                // decide this check. Measure the speed over the frames that don't end on
                // a node instead, and allow one such frame a window.
                const xs = (frames as { x: number }[]).map(frame => frame.x);
                const atNode = (at: number) => Math.abs(at - .5 - Math.round(at - .5)) < 1e-6;
                const strides = xs.slice(1).map((at, i) => ({ dx: at - xs[i], node: atNode(at) }));
                const kept = strides.filter(stride => !stride.node);
                expect(xs[0]).toBe(start);
                expect(strides.length - kept.length, 'measured frames that ended on a road node').toBeLessThanOrEqual(1);
                const moved = kept.reduce((sum, stride) => sum + stride.dx, 0) * strides.length / kept.length;
                const expected = playerGaitTilesPerSecond[gait] * .16;
                // toBeCloseTo(_, 1) passes within 0.05; record the evidence first when it won't.
                if (Math.abs(moved - expected) >= 0.05) {
                    const events = await page.evaluate(() => (window as unknown as { __walkEvents?: string[] }).__walkEvents ?? []);
                    await test.info().attach(`walk-frames-${gait}`, { body: JSON.stringify({ gait, start, moved, expected, frames, events }, null, 2), contentType: 'application/json' });
                }
                expect(moved).toBeCloseTo(expected, 1);
            } finally {
                await page.keyboard.up('ArrowRight');
            }
            await advance(200);
        }
    });
    test("a moving NPC holds its planted pose during a delayed movement sheet and restores its animation",async({page},info)=>{
        test.setTimeout(90_000);
        const revision=paintedVersions.patrol;
        let resume!:()=>void;
        const gate=new Promise<void>(ok=>{resume=ok;});
        let held: {position: string; painted: boolean}[] = [];
        const delayedIndex = "**/world-figures/painted/motion*/patrol.webp*";
        await page.route(delayedIndex,async route=>{
            // Start at the first painted frame of the blocked request. Waiting
            // for locator round trips can use up the entire departure grace.
            held = await page.evaluate(async () => {
                const samples: {position: string; painted: boolean}[] = [];
                let started: number | undefined;
                do {
                    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
                    const actor = document.querySelector<HTMLElement>('[data-life-resident="pilot-patrol"]');
                    const painted = actor?.classList.contains('has-sector-model') ?? false;
                    if (started === undefined && !painted) continue;
                    started ??= performance.now();
                    samples.push({position: actor?.style.transform ?? '', painted});
                } while (started === undefined || performance.now() - started < 350 || samples.length < 3);
                return samples;
            });
            await gate;
            await route.continue();
        });
        const save=uiAuditSave();save.currentSector=46;save.currentTile=70;
        save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
        const runtime=await installUiAuditRuntime(page,save);
        await page.route("**/api/world/sector-layout",route=>route.fulfill({json:{obstaclesEnabled:true,modelArtBase:artBase || "https://models.test/sector-models"}}));
        await installPilotResidents(page,46,Date.now,"clear",["patrol"],{tile:64,repeat:16000,
            frames:[[0,64],[4000,65],[8000,53],[12000,65],[16000,64]]});
        await page.addInitScript(()=>localStorage.setItem("legacyRumors.seen.v1:auditninja","[10,20,30,40,45]"));
        try{
            await expectUiAuditBoot(page,runtime,"worldMap");
            const back=page.getByRole("button",{name:/Return to Sector 46/}),canvas=page.locator(".continuous-world-map > canvas");
            await expect(back.or(canvas).first()).toBeVisible({timeout:60_000});
            await returnToTerrain(back);
            const actor=page.locator('[data-life-resident="pilot-patrol"]'),figure=actor.locator('.sector-model-figure');
            await expect(actor).toHaveClass(/has-sector-model/,{timeout:25_000});
            await expect.poll(()=>held.length,{timeout:20_000}).toBeGreaterThanOrEqual(3);
            await expect(figure).toHaveAttribute("data-clip","idle");
            expect(held.every(sample => sample.painted)).toBe(true);
            expect(held[0].position).toMatch(/^translate\(/);
            expect(new Set(held.map(sample => sample.position)).size).toBe(1);
            await page.screenshot({path:info.outputPath('npc-held-pose.png')});
            resume();
            await expect(actor).toHaveClass(/has-sector-model/,{timeout:10_000});
            // The shared route clock keeps advancing during a download. A restored
            // figure must face its current ground travel, rather than the old request.
            let directionSamples:{visible:boolean;gait?:string;frame?:string;facing?:string;expectedFacing:number;distance:number}[]=[];
            try{
                await expect.poll(async()=>{
                    directionSamples=await actor.evaluate(async element=>{
                        const position=()=>{
                            const match=element.style.transform.match(/^translate\(([-.\d]+)px,\s*([-.\d]+)px\)/);
                            if(!match)throw Error('Missing ground transform');
                            return {x:Number(match[1]),y:Number(match[2])};
                        };
                        let previous=position();const samples=[];
                        for(let n=0;n<12;n++){
                            await new Promise(ok=>setTimeout(ok,50));
                            const next=position(),dx=next.x-previous.x,dy=next.y-previous.y;
                            const sprite=element.querySelector<HTMLElement>('.sector-model-figure');
                            samples.push({visible:element.classList.contains('has-sector-model'),gait:sprite?.dataset.gait,
                                frame:sprite?.dataset.frame,facing:sprite?.dataset.facing,
                                expectedFacing:(Math.round(Math.atan2(dx,dy)/(Math.PI/4))+8)%8,distance:Math.hypot(dx,dy)});
                            previous=next;
                        }
                        return samples;
                    });
                    const matched=directionSamples.filter(sample=>sample.visible&&sample.gait==='walk'&&sample.distance>.001
                        &&Number(sample.facing)===sample.expectedFacing);
                    return matched.length>=3&&new Set(matched.map(sample=>sample.frame)).size>=2;
                },{timeout:10_000,message:'Restored NPC poses must animate and match its actual travel direction'}).toBe(true);
            }finally{
                await writeFile(info.outputPath('npc-restored-direction.json'),JSON.stringify(directionSamples));
            }
            await page.screenshot({path:info.outputPath('npc-animation-restored.png')});
            await writeFile(info.outputPath('npc-delivery.json'),JSON.stringify({kind:"patrol",revision,delayedIndex,routeContinued:true,restoredFacingMatchesGround:true}));
        }finally{resume();}
    });
    for (const sharedStyle of ["C",undefined] as const) test("default starter peer uses "+(sharedStyle??"legacy A")+" running style",async ({page},info)=>{
        test.setTimeout(90_000);
        const kind="starter-one";
        const style=sharedStyle??"A";
        const save=uiAuditSave(); save.currentSector=46;save.currentTile=66;
        save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
        const runtime=await installUiAuditRuntime(page,save);
        await page.route("**/api/world/sector-layout",route=>route.fulfill({json:{
            obstaclesEnabled:true,playerGaitsEnabled:true,modelArtBase:artBase || "https://models.test/sector-models",
        }}));
        const world=worldPositionModel();let tile=64;
        await page.route("**/api/player/world-move**",route=>{
            if(!isWorldPositionRead(route.request()))return route.fallback();
            return route.fulfill({json:{ok:true,adopted:true,sector:46,tile:66,sequence:0,worldPosition:world.fallback(46,66),players:[{
                name:"Starter Scout",level:5,currentSector:46,tile,worldPosition:world.fallback(46,tile),movementSequence:tile,
                ...(sharedStyle?{gaitPresentation:{gait:"run",style:sharedStyle}}:{}),
                character:{avatarImage:"/starter-avatar-one.webp?v=2"},
            }]}});
        });
        await page.addInitScript(()=>localStorage.setItem("legacyRumors.seen.v1:auditninja","[10,20,30,40,45]"));
        await expectUiAuditBoot(page,runtime,"worldMap");
        const back=page.getByRole("button",{name:/Return to Sector 46/});
        const canvas=page.locator(".continuous-world-map > canvas");
        await expect(back.or(canvas).first()).toBeVisible({timeout:60_000});
        await returnToTerrain(back);
        const peer=page.locator(".continuous-world-peer").filter({hasText:"Starter Scout"});
        const sprite=peer.locator(".sector-model-figure");
        await expect(sprite).toHaveAttribute("data-clip","idle",{timeout:15_000});
        const {revision,sheet:expectedRun}=await expectStarterArtwork(page,sprite,kind);
        await expect(peer).toHaveClass(/has-sector-model/);
        expect(await page.evaluate(()=>matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(false);
        tile=70;
        await expect(sprite).toHaveAttribute("data-facing","2",{timeout:15_000});
        await expect(sprite).toHaveAttribute("data-clip","run",{timeout:15_000});
        await expect(sprite).toHaveAttribute("data-gait","run");
        await expect(sprite).toHaveAttribute("data-sheet","/sector-starters/one/"+expectedRun);
        const first=await sprite.getAttribute("data-frame");
        await expect.poll(()=>sprite.getAttribute("data-frame")).not.toBe(first);
        const evidence=info.outputPath("default-peer-style.json");
        await writeFile(evidence,JSON.stringify({kind,revision,sharedStyle:sharedStyle??null,resolvedStyle:style,expectedRun}));
        await info.attach("default-peer-style",{path:evidence,contentType:"application/json"});
    });
    const fittedPlayers = roster ?? {upload:{assetId:uploadId,version:process.env.SECTOR_MODEL_TEST_MOTION_VERSION ?? ""}};
    for (const profile of [
        {memory:4,saveData:false,tier:"styles1x"},
        {memory:8,saveData:true,tier:"styles1x"},
        {memory:8,saveData:false,tier:"styles"},
    ] as const) test(`equipped gait pages use ${profile.tier} at ${profile.memory} GiB with Save-Data ${profile.saveData}`, async ({page}) => {
        const model=roster?.Raccoon ?? Object.values(fittedPlayers)[0];
        test.skip(!model?.assetId || !model?.version || !artBase,"Mount a fitted player package");
        const folder=resolve(content,"players",model.assetId);
        const manifest=JSON.parse(await readFile(resolve(folder,model.version+".json"),"utf8"));
        test.skip(!manifest.styles1x,"Requires a two-tier player package");
        await page.addInitScript(({memory,saveData})=>{
            Object.defineProperty(navigator,"deviceMemory",{configurable:true,value:memory});
            Object.defineProperty(navigator,"connection",{configurable:true,value:{saveData}});
        },profile);
        // Read both immutable streams independently of the client tier selector.
        const streams=await Promise.all((["styles1x","styles"] as const).map(async tier=>{
            const index=JSON.parse(gunzipSync(await readFile(resolve(folder,manifest[tier].C[2]))).toString());
            return index.pages[index.clips["player-run"].file].file as string;
        }));
        expect(streams[0]).not.toBe(streams[1]);
        const standard=profile.tier==="styles1x";
        const prefix=artBase+"/players/"+model.assetId+"/";
        const {canvas,actor}=await enterEquippedSector(page,"AuditNinja",model,"C");
        await page.getByRole("button",{name:"Run",exact:true}).click();
        await canvas.focus();
        await page.keyboard.down("ArrowRight");
        try {
            await expect(actor).toHaveAttribute("data-clip","run",{timeout:15_000});
            await expect(actor).toHaveAttribute("data-sheet",prefix+streams[standard?0:1]);
            expect(receivedModelObjects.get(page)?.has(prefix+streams[standard?1:0])).toBe(false);
        } finally { await page.keyboard.up("ArrowRight"); }
    });
    if (process.env.SECTOR_MODEL_TURN_REVIEW) {
        for (const [name, model] of Object.entries(fittedPlayers)) {
            test(name+" faces the chosen road at once and steps off without a planted turn", async ({page},info) => {
                test.setTimeout(90_000);
                const {canvas, actor} = await enterEquippedSector(page,name,model,"A",64);
                const capture = Boolean(process.env.SECTOR_MODEL_CAPTURE) && info.project.name==="chromium-desktop";
                if (capture) {
                    await writeFile(info.outputPath("framing.json"),JSON.stringify({
                        actor:await actor.boundingBox(), sector:await canvas.boundingBox(), name,
                    }));
                    await page.screencast.start({path:info.outputPath("turns.webm"),size:page.viewportSize()!});
                    await page.waitForTimeout(350);
                }
                await canvas.focus();
                for (const [key, end] of [
                    ["ArrowRight",2], ["ArrowLeft",6], ["ArrowUp",4], ["ArrowDown",0],
                ] as const) {
                    const origin = await canvas.evaluate(el=>[el.dataset.worldX,el.dataset.worldY]);
                    await actor.evaluate(el => {
                        const clips: string[] = [];
                        const observer = new MutationObserver(() => {
                            const clip = el.getAttribute("data-clip")!;
                            if (clips.at(-1) !== clip) clips.push(clip);
                            el.setAttribute("data-step-clips",clips.join(","));
                            if (clip === "idle") observer.disconnect();
                        });
                        el.removeAttribute("data-step-clips");
                        observer.observe(el,{attributes:true,attributeFilter:["data-clip"]});
                    });
                    await page.keyboard.down(key);
                    try {
                        // A single contact can fit between two browser polls.
                        await expect(actor).toHaveAttribute("data-step-clips",/^start-(walk|run)(,|$)/,{timeout:10_000});
                        await expect(actor).toHaveAttribute("data-facing",String(end));
                    } finally { await page.keyboard.up(key); }
                    await expect(actor).toHaveAttribute("data-clip","idle",{timeout:10_000});
                    await expect(actor).toHaveAttribute("data-facing",String(end));
                    expect(await actor.getAttribute("data-step-clips")).toMatch(/^start-(walk|run),/);
                    expect(await actor.getAttribute("data-step-clips")).not.toContain("pivot");
                    expect(await canvas.evaluate(el=>[el.dataset.worldX,el.dataset.worldY])).not.toEqual(origin);
                    if (capture) await page.waitForTimeout(300);
                }
                if (capture) await page.screencast.stop();
                await info.attach("equipped-sector-turns",{body:await page.locator(".continuous-world-map").screenshot(),contentType:"image/png"});
            });
        }
    }
    if (process.env.SECTOR_MODEL_DIRECTION_REVIEW) {
        const headings = [
            {key:"ArrowDown", facing:0, dx:0, dy:1}, {key:"ArrowRight", facing:2, dx:1, dy:0},
            {key:"ArrowUp", facing:4, dx:0, dy:-1}, {key:"ArrowLeft", facing:6, dx:-1, dy:0},
        ];
        for (const [name, model] of Object.entries(fittedPlayers)) for (const {key, facing, dx, dy} of headings) {
            test(name+" travels on the sector road with "+key, async ({page},info) => {
                test.setTimeout(90000);
                // The south road crosses the gate at column 5. Column 4 ends at its pillar.
                // Column 6 has a clear approach north and a full road across the plaza.
                const {canvas, actor} = await enterEquippedSector(page,name,model,"C",dy > 0 ? 65 : 66);
                await canvas.focus();
                const position = () => canvas.evaluate(el => ({x:Number(el.dataset.worldX),y:Number(el.dataset.worldY)}));
                await page.keyboard.down(key);
                try {
                    for (const gait of ["walk","run"]) {
                        if (gait === "run") await page.getByRole("button",{name:"Run",exact:true}).click();
                        await expect(actor).toHaveAttribute("data-clip",gait,{timeout:15000});
                        await expect(actor).toHaveAttribute("data-facing",String(facing));
                        await expect(actor).toHaveAttribute("data-sheet",/[a-f0-9]{64}\.264$/);
                        const start = await position();
                        await expect.poll(async () => {
                            const p = await position();
                            return (p.x-start.x)*dx+(p.y-start.y)*dy;
                        }, {intervals:[50],timeout:3000}).toBeGreaterThan(.12);
                        const end = await position();
                        expect(Math.abs((end.x-start.x)*dy-(end.y-start.y)*dx)).toBeLessThan(.01);
                        await info.attach(gait,{body:JSON.stringify({facing,start,end,version:model.version}),contentType:"application/json"});
                    }
                } finally { await page.keyboard.up(key); }
                await expect(actor).toHaveAttribute("data-clip","idle",{timeout:10000});
                await expect(actor).toHaveAttribute("data-facing",String(facing));
            });
        }
    }
    for (const [name,{assetId,version}] of Object.entries(fittedPlayers))
    for (const style of ["A","B","C"] as const) test(name+" fitted foot lands through its authored stop on key release, style "+style, async ({page},info)=>{
        const capture = Boolean(process.env.SECTOR_MODEL_CAPTURE) && info.project.name === 'chromium-desktop';
        test.skip(!assetId || !version,"Mount a completed movement revision");
        test.setTimeout(100_000);
        const folder=resolve(content,"players",assetId!);
        const manifest=JSON.parse(await readFile(resolve(folder,version+".json"),"utf8"));
        test.skip(manifest.format!=="sector-motion-v2","This revision contains steady gaits only");
        const {clips,prefix,mapWidth}=await equippedBank(page,folder,manifest,style,2);
        const account = roster ? name : "AuditNinja";
        // Leave enough road for the touch walk, the second tap, and a full
        // stride. At the default phone zoom the camera may show just two
        // tiles beyond the keyboard stop. Direction tests keep the default.
        if (info.project.use.hasTouch)
            await page.addInitScript(()=>localStorage.setItem("sj:world-zoom","0.56"));
        const {canvas,actor}=await enterEquippedSector(page,account,{assetId,version},style);
        const label=page.locator("[data-world-self] .sector-self-label");
        await expect(label).toBeVisible();
        await expect(label).toHaveText(account);
        await actor.evaluate(el=>{
            const shown:string[]=[];
            const samples: [string,number,number][]=[];
            const world=document.querySelector<HTMLCanvasElement>(".continuous-world-map > canvas")!;
            const record=()=>{
                const clip=el.getAttribute("data-clip")!;
                if (/^(stop|brake)-run-/.test(clip)) samples.push([clip,Number(el.getAttribute("data-frame")),Number(world.dataset.worldX)]);
                if (samples.length && clip==="idle") {
                    el.setAttribute("data-release-path",JSON.stringify({samples,end:Number(world.dataset.worldX)}));
                } else requestAnimationFrame(record);
            };
            requestAnimationFrame(record);
            new MutationObserver(()=>{
                const clip=el.getAttribute("data-clip");
                if(clip && shown.at(-1)!==clip){shown.push(clip);el.setAttribute("data-observed",shown.join(","));}
            }).observe(el,{attributes:true,attributeFilter:["data-clip"]});
        });
        await page.getByRole("button",{name:"Run",exact:true}).click();
        await canvas.focus();
        if (capture) {
            await writeFile(info.outputPath("world-crop.json"), JSON.stringify(await canvas.boundingBox()));
            await page.screencast.start({path:info.outputPath("world-contact.webm"),size:page.viewportSize()!});
        }
        await page.keyboard.down("ArrowRight");
        try {
            await expect(actor).toHaveAttribute("data-clip","run",{timeout:15000});
            await expect(actor).toHaveAttribute("data-facing","2");
            if (capture) await page.waitForTimeout(1500);
        } finally { await page.keyboard.up("ArrowRight"); }
        await expect(actor).toHaveAttribute("data-observed",/^(idle,)?start-run,run,(stop|brake)-run-\d+,idle/,{timeout:8000});
        await expect(actor).toHaveAttribute("data-release-path",/.+/);
        const path=JSON.parse((await actor.getAttribute("data-release-path"))!) as {samples:[string,number,number][];end:number};
        await info.attach("fitted-release-path",{body:JSON.stringify(path),contentType:"application/json"});
        await info.attach("sector-presentation",{body:await canvas.evaluate(el=>
            el.parentElement?.classList.contains("world-light-effects") ? "light effects" : "full effects"
        ),contentType:"text/plain"});
        const landing = clips[prefix+path.samples[0][0]];
        if (manifest.home?.vanguard && manifest.styles.A[2] === manifest.styles.B[2] && landing.count === 1) {
            // A portrait keeps the exact foot in contact for 65 ms, then returns to idle.
            // Verify every possible transition, including the actual release, on the same page.
            const stride = clips[prefix+"run"];
            expect(stride.count).toBe(8);
            for (let entry = 0; entry < stride.count; entry++) {
                expect(clips[prefix+"brake-run-"+entry]).toMatchObject({
                    source:prefix+"run", target:"idle", entry, file:stride.file,
                    firstCell:stride.firstCell+entry, count:1, period:.065, times:[0], travel:[0],
                });
            }
            expect(path.samples.length).toBeGreaterThan(0);
            for (const [name,cell,x] of path.samples) {
                expect(name).toBe("brake-run-"+landing.entry);
                expect(cell).toBe(0);
                expect(x).toBeCloseTo(path.end,5);
            }
        } else {
            expect(new Set(path.samples.map(s=>s[1])).size).toBeGreaterThan(2);
        }
        for (const [name,cell,x] of path.samples) {
            const clip=clips[prefix+name];
            const remaining=(i:number)=>{
                const t=clip.times[i]/clip.period;
                return clip.travel.at(-1)-clip.travel[i]+(clip.correction?.[0]??0)*(1-t*t*(3-2*t));
            };
            const observed=(path.end-x)*mapWidth/12/WORLD_FIGURE_SCALE;
            expect(observed).toBeLessThanOrEqual(remaining(cell)+.05);
            expect(observed).toBeGreaterThanOrEqual(remaining(Math.min(cell+1,clip.count-1))-.05);
        }
        await expect(actor).toHaveAttribute("data-sheet",/[a-f0-9]{64}\.264$/);
        await page.keyboard.down("ArrowRight");
        try {
            await expect(actor).toHaveAttribute("data-clip","run",{timeout:15000});
            await page.keyboard.down("ArrowLeft");
            await page.keyboard.up("ArrowRight");
            await expect(actor).toHaveAttribute("data-facing","6",{timeout:10000});
            await expect(actor).toHaveAttribute("data-clip","run",{timeout:10000});
            await expect(actor).toHaveAttribute("data-observed",/run,(stop|brake)-run-[0-9]+,idle,start-run,run$/);
        } finally {
            await page.keyboard.up("ArrowRight");
            await page.keyboard.up("ArrowLeft");
        }
        await expect(actor).toHaveAttribute("data-clip","idle",{timeout:10000});
        if (capture) {
            await page.waitForTimeout(400);
            await page.screencast.stop();
        }
        const painted = await actor.screenshot();
        const ground = await actor.screenshot({style:".sector-model-frame { visibility:hidden !important }"});
        const coverage = await page.evaluate(async ([before, after])=>{
            async function pixels(png:string) {
                const image=new Image(); image.src="data:image/png;base64,"+png; await image.decode();
                const canvas=document.createElement("canvas"); canvas.width=image.width; canvas.height=image.height;
                const ctx=canvas.getContext("2d")!; ctx.drawImage(image,0,0);
                return ctx.getImageData(0,0,canvas.width,canvas.height).data;
            }
            const [a,b]=await Promise.all([pixels(before),pixels(after)]);
            let different=0;
            for (let i=0;i<a.length;i+=4) {
                if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>35) different++;
            }
            return different/(a.length/4);
        },[painted.toString("base64"),ground.toString("base64")] as const);
        expect(coverage).toBeGreaterThan(.08);
        await info.attach("visible-pixel-coverage",{body:String(coverage),contentType:"text/plain"});
        if (capture) {
            await page.waitForTimeout(600);
            await actor.screenshot({path:info.outputPath("equipped-idle.png")});
            await writeFile(info.outputPath("paint.json"),JSON.stringify(await actor.evaluate(async el=>{
                const style=getComputedStyle(el);
                const image=el.querySelector("canvas")!;
                const c=document.createElement("canvas");c.width=image.width;c.height=image.height;
                const ctx=c.getContext("2d")!;ctx.drawImage(image,0,0);
                const pixels=ctx.getImageData(0,0,c.width,c.height).data;
                return {style:el.getAttribute("style"),client:el.getBoundingClientRect().toJSON(),
                    display:style.display,visibility:style.visibility,sheet:[image.width,image.height],
                    opaque:pixels.filter((n,i)=>i%4===3&&n>127).length};
            })));
        }
        if (info.project.use.hasTouch) await tapWalkThenRun(page,canvas,actor);
        await info.attach("visible-motion",{body:(await actor.getAttribute("data-observed"))!,contentType:"text/plain"});
    });
    test("a nearby player displays its equipped revision, walks and returns to its starter on unequip", async ({page}, info)=>{
        const assetId=process.env.SECTOR_MODEL_TEST_PLAYER_ID, version=process.env.SECTOR_MODEL_TEST_MOTION_VERSION;
        test.skip(!assetId || !version,"Mount a fitted player package");
        const save=uiAuditSave();
        save.currentSector=46; save.currentTile=66;
        save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
        await installUiAuditRuntime(page,save);
        await page.route("**/api/world/sector-layout",route=>route.fulfill({json:{
            obstaclesEnabled:true,playerGaitsEnabled:true,modelArtBase:artBase,
        }}));
        const world=worldPositionModel(), here=world.fallback(46,66);
        const manifest=JSON.parse(await readFile(resolve(content,"players",assetId!,version+".json"),"utf8"));
        // The peer walks east from FROM to WALK_TO, then the sprint packet sends it running
        // on to RUN_TO, all along row 5. Peers are polled every 2 s and replayed at the
        // player walk pace, so the walk leg must outlast a poll for the sprint packet to
        // land mid-walk. Seven tiles give it over three seconds at the player walk pace.
        const FROM=60, WALK_TO=67, RUN_TO=71;
        let equipped=true, tile=FROM, atSprintUpdate: number | undefined, walkIssuedAt: number | undefined;
        const peer=page.locator(".continuous-world-peer").filter({hasText:"Test Scout"});
        const markerX=()=>peer.evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
        await page.route("**/api/player/world-move**",async route=>{
            if(!isWorldPositionRead(route.request())) return route.fallback();
            if (tile===WALK_TO && walkIssuedAt===undefined) walkIssuedAt=await page.evaluate(()=>performance.now());
            if (tile===RUN_TO && atSprintUpdate===undefined) atSprintUpdate=await markerX();
            return route.fulfill({json:{ok:true,adopted:true,sector:46,tile:66,sequence:0,worldPosition:here,players:[{
                name:"Test Scout",level:5,currentSector:46,tile,worldPosition:world.fallback(46,tile),
                movementSequence:tile,gaitPresentation:{gait:tile===RUN_TO?"run":"walk",style:"C"},
                character:{avatarImage:"/starter-avatar-two.webp?v=2",...(equipped?{playerModel:{assetId,version}}:{})},
            }]}});
        });
        await page.addInitScript(()=>localStorage.setItem("legacyRumors.seen.v1:auditninja","[10,20,30,40,45]"));
        await page.goto("/#/worldMap");
        const back=page.getByRole("button",{name:/Return to Sector 46/});
        const canvas=page.locator(".continuous-world-map > canvas");
        await expect(back.or(canvas).first()).toBeVisible({timeout:60000});
        await returnToTerrain(back);
        const sprite=peer.locator(".sector-model-figure");
        await expect(sprite).toHaveAttribute("data-clip","idle",{timeout:15000});
        const start=await markerX();
        // The peer layer spans the whole sector, including the tiles outside a phone's viewport.
        const tileWidth=await page.locator(".continuous-world-peers").evaluate(el=>el.clientWidth/12);
        await sprite.evaluate(el=>{
            const firstRun=new MutationObserver(()=>{
                if (el.getAttribute("data-gait")!=="run") return;
                if (!el.hasAttribute("data-first-run-x")) {
                    const x=new DOMMatrixReadOnly(getComputedStyle(el.parentElement!).transform).m41;
                    el.setAttribute("data-first-run-x",String(x));
                    el.setAttribute("data-first-run-time",String(performance.now()));
                }
                if (el.getAttribute("data-clip")==="run") {
                    el.setAttribute("data-observed-run","true");
                    firstRun.disconnect();
                }
            });
            firstRun.observe(el,{attributes:true,attributeFilter:["data-gait","data-clip"]});
        });
        const eastIndex=(await pilotStyles(page,manifest)).C[2];
        const ninjaFacing=page.waitForRequest(request=>request.url().endsWith(eastIndex));
        tile=WALK_TO;
        await ninjaFacing;
        tile=RUN_TO;
        await expect(sprite).toHaveAttribute("data-facing","2",{timeout:10000});
        await expect(sprite).toHaveAttribute("data-observed-run","true",{timeout:20000});
        const firstRunX=Number(await sprite.getAttribute("data-first-run-x"));
        expect(atSprintUpdate).toBeDefined();
        const receivedAt=(atSprintUpdate!-start)/tileWidth, ranAt=(firstRunX-start)/tileWidth;
        const elapsedToRunMs=Number(await sprite.getAttribute("data-first-run-time")) - walkIssuedAt!;
        const observation=JSON.stringify({receivedAt,ranAt,elapsedToRunMs,tileWidth,version,assetId});
        const observationPath=info.outputPath("peer-gait.json");
        await writeFile(observationPath,observation);
        await info.attach("observed-peer-gait",{path:observationPath,contentType:"application/json"});
        // The sprint arrived before the walk leg ended, the run began only at its corner,
        // and it began before the run leg ended (same margins as the 2-tile original).
        const walkLeg=WALK_TO-FROM, wholeRoute=RUN_TO-FROM;
        expect(receivedAt).toBeLessThan(walkLeg-.2);
        expect(ranAt).toBeGreaterThanOrEqual(walkLeg-.02);
        expect(ranAt).toBeLessThanOrEqual(wholeRoute+.01);
        await expect(peer).toHaveClass(/has-sector-model/);
        equipped=false;
        await expectStarterArtwork(page,sprite,"starter-two");
        await expect(peer).toHaveClass(/has-sector-model/);
    });
    test("a delayed facing page allows travel on the held pose and restores the fitted sprite", async ({page})=>{
        test.setTimeout(100_000);
        const assetId=process.env.SECTOR_MODEL_TEST_PLAYER_ID,version=process.env.SECTOR_MODEL_TEST_MOTION_VERSION;
        test.skip(!assetId || !version,"Mount a fitted player package");
        const root=JSON.parse(await readFile(resolve(content,"players",assetId!,version+".json"),"utf8"));
        const {clips,prefix}=await equippedBank(page,resolve(content,"players",assetId!),root,"A",2);
        const contact=clips[prefix+"start-walk"];
        const save=uiAuditSave(); save.currentSector=46; save.currentTile=66;
        save.character={...save.character,starterCardsClaimed:true,playerModel:{assetId,version},
            wandererCooldowns:quietRoadCooldowns([46])};
        await installUiAuditRuntime(page,save);
        await page.route("**/api/world/sector-layout",route=>route.fulfill({json:{
            obstaclesEnabled:true,playerGaitsEnabled:true,modelArtBase:artBase,
        }}));
        let resume!:()=>void, requested=false;
        const gate=new Promise<void>(resolve=>{resume=resolve;});
        const styles=await pilotStyles(page,root);
        await page.route("**/"+styles.A[2],async route=>{requested=true;await gate;await route.continue();});
        await page.addInitScript(()=>localStorage.setItem("legacyRumors.seen.v1:auditninja","[10,20,30,40,45]"));
        await page.goto("/#/worldMap");
        const canvas=page.locator(".continuous-world-map > canvas");
        const back=page.getByRole("button",{name:/Return to Sector 46/});
        await expect(back.or(canvas).first()).toBeVisible({timeout:60000});
        await returnToTerrain(back);
        const marker=page.locator("[data-world-self]"), actor=marker.locator(".sector-model-figure");
        await expect(actor).toHaveAttribute("data-clip","idle",{timeout:15000});
        await canvas.focus();
        await page.keyboard.down("ArrowRight");
        try {
            // Focusing the canvas can prefetch the facing before the first keydown.
            await expect.poll(()=>requested).toBe(true);
            const start=Number(await canvas.getAttribute("data-world-x"));
            await expect.poll(async()=>Number(await canvas.getAttribute("data-world-x"))-start,{timeout:3000}).toBeGreaterThan(.04);
            // Travel went ahead without the page, and the standing pose stayed up.
            await expect(marker).toHaveClass(/has-sector-model/);
            await actor.evaluate(el=>{
                const observer=new MutationObserver(()=>{
                    el.setAttribute("data-first-restored",el.getAttribute("data-clip")!);
                    observer.disconnect();
                });
                observer.observe(el,{attributes:true,attributeFilter:["data-clip"]});
            });
            resume();
            await expect(actor).toHaveAttribute("data-facing","2");
            if (contact?.count===1 && contact.file===clips[prefix+"walk"].file)
                await expect(actor).toHaveAttribute("data-first-restored","start-walk");
        } finally { resume(); await page.keyboard.up("ArrowRight"); }
        await expect(actor).toHaveAttribute("data-clip","idle",{timeout:10000});
    });
    test("the first cardinal sprint steps off from a warmed start page", async ({page}) => {
        test.setTimeout(100_000);
        const model = roster?.Raccoon ?? fittedPlayers[Object.keys(fittedPlayers)[0]];
        test.skip(!model?.assetId || !model?.version || !artBase, "Mount a fitted player package");
        const folder = resolve(content, "players", model.assetId!);
        const manifest = JSON.parse(await readFile(resolve(folder, model.version! + ".json"), "utf8"));
        const east = await equippedBank(page,folder,manifest,"C",2);
        const start = east.pages[east.clips[east.prefix+"start-run"].file].file;
        let requests = 0;
        await page.route("**/" + start, route => {
            requests++;
            return route.continue();
        });
        const {canvas, actor} = await enterEquippedSector(page, "AuditNinja", model, "C");
        await expect(actor).toHaveAttribute("data-clip", "idle");
        // Choosing Run at rest warms the sprint starts in place of the walking ones.
        await page.getByRole("button", {name:"Run", exact:true}).click();
        await expect.poll(() => requests, {timeout:15000}).toBe(1);
        await actor.evaluate(el => {
            const shown: string[] = [];
            new MutationObserver(() => {
                const clip = el.getAttribute("data-clip");
                if (clip && shown.at(-1) !== clip) shown.push(clip);
                el.setAttribute("data-first-sprint", shown.join(","));
            }).observe(el, {attributes:true, attributeFilter:["data-clip"]});
        });
        await canvas.focus();
        await page.keyboard.down("ArrowRight");
        try {
            await expect(actor).toHaveAttribute("data-clip", "run", {timeout:15000});
            await expect(actor).toHaveAttribute("data-first-sprint", /^start-run,run$/);
            expect(requests).toBe(1);
        } finally { await page.keyboard.up("ArrowRight"); }
    });
    test("a delayed destination brake still lets a reversal show the sprint start", async ({page}, info) => {
        test.setTimeout(100_000);
        const model = roster?.Raccoon ?? fittedPlayers[Object.keys(fittedPlayers)[0]];
        test.skip(!model?.assetId || !model?.version || !artBase, "Mount a fitted player package");
        const folder = resolve(content, "players", model.assetId!);
        const manifest = JSON.parse(await readFile(resolve(folder, model.version! + ".json"), "utf8"));
        const west = await equippedBank(page,folder,manifest,"A",6);
        const startBrake = west.clips[west.brakeNames("start-run")[0]];
        expect(startBrake).toBeDefined();
        const pageFile = west.pages[startBrake!.file].file;
        const {canvas, actor} = await enterEquippedSector(page, "AuditNinja", model, "A");
        await page.getByRole("button", {name:"Run", exact:true}).click();
        await canvas.focus();
        await page.keyboard.down("ArrowRight");
        try {
            await expect(actor).toHaveAttribute("data-clip", "run", {timeout:15000});
            let requests = 0;
            await page.route("**/" + pageFile, async route => {
                requests++;
                // Without a planted turn the reversal only has the brake to load behind.
                await new Promise(resolve => setTimeout(resolve, 250));
                await route.continue();
            });
            await actor.evaluate(el => {
                const clips: string[] = [];
                new MutationObserver(() => {
                    const clip = el.getAttribute("data-clip");
                    if (clip && clips.at(-1) !== clip) clips.push(clip);
                    el.setAttribute("data-turn-clips", clips.join(","));
                }).observe(el, {attributes:true, attributeFilter:["data-clip"]});
            });
            await page.keyboard.down("ArrowLeft");
            await page.keyboard.up("ArrowRight");
            await expect(actor).toHaveAttribute("data-facing", "6", {timeout:15000});
            await expect(actor).toHaveAttribute("data-clip", "run", {timeout:15000});
            expect(requests).toBe(1);
            await expect(actor).toHaveAttribute("data-turn-clips", /idle,start-run,run$/);
            await info.attach("reversal-at-world-scale", {body:await canvas.locator("..").screenshot(), contentType:"image/png"});
        } finally {
            await page.keyboard.up("ArrowRight");
            await page.keyboard.up("ArrowLeft");
        }
        await expect(actor).toHaveAttribute("data-clip", "idle", {timeout:10000});
    });
    test("a cold braking page keeps navigation available and the restored run can visibly stop",async({page},info)=>{
        const assetId=process.env.SECTOR_MODEL_TEST_PLAYER_ID,version=process.env.SECTOR_MODEL_TEST_MOTION_VERSION;
        test.skip(!assetId || !version || !artBase,"Mount a fitted player package");
        const folder=resolve(content,'players',assetId!);
        const manifest=JSON.parse(await readFile(resolve(folder,version+'.json'),'utf8'));
        const bank=await equippedBank(page,folder,manifest,'A',2);
        const releases=bank.brakeNames('run');
        expect(releases.length).toBeGreaterThan(0);
        const brake=bank.pages[bank.clips[releases[0]].file].file;
        let resume!:()=>void,requested=false;
        const gate=new Promise<void>(resolve=>{resume=resolve;});
        await page.route('**/'+brake,async route=>{requested=true;await gate;await route.continue();});
        const {canvas,actor}=await enterEquippedSector(page,'AuditNinja',{assetId,version},'A');
        const marker=page.locator('[data-world-self]');
        await actor.evaluate((el,brakes)=>{
            const clips:string[]=[],frames=new Set<string>();
            const record=()=>{
                const clip=el.getAttribute('data-clip')!;
                if(clips.at(-1)!==clip)clips.push(clip);
                if(brakes.includes(clip)) {
                    if(!el.parentElement?.classList.contains('has-sector-model'))el.dataset.hiddenBrake='true';
                    frames.add(el.getAttribute('data-frame')!);
                }
                el.dataset.brakeProbe=JSON.stringify({clips,frames:[...frames]});
                requestAnimationFrame(record);
            };
            requestAnimationFrame(record);
        },releases.map(name=>name.slice(bank.prefix.length)));
        await page.getByRole('button',{name:'Run',exact:true}).click();
        await canvas.focus();await page.keyboard.down('ArrowRight');
        try {
            await expect.poll(()=>requested).toBe(true);
            const start=Number(await canvas.getAttribute('data-world-x'));
            await expect.poll(async()=>Number(await canvas.getAttribute('data-world-x'))-start,{timeout:3000}).toBeGreaterThan(.04);
            await expect(marker).toHaveClass(/has-sector-model/);
            resume();
            await expect(actor).toHaveAttribute('data-clip','run');
        } finally {resume();await page.keyboard.up('ArrowRight');}
        await expect(actor).toHaveAttribute('data-clip','idle',{timeout:10000});
        const probe=JSON.parse((await actor.getAttribute('data-brake-probe'))!);
        await info.attach('cold-brake-release',{body:JSON.stringify(probe),contentType:'application/json'});
        expect(probe.clips.slice(-3)).toEqual(['run',expect.any(String),'idle']);
        expect(releases).toContain(bank.prefix+probe.clips.at(-2));
        expect(probe.frames.length).toBeGreaterThan(2);
        expect(await actor.getAttribute('data-hidden-brake')).toBeNull();
        await expect(marker).toHaveClass(/has-sector-model/);
    });
    const profiles: Record<string,{assetId:string;version:string;starter?:string}> = {
        ...(roster ?? {upload:{assetId:uploadId,version:process.env.SECTOR_MODEL_TEST_PLAYER_VERSION ?? ""}}),
        ...Object.fromEntries(["starter-one","starter-two"].map(starter =>
            [starter,{assetId:"",version:npcRevisions.get(starter)!,starter}])),
    };
    for (const [name,reference] of Object.entries(profiles)) test(name+" all three running styles survive Settings and a world reload", async ({ page }, info) => {
        test.setTimeout(180_000);
        const {assetId:id, version,starter} = reference;
        test.skip(!starter && (!id || !version || !artBase), "Mount a completed player package");
        if (!starter) expect(id).toMatch(/^[0-9a-f]{32}$/);
        expect(version).toMatch(/^[0-9a-f]{64}$/);
        const folder = starter ?? "players/"+id;
        const manifest = starter ? (await paintedStarter(page,starter)).manifest :
            JSON.parse(await readFile(resolve(content, folder, version + ".json"), "utf8"));
        const fitted = manifest.format === "sector-motion-v2";
        const styles = ["A","B","C"] as const;
        const east = await Promise.all(styles.map(async style => {
            if (fitted) {
                const {pages,clips,prefix} = await equippedBank(page,resolve(content,folder),manifest,style,2);
                return {style,run:String(pages[clips[prefix+"run"].file].file),walk:String(pages[clips[prefix+"walk"].file].file)};
            }
            const bank = manifest.banks[2];
            if (starter) return {style,run:String(bank["player-run"].url),walk:String(bank["player-walk"].url)};
            return {style,run:String((style==="A" ? bank.run : bank["run"+style]).url),walk:String(bank.walk.url)};
        }));
        // Painted starters and portrait models can bind one authored stride to
        // all settings. Three-style uploads still need three distinct runs.
        const single = fitted && manifest.home?.vanguard && manifest.styles.A[2] === manifest.styles.B[2];
        if (single) {
            for (const tier of [manifest.styles,manifest.styles1x]) {
                expect(new Set(tier.A).size).toBe(8);
                expect(tier.B).toEqual(tier.A);
                expect(tier.C).toEqual(tier.A);
            }
        }
        expect(new Set(east.map(clips=>clips.run)).size).toBe(starter || single ? 1 : 3);
        const reported = new Set<string>();
        page.on("request", request => {
            if (request.method() !== "POST" || new URL(request.url()).pathname !== "/api/player/world-move") return;
            const gait = request.postDataJSON()?.gaitPresentation;
            if (gait) reported.add(gait.style + "/" + gait.gait);
        });
        const received = new Set<string>();
        page.on("response",response=>{if (response.ok()) received.add(response.url());});
        const modelBase = artBase+"/"+folder+"/";
        const save = uiAuditSave();
        const sector = Number(process.env.SECTOR_MODEL_REVIEW_SECTOR ?? 46);
        save.currentSector = sector;
        save.currentTile = Number(process.env.SECTOR_MODEL_REVIEW_TILE ?? 66);
        const account = roster ? name : "AuditNinja";
        save.character = { ...save.character, name:account, starterCardsClaimed: true,
            ...(starter ? {playerModel:undefined, avatarImage:"/starter-avatar-"+(starter==="starter-two"?"two":"one")+".webp?v=2"}
                : {playerModel: {assetId:id, version}}),
            wandererCooldowns: quietRoadCooldowns([sector]) };
        const runtime = await installUiAuditRuntime(page, save, false, account);
        await holdClearSkies(page, sector);
        await page.route("**/api/world/sector-layout", route => route.fulfill({json: {
            obstaclesEnabled:true, playerGaitsEnabled:true, modelArtBase:artBase || "https://models.test/sector-models"
        }}));
        await page.addInitScript(owner => localStorage.setItem("legacyRumors.seen.v1:"+owner.toLowerCase(), "[10,20,30,40,45]"), account);
        for (const {style,run:runFile,walk:walkFile} of east) {
            await page.goto("/?entry=preferences#/settings");
            const setting = page.getByLabel("Running style");
            await setting.selectOption(style);
            await page.reload();
            await expect(setting).toHaveValue(style);
            // Every style starts from the same tile. The key stays down longer on a slow machine, and three
            // runs in a row reached the shore, where nobody can run any further east.
            runtime.placeOnWorldTile(sector, Number(save.currentTile));
            await page.goto("/?entry=sector#/worldMap");
            expect(await page.evaluate(()=>matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(false);
            const back = page.getByRole("button", {name:new RegExp("Return to Sector "+sector+"\\b")});
            const canvas = page.locator(".continuous-world-map > canvas");
            await expect(back.or(canvas).first()).toBeVisible({timeout:60_000});
            await returnToTerrain(back);
            await expectClearSkies(page);
            const figure = page.locator("[data-world-self] .sector-model-figure");
            if (starter) await expectStarterArtwork(page,figure,starter);
            else await expect(figure).toHaveAttribute("data-sheet", fitted ? /[a-f0-9]{64}\.264$/ : new RegExp("/players/"+id+"/"));
            await expect(page.locator("[data-world-self]")).toHaveClass(/has-sector-model/);
            const run = page.getByRole("button", {name:"Run", exact:true});
            // Reloading Settings preserves the server's current run and refill.
            await expect(run).toHaveAttribute("data-run-state", "ready", {timeout: 40_000});
            await run.click();
            await expect(run).toHaveAttribute("data-run-state", "running");
            await canvas.focus();
            await page.keyboard.down("ArrowRight");
            try {
                if (fitted) {
                    await expect(figure).toHaveAttribute("data-clip","run");
                    await expect(figure).toHaveAttribute("data-facing","2");
                    expect(received.has(modelBase+runFile)).toBe(true);
                } else await expect(figure).toHaveAttribute("data-sheet", new RegExp(runFile));
                await expect(figure).toHaveAttribute("data-gait", "run");
                if (starter) {
                    await expect(figure).toHaveAttribute("data-clip","run");
                    await expect(figure).toHaveAttribute("data-facing","2");
                    const first = await figure.getAttribute("data-frame");
                    await expect.poll(() => figure.getAttribute("data-frame")).not.toBe(first);
                }
                await expect.poll(() => reported.has(style + "/run")).toBe(true);
                const map = page.locator(".continuous-world-map");
                if (process.env.SECTOR_MODEL_CAPTURE === "1") {
                    await writeFile(info.outputPath("capture-"+style+".json"),JSON.stringify(await map.boundingBox()));
                    await page.screencast.start({path:info.outputPath("player-style-"+style+".webm"),size:page.viewportSize()!});
                    try {
                        await page.waitForTimeout(2100);
                        await expect(figure).toHaveAttribute("data-gait","run");
                    } finally { await page.screencast.stop(); }
                }
                await map.screenshot({path:info.outputPath("player-style-"+style+".png")});
                if (process.env.SECTOR_MODEL_TEST_ROSTER) {
                    await page.keyboard.up("ArrowRight");
                    await expect(figure).toHaveAttribute("data-gait","idle");
                    await run.click();
                    await canvas.focus();
                    await page.keyboard.down("ArrowRight");
                    await expect(figure).toHaveAttribute("data-gait","walk");
                    if (fitted) {
                        await expect(figure).toHaveAttribute("data-clip","walk");
                        expect(received.has(modelBase+walkFile)).toBe(true);
                    } else await expect(figure).toHaveAttribute("data-sheet", new RegExp(walkFile));
                }
            } finally { await page.keyboard.up("ArrowRight"); }
        }
    });
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test.describe(reducedMotion, () => {
        test.use({ contextOptions: { reducedMotion } });
        for (const fitted of [false,true]) test((fitted ? "equipped sample" : "player starter") +
            " follows walk and run controls across the painted map", async ({ page }, info) => {
            test.setTimeout(100_000);
            test.skip(fitted && !artBase, "Mount the fitted samples to test authored stops");
            const save = uiAuditSave();
            const reduced = reducedMotion === "reduce";
            const second = info.project.use.hasTouch ? !reduced : reduced;
            const kind = "starter-" + (second ? "two" : "one");
            const playerModel = fitted ? await fittedSample(page,kind) : undefined;
            save.currentSector = 46;
            save.currentTile = 66;
            save.character = { ...save.character, starterCardsClaimed: true, playerModel,
                avatarImage: second ? "/starter-avatar-two.webp?v=2" : "/api/img?id=avatar:custom",
                wandererCooldowns: quietRoadCooldowns([46]) };
            await installUiAuditRuntime(page, save);
            await holdClearSkies(page, 46);
            await page.route("**/api/world/sector-layout", route => route.fulfill({ json: {
                obstaclesEnabled: true, playerGaitsEnabled: true, modelArtBase: artBase || "https://models.test/sector-models" } }));
            await page.addInitScript(() => localStorage.setItem("legacyRumors.seen.v1:auditninja", "[10,20,30,40,45]"));
            await page.goto("/#/worldMap");
            const back = page.getByRole("button", { name: /Return to Sector 46/ });
            const canvas = page.locator(".continuous-world-map > canvas");
            await expect(back.or(canvas).first()).toBeVisible({ timeout: 60_000 });
            await returnToTerrain(back);
            await expectClearSkies(page);
            const layer = page.locator('[data-world-self] .sector-model-figure');
            await expect(layer).toBeVisible();
            if (playerModel) {
                const url = artBase + "/players/" + playerModel.assetId + "/" + playerModel.version + ".json";
                await expect.poll(() => receivedModelObjects.get(page)?.has(url)).toBe(true);
                await expect(layer).toHaveAttribute("data-sheet",/[a-f0-9]{64}\.264$/);
            } else await expectStarterArtwork(page,layer,kind);
            const header = playerModel && JSON.parse(await readFile(resolve(content,kind,playerModel.version+".json"),"utf8"));
            const east = header && await equippedBank(page,resolve(content,kind),header,"A",2);
            const clips = east?.clips;
            const mapWidth = east?.mapWidth ?? 1080;
            function authoredReleaseLimit(gait: "walk" | "run") {
                const cycle=clips[gait];
                const stops=Object.values(clips).filter((clip: unknown) => {
                    const c=clip as {source?:string;entryGait?:string;target?:string};
                    return (c.source ?? c.entryGait)===gait && c.target==="idle";
                }) as {entry:number;travel:number[];correction?:number[]}[];
                const contacts=stops.map(clip=>({clip,time:cycle.times?.[clip.entry] ?? cycle.period*clip.entry/cycle.count}))
                    .sort((a,b)=>a.time-b.time);
                expect(contacts.length).toBeGreaterThan(0);
                return Math.max(...contacts.map(({clip,time},i)=>{
                    const previous=i ? contacts[i-1].time : contacts.at(-1)!.time-cycle.period;
                    return (time-previous)*cycle.speed+clip.travel.at(-1)!-clip.travel[0]+(clip.correction?.[0] ?? 0);
                }));
            }
            const toggle = page.getByRole("button", {name:"Run",exact:true});
            const mapBounds = await canvas.boundingBox(), buttonBounds = await toggle.boundingBox();
            expect(mapBounds && buttonBounds && buttonBounds.x >= mapBounds.x && buttonBounds.y >= mapBounds.y
                && buttonBounds.y + buttonBounds.height <= mapBounds.y + mapBounds.height).toBeTruthy();
            const sample = () => canvas.evaluate(async el => {
                const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
                const start = await frame();
                let now = start;
                const samples: number[][] = [];
                let lastX = Number(el.dataset.worldX), lastY = Number(el.dataset.worldY), distance = 0;
                do {
                    const next = await frame();
                    const x = Number(el.dataset.worldX), y = Number(el.dataset.worldY);
                    const step = Math.hypot(x-lastX, y-lastY);
                    samples.push([next-now,step]); distance += step; now=next; lastX=x; lastY=y;
                } while (now-start < 1200);
                return {rate:distance*90*1000/(now-start),samples};
            });
            const rates: number[] = [];
            const releases: number[] = [];
            for (const running of [false,true]) {
                if (running) {
                    if (info.project.use.hasTouch) await toggle.tap();
                    else await toggle.click();
                }
                await expect(toggle).toHaveAttribute("aria-pressed",String(running));
                await canvas.focus();
                const startX = Number(await canvas.getAttribute("data-world-x"));
                await page.keyboard.down("ArrowRight");
                try {
                    await expect.poll(async () => Number(await canvas.getAttribute("data-world-x")) - startX).toBeGreaterThan(.04);
                    await expect(layer).toHaveAttribute("data-gait",reduced ? "idle" : running ? "run" : "walk");
                    const {rate,samples} = await sample();
                    await writeFile(info.outputPath((running ? "run" : "walk")+"-samples.json"),JSON.stringify(samples));
                    rates.push(rate);
                    // The average includes the start and any pause for art. The median
                    // frame also checks the speed the player actually sustains.
                    const tilesPerSecond = playerGaitTilesPerSecond[running ? 'run' : 'walk'];
                    const frameRates = samples.map(([ms, tiles]) => tiles * 1000 / ms).sort((a, b) => a - b);
                    const median = frameRates[Math.floor(frameRates.length / 2)];
                    expect(median).toBeGreaterThan(tilesPerSecond * .9);
                    expect(median).toBeLessThan(tilesPerSecond * 1.1);
                    const target = tilesPerSecond * 90;
                    expect(rate).toBeGreaterThan(target * .65);
                    expect(rate).toBeLessThan(target * 1.10);
                    await page.screenshot({path: info.outputPath((running ? "run" : "walk")+".png")});
                    if (process.env.SECTOR_MODEL_CAPTURE && !reduced && info.project.name.startsWith("chromium")) {
                        const view = page.viewportSize()!;
                        const name = running ? "run" : "walk";
                        const rect = await canvas.boundingBox();
                        await writeFile(info.outputPath(name+"-bounds.json"),JSON.stringify(rect));
                        await page.screencast.start({path:info.outputPath(name+".webm"),size:view});
                        try { await page.waitForTimeout(2100); } finally { await page.screencast.stop(); }
                        await expect(page.locator('[aria-modal=true],dialog[open]')).toHaveCount(0);
                        await expect(layer).toHaveAttribute("data-gait",name);
                    }
                } finally {
                    await canvas.evaluate((el, authored) => window.addEventListener("keyup", () => {
                        el.dataset.releaseX = el.dataset.worldX;
                        const actor=document.querySelector<HTMLElement>('[data-world-self] .sector-model-figure')!;
                        const samples:[string,number,number][]=[];
                        delete actor.dataset.starterReleasePath;
                        function record() {
                            const clip=actor.dataset.clip!;
                            if(clip.startsWith("stop-")) samples.push([clip,Number(actor.dataset.frame),Number(el.dataset.worldX)]);
                            if(samples.length && clip==="idle") actor.dataset.starterReleasePath=JSON.stringify({samples,end:Number(el.dataset.worldX)});
                            else requestAnimationFrame(record);
                        }
                        if(authored) requestAnimationFrame(record);
                    }, {once:true, capture:true}), fitted && !reduced);
                    await page.keyboard.up("ArrowRight");
                }
                const released = Number(await canvas.getAttribute("data-release-x"));
                await expect(layer).toHaveAttribute("data-gait","idle");
                // Reduced motion already shows idle while travelling. Sample ground travel independently.
                await expect(page.locator("[data-world-self]")).not.toHaveClass(/is-walking/);
                // A road node can briefly clear is-walking during an authored brake.
                if (!reduced) await expect(layer).toHaveAttribute("data-clip","idle");
                const stopped = Number(await canvas.getAttribute("data-world-x"));
                const glide = (stopped-released)*90;
                expect(glide).toBeGreaterThanOrEqual(0);
                // Portrait/reduced-motion braking uses the compact fallback. A fitted
                // sprite reaches its next authored contact before settling into idle.
                const releaseLimit=!fitted || reduced ? (running ? 8.034 : 3.224) : authoredReleaseLimit(running ? "run" : "walk") * 1080 / mapWidth * WORLD_FIGURE_SCALE;
                expect(glide).toBeLessThanOrEqual(releaseLimit + .1);
                if(fitted && !reduced) {
                    await expect(layer).toHaveAttribute("data-starter-release-path",/.+/);
                    const path=JSON.parse((await layer.getAttribute("data-starter-release-path"))!) as {samples:[string,number,number][];end:number};
                    expect(stopped).toBe(path.end);
                    expect(new Set(path.samples.map(s=>s[1])).size).toBeGreaterThan(2);
                    for(const [name,cell,x] of path.samples) {
                        const clip=clips[name];
                        const remaining=(i:number)=>{
                            const t=clip.times[i]/clip.period;
                            return clip.travel.at(-1)-clip.travel[i]+clip.correction[0]*(1-t*t*(3-2*t));
                        };
                        const observed=(path.end-x)*mapWidth/12/WORLD_FIGURE_SCALE;
                        expect(observed).toBeLessThanOrEqual(remaining(cell)+.05);
                        expect(observed).toBeGreaterThanOrEqual(remaining(Math.min(cell+1,clip.count-1))-.05);
                    }
                    await info.attach((running ? "run" : "walk")+"-authored-release",{body:JSON.stringify({limit:releaseLimit,glide,...path}),contentType:"application/json"});
                }
                releases.push(glide);
                await page.waitForTimeout(180);
                expect(Number(await canvas.getAttribute("data-world-x"))).toBe(stopped);
            }
            const report = info.outputPath("ground-speed.json");
            await writeFile(report, JSON.stringify({walk:rates[0],run:rates[1],releasePx:releases}));
            await info.attach("ground-speed", {path:report,contentType:"application/json"});
            if (info.project.name === "chromium-mobile" && fitted && !reduced) {
                const touch = await page.context().newCDPSession(page);
                const westBank=await equippedBank(page,resolve(content,kind),header,"A",6);
                const touchClips:Record<string,MotionClip>=westBank.clips;
                for (const ending of ["touchEnd","touchCancel"] as const) {
                    const {x,y} = await canvas.evaluate(el => {
                        const rect = el.getBoundingClientRect();
                        for (const fy of [.3,.7,.4,.6]) for (const fx of [.65,.35,.5]) {
                            const x = rect.left + rect.width*fx, y = rect.top + rect.height*fy;
                            if (document.elementFromPoint(x,y) === el) return {x,y};
                        }
                        throw new Error("No exposed map surface for the drag");
                    });
                    const start = Number(await canvas.getAttribute("data-world-x"));
                    await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
                    await touch.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:x-40,y}]});
                    await expect.poll(async () => start-Number(await canvas.getAttribute("data-world-x"))).toBeGreaterThan(.08);
                    await expect(layer).toHaveAttribute("data-gait","run");
                    await expect(layer).toHaveAttribute("data-facing","6");
                    await expect(page.locator('[data-world-self]')).toHaveClass(/has-sector-model/);
                    await canvas.evaluate((el,type) => {
                        delete el.dataset.releaseX;delete el.dataset.touchReleasePose;delete el.dataset.touchReleasePath;
                        el.addEventListener(type, () => {
                            const actor=document.querySelector<HTMLElement>('[data-world-self] .sector-model-figure')!;
                            el.dataset.releaseX=el.dataset.worldX;
                            el.dataset.touchReleasePose=JSON.stringify({type,clip:actor.dataset.clip,cell:Number(actor.dataset.frame)});
                            const samples:[string,number,number][]=[];
                            function record(){
                                const clip=actor.dataset.clip!;
                                if(clip.startsWith('stop-'))samples.push([clip,Number(actor.dataset.frame),Number(el.dataset.worldX)]);
                                if(samples.length && clip==='idle')el.dataset.touchReleasePath=JSON.stringify({samples,end:Number(el.dataset.worldX)});
                                else requestAnimationFrame(record);
                            }
                            requestAnimationFrame(record);
                        }, {once:true,capture:true});
                    }, ending === "touchEnd" ? "pointerup" : "pointercancel");
                    await touch.send("Input.dispatchTouchEvent",{type:ending,touchPoints:[]});
                    await expect(canvas).toHaveAttribute("data-touch-release-pose",/.+/);
                    const phase=JSON.parse((await canvas.getAttribute("data-touch-release-pose"))!);
                    expect(phase.type).toBe(ending==='touchEnd'?'pointerup':'pointercancel');
                    const at = Number(await canvas.getAttribute("data-release-x"));
                    await expect(layer).toHaveAttribute("data-gait","idle");
                    await expect(layer).toHaveAttribute("data-clip","idle");
                    await expect(page.locator('[data-world-self]')).not.toHaveClass(/is-walking/);
                    await expect(canvas).toHaveAttribute("data-touch-release-path",/.+/);
                    const stopped = Number(await canvas.getAttribute("data-world-x"));
                    const distance = (at-stopped)*westBank.mapWidth/12/WORLD_FIGURE_SCALE;
                    const path=JSON.parse((await canvas.getAttribute("data-touch-release-path"))!) as {samples:[string,number,number][];end:number};
                    await info.attach(ending+'-authored-release',{body:JSON.stringify({phase,distance,...path}),contentType:'application/json'});
                    expect(distance).toBeGreaterThanOrEqual(0);
                    expect(distance).toBeLessThanOrEqual(releaseTravelBound(touchClips,phase.clip,phase.cell,-1)+.1);
                    expect(new Set(path.samples.map(s=>s[1])).size).toBeGreaterThan(2);
                    for(const [name,cell,x] of path.samples){
                        const clip=touchClips[name];
                        const remaining=(i:number)=>{
                            const t=clip.times![i]/clip.period;
                            return clip.travel!.at(-1)!-clip.travel![i]-(clip.correction?.[0]??0)*(1-t*t*(3-2*t));
                        };
                        const observed=(x-path.end)*westBank.mapWidth/12/WORLD_FIGURE_SCALE;
                        expect(observed).toBeLessThanOrEqual(remaining(cell)+.05);
                        expect(observed).toBeGreaterThanOrEqual(remaining(Math.min(cell+1,clip.count-1))-.05);
                    }
                    await page.waitForTimeout(180);
                    expect(Number(await canvas.getAttribute("data-world-x"))).toBe(stopped);
                }
                await touch.detach();
            }
        });
        test("a stationary spirit animates its idle in the map renderer and respects motion preferences", async ({page},info)=>{
            test.skip(!artBase || !npcRevisions.has("bell-wraith"), "Mount the completed spirit candidate");
            const save=uiAuditSave();save.currentSector=46;save.currentTile=66;
            save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
            await installUiAuditRuntime(page,save);
            await page.route("**/api/world/sector-layout",route=>route.fulfill({json:{obstaclesEnabled:true,modelArtBase:artBase}}));
            await page.addInitScript(()=>localStorage.setItem("legacyRumors.seen.v1:auditninja","[10,20,30,40,45]"));
            await installPilotResidents(page,46,Date.now,"clear",["bell-wraith"]);
            const errors:string[]=[],received=new Set<string>();
            page.on("pageerror",error=>errors.push(error.message));
            page.on("response",response=>{if(response.ok())received.add(response.url());});
            await page.goto("/#/worldMap");
            const back=page.getByRole("button",{name:/Return to Sector 46/});
            await expect.poll(async()=>await back.isVisible()||await page.locator(".continuous-world-map").isVisible(),{timeout:60_000}).toBe(true);
            await returnToTerrain(back);
            const actor=page.locator('[data-life-resident="pilot-bell-wraith"]');
            await expect(actor).toHaveClass(/has-sector-model/,{timeout:20_000});
            const figure=actor.locator(".sector-model-figure");
            await expect(figure).toHaveAttribute("data-clip","idle");
            await expectPaintedNpc(figure,"bell-wraith",received);
            expect([...received].some(url => /painted\/motion.*\/bell-wraith\.webp/.test(url))).toBe(false);
            if(reducedMotion==="reduce"){
                await expect(figure).toHaveAttribute("data-frame","0");
                await page.waitForTimeout(300);
                await expect(figure).toHaveAttribute("data-frame","0");
            }else{
                const frame=await figure.getAttribute("data-frame");
                await expect.poll(()=>figure.getAttribute("data-frame")).not.toBe(frame);
            }
            await page.screenshot({path:info.outputPath("spirit-idle-in-sector.png")});
            await page.emulateMedia({reducedMotion:"reduce"});
            await expect(figure).toHaveAttribute("data-frame","0");
            await page.waitForTimeout(300);
            await expect(figure).toHaveAttribute("data-frame","0");
            await page.emulateMedia({reducedMotion:"no-preference"});
            await expect.poll(()=>figure.getAttribute("data-frame")).not.toBe("0");
            expect(errors).toEqual([]);
        });
        test("articulated creatures use their portrait-bound models on the map",async({page},info)=>{
            test.setTimeout(90_000);
            test.skip(!artBase||!npcRevisions.has('riftspawn')||!npcRevisions.has('ember-fox'),'Mount both completed creature candidates');
            const save=uiAuditSave();save.currentSector=46;save.currentTile=70;
            save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
            await installUiAuditRuntime(page,save);
            await page.route('**/api/world/sector-layout',route=>route.fulfill({json:{obstaclesEnabled:true,modelArtBase:artBase}}));
            await page.addInitScript(()=>localStorage.setItem('legacyRumors.seen.v1:auditninja','[10,20,30,40,45]'));
            await installPilotResidents(page,46,Date.now,'clear',['riftspawn','beast']);
            const errors:string[]=[],received=new Set<string>();
            page.on('pageerror',error=>errors.push(error.message));
            page.on('response',response=>{if(response.ok())received.add(response.url());});
            await page.goto('/#/worldMap');
            const back=page.getByRole('button',{name:/Return to Sector 46/});
            await expect.poll(async()=>await back.isVisible()||await page.locator('.continuous-world-map').isVisible(),{timeout:60_000}).toBe(true);
            await returnToTerrain(back);
            for(const [kind,slug] of [['riftspawn','riftspawn'],['beast','ember-fox']]){
                const actor=page.locator('[data-life-resident="pilot-'+kind+'"]');
                await expect(actor).toHaveClass(/has-sector-model/,{timeout:30_000});
                const figure=actor.locator('.sector-model-figure');
                if(reducedMotion==='reduce')await expect(figure).toHaveAttribute('data-frame','0');
                else{
                    const frame=await figure.getAttribute('data-frame');
                    await expect.poll(()=>figure.getAttribute('data-frame')).not.toBe(frame);
                    const seen=new Set<string>();
                    await expect.poll(async()=>{
                        seen.add(await figure.getAttribute('data-facing')??'');
                        return [...seen].some(n=>n==='0'||n==='4')&&[...seen].some(n=>n==='2'||n==='6');
                    },{timeout:14_000}).toBe(true);
                }
                await expectPaintedNpc(figure, slug!, received);
            }
            await page.screenshot({path:info.outputPath('articulated-creatures-in-sector.png')});
            expect(errors).toEqual([]);
        });
        test("weighted hounds use their portrait-bound models on the map",async({page},info)=>{
            test.setTimeout(90_000);
            test.skip(!artBase||!npcRevisions.has('raiju-storm-hound')||!npcRevisions.has('hollow-hound'),'Mount both completed weighted hound candidates');
            const save=uiAuditSave();save.currentSector=46;save.currentTile=70;
            save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
            const runtime=await installUiAuditRuntime(page,save);
            await page.route('**/api/world/sector-layout',route=>route.fulfill({json:{obstaclesEnabled:true,modelArtBase:artBase}}));
            await page.addInitScript(()=>localStorage.setItem('legacyRumors.seen.v1:auditninja','[10,20,30,40,45]'));
            await installPilotResidents(page,46,Date.now,'clear',['raiju-storm-hound','hollow-hound']);
            const errors:string[]=[],received=new Set<string>();
            page.on('pageerror',error=>errors.push(error.message));
            page.on('response',response=>{if(response.ok())received.add(response.url());});
            await expectUiAuditBoot(page,runtime,'worldMap');
            const back=page.getByRole('button',{name:/Return to Sector 46/});
            await expect.poll(async()=>await back.isVisible()||await page.locator('.continuous-world-map').isVisible(),{timeout:60_000}).toBe(true);
            await returnToTerrain(back);
            await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy','false',{timeout:30_000});
            for(const [kind,slug] of [['raiju-storm-hound','raiju-storm-hound'],['hollow-hound','hollow-hound']]){
                const actor=page.locator('[data-life-resident="pilot-'+kind+'"]');
                await expect(actor).toHaveClass(/has-sector-model/,{timeout:30_000});
                const figure=actor.locator('.sector-model-figure');
                if(reducedMotion==='reduce')await expect(figure).toHaveAttribute('data-frame','0');
                else{
                    const frame=await figure.getAttribute('data-frame');
                    await expect.poll(()=>figure.getAttribute('data-frame')).not.toBe(frame);
                    const seen=new Set<string>();
                    await expect.poll(async()=>{
                        seen.add(await figure.getAttribute('data-facing')??'');
                        return [...seen].some(n=>n==='0'||n==='4')&&[...seen].some(n=>n==='2'||n==='6');
                    },{timeout:14_000}).toBe(true);
                }
                await expectPaintedNpc(figure, slug!, received);
            }
            await page.screenshot({path:info.outputPath('weighted-hound-in-sector.png')});
            expect(errors).toEqual([]);
        });
        test("new Merchant uses its pinned portrait model, recovers its registry, animates and talks", async ({page}, info) => {
            test.skip(!artBase || !npcRevisions.has("merchant"), "Mount the completed Merchant package");
            let registryAvailable = reducedMotion === "reduce";
            let registryFailures = 0;
            await page.route("**/assets/sector-model-pins-*.json", route => {
                if(registryAvailable) return route.fallback();
                registryFailures++;
                return route.fulfill({status:503,body:"Temporarily unavailable"});
            });
            const save = uiAuditSave();
            save.currentSector = 46;
            save.currentTile = 66;
            save.character = {...save.character, starterCardsClaimed:true, wandererCooldowns:quietRoadCooldowns([46])};
            await installUiAuditRuntime(page, save);
            await page.route("**/api/world/sector-layout", route => route.fulfill({json:{
                obstaclesEnabled:true, modelArtBase:artBase,
            }}));
            await page.addInitScript(() => localStorage.setItem("legacyRumors.seen.v1:auditninja", "[10,20,30,40,45]"));
            await installPilotResidents(page, 46, Date.now, "clear", ["merchant"]);
            const received = new Set<string>();
            const errors: string[] = [];
            page.on("pageerror", error => errors.push(error.message));
            page.on("response", response => {if(response.ok()) received.add(response.url());});
            await page.goto("/#/worldMap");
            const back = page.getByRole("button", {name:/Return to Sector 46/});
            await expect.poll(async () => await back.isVisible() || await page.locator(".continuous-world-map").isVisible(), {timeout:60_000}).toBe(true);
            await returnToTerrain(back);
            const actor = page.locator('[data-life-resident="pilot-merchant"]');
            if(reducedMotion === "no-preference") {
                // The local merchant can render by avatar key even if the remote model registry is slow.
                await expectPaintedNpc(actor.locator(".sector-model-figure"), "merchant", received);
                await expect.poll(() => registryFailures).toBeGreaterThan(0);
                registryAvailable = true;
            }
            await expect(actor).toHaveClass(/has-sector-model/, {timeout:15_000});
            const layer = actor.locator(".sector-model-figure");
            await expect(layer).toBeVisible();
            await expectPaintedNpc(layer, "merchant", received);
            if(reducedMotion === "reduce") await expect(layer).toHaveAttribute("data-gait", "idle");
            else {
                await expect(layer).toHaveAttribute("data-gait", "walk");
                const frame = await layer.getAttribute("data-frame");
                await expect.poll(() => layer.getAttribute("data-frame")).not.toBe(frame);
            }
            await page.screenshot({path:info.outputPath("merchant-in-sector.png")});
            await actor.focus();
            await page.keyboard.press("Enter");
            await expect(page.getByRole("dialog").filter({hasText:/Merchant/})).toBeVisible();
            expect(errors).toEqual([]);
        });
        test("sector pilot NPCs use their fitted models and retain their talk action", async ({ page }, info) => {
            test.setTimeout(90_000); // Functional boot, two model decodes and talk; not a loading-speed benchmark.
            const sector = 46;
            const save = uiAuditSave();
            save.currentSector = sector;
            save.currentTile = 70; // Let the patrols move rather than stop beside the player.
            save.character = { ...save.character, starterCardsClaimed: true, wandererCooldowns: quietRoadCooldowns([sector]) };
            const runtime = await installUiAuditRuntime(page, save);
            await page.route("**/api/world/sector-layout", route =>
                route.fulfill({ json: { obstaclesEnabled: true, modelArtBase: artBase || "https://models.test/sector-models" } }));
            await page.addInitScript(() => localStorage.setItem("legacyRumors.seen.v1:auditninja", "[10,20,30,40,45]"));
            const errors: string[] = [];
            page.on("pageerror", e => errors.push(e.message));
            const resources: { url: string, bytes: number }[] = [];
            page.on("response", response => {
                if (response.ok() && response.url().includes("/world-figures/painted/")) {
                    resources.push({ url: response.url(), bytes: Number(response.headers()["content-length"] ?? 0) });
                }
            });
            if (info.project.name === "chromium-mobile") {
                const session = await page.context().newCDPSession(page);
                await session.send("Network.enable");
                await session.send("Network.emulateNetworkConditionsByRule", { matchedNetworkConditions: [{
                    urlPattern:"*/world-figures/painted/*", latency:150, downloadThroughput:125_000,
                    uploadThroughput:62_500, connectionType:"cellular3g",
                }] });
            }
            await installPilotResidents(page, sector);
            await expectUiAuditBoot(page, runtime, "worldMap");
            const back = page.getByRole("button",{ name: /Return to Sector 46/ });
            await expect.poll(async () => await back.isVisible() || await page.locator(".continuous-world-map").isVisible(),
                {timeout:60_000}).toBe(true);
            await returnToTerrain(back);
            await expect(page.locator(".continuous-world-map")).toHaveAttribute("aria-busy", "false", {timeout:30_000});
            for (const kind of ["patrol","medic"]) {
                const figure = page.locator('[data-life-resident="pilot-'+kind+'"]');
                await expect(figure).toHaveClass(/has-sector-model/);
                const layer = figure.locator(".sector-model-figure");
                await expect(layer).toBeVisible();
                await expectPaintedNpc(layer, kind, receivedModelObjects.get(page));
                if (reducedMotion === "reduce")
                    expect(resources.some(({url}) => url.includes("/motion") && url.includes("/" + kind + ".webp"))).toBe(false);
                if (reducedMotion === "reduce") await expect(layer).toHaveAttribute("data-gait","idle");
                else {
                    await expect(layer).toHaveAttribute("data-gait","walk");
                    const phase = await layer.getAttribute("data-frame");
                    await expect.poll(() => layer.getAttribute("data-frame")).not.toBe(phase);
                }
            }
            const screenshot = info.outputPath("sector-pilots.png");
            expect(new Set(resources.map(item => item.url)).size).toBeLessThan(50);
            const report = info.outputPath("sprite-requests.json");
            await writeFile(report, JSON.stringify(resources, null, 2));
            await info.attach("sprite-requests", { path: report, contentType: "application/json" });
            await page.screenshot({ path: screenshot });
            await info.attach("sector-pilots", { path: screenshot, contentType: "image/png" });
            await page.locator('[data-life-resident="pilot-medic"]').focus();
            await page.keyboard.press("Enter");
            await expect(page.getByRole("dialog").filter({hasText:/Medic/})).toBeVisible();
            expect(errors).toEqual([]);
        });
        test("NPC portraits remain usable when world models are unavailable", async ({page},info) => {
            // A separate cold boot avoids a decoded-model cache, background-tab
            // suspension and transport teardown during an artificial reload.
            const save=uiAuditSave();save.currentSector=46;save.currentTile=66;
            save.character={...save.character,starterCardsClaimed:true,wandererCooldowns:quietRoadCooldowns([46])};
            await installUiAuditRuntime(page,save);
            await page.route("**/api/world/sector-layout",route=>route.fulfill({json:{obstaclesEnabled:true,modelArtBase:null}}));
            await page.addInitScript(()=>localStorage.setItem("legacyRumors.seen.v1:auditninja","[10,20,30,40,45]"));
            await installPilotResidents(page,46,Date.now,"clear",["patrol","medic","merchant"]);
            const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
            await page.goto("/#/worldMap");
            const back=page.getByRole("button",{name:/Return to Sector 46/});
            await expect.poll(async()=>await back.isVisible()||await page.locator(".continuous-world-map").isVisible(),{timeout:60_000}).toBe(true);
            await returnToTerrain(back);
            for(const kind of ["patrol","medic","merchant"]){
                const figure=page.locator('[data-life-resident="pilot-'+kind+'"]');
                await expect(figure.locator(".sector-avatar-body img")).toBeVisible();
                await expect(figure.locator(".sector-model-figure")).toHaveCount(0);
            }
            await page.screenshot({path:info.outputPath("portrait-fallback-boot.png")});
            await page.locator('[data-life-resident="pilot-patrol"]').focus();await page.keyboard.press("Enter");
            await expect(page.getByRole("dialog").filter({hasText:/Patrol/})).toBeVisible();
            expect(errors).toEqual([]);
        });
    });
}
