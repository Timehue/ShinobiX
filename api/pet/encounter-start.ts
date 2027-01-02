import {readActivePetEncounter} from './_active-encounter.js';
import {wildEncounterLimitReached} from './_encounter-quota.js';
import { safeLogValue } from '../_safe-log.js';
import { randomInt, randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { rollWildPet, wildPetOfSpecies } from './_encounter.js';
import { sectorPresenceBlock } from '../_sector-presence-gate.js';
import { isWildSector, sectorBiomeOf } from '../../shared/sector-geo.js';
import { resolveSectorWeather, type SectorWeatherOverride } from '../../shared/sector-weather.js';
import { LockContendedError, withKvLock } from '../_lock.js';
import {
    cleanPetEncounterPointer,
    cleanPetAttemptReceipt as cleanReceipt,
    type PetAttemptReceipt,
    petEncounterActiveKey,
    petEncounterRequestKey,
    PET_ENCOUNTER_POINTER_TTL_SECONDS,
} from './_encounter-pointer.js';
import { unresolvedFreeDungeonMiss } from '../dungeon/_run.js';
import { caravanPetDiscovery } from '../festival/_caravan-pet.js';
import { loadTrackerTrail, saveTrackerTrail, trackerTrailCanFlush } from '../sector/_tracker-trail.js';
import { coastWhistleCanFlush, coastWhistleKey, loadCoastWhistleTrail, type CoastWhistleTrail } from '../coast/_whistle.js';
import { isCoastSector } from '../../shared/world-maps.js';
import { loadMigrationThrow, meetMigrationThrow } from '../world/_beast-migration.js';
import { isMigrationRequestId } from '../../shared/beast-migration.js';

const ATTEMPT_RECEIPT_TTL_SECONDS = PET_ENCOUNTER_POINTER_TTL_SECONDS;

function cleanRequestId(value: unknown): string {
    const id = typeof value === 'string' ? value.trim().slice(0, 96) : '';
    return /^[A-Za-z0-9_-]{8,96}$/.test(id) ? id : '';
}

async function persistAuthority(playerName: string, receipt: PetAttemptReceipt, trail?: CoastWhistleTrail | null): Promise<void> {
    // The player-scoped pointer is written first. If the process dies between
    // these writes, another device can still recover the exact hit OR miss and
    // help-forward the request/token rows instead of rerolling or spending a
    // second daily attempt.
    const pointer = {
        playerName,
        requestId: receipt.requestId,
        ...(receipt.battleRequired ? { battleRequired: true } : {}),
        ...(receipt.caravanRunId ? { caravanRunId: receipt.caravanRunId } : {}),
        ...(receipt.coastWhistleId ? { coastWhistleId: receipt.coastWhistleId } : {}),
        outcome: receipt.token ? 'hit' : 'miss',
        ...(receipt.token && receipt.pet ? { token: receipt.token, pet: receipt.pet } : {}),
        sector: receipt.sector,
        mintedAt: receipt.mintedAt,
    };
    const key = petEncounterActiveKey(playerName);
    const ex = PET_ENCOUNTER_POINTER_TTL_SECONDS;
    const receiptKey = petEncounterRequestKey(playerName, receipt.requestId);
    if (trail) {
        // The den can only be marked found if this exact paid trail and its
        // recoverable encounter become durable together.
        if (!await kv.compareSetMany?.([
            { op: 'cas', key, expected: null, value: pointer, ex },
            { op: 'cas', key: receiptKey, expected: null, value: receipt, ex: ATTEMPT_RECEIPT_TTL_SECONDS },
            { op: 'cas', key: coastWhistleKey(playerName), expected: trail, value: { ...trail, flushedAt: receipt.mintedAt }, ex },
        ])) throw new Error('The den changed before this encounter could be saved.');
    } else {
        await kv.set(key, pointer, { ex });
        await kv.set(receiptKey, receipt, { ex: ATTEMPT_RECEIPT_TTL_SECONDS });
    }
    if (!receipt.token || !receipt.pet) return;
    const tokenKey = `pet-encounter:${playerName}:${receipt.token}`;
    const prior = await kv.get<Record<string, unknown>>(tokenKey);
    await kv.set(tokenKey, {
        ...prior,
        playerName,
        token: receipt.token,
        pet: receipt.pet,
        sector: receipt.sector,
        ...(receipt.caravanRunId ? { caravanRunId: receipt.caravanRunId } : {}),
        ...(receipt.trackerTrailId ? { trackerTrailId: receipt.trackerTrailId } : {}),
        ...(receipt.coastWhistleId ? { coastWhistleId: receipt.coastWhistleId } : {}),
        mintedAt: receipt.mintedAt,
        requestId: receipt.requestId,
        ...(receipt.battleRequired ? { battleRequired: true } : {}),
    }, { ex: PET_ENCOUNTER_POINTER_TTL_SECONDS });
}

async function sectorWeather(sector: number, at: number) {
    const territory = await kv.get<SectorWeatherOverride>(`world:territory:${sector}`).catch(() => null);
    return resolveSectorWeather(sectorBiomeOf(sector), sector, at, territory);
}

function responseFor(receipt: PetAttemptReceipt, replayed: boolean, worldExploreRequestId?: string) {
    const terminal = Boolean(receipt.resolvedAt);
    return {
        requestId: receipt.requestId,
        ...(!terminal && receipt.token ? { token: receipt.token } : {}),
        pet: !terminal ? receipt.pet ?? null : null,
        sector: receipt.sector,
        replayed,
        ...(terminal ? { resolved: true, resolution: receipt.resolution } : {}),
        ...(worldExploreRequestId || receipt.worldExploreRequestId
            ? { worldExploreRequestId: worldExploreRequestId || receipt.worldExploreRequestId }
            : {}),
    };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const requestId = cleanRequestId(body.requestId);
        const identity = playerName ? await authedPlayerOrAdmin(req, playerName) : null;
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your encounter.' });
        if (!requestId && !identity.admin) return res.status(400).json({ error: 'A stable encounter requestId is required.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'pet-encounter-start', 180, 60_000, identity.name))) return;
        const sector = Math.floor(Number(body.sector));
        // A coast sector holds a wild encounter only at the end of a Tracked Whistle trail.
        const coastWhistleId = typeof body.coastWhistleId === 'string' ? body.coastWhistleId : '';
        if (!isWildSector(sector) && !(isCoastSector(sector) && coastWhistleId)) return res.status(400).json({ error: 'Invalid encounter sector.' });
        const stableRequestId = requestId || `admin_${randomUUID().replace(/-/g, '')}`;
        const activeKey = petEncounterActiveKey(playerName);
        const outcome = await withKvLock(activeKey, async () => {
            const caravanRunId = typeof body.caravanRunId === 'string' ? body.caravanRunId : '';
            const caravanSave = caravanRunId ? await kv.get<{ character?: Record<string, unknown> }>(`save:${playerName}`) : null;
            if (caravanRunId && (sector !== 54 || !caravanPetDiscovery(caravanSave?.character, caravanRunId, stableRequestId))) return { error: 'This expedition has no matching wild pet trail.', status: 409 };
            // A Tracker trail's final sector: the row must be at its last leg,
            // in this sector, under the request id it sealed at start.
            const trackerTrailId = !caravanRunId && !coastWhistleId && typeof body.trackerTrailId === 'string' ? body.trackerTrailId : '';
            const trackerTrail = trackerTrailId ? await loadTrackerTrail(playerName) : null;
            if (trackerTrailId && !trackerTrailCanFlush(trackerTrail, trackerTrailId, stableRequestId, sector)) {
                return { error: 'These tracks have gone cold.', status: 409, reason: 'trail-cold' };
            }
            // A Tracked Whistle trail's den: the paid row, in this sector, under its sealed request id.
            const whistleTrail = coastWhistleId && !caravanRunId ? await loadCoastWhistleTrail(playerName) : null;
            if (coastWhistleId && !coastWhistleCanFlush(whistleTrail, coastWhistleId, stableRequestId, sector)) {
                return { error: 'The trail has gone cold.', status: 409, reason: 'trail-cold' };
            }
            // A beast stalked in the migration: the player's own throw, in this sector, under its sealed request id.
            const herdRequest = isMigrationRequestId(stableRequestId);
            const herdThrow = herdRequest ? await loadMigrationThrow(playerName, stableRequestId, sector) : null;
            const active = cleanPetEncounterPointer(await readActivePetEncounter(playerName));
            if(active?.journeyArea)return {error:'Finish the wild encounter in the Six Shrines.',status:409};
            if ((caravanRunId || trackerTrailId || coastWhistleId || herdRequest) && active && active.requestId !== stableRequestId) return { error: 'Resolve your existing wild encounter in the world before following this trail.', status: 409 };
            if (active && active.playerName.toLowerCase() === playerName.toLowerCase()) {
                let activeReceipt: PetAttemptReceipt = cleanReceipt(await kv.get(
                    petEncounterRequestKey(playerName, active.requestId),
                )) ?? {
                    version: 1,
                    playerName,
                    requestId: active.requestId,
                    day: new Date(active.mintedAt).toISOString().slice(0, 10),
                    sector: active.sector,
                    mintedAt: active.mintedAt,
                    ...(active.battleRequired ? { battleRequired: true } : {}),
                    ...(active.caravanRunId ? { caravanRunId: active.caravanRunId } : {}),
                    ...(active.coastWhistleId ? { coastWhistleId: active.coastWhistleId } : {}),
                    ...(active.outcome === 'hit' && active.token && active.pet
                        ? { token: active.token, pet: active.pet }
                        : {}),
                };
                // A choice may have committed its terminal receipt before
                // cleanup lost its ACK. Never recreate unresolved authority
                // from that terminal receipt or every future search replays it.
                if (activeReceipt.resolvedAt) {
                    if (active.token) await kv.del(`pet-encounter:${playerName}:${active.token}`);
                    await kv.del(activeKey);
                    if (activeReceipt.requestId === stableRequestId) return responseFor(activeReceipt, true);
                    // A new id must not reopen a completed discovery.
                } else {
                    if (Date.now() - activeReceipt.mintedAt >= ATTEMPT_RECEIPT_TTL_SECONDS * 1_000) {
                        activeReceipt = { ...activeReceipt, resolvedAt: Date.now(), resolution: 'expired' };
                        await kv.set(petEncounterRequestKey(playerName, activeReceipt.requestId), activeReceipt, { ex: ATTEMPT_RECEIPT_TTL_SECONDS });
                        if (active.token) await kv.del(`pet-encounter:${playerName}:${active.token}`).catch(() => undefined);
                        await kv.del(activeKey).catch(() => undefined);
                        return responseFor(activeReceipt, true);
                    }
                    await persistAuthority(playerName, activeReceipt);
                    const encounter = active.token
                        ? await kv.get<Record<string, unknown>>(`pet-encounter:${playerName}:${active.token}`)
                        : null;
                    const bound = typeof encounter?.exploreReceiptId === 'string' ? encounter.exploreReceiptId : undefined;
                    return responseFor(activeReceipt, true, bound);
                }
            } else if (active) {
                await kv.del(activeKey).catch(() => undefined);
            }

            const prior = cleanReceipt(await kv.get(petEncounterRequestKey(playerName, stableRequestId)));
            if (prior) {
                if (!prior.resolvedAt && Date.now() - prior.mintedAt < ATTEMPT_RECEIPT_TTL_SECONDS * 1_000) {
                    await persistAuthority(playerName, prior);
                    return responseFor(prior, true);
                }
                if (!prior.resolvedAt) {
                    const expired: PetAttemptReceipt = { ...prior, resolvedAt: Date.now(), resolution: 'expired' };
                    await kv.set(petEncounterRequestKey(playerName, stableRequestId), expired, { ex: ATTEMPT_RECEIPT_TTL_SECONDS });
                    if (prior.token) await kv.del(`pet-encounter:${playerName}:${prior.token}`).catch(() => undefined);
                    return responseFor(expired, true);
                }
                return responseFor(prior, true);
            }

            if (whistleTrail && whistleTrail.expiresAt <= Date.now()) {
                return { error: 'The trail has gone cold.', status: 409, reason: 'trail-cold' };
            }
            const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const savedCharacter = save?.character as Record<string, unknown> | undefined;
            const pendingDungeonMiss = savedCharacter ? unresolvedFreeDungeonMiss(savedCharacter) : null;
            if (pendingDungeonMiss
                && (pendingDungeonMiss.requestId !== stableRequestId || pendingDungeonMiss.sector !== sector)) {
                return {
                    error: 'pending-dungeon-discovery',
                    status: 409,
                    reason: 'pending-dungeon-discovery',
                    requestId: pendingDungeonMiss.requestId,
                    sector: pendingDungeonMiss.sector,
                };
            }
            // A whistle trail is followed on foot: the hunter must stand in the den sector.
            if (!pendingDungeonMiss && !caravanRunId) {
                const presenceBlock = sectorPresenceBlock(playerName, sector);
                if (presenceBlock && !identity.admin) {
                    return { error: presenceBlock.error, status: presenceBlock.status, reason: presenceBlock.reason };
                }
            }
            const day = new Date().toISOString().slice(0, 10);
            if (!identity.admin && await wildEncounterLimitReached(playerName,day)) {
                return {
                    error: 'Daily wild-pet search limit reached. Searches reset at midnight UTC.',
                    status: 429,
                    reason: 'daily-limit',
                };
            }
            if (herdRequest && !herdThrow) return { error: 'That beast has gone.', status: 409, reason: 'trail-cold' };
            const mintedAt = Date.now();
            // Stamp the trail BEFORE minting: a crash between the two leaves a
            // flushed trail that simply mints on the retry, never a minted pet
            // whose battle cannot prove where it came from.
            if (trackerTrail && !trackerTrail.flushedAt) await saveTrackerTrail(playerName, { ...trackerTrail, flushedAt: mintedAt }, mintedAt);
            // A whistle trail is marked found with its encounter, in persistAuthority below.
            if (herdThrow) await meetMigrationThrow(playerName, stableRequestId, mintedAt);
            // Deterministic discovery in the isolated, in-memory Express QA
            // server only. The admin secret prevents ordinary test players from
            // selecting a hit; production always uses crypto randomness.
            const qaHit = process.env.NODE_ENV === 'test'
                && process.env.SHINOBIX_QA_MEMORY_KV === '1'
                && Boolean(process.env.ADMIN_PASSWORD)
                && req.headers['x-qa-wild-hit'] === process.env.ADMIN_PASSWORD;
            const random = qaHit ? () => 0.02 : () => randomInt(1_000_000_000) / 1_000_000_000;
            // A whistle trail always yields the species the hunter chose; weather does not change it.
            const pet = whistleTrail
                ? wildPetOfSpecies(whistleTrail.species, random, mintedAt)
                : herdThrow ? wildPetOfSpecies(herdThrow.beast.species, random, mintedAt)
                : rollWildPet(random, mintedAt, { weather: await sectorWeather(sector, mintedAt) }, { guaranteed: !!trackerTrail });
            const receipt: PetAttemptReceipt = {
                version: 1,
                playerName,
                requestId: stableRequestId,
                day,
                sector,
                mintedAt,
                ...(caravanRunId ? { caravanRunId } : {}),
                ...(trackerTrail ? { trackerTrailId: trackerTrail.id } : {}),
                ...(whistleTrail ? { coastWhistleId: whistleTrail.id } : {}),
                ...(pet ? { token: randomUUID().replace(/-/g, ''), pet } : {}),
                ...(pet ? { battleRequired: true } : {}),
            };
            await persistAuthority(playerName, receipt, whistleTrail);
            return responseFor(receipt, false);
        }, { failClosed: true });
        if ('error' in outcome) return res.status(Math.floor(Number(outcome.status) || 500)).json({
            error: outcome.error,
            reason: outcome.reason,
            ...('requestId' in outcome ? { requestId: outcome.requestId } : {}),
            ...('sector' in outcome ? { sector: outcome.sector } : {}),
        });
        return res.status(200).json({ ok: true, ...outcome });
    } catch (error) {
        if (error instanceof LockContendedError) {
            return res.status(503).json({
                error: 'Another wild-pet search is finishing. Please try again shortly.',
                reason: 'busy',
                retryable: true,
            });
        }
        console.error('[pet/encounter-start]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
