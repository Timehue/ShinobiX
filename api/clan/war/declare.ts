import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors, setSafeRecordValue } from '../../_utils.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { LockContendedError, withKvLock } from '../../_lock.js';
import { parseSettlementRequestId } from '../../_settlement-receipts.js';
import { SaveDebitRefusal } from '../../_save-debit-saga.js';
import { declareClanWarCampaign } from './_campaign-declare.js';
import { isNpcAccount } from '../../../shared/npc-village-roster.js';
import { isNpcClanRecord } from '../../../shared/npc-clans.js';
import { clanRecordBuildingLevel } from '../../../shared/beast-seal.js';
import {
    CLAN_WAR_HP_MAX,
    clanInActiveWar,
    clanWarCooldownKey,
    clanWarKey,
    clanWarPairId,
    loadClanContext,
    redactClanWarForViewer,
    type ClanWar,
} from './_storage.js';

// POST /api/clan/war/declare
// Body: { toClan: string }
//
// Gates:
//   • Authed player must be Founder / Leader / Officer of their clan
//   • Their clan must not be in an active war
//   • Target clan must exist, must not be in an active war
//   • Target clan cannot be the same as actor's clan
//   • Target clan's canonical name must MATCH what the caller typed (case-
//     insensitive). The slug derivation strips spaces and punctuation
//     destructively (`"Clan A"` and `"ClanA"` both map to `clan-clana`),
//     so without this check two clans with similar names could end up at
//     war when only one of them was intended.
//   • Pair-cooldown: same two clans cannot re-war within 7 days of
//     the previous war ending
//   • Declaring player must hold ≥ CLAN_WAR_RULES.declarationCost honor seals
//     (shared/clan-war-campaign.ts; charged by _campaign-declare.ts, which
//     every non-admin declaration is delegated to below). Free clan wars
//     previously let officers grief-pair every other clan into 7-day
//     cooldowns. Admin declarations (testing) charge nothing.
//
// Server-managed: war record + HP (500/500), war crate ID, declaredBy.

