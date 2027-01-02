// Clan war storage layer. KV-backed, one record per pair of warring
// clans keyed by sorted-pair ID so the same two clans always resolve
// to the same key regardless of who attacked first. Mirrors the
// village-war pattern in api/world-state.ts but scoped to clans.
//
// The challenge queue lives inside the war record. Capped at a few
// dozen pending + a couple hundred history entries so the blob
// stays well under KV size limits. Each challenge is one of five
// modes (1v1 PvP, 2v2 PvP, pet 1v1, pet 2v2, tile cards) and pays
// HP damage on completion based on the tier.

import { kv } from '../../_storage.js';
import { setSafeRecordValue } from '../../_utils.js';
import {
    completeClanWarMatch, closeClanWarCampaign, pruneClanWarQueue, projectClanWarCampaign,
    type ClanWarCampaign, type ClanWarCampaignView,
} from '../../../shared/clan-war-campaign.js';

export type ChallengeMode = 'pvp1v1' | 'pvp2v2' | 'pet1v1' | 'pet2v2' | 'tilecards';

// 'queuing'  — only used for 2v2 modes while the sending clan is still
//              gathering a second challenger. Hidden from the defender.
// 'pending'  — challenge is queue-complete on the sender side and
//              visible to the defender. For 2v2, defenders may have
//              partially queued (acceptedPlayer set, acceptedPlayer2
//              still empty) — status stays 'pending' until 2/2.
// 'accepted' — both sides fully queued; battle is ready.
export type ChallengeStatus = 'queuing' | 'pending' | 'accepted' | 'completed' | 'expired' | 'cancelled';

export type ChallengeResult = 'from-wins' | 'to-wins' | 'draw';

export type ClanChallenge = {
    id: string;
    /** V2 queue admission; its budget and scoring are owned by the campaign. */
    campaignMatchId?: string;
    mode: ChallengeMode;
    fromClan: string;
    // Challenger player name(s). Hidden from the defender's queue UI
    // until they accept — the defender sees only the clan + mode.
    fromPlayer: string;
    fromPlayer2?: string;       // populated for pvp2v2 / pet2v2
    createdAt: number;
    status: ChallengeStatus;
    expiresAt: number;
    acceptedAt?: number;
    acceptedPlayer?: string;
    acceptedPlayer2?: string;
    completedAt?: number;
    result?: ChallengeResult;
    battleId?: string;          // PvP modes get a pvp:<id> session
    /** Exact in-row pre-publication lease for a stable PvP capability. */
    pvpReservedAt?: number;
    /**
     * Server-owned cutover marker. A completed PvP challenge without this
     * marker was finalized by the legacy report route and its side effects
     * must be treated as already handled/backfill-only.
     */
    pvpSettlementVersion?: 1;
    petBattleSeed?: number;     // pet modes use a deterministic seed
    // Retain old reports on read, then clear them when the battle settles.
    tentativeResult?: ChallengeResult;
    tentativeBy?: string;
    tentativeAt?: number;
};

export type ClanWar = {
    id: string;                 // sorted-pair slug
    /** Absent on legacy HP wars. Never reinterpret an existing war as v2. */
    campaign?: ClanWarCampaign;
    clans: [string, string];    // canonical sorted alphabetically
    villages: Record<string, string>; // clan → village at war-declare time
    hp: Record<string, number>; // clan → current HP
    // clan → starting HP pool (CLAN_WAR_HP_MAX + War Room clan-upgrade bonus).
    // Set at war-declare; lets the client render the right denominator when a
    // clan's War Room raised its pool above the base. Optional for old records.
    hpMax?: Record<string, number>;
    startedAt: number;
    updatedAt: number;
    endedAt?: number;
    winnerClan?: string;
    declaredBy: string;         // player name who declared
    pendingChallenges: ClanChallenge[];
    completedChallenges: ClanChallenge[];
    // Server-stamped at war-create so every grant path uses the same
    // canonical ID (mirrors village-war pattern).
    warCrateId?: string;
    mvpByClan?: Record<string, string>;
    /** UTC day the Village Stores daily pass last settled this war's rations,
     *  and its per-clan fed/unfed verdict for that day. Written by
     *  api/_village-stores-daily.ts and read by the Clan Hall Wars tab; typed
     *  here so a future rewrite-style write cannot silently drop them. */
    storesDate?: string;
    storesFed?: Record<string, boolean>;
};

