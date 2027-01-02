import { safeLogValue } from '../../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors, safeName, clanBareSlug, clanRecordKey } from '../../_utils.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { withKvLock } from '../../_lock.js';
import { liveCoastClaimOf } from '../../coast/_land.js';
import { awardClanPointsToPlayerSave, clanPointWeekKey } from '../../_clan-points.js';
import { isEconomicReceiptStorageError } from '../../_economic-receipt.js';
import { settleMissionCredit, finishMissionReceipt, missionProofs } from './_settlement.js';
import { territoryRewardsSuspended } from '../../_territory-lifecycle.js';
import { creditClanObjective } from '../_objective-credit.js';
import {
    CLAN_MISSION_TARGETS,
    CLAN_MISSION_REWARDS,
    clanMissionProgressServer,
    clanMissionPointEligible,
    scaledClanXp,
    isClanMissionKey,
    clanRosterMonthKey,
    clanRosterTotals,
    COUNTER_CLAN_MISSIONS,
    type ClanMissionKey,
    type ClanRosterCounters,
} from '../_mission-catalog.js';

/*
 * /api/clan/mission/claim
 *
 *   GET  ?clan=<name> → week, progress, paid and resumable missions
 *   POST { playerName, clan, missionKey, weekKey? } → finish one weekly claim
 *
 * Server-authoritative: the client never sends progress or reward amounts. The
 * server recomputes the mission's progress from the trusted clan record
 * (current roster counters and previous claims) and the clan's territories,
 * verifies it meets the target, then credits the SHARED clan treasury + clan XP
 * under the clan-save lock. A weekly server reservation seals the grant;
 * shared credit and its proof share a write. Another member can finish
 * interrupted payments. Contributors and the claimant keep their own points
 * regardless of who retries. Only the caller's save can appear in the reply.
 */

const TERRITORY_KEY_PREFIX = 'world:territory:';
const AUDIT_LOG_PREFIX = 'audit:clan-mission-claim:';
// Weekly-repeatable: the claim latch + listing set are keyed by ISO week, so a
// clan can claim each mission once PER WEEK (a steady, member-scaled clan-XP
// faucet toward hall growth). The ~10-day TTL lets a finished week's keys
// auto-expire — next week uses a fresh key, so the mission is claimable again.
const CLAIM_TTL = 10 * 24 * 60 * 60;

function claimedSetKey(slug: string, weekKey: string): string { return `clan:missions-claimed:${slug}:${weekKey}`; }
function claimLatchKey(slug: string, weekKey: string, key: ClanMissionKey): string { return `clan:mission-claimed:${slug}:${weekKey}:${key}`; }

// Weekly by design (owner ruling 2026-11-29): a counter mission's claim records
// the month's counters it used, keyed by clan + month + mission, with the week it
// was set. The next week's claim then needs a full target of new progress.
type ClaimBaseline = { week: string; totals: ClanRosterCounters };
const BASELINE_TTL = 40 * 24 * 60 * 60;
function baselineKey(slug: string, month: string, key: ClanMissionKey): string { return `clan:mission-baseline:${slug}:${month}:${key}`; }
function cleanBaseline(value: unknown): ClaimBaseline | null {
    const raw = value as { week?: unknown; totals?: Record<string, unknown> } | null;
    if (!raw || typeof raw.week !== 'string' || !raw.totals) return null;
    const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
    return { week: raw.week, totals: { battle: n(raw.totals.battle), mission: n(raw.totals.mission), event: n(raw.totals.event) } };
}

/** Use the same clan roster and claim baselines as settlement. Show capped
 * progress only. The client adds the standing sector guards to guard and
 * recon. No player's individual contribution or baseline leaves the server. */
async function progressAfterClaim(slug: string, clan: Record<string, unknown> | null, weekKey: string, now: number) {
    const progressSinceClaim: Partial<Record<ClanMissionKey, number>> = {};
    const awaiting: ClanMissionKey[] = [];
    if (clan) {
        const month = clanRosterMonthKey(now);
        const rows = await kv.mget<unknown[]>(...COUNTER_CLAN_MISSIONS.map(key => baselineKey(slug, month, key)));
        const name = String(clan.name ?? '');
        progressSinceClaim.guard = clanMissionProgressServer(clan, name, [], 'guard', now);
        COUNTER_CLAN_MISSIONS.forEach((key, i) => {
            const baseline = cleanBaseline(rows[i]);
            const used = baseline?.week === weekKey ? undefined : baseline?.totals;
            const progress = clanMissionProgressServer(clan, name, [], key, now, used);
            progressSinceClaim[key] = Math.min(CLAN_MISSION_TARGETS[key], progress);
            if (used && key !== 'hush' && progress < CLAN_MISSION_TARGETS[key]) awaiting.push(key);
        });
    }
    return { progressSinceClaim, awaiting };
}

