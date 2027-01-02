import {kv, type KvCasOp} from '../../_storage.js';
import {commitEconomicReceipt, EconomicReceiptStorageError, reserveEconomicReceipt, type EconomicReceiptRecord} from '../../_economic-receipt.js';
import {addClanXpServer, clanRosterMonthKey} from '../_mission-catalog.js';

export type MissionGrant = {clanXp: number; treasury: Record<string, number>; pointAmount: number; pointMembers: string[]};
type MissionProof = MissionGrant & {key: string; fingerprint: string; ownerId: string; weekKey: string; missionKey: string; createdAt: number};
export const MISSION_PROOFS_FIELD = 'clanMissionSettlements';
const RETAIN_MS = 21 * 86_400_000;

function grantFrom(raw: unknown): MissionGrant {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid sealed clan mission grant.');
    const grant = raw as MissionGrant;
    if (!Number.isSafeInteger(grant.clanXp) || grant.clanXp < 0
        || !Number.isSafeInteger(grant.pointAmount) || grant.pointAmount < 0
        || !grant.treasury || typeof grant.treasury !== 'object' || Array.isArray(grant.treasury)
        || Object.values(grant.treasury).some(n => !Number.isSafeInteger(n) || n < 0)
        || !Array.isArray(grant.pointMembers) || grant.pointMembers.some(n => typeof n !== 'string' || !n)) {
        throw new Error('Invalid sealed clan mission grant.');
    }
    return grant;
}
export function missionProofs(record: Record<string, unknown>): MissionProof[] {
    const raw = record[MISSION_PROOFS_FIELD];
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) throw new Error('Invalid clan mission settlement evidence.');
    return raw.map(value => {
        const proof = value as MissionProof;
        grantFrom(proof);
        if (!proof.key || !proof.fingerprint || !proof.weekKey || !proof.missionKey || !Number.isFinite(proof.createdAt)) throw new Error('Invalid clan mission settlement identity.');
        return proof;
    });
}

