import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';

type Spectator = {
    name: string;
    joinedAt: number;
};

const KV_TTL_SECONDS = 2 * 60 * 60;   // 2-hour TTL
const STALE_MS = 30 * 1000;           // Remove spectators who haven't pinged in 30s

function specKey(battleId: string): string {
    return `pvp:spectators:${battleId}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    const battleId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!battleId) return res.status(400).json({ error: 'Missing battle id.' });

    const key = specKey(battleId);

    if (req.method === 'GET') {
        // Auth gate: previously anyone could poll any battleId and harvest
        // the list of lowercase player names currently watching it — a
        // useful presence-tracking signal for stalkers / mods circumventing
        // the moderation tooling. Logged-in players only.
        const identity = await authedPlayerOrAdmin(req);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        const spectators = await kv.get<Spectator[]>(key) ?? [];
        const active = spectators.filter(s => Date.now() - s.joinedAt < STALE_MS);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(active);
    }

    if (req.method === 'POST') {
        try {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
            const { name, action } = body as {
                name?: string;
                action?: 'join' | 'leave';
            };
            if (typeof name !== 'string' || !name.trim() || (action !== 'join' && action !== 'leave')) {
                return res.status(400).json({ error: 'Expected a spectator name and a join or leave action.' });
            }

            // Require auth, and the body's `name` must match the authed identity.
            const identity = await authedPlayerOrAdmin(req, name);
            if (!identity) return res.status(401).json({ error: 'Authentication required.' });
            if (!identity.admin && identity.name !== safeName(name)) {
                return res.status(403).json({ error: 'Cannot spectate as another player.' });
            }

            // Joining, refreshing and leaving all replace the same list.
            // Serialize the read with its write to keep other watchers intact.
            const filtered = await withKvLock(key, async () => {
                const existing = await kv.get<Spectator[]>(key) ?? [];
                const now = Date.now();
                const player = safeName(name);
                const next = existing.filter(s => now - s.joinedAt < STALE_MS && s.name !== player);
                if (action === 'join') next.push({ name: player, joinedAt: now });
                await kv.set(key, next, { ex: KV_TTL_SECONDS });
                return next;
            });
            return res.status(200).json(filtered);
        } catch (err) {
            console.error('[pvp/spectate]', err);
            return res.status(500).json({ error: 'Internal server error.' });
        }
    }

    return res.status(405).end();
}
