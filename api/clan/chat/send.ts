import { safeLogValue } from '../../_safe-log.js';
import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors, safeName, clanBareSlug } from '../../_utils.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { withKvLock } from '../../_lock.js';
import { clanChatKey, appendChatMessage, cleanChatText, CLAN_CHAT_TTL_SEC, type ClanChatMessage } from './_storage.js';
import { rejectUnclaimedGuest } from '../../_guest-gate.js';
import { getActiveSilence, silenceRefusal } from '../../admin/moderation.js';
import { kickClanChat } from '../../_realtime/notify.js';

/*
 * /api/clan/chat/send — POST only. Appends one text message to the clan's capped
 * chat buffer. Gated at clan MEMBERSHIP; rate-limited 20/min per player; text is
 * server-sanitized + slur-filtered (cleanChatText). The display name and
 * timestamp are stamped SERVER-SIDE from the caller's save — never the body — so
 * a client can't spoof another member. Append runs under the per-clan lock so
 * concurrent posts don't clobber the ring buffer.
 *
 * Body: { playerName, clan, text }.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const clan = typeof body.clan === 'string' ? body.clan.trim() : '';
        if (!playerName || !clan) return res.status(400).json({ error: 'Missing playerName or clan.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only post as yourself.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-chat', 20, 60_000, identity.name))) return;
        // After the limiter, not before: the gate does its own KV read, and the
        // other three chat handlers rate-limit at the top of the branch. Putting
        // it first would let a rejected caller spend storage reads for free.
        if (await rejectUnclaimedGuest(res, identity)) return;
        // A silence is a silence on every surface that reaches another player.
        // Village chat, PvP chat and DMs already refuse here; clan chat did not,
        // so a silenced player kept a working broadcast channel. Same 403 shape
        // as api/messages.ts so the client's existing handling applies.
        if (!identity.admin) {
            const sil = await getActiveSilence(identity.name);
            if (sil) return res.status(403).json(silenceRefusal(sil));
        }

        const slug = clanBareSlug(clan);
        if (!slug) return res.status(400).json({ error: 'Invalid clan name.' });

        const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
        const char = (save?.character ?? null) as Record<string, unknown> | null;
        if (!identity.admin && (!char || clanBareSlug(String(char.clan ?? '')) !== slug)) {
            return res.status(403).json({ error: 'You are not a member of this clan.' });
        }

        const text = cleanChatText(body.text);
        if (!text) return res.status(400).json({ error: 'Message is empty or contains blocked content.' });

        const now = Date.now();
        const msg: ClanChatMessage = { id: `${now}-${randomUUID().slice(0, 8)}`, name: String(char?.name ?? playerName), text, ts: now };
        const key = clanChatKey(slug);
        const messages = await withKvLock(key, async () => {
            const existing = await kv.get<ClanChatMessage[]>(key);
            const next = appendChatMessage(existing, msg);
            await kv.set(key, next, { ex: CLAN_CHAT_TTL_SEC });
            return next;
        });
        // Clanmates with the chat open refetch now; only after the write landed.
        const message = messages[messages.length - 1];
        kickClanChat(slug, message.ts);

        return res.status(200).json({ ok: true, message, messages });
    } catch (err) {
        console.error('[clan/chat/send]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
