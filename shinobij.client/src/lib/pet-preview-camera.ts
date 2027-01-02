import { PET_PREVIEW_FIT } from "../generated/pet-preview-fit";

export type PetPreviewShot = "idle" | "travel" | "move";
export const PET_PREVIEW_HEIGHT = 2;
const tilt = .16;

/** Use an orthographic three-quarter view like the painted cards. The radial
 * sweep fits all headings without a zoom pulse when a paw or wing moves. */
export function petPreviewCamera(visualId: string, width: number, height: number, shot: PetPreviewShot) {
    const fit = PET_PREVIEW_FIT[visualId];
    const start = shot === "idle" ? 0 : shot === "travel" ? 3 : 6;
    const unit = PET_PREVIEW_HEIGHT / 100;
    const margin = shot === "move" ? .86 : .91;
    const radius = Math.max(.72 * PET_PREVIEW_HEIGHT, (fit?.[start] ?? 172) * unit);
    const high = (fit?.[start + 1] ?? 184) * unit;
    const low = (fit?.[start + 2] ?? 32) * unit;
    const aim = (high - low) / 2;
    const vertical = (high + low) * Math.cos(tilt) + 2 * radius * Math.sin(tilt);
    const zoom = Math.max(1, margin * Math.min(width / (2 * radius), height / vertical));
    return { aim, zoom, rise: 10 * Math.tan(tilt) };
}
