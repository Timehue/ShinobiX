import type { FrontIdleDetail } from "../../components/SectorModelFigure";
import { worldStandingFigureUrl } from "../../../../shared/world-standing-figure";
import { npcRevision, paintedNpcKind } from "../../lib/painted-npc";

export function coastResidentArt(kind: string, pose: "" | "-room-v1" | "-seated-v1" = "") {
    if (!pose) return worldStandingFigureUrl(kind);
    const npc = paintedNpcKind(kind);
    return "/coast-map/residents/" + kind + pose + ".webp" + (npc ? "?v=" + npcRevision(npc) : "");
}

export function roomModelDetail(kind: string): FrontIdleDetail | undefined {
    if (kind !== "tracker" && kind !== "merchant") return;
    // Visible bounds of the south-facing pose as a percentage of the shared 144 px idle cell.
    return { revision: npcRevision(kind),
        bounds: kind === "tracker" ? [30.556, 4.861, 41.667, 91.667] : [30.556, 5.556, 41.667, 90.972],
        src: coastResidentArt(kind, "-room-v1") };
}

export function restoreLandscapePose(image: HTMLImageElement, detail: FrontIdleDetail | undefined, fallback?: string) {
    if (detail && fallback && image.getAttribute("src") === detail.src) image.src = fallback;
}
