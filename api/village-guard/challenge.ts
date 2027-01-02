import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, parseJsonBody, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { stripNonCombatFields, type PvpSession } from '../pvp/session.js';
import { kickPlayer } from '../_realtime/notify.js';
import { legacyEnabled, LEGACY_PVP_RECEIPT_TTL_SECONDS } from '../_legacy-track.js';
import { guardReachableFrom } from './_reachable.js';

type GuardEntry = { name: string; village: string; level: number; lastSeen: number; defenseBonusPercent?: number };

const CHALLENGE_TTL = 120; // seconds — survives two heartbeat cycles

// Match the public projection in api/player/challenge.ts. The challenges:*
// key prefix is anon-readable via Supabase Realtime, so the attacker's
// full character would leak (ryo, jutsu, equipment, stats) without this.
const CHALLENGER_PUBLIC_FIELDS = new Set<string>([
    'name', 'level', 'village', 'specialty',
    'avatarImage', 'rankTitle', 'customTitle',
    'profession', 'professionRank', 'rankedRating',
    'clan',
    // Keep parity with api/player/challenge.ts — pet-challenge accept
    // handlers read challenge.challenger.pets to find the matching pet.
    'pets',
]);
// Keep parity with api/player/challenge.ts: strip inline base64 (data:) image
// blobs so they don't leak / bloat on the anon-readable challenges:* prefix.
// Hosted-URL refs are kept; pets keep combat stats but lose inline sprites.
function isInlineImage(v: unknown): boolean {
    return typeof v === 'string' && v.startsWith('data:');
}
function stripPetInlineImages(pets: unknown): unknown {
    if (!Array.isArray(pets)) return pets;
    return pets.map((p) => {
        if (!p || typeof p !== 'object') return p;
        const pet = p as Record<string, unknown>;
        if (!isInlineImage(pet.image) && !isInlineImage(pet.bodyImage)) return pet;
        const out = { ...pet };
        if (isInlineImage(out.image)) delete out.image;
        if (isInlineImage(out.bodyImage)) delete out.bodyImage;
        return out;
    });
}
function projectChallengerCharacter(c: Record<string, unknown> | undefined): Record<string, unknown> {
    if (!c) return {};
    const out: Record<string, unknown> = {};
    for (const k of CHALLENGER_PUBLIC_FIELDS) if (k in c) out[k] = c[k];
    if (isInlineImage(out.avatarImage)) delete out.avatarImage;
    if ('pets' in out) out.pets = stripPetInlineImages(out.pets);
    return out;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    // Require auth + rate-limit per identity (1 challenge per 3s, max 30 / 5 min).
    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    const authedName = identity.admin ? null : identity.name;
    if (!enforceRateLimit(req, res, 'village-guard-challenge', 30, 5 * 60_000, authedName)) return;
    if (!enforceRateLimit(req, res, 'village-guard-challenge-burst', 1, 3_000, authedName)) return;

    try {
        const parsed = parseJsonBody(req.body);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        const { attackerCharacter, village, battleId, guardName } = parsed.body as { attackerCharacter?: Record<string, unknown>; village?: string; battleId?: string; guardName?: string };
        if (!village) return res.status(400).json({ error: 'Missing village.' });

        // The attacker name in the body must match the authed identity (admins exempt).
        if (!identity.admin && attackerCharacter) {
            const attackerName = safeName(String(attackerCharacter.name ?? ''));
            if (attackerName && attackerName !== identity.name) {
                return res.status(403).json({ error: 'Cannot attack as another player.' });
            }
        }

        // Find all active guards for this village
        const keys = await kv.keys('guard:*');
        const rostered = (await kv.mget<GuardEntry[]>(...keys))
            .filter((g): g is GuardEntry => !!g && g.village === village);
        // Only a guard this raider can really fight counts. Anyone else leaves
        // the raid to the garrison. A `battleId` means the duel already passed
        // the session gate, so its notice still reaches a guard who just moved.
        const reachable = identity.admin || battleId ? null
            : await Promise.all(rostered.map(g => guardReachableFrom(identity.name, g.name)));
        const guards = reachable ? rostered.filter((_g, index) => reachable[index]) : rostered;

        // Only the initial lookup can choose a substitute. A later notification
        // belongs to the two seats in the battle that already started.
        const requestedGuard = typeof guardName === 'string' && guardName
            ? guards.find(g => safeName(g.name) === safeName(guardName)) : undefined;
        let battle: PvpSession | null = null;
        if (battleId) {
            battle = typeof battleId === 'string' && requestedGuard
                ? await kv.get<PvpSession>(`pvp:${battleId}`) : null;
            if (!requestedGuard || !battle || battle.battleId !== battleId || battle.status !== 'active'
                || !battle.p1?.name || !battle.p2?.name
                || safeName(battle.p1.name) !== safeName(String(attackerCharacter?.name ?? ''))
                || safeName(battle.p2.name) !== safeName(requestedGuard.name)) {
                return res.status(409).json({ error: 'The guard or battle is no longer available for this notice.' });
            }
        }
        if (guards.length === 0) {
            return res.status(200).json({ noGuard: true });
        }
        const guard = requestedGuard ?? guards[Math.floor(Math.random() * guards.length)];

        // Fetch guard's full character from their persistent save
        const guardSave = await kv.get<Record<string, unknown>>(`save:${safeName(guard.name)}`);
        const guardCharacter = (guardSave?.character as Record<string, unknown>) ?? null;

        if (!guardCharacter) {
            // Guard's save is missing — fall back to AI. Cap the defense
            // bonus at 100% so a stale guard entry with an absurd value
            // (admin edit, corrupted state) can't make raids unwinnable.
            const cappedBonus = Math.max(0, Math.min(100, Number(guard.defenseBonusPercent ?? 0) || 0));
            return res.status(200).json({ pvp: false, guardName: guard.name, guardLevel: guard.level, defenseBonusPercent: cappedBonus });
        }

        // Send a sectorAttack-style DuelChallenge to the guard.
        // Their heartbeat will pick it up in pendingChallenges and the auto-routing
        // effect will immediately route them to the arena as the defender.
        if (battle && battleId) {
            const challenge = {
                id: `guard-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fromName: battle.p1.name,
                toName: guard.name,
                // Strip the attacker's character to the inbox-public projection
                // before it lands on the challenges:* key (anon-readable via
                // Supabase Realtime). Without this strip the raider's ryo /
                // jutsu / equipment / stats leak to any anon WS subscriber.
                challenger: projectChallengerCharacter({ ...battle.p1.character, name: battle.p1.name }),
                createdAt: Date.now(),
                mode: 'standard',
                sectorAttack: true,
                ...(battleId ? { battleId } : {}),
            };

            const challengeKey = `challenges:${safeName(guard.name)}`;
            // Lock the guard's inbox during the read-append-write so a
            // concurrent /api/player/challenge POST can't be overwritten.
            await withKvLock(challengeKey, async () => {
                const existing = await kv.get<Array<{ battleId?: string }>>(challengeKey) ?? [];
                if (existing.some(entry => entry?.battleId === battleId)) return;
                await kv.set(challengeKey, [...existing, challenge].slice(-20), { ex: CHALLENGE_TTL });
            });

            // Legacy tracking (ENABLE_LEGACY): mark this battle as a QUEUE
            // DEFENSE so terminal settlement can credit the outcome authoritatively —
            // defender wins → defensiveWins + sectorDefenses, attacker wins →
            // warPvpKills (raided the village's guard). Server-written from the
            // guard queue state, so it can't be spoofed by the client, and it
            // needs no war to be active. Best-effort, keyed by the shared
            // battleId settlement validates against (pvp:<battleId>). Retain the
            // proof through delayed terminal recovery, then delivery removes it.
            // New sessions already seal it at creation; notification must not
            // overwrite those roles. NX also repairs old sessions with no proof.
            if (legacyEnabled()) {
                try {
                    await kv.set(
                        `legacy:guard-defense:${battleId}`,
                        { defender: guard.name, attacker: battle.p1.name },
                        { nx: true, ex: LEGACY_PVP_RECEIPT_TTL_SECONDS },
                    );
                } catch { /* best-effort — a missed marker just skips the defense credit */ }
            }

            // Instant delivery: nudge the guard to run an immediate heartbeat —
            // same one-shot "poll now" kick the player attack/challenge paths use.
            // The Supabase Realtime challenges:* subscription also pushes this, but
            // the kick removes any reliance on that being configured, which matters
            // now the queued-guard heartbeat is 20s while the socket is connected.
            kickPlayer(guard.name, 'challenge');
        }

        // Project the guard down to the combat-safe field set before returning
        // it to the ATTACKER. Previously the guard's full private save (ryo,
        // bank, inventory, daily ledgers, mission journals, pets, lifetime
        // counters) was handed to whoever attacked them — a free pre-battle
        // scouting + economic-intel leak. The PvP session endpoint re-hydrates
        // the guard from their authoritative save anyway, so the attacker only
        // needs the combat/display fields this projection keeps.
        const safeGuardCharacter = stripNonCombatFields(guardCharacter);
        return res.status(200).json({ pvp: true, guardCharacter: safeGuardCharacter, guardName: guard.name });
    } catch (err) {
        console.error('[village-guard/challenge]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