// War Room clan-upgrade bonus to the starting war-HP pool, +2 HP per level.
// KEEP IN SYNC with shinobij.client/src/lib/clan-upgrades.ts (WAR_ROOM_HP_PER_LEVEL).
const WAR_ROOM_HP_PER_LEVEL = 2;
function warRoomBonusHp(rec: { upgrades?: Record<string, number>; beastSeal?: unknown } | null | undefined): number {
    const lvl = clanRecordBuildingLevel(rec, 'warRoom', Date.now());
    return Number.isFinite(lvl) && lvl > 0 ? Math.floor(lvl) * WAR_ROOM_HP_PER_LEVEL : 0;
}
// Warmonger Doctrine adds a flat clan-war HP bonus to the starting pool.
// KEEP IN SYNC with shinobij.client/src/lib/clan-doctrines.ts (DOCTRINE_WAR_HP).
const DOCTRINE_WAR_HP = 100;
function doctrineWarHp(rec: { doctrine?: string } | null | undefined): number {
    return rec?.doctrine === 'warmonger' ? DOCTRINE_WAR_HP : 0;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-war-declare', 4, 60 * 60_000, identity.name))) return;

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const requestedToClan = String(body?.toClan ?? '').trim();
        if (!requestedToClan) return res.status(400).json({ error: 'Missing toClan.' });
        // Every real-player declaration uses the new campaign rules.
        // Existing administrative HP fixtures remain available for legacy QA.
        if (!identity.admin) {
            // A Cinderhold clan never declares a clan war (owner ruling
            // 2026-11-10): an NPC account is refused here however the request
            // arrives, over HTTP or in-process. Player clans still declare on it.
            if (isNpcAccount(identity.name)) {
                return res.status(403).json({ error: 'Cinderhold shinobi cannot run a war by hand.' });
            }
            if(body?.funding!==undefined&&!['personal','pool'].includes(body.funding))return res.status(400).json({error:'Choose personal Seals or the clan Seal Pool.'});
            const outcome = await declareClanWarCampaign({ playerName: identity.name, toClan: requestedToClan,
                requestId: parseSettlementRequestId(body?.requestId) ?? '',funding:body?.funding??'personal' });
            const clan = outcome.war.campaign?.rosters.find(roster => roster.members.some(member => member.name === identity.name))?.clan ?? '';
            return res.status(200).json({ character:outcome.character,_saveVersion:outcome._saveVersion, war: redactClanWarForViewer(outcome.war, clan, identity.name) });
        }

        // Pull actor's clan context. Admin may declare on behalf of any
        // clan via the `fromClan` body field (testing); regular players
        // must use their own clan.
        const ctx = await loadClanContext(String(body?.fromClan ?? ''));
        const fromClan = identity.admin ? (String(body?.fromClan ?? '') || ctx.clan) : ctx.clan;
        if (!fromClan) return res.status(400).json({ error: 'You must be in a clan to declare war.' });
        if (fromClan === requestedToClan) return res.status(400).json({ error: 'Cannot declare war on your own clan.' });

        // Resolve the target clan record + its village. This also acts
        // as the "does the clan exist?" check.
        //
        // Slug strips spaces and punctuation destructively. We re-read the
        // canonical `name` field from the record and verify it matches what
        // the caller typed. This blocks `"Clan-A"` from accidentally
        // declaring war on `"ClanA"` because both share `clan-clana`.
        const toClanSlug = `clan-${requestedToClan.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const toClanRecord = await kv.get<{ name?: string; village?: string; members?: unknown[]; upgrades?: Record<string, number>; doctrine?: string }>(`save:${toClanSlug}`);
        if (!toClanRecord) return res.status(404).json({ error: 'Target clan not found.' });
        const canonicalToClan = String(toClanRecord.name ?? '').trim();
        if (!canonicalToClan) return res.status(409).json({ error: 'Target clan record is missing its canonical name.' });
        if (canonicalToClan.toLowerCase() !== requestedToClan.toLowerCase()) {
            return res.status(409).json({
                error: `Clan name "${requestedToClan}" does not match the canonical record "${canonicalToClan}".`,
            });
        }
        // Use the canonical name from here on so the war record, cooldowns,
        // and pair-id all key against the real clan identity.
        const toClan = canonicalToClan;
        const toVillage = String(toClanRecord.village ?? '');

        // Cooldown check.
        const cd = await kv.get(clanWarCooldownKey(fromClan, toClan));
        if (cd) return res.status(409).json({ error: 'These two clans were at war within the last 7 days.' });

        // Single-war-per-clan rule (each clan).
        if (await clanInActiveWar(fromClan)) return res.status(409).json({ error: `${fromClan} is already in a clan war.` });
        if (await clanInActiveWar(toClan)) return res.status(409).json({ error: `${toClan} is already in a clan war.` });

        // War Room clan-upgrade: each clan's starting HP pool is the base plus
        // its own War Room bonus. toClanRecord is already loaded; load fromClan's
        // record for its upgrades (cheap — declare is a rare action).
        const fromClanSlug = `clan-${fromClan.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const fromClanRecord = await kv.get<{ upgrades?: Record<string, number>; doctrine?: string }>(`save:${fromClanSlug}`);
        // Not even an admin declares FOR a Cinderhold clan; declaring on one stays open.
        if (isNpcClanRecord(fromClanRecord)) return res.status(403).json({ error: 'A Cinderhold clan never declares a clan war.' });
        const fromStartHp = CLAN_WAR_HP_MAX + warRoomBonusHp(fromClanRecord) + doctrineWarHp(fromClanRecord);
        const toStartHp = CLAN_WAR_HP_MAX + warRoomBonusHp(toClanRecord) + doctrineWarHp(toClanRecord);

        const sortedClans: [string, string] = [fromClan, toClan].sort((a, b) => a.localeCompare(b)) as [string, string];
        const id = clanWarPairId(fromClan, toClan);
        const key = clanWarKey(fromClan, toClan);
        const buildWar = (now: number): ClanWar => {
            const villages: Record<string, string> = {};
            const hp: Record<string, number> = {};
            const hpMax: Record<string, number> = {};
            setSafeRecordValue(villages, fromClan, ctx.village);
            setSafeRecordValue(villages, toClan, toVillage);
            setSafeRecordValue(hp, fromClan, fromStartHp);
            setSafeRecordValue(hp, toClan, toStartHp);
            setSafeRecordValue(hpMax, fromClan, fromStartHp);
            setSafeRecordValue(hpMax, toClan, toStartHp);
            return {
                id,
                clans: sortedClans,
                villages,
                hp,
                hpMax,
                startedAt: now,
                updatedAt: now,
                declaredBy: 'admin',
                pendingChallenges: [],
                completedChallenges: [],
                warCrateId: `clan-war-crate-${id}`,
            };
        };

        // Only an admin reaches here (every player declaration returned above).
        // An admin declaration (testing) charges nothing, so there is nothing
        // to settle: re-check under the pair lock and write.
        const result = await withKvLock(key, async () => {
            const existing = await kv.get<ClanWar>(key);
            if (existing && !existing.endedAt) {
                return { status: 409 as const, body: { error: 'War already exists for this clan pair.', war: existing } };
            }
            const war = buildWar(Date.now());
            await kv.set(key, war);
            return { status: 200 as const, body: { war } };
        }, { failClosed: true });
        return res.status(result.status).json(result.body);
    } catch (err) {
        if (err instanceof SaveDebitRefusal) return res.status(err.status).json({ ...err.details, error: err.message });
        if (err instanceof LockContendedError) return res.status(503).json({ error: 'The war table is busy. Nothing was spent; try again.', retryable: true });
        console.error('[clan/war/declare]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
