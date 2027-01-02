import type { VercelRequest, VercelResponse } from './_vercel.js';
import { isNpcTarget } from './_npc-guard.js';
import { kv } from './_storage.js';
import { cors, safeName } from './_utils.js';
import { resolvePlayerReference } from './_account-name.js';
import { authedPlayerOrAdmin } from './_auth.js';
import { rejectUnclaimedGuest } from './_guest-gate.js';
import { enforceRateLimitKv } from './_ratelimit.js';
import { getActiveSilence, silenceRefusal } from './admin/moderation.js';
import { withKvLock } from './_lock.js';
import { isCleanText, sanitizeUserText, TEXT_LIMITS } from './_text-moderation.js';
import { blockRelationship, blockedPlayersFor } from './player/_blocks.js';

/*
 * /api/messages — player-to-player direct messages (mail).
 *
 * Reuses the same trust model as village chat (api/village/chat.ts): the sender
 * is the AUTHED player (never trusted from the body), text is run through
 * sanitizeUserText, silenced players can read but not send, posts are
 * rate-limited, and the read-modify-write runs under a KV lock so two concurrent
 * sends to the same thread can't clobber each other. Polling-based (no realtime)
 * so there is no Supabase schema change.
 *
 *   GET  /api/messages              -> my inbox (conversation summaries)
 *   GET  /api/messages?with=<name>  -> the thread with <name> (marks it read)
 *   POST /api/messages  { to, text, requestId? } -> send a message (sender = authed player)
 *   DELETE /api/messages?with=<name> -> delete my copy of a conversation
 */

export type DmMessage = { from: string; text: string; ts: number; requestId?: string };
export type InboxEntry = { with: string; lastTs: number; lastText: string; unread: number };

const THREAD_MAX = 200;       // messages kept per conversation
const INBOX_MAX = 60;         // conversations kept per inbox
const KV_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function norm(name: string): string {
    // Canonicalize to the safeName slug so DM thread/inbox keys and the
    // recipient `save:` lookup line up with the player's identity — a recipient
    // whose display name has a space resolves to their real save record.
    return safeName(String(name ?? ''));
}

// Stable thread key for a pair of players, independent of who sends.
export function threadKey(a: string, b: string): string {
    const [x, y] = [norm(a), norm(b)].sort();
    return `dm:thread:${x}|${y}`;
}
function inboxKey(user: string): string {
    return `dm:inbox:${norm(user)}`;
}
function deletedAtKey(user: string, partner: string): string {
    return `dm:deleted-at:${norm(user)}|${norm(partner)}`;
}

// Move/insert a conversation summary to the front of an inbox, de-duped by
// partner, newest-first, capped. Pure so it can be unit-tested.
export function upsertInbox(inbox: InboxEntry[], entry: InboxEntry, max = INBOX_MAX): InboxEntry[] {
    const rest = (Array.isArray(inbox) ? inbox : []).filter((e) => norm(e.with) !== norm(entry.with));
    return [entry, ...rest].sort((p, q) => q.lastTs - p.lastTs).slice(0, max);
}

// Deleting a DM is deliberately per-player: the shared thread remains available
// to the other participant, while this player's inbox and visible history are
// cleared through the deletion timestamp. A message arriving after that cutoff
// starts the conversation again.
export function removeInboxConversation(inbox: InboxEntry[], partner: string, deletedAt: number): InboxEntry[] {
    return (Array.isArray(inbox) ? inbox : []).filter(
        (entry) => norm(entry.with) !== norm(partner) || entry.lastTs > deletedAt,
    );
}

export function messagesAfterDeletion(messages: DmMessage[], deletedAt: number): DmMessage[] {
    return (Array.isArray(messages) ? messages : []).filter((message) => message.ts > deletedAt);
}

// Receipts are private to the writer. Legacy letters have no receipt.
function visibleTo(messages: DmMessage[], reader: string, deletedAt: number): DmMessage[] {
    return messagesAfterDeletion(messages, deletedAt).map(m => m.requestId && norm(m.from) !== reader
        ? { from: m.from, text: m.text, ts: m.ts } : m);
}

