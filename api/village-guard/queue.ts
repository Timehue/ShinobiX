import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, parseJsonBody, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { isAcademyProtectedLevel, ACADEMY_MIN_LEVEL } from '../_realtime/presence-gating.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { settleGuardDuty, swapGuardRow } from './_duty.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const parsed = parseJsonBody(req.body);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        const { name, village } = parsed.body as { name?: string; village?: string; level?: number };
        if (!name || !village) return res.status(400).json({ error: 'Missing name or village.' });

        const identity = await authedPlayerOrAdmin(req, name);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== safeName(name)) {
            return res.status(403).json({ error: 'Cannot queue as another player.' });
        }

        // Per-actor rate limit. The legit flow is "queue once when you go
        // AFK as a guard" — 6/min is comfortable for re-queuing across
        // disconnects but kills any KV-churn attack that hammers
        // guard:<name> writes (each refreshes the 5min TTL).
        const rlName = identity.admin ? undefined : identity.name;
        if (!identity.admin && !enforceRateLimit(req, res, 'village-guard-queue', 6, 60_000, rlName)) return;

        // Derive level (and verify village) from the server-side save.
        let serverLevel = 1;
        let serverVillage = village;
        // Fails OPEN like the reads beside it: a storage hiccup must not stop a
        // healthy shinobi taking a shift.
        let serverIncapacitated = false;
        if (!identity.admin) {
            try {
                const save = await kv.get<Record<string, unknown>>(`save:${identity.name}`);
                const char = (save?.character ?? null) as Record<string, unknown> | null;
                if (char) {
                    if (typeof char.level === 'number') serverLevel = char.level;
                    if (typeof char.village === 'string' && char.village) serverVillage = char.village;
                    serverIncapacitated = isIncapacitated(char);
                }
            } catch {
                // best-effort
            }
            // Guard duty is volunteering to be attacked, so an admitted shinobi
            // cannot sign up — they would be standing the wall unconscious, and
            // sector attacks carry CURRENT vitals, making them a free kill.
            if (serverIncapacitated) {
                return res.status(409).json({ error: 'You are in the hospital. Recover before signing up for guard duty.', errorCode: 'hospitalized' });
            }
            // Only allow guarding the village your save says you belong to.
            if (serverVillage !== village) {
                return res.status(403).json({ error: 'Cannot guard a village other than your own.' });
            }
            // Academy protection: guard duty exposes you to sector attacks, so
            // sub-Genin players can't sign up. Same threshold combat uses, so a
            // brand-new player can't opt out of the protection by guarding.
            if (isAcademyProtectedLevel(serverLevel)) {
                return res.status(403).json({ error: `Reach Genin (level ${ACADEMY_MIN_LEVEL}) before signing up for guard duty.` });
            }
        }

        const normalizedName = safeName(name);
        // A live previous row means the time since its lastSeen was served on the
        // wall. The read and the rewrite are one locked swap, so two parallel
        // heartbeats charge each interval once.
        const swapped = await swapGuardRow(normalizedName, (now) => ({ name, village: serverVillage, level: serverLevel, lastSeen: now }));
        const clanObjectiveCredit = identity.admin ? null : await settleGuardDuty({
            slug: normalizedName, level: serverLevel, now: swapped.now, previousSeen: swapped.previousSeen,
        }).catch(() => null);
        return res.status(200).json({ ok: true, ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}) });
    } catch (err) {
        console.error('[village-guard/queue]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
