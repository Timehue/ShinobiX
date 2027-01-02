import { SECTOR_TILE_COUNT } from "../../../shared/sector-grid";
import { travelMaskMs } from "./travel-mask";

export type TravelOrder = {
    destinationSector: number;
    mode?: "edge";
    originSector?: number;
    originTile?: number;
    exitId?: string;
};
export type TravelReply = { ok: true; travelMs: number; arrivalTile?: number } | { ok: false; error: string };

/** A mask uses the trip duration on this device. The server's absolute
 * arrival time proves it issued the journey, regardless of clock drift. */
export async function requestWorldTravel(order: TravelOrder, transport = fetch): Promise<TravelReply> {
    const destination = order.destinationSector;
    const response = await transport("/api/player/travel", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(order), signal: AbortSignal.timeout(12_000),
    });
    const data = await response.json().catch(() => null) as {
        ok?: unknown; destinationSector?: unknown; arrivalAt?: number; travelMs?: number; arrivalTile?: number; error?: unknown;
    } | null;
    if (!response.ok || data?.ok !== true || data.destinationSector !== destination || data.error != null
        || !Number.isSafeInteger(data.arrivalAt) || (data.arrivalAt ?? 0) <= 0
        || (data.travelMs !== undefined && (!Number.isSafeInteger(data.travelMs) || data.travelMs < 0))
        || (data.arrivalTile !== undefined && (!Number.isInteger(data.arrivalTile) || data.arrivalTile < 0 || data.arrivalTile >= SECTOR_TILE_COUNT))) {
        return { ok: false, error: typeof data?.error === "string" && data.error.trim()
            ? data.error : "Travel could not be confirmed. Check your location and try again." };
    }
    return { ok: true, travelMs: travelMaskMs(data.travelMs), arrivalTile: data.arrivalTile };
}
