import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { readKvProjection } from '../_storage-projection.js';
import { settleExpiredTerritoryBreach, type TerritoryLifecycleRow } from '../_territory-lifecycle.js';

/*
 * The clan that last beat this one (Avenge the Clan, docs/clan-objectives-plan.md).
 *
 *   clan-rival:<clanSlug> → { clan, at, reason }
 *
 * One small row per clan, written when the clan loses a clan war, loses a
 * sector to a raid, or loses one to a village sector war, so the objective board reads one key instead of scanning
 * every war row. The newest loss wins; the row expires when the 30-day window
 * that unlocks the objective closes.
 */

export const RIVAL_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const clanRivalKey = (clan: string) => `clan-rival:${clanBareSlug(clan)}`;
/** `coastSector`: the coast sector the rival took, when the loss was coast land (the rematch is held there). */
export type ClanRivalRow = { clan: string; at: number; reason: 'war' | 'land'; coastSector?: number };

function cleanRivalRow(value: unknown): ClanRivalRow | null {
    const row = value as ClanRivalRow | null;
    if (!row || typeof row !== 'object' || typeof row.clan !== 'string' || !row.clan.trim()) return null;
    const at = Number(row.at);
    if (!Number.isFinite(at) || at <= 0) return null;
    const reason = row.reason === 'land' ? 'land' : 'war';
    const coastSector = reason === 'land' && Number.isInteger(row.coastSector) ? row.coastSector : undefined;
    return { clan: row.clan, at, reason, ...(coastSector ? { coastSector } : {}) };
}

/** Record that `winner` beat `loser` at `at`. Never throws: it must never fail the war or raid it rides on. */
export async function recordClanBeatenBy(loser: string, winner: string, at: number, reason: ClanRivalRow['reason'], now = Date.now(), coastSector?: number): Promise<boolean> {
    const loserSlug = clanBareSlug(String(loser ?? ''));
    const winnerName = String(winner ?? '').trim().slice(0, 64);
    if (!loserSlug || !winnerName || clanBareSlug(winnerName) === loserSlug || !Number.isFinite(at) || at <= 0) return false;
    const ttl = Math.ceil((at + RIVAL_WINDOW_MS - now) / 1000);
    if (ttl <= 0) return false;
    const key = clanRivalKey(loserSlug);
    try {
        return await withKvLock(key, async () => {
            const current = cleanRivalRow(await kv.get(key));
            // Only a newer loss replaces the row, so a repeated hook is a no-op.
            if (current && current.at >= at) return false;
            await kv.set(key, { clan: winnerName, at, reason, ...(reason === 'land' && Number.isInteger(coastSector) ? { coastSector } : {}) }, { ex: ttl });
            return true;
        }, { failClosed: true });
    } catch (error) {
        console.warn('[clan-rival] record failed', safeLogValue(String(error)));
        return false;
    }
}

/** The clan that most recently beat this one, within the window, or null. */
export async function readClanRival(clan: string, now: number): Promise<string | null> {
    return (await readClanRivalRow(clan, now))?.clan ?? null;
}

/** The whole rival row, within the window, or null. */
export async function readClanRivalRow(clan: string, now: number): Promise<ClanRivalRow | null> {
    const slug = clanBareSlug(String(clan ?? ''));
    if (!slug) return null;
    const row = cleanRivalRow(await kv.get(clanRivalKey(slug)));
    if (!row || row.at > now + 60_000 || now - row.at > RIVAL_WINDOW_MS) return null;
    return row;
}

type EndedWar = { endedAt?: number; winnerClan?: string; clans?: unknown };

/** A finished clan war: every losing side records the winner. A draw records nothing. */
export async function recordClanWarLoss(war: EndedWar | null | undefined, now = Date.now()): Promise<void> {
    if (!war?.endedAt || !war.winnerClan || !Array.isArray(war.clans)) return;
    const winner = war.winnerClan;
    for (const clan of war.clans) {
        if (typeof clan === 'string' && clanBareSlug(clan) !== clanBareSlug(winner)) {
            await recordClanBeatenBy(clan, winner, war.endedAt, 'war', now);
        }
    }
}

/**
 * A village sector war captured a sector a clan held, which strips the clan's
 * claim. No clan declared that war, so the rival is the clan with the most
 * fighters among the capture's attacker-side contributors (ties go to the
 * clan whose fighter appears first). NPC villagers and the losing clan's own
 * members never count. Never throws.
 */
export async function recordSectorCaptureLoss(heldBy: string, contributors: readonly string[], at: number, now = Date.now()): Promise<void> {
    try {
        const owner = String(heldBy ?? '').trim();
        const names = [...new Set(contributors.map((name) => safeName(String(name ?? ''))).filter(Boolean))].slice(0, 200);
        if (!owner || names.length === 0) return;
        const rows = await readKvProjection(kv, names.map((name) => `save:${name}`), { clan: ['character', 'clan'] });
        const counts = new Map<string, { clan: string; count: number; first: number }>();
        rows.forEach((row, index) => {
            const clan = String(row?.clan ?? '').trim();
            const slug = clanBareSlug(clan);
            if (!slug || slug === clanBareSlug(owner)) return;
            const entry = counts.get(slug) ?? { clan, count: 0, first: index };
            entry.count += 1;
            counts.set(slug, entry);
        });
        const top = [...counts.values()].sort((a, b) => b.count - a.count || a.first - b.first)[0];
        if (top) await recordClanBeatenBy(owner, top.clan, Math.min(at, now), 'land', now);
    } catch (error) {
        console.warn('[clan-rival] sector capture loss not recorded', safeLogValue(String(error)));
    }
}

type RaidReceipt = { playerName?: unknown; hpAfter?: unknown };

/**
 * A sector whose breach deadline passed at 0 HP is lost. `before` is the row as
 * stored before that release; the breaching raider is the last damage receipt
 * that took it to 0, and their clan is the one that beat the owner.
 */
export async function recordTerritoryBreachLoss(before: TerritoryLifecycleRow | null | undefined, now = Date.now()): Promise<void> {
    try {
        const owner = String(before?.ownerClan ?? '').trim();
        if (!before || !owner) return;
        if (settleExpiredTerritoryBreach(before, now).outcome !== 'released') return;
        const receipts = Array.isArray((before as { serverRaidDamageReceipts?: unknown }).serverRaidDamageReceipts)
            ? (before as { serverRaidDamageReceipts: RaidReceipt[] }).serverRaidDamageReceipts : [];
        const breaker = [...receipts].reverse().find((r) => r && Number(r.hpAfter) <= 0 && typeof r.playerName === 'string');
        const raider = safeName(String(breaker?.playerName ?? ''));
        if (!raider) return;
        const [row] = await readKvProjection(kv, [`save:${raider}`], { clan: ['character', 'clan'] });
        const raiderClan = String(row?.clan ?? '').trim();
        if (!raiderClan) return;
        // The loss is dated at the breach deadline, so every release path records the same row.
        const at = Number(before.breachEndsAt) || Number(before.breachedAt) || now;
        await recordClanBeatenBy(owner, raiderClan, Math.min(at, now), 'land', now);
    } catch (error) {
        console.warn('[clan-rival] territory loss not recorded', safeLogValue(String(error)));
    }
}
