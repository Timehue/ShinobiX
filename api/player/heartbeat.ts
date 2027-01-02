import { createHash } from 'node:crypto';
import { expiredInvitation } from '../pvp/_challenge-authorization.js';
import { endJourneyForWorldAction } from '../first-pact/_journey-presence.js';
import { isAccountOnlyPresence } from '../../shared/account-presence.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, parseJsonBody, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { stampPlayerIp } from '../_player-ips.js';
import { recordHeartbeatObservation, clientIpFrom, clientFpFrom } from '../admin/moderation.js';
import { onlineStore } from '../_realtime/online-store.js';
import { stampPresenceBeat } from '../_realtime/_presence-beat.js';
import { normalizeSector, normalizeTile, slimPresenceCharacter, capTravelingUntil, presenceBroadcastSignature, toPlayerRecord } from '../_realtime/presence-input.js';
import { queuePresenceUpdate } from '../_realtime/presence-broadcast.js';
import { clearSleeperCampOnBeat } from '../_realtime/sleeper-camps.js';
import { refreshCoastTownVisit } from '../coast/_town-presence.js';
import { getTravelLease, settleTravelLease, travelLeaseSectorAt } from '../_realtime/travel-lease.js';
import { readSavedLocation } from '../_realtime/saved-location.js';
import { durablePresenceSectorForWrite } from '../_realtime/world-duel-engagement.js';
import { noteWalkedTile, readWalkedTile, resumeTileFor, resumeWorldPositionFor } from '../_realtime/walked-tile.js';
import { battleAuthorityKeys, battleEvidenceFrom, resolveBattleAuthority } from '../_realtime/battle-authority.js';
import { battleStartedWithin } from '../_realtime/battle-projection.js';
import { reconcileLapsedBattle } from '../_battle-lapse.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { offlineNoticesKey, parseOfflineNotices, OFFLINE_NOTICES_TTL_SEC, type OfflineNotice } from './_offline-notices.js';
import { displayPlayerName } from '../../shared/player-name.js';
import { kageStakeRefundKey, parsePendingStakeRefunds, drainKageStakeRefunds } from '../village/_kage-inactivity.js';
import { towerPartyInviteKey } from '../towers/_party.js';

// Presence now lives in the in-memory online store (api/_realtime/online-store.ts)
// instead of `presence:<name>` DB keys — no per-second DB read/write. The live
// roster comes from onlineStore.list(); writes from onlineStore.upsert(). The
// slim/cap/shape helpers live in ../_realtime/presence-input.ts so the WS
// presence path (api/_realtime/socket.ts) uses byte-for-byte the same logic.

function legacyNoticeStamp(n: OfflineNotice): string {
    if (n.kind === 'exchange-sale' && n.sale) return `exchange-sale|${n.sale.seller}|${n.sale.listingId}`;
    return `${n.kind}|${n.by}|${n.sector}|${n.at}|${n.amount ?? ''}|${n.total ?? ''}`;
}

/** Stable identity of one inbox entry (the inbox has no ids of its own). */
function noticeStamp(n: OfflineNotice): string {
    return n.kind === 'world-model-removed' ? modelRemovalNoticeStamp(n.modelAccountId, n.at) : legacyNoticeStamp(n);
}

/**
 * Clear EXACTLY the notices this beat delivered, under the inbox's own lock.
 *
 * The old `kv.del(noticesKey)` was unlocked and unconditional, so a notice
 * pushed between the mget and the delete — "you were KO'd by X", "a bounty was
 * placed on you", "your Kage stake was refunded" — was destroyed unread, and the
 * player never learned why their state changed. Comparing against what was
 * actually read keeps delivery one-shot in the happy path (the key is deleted
 * outright when nothing new arrived) while a concurrent push always survives.
 *
 * Best-effort by design: if the inbox is contended, the entries stay and the
 * next beat re-delivers them. A repeated notice is a far smaller failure than a
 * lost one.
 */
