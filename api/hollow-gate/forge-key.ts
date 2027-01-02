import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { settleFixedForge } from '../craft/_fixed-forge.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { forgeHollowGateKey, type KeyForgeSource } from './_forge-key.js';
import { recordEconomySaveDeltas } from '../_economy.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const source = String(body.source ?? '') as KeyForgeSource;
        if (!playerName) return res.status(400).json({ error: 'Invalid player.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your forge.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'hollow-gate-forge-key', 20, 60_000, identity.name))) return;
        const result = await mutatePlayerSave(playerName, ({ character }) =>
            settleFixedForge(character, body.requestId, `hollow-gate-key:${source}`, () => {
                const forged = forgeHollowGateKey(character, source);
                if (!forged.ok) {
                    const error = forged.reason === 'stack-full' ? 'Your Hollow Gate Key stack is full.' : forged.reason;
                    return { ok: false as const, status: 409, error };
                }
                return {
                    ok: true as const,
                    character: forged.character,
                    value: {},
                    // Hollow Shards or Fate Shards spent on the key (a sink); a
                    // Relic Dungeon key payment moves no currency, so logs nothing.
                    afterCommit: (committed) => {
                        void recordEconomySaveDeltas({ txnBase: `hollowgate.key-forge:${playerName}:v${committed._saveVersion}`, player: playerName, source: 'hollowgate.key-forge', before: character, after: committed.character });
                    },
                };
            }));
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion });
    } catch (error) {
        console.error('[hollow-gate/forge-key]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
