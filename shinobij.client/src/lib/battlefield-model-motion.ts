import { modelPoseCell } from "./battlefield-model-poses";
import { prefersReducedMotion } from "./device-tier";
import { readModelActionImage } from "./sector-model-action";
import type { BattlefieldModelSprite } from "./use-battlefield-model-sprite";

type Page = ReturnType<typeof modelPoseCell>["page"];

/** Keep decoded pages with the mounted fighter. Never infer a model from
 * a blob URL or use a starter's body for a missing action. */
export function modelMotion(model: BattlefieldModelSprite, redraw: () => void) {
    const { home, folder } = model;
    if (!home || typeof home !== "object") return;
    const filenames = home as Partial<Record<Page, unknown>>;
    const pages = new Map<Page, HTMLImageElement | null>();
    let disposed = false;
    function request(page: Page, priority: RequestPriority) {
        if (pages.has(page) || disposed || prefersReducedMotion()) return;
        pages.set(page, null);
        const name = filenames[page];
        if (typeof name !== "string" || !/^[a-f0-9]{64}\.webp$/.test(name)) return;
        void readModelActionImage(folder, name, page === "travel", priority).then(image => {
            if (disposed) return;
            pages.set(page, image);
            redraw(); // Re-sample the current cue, never replay the one that requested the sheet.
        }).catch(() => { /* The verified still or guard remains in place. */ });
    }
    function warm() {
        request("vanguard", "auto");
        const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
        if (connection?.saveData) return;
        request("jutsu", "low");
        request("travel", "low");
        request("healer", "low");
    }
    function paint(ctx: CanvasRenderingContext2D, cell: number, lift: number) {
        const { page, index } = modelPoseCell(cell);
        request(page, "high");
        const action = pages.get(page);
        const image = action ?? pages.get("vanguard");
        if (!image) return;
        const travel = action && page === "travel";
        // Older models without a kneel keep their lowered guard on defeat.
        const frame = action ? index : page === "hunter" ? 1 : 0;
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
        return { page: action ? page : "vanguard", frame, active: action ? cell !== 0 : frame !== 0 };
    }
    return { warm, paint, dispose() { disposed = true; pages.clear(); } };
}
