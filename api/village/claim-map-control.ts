import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { computeMapControlReward } from '../_map-control-reward.js';
import { carriedRegenCursor, settleIdleRecovery, writeVersionedPlayerSave } from '../save/_mutate-player-save.js';
import { MERIT_MAP_CONTROL, meritNum } from './_village-merit.js';
import { creditVillageContribution, villageStateKey, withContributionPoints } from './_contribution-points.js';
import { currencyLedgerAtomicDisabled } from '../save/_commit-player-save.js';
import { invalidateProcCache } from '../_proc-cache.js';
import { heldSectorsForVillage } from '../_war-held-sectors.js';
import { assessVillageTax } from '../_war-tax-apply.js';
import { villageTaxEcho } from './_village-tax-echo.js';
import { recordEconomyTxn } from '../_economy.js';
import { readSaveMembership } from '../_save-membership.js';

/*
 * /api/village/claim-map-control  — POST only
 *
 * Server-authoritative PERSONAL "Map Control" daily reward (audit #7 / Stage 3
 * Phase 2, map-control half). The old flow let the CLIENT compute the reward —
 * which scales with the number of world sectors the player's VILLAGE controls
 * (villageOwnedTerritories(village).length) — apply it to its own save, and
 * persist via the save blob, so a crafted client could claim any sector count
 * (inflate the amount) and repeat across rolled dates. The save sanitizer could
 * only cap ryo/seals/charms/shards, never verify the sector count.
 *
 * This endpoint OWNS both halves:
 *   1. Sector count — the WAR sectors the village holds, read from the
 *      canonical world:territory:* records by api/_war-held-sectors.ts (the
 *      count the War Map shows). The client can no longer fake it.
 *   2. Payout — computed server-side by the verbatim-ported computeMapControlReward
 *      (api/_map-control-reward.ts, tested server==client) and credited to the
 *      player's OWN save under lock:save:<name> (the autosave's lock — option A)
 *      with an NX day-marker placed atomically inside the lock: exactly-once,
 *      failClosed → 503/retry. The client adds the returned `granted` delta to
 *      its OWN balance (preserving concurrent gains) and re-asserts via autosave;
 *      the two converge.
 *
 * Like the agenda personal half, the sanitizer stays PERMISSIVE for these
 * currencies (ryo/honorSeals/boneCharms/fateShards all have other legit client
 * sources — missions/raids/hunts — until later Stage-3 phases move those too).
 * This closes the map-control claim-repeatedly / inflate-the-sector-count vector.
 *
 * The village's contributionPoints (a display stat) gain one point per held
 * sector on a fresh claim, counted here (api/village/_contribution-points.ts);
 * the client can no longer raise them.
 *
 * Body: { playerName, village }. Caller MUST be the player (or admin) and a
 * member of `village`. Rate-limited 30/min per actor.
 */

const CLAIM_MARKER_TTL_SEC = 2 * 24 * 60 * 60; // 2 days — comfortably past one UTC day
const AUDIT_LOG_PREFIX = 'audit:village-map-control:';

