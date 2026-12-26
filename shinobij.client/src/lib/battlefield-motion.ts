import { watchBattlefieldActor, type BattleCue } from "./battlefield-cues";
import { canStartStride, poseAt, poseTrack, type PoseTrack, type SheetSize } from "./battlefield-poses";
import { battleMotionArt } from "./battlefield-motion-art";
import { modelMotion } from "./battlefield-model-motion";
import { modelPoseTrack } from "./battlefield-model-poses";
import type { BattlefieldModelSprite } from "./use-battlefield-model-sprite";
import { paintBattleStrike, warmBattleStrokes } from "./battlefield-strikes";
import { prefersReducedMotion } from "./device-tier";
import { ARENA_MOVE_STEP_MS } from "./combat-presentation";

const CELL = 160;

function layout(image: HTMLImageElement): SheetSize | undefined {
    const cols = image.naturalWidth / CELL;
    const rows = image.naturalHeight / CELL;
    if (cols === 8 && rows === 5) return 40;
    if (cols === 5 && rows === 4) return 20;
    if (cols === 4 && rows === 3) return 12;
}

/** Draw only at pose changes. The movement reaction, hit badge and aiming
 * button retain their own clocks. A late decode catches up to the live cue. */
export function mountBattleMotion(anchor: HTMLElement, canvas: HTMLCanvasElement, src: string, visual?: string,
    loaded?: BattlefieldModelSprite) {
    const art = battleMotionArt(src, visual);
    const model = !art && loaded?.url === src ? modelMotion(loaded, draw) : undefined;
    const weapon = model ? loaded?.combatWeapon : undefined;
    const surface = (art || model) && canvas.getContext("2d");
    const image = art && surface ? new Image() : undefined;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let count: SheetSize | undefined;
    let current: BattleCue | undefined;
    let track: PoseTrack | undefined;
    let timer: number | undefined;
    let travel: Animation | undefined;
    let attacks = 0;
    let runStart = 0;
    let stopped = false;

    function showStill() {
        delete anchor.dataset.battlefieldSheet;
        delete canvas.dataset.page;
        delete canvas.dataset.cell;
        delete canvas.dataset.action;
        delete canvas.dataset.castPhase;
    }

    function draw() {
        if (!surface || stopped) return;
        window.clearTimeout(timer);
        const reduced = prefersReducedMotion();
        if (model && reduced) {
            showStill();
            delete canvas.dataset.aim;
            return;
        }
        const elapsed = current ? performance.now() - current.at : 0;
        const { cell, lift, next } = track && !reduced
            ? poseAt(track, elapsed) : { cell: 0, lift: 0, next: undefined };
        let active = cell !== 0;
        if (model) {
            const pose = model.paint(surface, cell, lift);
            // A cast can decode even when the guard page is unavailable.
            // Reveal the equipped still on recovery instead of freezing a spell.
            if (!pose) {
                showStill();
                if (cell === 0) delete canvas.dataset.aim;
                return;
            }
            canvas.dataset.cell = String(pose.frame);
            canvas.dataset.page = pose.page;
            active = pose.active;
        } else if (count && image) {
            const cols = image.naturalWidth / CELL;
            surface.clearRect(0, 0, CELL, CELL);
            surface.drawImage(image, (cell % cols) * CELL, Math.floor(cell / cols) * CELL,
                CELL, CELL, 0, -lift, CELL, CELL);
            canvas.dataset.cell = String(cell);
        } else return;
        canvas.dataset.action = active && current ? current.kind : "idle";
        if (cell === 0 || next == null) delete canvas.dataset.aim;
        if (current?.flight && active) {
            const { release, impact } = current.flight;
            canvas.dataset.castPhase = elapsed < release ? "seal" : elapsed < impact ? "flight" : "recover";
        } else delete canvas.dataset.castPhase;
        anchor.dataset.battlefieldSheet = art?.id ?? "player-model";
        if (next != null) timer = window.setTimeout(draw, Math.max(1, Math.ceil(next - elapsed)));
    }

    function play(cue: BattleCue) {
        if (stopped || prefersReducedMotion() || (current?.kind === "ko" && !current.preview)) return;
        if (cue.kind === "guard") {
            paintBattleStrike(anchor, cue, art?.id);
            return;
        }
        if (cue.kind === "move" && current && !canStartStride(current, cue.at)) return;
        if (cue.kind === "move" && (current?.kind !== "move" || cue.at - current.at >= ARENA_MOVE_STEP_MS)) {
            runStart = cue.at;
        }
        current = cue;
        // A reveal belongs to the new painting. It can wait for that image
        // unless a new action arrives. Attacks always keep their damage clock.
        if (cue.kind === "transform" && image && !count) return;
        if (cue.kind === "lunge") attacks++;
        track = model ? modelPoseTrack(cue, attacks - 1, cue.at - runStart, weapon, loaded?.reactions)
            : count && poseTrack(count, cue, attacks - 1, cue.at - runStart);
        if (track && cue.kind === "ko" && cue.preview) track = [...track, [1050, 0]];
        delete canvas.dataset.aim;
        const x = cue.dir?.x;
        if (x && (cue.kind === "move" || cue.kind === "lunge" || cue.kind === "cast")) {
            canvas.dataset.aim = x < 0 ? "left" : "right";
        }
        travel?.cancel();
        if (cue.kind === "move" && cue.dir && anchor.parentElement?.classList.contains("tower-board-actor")) {
            // The button is already on the new tile. Glide only the painting.
            const { x, y } = cue.dir;
            travel = canvas.animate?.([{ translate: `${-x}px ${-y}px` }, { translate: "0 0" }],
                { duration: ARENA_MOVE_STEP_MS, easing: "ease-out" });
        }
        draw();
        const fist = (count === 40 || count === 20) && (!cue.key || cue.key === "impact" || cue.key === "heavy");
        if (cue.kind !== "move") travel = paintBattleStrike(anchor, cue, art?.id, count || model ? canvas : undefined,
            model || fist ? weapon ?? "unarmed" : undefined, model?.accent);
    }

    function reduce() {
        if (!prefersReducedMotion()) {
            warmBattleStrokes();
            model?.warm();
            draw();
            return;
        }
        travel?.cancel();
        track = undefined;
        if (current?.kind !== "ko") current = undefined;
        draw();
    }
    media.addEventListener?.("change", reduce);
    warmBattleStrokes();
    if (surface) model?.warm();
    const off = watchBattlefieldActor(anchor, play);
    if (image && art) {
        image.decoding = "async";
        image.onload = () => {
            if (stopped) return;
            count = layout(image);
            if (current && count) track = poseTrack(count, current, attacks - 1, current.at - runStart);
            const seed = (anchor.dataset.battlefieldActorId ?? art.id).split("")
                .reduce((value, ch) => (value * 31 + ch.charCodeAt(0)) % 3600, 0);
            canvas.style.setProperty("--rest-offset", "-" + seed + "ms");
            if (count && current?.kind === "transform" && !prefersReducedMotion() && !document.hidden) {
                play({ ...current, at: performance.now() });
                return;
            }
            draw();
        };
        image.src = art.url;
    }
    return () => {
        stopped = true;
        model?.dispose();
        off();
        media.removeEventListener?.("change", reduce);
        window.clearTimeout(timer);
        travel?.cancel();
        if (image) image.onload = null;
        showStill();
        delete canvas.dataset.aim;
    };
}