// Keep the thread lock through both summary updates. A retry after a partial
// write can finish the missing summary without re-opening a read conversation.
async function recordLetter(owner: string, partner: string, message: DmMessage, deletedAt: number) {
    if (message.ts <= deletedAt) return;
    const key = inboxKey(owner);
    await withKvLock(key, async () => {
        const inbox = await kv.get<InboxEntry[]>(key) ?? [];
        const prior = inbox.find(e => norm(e.with) === partner);
        if (prior && prior.lastTs >= message.ts) return;
        const unread = owner === message.from ? 0 : (prior?.unread ?? 0) + 1;
        const next = upsertInbox(inbox, { with: partner, lastTs: message.ts, lastText: message.text, unread });
        await kv.set(key, next, { ex: KV_TTL_SECONDS });
    }, { failClosed: true });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    if (req.method === 'GET') {
        const identity = await authedPlayerOrAdmin(req);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (identity.admin) return res.status(403).json({ error: 'Direct messages require a player account.' });
        const me = identity.name;
        const withName = typeof req.query.with === 'string' ? norm(await resolvePlayerReference(req.query.with)) : '';

        res.setHeader('Cache-Control', 'no-store');

        if (!withName) {
            // Every player polls this for the mail badge; the two reads are independent.
            const [storedInbox, blockedNames] = await Promise.all([
                kv.get<InboxEntry[]>(inboxKey(me)),
                blockedPlayersFor(me),
            ]);
            const inbox = storedInbox ?? [];
            const blocked = new Set(blockedNames);
            return res.status(200).json(inbox.filter((entry) => !blocked.has(norm(entry.with))));
        }

        // Reading a thread clears its unread badge in MY inbox. An open thread
        // is polled every few seconds, so take the inbox lock (two lock writes)
        // only when this partner actually has unread messages to clear.
        const [storedMessages, storedDeletedAt, inboxBefore] = await Promise.all([
            kv.get<DmMessage[]>(threadKey(me, withName)),
            kv.get<number>(deletedAtKey(me, withName)),
            kv.get<InboxEntry[]>(inboxKey(me)),
        ]);
        const visible = visibleTo(storedMessages ?? [], me, storedDeletedAt ?? 0);
        const lastRead = visible.at(-1);
        const hasUnread = (inboxBefore ?? []).some((e) => norm(e.with) === withName && e.unread > 0);
        if (hasUnread && lastRead) try {
            await withKvLock(inboxKey(me), async () => {
                const inbox = (await kv.get<InboxEntry[]>(inboxKey(me))) ?? [];
                const entry = inbox.find(e => norm(e.with) === withName);
                if (!entry || !entry.unread) return;
                let unread = 0;
                // The thread snapshot went out of date while we waited for the
                // inbox. Count only arrivals up to this locked inbox preview.
                if (entry.lastTs > lastRead.ts) {
                    const latest = (await kv.get<DmMessage[]>(threadKey(me, withName))) ?? [];
                    const arrivals = latest.filter(m => norm(m.from) === withName
                        && m.ts > lastRead.ts && m.ts <= entry.lastTs);
                    unread = Math.min(entry.unread, Math.max(1, arrivals.length));
                } else if (entry.lastTs === lastRead.ts && entry.lastText !== lastRead.text) {
                    return; // A legacy same-millisecond preview was not delivered.
                }
                if (entry.unread === unread) return;
                const next = inbox.map(e => e === entry ? { ...e, unread } : e);
                await kv.set(inboxKey(me), next, { ex: KV_TTL_SECONDS });
            }, { failClosed: true });
        } catch { /* best-effort read-receipt; never fail the read */ }

        return res.status(200).json(visible);
    }

    if (req.method === 'DELETE') {
        try {
            const identity = await authedPlayerOrAdmin(req);
            if (!identity) return res.status(401).json({ error: 'Authentication required.' });
            if (identity.admin) return res.status(403).json({ error: 'Direct messages require a player account.' });

            const me = identity.name;
            const withName = typeof req.query.with === 'string' ? norm(await resolvePlayerReference(req.query.with)) : '';
            if (!withName) return res.status(400).json({ error: 'Missing conversation.' });
            if (withName === norm(me)) return res.status(400).json({ error: 'Invalid conversation.' });

            // A send in the same millisecond as deletion still has a definite
            // order. Keep the cutoff after the thread expires so old history
            // cannot reappear when later messages renew its lifetime.
            const key = threadKey(me, withName);
            await withKvLock(key, async () => {
                const marker = deletedAtKey(me, withName);
                const [thread, prior] = await Promise.all([kv.get<DmMessage[]>(key), kv.get<number>(marker)]);
                const deletedAt = Math.max(Date.now(), prior ?? 0, thread?.at(-1)?.ts ?? 0);
                await kv.set(marker, deletedAt);
                await withKvLock(inboxKey(me), async () => {
                    const inbox = (await kv.get<InboxEntry[]>(inboxKey(me))) ?? [];
                    const next = removeInboxConversation(inbox, withName, deletedAt);
                    await kv.set(inboxKey(me), next, { ex: KV_TTL_SECONDS });
                }, { failClosed: true });
            }, { failClosed: true, ttlSec: 15 });

            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({ ok: true });
        } catch (err) {
            console.error('[messages delete]', err);
            return res.status(500).json({ error: 'Internal server error.' });
        }
    }

    if (req.method === 'POST') {
        try {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
            const { to, text, requestId } = body ?? {};
            if (typeof to !== 'string' || !norm(to) || typeof text !== 'string' || !text.trim()) {
                return res.status(400).json({ error: 'Missing recipient or text.' });
            }
            // Accept makeId's UUID or numeric fallback. Old clients omit this.
            if (requestId !== undefined && (typeof requestId !== 'string' ||
                !/^(?:[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|\d{10,15}-\d{1,16})$/i.test(requestId))) {
                return res.status(400).json({ error: 'Invalid letter ID.' });
            }

            const identity = await authedPlayerOrAdmin(req);
            if (!identity) return res.status(401).json({ error: 'Authentication required.' });
            if (identity.admin) return res.status(403).json({ error: 'Direct messages require a player account.' });
            // 20 DMs/min per VERIFIED sender (was per IP, shared by a household;
            // keyed after auth so no one else can spend a player's budget).
            if (!(await enforceRateLimitKv(req, res, 'dm-send', 20, 60_000, identity.name))) return;
            const from = identity.name;
            const recipient = norm(await resolvePlayerReference(to));
            if (recipient === from) return res.status(400).json({ error: 'Cannot message yourself.' });
            if (isNpcTarget(recipient)) return res.status(409).json({ error: "You can't message NPCs." });

            // Unclaimed guests can read the mail they receive but cannot send —
            // only GET is left open, so an existing thread stays legible.
            if (await rejectUnclaimedGuest(res, identity)) return;

            // Silenced players can read but not send.
            const sil = await getActiveSilence(from);
            if (sil) return res.status(403).json(silenceRefusal(sil));

            // Recipient must be a real player (avoids junk threads / typos).
            const recipientSave = await kv.get<Record<string, unknown>>(`save:${recipient}`);
            if (!recipientSave) return res.status(404).json({ error: 'No such player.' });

            // Blocking is mutual for contact: a player cannot keep sending to
            // someone they chose to ignore, and the ignored player cannot DM
            // around that boundary. Keep the response deliberately symmetric.
            const relationship = await blockRelationship(from, recipient);
            if (relationship.aBlockedB || relationship.bBlockedA) {
                return res.status(403).json({ error: 'Messaging is unavailable between these players.' });
            }

            if (!isCleanText(text)) return res.status(400).json({ error: 'Message contains blocked content.' });
            const safeText = sanitizeUserText(text, TEXT_LIMITS.chatMessage);
            if (!safeText) return res.status(400).json({ error: 'Empty message after moderation.' });

            const key = threadKey(from, recipient);
            const result = await withKvLock(key, async () => {
                const [stored, mine, theirs] = await Promise.all([
                    kv.get<DmMessage[]>(key),
                    kv.get<number>(deletedAtKey(from, recipient)),
                    kv.get<number>(deletedAtKey(recipient, from)),
                ]);
                let thread = stored ?? [];
                const replay = requestId ? thread.find(m => m.from === from && m.requestId === requestId) : undefined;
                if (replay && replay.text !== safeText) return null;
                if (!replay) {
                    const ts = Math.max(Date.now(), 1 + Math.max(thread.at(-1)?.ts ?? 0, mine ?? 0, theirs ?? 0));
                    const message: DmMessage = { from, text: safeText, ts };
                    if (requestId) message.requestId = requestId;
                    thread = [...thread, message].slice(-THREAD_MAX);
                    await kv.set(key, thread, { ex: KV_TTL_SECONDS });
                }
                const latest = thread.at(-1)!;
                if (!replay || replay === latest) {
                    await recordLetter(recipient, from, latest, theirs ?? 0);
                    await recordLetter(from, recipient, latest, mine ?? 0);
                }
                return visibleTo(thread, from, mine ?? 0);
            }, { failClosed: true, ttlSec: 15 });
            if (!result) return res.status(409).json({ error: 'Letter ID already used for a different message.' });
            return res.status(200).json(result);
        } catch (err) {
            console.error('[messages]', err);
            return res.status(500).json({ error: 'Internal server error.' });
        }
    }

    return res.status(405).end();
}
