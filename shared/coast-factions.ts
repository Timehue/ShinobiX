/*
 * The five Coast of Exiles factions: standing, ranks and the pledge.
 * Plan: docs/coast-of-exiles-plan.md, sections 5.2 to 5.4.
 *
 * `character.coastStanding` and `character.coastPledge` are server-owned
 * (`server-mirror-char` in api/save/_state-ownership.ts). A generic save
 * cannot write either one; the stored copy always wins.
 *
 * Standing a player has is made of two parts:
 *   - earned: what the server stored in `coastStanding` (faction jobs,
 *     Rounds, expeditions);
 *   - credited: the one-time credit for choices and quests the player
 *     already made (5.4 and section 6). It is worked out from the
 *     server-owned `questStandings` and `questLines.done` every time it is
 *     read, never stored. So a quest finished before or after this ships
 *     counts exactly once, and nothing has to run at a "first read" moment.
 *
 * Pure: no KV, auth or locks. Safe to import on the client for display.
 */

export const COAST_FACTIONS = ['banner', 'sovereigns', 'wild', 'nameless', 'veil'] as const;
export type CoastFaction = typeof COAST_FACTIONS[number];

/** Art loans only. Each leader has their own name, post and dialogue on the Coast. */
export const COAST_LEADER_COSTUMES: Readonly<Record<CoastFaction, string>> = {
    banner: 'renji', sovereigns: 'riven', wild: 'roy', nameless: 'reika', veil: 'virath',
};

export const COAST_FACTION_NAMES: Readonly<Record<CoastFaction, string>> = {
    banner: 'Broken Banner',
    sovereigns: 'Iron Sovereigns',
    wild: 'Wild Ascendants',
    nameless: 'The Nameless',
    veil: 'Black Veil',
};
/** A faction's name to follow "the" in a sentence: "The Nameless" already carries its own article. */
export const coastFactionBareName = (faction: CoastFaction) => COAST_FACTION_NAMES[faction].replace(/^The /, '');

/**
 * Each broker's hideout: the coast-world site where the pledge, the shop and
 * the job board open (plan section 7; painted in Wave 2 of
 * docs/coast-world-rebuild-waves-brief.md).
 */
export const COAST_HIDEOUT_SITES: Readonly<Record<CoastFaction, string>> = {
    banner: 'saltstair-hideout-104',
    sovereigns: 'saltstair-hideout-101',
    wild: 'saltstair-hideout-109',
    nameless: 'brackwater-hideout-116',
    veil: 'brackwater-hideout-119',
};

/** The faction whose broker keeps the hideout at `siteId`, or null. */
export function coastFactionAtSite(siteId: unknown): CoastFaction | null {
    return (Object.keys(COAST_HIDEOUT_SITES) as CoastFaction[]).find((faction) => COAST_HIDEOUT_SITES[faction] === siteId) ?? null;
}

export type CoastStanding = Partial<Record<CoastFaction, number>>;
export interface CoastPledge { faction: CoastFaction; at: number }

/** Ranks by standing, lowest first (plan 5.2). Proven earns the invitation. */
export const COAST_STANDING_RANKS = [
    { id: 'known', name: 'Known', min: 0 },
    { id: 'trusted', name: 'Trusted', min: 100 },
    { id: 'proven', name: 'Proven', min: 300 },
    { id: 'sworn', name: 'Sworn', min: 700 },
] as const;
export type CoastStandingRankId = typeof COAST_STANDING_RANKS[number]['id'];

/** A pledge can change once every 7 days (plan 5.3). */
export const COAST_REPLEDGE_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

/** Far above anything the game pays; only guards against a corrupt row. */
const MAX_STANDING = 1_000_000;

export function isCoastFaction(value: unknown): value is CoastFaction {
    return typeof value === 'string' && (COAST_FACTIONS as readonly string[]).includes(value);
}