function num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}
function utcDate(): string {
    return new Date().toISOString().slice(0, 10);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const village = typeof body.village === 'string' ? body.village.trim() : '';
        if (!playerName || !village) return res.status(400).json({ error: 'Missing playerName or village.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'You can only claim for yourself.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-map-control', 30, 60_000, identity.name))) return;

        // Membership: the caller's character must belong to this village (admin exempt).
        if (!identity.admin) {
            const donorRec = await readSaveMembership(playerName);
            const donorChar = (donorRec?.character ?? null) as Record<string, unknown> | null;
            if (!donorChar) return res.status(404).json({ error: 'Your save was not found.' });
            if (String(donorChar.village ?? '').trim() !== village) {
                return res.status(403).json({ error: 'You are not a member of this village.' });
            }
        }

        // ── Server-authoritative sector count: the WAR sectors the village
        // holds, by the one definition the WR faucet, the tax tier and the War
        // Map use (api/_war-held-sectors.ts). Counting every territory row with
        // this village's ownerVillage paid +100 ryo a member a day, forever, for
        // the stray stamps a released clan capture leaves on non-war sectors
        // (2026-10 rebalance, I-10). Read outside the save lock — territories
        // are not part of the player save. A failed scan is not a count.
        const date = utcDate();
        const reset = 'The daily reset passed. Check today’s Town Hall before claiming.';
        if (body.claimDate !== undefined && body.claimDate !== date) return res.status(409).json({ error: reset });
        let sectors: number;
        try {
            sectors = await heldSectorsForVillage(village);
        } catch (e) {
            console.error('[village/claim-map-control] territory scan failed', safeLogValue(e));
            return res.status(503).json({ error: 'Could not read territory. Please retry.' });
        }

        if (utcDate() !== date) return res.status(409).json({ error: reset });
        // A retry after losing the last sector may still read a paid claim.
        // Do not trigger a tax for a village with no sectors to collect.
        const tax = sectors > 0 ? villageTaxEcho(await assessVillageTax(playerName)) : {};
        const marker = `map-control-personal:${playerName.toLowerCase()}:${date}`;

        // ── Credit the player's OWN map-control reward under lock:save:<name> (the
        // autosave's lock). The day is stamped as claimed in the SAME save write
        // as the reward (`claimedMapControlDate`, a server-owned stamp no client
        // save can change), so the claim and the payout land together or not at
        // all. The day marker used to be placed first: a save write that then
        // failed left the day claimed and the reward unpaid, with nothing to
        // retry from. The versioned write reads back a write that committed but
        // reported an error, and the retry finds the stamp either way.
        // isVanguard is read from the locked save so honorSeals are credited
        // correctly.
        const villageKey = villageStateKey(village);
        const paired = !!kv.compareSetMany && !currencyLedgerAtomicDisabled();
        let result: { villageMerit: number; alreadyClaimed: boolean; granted: ReturnType<typeof computeMapControlReward>; balances: { ryo: number; honorSeals: number; boneCharms: number; fateShards: number }; saveVersion: number };
        try {
            const pay = () => withKvLock(`save:${playerName}`, async () => {
                const rec = await kv.get<Record<string, unknown>>(`save:${playerName}`);
                const char = (rec?.character ?? null) as Record<string, unknown> | null;
                if (!rec || !char) return { error: 'no-save' as const };
                if (!identity.admin && String(char.village ?? '').trim() !== village)
                    return { error: 'moved' as const };
                if (utcDate() !== date) return { error: 'reset' as const };
                const isVanguard = char.profession === 'vanguard';
                const granted = computeMapControlReward(sectors, isVanguard);
                // The marker still counts: a claim made by the previous build
                // on the day this one deploys left only the marker behind.
                if (String(char.claimedMapControlDate ?? '') === date || await kv.get(marker)) {
                    return {
                        villageMerit: meritNum(char.villageMerit),
                        alreadyClaimed: true,
                        granted: { ryo: 0, honorSeals: 0, boneCharms: 0, fateShards: 0 },
                        balances: { ryo: num(char.ryo), honorSeals: num(char.honorSeals), boneCharms: num(char.boneCharms), fateShards: num(char.fateShards) },
                        saveVersion: Number(rec._saveVersion ?? 0),
                    };
                }
                // The idle recovery earned since the last save settles into
                // this write and the cursor carries, as mutatePlayerSave does.
                if (sectors <= 0) return { error: 'empty' as const };
                // A display counter should never create a village on its own.
                const state = paired ? await kv.get<Record<string, unknown>>(villageKey) : null;
                const recovery = await settleIdleRecovery(kv, playerName, rec);
                const nextChar = {
                    ...recovery.character,
                    ryo: num(char.ryo) + granted.ryo,
                    honorSeals: num(char.honorSeals) + granted.honorSeals,
                    boneCharms: num(char.boneCharms) + granted.boneCharms,
                    fateShards: num(char.fateShards) + granted.fateShards,
                    // Personal Village Merit toward a Kage challenge (server-owned;
                    // once/day via the stamp below). See _village-merit.ts.
                    villageMerit: meritNum(char.villageMerit) + MERIT_MAP_CONTROL,
                    claimedMapControlDate: date,
                };
                if (utcDate() !== date) return { error: 'reset' as const };
                const written = await writeVersionedPlayerSave(`save:${playerName}`, rec, nextChar, {}, {
                    ...(state ? { atomicProof: { key: villageKey, expected: state, value: withContributionPoints(state, sectors) } } : {}),
                    regenAt: carriedRegenCursor(recovery.character, nextChar, recovery.regen),
                });
                // Best-effort, for a previous build still answering during a
                // deploy, which only knows the marker.
                await kv.set(marker, { ts: Date.now() }, { nx: true, ex: CLAIM_MARKER_TTL_SEC }).catch(() => undefined);
                return {
                    villageMerit: nextChar.villageMerit,
                    alreadyClaimed: false,
                    granted,
                    balances: { ryo: num(nextChar.ryo), honorSeals: num(nextChar.honorSeals), boneCharms: num(nextChar.boneCharms), fateShards: num(nextChar.fateShards) },
                    saveVersion: written._saveVersion,
                };
            }, { failClosed: true });
            // Match the village-before-save lock order used for donations.
            const out = paired ? await withKvLock(villageKey, pay, { failClosed: true }) : await pay();
            if ('error' in out) {
                if (out.error === 'empty') return res.status(400).json({ error: 'Your village does not control any sectors yet.' });
                if (out.error === 'no-save') return res.status(404).json({ error: 'Your save was not found.' });
                return res.status(409).json({ error: out.error === 'reset' ? reset : 'Your village changed. Reopen the Town Hall.', ...tax });
            }
            result = out;
        } catch (e) {
            console.error('[village/claim-map-control] credit failed', e);
            return res.status(503).json({ error: 'Could not credit your map control reward. Please retry.', ...tax });
        }

        if (!result.alreadyClaimed) {
            // One village contribution point per held sector, once per member
            // per day (the day stamp above). Best effort: the reward has landed.
            if (paired) invalidateProcCache('game-state:frame');
            else await creditVillageContribution(village, sectors);
            // Economy telemetry (framework I-19): map control is a daily war faucet.
            for (const currency of ['ryo', 'honorSeals', 'boneCharms', 'fateShards'] as const) {
                const delta = Number(result.granted[currency]) || 0;
                if (delta > 0) void recordEconomyTxn({ txnId: `map-control:${playerName}:${date}:${currency}`, player: playerName, currency, delta, source: 'village.map-control' });
            }
            await kv.set(`${AUDIT_LOG_PREFIX}${villageSlugForAudit(village)}:${Date.now()}`, {
                ts: Date.now(),
                actor: identity.admin ? 'admin' : identity.name,
                village,
                player: playerName,
                sectors,
                granted: result.granted,
            }, { ex: 30 * 24 * 60 * 60 }).catch(() => undefined);
        }

        return res.status(200).json({ ok: true, playerName, village, claimDate: date, villageMerit: result.villageMerit, sectors, alreadyClaimed: result.alreadyClaimed, granted: result.granted, balances: result.balances, _saveVersion: result.saveVersion, ...tax });
    } catch (err) {
        console.error('[village/claim-map-control]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}

function villageSlugForAudit(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
