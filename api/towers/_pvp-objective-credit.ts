import { kv } from '../_storage.js';
import { readKvProjection } from '../_storage-projection.js';
import { clanBareSlug, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { creditClanObjective, type ClanObjectiveCredit } from '../clan/_objective-credit.js';
import { loadClanObjectiveRun } from '../clan/_objective-store.js';
import { PVP_FIGHTS_PER_OPPONENT_PER_DAY } from '../../shared/clan-objectives.js';
import type { StoredTowerPvpMatch } from './_pvp-session.js';

/*
 * Clan objective credits for a settled Tower team PvP match (public Team
 * Arena, ranked 2v2, clan-war 2v2, tournament). docs/clan-objectives-plan.md.
 *
 * The 1v1 claim (api/pvp/claim-rewards.ts) credits pvpWin / pvpLoss, with the
 * opponent's clan for Avenge the Clan and at most 3 fights per opponent per
 * UTC day, and nothing when the opponent is a clanmate. A team match credits the same way, for EVERY roster member (the
 * roster is the match's human fighters), read from the stored terminal match
 * and never from a client.
 *
 * Every settle call credits the whole roster; the event id is the match, so a
 * player is credited once per match however many clients settle it, and a
 * member who never calls settle still counts once a teammate or opponent does.
 * It never throws.
 */

/** Whether a terminal match was really fought and has a winner: a draw or a match with no completed round credits nothing. */
export function towerPvpMatchCredits(match: StoredTowerPvpMatch): boolean {
    if (match.status !== 'done') return false;
    if (match.winner !== 'amber' && match.winner !== 'violet') return false;
    const completedRounds = Math.max(0, Math.floor(Number(match.combat?.round) || 0) - 1);
    return completedRounds >= 1;
}

/** The per-day limit key for one group of opponents (unordered), kept apart from the 1v1 keys. */
export function towerPvpOpponentKey(opponents: readonly string[]): string {
    return `pvp:${[...opponents].map((slug) => safeName(slug)).sort().join('+')}`;
}

export async function creditTowerPvpObjectives(
    match: StoredTowerPvpMatch,
    now: number = Date.now(),
): Promise<Record<string, ClanObjectiveCredit | null>> {
    const out: Record<string, ClanObjectiveCredit | null> = {};
    try {
        if (!towerPvpMatchCredits(match)) return out;
        const roster = match.roster.filter((member) => safeName(member.slug));
        const rows = await readKvProjection(kv, roster.map((member) => `save:${safeName(member.slug)}`), { clan: ['character', 'clan'] });
        const clanOf = new Map(roster.map((member, index) => [member.slug, String(rows[index]?.clan ?? '').trim()]));
        for (const member of roster) {
            const clan = clanOf.get(member.slug) ?? '';
            if (!clan) { out[member.slug] = null; continue; }
            const opponents = roster.filter((other) => other.teamId !== member.teamId);
            const opponentClans = opponents.map((other) => clanOf.get(other.slug) ?? '').filter(Boolean);
            // A clanmate on the other team: the match fills no bar for this member.
            if (opponentClans.some((name) => clanBareSlug(name) === clanBareSlug(clan))) { out[member.slug] = null; continue; }
            // Avenge the Clan: if any opponent is in the rival clan, pass that clan.
            const run = await loadClanObjectiveRun(clan, { now }).catch(() => null);
            const rival = run?.rival ? clanBareSlug(run.rival) : '';
            const opponentClan = opponentClans.find((name) => rival && clanBareSlug(name) === rival) ?? opponentClans[0] ?? '';
            out[member.slug] = await creditClanObjective({
                player: member.slug,
                clan,
                activity: member.teamId === match.winner ? 'pvpWin' : 'pvpLoss',
                eventId: `tower-pvp:${match.matchId}`,
                dailyLimit: { key: towerPvpOpponentKey(opponents.map((other) => other.slug)), max: PVP_FIGHTS_PER_OPPONENT_PER_DAY },
                opponentClan,
                now,
            });
        }
    } catch (error) {
        console.error('[towers/pvp-objective-credit]', safeLogValue(String(error)));
    }
    return out;
}
