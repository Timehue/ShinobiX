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
import { equipmentWithoutClanScroll } from './_clan-scroll-uses.js';
import { clanStandingReleasePatch } from './_member-release.js';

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
            if (!clanRec) return { ok: false as const, status: 404, error: 'Clan not found.' };

            const succession = await resolveEligibleClanSuccession(clanRec, playerName);
            const next = applyClanSuccession(clanRec, playerName, succession);
            // The leaver's own save version, so the client can adopt it. Without
            // it their next autosave echoes a stale base version, takes the 409
            // at api/save/[name].ts, and the conflict recovery discards local
            // progress — a self-inflicted save conflict for pressing Leave.
            let leaverSaveVersion = 0;
            let leaverCharacter: Record<string, unknown> | null = null;

            // The departing player's own save first, exactly as kick.ts argues:
            // if the roster write below never lands, they are already out and the
            // stale members[] entry self-cleans on the next clan write. The
            // reverse order would let them re-add themselves on the next load.
            // mutatePlayerSave takes that save's lock inside this one and keeps
            // the idle recovery earned since their last save.
            const left = await mutatePlayerSave<boolean>(playerName, ({ character }) => {
                if (clanSlugBare(String(character.clan ?? '')) !== slug) {
                    return { ok: true, value: false, character, write: false };
                }
                // Explicit JSON nulls: dropping the keys makes the save merger
                // preserve — and therefore resurrect — the stored clan fields.
                // The clan's scrolls stay with the clan, so the Scroll slot empties too.
                const equipment = equipmentWithoutClanScroll(character);
                return {
                    ok: true,
                    value: true,
                    character: {
                        ...character, clan: null, clanUpgradeLevels: null, clanDoctrine: null, clanBeastBoost: null, clanFounder: false, guardQueued: false,
                        ...(equipment ? { equipment } : {}),
                    },
                };
            });
            if (left.ok && left.value) {
                leaverSaveVersion = left._saveVersion;
                leaverCharacter = left.character;
            }

            // Hand the successor their founder flag. Best-effort by design: the
            // clan record's `founderName` below is the authority every gate reads
            // (api/_clan-save-validate.ts), so a missed flag costs a cosmetic
            // client hint and self-corrects on their next clan load — it can
            // never leave the clan headless.
            if (succession.kind === 'succeeded') {
                await mutatePlayerSave(succession.successorSlug, ({ character }) => (
                    clanSlugBare(String(character.clan ?? '')) === slug
                        ? { ok: true, value: undefined, character: { ...character, clanFounder: true } }
                        : { ok: true, value: undefined, character, write: false }
                )).catch(() => undefined);
            }

            await kv.set(clanSaveKey, {
                ...clanRec,
                // A leaver stops holding the clan blade and their Beast Host turns.
                ...clanStandingReleasePatch(clanRec, playerName),
                members: next.members,
                roleOverrides: next.roleOverrides,
                founderName: next.founderName,
            });

            return { ok: true as const, succession, members: next.members, leaverSaveVersion, leaverCharacter };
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
            character: result.leaverCharacter,
            _saveVersion: result.leaverSaveVersion,
            succession: result.succession.kind,
            newFounder: result.succession.kind === 'succeeded' ? result.succession.successorName : null,
        });
    } catch (err) {
        console.error('[clan/leave]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
