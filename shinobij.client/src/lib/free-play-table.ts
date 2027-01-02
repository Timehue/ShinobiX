import { normalizeFreePlayQueueAccount } from "./free-play-queue-client";
import { clearSectorSelection, readSectorSelection, writeSectorSelection } from "./sector-selection";

export const FREE_PLAY_TABLE_KEY = "cardClashFreePlay.v1";

// Preserve the existing tab bookmark. If the write fails, the same in-memory
// fallback used for sector duels wins over whatever was stored before it.
let current: { owner: string; raw: string } | null = null;

export function rememberFreePlayTable(player: string, matchId: string) {
    const raw = JSON.stringify({ matchId });
    current = { owner: normalizeFreePlayQueueAccount(player), raw };
    writeSectorSelection(FREE_PLAY_TABLE_KEY, raw);
}

export function readFreePlayTable(player: string) {
    const raw = readSectorSelection(FREE_PLAY_TABLE_KEY);
    if (!raw || (current?.raw === raw && current.owner !== normalizeFreePlayQueueAccount(player))) return null;
    try {
        const matchId: unknown = JSON.parse(raw)?.matchId;
        return typeof matchId === "string" && matchId.trim() ? { raw, data: { matchId } } : null;
    } catch {
        return null;
    }
}

export function clearFreePlayTable(player: string, expected: string) {
    if (current?.raw === expected && current.owner !== normalizeFreePlayQueueAccount(player)) return;
    clearSectorSelection(FREE_PLAY_TABLE_KEY, expected);
    if (current?.raw === expected) current = null;
}