export function coastStandingRank(standing: number): typeof COAST_STANDING_RANKS[number] {
    const n = Number.isFinite(standing) ? standing : 0;
    let rank: typeof COAST_STANDING_RANKS[number] = COAST_STANDING_RANKS[0];
    for (const entry of COAST_STANDING_RANKS) if (n >= entry.min) rank = entry;
    return rank;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

/** Earned standing as stored. Unknown factions and bad numbers are dropped. */
export function cleanCoastStanding(raw: unknown): CoastStanding {
    const out: CoastStanding = {};
    if (!isObject(raw)) return out;
    for (const faction of COAST_FACTIONS) {
        const n = Number(raw[faction]);
        if (Number.isSafeInteger(n) && n > 0) out[faction] = Math.min(n, MAX_STANDING);
    }
    return out;
}

export function cleanCoastPledge(raw: unknown): CoastPledge | null {
    if (!isObject(raw) || !isCoastFaction(raw.faction)) return null;
    const at = Number(raw.at);
    if (!Number.isSafeInteger(at) || at <= 0) return null;
    return { faction: raw.faction, at };
}

export interface CoastCredit { faction: CoastFaction; amount: number }

/**
 * Existing quest choices that now mean something to a faction (plan 5.4).
 * The `questStandings` strings themselves never change. A test checks that
 * every key here is stamped by some choice in the quest catalogue.
 */
export const COAST_CHOICE_CREDITS: Readonly<Record<string, CoastCredit>> = {
    'tide-tallies-carried': { faction: 'nameless', amount: 25 },
    'uncounted-quay-pass': { faction: 'veil', amount: 25 },
    'uncounted-salt-pass': { faction: 'veil', amount: 25 },
    'tale-packet-opened': { faction: 'veil', amount: 25 },
    'uncounted-watch-order': { faction: 'banner', amount: 25 },
    'uncounted-dispatch-pass': { faction: 'banner', amount: 25 },
    'rime-sentry-warmed': { faction: 'banner', amount: 25 },
    'tale-collar-cut': { faction: 'wild', amount: 25 },
    'tale-runner-witnessed': { faction: 'nameless', amount: 25 },
    'tale-letter-carried': { faction: 'nameless', amount: 25 },
    'uncounted-runner-named': { faction: 'nameless', amount: 25 },
};

/**
 * Finished quests that introduce a faction (plan section 6). A test checks
 * that every key is a quest line in the catalogue.
 */
export const COAST_QUEST_CREDITS: Readonly<Record<string, CoastCredit>> = {
    'boatwright-tools-1': { faction: 'sovereigns', amount: 50 },
    'boatwright-tools-2': { faction: 'sovereigns', amount: 75 },
    'boatwright-tools-3': { faction: 'sovereigns', amount: 100 },
    'untamed-coast-1': { faction: 'wild', amount: 50 },
    'untamed-coast-2': { faction: 'wild', amount: 75 },
    'untamed-coast-3': { faction: 'wild', amount: 100 },
    'uncounted-1': { faction: 'nameless', amount: 50 },
    'uncounted-2': { faction: 'nameless', amount: 75 },
    'uncounted-3': { faction: 'nameless', amount: 100 },
    // The Black Veil's own series (2026-12-08), on the same 50, 75, 100 as the other houses' series.
    'folded-cut-1': { faction: 'veil', amount: 50 },
    'folded-cut-2': { faction: 'veil', amount: 75 },
    'folded-cut-3': { faction: 'veil', amount: 100 },
    'crossing-war-1': { faction: 'banner', amount: 50 },
    'crossing-war-2': { faction: 'banner', amount: 50 },
    'crossing-war-3': { faction: 'banner', amount: 50 },
    'crossing-war-4': { faction: 'banner', amount: 50 },
    'crossing-war-5': { faction: 'banner', amount: 50 },
};

/** The one-time credit for past choices and finished quests. Never stored. */
export function coastCreditedStanding(input: { questStandings?: unknown; finishedQuests?: Iterable<string> }): Record<CoastFaction, number> {
    const out = Object.fromEntries(COAST_FACTIONS.map(faction => [faction, 0])) as Record<CoastFaction, number>;
    const standings = new Set(Array.isArray(input.questStandings) ? input.questStandings.filter((s): s is string => typeof s === 'string') : []);
    for (const key of standings) {
        const credit = Object.hasOwn(COAST_CHOICE_CREDITS, key) ? COAST_CHOICE_CREDITS[key] : undefined;
        if (credit) out[credit.faction] += credit.amount;
    }
    for (const id of new Set(input.finishedQuests ?? [])) {
        const credit = Object.hasOwn(COAST_QUEST_CREDITS, id) ? COAST_QUEST_CREDITS[id] : undefined;
        if (credit) out[credit.faction] += credit.amount;
    }
    return out;
}

/** Standing a player has with each faction: earned plus credited. */
export function coastStandingTotals(input: { coastStanding?: unknown; questStandings?: unknown; finishedQuests?: Iterable<string> }): Record<CoastFaction, number> {
    const earned = cleanCoastStanding(input.coastStanding);
    const credited = coastCreditedStanding(input);
    const out = {} as Record<CoastFaction, number>;
    for (const faction of COAST_FACTIONS) out[faction] = Math.min((earned[faction] ?? 0) + credited[faction], MAX_STANDING);
    return out;
}