export async function consumeDeliveredNotices(key: string, delivered: readonly OfflineNotice[]): Promise<void> {
    if (delivered.length === 0) return;
    const seen = new Set(delivered.map(noticeStamp));
    try {
        await withKvLock(key, async () => {
            const current = parseOfflineNotices(await kv.get(key));
            const remaining = current.filter((n) => !seen.has(noticeStamp(n)));
            if (remaining.length === current.length) return;
            if (remaining.length === 0) await kv.del(key);
            else await kv.set(key, remaining, { ex: OFFLINE_NOTICES_TTL_SEC });
        }, { failClosed: true });
    } catch (err) {
        if (!(err instanceof LockContendedError)) throw err;
    }
}

/**
 * Stable, owner-scoped id for one inbox entry — derived from the entry's
 * identity stamp, so the same notice gets the same id on every beat it is
 * (re)delivered on, and a client can dedupe and acknowledge it exactly.
 */
function modelRemovalNoticeStamp(accountId: string | undefined, at: number): string {
    return createHash('sha256').update(`world-model-removed|${accountId}|${at}`).digest('base64url');
}

export function noticeId(n: OfflineNotice): string {
    if (n.kind === 'world-model-removed') return modelRemovalNoticeStamp(n.modelAccountId, n.at).slice(0, 22);
    // Keep the existing acknowledgement IDs for notices already sent to open tabs.
    return createHash('sha1').update(legacyNoticeStamp(n)).digest('base64url').slice(0, 12);
}

export type DeliveredOfflineNotice = Omit<OfflineNotice, 'modelAccountId'> & { id: string };

export function withNoticeIds(list: readonly OfflineNotice[]): DeliveredOfflineNotice[] {
    return list.map(({ modelAccountId, ...notice }) => ({ ...notice, id: noticeId({ ...notice, modelAccountId }) }));
}

const NOTICE_ACK_ID = /^[A-Za-z0-9_-]{4,32}$/;
const NOTICE_ACK_LIMIT = 32;

export function parseNoticeAcks(raw: unknown): string[] {
    return Array.isArray(raw)
        ? raw.filter((id): id is string => typeof id === 'string' && NOTICE_ACK_ID.test(id)).slice(0, NOTICE_ACK_LIMIT)
        : [];
}

/**
 * Remove EXACTLY the notices the client acknowledged, under the inbox lock.
 *
 * This is the acknowledgement half of the notice protocol (F18). A client that
 * declares `noticeAck: true` on its beat is delivered the inbox WITHOUT it
 * being consumed — the old delivery-then-clear could destroy a notice whose
 * response never reached the player — and clears entries only by naming their
 * ids on a later beat. A notice pushed concurrently never matches an acked id
 * and always survives. Best-effort under contention, like the legacy clear.
 */
