import { isDeepStrictEqual } from 'node:util';
import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { applyAchievementSync } from './_sync.js';
import { recordEconomySaveDeltas } from '../_economy.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end(); if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? '')); if (!playerName) return res.status(400).json({ error: 'Invalid player.' });
        const identity = await authedPlayerOrAdmin(req, playerName); if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your achievements.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'achievement-sync', 20, 60_000, identity.name))) return;
        const result = await mutatePlayerSave(playerName, ({ character, record }) => {
            const settled = applyAchievementSync(character);
            return {
                ok: true as const, character: settled.character, value: { newlyUnlocked: settled.newlyUnlocked, newlyRewarded: settled.newlyRewarded, reward: settled.reward },
                // Two tabs can ask about the same milestone. Preserve actual
                // title and ledger repairs without bumping a settled save again.
                write: !isDeepStrictEqual(settled.character, record.character),
                // Ryo and Fate Shards from newly rewarded achievements (a sync with nothing new moves nothing).
                afterCommit: (committed) => {
                    void recordEconomySaveDeltas({ txnBase: `achievement.reward:${playerName}:v${committed._saveVersion}`, player: playerName, source: 'achievement.reward', before: character, after: committed.character });
                },
            };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion });
    } catch (error) { console.error('[achievements/sync]', safeLogValue(error)); return res.status(500).json({ error: 'Internal server error.' }); }
}