// ── Constants ───────────────────────────────────────────────────────
export const CLAN_WAR_HP_MAX = 1000;
// Damage per challenge type on win. Tier: combat > pet battle > cards.
// 2v2 modes pay double the 1v1 of the same tier: the win is worth two
// shinobi's contribution. (Values unchanged from when 2v2 was modelled as two
// sequential duels; pvp2v2 now resolves as ONE four-player fight instead.)
export const CHALLENGE_DAMAGE: Record<ChallengeMode, number> = {
    pvp1v1: 30,
    pvp2v2: 60,
    pet1v1: 20,
    pet2v2: 40,
    tilecards: 10,
};
export const CHALLENGE_EXPIRY_MS = 60 * 60 * 1000;          // 1h to accept
export const CLAN_WAR_MAX_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
export const CLAN_WAR_REMATCH_COOLDOWN_SEC = 7 * 24 * 60 * 60;
export const MAX_PENDING_CHALLENGES = 30;
export const MAX_COMPLETED_HISTORY = 200;
export { MAX_PENDING_PER_PLAYER } from '../../../shared/clan-challenge-slots.js';
// Damage applied to the defending clan when a *pending* challenge
// expires unaccepted. 'queuing' expiries do not apply this penalty —
// the defender never saw the challenge so they can't be punished for
// ignoring it.
export const EXPIRY_PENALTY_HP = 5;

export const CLAN_WAR_KEY_PREFIX = 'clan-war:';

