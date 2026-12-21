import { publishFigureGroundPosition } from '../../lib/figure-ground-position';
import { worldFootOrder } from '../../lib/world-foot-order';
import { worldStandingFigureUrl } from '../../../../shared/world-standing-figure';
import { useLayoutEffect, useRef } from "react";
import { SectorModelFigure, type SectorModelHandle } from "../../components/SectorModelFigure";
import { useWorldModelArtBase } from "../../lib/sector-obstacles";
import { isPlayerModel, starterModel } from "../../lib/player-model";
import type { Character } from "../../types/character";
import { lifeActorPosition, type LifeMotion } from '../../../../shared/sector-life-motion';
import { playerGaitTilesPerSecond } from "../../../../shared/sector-gait-rates";
import { serverClockOffsetMs } from '../../lib/server-clock';
import { useSprintStyle } from "../../lib/player-model";
import { centre, col, GRID, residentFootPosition, row } from "./coast-grid";
import { isCoveredByCombat, subscribeCombatCover } from "../../lib/combat-cover";

// Sector models are authored for a 1080-unit landscape. A room shows a much shorter span of ground.
export const COURTYARD_MODEL_SCALE = 1.34;
export const ROOM_MODEL_SCALE = 3.25;
export function useCoastFigure<T extends HTMLElement>(scale: number, tile: number, motion?: LifeMotion, gait: 'walk' | 'run' = 'walk', ambient = false, feet?: [number, number]) {
    const anchor = useRef<T>(null), figure = useRef<SectorModelHandle>(null);
    const base = useWorldModelArtBase();
    const last = useRef<{ x: number; y: number } | null>(null);
    useLayoutEffect(() => {
        const floor = anchor.current?.parentElement;
        const element = anchor.current;
        if (!element || !floor) return;
        const street = scale === COURTYARD_MODEL_SCALE;
        let width = floor.clientWidth, frame = 0;
        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        const start = performance.now();
        const from = last.current ?? { x: col(tile), y: row(tile) };
        const distance = Math.hypot(col(tile) - from.x, row(tile) - from.y);
        const duration = distance / playerGaitTilesPerSecond[gait];
        const draw = (now: number) => {
            const seconds = (now - start) / 1000;
            let x = col(tile), y = row(tile), moving = false;
            const pacing = motion && !(ambient && reduced.matches);
            if (motion && pacing) {
                const pose = lifeActorPosition(0, { restTile: tile, motion }, Date.now() + serverClockOffsetMs());
                x = pose.col; y = pose.row; moving = pose.walking;
            } else if (!feet && seconds < duration && distance <= 1.5 && !reduced.matches) {
                x = from.x + (x - from.x) * seconds / duration;
                y = from.y + (y - from.y) * seconds / duration;
                moving = true;
            }
            if (feet) ({ x, y } = residentFootPosition(tile, feet, x, y));
            if (moving || motion || distance || feet) {
                element.style.left = (x + .5) / 12 * 100 + '%';
                element.style.top = (y + .5) / 12 * 100 + '%';
            }
            last.current = { x, y };
            if (floor.hasAttribute('data-foot-sort')) element.style.zIndex = String(worldFootOrder((y + .5) / 12));
            if (street) {
                const depth = (y + .5) / 12;
                element.style.zIndex = String(Math.round(depth * 100));
                element.style.scale = String(.84 + depth * .3);
            }
            element.classList.toggle("is-walking", moving);
            publishFigureGroundPosition(element, { col: x, row: y, moving });
            figure.current?.place(x * width / 12, y * width / 12, width * scale, moving && !reduced.matches, gait, true);
            frame = 0;
            // A figure nobody can see (hidden tab, a fight covering the map, scrolled or
            // panned out of the view) draws nothing. Its position is a function of the
            // clock, so it is right again on the first frame after it comes back.
            const live = pacing || moving || figure.current?.stop();
            if (live && shown()) frame = requestAnimationFrame(draw);
            // Off the view, a walking patrol still moves its box twice a second, so it can
            // walk back into view on a still camera and wake the observer below.
            else if (pacing && !onScreen && !idle) idle = window.setTimeout(() => { idle = 0; if (!frame) draw(performance.now()); }, 500);
        };
        let onScreen = true, idle = 0;
        // The browser already holds frames back in a hidden tab.
        const shown = () => onScreen && !isCoveredByCombat();
        const wake = () => { if (!frame && shown()) draw(performance.now()); };
        draw(start);
        const observer = new ResizeObserver(() => {
            width = floor.clientWidth;
            cancelAnimationFrame(frame);
            draw(performance.now());
        });
        observer.observe(floor);
        const seen = new IntersectionObserver(entries => { onScreen = entries.at(-1)!.isIntersecting; wake(); }, { rootMargin: '120px' });
        seen.observe(element);
        reduced.addEventListener('change', wake);
        const stopCover = subscribeCombatCover(wake);
        return () => { reduced.removeEventListener('change', wake); cancelAnimationFrame(frame); clearTimeout(idle); observer.disconnect(); seen.disconnect(); stopCover(); };
    }, [base, scale, tile, motion, gait, ambient, feet]);
    return { anchor, figure, base };
}
export function SettlementPlayer({ character, avatar, tile, scale, gait, speakerFeet }: {
    character: Character; avatar?: string | null; tile: number; scale: number; gait: 'walk' | 'run';
    speakerFeet?: [number, number];
}) {
    const { anchor, figure, base } = useCoastFigure<HTMLSpanElement>(scale, tile, undefined, gait);
    const style = useSprintStyle();
    const kind = starterModel(avatar ?? "", character.starterWorldModel);
    const fallback = worldStandingFigureUrl(kind);
    const equipped = isPlayerModel(character.playerModel) ? character.playerModel : undefined;
    // A route often ends with a step away from the speaker. Turn only once the conversation starts.
    const restLook = speakerFeet && [speakerFeet[0] * GRID / 100 - col(tile) - .5, speakerFeet[1] * GRID / 100 - row(tile) - .5] as const;
    return <span ref={anchor} className="stairs-player" style={centre(tile)} aria-hidden="true">
        <img className="sector-avatar-sprite" src={fallback} alt="" />
        {base && <SectorModelFigure ref={figure} kind={kind} style={style} equipped={equipped} artBase={base} restLook={restLook} self />}
    </span>;
}

