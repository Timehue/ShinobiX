import { useLayoutEffect, useMemo, useRef } from "react";
import { isWalkableTile } from "../../../shared/sector-walk-mask";
import { useSectorObstacles } from "../lib/sector-obstacles";
import { clanBossPatrol, type WorldBossPatrolPose } from "../lib/world-boss-patrol";
import { clanBossWalkSheet } from "../lib/clan-boss-map-art";
import { worldBossServerNow } from "../lib/world-boss-event-api";
import "../styles/world-boss-map.css";

export type WorldSectorClanBossMarker = Readonly<{
    bossId: string;
    name: string;
    clanName: string;
    onOpen: () => void;
}>;

const GRID = 12;
const at = (col: number, row: number) => `translate(${col * 100}%, ${row * 100}%)`;
const tileOf = (pose: WorldBossPatrolPose) => Math.round(pose.row) * GRID + Math.round(pose.col);

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The week's Clan Boss in its operation sector. Only players in a clan see it,
 * and clicking it opens their own clan's Boss lobby, where a party is made of
 * clanmates only (api/clan-boss/party). It reuses the world boss's board
 * figure, so it keeps the same place under trail signs, wanderers and
 * structures and never takes their taps.
 *
 * It paces its sector on its walk sheet (lib/clan-boss-map-art) on the
 * server's clock, so every clan member sees it at the same point. Under Reduce
 * Motion it stands on its spot in the sheet's first frame, the idle pose. A
 * boss with no sheet is not drawn.
 */
export function SectorClanBossStandee({ sector, bossId, name, clanName, onOpen }: WorldSectorClanBossMarker & { sector: number }) {
    const obstacles = useSectorObstacles();
    const walk = clanBossWalkSheet(bossId);
    const patrol = useMemo(() => clanBossPatrol(sector, tile => isWalkableTile(sector, tile, obstacles)), [sector, obstacles]);
    const track = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const figure = useRef<HTMLSpanElement>(null);
    const nativeFacing = walk?.facing === "right" ? 1 : -1;

    useLayoutEffect(() => {
        const node = track.current;
        let shown = "";
        const show = (pose: WorldBossPatrolPose) => {
            const footprint = patrol.footprint(tileOf(pose)).join(" ");
            const key = `${pose.facing}|${pose.walking}|${footprint}`;
            if (key === shown) return;
            shown = key;
            if (figure.current) figure.current.style.transform = !walk || pose.facing === nativeFacing ? "" : "scaleX(-1)";
            button.current?.classList.toggle("is-walking", pose.walking);
            if (button.current) button.current.dataset.footprint = footprint;
        };
        const rest = { col: patrol.restTile % GRID, row: Math.floor(patrol.restTile / GRID), walking: false, facing: patrol.restFacing } as const;
        if (!walk || !node || patrol.cycleMs <= 0 || typeof node.animate !== "function" || prefersReducedMotion()) {
            show(rest);
            return;
        }
        const animation = node.animate(
            patrol.frames.map(frame => ({ transform: at(frame.col, frame.row), offset: frame.offset })),
            { duration: patrol.cycleMs, iterations: Infinity },
        );
        animation.currentTime = worldBossServerNow() % patrol.cycleMs;
        let timer = 0;
        const update = () => {
            window.clearTimeout(timer);
            const ms = Number(animation.currentTime) || 0;
            show(patrol.poseAt(ms));
            // Wake for the next start, stop or turn, and at least every quarter
            // second so the tap footprint follows the figure.
            timer = window.setTimeout(update, Math.min(250, patrol.untilChange(ms) + 16));
        };
        update();
        return () => {
            window.clearTimeout(timer);
            animation.cancel();
        };
    }, [patrol, walk, nativeFacing]);

    if (!walk) return null;
    const label = `${name}, Clan Boss. Open ${clanName}'s Clan Boss lobby`;
    return (
        <div ref={track} className="sector-world-boss-track" style={{ transform: at(patrol.restTile % GRID, Math.floor(patrol.restTile / GRID)) }}>
            <button ref={button} type="button" className="sector-world-boss is-clan-boss has-walk-sheet"
                data-footprint={patrol.footprint(patrol.restTile).join(" ")} onClick={onOpen} title={label} aria-label={label}>
                <span ref={figure} className="sector-world-boss-figure">
                    <span className="sector-world-boss-sprite is-clan-boss" style={{ backgroundImage: `url("${walk.sheet}")` }} />
                </span>
                <span className="sector-world-boss-name is-clan-boss">{name}<small>Clan Boss · clan only</small></span>
            </button>
        </div>
    );
}
