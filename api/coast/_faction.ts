/*
 * Coast factions on the server: standing as the player has it, invitations,
 * and the pledge (docs/coast-of-exiles-plan.md, sections 5.2 and 5.3).
 *
 * Standing is earned plus credited (shared/coast-factions.ts). Reaching Proven
 * with a faction is its invitation. A pledge is made at that faction's broker,
 * changes at most once every 7 days, and never while the player's clan has a
 * coast land contest posted or running ("between contests").
 */
import { kv } from '../_storage.js';
import { clanBareSlug } from '../_utils.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { parseQuestLines } from '../quests/_record.js';
import { COAST_SECTOR_MAX, COAST_SECTOR_MIN } from '../../shared/world-maps.js';
import {
    COAST_FACTIONS, COAST_FACTION_NAMES, COAST_REPLEDGE_WAIT_MS, COAST_STANDING_RANKS,
    cleanCoastPledge, coastStandingRank, coastStandingTotals, isCoastFaction,
    type CoastFaction, type CoastPledge,
} from '../../shared/coast-factions.js';
import { coastContestPhase, isContestableCoastSector, readCoastContest } from './_land.js';

/** The rank that brings a faction's invitation (plan 5.3). */
export const COAST_INVITATION_RANK = 'proven';
const INVITATION_MIN = COAST_STANDING_RANKS.find((rank) => rank.id === COAST_INVITATION_RANK)!.min;

type Save = { character?: Record<string, unknown>; questLines?: unknown } | null | undefined;

export function coastFactionTotals(save: Save): Record<CoastFaction, number> {
    const character = save?.character ?? {};
    const done = parseQuestLines(save?.questLines).done;
    return coastStandingTotals({ coastStanding: character.coastStanding, questStandings: character.questStandings, finishedQuests: Object.keys(done) });
}

export type CoastFactionView = {
    factions: Array<{ id: CoastFaction; name: string; standing: number; rank: string; rankName: string; next: { name: string; at: number } | null; invited: boolean }>;
    pledge: CoastPledge | null;
    /** When the pledge may next change; 0 when it may change now. */
    repledgeAt: number;
};

export function coastFactionView(save: Save): CoastFactionView {
    const totals = coastFactionTotals(save);
    const pledge = cleanCoastPledge(save?.character?.coastPledge);
    return {
        factions: COAST_FACTIONS.map((id) => {
            const standing = totals[id];
            const rank = coastStandingRank(standing);
            const next = COAST_STANDING_RANKS.find((entry) => entry.min > standing);
            return {
                id, name: COAST_FACTION_NAMES[id], standing, rank: rank.id, rankName: rank.name,
                next: next ? { name: next.name, at: next.min } : null, invited: standing >= INVITATION_MIN,
            };
        }),
        pledge,
        repledgeAt: pledge ? pledge.at + COAST_REPLEDGE_WAIT_MS : 0,
    };
}

/** True while the clan has a coast land contest posted or running, as attacker or holder. */
export async function clanInCoastContest(clan: unknown, now: number): Promise<boolean> {
    const slug = clanBareSlug(String(clan ?? ''));
    if (!slug) return false;
    for (let sector = COAST_SECTOR_MIN; sector <= COAST_SECTOR_MAX; sector++) {
        if (!isContestableCoastSector(sector)) continue;
        const contest = await readCoastContest(sector);
        if (!contest || coastContestPhase(contest, now) === 'closed') continue;
        if (contest.clanSlug === slug || contest.defender?.clanSlug === slug) return true;
    }
    return false;
}

export type CoastPledgeRefusal = { ok: false; status: number; code: string; error: string };
export type CoastPledgeResult = {
    ok: true; changed: boolean; pledge: CoastPledge; view: CoastFactionView;
    character: Record<string, unknown>; _saveVersion: number;
} | CoastPledgeRefusal;
const refuse = (status: number, code: string, error: string): CoastPledgeRefusal => ({ ok: false, status, code, error });

/** The pure rule: may this save pledge to `faction` at `now`? */
export function coastPledgeCheck(save: Save, faction: unknown, now: number): { ok: true; faction: CoastFaction; same: boolean } | CoastPledgeRefusal {
    if (!isCoastFaction(faction)) return refuse(400, 'invalid-faction', 'That faction is not known.');
    const view = coastFactionView(save);
    if (view.pledge?.faction === faction) return { ok: true, faction, same: true };
    const entry = view.factions.find((f) => f.id === faction)!;
    if (!entry.invited) {
        return refuse(403, 'not-invited', `${entry.name} has not invited you yet. Reach Proven standing (${INVITATION_MIN}) with them first.`);
    }
    if (view.pledge && now < view.repledgeAt) {
        return refuse(409, 'repledge-wait', 'You pledged less than 7 days ago. You can change your pledge once a week.');
    }
    return { ok: true, faction, same: false };
}

/** Pledge the player to a faction. Standing is kept with every faction. */
export async function pledgeCoastFaction(slug: string, faction: unknown, now = Date.now()): Promise<CoastPledgeResult> {
    // The contest rule reads shared rows, so it is checked before the save lock.
    const clan = (await kv.get<Save>(`save:${slug}`))?.character?.clan;
    if (await clanInCoastContest(clan, now)) {
        return refuse(409, 'contest-running', 'Your clan has a coast land contest posted or running. Pledges change between contests.');
    }
    let refusal: CoastPledgeRefusal | null = null;
    const saved = await mutatePlayerSave(slug, ({ record, character }) => {
        const check = coastPledgeCheck({ character, questLines: record.questLines }, faction, now);
        if (!check.ok) { refusal = check; return check; }
        if (check.same) return { ok: true as const, character, write: false, value: { changed: false, pledge: cleanCoastPledge(character.coastPledge)! } };
        const pledge: CoastPledge = { faction: check.faction, at: now };
        return { ok: true as const, character: { ...character, coastPledge: pledge }, value: { changed: true, pledge } };
    });
    if (refusal) return refusal;
    if (!saved.ok) return refuse(saved.status, saved.code ?? 'pledge-failed', saved.error);
    return {
        ok: true, ...saved.value, character: saved.character, _saveVersion: saved._saveVersion,
        view: coastFactionView({ character: saved.character, questLines: saved.record.questLines }),
    };
}
