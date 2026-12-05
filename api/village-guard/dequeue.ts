import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, parseJsonBody, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { settleGuardDuty, swapGuardRow } from './_duty.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const parsed = parseJsonBody(req.body);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        const { name } = parsed.body as { name?: string };
        if (!name) return res.status(400).json({ error: 'Missing name.' });

        const identity = await authedPlayerOrAdmin(req, name);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== safeName(name)) {
            return res.status(403).json({ error: 'Cannot dequeue another player.' });
        }

        // Leaving settles the last partial span: the time since the row's last
        // heartbeat was served on the wall. The row is removed in the same locked
        // swap, so a heartbeat racing the leave cannot charge that span again.
        // The level is the row's own, written by the server on queue.
        const slug = safeName(name);
        const swapped = await swapGuardRow(slug, null);
        const clanObjectiveCredit = await settleGuardDuty({
            slug, level: swapped.previousLevel, now: swapped.now, previousSeen: swapped.previousSeen,
        }).catch(() => null);
        return res.status(200).json({ ok: true, ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}) });
    } catch (err) {
        console.error('[village-guard/dequeue]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
