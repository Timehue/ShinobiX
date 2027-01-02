import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { serverNow } from "../lib/server-clock";
import { glanceAt, postRhythm, postView, watchPost, turnStep } from "../lib/npc-rest";
import { isCoveredByCombat, subscribeCombatCover } from "../lib/combat-cover";
import { useSectorModelPins } from "../lib/sector-model-pins";
import "./sector-model-figure.css";
import type { PlayerModel, SprintStyle } from "../lib/player-model";
import { terrainStarter, type TerrainStarter } from "../lib/terrain-starter";
import { advanceSectorStride, fitSectorStride, roadArrivalRelease, sectorClipGait, sectorStartEntry, type GroundStride } from "../../../shared/sector-model-motion";
import type { DecodePriority, SheetImage, SpriteClip, SpriteView } from "../lib/sector-pose-delivery";
import { sectorFetchPriority } from "../lib/sector-model-object";
import { loadSectorModel as loadModel, sectorModelFolder, sectorModelHeight, sectorPoseSize, selectSectorGaits, type SectorModel as Model } from "../lib/sector-model-manifest";
import { peerStandingKind } from "../lib/peer-standing-kind";
import { npcCell, npcRevision, paintedNpcKind, paintedNpcModel } from "../lib/painted-npc";
import { nearestSectorGait, playerGaitPace, playerGaitTilesPerSecond } from "../../../shared/sector-gait-rates";
import { createPosePrerequisite } from "../lib/sector-pose-prerequisite";
import { missingSectorModelFeature, reportSectorModelUnavailable, reportSectorModelUnsupported, type SectorModelStage } from "../lib/sector-model-health";

function trackRoomDetail(image: HTMLImageElement | null) {
    const actor = image?.parentElement?.parentElement;
    if (!image || !actor) return;
    const sync = () => actor.classList.toggle("has-room-detail", image.complete && image.naturalWidth > 0);
    sync();
    image.addEventListener("load", sync);
    image.addEventListener("error", sync);
    return () => {
        image.removeEventListener("load", sync);
        image.removeEventListener("error", sync);
        actor.classList.remove("has-room-detail");
    };
}

type MovingGait = "walk" | "run";
type LookDirection = readonly [number, number];
type Position = { x: number; y: number; width: number; moving: boolean; now: number; gait?: MovingGait; snapped?: boolean; routed?: boolean; look?: LookDirection; remainingRoadPx?: number };
export type SectorModelHandle = {
    roadDepartureReady: (dx: number, dy: number, tilesPerSecond: number) => boolean;
    pace: (gait: MovingGait) => number;
    /** Composite the current decoded pose at its foot anchor in a depth-sorted map. */
    paintAt?: (context:CanvasRenderingContext2D,x:number,y:number)=>boolean;
    place: (x: number, y: number, mapWidth: number, moving: boolean, gait?: MovingGait, routed?: boolean, look?: LookDirection, remainingRoadPx?: number) => void;
    snap: (x: number, y: number, mapWidth: number) => void;
    ground: GroundStride;
    /** The caller stopped driving the stride (Reduce Motion turned on mid-walk):
     *  go back to placing the figure from its positions. */
    unground: () => void;
    /** Advance a stationary actor to its planted pose. Returns true while it still needs frames. */
    stop: () => boolean;
};

/** How long a figure other than the player's own waits on its next page before its motion stops waiting for the art. */
const PAINTED_GRACE_MS = 2_000;
let poseDelivery: typeof import("../lib/sector-pose-delivery") | undefined;
const loadPoseDelivery = async () => poseDelivery ??= await import("../lib/sector-pose-delivery");

export type FrontIdleDetail = { revision: string; src: string; bounds: [number, number, number, number] };

