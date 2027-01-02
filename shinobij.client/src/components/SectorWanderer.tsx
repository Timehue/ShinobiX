/*
 * SectorWanderer — an AI shinobi that walks a sector and "feels like a player".
 *
 * It reuses the exact grounded-billboard look + walk of <SectorAvatar> (the
 * component that walks the player's own pin), but instead of tracking the
 * player's destination it drives its OWN target: it patrols between its
 * waypoints and, when you come close, turns and walks up to you to do its thing.
 * You can also walk to it (or click it) — whoever closes the gap first, the
 * encounter fires.
 *
 * Phase 1 (always on — the `wanderers.v1` opt-out was retired): a pursuer
 * (bandits, night ninjas, contract hunters, war mercenaries) hunts you and, when
 * it reaches you, stops you with the Fight/Flee encounter; the others greet with
 * a speech bubble. Renderer + movement only — <WorldMap> owns the encounter, the
 * fight start and the priced flee, so nothing here touches combat, rewards, or saves.
 */
import { type CSSProperties, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { WorldCrossing, WorldPlayerPosition } from '../lib/world-player-position';
import type { Biome } from "../types/core";
import type { Wanderer } from "../lib/wanderers";
import { postRhythm } from "../lib/npc-rest";
import { useNpcLook } from "../lib/npc-looks";
import { wandererAvatar } from "../lib/wanderer-art";
import { isPlaceFigure, loiterPositionAt, type LoiterPosition } from "../lib/wanderer-loiter";
import { serverNow } from "../lib/server-clock";
import { createSectorNavigator } from "../lib/sector-path-waypoint";
import { advanceAuthoredGroundMotion } from "../lib/authored-ground-motion";
import { safeSectorTile, sectorObstaclesOn, useWorldModelArtBase, usePlayerGaits } from "../lib/sector-obstacles";
import { sectorGaitTilesPerSecond, type SectorGait } from "../../../shared/sector-model-motion";
import { isWalkableTile } from "../../../shared/sector-walk-mask";
import { cellCentre, sectorGridSpacing, SECTOR_AURA, SECTOR_MARKER_ANCHOR, sectorMarkerBox, WORLD_FIGURE_SCALE } from "../lib/sector-marker";
import type { LifeActor } from '../../../shared/sector-life';
import { lifeActorPosition,lifeActivityAt,lifeActivityAtPosition } from '../../../shared/sector-life-motion';
import { SectorModelFigure, type SectorModelHandle } from './SectorModelFigure';
import { useSectorModelPins } from '../lib/sector-model-pins';
import { WorldStandingFigure } from './WorldStandingFigure';
import { PostGesture } from './PostGesture';
import { petHeading } from "../lib/field-pet-motion";
import { RoadBeastFigure } from './RoadBeastFigure';
import { PET_MENTOR_WANDERER_ID } from "../lib/pet-tutorial-mentor";
import { sectorTrackerAway } from '../lib/sector-life-art';
import { isCoveredByCombat, subscribeCombatCover } from '../lib/combat-cover';
import { subscribeMotionPreference } from '../lib/motion-preference';
import {useSectorServiceRoutine} from '../lib/sector-service-routine';
import {layoutWandererLabels} from '../lib/wanderer-label-layout';
import {publishFigureGroundPosition} from '../lib/figure-ground-position';
import {GroundWorkTool} from './GroundWorkTool';
import { paintFishingTackle, paintGroundWorkTool, workGrip } from '../lib/ground-work-tool';
import {groundWorkPresentation} from '../lib/ground-work-surface';
import {inNpcLayer,layerNpcByDepth,npcBoard,useSectorNpcLayer} from '../lib/sector-npc-layer';
import { NpcQuestMarker } from './NpcQuestMarker';
import type { NpcMarker } from '../lib/npc-quest-marker';
import { speechBubbleLine } from '../lib/speech-bubble-line';

const GRID_W = 12;
const GRID_H = 12;
const PAD = 8;
const GAP = 1;
// A wanderer is another shinobi standing on the same ground you are, so it is
// drawn at exactly your size — see lib/sector-marker. It used to be 0.52 tiles
// against your 0.58 ("a touch smaller than the player's pin"), which on a phone
// was a 1.5px difference nobody could read as intent, only as inconsistency.
const BASE_ANCHOR = SECTOR_MARKER_ANCHOR;
const WALK_TILES_PER_SEC = 5.0; // ambles a little slower than the player (6.5)
const NOTICE_TILES = 3.6;       // how close before it turns toward you
const ENGAGE_TILES = 0.8;       // "we've met" distance
const ARM_DELAY_MS = 2200;      // grace after entering a sector before it can engage
// A hunter has to FIND you. It used to path to the player from anywhere on the
// board the moment it armed, which made an ambush unavoidable in every sector
// that happened to hold a bandit — not an ambush so much as a homing missile,
// and the reason the encounter rate read as one-in-twelve arrivals flat,
// regardless of where you were standing or how briefly you stayed.
//
// Now it hunts only what it can notice, and once it has you it commits: the
// leash is wider than the spot radius so a chase is a chase, not a yo-yo at the
// edge of the circle. With arrivals landing on the edge you travelled in from
// (arrivalTileFromOrigin), a bandit patrolling the far side genuinely misses
// you, and the rate falls out of the geometry instead of being dialled: cross
// a corner of the sector and you are usually clear, linger and you are found.
const HUNT_SPOT_TILES = 5.5;    // a hunter locks on inside this
const HUNT_LEASH_TILES = 8.0;   // ...and gives up outside this
// Reduced motion suppresses the ANIMATION, not the world. The loop used to
// return early for these players, which quietly exempted them from every road
// ambush in the game — a real gameplay asymmetry, not an accommodation. They
// now get the same encounters, closed in discrete steps on a timer instead of
// a per-frame tween.
// 200ms x WALK_TILES_PER_SEC lands on exactly ONE tile per step. That is the
// point of the number: the wanderer covers the same ground per second as it
// does animated — so the encounter plays out identically — while never making
// a large sudden jump, which is the motion reduced-motion users are actually
// asking to avoid. A coarser timer preserves the speed too, but by teleporting
// several tiles at once, which is worse for them than the tween was.
const REDUCED_STEP_MS = 200;
const SMOOTH_MAX_DT = 0.05;
const LABEL_LANES = 3;      // vertical lanes the name pill can sit in
let nextAmbientGreetingAt = 0;
let activeRoadSpeechUntil = 0;


function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
/** Stable 0..LABEL_LANES-1 lane for a wanderer's name pill (FNV-1a over the id). */
function labelLaneFor(id: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash % LABEL_LANES;
}
const colOf = (t: number) => t % GRID_W;
const rowOf = (t: number) => Math.floor(t / GRID_W);
const indoors=(life:LifeActor|undefined,p:{col:number;row:number},now:number)=>life?.hideAt!==undefined&&now>=life.hideAt&&Math.hypot(p.col-(life.hideTile??life.restTile)%12,p.row-Math.floor((life.hideTile??life.restTile)/12))<.18;
const visualActivity=(life:LifeActor,p:{col:number;row:number},now:number)=>groundWorkPresentation(life,lifeActivityAtPosition(life,p,life.hideAt!==undefined&&!indoors(life,p,now)?Math.min(now,life.hideAt-1):now));

export function SectorWanderer({
    wanderer,
    sector = Number(wanderer.id.split("-")[1]),
    playerIndex,
    biome,
    onEngage,
    routine:suppliedRoutine,
    familiar,
    markerFor,
    pose,
}: {
    /** Where a traveller on the road is now. It takes the place of a stationary actor's own small walk. */
    pose?: () => LoiterPosition;
    /** The "!" this NPC wears, or null for none. The owner decides (it knows the player's quests); no marker is drawn without it. */
    markerFor?: (w: Wanderer) => NpcMarker | null;
    wanderer: Wanderer;
    sector?: number;
    playerIndex: number;
    biome: Biome;
    onEngage: (w: Wanderer,presentation?:Pick<LifeActor,'activity'|'line'>) => boolean | void;
    /** Ambient routines use the same figure, portrait, grounding and motion as every other road NPC. */
    routine?: LifeActor;
    familiar?: boolean;
}) {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const figRef = useRef<HTMLDivElement | null>(null);
    const spriteRef = useRef<HTMLSpanElement | null>(null);
    const tackleRef=useRef<SVGSVGElement>(null),nativeReady=useRef(false);
    const workToolRef=useRef<SVGSVGElement>(null),reducedTool=useRef(prefersReducedMotion());

    // Story and service characters are placed by id, not by the board, so ground
    // them here: an actor standing in rock or a building is one nobody can reach.
    const homeTile = safeSectorTile(sector, wanderer.homeTile);
    // With nowhere to walk to, a place keeps to its own tile.
    const walkable = (tile: number) => !isPlaceFigure(wanderer.figure) && isWalkableTile(sector, tile, sectorObstaclesOn());
    const worldPlayer = useContext(WorldPlayerPosition);
    const crossing = useContext(WorldCrossing);
    const npcLayer = useSectorNpcLayer();
    const nativeWork=worldPlayer!==null&&wanderer.verb==='angler'&&(sector===6||sector===18);
    const service=useSectorServiceRoutine(sector,wanderer.id,nativeWork),routine=suppliedRoutine??service??undefined;
    const initialPose = routine ? lifeActorPosition(sector, routine, serverNow()) : wanderer.movement === "stationary"
        ? pose?.() ?? loiterPositionAt(wanderer.id, homeTile, serverNow(), walkable)
        : { col: colOf(homeTile), row: rowOf(homeTile) };
    const posRef = useRef<{ col: number; row: number; pause?: { start: number; end: number } }>(initialPose);
    const facingRef = useRef(1);
    const petDirection = useRef({ right: true, rear: false });
    const sizeRef = useRef({ w: 0, h: 0 });
    const metricsRef = useRef({ padX: PAD, padY: PAD, gapX: GAP, gapY: GAP });
    const rafRef = useRef(0);
    const lastTsRef = useRef(0);

    // movement brain (refs so the RAF loop never forces a re-render)
    const wpIndexRef = useRef(0);
    const pauseUntilRef = useRef(0);
    const greetedRef = useRef(false);
    // A hunter that has spotted you stays committed until it breaks the leash.
    const huntingRef = useRef(false);
    const stepTimerRef = useRef(0);

    // latest props for the long-lived RAF closure
    const playerRef = useRef(playerIndex);
    const onEngageRef = useRef(onEngage);
    const routineRef = useRef(routine);
    const wandererRef = useRef(wanderer);
    const poseOf = useRef(pose);
    useLayoutEffect(() => { poseOf.current = pose; }, [pose]);
    useEffect(() => { wandererRef.current = wanderer; }, [wanderer]);
    useLayoutEffect(() => { routineRef.current = routine; }, [routine]);
    useLayoutEffect(()=>{nativeReady.current=service!==undefined;},[service]);
    useEffect(() => { playerRef.current = playerIndex; }, [playerIndex]);
    useEffect(() => { onEngageRef.current = onEngage; }, [onEngage]);

    const [bubble, setBubble] = useState<string | null>(null);
    const bubbleTimer = useRef(0);
    function speak(line: string) {
        const now = performance.now();
        if (now < activeRoadSpeechUntil) return;
        activeRoadSpeechUntil = now + 3600;
        setBubble(speechBubbleLine(line));
        window.clearTimeout(bubbleTimer.current);
        bubbleTimer.current = window.setTimeout(() => setBubble(null), 3600);
    }

    const modelRef = useRef<SectorModelHandle>(null);
    const {portraitModels} = useSectorModelPins();
    const modelArtBase = useWorldModelArtBase();
    const playerGaits = usePlayerGaits();
    const fittedTravel = useRef(false);
    useLayoutEffect(() => { fittedTravel.current = worldPlayer !== null && playerGaits; }, [worldPlayer,playerGaits]);
    const img = wanderer.avatarImage || wandererAvatar(wanderer.avatarKey);
    const preferred = wanderer.figure ?? portraitModels.get(img) ?? portraitModels.get(wandererAvatar(wanderer.avatarKey))
        ?? ({ beast: "ember-fox", bandit: "world-bandit", wanderingSage: "wandering-sage", bountyHunter: "bounty-hunter", rivalMiner: "rival-miner" } as Record<string, string>)[wanderer.avatarKey] ?? wanderer.avatarKey;
    const standingKind = useNpcLook(wanderer.id, wanderer.name, preferred,
        wanderer.avatarImage || wanderer.verb === "legacyQuest" ? 1 : routine ? 2 : wanderer.verb === "quest" ? 3 : 4, !!wanderer.roadBeastArt);
    const modelKind = wanderer.roadBeastArt ? undefined : standingKind;
    const rhythm = postRhythm(wanderer.id);
    const modelWalking = useRef(false);
    const remainingRoadTiles = useRef<number | undefined>(undefined);
    const travelGait = useRef<SectorGait | undefined>(undefined);
    function tileSizePx(): number {
        const { padX, gapX } = metricsRef.current;
        return (sizeRef.current.w - 2 * padX - (GRID_W - 1) * gapX) / GRID_W;
    }
    const paint=useCallback(()=>{
        const fig = figRef.current;
        const { w, h } = sizeRef.current;
        if (!fig) return;
        const life=routineRef.current,now=serverNow();
        if(nativeWork&&nativeReady.current||life?.hideAt!==undefined)fig.style.visibility=!life||indoors(life,posRef.current,now)?'hidden':'';
        const presentation=life?visualActivity(life,posRef.current,now):undefined;
        if(life){const activity=presentation!.activity,title=`${life.name} · ${activity}`;
            if(fig.dataset.activity!==activity||fig.title!==title){fig.dataset.activity=activity;fig.title=title;fig.setAttribute('aria-label',`${life.name}: ${activity}. Talk`);}}
        if(!w||!h)return;
        const { padX, padY, gapX, gapY } = metricsRef.current;
        const cx = cellCentre(w, GRID_W, posRef.current.col, padX, gapX);
        const cy = cellCentre(h, GRID_H, posRef.current.row, padY, gapY);
        fig.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -${BASE_ANCHOR}%)`;
        layerNpcByDepth(wrapRef.current,posRef.current.row);
        publishFigureGroundPosition(fig, modelWalking.current ? { ...posRef.current, moving: true } : posRef.current);
        const roadPx = remainingRoadTiles.current === undefined ? undefined :
            remainingRoadTiles.current * (w-2*padX+gapX)/GRID_W;
        // The navigator already followed each segment between frames. A slow
        // paint on that route is still a stride, even after a long frame.
        const moving = modelWalking.current && !reducedTool.current;
        const routed = moving && roadPx !== undefined;
        modelRef.current?.place(cx,cy,w*WORLD_FIGURE_SCALE,moving,travelGait.current,routed,undefined,roadPx);
        layoutWandererLabels(fig);
        if (workToolRef.current) {
            const working = !!presentation && 'working' in presentation && presentation.working === true;
            paintGroundWorkTool(workToolRef.current, working, cx / w * 1200, cy / h * 1200, now,
                reducedTool.current, workGrip(fig, w, 1));
        }
        const fishing = life?.fishing;
        if (tackleRef.current) {
            const atBank = !!fishing && Math.hypot(posRef.current.col - fishing.bank % 12, posRef.current.row - Math.floor(fishing.bank / 12)) < .18;
            const side = fishing && fishing.water % 12 < fishing.bank % 12 ? -1 : 1;
            paintFishingTackle(tackleRef.current, fishing, atBank, cx / w * 1200, cy / h * 1200, now,
                reducedTool.current, workGrip(fig, w, side));
        }
        if (life?.workTool || fishing || fig.dataset.working) {
            const work = workToolRef.current?.style.visibility === 'visible' ? life?.workTool
                : tackleRef.current?.style.visibility === 'visible' ? 'fish' : undefined;
            if (work !== fig.dataset.working) {
                if (work) fig.dataset.working = work;
                else delete fig.dataset.working;
            }
        }
    },[nativeWork]);
    useLayoutEffect(()=>{paint();},[paint,routine,modelKind,modelArtBase]);
    function setWalking(on: boolean, modelMoving = on, gait?: SectorGait) {
        figRef.current?.classList.toggle("is-walking", on);
        modelWalking.current = modelMoving;
        travelGait.current = gait;
        if (!modelMoving) modelRef.current?.stop();
    }
    function faceTravel(from: {col: number; row: number}, horizontal: number, threshold: number) {
        if (wandererRef.current.roadBeastArt) {
            const { col, row } = posRef.current;
            const heading = petHeading(col - from.col, row - from.row, petDirection.current);
            petDirection.current = heading;
            spriteRef.current?.classList.toggle("pet-facing-away", heading.rear);
            facingRef.current = heading.right ? 1 : -1;
        } else if (Math.abs(horizontal) > threshold) facingRef.current = horizontal < 0 ? -1 : 1;
        applyFacing();
    }
    function applyFacing() {
        spriteRef.current?.style.setProperty("--face", String(facingRef.current));
        if (wanderer.id === PET_MENTOR_WANDERER_ID) figRef.current?.style.setProperty("--kuro-facing", String(-facingRef.current));
    }

    // Measure the parent .pixel-map grid (same approach as SectorAvatar).
    useLayoutEffect(() => {
        const grid = npcBoard(wrapRef.current, npcLayer);
        if (!grid) return;
        const ro = new ResizeObserver(() => {
            const r = grid.getBoundingClientRect();
            sizeRef.current = { w: r.width, h: r.height };
            const cs = getComputedStyle(grid);
            metricsRef.current = sectorGridSpacing(cs);
            const fig = figRef.current;
            if (fig) {
                const box = sectorMarkerBox(tileSizePx());
                fig.style.width = `${box.w}px`;
                fig.style.height = `${box.h}px`;
            }
            paint();
        });
        ro.observe(grid);
        return () => ro.disconnect();
    }, [paint, npcLayer]);

    // The movement loop.
    useEffect(() => {
        reducedTool.current = prefersReducedMotion();
        // In the connected world an actor may follow you onto its sector's open land.
        const clearance=()=>routineRef.current?.clearance;
        const navigate = createSectorNavigator(worldPlayer !== null);
        // Authored work and closing routes stay on the same board mask used by the server.
        let routineNavigate = createSectorNavigator(false,clearance);
        let routineDebtMs = 0;
        const canDepart = (dx: number, dy: number, speed: number) =>
            reducedTool.current || modelWalking.current || (modelRef.current?.roadDepartureReady(dx, dy, speed) ?? true);
        let armedAt: number | undefined;
        const schedule = () => {
            if (document.hidden || isCoveredByCombat()) return;
            if (reducedTool.current) stepTimerRef.current = window.setTimeout(() => tick(performance.now()), REDUCED_STEP_MS);
            else rafRef.current = requestAnimationFrame(tick);
        };
        const wps = (wanderer.waypoints.length ? wanderer.waypoints : [wanderer.homeTile]).map(tile => safeSectorTile(sector, tile));

        const tick = (ts: number) => {
            // Wait for the first paintable board before walking or arming an encounter.
            const { w, h } = sizeRef.current;
            if (!w || !h) {
                lastTsRef.current = 0;
                routineDebtMs = 0;
                setWalking(false);
                schedule();
                return;
            }
            armedAt ??= ts + ARM_DELAY_MS;
            const wanderer = wandererRef.current;
            if (!lastTsRef.current) lastTsRef.current = ts;
            const elapsedMs = Math.max(0, ts - lastTsRef.current);
            const reduced = reducedTool.current;
            const maxDt = reduced ? REDUCED_STEP_MS / 1000 : SMOOTH_MAX_DT;
            const dt = Math.min(maxDt, elapsedMs / 1000);
            lastTsRef.current = ts;

            const p = posRef.current;
            const candidate = worldPlayer?.current;
            const actual = candidate && candidate.sector === sector ? candidate : null;
            const pcol = actual?.col ?? colOf(playerRef.current);
            const prow = actual?.row ?? rowOf(playerRef.current);
            const distPlayer = Math.hypot(pcol - p.col, prow - p.row);
            const armed = ts >= armedAt;
            const life = routineRef.current;
            const away=!life&&sectorTrackerAway(sector,wanderer.id);
            if(figRef.current)figRef.current.style.visibility=away?'hidden':'';
            if(away){setWalking(false);schedule();return;}
            if(nativeWork&&nativeReady.current&&!life){if(figRef.current)figRef.current.style.visibility='hidden';setWalking(false);schedule();return;}
            if (life) {
                if (document.hidden) { setWalking(false); schedule(); return; }
                const now = serverNow();
                // Weather and event changes choose a new destination, never a new
                // position. The established navigator walks there through real ground.
                const motion = advanceAuthoredGroundMotion({
                    position: p, elapsedMs: elapsedMs + routineDebtMs, now,
                    maxStepMs: maxDt * 1000, speed: .6,
                    canDepart,
                    targetAt: at => lifeActorPosition(sector, life, reduced ? Math.floor(at / REDUCED_STEP_MS) * REDUCED_STEP_MS : at),
                    navigate: (position, target) => routineNavigate(sector, position, target),
                });
                routineDebtMs = motion.unconsumedMs;
                const traveled = Math.hypot(motion.position.col-p.col, motion.position.row-p.row);
                posRef.current = motion.position;
                // The live target moves every tick. Predict the arrival pose at
                // the authored waypoint so a long stride does not fetch a stop at every phase.
                const endpoint = lifeActorPosition(sector, life, now - routineDebtMs, "next-waypoint");
                remainingRoadTiles.current = Math.hypot(endpoint.col - motion.position.col, endpoint.row - motion.position.row);
                faceTravel(p, motion.facingDelta, .005);
                setWalking(motion.remainingDistance > .02 && !reduced, traveled > .00001 && !reduced); paint();
                if(indoors(life,posRef.current,now)){if(figRef.current)figRef.current.style.visibility='hidden';schedule();return;}
                const near = Math.hypot(pcol - posRef.current.col, prow - posRef.current.row) <= 1.8;
                if (!near) greetedRef.current = false;
                if (armed && near && !greetedRef.current) {
                    greetedRef.current = true;
                    // A passing greeting stays short. Full work instructions
                    // belong in Talk, and only one ambient resident speaks at once.
                    if (now >= nextAmbientGreetingAt) { nextAmbientGreetingAt = now + 45_000; speak(life.bark ?? (life.traveler ? 'Good to see you.' : 'Hello.')); }
                }
                schedule(); return;
            }
            const movement = wanderer.movement
                ?? ((wanderer.verb === "attack" || wanderer.verb === "bountyHunter") ? "pursue" : "patrol");
            // Pursuers HUNT: once they spot you they path to you and confront you,
            // and they keep coming until you break the leash. Patrol actors amble
            // and may approach nearby players; service/story actors loiter near
            // their authored spot and only greet when the player comes to them.
            const isHunter = movement === "pursue";
            if (isHunter) {
                if (distPlayer <= HUNT_SPOT_TILES) huntingRef.current = true;
                else if (distPlayer > HUNT_LEASH_TILES) huntingRef.current = false;
            }
            const closing = isHunter ? huntingRef.current : distPlayer <= NOTICE_TILES;
            // Slipping out of notice range re-arms the meeting, so a hunter you've
            // outrun can confront you again when it catches back up.
            if (distPlayer > NOTICE_TILES) greetedRef.current = false;

            if (movement === "stationary") {
                // The route follows the shared world clock, so leaving and
                // returning does not reset a passive actor to its home tile.
                // Quantize reduced motion to the same 200ms cadence as other AI.
                const now = serverNow();
                const pose = poseOf.current?.() ?? loiterPositionAt(wanderer.id, homeTile,
                    reduced ? Math.floor(now / REDUCED_STEP_MS) * REDUCED_STEP_MS : now, walkable);
                posRef.current = pose;
                faceTravel(p, pose.facing, 0);
                setWalking(pose.walking && !reduced);
                paint();
                const loiterDist = Math.hypot(pcol - pose.col, prow - pose.row);
                if (loiterDist > NOTICE_TILES) greetedRef.current = false;
                if (armed && loiterDist <= NOTICE_TILES && !greetedRef.current) {
                    greetedRef.current = true;
                    speak(wanderer.greeting);
                }
                schedule();
                return;
            }

            let tCol: number, tRow: number;

            if (armed && closing) {
                // ── Approach: walk up to the player ──────────────────────────
                if (distPlayer <= ENGAGE_TILES) {
                    setWalking(false);
                    if (!greetedRef.current) {
                        // A bandit confronts you (opens the Fight/Flee dialog);
                        // everyone else just greets — you click to interact.
                        // A confrontation refused because another hostile holds
                        // you stays un-greeted, so it engages once that is done.
                        if (isHunter) greetedRef.current = onEngageRef.current(wanderer) !== false;
                        else { greetedRef.current = true; speak(wanderer.greeting); }
                    }
                    schedule(); // hold adjacent
                    return;
                }
                tCol = pcol; tRow = prow;
            } else {
                // ── Patrol: amble between waypoints ──────────────────────────
                const cur = wps[wpIndexRef.current % wps.length];
                const atWp = Math.hypot(colOf(cur) - p.col, rowOf(cur) - p.row) < 0.06;
                if (atWp) {
                    if (ts < pauseUntilRef.current) { setWalking(false); schedule(); return; }
                    wpIndexRef.current = (wpIndexRef.current + 1) % wps.length;
                    pauseUntilRef.current = ts + 900 + Math.random() * 1600;
                }
                const next = wps[wpIndexRef.current % wps.length];
                tCol = colOf(next); tRow = rowOf(next);
            }

            // Patrolling and greeting NPCs walk at their own authored pace everywhere,
            // so their stride and arm swing play at 1x. Off the continuous road view
            // they used to amble at WALK_TILES_PER_SEC, which played the run clip at
            // 3.75x: arms swinging at player speed (owner, 2026-12-10). Only a hunter
            // that has locked on there still closes at the old pace, so an encounter
            // on that board plays out as before.
            const gait = armed && isHunter && closing ? 'run' : 'walk';
            const chase = gait === 'run' && !fittedTravel.current;
            const target = {col:tCol,row:tRow};
            const motion = advanceAuthoredGroundMotion({
                position:p, elapsedMs:chase ? dt*1000 : elapsedMs, now:ts,
                maxStepMs:(chase ? maxDt : SMOOTH_MAX_DT)*1000,
                speed:chase ? WALK_TILES_PER_SEC : sectorGaitTilesPerSecond[gait],
                canDepart,
                targetAt:()=>target, navigate:(position,goal)=>navigate(sector,position,goal),
            });
            posRef.current = motion.position;
            remainingRoadTiles.current = motion.remainingDistance;
            faceTravel(p, motion.facingDelta, .02);
            const moving = !reduced && Math.hypot(motion.position.col-p.col,motion.position.row-p.row) > .00001;
            setWalking(moving,moving,gait);
            paint();
            schedule();
        };

        let paused=document.hidden||isCoveredByCombat();
        const syncRoutine = () => {
            cancelAnimationFrame(rafRef.current); window.clearTimeout(stepTimerRef.current); lastTsRef.current = 0;
            routineDebtMs = 0;
            const reduced = prefersReducedMotion();
            reducedTool.current = reduced;
            const nextPaused = document.hidden || isCoveredByCombat();
            if (nextPaused || reduced) setWalking(false);
            if(paused&&!nextPaused&&routineRef.current){
                const now=serverNow(),pose=lifeActorPosition(sector,routineRef.current,reduced?Math.floor(now/REDUCED_STEP_MS)*REDUCED_STEP_MS:now);
                posRef.current={col:pose.col,row:pose.row};routineNavigate=createSectorNavigator(false,clearance);setWalking(false);paint();
            }
            paused=nextPaused;
            schedule();
        };
        const stopMotion = subscribeMotionPreference(syncRoutine);
        const stopCover = subscribeCombatCover(syncRoutine);
        document.addEventListener('visibilitychange', syncRoutine);
        schedule();
        return () => {
            stopMotion(); stopCover(); document.removeEventListener('visibilitychange', syncRoutine);
            cancelAnimationFrame(rafRef.current);
            window.clearTimeout(stepTimerRef.current);
            window.clearTimeout(bubbleTimer.current);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    function handleClick() {
        const current=routine?visualActivity(routine,posRef.current,serverNow()):undefined;
        onEngageRef.current(nativeWork&&current?{...wanderer,greeting:current.line}:wanderer,current);
    }

    const presentation=routine?lifeActivityAt(routine,serverNow()):undefined,tackle=routine?.fishing;
    // Name pills used to be one fixed height above every figure, so two
    // wanderers standing near each other printed overlapping, unreadable text.
    // A stable per-wanderer lane spreads them across three heights: it cannot
    // make a collision impossible on a 12x12 board, but it makes the common
    // case (two neighbours) legible, and it never jitters as they walk because
    // the lane comes from the id, not from where they happen to be standing.
    // Authored life already shares the batched collision packer. Start its names
    // near their owners rather than adding a second static vertical offset.
    const ofEvent = !!wanderer.figure || !!pose;
    const labelLane = routine || ofEvent ? 0 : labelLaneFor(wanderer.id);
    const questMarker = markerFor?.(wanderer) ?? null;

    return inNpcLayer(npcLayer, (
        <div className="sector-wanderer-overlay" ref={wrapRef}>
            {routine?.workTool&&<GroundWorkTool toolRef={workToolRef} tool={routine.workTool}/>}
            {tackle&&<svg ref={tackleRef} className="sector-fishing-tackle" viewBox="0 0 1200 1200" aria-hidden="true" data-water={tackle.water}>
                <path d={tackle.rod} stroke="#34291c" strokeWidth="5"/><path d={tackle.rod} stroke="#b29b6d" strokeWidth="2.5"/>
                <path d={tackle.cord} stroke="#e8dcc0" strokeWidth="1"/>
                <g transform={`translate(${(tackle.water%12+.5)*100} ${(Math.floor(tackle.water/12)+.5)*100})`}>
                    <ellipse className="sector-fishing-ripple" rx="10" ry="4"/>
                    <ellipse rx="3" ry="5" fill="#c39164" stroke="#493a29" strokeWidth="1"/>
                </g>
            </svg>}
            <div
                className="sector-avatar-figure sector-wanderer-figure"
                ref={figRef}
                role="button"
                tabIndex={0}
                aria-label={routine ? `${routine.name}: ${presentation!.activity}. Talk` : wanderer.name}
                data-life-resident={routine?.id}
                inert={crossing && !!routine}
                data-npc-look={modelKind ?? wanderer.roadBeastArt?.speciesId}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); if (!event.repeat) handleClick(); } }}
                onPointerDown={event => { if (event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId); }}
                onClick={handleClick}
                style={{ ["--post-cycle"]: rhythm.period + "ms", ["--post-offset"]: -rhythm.offset + "ms",
                    visibility:nativeWork&&service===null?'hidden':undefined } as CSSProperties}
            >
                {bubble && <span className="sector-wanderer-bubble">{bubble}</span>}
                <span className="sector-avatar-shadow" />
                {wanderer.id === PET_MENTOR_WANDERER_ID && <span className="tomoe-companion" aria-hidden="true" />}
                {modelKind && modelArtBase && <SectorModelFigure idleAtPost postId={wanderer.id} key={modelKind} ref={modelRef} kind={modelKind} artBase={modelArtBase} />}
                {!ofEvent && <span className="sector-avatar-aura" style={{ ["--aura"]: SECTOR_AURA[biome] } as CSSProperties} />}
                {modelKind && <PostGesture kind={modelKind} id={wanderer.id} life={routine} sector={sector}
                    playerTile={playerIndex} reception={familiar ? "familiar" : undefined} hostile={wanderer.movement === "pursue"}
                    job={wanderer.id === PET_MENTOR_WANDERER_ID ? wanderer.id : routine?.art ?? wanderer.archetype} />}
                <span className="sector-avatar-sprite" ref={spriteRef}>
                    <span className="sector-avatar-body">
                        {wanderer.roadBeastArt
                            ? <RoadBeastFigure key={wanderer.roadBeastArt.speciesId} art={wanderer.roadBeastArt} name={wanderer.name} />
                            : <WorldStandingFigure kind={standingKind} name={wanderer.name} />}
                    </span>
                </span>
                <span className="sector-wanderer-label" style={{ ["--label-lane"]: labelLane, borderBottomColor: wanderer.tellTint } as CSSProperties}>
                    {!routine && questMarker && <NpcQuestMarker marker={questMarker} />}
                    {wanderer.name}
                </span>
            </div>

        </div>
    ));
}
