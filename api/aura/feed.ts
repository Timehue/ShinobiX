import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { cors, safeName } from '../_utils.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { feedAuraSphere } from './_feed.js';
import { recordEconomySaveDeltas } from '../_economy.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid player.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your Aura Sphere.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'aura-feed', 30, 60_000, identity.name))) return;
        const result = await mutatePlayerSave(playerName, ({ character }) => {
            const fed = feedAuraSphere(character, body.actionId);
            if (!fed.ok) return { ok: false as const, status: 409, error: fed.reason };
            return {
                ok: true as const,
                character: fed.character,
                write: !fed.alreadyApplied,
                value: { alreadyApplied: fed.alreadyApplied, cost: fed.cost },
                // Aura Dust the feed spent (a replay spends nothing, so logs nothing).
                afterCommit: (committed) => {
                    void recordEconomySaveDeltas({ txnBase: `aura.feed:${playerName}:v${committed._saveVersion}`, player: playerName, source: 'aura.feed', before: character, after: committed.character });
                },
            };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion });
    } catch (error) {
        console.error('[aura/feed]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
