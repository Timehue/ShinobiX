import { useNpcLook } from "../lib/npc-looks";
import { useWeeklyBossStride } from "../lib/use-weekly-boss-stride";
import { WorldStandingFigure } from './WorldStandingFigure';
import { PostGesture } from './PostGesture';
/*
 * SectorWeeklyBossActor — the roaming weekly boss as an in-sector figure
 * (roaming-weekly-boss-plan, Phase 3).
 *
 * A menacing, oversized billboard that ALWAYS hunts: once armed it bears down on
 * the player from across the 12×12 sector grid, and on contact fires onEngage()
 * — the Stand/Flee telegraph. <WorldMap> only mounts it when the player is
 * physically standing in the boss's current sector (and it's off cooldown with
 * attempts left), so its mere presence IS the "the boss is here" signal.
 *
 * Forked from SectorWanderer (rather than reused) so the live wanderer system
 * (always on) is untouched, and so the boss can loom larger and
 * use its own figure. Renderer/movement only — the fight is launched by
 * <WorldMap>'s Stand & Fight prompt (lib/weekly-boss-launch.ts), so nothing
 * here touches combat.
 */
import { type CSSProperties, useCallback, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { nearestSectorGait } from "../../../shared/sector-gait-rates";
import { WorldPlayerPosition } from '../lib/world-player-position';
import { publishFigureGroundPosition } from '../lib/figure-ground-position';
import { GameArtIcon } from "./GameArtIcon";
import type { Biome } from "../types/core";
import { safeSectorTile, useWorldModelArtBase } from "../lib/sector-obstacles";
import { createSectorNavigator } from "../lib/sector-path-waypoint";
import { cellCentre, sectorGridSpacing, SECTOR_AURA, SECTOR_BOSS_SCALE, SECTOR_MARKER_ANCHOR, sectorMarkerBox, WORLD_FIGURE_SCALE } from "../lib/sector-marker";
import { wandererAvatar } from "../lib/wanderer-art";
import { useSectorModelPins } from "../lib/sector-model-pins";
import { SectorModelFigure, type SectorModelHandle } from "./SectorModelFigure";
import { isCoveredByCombat, subscribeCombatCover } from '../lib/combat-cover';
import { subscribeMotionPreference } from '../lib/motion-preference';
import { inNpcLayer, layerNpcByDepth, npcBoard, useSectorNpcLayer } from "../lib/sector-npc-layer";

const GRID_W = 12;
const GRID_H = 12;
const PAD = 8;
const GAP = 1;
// The boss is the ONE figure allowed to be bigger than everyone else, and it is
// bigger by an explicit multiple of the shared marker size rather than by its own
// magic numbers — so it keeps looming no matter what the base size becomes.
const BASE_ANCHOR = SECTOR_MARKER_ANCHOR;
const WALK_TILES_PER_SEC = 4.4; // a heavy, deliberate stalk
const CHASE_GAIT = nearestSectorGait(WALK_TILES_PER_SEC / SECTOR_BOSS_SCALE, false);
const ENGAGE_TILES = 0.9;       // "it's upon you" distance → open the Stand/Flee prompt
const ARM_DELAY_MS = 1400;      // a beat after you enter before it lunges
// Reduced motion drops the ANIMATION, not the encounter — the fix SectorWanderer
// already made. The boss used to stand frozen on its home tile in the top row,
// where a phone's board edge mostly clips it, so those players never met the
// roaming boss unless they found and tapped a sliver of it. It now stalks in
// discrete steps: 4.4 tiles/s x 0.2 s = 0.88 of a tile, never a big jump.
const REDUCED_STEP_MS = 200;
const SMOOTH_MAX_DT = 0.05;

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
const colOf = (t: number) => t % GRID_W;
const rowOf = (t: number) => Math.floor(t / GRID_W);
// Leave room above its feet for the full painting and the name during the wind-up.
const HOME_TILE = 4 * GRID_W + 5;

export function SectorWeeklyBossActor({
    sector,
    playerIndex,
    biome,
    portrait,
    figure,
    name,
    onEngage,
}: {
    sector?: number;
    playerIndex: number;
    biome: Biome;
    portrait?: string;
    figure?: string;
    name: string;
    onEngage: () => boolean | void;
}) {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const figRef = useRef<HTMLDivElement | null>(null);
    const spriteRef = useRef<HTMLSpanElement | null>(null);
    const { canvas, pose } = useWeeklyBossStride(figure);
    const modelRef = useRef<SectorModelHandle>(null);
    const modelMoving = useRef(false);
    const reducedMotion = useRef(prefersReducedMotion());
    const modelArtBase = useWorldModelArtBase();
    const { portraitModels } = useSectorModelPins();
    // The public fallback contains the same artwork as this canonical portrait.
    // Unrelated administrator portraits must not acquire a different character's body.
    const canonical = wandererAvatar("hollow-warden");
    const modelPortrait = !portrait || portrait === "/portraits/hollow-warden.webp" ? canonical : portrait;
    const modelKind = figure ? undefined : portraitModels.get(modelPortrait);
    const standingKind = useNpcLook('weekly-' + name, name, modelKind ?? (modelPortrait === canonical ? 'hollow-warden' : 'patrol'), 0, !!figure);

    const home = sector === undefined ? HOME_TILE : safeSectorTile(sector, HOME_TILE);
    const posRef = useRef({ col: colOf(home), row: rowOf(home) });
    const facingRef = useRef(1);
    const sizeRef = useRef({ w: 0, h: 0 });
    const metricsRef = useRef({ padX: PAD, padY: PAD, gapX: GAP, gapY: GAP });
    const rafRef = useRef(0);
    const stepTimerRef = useRef(0);
    const lastTsRef = useRef(0);
    const greetedRef = useRef(false);

    // latest props for the long-lived RAF closure
    const playerRef = useRef(playerIndex);
    const worldPlayer = useContext(WorldPlayerPosition);
    const npcLayer = useSectorNpcLayer();
    const onEngageRef = useRef(onEngage);
    useEffect(() => { playerRef.current = playerIndex; }, [playerIndex]);
    useEffect(() => { onEngageRef.current = onEngage; }, [onEngage]);

    function tileSizePx(): number {
        const { padX, gapX } = metricsRef.current;
        return (sizeRef.current.w - 2 * padX - (GRID_W - 1) * gapX) / GRID_W;
    }
    const paint = useCallback(() => {
        const fig = figRef.current;
        const { w, h } = sizeRef.current;
        if (!fig || !w || !h) return;
        const { padX, padY, gapX, gapY } = metricsRef.current;
        const cx = cellCentre(w, GRID_W, posRef.current.col, padX, gapX);
        const cy = cellCentre(h, GRID_H, posRef.current.row, padY, gapY);
        fig.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -${BASE_ANCHOR}%)`;
        layerNpcByDepth(wrapRef.current, posRef.current.row);
        publishFigureGroundPosition(fig, { ...posRef.current, scale: SECTOR_BOSS_SCALE });
        // The chase caps each step even after a slow frame. Follow that ground
        // distance so a rendering pause cannot reset a moving boss to idle.
        const moving = modelMoving.current && !reducedMotion.current;
        modelRef.current?.place(cx, cy, w * SECTOR_BOSS_SCALE * WORLD_FIGURE_SCALE, moving, moving ? CHASE_GAIT : undefined, moving);
    }, []);
    useLayoutEffect(() => { paint(); }, [paint, modelKind, modelArtBase]);
    function setWalking(on: boolean) {
        figRef.current?.classList.toggle("is-walking", on);
        modelMoving.current = on;
        if (!on) modelRef.current?.stop();
    }
    function applyFacing() { spriteRef.current?.style.setProperty("--face", String(facingRef.current)); }

    // Measure the parent .pixel-map grid (same approach as SectorAvatar/SectorWanderer).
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
                const box = sectorMarkerBox(tileSizePx(), SECTOR_BOSS_SCALE);
                fig.style.width = `${box.w}px`;
                fig.style.height = `${box.h}px`;
            }
            paint();
        });
        ro.observe(grid);
        return () => ro.disconnect();
    }, [paint, npcLayer]);

    // The stalk loop — always hunts the player.
    useEffect(() => {
        let armedAt: number | undefined;
        const schedule = () => {
            if (document.hidden || isCoveredByCombat()) return;
            if (reducedMotion.current) stepTimerRef.current = window.setTimeout(() => tick(performance.now()), REDUCED_STEP_MS);
            else rafRef.current = requestAnimationFrame(tick);
        };
        const navigate = createSectorNavigator(worldPlayer !== null);

        const tick = (ts: number) => {
            const { w, h } = sizeRef.current;
            if (!w || !h) {
                lastTsRef.current = 0;
                setWalking(false);
                schedule();
                return;
            }
            armedAt ??= ts + ARM_DELAY_MS;
            if (!lastTsRef.current) lastTsRef.current = ts;
            const reduced = reducedMotion.current;
            const maxDt = reduced ? REDUCED_STEP_MS / 1000 : SMOOTH_MAX_DT;
            const dt = Math.max(0, Math.min(maxDt, (ts - lastTsRef.current) / 1000));
            lastTsRef.current = ts;

            const p = posRef.current;
            const candidate = worldPlayer?.current;
            const actual = candidate && candidate.sector === sector ? candidate : null;
            const pcol = actual?.col ?? colOf(playerRef.current);
            const prow = actual?.row ?? rowOf(playerRef.current);
            const distPlayer = Math.hypot(pcol - p.col, prow - p.row);
            const armed = ts >= armedAt;
            // Re-arm the lunge if the player breaks well away, so it confronts
            // them again when it catches back up.
            if (distPlayer > ENGAGE_TILES * 3) greetedRef.current = false;

            let tCol: number, tRow: number;
            if (armed) {
                if (distPlayer <= ENGAGE_TILES) {
                    setWalking(false);
                    pose.current(0, false);
                    paint();
                    if (!greetedRef.current) greetedRef.current = onEngageRef.current() !== false; // refused = retry next tick
                    schedule(); // hold adjacent
                    return;
                }
                tCol = pcol; tRow = prow; // ALWAYS hunt toward the player
            } else {
                tCol = p.col; tRow = p.row; // hold at spawn during the arm delay
            }

            if (sector !== undefined) {
                const next = navigate(sector, p, { col: tCol, row: tRow });
                tCol = next.col; tRow = next.row;
            }
            const dx = tCol - p.col, dy = tRow - p.row;
            const dist = Math.hypot(dx, dy);
            const step = WALK_TILES_PER_SEC * dt;
            setWalking(!reduced && dist > 0.02);
            const aim = armed ? dx : pcol - p.col;
            if (Math.abs(aim) > 0.02) { facingRef.current = aim < 0 ? -1 : 1; applyFacing(); }

            if (dist <= step || dist < 0.02) {
                posRef.current = { col: tCol, row: tRow };
            } else {
                posRef.current = { col: p.col + (dx / dist) * step, row: p.row + (dy / dist) * step };
            }
            pose.current(dist > 0.02 ? Math.min(step, dist) : 0, !armed && armedAt - ts <= 280);
            paint();
            schedule();
        };

        // Both schedulers are torn down, or a reduced-motion timer would outlive
        // the sector and keep stalking a player who has already travelled on.
        const stop = () => {
            cancelAnimationFrame(rafRef.current);
            window.clearTimeout(stepTimerRef.current);
            lastTsRef.current = 0;
        };
        const sync = () => {
            stop();
            const reduced = prefersReducedMotion();
            reducedMotion.current = reduced;
            if (document.hidden || isCoveredByCombat() || reduced) setWalking(false);
            schedule();
        };
        const stopCover = subscribeCombatCover(sync);
        const stopMotion = subscribeMotionPreference(sync);
        document.addEventListener('visibilitychange', sync);
        paint();
        sync();
        return () => {
            stopMotion();
            stopCover();
            document.removeEventListener('visibilitychange', sync);
            stop();
        };
    }, [sector, worldPlayer, paint, pose]);

    return inNpcLayer(npcLayer, (
        <div className="sector-wanderer-overlay sector-weekly-boss" ref={wrapRef}>
            <div
                className="sector-avatar-figure sector-wanderer-figure" data-npc-look={figure ? undefined : standingKind}
                ref={figRef}
                role="button"
                tabIndex={0}
                aria-label={`Challenge ${name}, Weekly Boss`}
                onKeyDown={event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    if (!event.repeat) onEngageRef.current();
                }}
                title={`${name}, the Weekly Boss, is coming for you`}
                onClick={() => onEngageRef.current()}
            >
                {modelKind && modelArtBase && <SectorModelFigure idleAtPost postId={name} key={standingKind} ref={modelRef} kind={standingKind} artBase={modelArtBase} />}
                <span className="sector-avatar-shadow" />
                <span className="sector-avatar-aura" style={{ ["--aura"]: SECTOR_AURA[biome] } as CSSProperties} />
                {!figure && <PostGesture kind={standingKind} job={standingKind} id={name} sector={sector} playerTile={playerIndex} hostile />}
                <span className="sector-avatar-sprite" ref={spriteRef}>
                    <span className="sector-avatar-body">
                        {figure
                            ? <>
                                <canvas ref={canvas} className="weekly-boss-stride" width={160} height={160} aria-hidden="true" />
                                <img className="weekly-boss-figure" src={figure} alt="" draggable={false} />
                            </>
                            : <WorldStandingFigure kind={standingKind} name={name} />}
                    </span>
                </span>
                <span className="sector-wanderer-label" style={{ color: "#ffd9cc", fontWeight: 700 }}><GameArtIcon kind="attack" size={15} /> {name}</span>
            </div>
        </div>
    ));
}
