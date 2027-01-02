import { useEffect, useRef, type RefObject } from "react";
import { companionTrail, type CompanionLeader } from "../lib/companion-trail";
import { fieldPetSheet } from "../lib/field-pet";
import { fieldPetContact, companionFrame, FIELD_PET_FRAMES, paintFieldPet } from "../lib/field-pet-motion";
import { worldFootOrder } from "../lib/world-foot-order";

type Props = {
    id: string;
    position?: RefObject<CompanionLeader | null>;
    marker?: RefObject<HTMLDivElement | null>;
    coast?: boolean;
    paused?: boolean;
};

// A sibling owns the pet. Nothing is written to the player marker, collision
// grid, route, encounter state or save. The coast sorts both by their feet.
export function WorldCompanion({ id, position, marker, coast, paused }: Props) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const surface = canvas.current;
        const host = surface?.parentElement?.parentElement;
        const c = surface?.getContext("2d");
        if (!surface || !host || !c || paused) return;
        const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const image = new Image();
        const follow = companionTrail();
        const legacy = position ? undefined : host.querySelector<HTMLElement>(".sector-avatar-overlay .sector-avatar-figure");
        let legacyPoint: CompanionLeader | undefined;
        const readPoint = () => {
            if (!legacy) return;
            const anchor = /translate\(([-.\d]+)px,\s*([-.\d]+)px\)/.exec(legacy.style.transform);
            const tilePx = host.clientWidth / 12;
            if (anchor && tilePx > 0) legacyPoint = {
                x: Number(anchor[1]) / tilePx, y: Number(anchor[2]) / tilePx, tilePx, running: false,
            };
        };
        const observer = legacy ? new MutationObserver(readPoint) : null;
        if (legacy) observer?.observe(legacy, { attributeFilter: ["style"] });
        readPoint();
        let raf = 0, previousFrame = -1, previousSize = 0;
        let lastX = NaN, lastY = NaN, lastOrder = "";
        function draw(time: number) {
            raf = requestAnimationFrame(draw);
            const at = position?.current ?? legacyPoint;
            if (!surface || !c || !host || !at || !at.tilePx || document.hidden) return;
            const pose = follow(at, time, motion.matches);
            const size = Math.max(25, at.tilePx * .86);
            const baseX = legacy ? at.x * at.tilePx : coast ? parseFloat(marker?.current?.style.left || "0") : 0;
            const baseY = legacy ? at.y * at.tilePx : coast ? parseFloat(marker?.current?.style.top || "0") : 0;
            const x = baseX + (pose.x - at.x) * at.tilePx, y = baseY + (pose.y - at.y) * at.tilePx;
            if (size !== previousSize) {
                previousSize = size;
                surface.style.width = surface.style.height = size + "px";
                surface.style.left = surface.style.top = legacy || coast ? "0" : "50%";
                lastX = NaN;
            }
            if (lastX !== x || lastY !== y) {
                lastX = x;
                lastY = y;
                surface.style.transform = `translate3d(${x - size / 2}px,${y - size * .91}px,0)`;
            }
            const order = coast && host.hasAttribute("data-foot-sort")
                ? String(worldFootOrder(y / (12 * at.tilePx))) : y > baseY ? "13" : "11";
            if (order !== lastOrder) surface.style.zIndex = lastOrder = order;
            const clock = motion.matches ? 0 : time - pose.start;
            const { row, column } = companionFrame(id, clock, pose.motion, pose.heading);
            const key = row * FIELD_PET_FRAMES + column;
            if (key === previousFrame) return;
            if (pose.motion !== surface.dataset.motion) surface.dataset.motion = pose.motion;
            const direction = String(Math.floor(row / 3));
            if (surface.dataset.direction !== direction) surface.dataset.direction = direction;
            previousFrame = key;
            c.clearRect(0, 0, 192, 192);
            c.save();
            // Keep the whole atlas cell inside this small canvas and position the shadow under the feet.
            const pivot = fieldPetContact(id, pose.heading);
            const footX = 96 + (pivot.x - .5) * 165 / .93;
            const footY = 174 + (pivot.y - .965) * 165 / .93;
            c.translate(footX, footY - 1);
            c.scale(1, .21);
            const shadow = c.createRadialGradient(0, 0, 0, 0, 0, 73);
            shadow.addColorStop(0, "rgba(30,19,26,.5)");
            shadow.addColorStop(1, "rgba(30,19,26,0)");
            c.fillStyle = shadow;
            c.fillRect(-74, -74, 148, 148);
            c.restore();
            paintFieldPet(c, image, id, footX, footY, 165, pose.heading, pose.motion, clock);
        }
        image.onload = () => { raf = requestAnimationFrame(draw); };
        image.src = fieldPetSheet(id);
        return () => {
            image.onload = null;
            cancelAnimationFrame(raf);
            observer?.disconnect();
        };
    }, [id, position, marker, coast, paused]);
    return <span style={{ display: "contents" }} aria-hidden="true">
        <canvas key={id} ref={canvas} data-world-companion={id} width={192} height={192}
            style={{ position: "absolute", pointerEvents: "none", border: 0, padding: 0, background: "none", inset: "auto" }} />
    </span>;
}