type ClanMissionMember = {
    name?: string;
    battleContrib?: number;
    missionContrib?: number;
    eventContrib?: number;
    level?: number;
    month?: string;
};

type ClanMissionTerritory = Record<string, unknown> & { ownerClan?: string; guards?: unknown[] };

const CLAN_MISSION_POINT_AMOUNTS: Partial<Record<ClanMissionKey, number>> = {
    battle: 40,
    mission: 50,
    guard: 35,
    hush: 40,
    raid: 75,
};

function pointEligibleMembers(
    clanRec: Record<string, unknown>,
    clanName: string,
    territories: ClanMissionTerritory[],
    missionKey: ClanMissionKey,
): string[] {
    const amount = CLAN_MISSION_POINT_AMOUNTS[missionKey];
    if (!amount) return [];
    const members = Array.isArray(clanRec.members) ? clanRec.members as ClanMissionMember[] : [];
    const guardNames = new Set<string>();
    const now = Date.now();
    for (const territory of territories) {
        if (String(territory.ownerClan ?? '') !== clanName
            || territoryRewardsSuspended(territory, now)
            || !Array.isArray(territory.guards)) continue;
        for (const guard of territory.guards) {
            const name = typeof guard === 'string'
                ? guard
                : String((guard as Record<string, unknown> | null)?.name ?? '');
            const slug = safeName(name);
            if (slug) guardNames.add(slug);
        }
    }

    const names: string[] = [];
    for (const member of members) {
        const name = safeName(String(member.name ?? ''));
        if (!name) continue;
        // This month's counters only, and never donations alone (I-15;
        // clanMissionPointEligible in ../_mission-catalog.ts).
        const eligible = clanMissionPointEligible(member, missionKey, guardNames.has(name), now);
        if (eligible && !names.includes(name)) names.push(name);
        if (names.length >= 50) break;
    }
    return names;
}