export const SectorModelFigure = forwardRef<SectorModelHandle, {
    kind: string; artBase: string; equipped?: PlayerModel; style?: SprintStyle; accountName?: string;
    /** The player's own figure: its pages decode ahead of every other figure's. */
    self?: boolean;
    playerGaits?: boolean;
    terrainArt?: TerrainStarter;
    frontIdleDetail?: FrontIdleDetail;
    canvasFrames?: boolean;
    idleAtPost?: boolean;
    /** Face an encounter when stationary. A travelling figure still follows its road. */
    restLook?: LookDirection;
    postId?: string;
}>(
    function SectorModelFigure({ kind, artBase, equipped, style = "A", self = false, playerGaits = self, terrainArt, frontIdleDetail, accountName = "", canvasFrames = false, idleAtPost = false, restLook, postId = kind }, ref) {
        const decodePriority: DecodePriority = self ? 0 : 1;
        const {revisions, residentAssets} = useSectorModelPins();
        const rosterKind = peerStandingKind(accountName, kind);
        // Rooms, journeys and previews use the same starter sheets as the outdoor map.
        // Resolve reserved names first so a resident keeps their own appearance.
        const starter = equipped ? undefined : terrainArt ?? terrainStarter(rosterKind, accountName);
        const npc = self || starter ? undefined : paintedNpcKind(rosterKind, equipped);
        const revision = npc ? npcRevision(npc) : equipped?.version ?? starter?.revision ?? revisions[rosterKind];
        const folder = npc ? "/world-figures/painted/" : starter?.folder ??
            sectorModelFolder(artBase, kind, equipped?.assetId ?? residentAssets[rosterKind]);
        const element = useRef<HTMLSpanElement>(null);
        const frame = useRef<HTMLCanvasElement>(null);
        const canvasFrame=useRef<{image:SheetImage["image"];sx:number;sy:number;width:number;height:number;dx:number;dy:number;scale:number}|null>(null);
        const latest = useRef<Position | null>(null);
        const notify = useRef<(() => void) | null>(null);
        const ground = useRef<GroundStride | null>(null);
        const roadDeparture = useRef<SectorModelHandle["roadDepartureReady"] | null>(null);
        const unground = useRef<(() => void) | null>(null);
        const settling = useRef(false);
        const playerLoops = useRef(false);
        const watch = useRef<LookDirection | undefined>(restLook);
        const watchX = restLook?.[0], watchY = restLook?.[1];
        useLayoutEffect(() => {
            const previous = watch.current;
            if (previous?.[0] === watchX && previous?.[1] === watchY) return;
            watch.current = watchX == null || watchY == null ? undefined : [watchX, watchY];
            const pos = latest.current;
            if (pos && !pos.moving) {
                latest.current = { ...pos, now: performance.now() };
                notify.current?.();
            }
        }, [watchX, watchY]);
        useImperativeHandle(ref, () => ({
            roadDepartureReady: (dx, dy, speed) => roadDeparture.current?.(dx, dy, speed) ?? true,
            pace: gait => playerLoops.current ? 1 : playerGaitPace[gait],
            paintAt(context,x,y) {
                const frame=canvasFrame.current;
                if(!frame || !element.current?.parentElement?.classList.contains('has-sector-model')) return false;
                context.drawImage(frame.image,frame.sx,frame.sy,frame.width,frame.height,
                    x+frame.dx,y+frame.dy,frame.width*frame.scale,frame.height*frame.scale);
                return true;
            },
            ground: (...args) => ground.current?.(...args),
            unground: () => unground.current?.(),
            place(x, y, width, moving, gait, routed, look, remainingRoadPx) {
                if (width <= 0) return;
                latest.current = { x, y, width, moving, gait, routed, look, remainingRoadPx, now: performance.now() };
                notify.current?.();
            },
            snap(x, y, width) {
                if (width <= 0) return;
                latest.current = { x, y, width, moving: false, now: performance.now(), snapped: true };
                notify.current?.();
            },
            stop() {
                const pos = latest.current;
                // A held NPC still needs time to reach foot contact and finish its braking clip.
                if (pos && (pos.moving || settling.current)) {
                    latest.current = { ...pos, moving: false, now: performance.now() };
                    notify.current?.();
                }
                return settling.current;
            },
        }), []);

        useLayoutEffect(() => {
            if (!revision) return;
            const layer = element.current!;
            const figure = layer.parentElement!;
            const surface = frame.current!;
            const context = surface.getContext("2d");
            let model: Model | undefined;
            let prior: Position | null = null;
            let view = 0;
            let gait: "idle" | MovingGait = "idle";
            const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
            const rhythm = postRhythm(postId);
            let restingFacing = -1, nextTurnAt = 0;
            const asleep = () => document.hidden || (idleAtPost && isCoveredByCombat());
            let idleTimer = 0, idleEpoch = performance.now(), idleView = -1;
            function refreshIdle() {
                idleTimer = 0;
                if (live && !asleep()) draw();
            }
            function idlePreferenceChanged() {
                window.clearTimeout(idleTimer);
                idleTimer = 0;
                draw();
            }
            let stride = { page: "idle", time: 0 };
            let paintedClip = "", paintedTime = 0;
            let index = 0;
            let live = true;
            let frameKey = "";
            let lastSheet: SheetImage["image"] | null = null;
            let lastScale = 0, lastDrawn = 0;
            let lastCellWidth = 0, lastCellHeight = 0, lastColumns = 0, lastAtlasIndex = -1;
            let lastGait = "", lastFacing = -1, lastFrame = -1, lastClip = "";
            let currentUrl = "";
            let paintedUrl = "";
            let page: SheetImage["image"] | null = null;
            let pendingUrl = "";
            let departure: { image: HTMLImageElement; deadline: number } | undefined;
            let painted: SheetImage | undefined;
            const pendingFacings = new Set<number>();
            let retryAfter = 0;
            let retryTimer = 0;
            // One dropped request on a phone network should cost a second of
            // portrait, not thirty. Back off 1 s, 4 s, then 30 s; a quiet minute
            // starts the ladder again, so a page that never loads still settles
            // at one attempt per 30 s.
            let failures = 0, lastFailure = -Infinity;
            function retryDelay(stage: SectorModelStage, error?: unknown) {
                const now = performance.now();
                if (now - lastFailure > 60_000) failures = 0;
                lastFailure = now;
                const delay = [1_000, 4_000][failures++];
                // The quick retries are spent: this figure is a portrait for the next
                // half minute at least. That is worth knowing about.
                // An offline phone fails every fetch; that is the network, not the figure.
                if (delay === undefined && navigator.onLine) reportSectorModelUnavailable(stage, folder.includes("/players/"), error);
                return delay ?? 30_000;
            }

            function retry() {
                window.clearTimeout(retryTimer);
                if (asleep()) { window.clearTimeout(idleTimer); idleTimer = 0; return; }
                if (!live || !navigator.onLine) return;
                if (model) { retryAfter = 0; draw(); }
                else requestModel();
            }

            function selectGaits(bank: SpriteView): SpriteView {
                playerLoops.current = playerGaits && Boolean(bank["player-walk"] && bank["player-run"]);
                return selectSectorGaits(bank,style,playerGaits);
            }

            function requestModel() {
                if (npc) {
                    model = paintedNpcModel(npc, playerGaits);
                    playerLoops.current = playerGaits;
                    draw();
                    return;
                }
                const loading = loadModel(folder, revision, sectorFetchPriority(decodePriority));
                // Fetch the player's decoder alongside their manifest. Start its
                // workers while the first facing downloads, only for packed art.
                if (decodePriority === 0 && folder.includes("/players/")) {
                    void Promise.all([loading, loadPoseDelivery()]).then(async ([asset, delivery]) => {
                        if (!live || !asset.packed) return;
                        delivery.startPoseDecoders();
                        // On first entry, the map can still be positioning the
                        // player. Decode the opening pose into the shared cache.
                        if (latest.current) return;
                        const front = await delivery.loadFacing(folder, asset.packed.styles[style][0]!, 0);
                        if (live && front.idle?.page)
                            (await delivery.loadPackedImage(folder, front.idle.page, 0, asset.mapWidth)).release();
                    }).catch(() => { /* Normal loading below handles failures and retries. */ });
                }
                void loading.then(asset => {
                    if (live) {
                        model = { ...asset, banks: asset.banks.map(selectGaits) };
                        draw();
                    }
                }).catch(error => {
                    if (!live) return;
                    figure.classList.remove("has-sector-model");
                    window.clearTimeout(retryTimer);
                    retryTimer = window.setTimeout(retry, retryDelay("manifest", error));
                });
            }

            let driven = false, waiting = false;
            let offsetX = 0, offsetY = 0;
            let waitingSince: number | undefined, usingPortrait = false;
            let nextPage = "";
            let warmKey = "", warmRun = 0;
            const warmStartPages: SheetImage[] = [];
            const startArt=createPosePrerequisite<SheetImage>();
            const roadLoopArt=createPosePrerequisite<SheetImage>();
            const lastDepartureArt=createPosePrerequisite<SheetImage>();
            const startReleaseArt=createPosePrerequisite<SheetImage>();
            const releaseArt=createPosePrerequisite<SheetImage>();
            // The loop's braking page, held while its start clip plays: moving on into the
            // loop needs it (releaseReady), and it used to be asked for only on that frame.
            const loopReleaseArt=createPosePrerequisite<SheetImage>();
            const changeArt=createPosePrerequisite<SheetImage>();
            const changeReleaseArt=createPosePrerequisite<SheetImage>();
            // One moving page per facing, held while the actor walks, so a turn
            // changes facing on the next frame instead of waiting on a decode.
            const turnArt=Array.from({length:8},()=>createPosePrerequisite<SheetImage>());
            const turnReleaseArt=Array.from({length:8},()=>createPosePrerequisite<SheetImage>());
            let holdFacing = -1, holdSince = 0;
            const releaseTurns = () => { for (const slot of [...turnArt, ...turnReleaseArt]) slot.clear(); };
            // Moving needs the pose page and its braking page (see releaseReady below).
            // Request both; true only once both are decoded.
            function turnReady(bank: SpriteView, facing: number, pageName: string) {
                const pose = retainPage(turnArt[facing]!, bank[pageName]?.page);
                const release = retainPage(turnReleaseArt[facing]!, brakePage(bank, pageName));
                return pose && release;
            }
            let preparedChange: SpriteClip | undefined;
            function brakePage(bank: SpriteView, pageName: string) {
                return Object.values(bank).find(clip =>
                    (clip.source ?? clip.entryGait) === pageName && clip.target === "idle")?.page;
            }
            function loadPage(spec: NonNullable<SpriteClip["page"]>) {
                return loadPoseDelivery().then(delivery => delivery.loadPackedImage(folder, spec, decodePriority,model?.mapWidth));
            }
            function retainPage(slot: typeof releaseArt, spec: SpriteClip["page"], onFailure?: () => void) {
                return !spec || slot.ready(spec.file,
                    () => poseDelivery?.retainDecodedPage(folder,spec) ?? loadPage(spec), onFailure);
            }
            function prepareGaitChange(bank: SpriteView, from: MovingGait) {
                if (preparedChange === bank[from]) return;
                preparedChange = bank[from];
                const to = from === "walk" ? "run" : "walk";
                const change = Object.entries(bank).find(([, clip]) =>
                    (clip.source ?? clip.entryGait) === from && clip.target === to);
                if (!change) return;
                retainPage(changeArt, change[1].page);
                retainPage(changeReleaseArt, brakePage(bank, change[0]));
            }
            function prepareNext(clip: SpriteClip | undefined) {
                const spec = clip?.page;
                if (!spec || nextPage===spec.file) return;
                nextPage=spec.file;
                void loadPage(spec)
                    .then(image=>image.release(),()=>{if(nextPage===spec.file) nextPage="";});
            }
            function waitForArt(grace = 400) {
                waiting = true;
                const now = performance.now();
                waitingSince ??= now;
                if (now-waitingSince < grace) return {distance:0,idle:false};
                // A cold download must never hold navigation until the network timeout.
                usingPortrait = true;
                releaseTurns();
                // The grace frees navigation; it does not have to hide the figure.
                // One already on screen, the player's own included, keeps its last
                // frame until the page lands. Only a figure that has never painted
                // shows the portrait here; a real failure still drops it (failed()).
                if (!lastSheet) figure.classList.remove("has-sector-model");
                return undefined;
            }
            // A facing asked for ahead of need (a turn the actor may take) that fails
            // backs off on its own (2 s, 8 s, then 30 s) instead of failing the whole
            // figure: the facing on screen is fine, so a dropped prefetch must not
            // swap it for the portrait. A facing that is really needed still goes
            // through failed() and its report.
            const facingRetryAt = new Array<number>(8).fill(0);
            const facingMisses = new Array<number>(8).fill(0);
            function facingBank(facing: number, speculative = false) {
                const bank = model?.banks[facing];
                if (bank || !model?.packed || pendingFacings.has(facing) || performance.now()<retryAfter) return bank;
                if (speculative && performance.now()<facingRetryAt[facing]!) return bank;
                pendingFacings.add(facing);
                const file = model.packed.styles[style][facing];
                void loadPoseDelivery().then(m=>m.loadFacing(folder,file,decodePriority)).then(bank=>{
                    pendingFacings.delete(facing);
                    if (model && live) {
                        model.banks[facing] = selectGaits(bank);
                        if (!driven) draw();
                    }
                }).catch(error=>{
                    pendingFacings.delete(facing);
                    if (!live) return;
                    if (speculative) facingRetryAt[facing] = performance.now() + ([2_000, 8_000][facingMisses[facing]!++] ?? 30_000);
                    else failed("facing", error);
                });
                return bank;
            }

            function sheetReady(clip: SpriteClip) {
                if (currentUrl !== clip.url || (paintedUrl !== clip.url && performance.now() >= retryAfter)) {
                    if (pendingUrl===clip.url) return false;
                    currentUrl = clip.url;
                    pendingUrl = currentUrl;
                    frameKey = "";
                    // Keep the latest painted frame on screen while a new facing loads.
                    const ready = (next: SheetImage, redraw = true) => {
                        if (!live || currentUrl !== clip.url) {next.release(); return;}
                        const previous = painted;
                        painted=next; paintedUrl=clip.url; page=next.image; pendingUrl=""; if (redraw && !driven) draw(); previous?.release();
                    };
                    const fail = (error?: unknown) => {if (live && currentUrl===clip.url) {pendingUrl=""; failed("page", error);}};
                    if (clip.page) {
                        const decoded = poseDelivery?.retainDecodedPage(folder,clip.page);
                        if (decoded) ready(decoded,false);
                        else void loadPage(clip.page).then(ready,fail);
                    } else if (departure && departure.image.getAttribute("src") === clip.url) {
                        const { image } = departure;
                        departure = undefined;
                        const loaded = () => ready({image, release: () => {}});
                        if (image.complete) {
                            if (image.naturalWidth) ready({image, release: () => {}}, false);
                            else fail();
                        } else {
                            image.onload = loaded;
                            image.onerror = fail;
                        }
                    } else {
                        const image=new Image();
                        image.onload=()=>ready({image,release:()=>{}});
                        image.onerror=fail;
                        // Older models' pages are plain images: give them the same network hint.
                        image.fetchPriority=sectorFetchPriority(decodePriority);
                        image.src=clip.url;
                    }
                }
                return paintedUrl===clip.url && Boolean(page?.width && context);
            }

            const facingFor = (dx: number, dy: number) => (Math.round(Math.atan2(dx,dy)/(Math.PI/4))+8)%8;
            roadDeparture.current = (dx, dy, speed) => {
                if (npc && model && !reducedMotion.matches && performance.now() >= retryAfter) {
                    // A road actor can wait briefly on its planted pose at takeoff.
                    // The same page covers every turn and both gaits from here on.
                    const url = model.banks[0]!.walk!.url;
                    if (paintedUrl === url || pendingUrl === url) return true;
                    if (!departure) {
                        const image = new Image();
                        image.fetchPriority = sectorFetchPriority(decodePriority);
                        image.src = url;
                        departure = { image, deadline: performance.now() + PAINTED_GRACE_MS };
                    }
                    return departure.image.complete || performance.now() >= departure.deadline;
                }
                if (driven || playerGaits || !model?.packed || !lastSheet || performance.now()<retryAfter) return true;
                const bank = facingBank(facingFor(dx,dy));
                const next = nearestSectorGait(speed,false);
                if (bank) {
                    const start = retainPage(startArt,(bank['start-'+next] ?? bank[next])?.page,failed);
                    const loop = retainPage(roadLoopArt,bank[next]?.page,failed);
                    if (start && loop) { waitingSince=undefined; return true; }
                }
                return !waitForArt(PAINTED_GRACE_MS);
            };
            // While a gait loops, keep that gait's pages decoded for every heading a
            // turn can reach without braking: the 45-degree neighbours (diagonal
            // roads and corners) and the 90-degree ones (WASD). A reversal brakes
            // first, and that brake already loads its own start page.
            function warmTurns(page: string) {
                for (let facing = 0; facing < 8; facing++) {
                    const step = (facing - view + 8) % 8;
                    if (step === 0) continue;
                    // Let go of facings a curve has left behind: hold the four in reach only.
                    if (step > 2 && step < 6) { turnArt[facing]!.clear(); turnReleaseArt[facing]!.clear(); continue; }
                    const bank = facingBank(facing, true);
                    if (bank) turnReady(bank, facing, page);
                }
            }
            function releaseWarmStarts() {
                if (!warmKey) return;
                warmKey = "";
                warmRun++;
                for (const image of warmStartPages.splice(0)) image.release();
            }
            // Travel begins on the frame the player chooses a road, so there is no
            // turn to hide a download behind. While the actor stands, decode the
            // first moving pose and its braking page for each road heading, in the
            // gait the player has selected. Playback takes over these pages when the
            // actor moves. The set covers every heading (cardinals first, then the
            // diagonals, within the byte budget), so it depends on the gait only:
            // turning in place at rest does not release and re-decode it.
            function warmStarts() {
                const packed = model?.packed;
                const start = "start-" + (latest.current?.gait ?? "walk");
                const key = start;
                if (!packed || warmKey === key) return;
                releaseWarmStarts();
                warmKey = key;
                const run = ++warmRun, origin = view, banks = model!.banks;
                void loadPoseDelivery().then(async delivery => {
                    let remainingBytes = 12 * 1024 ** 2 * (model!.mapWidth/1080)**2;
                    for (const facing of [origin, ...[2, 6, 4, 0, 1, 3, 5, 7].filter(to => to !== origin)]) {
                        if (!live || run !== warmRun) return;
                        let bank = banks[facing];
                        if (!bank) {
                            const raw = await delivery.loadFacing(folder, packed.styles[style][facing], 2).catch(() => undefined);
                            if (!live || run !== warmRun) return;
                            if (raw) bank = banks[facing] = selectGaits(raw);
                        }
                        if (!bank) continue;
                        for (const spec of [bank[start]?.page, brakePage(bank, start)]) {
                            if (!live || run !== warmRun) return;
                            if (!spec) continue;
                            const bytes = spec.cell[0] * spec.cell[1] * spec.cols * Math.ceil(spec.frames / spec.cols) * 4;
                            if (bytes > remainingBytes) continue;
                            remainingBytes -= bytes;
                            // Warm-up waits behind every figure's visible pages; a real move
                            // that needs one of these pages raises it on request.
                            const warmed = await delivery.loadPackedImage(folder, spec, 2,model!.mapWidth).catch(() => undefined);
                            // The crowd can exhaust the shared idle cache before the next
                            // input. Keep this self-only budget until playback owns it.
                            if (warmed && live && run === warmRun) warmStartPages.push(warmed);
                            else warmed?.release();
                        }
                    }
                    if (live && run === warmRun) lastDepartureArt.clear();
                }).catch(() => {});
            }
            unground.current = () => {
                if (!driven) return;
                driven = false; waiting = false;
                // The next placement starts from a standing pose, not a stale stride,
                // and its art wait starts fresh: the two paths use different graces.
                prior = null; waitingSince = undefined;
            };
            ground.current = (direction, desired, dt, allowance, afterBrake) => {
                if (!model?.packed || performance.now()<retryAfter) {
                    driven = false;
                    waiting = false;
                    return;
                }
                // A figure placed until now may have spent up to 2 s of the placed
                // grace; that wait must not count against this 400 ms one.
                if (!driven) waitingSince = undefined;
                driven = true;
                const angle = view * Math.PI / 4;
                const dx = direction?.dx ?? Math.sin(angle), dy = direction?.dy ?? Math.cos(angle);
                let facing = direction ? facingFor(dx,dy) : view;
                let fitX = dx, fitY = dy;
                // A turn mid-stride keeps the facing on screen until the new facing's
                // pages are decoded, instead of holding the actor still for the decode.
                // The hold is bounded like any cold page: after 400 ms (a slow or
                // failed load) the turn takes the normal wait-for-art path.
                const turning = desired && facing !== view && !usingPortrait && stride.page !== "idle"
                    && model.banks[view]?.[stride.page] && paintedUrl === model.banks[view]![stride.page]!.url;
                if (!turning) holdFacing = -1;
                else {
                    const next = facingBank(facing, true), now = performance.now();
                    // The clock belongs to this target facing; once it runs out the turn
                    // stops holding until the target changes or the turn completes.
                    if (holdFacing !== facing) { holdFacing = facing; holdSince = now; }
                    const ready = next && turnReady(next, facing, next[stride.page] ? stride.page : desired!);
                    if (!ready && now - holdSince < 400) {
                        facing = view;
                        // The held clip's settling correction is authored in its own facing.
                        fitX = Math.sin(view * Math.PI / 4); fitY = Math.cos(view * Math.PI / 4);
                    } else if (!ready) {
                        // The hold already spent the cold-load grace: the wait-for-art path
                        // below goes straight to the portrait instead of waiting 400 ms more.
                        waitingSince ??= holdSince;
                    }
                }
                if (afterBrake && !usingPortrait) {
                    // The held heading starts the moment this brake ends. Keep its first
                    // moving pose and that pose's braking page decoded while the actor slows.
                    const next = facingBank(facingFor(afterBrake.dx,afterBrake.dy), true);
                    const start = "start-" + (latest.current?.gait ?? "walk");
                    if (next) {
                        retainPage(startArt, next[start]?.page);
                        retainPage(startReleaseArt, brakePage(next, start));
                    }
                }
                waiting = true;
                const bank = facingBank(facing);
                if (!bank) return waitForArt();
                // If travel began before this page arrived, the portrait's first
                // contact is already on the loop sheet. Show it without another fetch.
                const start = desired && bank["start-"+desired];
                const sameSheetStart = desired && stride.page === "idle" && start?.count === 1 && start.url === bank[desired]?.url;
                let state = usingPortrait && !sameSheetStart ? {page:desired ?? "idle",time:0} :
                    direction && bank[stride.page] ? stride : {page:"idle",time:0};
                // A standing actor faces the chosen road at once and joins its start
                // clip where the ground already moves, instead of turning in place first.
                if (desired && state.page === "idle" && start) {
                    state = {page:"start-"+desired, time:sectorStartEntry(start, bank[desired]?.speed)};
                }
                // Keep the foot and its ground travel on the same clock when one
                // slow display frame contains several simulation updates.
                const visible = paintedClip === state.page ? paintedTime : 0;
                const modelScale = model.mapWidth / 1080;
                const pose = fitSectorStride(bank,state,desired,dt,allowance*modelScale,fitX,fitY,visible);
                const poseReady = sheetReady(bank[pose.page]);
                const releaseReady = !desired || retainPage(releaseArt, brakePage(bank, pose.page), failed);
                if (!poseReady || !releaseReady) return waitForArt();
                if (desired) releaseWarmStarts();
                if (!afterBrake) { startArt.clear(); startReleaseArt.clear(); }
                if (desired && pose.page==="start-"+desired) {
                    // A crowded cache can evict this road's start as soon as the walk loop
                    // takes over. Hold just the last departure until idle warming owns it again.
                    retainPage(lastDepartureArt, bank[pose.page]?.page);
                    prepareNext(bank[desired]);
                    retainPage(loopReleaseArt, brakePage(bank, desired));
                }
                if (desired && pose.page===desired) {
                    // releaseArt now holds the loop's braking page.
                    loopReleaseArt.clear();
                    warmTurns(desired);
                }
                if (desired && (pose.page===desired || pose.page==="start-"+desired)) prepareGaitChange(bank, desired);
                if (desired && pose.page.startsWith("change-")) {
                    prepareNext(bank[desired]);
                    // These pages now have the same leases as any painted gait.
                    changeArt.clear();
                    retainPage(changeReleaseArt, brakePage(bank, desired));
                    preparedChange = undefined;
                }
                if (!desired && pose.page.startsWith("stop-")) prepareNext(bank.idle);
                waitingSince=undefined;
                if (usingPortrait) { offsetX=0; offsetY=0; frameKey=""; usingPortrait=false; }
                waiting = false;
                view = facing;
                stride = pose;
                if(pose.page==="idle") {
                    releaseArt.clear();
                    loopReleaseArt.clear();
                    changeArt.clear();
                    changeReleaseArt.clear();
                    releaseTurns();
                    preparedChange = undefined;
                    if (!desired && !afterBrake) warmStarts();
                }
                index = pose.cell;
                gait = desired ?? "idle";
                // Recenter the small lateral settling offset as the next stride travels.
                const retain = Math.max(0,1-pose.travel/(24*modelScale));
                offsetX = offsetX*retain+pose.offsetX;
                offsetY = offsetY*retain+pose.offsetY;
                return {distance:pose.distance/modelScale,idle:pose.page==="idle",gait:sectorClipGait(bank,pose.page)};
            };

            function draw() {
                const pos = latest.current;
                if (!model || !pos || !live || (idleAtPost && asleep()) || (driven && waiting && usingPortrait) || (model.packed && performance.now()<retryAfter)) return;
                const look = pos.look ?? watch.current;
                const scale = pos.width / model.mapWidth;
                if (!driven && prior !== pos) {
                    const dx = prior ? pos.x - prior.x : 0;
                    const dy = prior ? pos.y - prior.y : 0;
                    const distance = Math.hypot(dx, dy) / scale;
                    const referenceDistance = distance * 1080 / model.mapWidth;
                    const dt = prior ? (pos.now - prior.now) / 1000 : 0;
                    // Reduce Motion places every actor as standing (no stride), but it still
                    // travels: face the way it goes rather than sliding in its old facing.
                    // A snap or a jump is a teleport, not a heading.
                    const heading = pos.moving || (reducedMotion.matches && !pos.snapped && referenceDistance <= 45);
                    if (heading && distance > .001 && prior?.width === pos.width) view = facingFor(dx,dy);
                    else if (!pos.moving && look) view = facingFor(...look);
                    // Until its first paint, a figure stands in its front standing pose:
                    // the one page the travel wait decoded for it (sector-arrival-warm.ts).
                    // A wanderer that arrives walking, or facing another way, then shows
                    // its model at once instead of the portrait while the page for the
                    // way it walks downloads. From the next frame its real heading and
                    // stride take over, and the painted frame holds until they land.
                    // Underground actors already show a painted pose in the
                    // requested direction while their fitted page decodes.
                    if (!lastSheet && !watch.current && !npc) view = 0;
                    const bank = facingBank(view);
                    if (!bank) { waitForArt(painted ? PAINTED_GRACE_MS : 400); return; }
                    // A long frame at a run covers more than 45 reference pixels (a run is 450 px/s, so
                    // any frame over 100 ms). That is still travel, not a jump: allow the ground the
                    // stated gait covers in the frame, so a slow device keeps the running pose.
                    const allowance = pos.moving && pos.gait ? playerGaitTilesPerSecond[pos.gait] * 90 * dt * 1.25 : 0;
                    const jumped = !pos.routed && (dt > (allowance ? .55 : .35) || referenceDistance > 45 + allowance);
                    if (!lastSheet || pos.snapped || !prior || prior.width !== pos.width || jumped) {
                        gait = "idle";
                        stride = {page:"idle",time:0};
                        index = 0;
                    } else if (dt > 0 && (!pos.moving || distance > .001)) {
                        if (!bank[stride.page]) stride = {page:"idle", time:0};
                        gait = pos.moving ? pos.gait ?? nearestSectorGait(referenceDistance/(dt*90),playerGaits) : "idle";
                        const desired = gait === "idle" ? null : gait;
                        // Loops follow ground travel. A route with a known gait also carries its
                        // starts and gait changes at that pace, even during a short sprint.
                        const followsGround = !bank[stride.page]?.times || (pos.routed && pos.gait);
                        const speed = desired && bank[desired]?.speed;
                        let elapsed = followsGround && speed ? distance / speed : dt;
                        if (model.placement !== "continuous" && playerLoops.current && desired && distance > 0)
                            elapsed = Math.min(1.25*dt, Math.max(.8*dt, elapsed));
                        const pose = advanceSectorStride(bank, stride, desired, elapsed, !desired && !playerLoops.current);
                        if (desired && !playerLoops.current && pos.remainingRoadPx !== undefined &&
                            pos.remainingRoadPx <= pos.width/12) {
                            const release = roadArrivalRelease(bank,pose,desired,pos.remainingRoadPx/scale);
                            if (release) retainPage(releaseArt,bank[release]?.page);
                        } else if (pose.page === 'idle') {
                            releaseArt.clear();
                        }
                        stride = pose;
                        index = pose.cell;
                    }
                }
                // Keep the planted feet and hit target. For the pause use the actual
                // neighboring camera bank, then turn back to the arrival heading.
                let glanceDelay = 0;
                if (idleAtPost && !driven && !pos.moving && !look && stride.page === "idle" && lastSheet) {
                    if (restingFacing < 0) restingFacing = view;
                    const glance = glanceAt(rhythm, serverNow(), restingFacing);
                    const next = reducedMotion.matches ? restingFacing : postView(figure) ?? glance.facing;
                    glanceDelay = glance.next;
                    if (next !== view && facingBank(next, true)?.idle) {
                        const now = performance.now();
                        if (reducedMotion.matches || now >= nextTurnAt) {
                            const step = turnStep(view, next);
                            view = !reducedMotion.matches && model.banks[step]?.idle ? step : next;
                            nextTurnAt = now + 85;
                        }
                        if (view !== next) glanceDelay = Math.max(16, Math.ceil(nextTurnAt - now));
                    }
                } else restingFacing = -1;
                prior = pos;
                settling.current = !driven && stride.page !== "idle";
                const clip = model.banks[view]?.[stride.page];
                // Substeps may move the feet before the next clip starts loading.
                // Paint the last committed pose from its retained sheet on this frame.
                if (!clip || (driven ? paintedUrl!==clip.url : !sheetReady(clip)) || !page) {
                    // Every figure decodes through one shared worker, so in a crowd a
                    // peer's next page (start, stop, turn) can queue past 400 ms. One
                    // already on screen holds its last frame for that wait, as it does
                    // for a facing still downloading above, and past it (waitForArt),
                    // rather than blinking to the portrait and back. A real failure
                    // still drops it at once (failed()).
                    if (!driven) waitForArt(painted ? PAINTED_GRACE_MS : 400);
                    return;
                }
                if (!driven) {
                    // NPC and peer movement continues independently of sprite downloads.
                    // A figure that has never painted uses the portrait after the cold-load
                    // grace, then reveals the fitted figure once its current page is ready.
                    waiting=false; waitingSince=undefined; usingPortrait=false;
                }
                if (stride.page === "idle" && (clip.count > 1 || (idleAtPost && !driven && !look))) {
                    const now = performance.now();
                    if (paintedClip !== "idle" || idleView !== view) {
                        idleEpoch = now;
                        idleView = view;
                    }
                    const phase = (now - idleEpoch) / 1000 % clip.period;
                    let delay = clip.period / clip.count;
                    index = 0;
                    if (!reducedMotion.matches && clip.count > 1) {
                        if (clip.times?.length === clip.count) {
                            // Painted rests can hold a breath for a second and a blink for a tenth.
                            while (index + 1 < clip.count && clip.times[index + 1]! <= phase) index++;
                            delay = (clip.times[index + 1] ?? clip.period) - phase;
                        } else index = Math.min(clip.count - 1, Math.floor(phase / delay));
                    }
                    if (!reducedMotion.matches && !document.hidden && !idleTimer)
                        idleTimer = window.setTimeout(refreshIdle, clip.count === 1 ? glanceDelay || 120 : Math.min(glanceDelay || Infinity, Math.ceil(delay * 1000)));
                } else {
                    window.clearTimeout(idleTimer);
                    idleTimer = 0;
                    idleView = -1;
                }
                paintedClip = stride.page;
                paintedTime = stride.time;
                const reflected = Boolean(npc && view > 4);
                const atlasIndex = npc ? npcCell(clip.firstCell!, index, clip.count, reflected) : (clip.firstCell ?? 0) + index;
                // A painted in-place cycle rides the continuously moving foot anchor.
                // Legacy motion pages already contain the travel of each source frame.
                const anchored = model.placement === "continuous";
                // Every size below grows from the planted feet, so the ground contact does not move.
                const drawn = scale * sectorPoseSize(model, view, stride.page);
                const key = [clip.url, stride.page, gait, view, atlasIndex, scale, anchored ? 0 : stride.time, offsetX, offsetY].join("/");
                if (key === frameKey) return;
                frameKey = key;
                const [w,h] = clip.cell as [number,number];
                const [x,y] = clip.origins[index] as [number,number];
                const angle = view * Math.PI / 4;
                const residual = anchored || clip.times ? 0 : (stride.time-index/clip.count*clip.period)*(clip.speed ?? 0);
                const scaleChanged = scale !== lastScale;
                const cellChanged = w !== lastCellWidth || h !== lastCellHeight;
                if (scaleChanged) {
                    figure.style.setProperty("--sector-model-height", pos.width * sectorModelHeight(model, model.banks[view]) + "px");
                    if (idleAtPost) figure.style.setProperty("--post-scale", String(pos.width / (model.standingMapWidth ?? model.mapWidth)));
                }
                if (drawn !== lastDrawn || cellChanged) {
                    layer.style.width = w*drawn+"px";
                    layer.style.height = h*drawn+"px";
                }
                if (page !== lastSheet || cellChanged || atlasIndex !== lastAtlasIndex || clip.cols !== lastColumns || (npc && view !== lastFacing)) {
                    if (page !== lastSheet) layer.dataset.sheet = clip.url;
                    if (cellChanged) { surface.width = w; surface.height = h; }
                    context!.clearRect(0, 0, w, h);
                    const sw = npc ? page.width / clip.cols : w;
                    const sh = npc ? sw : h;
                    if (reflected) context!.setTransform(-1, 0, 0, 1, w, 0);
                    context!.drawImage(page, (atlasIndex%clip.cols)*sw, Math.floor(atlasIndex/clip.cols)*sh, sw, sh, 0, 0, w, h);
                    if (reflected) context!.resetTransform();
                }
                lastSheet = page;
                lastScale = scale;
                lastDrawn = drawn;
                lastCellWidth = w;
                lastCellHeight = h;
                lastColumns = clip.cols;
                lastAtlasIndex = atlasIndex;
                if (idleAtPost && (stride.page !== lastClip || view !== lastFacing || cellChanged || scaleChanged)) {
                    const resting = stride.page === "idle" && clip.count === 1;
                    layer.toggleAttribute("data-resting-at-post", resting);
                    // Change the visible layer in the same paint as the turn.
                    figure.classList.toggle("is-post-front", resting && view === 0);
                    if (resting) {
                        surface.style.transformOrigin = (-100*x/w) + "% " + (-100*y/h) + "%";
                        surface.style.animationDelay = -Math.round(Math.abs(pos.x + pos.y) % 4 * 1000) + "ms";
                    }
                }
                const dx=x*drawn+(offsetX-Math.sin(angle)*residual)*scale;
                const dy=y*drawn+(offsetY-Math.cos(angle)*residual)*scale;
                layer.style.transform = "translate("+dx+"px,"+dy+"px)";
                // Use the already oriented cell when compositing onto the journey map.
                if (canvasFrames) canvasFrame.current = npc
                    ? {image:surface,sx:0,sy:0,width:w,height:h,dx,dy,scale:drawn}
                    : {image:page,sx:atlasIndex%clip.cols*w,sy:Math.floor(atlasIndex/clip.cols)*h,width:w,height:h,dx,dy,scale:drawn};
                if (gait !== lastGait) layer.dataset.gait = lastGait = gait;
                if (view !== lastFacing) layer.dataset.facing = String(lastFacing = view);
                if (index !== lastFrame) layer.dataset.frame = String(lastFrame = index);
                if (stride.page !== lastClip) layer.dataset.clip = lastClip = stride.page;
                figure.classList.add("has-sector-model");
            }
            function failed(stage: SectorModelStage = "page", error?: unknown) {
                // One drop usually fails a facing index, a pose page and a braking page
                // together. They are one failure: keep the backoff already running.
                if (performance.now()<retryAfter) return;
                const delay=retryDelay(stage, error);
                retryAfter=performance.now()+delay;
                releaseTurns();
                figure.classList.remove("has-sector-model");
                window.clearTimeout(retryTimer);
                retryTimer=window.setTimeout(retry,delay);
            }
            const missing = !npc && missingSectorModelFeature();
            if (missing) reportSectorModelUnsupported(missing);
            notify.current = draw;
            window.addEventListener("online", retry);
            document.addEventListener("visibilitychange", retry);
            const stopWatching = idleAtPost ? watchPost(figure, idlePreferenceChanged) : undefined;
            const uncover = idleAtPost ? subscribeCombatCover(retry) : undefined;
            reducedMotion.addEventListener("change", idlePreferenceChanged);
            requestModel();
            return () => {
                live = false;
                ground.current = null;
                roadDeparture.current = null;
                unground.current = null;
                settling.current = false;
                playerLoops.current = false;
                notify.current = null;
                window.clearTimeout(retryTimer);
                window.clearTimeout(idleTimer);
                window.removeEventListener("online", retry);
                document.removeEventListener("visibilitychange", retry);
                uncover?.();
                stopWatching?.();
                reducedMotion.removeEventListener("change", idlePreferenceChanged);
                if (page instanceof HTMLImageElement) { page.onload = null; page.onerror = null; }
                painted?.release();
                releaseWarmStarts();
                startArt.dispose();
                roadLoopArt.dispose();
                lastDepartureArt.dispose();
                startReleaseArt.dispose();
                releaseArt.dispose();
                loopReleaseArt.dispose();
                changeArt.dispose();
                changeReleaseArt.dispose();
                for (const slot of [...turnArt, ...turnReleaseArt]) slot.dispose();
                figure.classList.remove("has-sector-model");
                figure.style.removeProperty("--sector-model-height");
                figure.style.removeProperty("--post-scale");
                figure.classList.remove("is-post-front");
                layer.removeAttribute("data-resting-at-post");
                canvasFrame.current=null;
            };
        }, [folder, revision, npc, style, decodePriority, playerGaits, canvasFrames, idleAtPost, postId]);
        const detail = !equipped && frontIdleDetail?.revision === revision ? frontIdleDetail : undefined;
        return <span aria-hidden="true" className="sector-model-figure" ref={element}>
            <canvas ref={frame} className="sector-model-frame" />
            {detail && <img key={detail.src} className="sector-model-detail" src={detail.src} alt="" draggable={false}
                style={{ left: detail.bounds[0] + "%", top: detail.bounds[1] + "%", width: detail.bounds[2] + "%", height: detail.bounds[3] + "%" }}
                ref={trackRoomDetail} />}
        </span>;
    },
);