function normalizeClanKey(clan: string): string {
    return clan.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function clanWarPairId(clanA: string, clanB: string): string {
    return [clanA, clanB]
        .sort((a, b) => a.localeCompare(b))
        .map(normalizeClanKey)
        .join('-vs-');
}

export function clanWarKey(clanA: string, clanB: string): string {
    return `${CLAN_WAR_KEY_PREFIX}${clanWarPairId(clanA, clanB)}`;
}

export function clanWarCooldownKey(clanA: string, clanB: string): string {
    return `clan-war:cooldown:${clanWarPairId(clanA, clanB)}`;
}

/**
 * Is this key a war row? A war id is `<clan>-vs-<clan>` over alphanumeric slugs
 * (clanWarPairId), so a war key never has a second colon. Every other row under
 * the prefix sits one level down: the rematch cooldown (`clan-war:cooldown:`),
 * the 2v2 match index (`clan-war:mpvp:`) and the 2v2 settlement receipt
 * (`clan-war:mpvp-settlement:`). A prefix scan must keep only war rows.
 */
export function isClanWarRowKey(key: string): boolean {
    return key.startsWith(CLAN_WAR_KEY_PREFIX) && !key.slice(CLAN_WAR_KEY_PREFIX.length).includes(':');
}

export async function loadAllClanWars(): Promise<ClanWar[]> {
    try {
        const keys = await kv.keys(`${CLAN_WAR_KEY_PREFIX}*`);
        // The prefix scan also matches the cooldown and 2v2 rows. Reading one of
        // those as a war threw for every caller (the war list, declare's
        // active-war check, the daily clan stores pass).
        const warKeys = keys.filter(isClanWarRowKey);
        if (warKeys.length === 0) return [];
        const values = await kv.mget<ClanWar[]>(...warKeys);
        return values.filter(Boolean) as ClanWar[];
    } catch {
        return [];
    }
}

export async function clanInActiveWar(clanName: string): Promise<boolean> {
    const all = await loadAllClanWars();
    return all.some(w => !w.endedAt && w.clans.includes(clanName));
}

// Pull the actor's clan and role from their save. Used to validate
// that only clan founder / leader / officer can declare or accept;
// any member can send challenges and report results.
export async function loadClanContext(playerName: string): Promise<{
    clan: string;
    role: 'founder' | 'leader' | 'officer' | 'member' | '';
    village: string;
    name: string;
}> {
    try {
        const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
        const char = (save?.character ?? null) as Record<string, unknown> | null;
        if (!char) return { clan: '', role: '', village: '', name: playerName };
        const clan = String(char.clan ?? '');
        const village = String(char.village ?? '');
        const isFounder = char.clanFounder === true;
        if (!clan) return { clan: '', role: '', village, name: String(char.name ?? playerName) };
        // Pull the clan record to inspect roleOverrides for this player.
        const clanSlug = `clan-${clan.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const clanData = await kv.get<{ founderName?: string; roleOverrides?: Record<string, string> }>(`save:${clanSlug}`);
        const founderName = String(clanData?.founderName ?? '').toLowerCase();
        const overrides = (clanData?.roleOverrides ?? {}) as Record<string, string>;
        const ovEntry = Object.entries(overrides).find(([k]) => k.toLowerCase() === playerName.toLowerCase());
        const overrideRole = ovEntry?.[1] ?? '';
        let role: 'founder' | 'leader' | 'officer' | 'member' = 'member';
        if (isFounder || founderName === playerName.toLowerCase()) role = 'founder';
        else if (overrideRole === 'Leader') role = 'leader';
        else if (overrideRole === 'Officer') role = 'officer';
        return { clan, role, village, name: String(char.name ?? playerName) };
    } catch {
        return { clan: '', role: '', village: '', name: playerName };
    }
}

// ─── MVP computation ─────────────────────────────────────────────────
// Per-clan: most wins, tiebreak by most damage contributed. Returns a
// `{clan → playerName}` map. Used both at HP-driven war-end and at
// 14-day auto-finalize so the leaderboard stays consistent.
export function computeMvpByClan(war: ClanWar): Record<string, string> {
    const mvp: Record<string, string> = {};
    if (war.campaign) {
        for (const clan of war.clans) {
            const ranked = Object.values(war.campaign.contributions).filter(entry => entry.clan === clan)
                .sort((a, b) => (b.normalPoints + b.shrinePoints) - (a.normalPoints + a.shrinePoints)
                    || b.wins - a.wins || b.played - a.played || a.name.localeCompare(b.name));
            if (ranked[0]) setSafeRecordValue(mvp, clan, ranked[0].name);
        }
        return mvp;
    }
    for (const clan of war.clans) {
        const tallies = new Map<string, { wins: number; damage: number }>();
        for (const past of war.completedChallenges ?? []) {
            if (past.status !== 'completed' || !past.result || past.result === 'draw') continue;
            const won = (past.result === 'from-wins' && past.fromClan === clan)
                || (past.result === 'to-wins' && past.fromClan !== clan);
            if (!won) continue;
            const winners = past.fromClan === clan
                ? [past.fromPlayer, past.fromPlayer2].filter(Boolean) as string[]
                : [past.acceptedPlayer, past.acceptedPlayer2].filter(Boolean) as string[];
            const dealt = CHALLENGE_DAMAGE[past.mode] ?? 0;
            for (const p of winners) {
                const cur = tallies.get(p) ?? { wins: 0, damage: 0 };
                cur.wins += 1;
                cur.damage += dealt;
                tallies.set(p, cur);
            }
        }
        const top = [...tallies.entries()].sort(([, a], [, b]) => b.wins - a.wins || b.damage - a.damage)[0];
        if (top) setSafeRecordValue(mvp, clan, top[0]);
    }
    return mvp;
}

// Some early declarations have only a clan pair and a start time. Missing
// challenge lists represent no challenges, not a free slot for a new war.
// Preserve the original row for compare-and-set when a deadline closes it.
export function withChallengeLists(war: ClanWar): ClanWar {
    if (war.pendingChallenges != null && war.completedChallenges != null && war.updatedAt != null) return war;
    return {
        ...war,
        pendingChallenges: war.pendingChallenges ?? [],
        completedChallenges: war.completedChallenges ?? [],
        updatedAt: war.updatedAt ?? war.startedAt,
    };
}

// ─── Finalize war end ────────────────────────────────────────────────
// Sets endedAt + winnerClan (if a side is below 0 HP), computes MVP,
// and sweeps any pending/queuing/accepted challenges to history as
// 'cancelled'. Called from both report.ts (HP-driven end) and from
// applyLazyClanWarExpiry (14-day timeout). The caller is responsible
// for kv.set'ing the result and stamping the rematch cooldown key.
export function finalizeClanWarEnd(
    war: ClanWar,
    opts: { endedAt: number; winnerClan?: string; reason: 'hp-zero' | 'timeout' | 'dissolution' }
): ClanWar {
    war = withChallengeLists(war);
    const { endedAt, winnerClan, reason } = opts;
    if (war.campaign && war.campaign.closedAt === undefined) {
        const surrenderingClan = reason === 'dissolution' ? war.clans.find(clan => clan !== winnerClan) : undefined;
        const campaign = closeClanWarCampaign(war.campaign, endedAt,
            reason === 'dissolution' ? endedAt<war.campaign.startsAt?'withdrawal':'dissolution' : 'time', surrenderingClan);
        war = { ...war, campaign, winnerClan: campaign.winnerClan };
    }
    // Sweep any in-flight challenges → cancelled, move to history.
    const sweep = war.pendingChallenges.map(ch => ({
        ...ch,
        status: 'cancelled' as const,
        completedAt: endedAt,
    }));
    const history = [...sweep, ...war.completedChallenges].slice(0, MAX_COMPLETED_HISTORY);
    const finalWar: ClanWar = {
        ...war,
        endedAt,
        winnerClan: war.campaign?war.campaign.winnerClan:winnerClan ?? war.winnerClan,
        pendingChallenges: [],
        completedChallenges: history,
        updatedAt: Math.max(war.updatedAt, endedAt),
    };
    // Use every result still available at close, before cancellations take
    // slots in the bounded log. Campaign MVPs use the closed contributions.
    finalWar.mvpByClan = computeMvpByClan(war);
    void reason; // reserved for future telemetry / reward variants
    return finalWar;
}

// Lazy-expire stale wars + stale challenges on any read or write.
// Idempotent: an already-expired record passes through unchanged.
//
// Returns:
//   • war:                    projected war state
//   • changed:                set when anything moved (caller may persist)
//   • needsCooldownStamp:     a timeout or an unanswered challenge ended the war
export function applyLazyClanWarExpiry(
    war: ClanWar,
    now: number = Date.now()
): { war: ClanWar; changed: boolean; needsCooldownStamp: boolean } {
    war = withChallengeLists(war);
    if (war.campaign) {
        // The campaign service reconciles authoritative terminal battles before
        // closing. A pure read projection must never freeze a partially settled
        // score or apply the legacy unanswered-challenge HP penalty.
        if (war.endedAt) return { war, changed: false, needsCooldownStamp: false };
        const campaign = pruneClanWarQueue(war.campaign, now);
        const changed = JSON.stringify(campaign.queue) !== JSON.stringify(war.campaign.queue)
            || JSON.stringify(campaign.matches) !== JSON.stringify(war.campaign.matches);
        return { war: changed ? { ...war, campaign } : war, changed, needsCooldownStamp: false };
    }
    if (war.endedAt) return { war, changed: false, needsCooldownStamp: false };

    // A late read must agree with checking at each deadline. A queued pair was
    // never shown to the defender. An accepted match still needs a report.
    const timeout = war.startedAt + CLAN_WAR_MAX_DURATION_MS;
    const due = war.pendingChallenges
        .filter(ch => (ch.status === 'pending' || ch.status === 'queuing') && ch.expiresAt < Math.min(now, timeout))
        .sort((a, b) => a.expiresAt - b.expiresAt);
    const hp = { ...war.hp };
    const expired: ClanChallenge[] = [];
    let knockout: number | undefined;
    for (const ch of due) {
        // Apply every penalty at the same instant before deciding the winner.
        if (knockout !== undefined && ch.expiresAt > knockout) break;
        expired.push({ ...ch, status: 'expired', completedAt: ch.expiresAt });
        if (ch.status === 'pending') {
            const defender = war.clans.find(clan => clan !== ch.fromClan);
            if (!defender) continue;
            const remaining = Math.max(0, (hp[defender] ?? 0) - EXPIRY_PENALTY_HP);
            setSafeRecordValue(hp, defender, remaining);
            if (remaining === 0) knockout = ch.expiresAt;
        }
    }

    let next = war;
    if (expired.length) {
        const ids = new Set(expired.map(ch => ch.id));
        next = {
            ...war, hp,
            updatedAt: Math.max(war.updatedAt, expired[expired.length - 1].expiresAt),
            pendingChallenges: war.pendingChallenges.filter(ch => !ids.has(ch.id)),
            completedChallenges: [...expired.reverse(), ...war.completedChallenges],
        };
    }
    if (knockout !== undefined) {
        const winnerClan = war.clans.find(clan => hp[clan] > 0);
        next = finalizeClanWarEnd(next, { endedAt: knockout, winnerClan, reason: 'hp-zero' });
    } else if (now > timeout) {
        next = finalizeClanWarEnd(next, { endedAt: timeout, reason: 'timeout' });
    } else if (expired.length) {
        next.completedChallenges = next.completedChallenges.slice(0, MAX_COMPLETED_HISTORY);
    }
    // Tentative reports still require the report handler's participant checks.
    return { war: next, changed: next !== war, needsCooldownStamp: !!next.endedAt };
}

/** Call under the war lock. Only an actual ending needs a separate write.
 * The caller distributes clan XP after releasing the lock. */
export async function settleElapsedClanWar(rowKey: string, current: ClanWar, now = Date.now()) {
    const { war, needsCooldownStamp } = applyLazyClanWarExpiry(current, now);
    if (!needsCooldownStamp || !war.endedAt) return { war, closed: undefined };
    const cooldownKey = clanWarCooldownKey(...current.clans);
    const cooldown = await kv.get<number>(cooldownKey);
    const remaining = Math.ceil((war.endedAt + CLAN_WAR_REMATCH_COOLDOWN_SEC * 1000 - now) / 1000);
    if (!kv.compareSetMany || !await kv.compareSetMany([
        { op: 'cas', key: rowKey, expected: current, value: war },
        ...(remaining > 0 && Number(cooldown ?? 0) < war.endedAt
            ? [{ op: 'cas' as const, key: cooldownKey, expected: cooldown, value: war.endedAt, ex: remaining }] : []),
    ])) throw new Error('Clan war closure changed. Retry the same action.');
    return { war, closed: war };
}

/** Reconstruct the original warJustEnded flag for a settlement retry.
 * Shrine matches never award campaign end credit. In an HP war a final
 * sweep puts cancelled challenges ahead of the last hit in history. */
export function challengeEndedClanWar(war: ClanWar, challenge: ClanChallenge): boolean {
    if (war.campaign || !war.endedAt || !war.winnerClan || challenge.status !== 'completed'
        || !challenge.result || challenge.result === 'draw' || challenge.completedAt !== war.endedAt) return false;
    const last = war.completedChallenges.find(entry => entry.status !== 'cancelled');
    const loser = war.clans.find(name => name !== war.winnerClan);
    return last?.id === challenge.id && !!loser && war.hp[loser] === 0;
}

// Apply a confirmed result: HP damage based on the challenge's mode
// tier, move the challenge to completed history, check for war end.
// Shared between report.ts (dispute resolution) and tilecards.ts
// (server-driven game outcome). Caller is responsible for kv.set'ing
// the result and stamping the rematch cooldown when warJustEnded.
export function applyFinalResult(war: ClanWar, ch: ClanChallenge, result: ChallengeResult, now: number): { war: ClanWar; completed: ClanChallenge; warJustEnded: boolean } {
    war = withChallengeLists(war);
    if (war.campaign) {
        if (!ch.campaignMatchId) throw new Error('Campaign result requires a server-admitted match.');
        const settled = completeClanWarMatch(war.campaign, ch.campaignMatchId, result, now);
        if (!settled.ok) throw new Error(`Campaign result refused: ${settled.code}`);
        const completed: ClanChallenge = { ...ch, status: 'completed', result, completedAt: now,
            tentativeResult: undefined, tentativeBy: undefined, tentativeAt: undefined };
        const campaign = ch.battleId ? { ...settled.campaign, matches: { ...settled.campaign.matches,
            [ch.campaignMatchId]: { ...settled.campaign.matches[ch.campaignMatchId], battleId: ch.battleId } } } : settled.campaign;
        return { war: { ...war, campaign, updatedAt: Math.max(war.updatedAt, now),
            pendingChallenges: war.pendingChallenges.filter(entry => entry.id !== ch.id),
            completedChallenges: [completed, ...war.completedChallenges.filter(entry => entry.id !== ch.id)].slice(0, MAX_COMPLETED_HISTORY) },
            completed, warJustEnded: false };
    }
    const dmg = CHALLENGE_DAMAGE[ch.mode] ?? 0;
    const winnerClanName = result === 'from-wins' ? ch.fromClan : result === 'to-wins' ? war.clans.find(c => c !== ch.fromClan) : undefined;
    const loserClanName = winnerClanName ? war.clans.find(c => c !== winnerClanName) : undefined;

    const updatedHp = { ...war.hp };
    if (loserClanName && dmg > 0 && result !== 'draw') {
        setSafeRecordValue(updatedHp, loserClanName, Math.max(0, (war.hp[loserClanName] ?? 0) - dmg));
    }

    const completed: ClanChallenge = {
        ...ch,
        status: 'completed',
        result,
        completedAt: now,
        // Clear tentative fields once finalized.
        tentativeResult: undefined,
        tentativeBy: undefined,
        tentativeAt: undefined,
    };
    let next: ClanWar = {
        ...war,
        hp: updatedHp,
        pendingChallenges: war.pendingChallenges.filter(c => c.id !== ch.id),
        completedChallenges: [completed, ...war.completedChallenges],
        updatedAt: now,
    };

    let warJustEnded = false;
    let losingClan: string | undefined;
    for (const clan of next.clans) {
        if (updatedHp[clan] <= 0 && !next.endedAt) {
            losingClan = clan;
            warJustEnded = true;
            break;
        }
    }
    if (warJustEnded && losingClan) {
        const wc = next.clans.find(c => c !== losingClan)!;
        next = finalizeClanWarEnd(next, { endedAt: now, winnerClan: wc, reason: 'hp-zero' });
    } else {
        next.completedChallenges = next.completedChallenges.slice(0, MAX_COMPLETED_HISTORY);
    }
    return { war: next, completed, warJustEnded };
}

// ─── Anonymity redaction ─────────────────────────────────────────────
// Returns a war record with challenger names redacted for any caller
// who is NOT a member of the sending clan. Defenders only see clan +
// mode for pending/queuing challenges — the names appear once status
// flips to 'accepted' (battle is committed and anonymity ends).
export function redactClanWarForViewer(war: ClanWar, viewerClan: string, viewerName = '', now = Date.now(), scoutLevel = 0): ClanWar & { campaignView?: ClanWarCampaignView } {
    war = withChallengeLists(war);
    const redactedPending = war.pendingChallenges.map(ch => {
        if (ch.status !== 'pending' && ch.status !== 'queuing') return ch;
        // Caller is on the sending side → see everything.
        if (viewerClan && ch.fromClan === viewerClan) return ch;
        // Otherwise drop fromPlayer/fromPlayer2 from the wire response.
        return { ...ch, fromPlayer: '', fromPlayer2: undefined };
    });
    return { ...war, pendingChallenges: redactedPending,
        ...(war.campaign ? { campaign: undefined, campaignView: projectClanWarCampaign(war.campaign, viewerClan, viewerName, now, scoutLevel) } : {}) };
}
