import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { clanSlugBare } from './_kick-core.js';
import { applyClanSuccession, resolveEligibleClanSuccession } from './_succession.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { releaseClanMembership } from './_release-membership.js';

/*
 * /api/clan/leave — POST only
 *
 * Server-authoritative "leave clan", replacing a client-orchestrated flow that
 * did two independent writes with a `.catch(() => {})` between them: it cleared
 * the player's own `character.clan`, then best-effort removed them from the
 * shared roster. A failed second write (or a closed tab) left a ghost member on
 * the roster who was no longer in the clan.
 *
 * It also closes the harder half. `founderName` can otherwise only change by
 * admin action, so a departing FOUNDER left a clan nobody could dissolve,
 * re-doctrine, or distribute the seal pool from — while it could still hold
 * territory, a treasury and war commitments. Leaving now promotes a successor
 * in the same atomic step (api/clan/_succession.ts decides who).
 *
 * Body: { playerName, clan }
 * Locks: clan save row (outer) → departing player's save row (inner), then the
 * successor's — the same ordering clan/kick.ts and clan/treasury/donate.ts use,
 * so the nesting cannot deadlock against them.
 */

const AUDIT_LOG_PREFIX = 'audit:clan-leave:';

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
            return res.status(403).json({ error: 'You can only leave a clan for your own account.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-leave', 10, 60_000, identity.name))) return;

        const slug = clanSlugBare(clan);
        if (!slug) return res.status(400).json({ error: 'Invalid clan name.' });

        const clanSaveKey = `save:clan-${slug}`;

        const result = await withKvLock(clanSaveKey, async () => {
            const clanRec = await kv.get<Record<string, unknown>>(clanSaveKey);
            // A dissolved clan can leave an orphaned pointer. Clear only that
            // matching save under the lock. A read error must still abort.
            if (clanRec === null) {
                const left = await releaseClanMembership(playerName, clan, null, {});
                if (!left.ok) return left;
                return { ...left, succession: { kind: 'not-founder' as const }, members: [] };
            }

            const succession = await resolveEligibleClanSuccession(clanRec, playerName);
            const next = applyClanSuccession(clanRec, playerName, succession);
            const left = await releaseClanMembership(playerName, clan, clanRec, next);
            if (!left.ok) return left;

            // The clan record decides succession. Update the display hint
            // only after the clan and departing player have committed.
            if (succession.kind === 'succeeded') {
                await mutatePlayerSave(succession.successorSlug, ({ character }) => (
                    clanSlugBare(String(character.clan ?? '')) === slug
                        ? { ok: true, value: undefined, character: { ...character, clanFounder: true } }
                        : { ok: true, value: undefined, character, write: false }
                )).catch(() => undefined);
            }

            return { ...left, succession, members: next.members };
        }, { failClosed: true });

        if (!result.ok) return res.status(result.status).json({ error: result.error });

        await kv.set(`${AUDIT_LOG_PREFIX}${slug}:${Date.now()}`, {
            ts: Date.now(),
            actor: identity.admin ? 'admin' : identity.name,
            clan,
            left: playerName,
            succession: result.succession.kind,
            successor: result.succession.kind === 'succeeded' ? result.succession.successorSlug : null,
        }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);

        return res.status(200).json({
            ok: true,
            members: result.members,
            character: result.character,
            _saveVersion: result._saveVersion,
            succession: result.succession.kind,
            newFounder: result.succession.kind === 'succeeded' ? result.succession.successorName : null,
        });
    } catch (err) {
        console.error('[clan/leave]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
