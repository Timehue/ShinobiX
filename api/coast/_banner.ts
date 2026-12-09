/*
 * A clan's coast banner and the check every faction action makes
 * (docs/coast-of-exiles-plan.md, sections 5.3, 7 and 8).
 *
 * The clan record holds `coastBanner: faction | null`. It is server-owned: the
 * clan save validator keeps the stored value, so only this file writes it.
 * The founder or a leader sets it. It cannot change while the clan has a coast
 * land contest posted or running (the deck: change it "after every active
 * faction contest the clan is in has ended").
 *
 * A faction action needs all three: the player pledged to that faction, the
 * player's clan flying that faction's banner, and the clan Hall at Fortified
 * Dojo tier or higher.
 */
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanRecordKey, safeName } from '../_utils.js';
import { clanLeadershipRole } from '../clan/_leadership.js';
import { HALL_TIER_NAMES, storedHallTier } from '../../shared/clan-hall-tier.js';
import { COAST_FACTION_NAMES, cleanCoastPledge, coastFactionBareName, isCoastFaction, type CoastFaction } from '../../shared/coast-factions.js';
import { clanInCoastContest } from './_faction.js';

/** Fortified Dojo (shared/clan-hall-tier.ts index 1). */
export const COAST_ACTION_HALL_TIER = 1;

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });
type ClanRecord = Record<string, unknown>;

export function cleanCoastBanner(raw: unknown): CoastFaction | null {
    return isCoastFaction(raw) ? raw : null;
}

export type CoastBannerView = {
    clan: string;
    banner: CoastFaction | null;
    bannerName: string | null;
    hallTier: number;
    hallName: string;
    dojo: boolean;
    /** The caller may set the banner (founder or leader). */
    canSet: boolean;
};

function bannerView(clanName: string, record: ClanRecord, playerName: string): CoastBannerView {
    const banner = cleanCoastBanner(record.coastBanner);
    const hallTier = storedHallTier(record);
    const role = clanLeadershipRole(record, playerName);
    return {
        clan: String(record.name ?? clanName), banner, bannerName: banner ? COAST_FACTION_NAMES[banner] : null,
        hallTier, hallName: HALL_TIER_NAMES[hallTier] ?? HALL_TIER_NAMES[0], dojo: hallTier >= COAST_ACTION_HALL_TIER,
        canSet: role === 'founder' || role === 'leader',
    };
}

async function clanOf(slug: string): Promise<{ name: string; record: ClanRecord } | null> {
    const name = String((await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`))?.character?.clan ?? '').trim();
    if (!name) return null;
    const record = await kv.get<ClanRecord>(clanRecordKey(name));
    return record ? { name, record } : null;
}

/** The caller's clan banner, or null without a clan. */
export async function readCoastBanner(slug: string): Promise<CoastBannerView | null> {
    const clan = await clanOf(slug);
    return clan ? bannerView(clan.name, clan.record, slug) : null;
}

/** Set (or take down, with null) the clan's coast banner. */
export async function setCoastBanner(input: { playerName: string; faction: unknown; now?: number }): Promise<{ ok: true; changed: boolean; banner: CoastBannerView } | Refusal> {
    const player = safeName(input.playerName);
    const now = input.now ?? Date.now();
    const faction = input.faction === null || input.faction === '' ? null : input.faction;
    if (faction !== null && !isCoastFaction(faction)) return refuse(400, 'invalid-faction', 'That faction is not known.');
    const clan = await clanOf(player);
    if (!clan) return refuse(403, 'no-clan', 'You are not in a clan.');
    const role = clanLeadershipRole(clan.record, player);
    if (role !== 'founder' && role !== 'leader') return refuse(403, 'not-leader', "Only the clan's founder or a leader can set its banner.");
    if (cleanCoastBanner(clan.record.coastBanner) === faction) return { ok: true, changed: false, banner: bannerView(clan.name, clan.record, player) };
    // The contest rule reads shared rows, so it is checked before the clan lock.
    if (await clanInCoastContest(clan.name, now)) {
        return refuse(409, 'contest-running', 'Your clan has a coast land contest posted or running. The banner changes between contests.');
    }
    const key = clanRecordKey(clan.name);
    return withKvLock(key, async () => {
        const current = await kv.get<ClanRecord>(key);
        if (!current) return refuse(404, 'no-clan', 'Your clan could not be read.');
        const again = clanLeadershipRole(current, player);
        if (again !== 'founder' && again !== 'leader') return refuse(403, 'not-leader', "Only the clan's founder or a leader can set its banner.");
        const next = { ...current, coastBanner: faction, coastBannerAt: now };
        if (!(await kv.compareSet(key, current, next))) throw new Error('coast-banner-conflict');
        return { ok: true as const, changed: true, banner: bannerView(clan.name, next, player) };
    }, { failClosed: true });
}

/**
 * May this player use `faction`'s action now? Pledged to it, their clan flies
 * its banner, and the clan Hall is a Fortified Dojo or better.
 */
export async function coastFactionActionCheck(slug: string, faction: CoastFaction): Promise<{ ok: true; clan: string } | Refusal> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    if (cleanCoastPledge(save?.character?.coastPledge)?.faction !== faction) {
        return refuse(403, 'not-pledged', `Only players pledged to ${COAST_FACTION_NAMES[faction]} can do that.`);
    }
    const clan = await clanOf(slug);
    if (!clan) return refuse(403, 'no-clan', 'Faction actions need a clan that flies the faction banner.');
    if (cleanCoastBanner(clan.record.coastBanner) !== faction) {
        return refuse(403, 'banner-mismatch', `Your clan does not fly the ${coastFactionBareName(faction)} banner.`);
    }
    if (storedHallTier(clan.record) < COAST_ACTION_HALL_TIER) {
        return refuse(403, 'hall-tier', `Faction actions need the clan Hall at ${HALL_TIER_NAMES[COAST_ACTION_HALL_TIER]} or higher.`);
    }
    return { ok: true, clan: clan.name };
}
