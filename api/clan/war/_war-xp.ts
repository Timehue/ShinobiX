/*
 * Clan XP on war settlement, shared by battle services and dispute resolution.
 *
 * A finished war feeds the winner + loser CLAN records XP toward hall-tier
 * growth (the leveling faucet). This is separate from the per-player Clan-Point
 * awards and lands on the shared clan record, not a personal save.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { kv } from '../../_storage.js';
import { withKvLock } from '../../_lock.js';
import { clanRecordKey, clanBareSlug } from '../../_utils.js';
import { addClanXpServer, scaledClanXp } from '../_mission-catalog.js';
import type { ClanWar } from './_storage.js';
import { clanWarRoomXpBonus } from '../../../shared/clan-war-campaign.js';
import { isNpcClanRecord } from '../../../shared/npc-clans.js';
import { clanRecordBuildingLevel } from '../../../shared/beast-seal.js';
import { recordClanWarLoss } from '../_clan-rival.js';

const WAR_WIN_CLAN_XP = 1_200;
const WAR_LOSS_CLAN_XP = 400; // also the draw payout for both sides.
const WAR_XP_RECEIPT_TTL = 60 * 24 * 60 * 60;

// Credit a single clan's record. Member-scaled (10–15 members = 1.0×; small
// clans dampened, capped at 1.0×) so a tiny clan can't rush hall tiers.
// Commit both rows together. An interrupted credit must not strand a receipt
// that prevents the clan from receiving its XP on a later attempt.
async function creditWarClanXp(clanName: string, warId: string, amount: number): Promise<void> {
    const slug = clanBareSlug(clanName);
    if (!slug) return;
    const clanKey = clanRecordKey(clanName);
    const receiptKey = `clan-war-xp:${warId}:${slug}`;
    await withKvLock(clanKey, async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
            if (await kv.get(receiptKey) !== null) return;
            const rec = await kv.get<Record<string, unknown>>(clanKey);
            if (!rec || isNpcClanRecord(rec)) return;
            const memberCount = Array.isArray(rec.members) ? rec.members.length : 0;
            const leveled = addClanXpServer(Number(rec.xp ?? 0) || 0, Number(rec.level ?? 1) || 1, scaledClanXp(amount, memberCount), rec.hallTier);
            if (await kv.compareSetMany?.([
                { op: 'cas', key: clanKey, expected: rec, value: { ...rec, xp: leveled.xp, level: leveled.level, hallTier: leveled.hallTier } },
                { op: 'cas', key: receiptKey, expected: null, value: '1', ex: WAR_XP_RECEIPT_TTL },
            ])) return;
        }
        throw new Error('Clan changed while crediting war XP. Retry the award.');
    }, { failClosed: true });
}

// Award clan XP to both participants of an ENDED war: winner 1200, loser 400;
// a drawn war (no winnerClan) pays 400 to each. No-op until the war has ended
// (endedAt set). Safe to call more than once — the per-clan receipt makes it
// exactly-once. Best-effort by convention: callers should not fail their
// response on a rejection here (the war settle is already persisted).
export async function awardWarEndClanXp(war: ClanWar | null | undefined): Promise<void> {
    if (!war || !war.endedAt || !Array.isArray(war.clans)) return;
    // The loser can now pick Avenge the Clan against the winner (never throws).
    await recordClanWarLoss(war);
    if(war.campaign){const {reconcileClanWarCampaign}=await import('./_campaign-reconcile.js');await reconcileClanWarCampaign(war.id);return;}
    const winner = war.winnerClan;
    for (const clanName of war.clans) {
        if (!clanName || !String(clanName).trim()) continue;
        const amount = winner ? (clanName === winner ? WAR_WIN_CLAN_XP : WAR_LOSS_CLAN_XP) : WAR_LOSS_CLAN_XP;
        await creditWarClanXp(clanName, war.id, amount);
    }
}

type PvpWarXpReceipt = { fingerprint: string; settledAt: number };
const PVP_WAR_XP_RECEIPT_LIMIT = 2_048;
const PVP_WAR_XP_RETENTION_MS = 60 * 24 * 60 * 60 * 1_000;

function pvpWarXpReceipts(record: Record<string, unknown>): Record<string, PvpWarXpReceipt> {
    const raw = record.pvpWarXpReceipts;
    if (raw === undefined) return {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('pvp-clan-war-xp-ledger-invalid');
    const out: Record<string, PvpWarXpReceipt> = {};
    for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
        if (!/^[a-f0-9]{64}$/.test(id) || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
            throw new Error('pvp-clan-war-xp-ledger-invalid');
        }
        const receipt = entry as Partial<PvpWarXpReceipt>;
        if (typeof receipt.fingerprint !== 'string'
            || !Number.isSafeInteger(receipt.settledAt)
            || Number(receipt.settledAt) <= 0) throw new Error('pvp-clan-war-xp-ledger-invalid');
        out[id] = receipt as PvpWarXpReceipt;
    }
    return out;
}

/** PvP variant: clan XP and its battle proof land in one exact clan-row CAS. */
export async function awardPvpWarEndClanXp(
    war: ClanWar | null | undefined,
    battleId: string,
    eventAt: number,
): Promise<void> {
    if (!war || !war.endedAt || !Array.isArray(war.clans)) return;
    if (!battleId || !Number.isSafeInteger(eventAt) || eventAt <= 0) {
        throw new Error('pvp-clan-war-xp-input-invalid');
    }
    const receiptId = createHash('sha256').update(battleId).digest('hex');
    await recordClanWarLoss(war);
    if(war.campaign&&['service','withdrawal'].includes(war.campaign.closeReason??''))return;
    for (const clanName of war.clans) {
        const slug = clanBareSlug(clanName);
        if (!slug) throw new Error('pvp-clan-war-xp-clan-invalid');
        const clanKey = clanRecordKey(clanName);
        const amount = war.winnerClan === clanName ? WAR_WIN_CLAN_XP : WAR_LOSS_CLAN_XP;
        const fingerprint = `${war.id}:${slug}:${amount}`;
        await withKvLock(clanKey, async () => {
            for (let attempt = 0; attempt < 12; attempt += 1) {
                const current = await kv.get<Record<string, unknown>>(clanKey);
                if (!current) {
                    if (war.campaign) return; // A dissolved clan has no remaining growth record.
                    throw new Error(`pvp-clan-war-xp-row-missing:${slug}`);
                }
                // A Cinderhold clan earns no XP (owner ruling 2026-11-10); its rival's credit is unchanged.
                if (isNpcClanRecord(current)) return;
                const receipts = pvpWarXpReceipts(current);
                const prior = receipts[receiptId];
                if (prior) {
                    if (prior.fingerprint !== fingerprint) throw new Error('pvp-clan-war-xp-fingerprint-conflict');
                    return;
                }
                const retained = Object.fromEntries(Object.entries(receipts).filter(([, receipt]) => (
                    receipt.settledAt >= eventAt - PVP_WAR_XP_RETENTION_MS
                )));
                if (Object.keys(retained).length >= PVP_WAR_XP_RECEIPT_LIMIT) {
                    throw new Error('pvp-clan-war-xp-ledger-full');
                }
                const memberCount = Array.isArray(current.members) ? current.members.length : 0;
                const warRoom = war.campaign ? clanWarRoomXpBonus(clanRecordBuildingLevel(current, 'warRoom', Date.now())) : 0;
                const leveled = addClanXpServer(
                    Number(current.xp ?? 0) || 0,
                    Number(current.level ?? 1) || 1,
                    scaledClanXp(Math.floor(amount*(1+warRoom)), memberCount),
                    current.hallTier,
                );
                const candidate = {
                    ...current,
                    xp: leveled.xp,
                    level: leveled.level,
                    hallTier: leveled.hallTier,
                    pvpWarXpReceipts: {
                        ...retained,
                        [receiptId]: { fingerprint, settledAt: eventAt },
                    },
                };
                try {
                    if (await kv.compareSet(clanKey, current, candidate)) return;
                } catch (error) {
                    const recovered = await kv.get<unknown>(clanKey).catch(() => null);
                    if (isDeepStrictEqual(recovered, candidate)) return;
                    throw error;
                }
            }
            throw new Error('pvp-clan-war-xp-contended');
        }, { failClosed: true });
    }
}
