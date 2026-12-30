import { modelPoseCell } from "./battlefield-model-poses";
import { weaponInk } from "./battlefield-strikes";
import { prefersReducedMotion } from "./device-tier";
import { readModelActionImage } from "./sector-model-action";
import type { BattlefieldModelSprite } from "./use-battlefield-model-sprite";

type Page = ReturnType<typeof modelPoseCell>["page"];

// The first cell faces left. Sample the whole guard, including costume accents,
// once at decode time. Never read pixels on a combat tick.
function guardInk(image: HTMLImageElement) {
    try {
        const canvas = document.createElement("canvas");
        canvas.width = 40;
        canvas.height = 40;
        const brush = canvas.getContext("2d");
        if (brush) {
            brush.drawImage(image, 0, 0, image.naturalWidth / 4, image.naturalHeight / 2, 0, 0, 40, 40);
            return weaponInk(brush.getImageData(0, 0, 40, 40).data);
        }
    } catch { /* A restricted canvas can still play the attack with the default effect. */ }
}

/** Keep decoded pages with the mounted fighter. Never infer a model from
 * a blob URL or use a starter's body for a missing action. */
export function modelMotion(model: BattlefieldModelSprite, redraw: () => void) {
    const { home, folder } = model;
    if (!home || typeof home !== "object") return;
    const filenames = home as Partial<Record<Page, unknown>>;
    const pages = new Map<Page, HTMLImageElement | null>();
    let accent: ReturnType<typeof guardInk>;
    let disposed = false;
    function request(page: Page, priority: RequestPriority) {
        if (pages.has(page) || disposed || prefersReducedMotion()) return;
        pages.set(page, null);
        const name = filenames[page];
        if (typeof name !== "string" || !/^[a-f0-9]{64}\.webp$/.test(name)) return;
        void readModelActionImage(folder, name, page === "travel", priority).then(image => {
            if (disposed) return;
            pages.set(page, image);
            if (image && page === "vanguard" && model.combatWeapon) accent = guardInk(image);
            redraw(); // Re-sample the current cue, never replay the one that requested the sheet.
        }).catch(() => { /* The verified still or guard remains in place. */ });
    }
    function warm() {
        request("vanguard", "auto");
        const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
        if (connection?.saveData) return;
        if (!model.reactions) request("hunter", "low");
        request("jutsu", "low");
        request("travel", "low");
        request("healer", "low");
    }
    function paint(ctx: CanvasRenderingContext2D, cell: number, lift: number) {
        const { page, index } = modelPoseCell(cell, model.reactions);
        request(page, "high");
        const action = pages.get(page);
        const image = action ?? pages.get("vanguard");
        if (!image) return;
        const travel = action && page === "travel";
        // A slow or missing action must never show an unrelated pose.
        const frame = action ? index : 0;
        const src = travel ? 144 : 192;
        const cols = travel ? 8 : 4;
        // These sheets face left. Normalize to the other battle sheets'
        // right-facing pose, 120px stature and ground line at y=156.
        const scale = travel ? 120 / 134 : 120 / 152;
        const size = src * scale;
        const ground = (travel ? 139 : 185) * scale;
        ctx.clearRect(0, 0, 160, 160);
        ctx.save();
        ctx.translate(80, 156 - ground - (action ? lift : 0));
        ctx.scale(-1, 1);
        ctx.drawImage(image, (frame % cols) * src, Math.floor(frame / cols) * src, src, src, -size / 2, 0, size, size);
        ctx.restore();
        return { page: action ? page : "vanguard", frame, active: !!action && cell !== 0 };
    }
    return { warm, paint, get accent() { return accent; }, dispose() { disposed = true; pages.clear(); } };
}