async function readMissionBoard(slug: string, weekKey: string, now: number, settling = false) {
    // Two plain reads with no dependency between them, so run them together.
    // A failed listing read still counts as empty; a failed clan read throws.
    const [raw, clan] = await Promise.all([
        kv.get<unknown>(claimedSetKey(slug, weekKey)).catch(() => null),
        kv.get<Record<string, unknown>>(clanRecordKey(slug)),
    ]);
    const paidThisWeek = Array.isArray(raw) ? raw.filter(isClanMissionKey) : [];
    const pending: ClanMissionKey[] = [];
    const { progressSinceClaim, awaiting } = await progressAfterClaim(slug, clan, weekKey, now).catch(error => {
        // A display-only read must not interrupt a payment in progress.
        if (!settling) throw error;
        return { progressSinceClaim: {}, awaiting: [] as ClanMissionKey[] };
    });
    // A shared grant may have landed before its individual awards. Only
    // matching receipt and clan evidence can offer recovery or show payment.
    for (const proof of clan ? missionProofs(clan) : []) {
        if (proof.weekKey !== weekKey || !isClanMissionKey(proof.missionKey) || paidThisWeek.includes(proof.missionKey)) continue;
        const receipt = await kv.get<{state?: string; fingerprint?: string; ownerId?: string; metadata?: {protocol?: number}}>(proof.key);
        if (receipt?.metadata?.protocol !== 2 || receipt.fingerprint !== proof.fingerprint
            || !proof.ownerId || receipt.ownerId !== proof.ownerId) continue;
        if (receipt.state === 'committed') paidThisWeek.push(proof.missionKey);
        else if (receipt.state === 'pending') pending.push(proof.missionKey);
    }
    // Older clients expect "claimed" to hide goals awaiting new progress.
    // Only actual payments belong in the persisted weekly listing.
    const claimed = [...new Set([...paidThisWeek, ...awaiting.filter(key => !pending.includes(key))])];
    return { claimed, paidThisWeek, pending, progressSinceClaim };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();

    try {
        // ── GET — list this clan's already-claimed missions (open read) ──────
        if (req.method === 'GET') {
            const clan = typeof req.query.clan === 'string' ? req.query.clan.trim() : '';
            const slug = clanBareSlug(clan);
            if (!slug) return res.status(400).json({ error: 'Missing clan.' });
            const now = Date.now();
            const weekKey = clanPointWeekKey(new Date(now));
            return res.status(200).json({ ok: true, weekKey, ...await readMissionBoard(slug, weekKey, now) });
        }

        if (req.method !== 'POST') return res.status(405).end();

        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const clan = typeof body.clan === 'string' ? body.clan.trim() : '';
        const missionKey = String(body.missionKey ?? '');
        if (!playerName || !clan) return res.status(400).json({ error: 'Missing playerName or clan.' });
        if (!isClanMissionKey(missionKey)) return res.status(400).json({ error: 'Invalid mission.' });
        const reward = CLAN_MISSION_REWARDS[missionKey];
        if (!reward) return res.status(400).json({ error: 'This mission has no claimable reward.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only claim for yourself.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-mission-claim', 20, 60_000, identity.name))) return;

        const slug = clanBareSlug(clan);
        if (!slug) return res.status(400).json({ error: 'Invalid clan name.' });
        const clanSaveKey = clanRecordKey(clan);
        const weekKey = clanPointWeekKey(new Date(Date.now()));
        const weekChanged = 'The clan mission week changed. Check this week’s progress before claiming.';
        if (body.weekKey !== undefined && body.weekKey !== weekKey) {
            return res.status(409).json({ error: weekChanged });
        }

        // Membership check (admin exempt) — the caller must belong to this clan.
        if (!identity.admin) {
            const donorRec = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const donorChar = (donorRec?.character ?? null) as Record<string, unknown> | null;
            if (!donorChar) return res.status(404).json({ error: 'Your save was not found.' });
            if (clanBareSlug(String(donorChar.clan ?? '')) !== slug) {
                return res.status(403).json({ error: 'You are not a member of this clan.' });
            }
        }

        // Load the canonical territory sectors up front (read-only; progress for
        // guard/territory/hush depends on them). Stale-by-a-moment is fine.
        const territoryKeys = await kv.keys(`${TERRITORY_KEY_PREFIX}*`).catch(() => [] as string[]);
        const territories = territoryKeys.length
            ? ((await kv.mget<Record<string, unknown>[]>(...territoryKeys)).filter(Boolean) as Record<string, unknown>[])
            : [];
        // Clans hold land on the Unmapped Coast only (api/_home-clan-territory.ts), so the sector a clan holds
        // there is its territory for the `territory` mission. Read before the clan lock: the coast's lock and a
        // clan's are never held together.
        const coastClaim = await liveCoastClaimOf(clan).catch(() => null);

        const outcome = await withKvLock(clanSaveKey, async () => {
            const clanRec = await kv.get<Record<string, unknown>>(clanSaveKey);
            if (!clanRec) return { ok: false as const, status: 404, error: 'Clan not found.' };
            const now = Date.now();
            if (clanPointWeekKey(new Date(now)) !== weekKey) {
                return { ok: false as const, status: 409, error: weekChanged };
            }
            const counterMission = COUNTER_CLAN_MISSIONS.includes(missionKey);
            const bKey = baselineKey(slug, clanRosterMonthKey(now), missionKey);
            const rawBaseline = counterMission ? await kv.get<unknown>(bKey) : null;
            const baseline = cleanBaseline(rawBaseline);

            return settleMissionCredit(clanRec, {
                now, claimant: playerName,
                // A retry must leave any work done since the original claim intact.
                baseline: counterMission && baseline?.week !== weekKey ? {
                    op: 'cas', key: bKey, expected: rawBaseline, ex: BASELINE_TTL,
                    value: { week: weekKey, totals: clanRosterTotals(clanRec, now) },
                } : undefined,
                clanKey: clanSaveKey, key: claimLatchKey(slug, weekKey, missionKey),
                fingerprint: `clan-mission:${slug}:${weekKey}:${missionKey}`,
                weekKey, missionKey, ttlSeconds: CLAIM_TTL,
                prepare: () => {
                    const land = coastClaim ? [...territories, { ownerClan: String(clanRec.name ?? clan), sector: coastClaim.sector, guards: [] }] : territories;
                    const progress = clanMissionProgressServer(clanRec, String(clanRec.name ?? clan), land, missionKey, now, baseline?.totals);
                    if (progress < CLAN_MISSION_TARGETS[missionKey]) return null;
                    const members = Array.isArray(clanRec.members) ? clanRec.members.length : 0;
                    return {clanXp: scaledClanXp(reward.clanXp, members), treasury: reward.treasury ?? {},
                        pointAmount: CLAN_MISSION_POINT_AMOUNTS[missionKey] ?? 0,
                        pointMembers: pointEligibleMembers(clanRec, String(clanRec.name ?? clan), land, missionKey)};
                },
            });
        }, { failClosed: true });

        if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error });

        // Maintain the per-week listing set + audit (best-effort, off the claim's lock).
        const { claimed, paidThisWeek } = await readMissionBoard(slug, weekKey, Date.now(), true);
        const auditKey = `${AUDIT_LOG_PREFIX}${slug}:${weekKey}:${missionKey}`;
        // Pending payments from earlier deployments may record the claimant only in the audit.
        let claimant = outcome.claimant;
        if (!claimant && !outcome.alreadyPaid) {
            const prior = await kv.get<{actor?: string}>(auditKey);
            claimant = prior?.actor && prior.actor !== 'admin' ? safeName(prior.actor) : playerName;
        }
        if (!outcome.alreadyPaid) await kv.set(auditKey, {
            ts: Date.now(),
            actor: identity.admin ? 'admin' : claimant,
            clan,
            weekKey,
            missionKey,
            reward,
        }, { ex: 90 * 24 * 60 * 60, nx: true }).catch(() => undefined);

        let awardedCharacter: Record<string, unknown> | undefined;
        let awardedSaveVersion: number | undefined;
        const pointAmount = Number(outcome.pointAmount ?? 0) || 0;
        const pointMembers = Array.isArray(outcome.pointMembers) ? outcome.pointMembers : [];
        // Replaying a complete payment only refreshes the caller's own save.
        if (outcome.alreadyPaid && pointAmount > 0 && (claimant === playerName || pointMembers.includes(playerName))) {
            const caller = await kv.get<{character?: Record<string, unknown>; _saveVersion?: number}>(`save:${playerName}`);
            if (caller?.character && Number.isSafeInteger(caller._saveVersion)) {
                awardedCharacter = caller.character;
                awardedSaveVersion = caller._saveVersion;
            }
        }
        if (!outcome.alreadyPaid && pointAmount > 0 && pointMembers.length > 0) {
            const actor = playerName;
            const others = pointMembers.filter((name) => name !== actor);
            await Promise.all(others.map((member) => awardClanPointsToPlayerSave(member, 'clanMissionContribution', pointAmount, {
                eventId: `mission:${slug}:${weekKey}:${missionKey}:contribution:${member}`,
                clan,
                missionKey,
                missionReceiptVersion: outcome.newProtocol ? 1 : undefined,
            })));
            if (pointMembers.includes(actor)) {
                const contribution = await awardClanPointsToPlayerSave(actor, 'clanMissionContribution', pointAmount, {
                    eventId: `mission:${slug}:${weekKey}:${missionKey}:contribution:${actor}`,
                    clan,
                    missionKey,
                    missionReceiptVersion: outcome.newProtocol ? 1 : undefined,
                });
                if (contribution.found) {
                    awardedCharacter = contribution.character;
                    awardedSaveVersion = contribution._saveVersion;
                }
            }
        }
        if (!outcome.alreadyPaid && pointAmount > 0 && claimant) {
            const claimAward = await awardClanPointsToPlayerSave(claimant, 'clanMissionClaim', 25, {
                eventId: `mission:${slug}:${weekKey}:${missionKey}:claim:${claimant}`,
                clan,
                missionKey,
                missionReceiptVersion: outcome.newProtocol ? 1 : undefined,
            });
            if (claimAward.found && claimant === playerName) {
                awardedCharacter = claimAward.character;
                awardedSaveVersion = claimAward._saveVersion;
            }
        }

        // Clan objective bars: the shared grant and the points settled above, so
        // the claimer's mission counts once. It runs while the receipt is still
        // pending: a finished receipt never credits again, so a claim that died
        // between the two would lose the credit for good. Keyed by the weekly
        // claim latch, so finishing a pending claim credits nothing twice. It
        // never throws.
        const objective = identity.admin || outcome.alreadyPaid || !claimant ? null : await creditClanObjective({
            player: claimant, activity: 'mission', eventId: `clan-mission:${slug}:${weekKey}:${missionKey}`, clan,
        });
        const clanObjectiveCredit = claimant === playerName ? objective : null;
        if (outcome.newProtocol && !outcome.alreadyPaid) await finishMissionReceipt(claimLatchKey(slug, weekKey, missionKey), `clan-mission:${slug}:${weekKey}:${missionKey}`, CLAIM_TTL);
        if (!paidThisWeek.includes(missionKey)) {
            paidThisWeek.push(missionKey);
            await kv.set(claimedSetKey(slug, weekKey), paidThisWeek, { ex: CLAIM_TTL }).catch(() => undefined);
        }
        return res.status(200).json({
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
            ok: true,
            missionKey,
            reward,
            xp: outcome.xp,
            level: outcome.level,
            treasury: outcome.treasury,
            character: awardedCharacter,
            ...(awardedSaveVersion !== undefined ? { _saveVersion: awardedSaveVersion } : {}),
            weekKey,
            paidThisWeek,
            claimed: claimed.includes(missionKey) ? claimed : [...claimed, missionKey],
        });
    } catch (err) {
        console.error('[clan/mission/claim]', safeLogValue(err));
        if (isEconomicReceiptStorageError(err)) {
            return res.status(503).json({ error: 'Could not reserve the clan mission reward. Please retry.' });
        }
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
