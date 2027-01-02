import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { clanBareSlug, clanRecordKey, cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { recordAudit } from '../_audit.js';
import { readSession } from '../towers/_tower-store.js';
import { clanBossEnabled, clanBossPartiesEnabled } from '../_release-flags.js';
import {
    clearPartyMemberIndices,
    listRegisteredPartyIds,
    loadParty,
    PARTY_ID,
    pagePartyIds,
    partyKey,
    registerPartyRecord,
    saveParty,
} from '../clan-boss/_party.js';

import { CLAN_BOSS_PARTY_STALE_MS } from '../../shared/clan-boss-operation.js';

const RECOVERY_REASONS = new Set(['session-missing', 'stuck-starting', 'operator-request']);

const LEGACY_CURSOR = 'legacy:';

function ageBucket(ms: number): string {
    if (ms < 60_000) return 'under-1m';
    if (ms < 5 * 60_000) return '1-5m';
    if (ms < 15 * 60_000) return '5-15m';
    return 'over-15m';
}

async function operationSnapshot(input: { cursor?: string | null; limit?: number } = {}) {
    const now = Date.now();
    const limit = Math.max(1, Math.min(500, Math.floor(Number(input.limit) || 100)));
    const cursor = input.cursor ?? null;
    const continuingLegacy = cursor && cursor.startsWith(LEGACY_CURSOR);
    let registry = continuingLegacy ? null : await listRegisteredPartyIds({ cursor, limit });
    let legacyFallback = false;
    if (!registry || registry.total === 0) {
        // Register only the observed page. Its writes make the index nonempty,
        // so keep reading the original source until this traversal finishes.
        const keys = await kv.keys('clan-boss:party:cbp-*');
        const ids = keys.map((key) => key.slice(partyKey('').length)).filter((id) => PARTY_ID.test(id));
        const after = continuingLegacy ? cursor.slice(LEGACY_CURSOR.length) : cursor;
        const page = pagePartyIds(ids, after, limit);
        registry = { ...page, cursor, nextCursor: page.nextCursor ? LEGACY_CURSOR + page.nextCursor : null };
        legacyFallback = true;
    }
    const parties = (await Promise.all(registry.ids.map((id) => loadParty(id))))
        .filter((party) => !!party);
    if (legacyFallback) await Promise.all(parties.map((party) => registerPartyRecord(party)));
    const rows = await Promise.all(parties.map(async (party) => {
        const needsSession = party.status === 'active' || party.status === 'starting';
        const session = party.runId && needsSession ? await readSession(party.runId) : null;
        return {
            partyId: party.id,
            status: party.status,
            memberCount: party.members.length,
            readyCount: party.members.filter((member) => member.ready).length,
            visibility: party.visibility,
            version: party.version,
            ageBucket: ageBucket(now - party.updatedAt),
            hasRunId: !!party.runId,
            missingSession: party.status === 'active' && !!party.runId && !session,
            staleMembers: party.members.filter((member) => now - member.lastSeenAt > CLAN_BOSS_PARTY_STALE_MS).length,
        };
    }));
    const byStatus: Record<string, number> = {};
    for (const row of rows) byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    return {
        generatedAt: now,
        feature: { clanBossEnabled: clanBossEnabled(), partiesEnabled: clanBossPartiesEnabled() },
        totals: {
            scope: registry.nextCursor || registry.cursor ? 'page' : 'all',
            registryTotal: registry.total,
            parties: rows.length,
            byStatus,
            publicQueued: rows.filter((row) => row.status === 'queued' && row.visibility === 'public').length,
            missingSessions: rows.filter((row) => row.missingSession).length,
            staleMembers: rows.reduce((sum, row) => sum + row.staleMembers, 0),
        },
        page: {
            cursor: registry.cursor,
            nextCursor: registry.nextCursor,
            limit,
            returned: rows.length,
            registryTotal: registry.total,
            legacyFallback,
        },
        parties: rows.sort((a, b) => a.status.localeCompare(b.status) || a.partyId.localeCompare(b.partyId)),
    };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-clan-boss-operations', req.method === 'GET' ? 60 : 10, 60_000)) return;
    try {
        if (req.method === 'GET' && typeof req.query.clan === 'string') {
            // One clan's objective state, for the admin repair tools.
            const clan = req.query.clan.trim().slice(0, 64);
            const { inspectClanObjective } = await import('./_clan-objective-admin.js');
            const state = clan ? await inspectClanObjective(clan) : null;
            res.setHeader('Cache-Control', 'no-store');
            if (!state) return res.status(404).json({ error: 'Clan not found.' });
            return res.status(200).json({ ok: true, objective: state });
        }
        if (req.method === 'GET') {
            const raw = typeof req.query.cursor === 'string' ? req.query.cursor : '';
            const cursor = PARTY_ID.test(raw.startsWith(LEGACY_CURSOR) ? raw.slice(LEGACY_CURSOR.length) : raw) ? raw : null;
            const limit = Number(req.query.limit);
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({ ok: true, ...(await operationSnapshot({ cursor, limit })) });
        }
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        if (body.action === 'reset-clan-objective') {
            // A clan objective stuck in its finale (or sitting on "won") is put
            // back: the run returns to filling with its bars kept, a won run is
            // cleared so the board opens, and the finale lobby is deleted.
            const clan = typeof body.clan === 'string' ? body.clan.trim().slice(0, 64) : '';
            const reason = String(body.reason ?? '');
            if (!clan || body.confirm !== true || !RECOVERY_REASONS.has(reason)) {
                return res.status(400).json({ error: 'Objective reset requires clan, confirm=true, and a canonical reason.' });
            }
            if (!(await kv.get(clanRecordKey(clan)))) return res.status(404).json({ error: 'Clan not found.' });
            const { resetClanObjectiveRun } = await import('../clan/_objective-finale.js');
            const reset = await resetClanObjectiveRun(clan, Date.now(), {
                expectedRunId: body.expectedRunId, expectedStatus: body.expectedStatus, expectedFight: body.expectedFight,
            });
            await recordAudit({
                domain: 'combat', actor: 'admin', action: 'clan-objective.reset',
                entityType: 'clan', entityId: clanBareSlug(clan), before: reset.before, after: reset.after, reason,
            });
            const { inspectClanObjective } = await import('./_clan-objective-admin.js');
            return res.status(200).json({ ok: true, clan, ...reset, objective: await inspectClanObjective(clan) });
        }
        if (body.action === 'repair-clan-objective') {
            // Narrow repairs to one clan's objective state: no currency moves.
            const { inspectClanObjective, isClanObjectiveRepair, repairClanObjective } = await import('./_clan-objective-admin.js');
            const clan = typeof body.clan === 'string' ? body.clan.trim().slice(0, 64) : '';
            const reason = String(body.reason ?? '');
            if (!clan || body.confirm !== true || !RECOVERY_REASONS.has(reason) || !isClanObjectiveRepair(body.repair)) {
                return res.status(400).json({ error: 'A repair requires clan, repair, confirm=true, and a canonical reason.' });
            }
            if (!(await kv.get(clanRecordKey(clan)))) return res.status(404).json({ error: 'Clan not found.' });
            const repaired = await repairClanObjective(clan, body.repair, { hallTier: body.hallTier });
            await recordAudit({
                domain: 'combat', actor: 'admin', action: `clan-objective.${body.repair}`,
                entityType: 'clan', entityId: clanBareSlug(clan), before: repaired.before, after: repaired.after, reason,
            });
            return res.status(200).json({ ok: true, clan, ...repaired, objective: await inspectClanObjective(clan) });
        }
        const partyId = String(body.partyId ?? '');
        const expectedVersion = Number(body.expectedVersion);
        const reason = String(body.reason ?? '');
        if (body.action !== 'recover-disband' || body.confirm !== true || !RECOVERY_REASONS.has(reason)) {
            return res.status(400).json({ error: 'Recovery requires action, confirm=true, and a canonical reason.' });
        }
        let recovered = false;
        let before: Record<string, unknown> | undefined;
        await withKvLock(partyKey(partyId), async () => {
            const party = await loadParty(partyId);
            if (!party) throw Object.assign(new Error('Party not found.'), { status: 404 });
            if (!Number.isSafeInteger(expectedVersion) || party.version !== expectedVersion) throw Object.assign(new Error('Party version changed.'), { status: 409 });
            if (!['forming', 'queued', 'starting'].includes(party.status)) throw Object.assign(new Error('Only pre-start or stuck-starting parties can be recovered.'), { status: 409 });
            before = { status: party.status, version: party.version, memberCount: party.members.length, hasRunId: !!party.runId };
            await saveParty({
                ...party,
                status: 'disbanded',
                disbandReason: `admin:${reason}`,
                version: party.version + 1,
                updatedAt: Date.now(),
            });
            await clearPartyMemberIndices(party);
            recovered = true;
        }, { failClosed: true });
        await recordAudit({
            domain: 'combat', actor: 'admin', action: 'clan-boss.party-recover-disband',
            entityType: 'clan-boss-party', entityId: partyId, before, after: { status: 'disbanded' }, reason,
        });
        return res.status(200).json({ ok: true, recovered, ...(await operationSnapshot()) });
    } catch (error) {
        const status = Number((error as { status?: number }).status) || 500;
        if (status === 500) console.error('[admin/clan-boss-operations]', error);
        return res.status(status).json({ error: (error as Error).message || 'Internal server error.' });
    }
}
