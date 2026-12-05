/*
 * Seal a Tailed Beast (docs/clan-objectives-plan.md, Phase 4).
 *
 * A won sealing binds that week's beast to the clan for four weeks:
 *
 *  - The building boost. Every clan building with at least one level counts one
 *    level higher for each of the beast's tails, up to the cap of 50. It is read
 *    on top of the real levels, never written into them, so upgrade costs and
 *    the Upgrades tab keep the true level.
 *  - The Beast Host. Each week of the four, one top contributor hosts the beast
 *    and wears the Beast Cloak in PvE party fights. The order is fixed at the
 *    sealing from the contributors' ranking, so nobody hosts twice while four or
 *    more contributed, and no cron is needed to pass it on.
 *
 * The clan record keeps `beastSeal` (server-owned). Members carry a mirror,
 * `clanBeastBoost`, for the per-character bonus reads.
 */

export const BEAST_SEAL_MS = 28 * 24 * 60 * 60 * 1000;
export const BEAST_HOST_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const BEAST_HOST_WEEKS = 4;
export const CLAN_BUILDING_MAX_LEVEL = 50;

/** The Beast Cloak, as PvE-only multipliers the tower engine already reads. */
export const BEAST_CLOAK = { pveDamagePct: 30, pveDamageTakenPct: 20 } as const;
/**
 * Display only: the fight screen shows the cloak on a fighter whose sealed
 * character carries this flag. The server sets it when it applies the cloak and
 * strips it from everyone else, and nothing reads it for power.
 */
export const BEAST_CLOAK_WORN_FIELD = 'beastCloakWorn';
/**
 * The fight screen's line for a cloaked fighter. A function, not a template
 * constant, so the startup bundle (which reads this module for the building boost)
 * can drop it.
 */
export function beastCloakLine(): string {
    return `Beast Cloak: deals ${BEAST_CLOAK.pveDamagePct}% more damage and takes ${BEAST_CLOAK.pveDamageTakenPct}% less in this PvE fight.`;
}

export type BeastSeal = {
    tails: number;
    beastId: string;
    from: number;
    until: number;
    /** Host for week i of the seal is hosts[i % hosts.length]. */
    hosts: string[];
};

export type ClanBeastBoost = { tails: number; until: number };

export function cleanBeastSeal(value: unknown): BeastSeal | null {
    const seal = value as Partial<BeastSeal> | null;
    if (!seal || typeof seal !== 'object') return null;
    const tails = Math.floor(Number(seal.tails));
    const from = Number(seal.from), until = Number(seal.until);
    if (!(tails >= 1 && tails <= 9) || !Number.isFinite(from) || !Number.isFinite(until) || typeof seal.beastId !== 'string') return null;
    const hosts = Array.isArray(seal.hosts) ? seal.hosts.filter((h): h is string => typeof h === 'string' && !!h).slice(0, BEAST_HOST_WEEKS) : [];
    return { tails, beastId: seal.beastId, from, until, hosts };
}

/**
 * Seal a beast. A new sealing restarts the four weeks. If a bigger beast is
 * still bound, its tails are kept, so a small sealing never shrinks the boost.
 */
export function sealBeast(existing: unknown, beast: { tails: number; id: string }, rankedSlugs: string[], now: number): BeastSeal {
    const live = cleanBeastSeal(existing);
    const keep = live && live.until > now && live.tails > beast.tails ? live : null;
    return {
        tails: keep?.tails ?? beast.tails,
        beastId: keep?.beastId ?? beast.id,
        from: now,
        until: now + BEAST_SEAL_MS,
        hosts: [...new Set(rankedSlugs.filter(Boolean))].slice(0, BEAST_HOST_WEEKS),
    };
}

/** The boost a member's mirror carries for a seal (or none). */
export function beastBoostOf(seal: unknown, now: number): ClanBeastBoost | null {
    const clean = cleanBeastSeal(seal);
    return clean && clean.until > now ? { tails: clean.tails, until: clean.until } : null;
}

/** The live boost's tails, or 0. */
export function beastBoostTails(boost: unknown, now: number): number {
    const b = boost as Partial<ClanBeastBoost> | null | undefined;
    const tails = Math.floor(Number(b?.tails) || 0);
    return b && Number(b.until) > now && tails >= 1 && tails <= 9 ? tails : 0;
}

/** A building's level with the boost: only buildings already built, never past 50. */
export function boostedBuildingLevel(level: unknown, tails: number): number {
    const base = Math.max(0, Math.floor(Number(level) || 0));
    if (base < 1 || tails < 1) return base;
    return Math.max(base, Math.min(CLAN_BUILDING_MAX_LEVEL, base + tails));
}

/** Every building's level with the boost applied. */
export function boostedBuildingLevels<T extends Record<string, unknown>>(levels: T | null | undefined, boost: unknown, now: number): Record<string, number> {
    const tails = beastBoostTails(boost, now);
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(levels ?? {})) out[key] = boostedBuildingLevel(value, tails);
    return out;
}

/** A member's clan building levels (the `clanUpgradeLevels` mirror) with their beast boost. */
export function memberClanBuildingLevels(character: { clanUpgradeLevels?: unknown; clanBeastBoost?: unknown } | null | undefined, now: number): Record<string, number> {
    const levels = character?.clanUpgradeLevels;
    return boostedBuildingLevels(levels && typeof levels === 'object' && !Array.isArray(levels) ? levels as Record<string, unknown> : {}, character?.clanBeastBoost, now);
}

/** A building's boosted level read straight from a clan record. */
export function clanRecordBuildingLevel(record: { upgrades?: unknown; beastSeal?: unknown } | null | undefined, key: string, now: number): number {
    const upgrades = record?.upgrades && typeof record.upgrades === 'object' ? record.upgrades as Record<string, unknown> : {};
    return boostedBuildingLevel(upgrades[key], beastBoostTails(beastBoostOf(record?.beastSeal, now), now));
}

/** What the clan objective card shows about a live seal. */
export type BeastSealView = { name: string; tails: number; until: number; host: string | null; hostUntil: number | null };

export function beastSealView(seal: unknown, beastName: (id: string) => string | undefined, now: number): BeastSealView | null {
    const clean = cleanBeastSeal(seal);
    if (!clean || clean.until <= now) return null;
    const host = beastHostSlug(clean, now);
    const weekEnd = clean.from + (Math.floor((now - clean.from) / BEAST_HOST_WEEK_MS) + 1) * BEAST_HOST_WEEK_MS;
    return { name: beastName(clean.beastId) ?? 'The sealed beast', tails: clean.tails, until: clean.until,
        host, hostUntil: host ? Math.min(clean.until, weekEnd) : null };
}

/** The week's Beast Host, or null when the seal has lapsed or nobody contributed. */
export function beastHostSlug(seal: unknown, now: number): string | null {
    const clean = cleanBeastSeal(seal);
    if (!clean || clean.until <= now || now < clean.from || clean.hosts.length === 0) return null;
    const week = Math.floor((now - clean.from) / BEAST_HOST_WEEK_MS);
    return clean.hosts[week % clean.hosts.length] ?? null;
}
