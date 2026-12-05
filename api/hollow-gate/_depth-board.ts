import { kv as realKv } from '../_storage.js';
import { withKvLock as realWithKvLock } from '../_lock.js';

/**
 * The weekly Hollow Gate Deepest Floor board (owner ruling 2026-12-04): each
 * player's deepest floor this reset-week, deepest first, earliest reach
 * breaking a tie. It resets with the weekly affix. The all-time record is the
 * player's own `hollowGateDeepestFloor`, on the public leaderboards.
 *
 * A display projection, not an authority: the descend that reaches the floor
 * never fails because this write did (the Spire board's rule, _tower-store.ts).
 */
export type HollowGateDepthBoardEntry = { slug: string; name: string; village?: string; level?: number; floor: number; at: number };

export const hollowGateDepthBoardKey = (wk: string) => `hollow-gate-depth-lb:${wk}`;
export const HOLLOW_GATE_DEPTH_BOARD_MAX = 200;
const BOARD_TTL_SECONDS = 9 * 24 * 60 * 60;

type Deps = {
    kv?: { get<T>(key: string): Promise<T | null>; set(key: string, value: unknown, opts?: { ex?: number }): Promise<unknown> };
    lock?: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
};

/** Pure: the board after `entry`. Best per player, never a downgrade. */
export function mergeHollowGateDepthBoard(list: unknown, entry: HollowGateDepthBoardEntry): HollowGateDepthBoardEntry[] {
    const board = (Array.isArray(list) ? list : []).filter((row): row is HollowGateDepthBoardEntry =>
        Boolean(row) && typeof row.slug === 'string' && Number.isFinite(row.floor));
    const index = board.findIndex((row) => row.slug === entry.slug);
    if (index >= 0) {
        if (entry.floor > board[index]!.floor) board[index] = entry;
    } else board.push(entry);
    board.sort((a, b) => b.floor - a.floor || a.at - b.at);
    return board.slice(0, HOLLOW_GATE_DEPTH_BOARD_MAX);
}

export async function upsertHollowGateDepthBoard(entry: HollowGateDepthBoardEntry, wk: string, deps: Deps = {}): Promise<void> {
    const kv = deps.kv ?? realKv;
    const lock = deps.lock ?? realWithKvLock;
    try {
        await lock(hollowGateDepthBoardKey(wk), async () => {
            const board = mergeHollowGateDepthBoard(await kv.get<HollowGateDepthBoardEntry[]>(hollowGateDepthBoardKey(wk)), entry);
            await kv.set(hollowGateDepthBoardKey(wk), board, { ex: BOARD_TTL_SECONDS });
        });
    } catch { /* best-effort display board */ }
}