export async function consumeAcknowledgedNotices(key: string, ids: readonly string[], exchangeSaleNotices = true,
    modelAccountId?: string): Promise<void> {
    if (ids.length === 0) return;
    const acked = new Set(ids);
    try {
        await withKvLock(key, async () => {
            const current = parseOfflineNotices(await kv.get(key));
            const remaining = current.filter((n) => (n.kind === 'exchange-sale' && !exchangeSaleNotices) ||
                (n.kind === 'world-model-removed' && n.modelAccountId !== modelAccountId) || !acked.has(noticeId(n)));
            if (remaining.length === current.length) return;
            if (remaining.length === 0) await kv.del(key);
            else await kv.set(key, remaining, { ex: OFFLINE_NOTICES_TTL_SEC });
        }, { failClosed: true });
    } catch (err) {
        if (!(err instanceof LockContendedError)) throw err;
    }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    // 180/min per player heartbeat. With its socket down, a client in a fight or
    // on guard duty beats once per second (= 60/min, lib/heartbeat-cadence.ts),
    // and every screen/sector/travel change fires an extra immediate beat. The
    // old 90 left one tab ~1.5x headroom, so a second visible window or a phone
    // alongside the PC (both beating for the same account) ran ~120/min and got
    // 429s, which blanked the sector roster mid-play. 180 covers two fighting
    // tabs with the same margin; it is still 3/s, and the IP backstop still caps
    // name rotation.
    // This was KV-backed for Vercel, where parallel lambda instances each kept
    // their own count. Railway runs one process, so the same aligned window is
    // now counted in memory (allowAlignedLocal in _ratelimit.ts) and the hottest
    // endpoint no longer pays a database write per beat. The count restarts on
    // a deploy; the IP backstop still caps name rotation.
    const parsedBody = parseJsonBody(req.body);
    if (!parsedBody.ok) return res.status(400).json({ error: parsedBody.error });
    const bodyPeek = parsedBody.body as Record<string, unknown>;
    // Unverified names must never spend another player's heartbeat quota.
    if (!(await enforceRateLimitKv(req, res, 'heartbeat-preauth', 3600, 60_000, undefined, { local: true }))) return;

    try {
        const body = bodyPeek; // reuse the rate-limit peek's parse — avoids a 2nd JSON.parse on the hottest endpoint
        const { name, sector, character, travelingUntil, inBattle, tile, noticeAck, exchangeSaleNotices, worldModelNotices,
            ackNotices, ackHeal, socketLive } = body as {
            name?: string;
            sector?: number;
            character?: unknown;
            travelingUntil?: number;
            inBattle?: boolean;
            tile?: number;
            /** Declares the acknowledgement protocol: deliver without consuming. */
            noticeAck?: boolean;
            /** This client can display and reconcile Exchange sale receipts. */
            exchangeSaleNotices?: boolean;
            worldModelNotices?: boolean;
            /** Ids (from an earlier beat's `pendingNotices[].id`) the client has shown. */
            ackNotices?: unknown;
            /** The `pendingHeal.id` the client has shown. */
            ackHeal?: unknown;
            /** The client's presence socket is live, so it needs no sector roster this beat. */
            socketLive?: boolean;
        };
        if (!name) return res.status(400).json({ error: 'Missing name.' });
        // Legacy bodies (no `noticeAck`) keep the consume-on-delivery behavior,
        // so an old client is never spammed with a notice it cannot acknowledge.
        const ackProtocol = noticeAck === true;
        const supportsExchangeSales = ackProtocol && exchangeSaleNotices === true;
        const ackedNoticeIds = ackProtocol ? parseNoticeAcks(ackNotices) : [];
        const ackedHealAt = ackProtocol ? Math.max(0, Math.floor(Number(ackHeal)) || 0) : 0;

        // Require that the heartbeat is from the named player (or admin).
        // Stops attackers from spoofing presence: setting inBattle=true to be
        // untouchable, faking travelingUntil, teleporting others, etc.
        const identity = await authedPlayerOrAdmin(req, name);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== safeName(name)) {
            return res.status(403).json({ error: 'Cannot heartbeat as another player.' });
        }
        if (!(await enforceRateLimitKv(req, res, 'heartbeat', 180, 60_000, identity.admin ? safeName(name) : identity.name, { local: true }))) return;

        // Fire-and-forget IP + browser-fingerprint capture so the admin
        // Moderation tab can link sock-puppet accounts even when the user
        // hops VPNs (the IP changes, the fingerprint doesn't). Never block
        // the heartbeat on these — best-effort only.
        // A pair already seen is re-checked at most every few minutes; a new
        // IP or fingerprint is still recorded on the beat it first appears.
        if (!identity.admin) void recordHeartbeatObservation(identity.name, clientIpFrom(req), clientFpFrom(req));

        const challengeKey = `challenges:${safeName(name)}`;
        const resetSignalKey = `reset-signal:${safeName(name)}`;
        // One-shot "you were healed by {healer}" signal queued by api/player/heal.ts
        // when a Healer discharges this hospitalized player. Delivered + cleared
        // here so the client can auto-exit the hospital with a toast.
        const healSignalKey = `heal-signal:${safeName(name)}`;
        // One-shot "while you were away you were KO'd by X" inbox, pushed by the
        // sleeper-kill / merc-raid settlements (api/player/_offline-notices.ts).
        const noticesKey = offlineNoticesKey(name);
        // Durable compensations the player is owed (a Kage challenge stake whose
        // refund could not commit when the seat was vacated). Parked by
        // api/village/_kage-inactivity.ts; drained here on the next beat.
        const stakeRefundKey = kageStakeRefundKey(name);

        // Battle Towers party invitations. This is the per-player index
        // (tower-party-invites:<slug>) that api/towers/_party.ts reconciles under
        // a lock on every party mutation, so it is a cheap, current "someone is
        // waiting on you" flag — NOT the validated projection. It rides the mget
        // below, so it costs no extra round trip. The client treats a new id as a
        // trigger to fetch the real invitation once; an id whose party has since
        // expired simply validates away and never becomes a toast.
        const towerInviteKey = towerPartyInviteKey(safeName(name));

        // Presence (own record, for the sector fallback) comes from memory now.
        // Challenges + reset-signal stay DB-backed (polled until the WS push layer).
        // The per-beat signal reads all ride ONE mget (they live on the base
        // store, so the routed mget is a single round trip) — this endpoint fires
        // every second per online player, so each read saved here is ~1 op/s/player.
        let existing = onlineStore.get(name);
        // F01: the five keys that corroborate a fight ride the same mget, so
        // deriving `inBattle` server-side costs no extra round trip here.
        const battleKeys = battleAuthorityKeys(name);
        let [signals, savedLocation, persistedTravel, walkedTile] = await Promise.all([
            kv.mget(challengeKey, resetSignalKey, healSignalKey, noticesKey, stakeRefundKey, towerInviteKey, ...battleKeys),
            existing ? Promise.resolve(null) : readSavedLocation(safeName(name)),
            existing ? Promise.resolve(null) : getTravelLease(name),
            // F03: the tile the player last stood on, cold start only.
            existing ? Promise.resolve(null) : readWalkedTile(kv, name).catch(() => null),
        ]);
        const pendingChallenges = signals[0] as unknown[] | null;
        const resetSignal = signals[1];
        const healSignal = signals[2] as { by?: string; at?: number } | null;
        const rawNotices = signals[3];
        // Keep notices queued until the client declares it can show them.
        const queuedNotices = parseOfflineNotices(rawNotices);
        let modelAccountId: string | undefined;
        if (ackProtocol && worldModelNotices === true && queuedNotices.some(n => n.kind === 'world-model-removed')) {
            const save = await kv.get<{character?: {playerModelOwnerId?: string}}>('save:' + safeName(name)).catch(() => null);
            modelAccountId = save?.character?.playerModelOwnerId;
        }
        const inboxNotices = queuedNotices.filter((n) => (n.kind !== 'exchange-sale' || supportsExchangeSales) &&
            (n.kind !== 'world-model-removed' || n.modelAccountId === modelAccountId));
        // Under the ack protocol the inbox is delivered WITH ids, minus what
        // this very beat acknowledges (those are removed below, in parallel).
        const ackedSet = new Set(ackedNoticeIds);
        const pendingNotices = ackProtocol
            ? withNoticeIds(inboxNotices).filter((n) => !ackedSet.has(n.id))
            : inboxNotices;
        const healSignalAt = Math.floor(Number(healSignal?.at)) || 0;
        // A signal with no usable stamp cannot be acknowledged by id, so it
        // falls back to consume-on-delivery rather than repeating forever.
        const healConsumeOnDelivery = !ackProtocol || healSignalAt === 0;
        const healAcknowledged = !healConsumeOnDelivery && !!healSignal && ackedHealAt > 0 && ackedHealAt === healSignalAt;
        const owedStakeRefunds = parsePendingStakeRefunds(signals[4]);
        const rawTowerInvites = signals[5];
        const towerPartyInvites = Array.isArray(rawTowerInvites)
            ? rawTowerInvites.filter((id): id is string => typeof id === 'string' && !!id).slice(0, 8)
            : [];

        if (resetSignal) {
            return res.status(200).json({ forceReload: true });
        }

        // A fresh process/session starts from the persisted server location. Once
        // online, MemoryOnlineStateStore only accepts sector changes backed by a
        // server-minted travel lease (or a safe-zone exit to sector 0).
        const now = Date.now();
        const entrySector = existing
            ? normalizeSector(sector, existing.sector)
            : persistedTravel
                ? travelLeaseSectorAt(persistedTravel, now)
                : normalizeSector(savedLocation?.currentSector, 40);

        // Town entry is client navigation and stays instant — EXCEPT for a
        // player who is engaged in a world duel (a queued attacker, or an
        // active vitals-carrying PvP session): opening a town panel never
        // moves an engaged character out of the sector the fight is in
        // (_realtime/world-duel-engagement.ts). Costs a read only on the
        // wild→town transition of an engaged player.
        const presenceSector = await durablePresenceSectorForWrite(kv, name, existing, entrySector, now,
            typeof body.enterTown === 'boolean' ? body.enterTown : undefined);
        // HTTP and socket hydration may overlap. A presence published while
        // these reads were pending wins over this request's older snapshot.
        const latest = onlineStore.get(name);
        const superseded = !!latest && latest !== existing;
        if (superseded) {
            existing = latest;
            persistedTravel = null;
        }

        // Cap client-supplied travelingUntil so an exploit can't make a player
        // permanently untouchable (capTravelingUntil returns undefined unless
        // it's still in the future).
        const safeTravelUntil = capTravelingUntil(travelingUntil, now);

        // Slim the incoming character to display fields before storing (defense
        // in depth — see slimPresenceCharacter). Fall back to the already-slim
        // stored character if this beat sent none.
        const slimChar = slimPresenceCharacter(character) ?? existing?.character ?? null;

        // What sector-mates could see before this beat, as plain values: a later
        // read can settle a matured trip on the record in place. A trip that
        // matured before this point was settled (and announced) by the get()
        // that produced `existing` — see the store observer in
        // _realtime/presence-broadcast.ts.
        const sectorBefore = existing?.sector;
        const signatureBefore = presenceBroadcastSignature(existing);

        // Presence write → PROCESS MEMORY (no per-second DB write). upsert
        // preserves any pendingAttacker queued by attack.ts; we deliver it to this
        // client and clear it (one-shot), matching the old behavior where the
        // heartbeat read pendingAttacker then rewrote the row with null. Also
        // stamp the verified visitor IP for anti-alt overlap checks (player-ip:{name}:v2:{ip},
        // 7-day TTL, idempotent).
        const accountOnly = isAccountOnlyPresence(body);
        if (!accountOnly) endJourneyForWorldAction(name,'presence');
        let stored = onlineStore.upsert({
            accountOnly,
            name,
            sector: superseded ? existing!.sector : presenceSector,
            character: slimChar as Record<string, unknown> | null,
            travelingUntil: safeTravelUntil,
            // A client claim only (ignored by upsert, F01). The flag is set from
            // the combat stores just below.
            inBattle: inBattle === true ? true : undefined,
            // Cold restore uses the durable walk, except when a newly matured
            // journey supersedes it. A concurrent live update always wins.
            tile: superseded ? existing!.tile : existing ? normalizeTile(tile, existing.tile)
                : normalizeTile(persistedTravel && now >= persistedTravel.arrivalAt
                    ? persistedTravel.arrivalTile : resumeTileFor(walkedTile, entrySector, savedLocation?.currentTile)),
            tileSector: existing && !superseded ? normalizeSector(sector, existing.sector) : presenceSector,
            restoredPlayerModel: !existing ? savedLocation?.playerModel : undefined,
            restoredStarterWorldModel: savedLocation?.starterWorldModel,
            restoredWorldPosition: !existing && body.continuousWorld === true
                ? persistedTravel && now >= persistedTravel.arrivalAt ? persistedTravel.worldPosition
                    : resumeWorldPositionFor(walkedTile, entrySector, savedLocation?.worldPosition) : undefined,
        });
        // Restore before the next await: no newer live journey may be replaced
        // by a delayed cold-session lease after combat evidence resolves.
        if (!existing && persistedTravel && now < persistedTravel.arrivalAt) {
            stored = onlineStore.restoreTravel(
                name, persistedTravel.destinationSector, persistedTravel.arrivalAt,
                persistedTravel.originSector, persistedTravel.arrivalTile, persistedTravel.worldPosition,
            ) ?? stored;
        }
        // F01: `inBattle` is what the combat stores can PROVE, never what the
        // beat asserts — a Tower lease, a live Solo-PvE session, a PvP pointer
        // whose session is active, a running pet duel. A storage failure while
        // verifying is not evidence either way, so the flag is left as it was.
        try {
            const battle = await resolveBattleAuthority(name, battleEvidenceFrom(signals.slice(6, 11)), { now: () => now });
            // A host that started a fight moments ago set the flag itself; this
            // beat's reads may predate its record. Keep it for the grace window
            // unless a store positively reported the fight over (lapsed).
            if (battle.inBattle || battle.lapsed || !battleStartedWithin(name, now)) onlineStore.setInBattle(name, battle.inBattle);
            // F08: an ACTIVE session past its gameplay expiry grants no immunity
            // and is terminalized with its own evidence, off the hot path.
            if (battle.lapsed) void reconcileLapsedBattle(battle.lapsed, name).catch(() => undefined);
        } catch (err) {
            console.warn('[heartbeat] battle authority unavailable; presence flag kept', (err as Error)?.message);
        }
        if ((persistedTravel && now >= persistedTravel.arrivalAt) || onlineStore.consumeSettledTravel(name)) {
            void settleTravelLease(name, persistedTravel ?? undefined, now).catch(() => onlineStore.retryTravelSettlement(name));
        }
        // F03: remember the spot the player is standing on, durably and cheaply
        // (throttled per player, fire-and-forget; walked-tile.ts). A reload
        // resumes here rather than on the road they arrived by.
        void noteWalkedTile(kv, name, stored.sector, stored.tile, now, stored.worldPosition);
        const pendingAttacker = stored.pendingAttacker ?? null;
        onlineStore.clearPendingAttacker(name);
        // Throttled cross-worker presence beat (fallback for consumers like the
        // Kage accept-obligation clock). See _realtime/_presence-beat.ts.
        stampPresenceBeat(name);
        void clearSleeperCampOnBeat(name, now).catch(() => undefined);
        // A member inside their clan's town on the coast stays in its safe zone only while
        // this renews it. Nothing is read for anyone else (api/coast/_town-presence.ts).
        void refreshCoastTownVisit(name, now).catch(() => undefined);

        // Socket clients take the whole sector roster only now and then (below),
        // so push what this beat changed that they can see: a first appearance,
        // or a display field it carried (level, clan, travel...). Sector moves and
        // the inBattle flag set above are announced by the store observer, like
        // every other store-side change.
        const published = onlineStore.get(name);
        if (published && (sectorBefore === undefined || signatureBefore !== presenceBroadcastSignature(published))) {
            queuePresenceUpdate(name, published.sector);
        }

        // Do NOT read-delete the challenge inbox here. A challenge can arrive
        // between mget() and del(); deleting the whole key in that window loses
        // the new invite forever. Delivery is now acknowledgment-safe: heartbeat
        // may repeat pending records, the client de-dupes by id, and the explicit
        // challenge DELETE/accept/decline path removes exactly one stored id.
        // Under the ack protocol nothing is consumed on delivery: the heal
        // signal is deleted only once its id comes back, and notices only by
        // id (consumeAcknowledgedNotices). The legacy consume-on-delivery
        // branch is unchanged for bodies that do not declare the protocol.
        await Promise.all([
            healSignal && (healConsumeOnDelivery || healAcknowledged) ? kv.del(healSignalKey) : Promise.resolve(),
            ackProtocol ? consumeAcknowledgedNotices(noticesKey, ackedNoticeIds, supportsExchangeSales, modelAccountId)
                : consumeDeliveredNotices(noticesKey, inboxNotices),
            stampPlayerIp(req, name),
        ]);

        // A parked compensation (a Kage stake the dethrone could not refund at
        // the time) settles into the save the moment its owner is reachable.
        // Fire-and-forget: it is durable and idempotent, and the hot beat must
        // never block or fail on it.
        if (owedStakeRefunds.length > 0) {
            void drainKageStakeRefunds(name, now).catch((err) => console.warn('[heartbeat] stake refund drain deferred', err));
        }

        // The in-memory store IS the live roster — no DB scan, no cache layer.
        // toPlayerRecord (shared with the WS path) shapes each entry; avatar
        // image is omitted (client resolves it from its name-keyed cache).
        //
        // A client whose presence socket is live already receives joins, leaves,
        // moves and state changes pushed per sector, so it asks for the roster
        // only when it holds no current one: after a sector change, and about once
        // a minute otherwise (shinobij.client/src/lib/heartbeat-roster.ts).
        // Serializing every sector-mate into every beat was O(N²) in a crowded
        // sector. The roster still rides every beat for socket-less and older
        // clients, a cold start, and whenever the server corrects the sector.
        const rosterNeeded = socketLive !== true || sectorBefore === undefined
            || stored.sector !== normalizeSector(sector, stored.sector);
        const sectorMates = rosterNeeded ? onlineStore.listSector(stored.sector).map(toPlayerRecord) : null;

        // Note: the full online roster is intentionally NOT broadcast on every
        // heartbeat (was an O(N²)/payload cost). Clients source the global list
        // from the 60s /api/player/roster poll; this returns sector-scoped data
        // only. The client tolerates the absent `allPlayers` field (optional).

        return res.status(200).json({
            ...(sectorMates ? { sectorMates } : {}),
            // Server-authoritative world position (lease-gated in online-store, so it
            // can't be teleported past the anti-cheat) + whether a travel lease is in
            // flight. The client reconciles its own currentSector to this each beat
            // (lib/sector-reconcile), so a desync — a remote raid/event backdrop
            // sector, the travel mask, any future drift — self-heals and co-located
            // players never go invisible. `traveling` makes the client hold during
            // the arrival-settle window so a real trip is never bounced.
            sector: stored.sector,
            tile: stored.tile,
            ...(stored.worldPosition ? { worldPosition: stored.worldPosition, movementSequence: stored.movementSeq ?? 0 } : {}),
            traveling: (stored.travelingUntil ?? 0) > now,
            pendingAttacker,
            pendingChallenges: Array.isArray(pendingChallenges) ? pendingChallenges.filter(item => !expiredInvitation(item)) : [],
            pendingHeal: healSignal && !healAcknowledged
                ? {
                    // The healer's slug is stored; the toast shows it capitalized.
                    by: displayPlayerName(healSignal.by),
                    // The id the client echoes as `ackHeal`; legacy bodies keep the exact old shape.
                    ...(healConsumeOnDelivery ? {} : { id: String(healSignalAt) }),
                }
                : null,
            // Omitted when there is nothing to deliver — this frame ships once a
            // second per online player and an empty array is pure payload.
            ...(pendingNotices.length > 0 ? { pendingNotices } : {}),
            // Same rule as pendingNotices: omitted when empty, because this frame
            // ships once a second per online player.
            ...(towerPartyInvites.length > 0 ? { towerPartyInvites } : {}),
            // This clock mints every deadline the client renders (training endsAt,
            // travelingUntil, war pendingUntil) and re-checks them on claim. The
            // beat is the client's reference for it — a player whose own clock
            // drifts otherwise reads all of those timers wrong (lib/server-clock).
            serverNow: Date.now(),
        });
    } catch (err) {
        // failClosed lock contention is transient — say so, so the client keeps
        // beating instead of surfacing a hard "Internal server error."
        if (err instanceof LockContendedError) {
            return res.status(503).json({ error: 'The server is busy. Retrying shortly.', retryable: true });
        }
        console.error('[heartbeat]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