/** Called under the existing clan lock. CAS also fences a worker whose lease expired. */
export async function settleMissionCredit(
    clan: Record<string, unknown>,
    opts: {
        clanKey: string; key: string; fingerprint: string; weekKey: string; missionKey: string;
        now: number; claimant: string; ttlSeconds: number; prepare: () => MissionGrant | null;
        baseline?: Extract<KvCasOp, {op: 'cas'}>;
    },
) {
    const result = async (record: Record<string, unknown>, grant: MissionGrant, receipt: EconomicReceiptRecord | null,
        creditedAt = opts.now, baselineWritten = false) => {
        // Older receipts and single-key stores may still need this write. Leave the
        // receipt pending on failure. A replay cannot use a later month’s work.
        const baseline = opts.baseline;
        if (baseline && !baselineWritten && clanRosterMonthKey(creditedAt) === clanRosterMonthKey(opts.now)) {
            if (!await kv.compareSet(baseline.key, baseline.expected, baseline.value, {ex: baseline.ex})) {
                throw new Error('Clan mission progress changed.');
            }
        }
        return {
            ok: true as const, xp: Number(record.xp ?? 0) || 0, level: Number(record.level ?? 1) || 1,
            treasury: (record.treasury ?? {}) as Record<string, unknown>,
            pointAmount: grant.pointAmount, pointMembers: grant.pointMembers,
            newProtocol: receipt?.metadata?.protocol === 2,
            alreadyPaid: receipt?.state !== 'pending',
            claimant: typeof receipt?.metadata?.claimant === 'string' ? receipt.metadata.claimant : undefined,
        };
    };
    const proofs = missionProofs(clan);
    const applied = proofs.find(proof => proof.key === opts.key);
    const previous = await kv.get<EconomicReceiptRecord>(opts.key);
    if (applied) {
        // Old generic saves could contain unknown fields. A public fingerprint
        // alone cannot establish that this proof was written by this protocol.
        if (applied.fingerprint !== opts.fingerprint || !applied.ownerId
            || previous?.metadata?.protocol !== 2 || previous.fingerprint !== opts.fingerprint
            || previous.ownerId !== applied.ownerId || !['pending', 'committed'].includes(previous.state)) {
            throw new Error('Conflicting clan mission evidence.');
        }
        return result(clan, grantFrom(JSON.parse(String(previous.metadata.grant ?? ''))), previous, applied.createdAt);
    }
    const recoverable = previous?.metadata?.protocol === 2 && previous.state === 'pending';
    // A legacy pending row proves only intent. Never turn its ambiguity into payment.
    if (previous?.state === 'pending' && !recoverable) throw new EconomicReceiptStorageError(opts.key, 'pending');
    if (previous?.metadata?.protocol === 2 && previous.state !== 'pending') throw new Error('Committed mission is missing its shared credit evidence.');
    let grant = recoverable
        ? grantFrom(JSON.parse(String(previous.metadata?.grant ?? '')))
        : opts.prepare();
    if (!grant) return {ok: false as const, status: 409, error: 'Clan mission not complete yet.'};
    const reservation = await reserveEconomicReceipt(kv, {
        key: opts.key, fingerprint: opts.fingerprint, ttlSeconds: opts.ttlSeconds,
        // One clan member earns the claim bonus. A different member may help finish the payment.
        metadata: {protocol: 2, claimant: opts.claimant, weekKey: opts.weekKey, missionKey: opts.missionKey, grant: JSON.stringify(grant)},
    });
    if (reservation.status === 'conflict') return {ok: false as const, status: 409, error: 'Conflicting clan mission receipt exists.'};
    if (reservation.status === 'replay' && reservation.receipt?.metadata?.protocol !== 2) return result(clan, grant, reservation.receipt, reservation.receipt?.createdAt || opts.now);
    const receipt = reservation.receipt;
    if (!receipt?.ownerId || receipt.state !== 'pending') throw new Error('Mission is missing its shared credit evidence.');
    grant = grantFrom(JSON.parse(String(receipt.metadata?.grant ?? '')));
    const proof: MissionProof = {...grant, key: opts.key, fingerprint: opts.fingerprint, ownerId: receipt.ownerId, weekKey: opts.weekKey, missionKey: opts.missionKey, createdAt: opts.now};
    // The stored hall tier rides along, so levelling never moves the hall (ruling D1).
    const leveled = addClanXpServer(Number(clan.xp ?? 0) || 0, Number(clan.level ?? 1) || 1, grant.clanXp, clan.hallTier);
    const treasury = {...((clan.treasury ?? {}) as Record<string, unknown>)};
    for (const [currency, amount] of Object.entries(grant.treasury)) treasury[currency] = (Number(treasury[currency] ?? 0) || 0) + amount;
    const next = {...clan, xp: leveled.xp, level: leveled.level, hallTier: leveled.hallTier, treasury,
        [MISSION_PROOFS_FIELD]: [proof, ...proofs.filter(old => old.createdAt >= Date.now() - RETAIN_MS)]};
    // The shared reward and the counters it used must commit together.
    const combined = opts.baseline && kv.compareSetMany;
    let credited: Record<string, unknown> = next;
    try {
        const wrote = combined && opts.baseline
            ? await combined([{op: 'cas', key: opts.clanKey, expected: clan, value: next}, opts.baseline])
            : await kv.compareSet(opts.clanKey, clan, next);
        if (!wrote) throw new Error('Clan mission save conflict.');
    } catch (error) {
        // The write may have committed without an acknowledgement. Only positive,
        // co-written evidence can turn that into success.
        const saved = await kv.get<Record<string, unknown>>(opts.clanKey).catch(() => null);
        const found = saved && missionProofs(saved).find(item => item.key === opts.key && item.fingerprint === opts.fingerprint && item.ownerId === receipt.ownerId);
        if (!saved || !found) throw error;
        credited = saved;
    }
    return result(credited, grant, receipt, proof.createdAt, Boolean(combined));
}

/** Complete only after the shared grant and all eligible point writes succeeded. */
export async function finishMissionReceipt(key: string, fingerprint: string, ttlSeconds: number) {
    const receipt = await kv.get<EconomicReceiptRecord>(key);
    if (!receipt || receipt.fingerprint !== fingerprint || receipt.metadata?.protocol !== 2) throw new Error('Clan mission reservation is missing.');
    if (receipt.state === 'committed') return;
    if (receipt.state !== 'pending') throw new Error('Clan mission reservation is not pending.');
    await commitEconomicReceipt(kv, key, {status: 'reserved', receipt}, ttlSeconds);
}
