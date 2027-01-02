export type AtlasSettings = { url: string; tileSize: number; gap: number };

export function isAtlasSettings(value: unknown): value is AtlasSettings {
    if (!value || typeof value !== "object") return false;
    const { url, tileSize, gap } = value as Partial<AtlasSettings>;
    return typeof url === "string" && !!url.trim() &&
        typeof tileSize === "number" && Number.isInteger(tileSize) && tileSize >= 4 && tileSize <= 64 &&
        typeof gap === "number" && Number.isInteger(gap) && gap >= 0 && gap <= 8;
}

/** Use the rendered bounds so zoom and desktop scaling agree. Ignore gutters and partial edge tiles. */
export function atlasTileAt(
    sheet: { w: number; h: number; tileSize: number; gap: number },
    bounds: { left: number; top: number; width: number; height: number },
    clientX: number, clientY: number,
) {
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    const px = (clientX - bounds.left) * sheet.w / bounds.width;
    const py = (clientY - bounds.top) * sheet.h / bounds.height;
    const stride = sheet.tileSize + sheet.gap;
    const x = Math.floor(px / stride), y = Math.floor(py / stride);
    if (x >= 0 && y >= 0 && x * stride + sheet.tileSize <= sheet.w && y * stride + sheet.tileSize <= sheet.h &&
        px - x * stride < sheet.tileSize && py - y * stride < sheet.tileSize) return { x, y };
    return null;
}
