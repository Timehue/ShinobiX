import { useLayoutEffect, useRef } from "react";
import { battleMotionArt } from "./battlefield-motion-art";
import { isWeeklyBossFigure } from "./weekly-boss-art";

// One cycle per 1.6 tiles. Pathfinding, frame rate and the encounter prompt
// can pause the chase at any time, so step on distance, never a second clock.
export function useWeeklyBossStride(figure?: string) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const pose = useRef<(distance: number, prepare: boolean) => void>(() => {});
    useLayoutEffect(() => {
        const node = canvas.current;
        if (!node || !figure || !isWeeklyBossFigure(figure)) return;
        const art = battleMotionArt(figure);
        const ctx = node.getContext("2d");
        if (!art || !ctx) return;
        const body = node.parentElement;
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const image = new Image();
        image.decoding = "async";
        let travelled = 0;
        let ready = false;
        let cell = 0;
        const paint = () => {
            if (!ready || media.matches || node.dataset.cell === String(cell)) return;
            ctx.clearRect(0, 0, 160, 160);
            ctx.drawImage(image, cell % 4 * 160, Math.floor(cell / 4) * 160, 160, 160, 0, 0, 160, 160);
            if (node.dataset.cell === undefined) body?.classList.add("has-weekly-strides");
            node.dataset.cell = String(cell);
        };
        pose.current = (distance, prepare) => {
            travelled = distance > 0 ? (travelled + distance) % 1.6 : 0;
            cell = distance > 0 ? 8 + Math.floor(travelled / 0.4) : prepare ? 1 : 0;
            paint();
        };
        image.onload = () => {
            ready = image.naturalWidth === 640 && image.naturalHeight === 480;
            paint();
        };
        const sync = () => {
            if (media.matches) {
                body?.classList.remove("has-weekly-strides");
                delete node.dataset.cell;
            }
            else if (!image.src) image.src = art.url;
            else paint();
        };
        sync();
        media.addEventListener("change", sync);
        return () => {
            pose.current = () => {};
            image.onload = null;
            media.removeEventListener("change", sync);
            body?.classList.remove("has-weekly-strides");
            delete node.dataset.cell;
        };
    }, [figure]);
    return { canvas, pose };
}
