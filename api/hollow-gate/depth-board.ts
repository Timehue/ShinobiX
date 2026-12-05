import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { kv } from '../_storage.js';
import { weekKey, weekIndex, weekEndsAt } from '../missions/_weekly-board.js';
import { hollowGateWeeklyAffix } from '../../shared/hollow-gate-depth.js';
import { hollowGateDepthBoardKey, type HollowGateDepthBoardEntry } from './_depth-board.js';

/*
 * GET /api/hollow-gate/depth-board[?top=N]
 *   -> { weekKey, weekEndsAt, total, affix, leaderboard }
 *
 * Public and read-only: this week's Hollow Gate affix (the same pure choice
 * start.ts seals into a new run) and the weekly Deepest Floor board. One KV
 * read; only the public name / floor / village / level are returned.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' });
    try {
        const now = Date.now();
        const wk = weekKey(now);
        const topRaw = Number(req.query.top);
        const limit = Number.isInteger(topRaw) && topRaw > 0 && topRaw <= 100 ? topRaw : 25;
        const list = (await kv.get<HollowGateDepthBoardEntry[]>(hollowGateDepthBoardKey(wk))) ?? [];
        const board = Array.isArray(list) ? list : [];
        const affix = hollowGateWeeklyAffix(weekIndex(now));
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({
            weekKey: wk,
            weekEndsAt: weekEndsAt(now),
            total: board.length,
            affix: { id: affix.id, name: affix.name, blurb: affix.blurb },
            leaderboard: board.slice(0, limit).map((entry, index) => ({
                rank: index + 1, name: entry.name, floor: entry.floor, village: entry.village, level: entry.level,
            })),
        });
    } catch (err) {
        console.error('[hollow-gate/depth-board]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
