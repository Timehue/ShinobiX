import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { loadClanContext } from './war/_storage.js';
import { clanLeadershipRole } from './_leadership.js';
import { resolveClanKick, clanSlugBare } from './_kick-core.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { equipmentWithoutClanScroll } from './_clan-scroll-uses.js';
import { clanStandingReleasePatch } from './_member-release.js';

/*
 * /api/clan/kick — POST only
 *
 * Server-authoritative clan kick. Removing a member from the shared clan record
 * alone does NOT stick: the kicked player's client re-adds itself on the next
 * Clan Hall load while their `character.clan` still points here (the validator
 * permits a member self-add, and the save endpoint's membership gate still
 * passes). The ONLY way to truly remove someone is to also clear their
 * `character.clan` on THEIR save — a cross-save write the client can't do.
 *
 * Apply / approve / reject / leave / disband already work through the validated
 * `save:clan-<slug>` blob + the save endpoint's join-request carve-out; KICK is
 * the one membership action that genuinely needs a server endpoint.
 *
 * Gate: caller must be clan leadership (founder / Leader / Officer — same model
 * as clan-war declare / upgrade purchase). The founder can't be kicked, and a
 * non-founder leader/officer can't kick another leader/officer.
 *
 * Body: { playerName, clan, targetName }
 * Locks: clan save row (outer) → kicked player's save row (inner) — same
 * ordering as clan/treasury/donate, so the nesting can't deadlock.
 */

const AUDIT_LOG_PREFIX = 'audit:clan-kick:';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const clan = typeof body.clan === 'string' ? body.clan.trim() : '';
        const targetName = safeName(String(body.targetName ?? ''));
        if (!playerName || !clan || !targetName) {
            return res.status(400).json({ error: 'Missing playerName, clan, or targetName.' });
        }

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only act for your own account.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-kick', 30, 60_000, identity.name))) return;

        const targetSlug = clanSlugBare(clan);
        if (!targetSlug) return res.status(400).json({ error: 'Invalid clan name.' });

        const clanSaveKey = `save:clan-${targetSlug}`;

        const result = await withKvLock(clanSaveKey, async () => {
            const clanRec = await kv.get<Record<string, unknown>>(clanSaveKey);
            if (!clanRec) return { ok: false as const, status: 404, error: 'Clan not found.' };

            // A kick/demotion may commit while this request waits for the lock.
            // Recheck both current personal membership and the locked roster;
            // only the canonical founder/appointments confer authority. Admins
            // retain founder-level authority, with target protections below.
            let actorRole: ReturnType<typeof clanLeadershipRole> = 'founder';
            if (!identity.admin) {
                const ctx = await loadClanContext(playerName);
                if (clanSlugBare(ctx.clan) !== targetSlug) {
                    return { ok: false as const, status: 403, error: 'You are not a member of this clan.' };
                }
                actorRole = clanLeadershipRole(clanRec, playerName);
                if (!actorRole) return { ok: false as const, status: 403, error: 'Only clan leadership can remove members.' };
            }

            const decision = resolveClanKick(clanRec, actorRole, playerName, targetName);
            if (!decision.ok) return decision;

            // Clear the kicked player's clan pointer on THEIR save FIRST (committed
            // before we shrink the roster). Safe failure mode: if the roster write
            // below never happens, the player's clan is already cleared and the
            // stale members[] entry self-cleans on the next clan write. The reverse
            // order would let them re-add themselves on next load.
            // mutatePlayerSave takes their save's lock inside this one, and it
            // keeps the idle recovery they earned since their last save. A kicked
            // player is rarely online to see it.
            await mutatePlayerSave(targetName, ({ character }) => {
                if (clanSlugBare(String(character.clan ?? '')) !== targetSlug) {
                    return { ok: true, value: undefined, character, write: false };
                }
                const nextChar: Record<string, unknown> = { ...character };
                // Explicit JSON nulls are required here: removing the keys
                // from the partial object makes the save merger preserve
                // (and therefore resurrect) the stored clan fields.
                nextChar.clan = null;
                nextChar.clanUpgradeLevels = null;
                nextChar.clanDoctrine = null;
                nextChar.clanBeastBoost = null;
                // The clan's scrolls stay with the clan, so the Scroll slot empties too.
                const equipment = equipmentWithoutClanScroll(character);
                if (equipment) nextChar.equipment = equipment;
                nextChar.clanFounder = false;
                nextChar.guardQueued = false;
                return { ok: true, value: undefined, character: nextChar };
            });

            await kv.set(clanSaveKey, {
                ...clanRec,
                // A kicked member stops holding the clan blade and their Beast Host turns.
                ...clanStandingReleasePatch(clanRec, targetName),
                members: decision.nextMembers,
                roleOverrides: decision.nextRoleOverrides,
                joinRequests: decision.nextJoinRequests,
            });
            return { ok: true as const, members: decision.nextMembers };
        }, { failClosed: true });

        if (!result.ok) return res.status(result.status).json({ error: result.error });

        await kv.set(`${AUDIT_LOG_PREFIX}${targetSlug}:${Date.now()}`, {
            ts: Date.now(),
            actor: identity.admin ? 'admin' : identity.name,
            clan,
            target: targetName,
        }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);

        return res.status(200).json({ ok: true, members: result.members });
    } catch (err) {
        console.error('[clan/kick]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
