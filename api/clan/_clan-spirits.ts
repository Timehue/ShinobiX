import { kv } from '../_storage.js';
import { clanBareSlug } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { CLAN_SPIRIT_SCROLL_ID, CLAN_SPIRITS_DURATION_MS, type ClanSpiritGrant } from '../../shared/clan-spirits.js';
import { sealClanScrollUses } from './_clan-scroll-uses.js';

/*
 * The clan spirits grant lives on the clan record as `clanSpirits` (server-owned:
 * api/_clan-save-validate.ts), written by a won Summoning Contract. Every member
 * of the clan at fight time can call any of the four spirits, so a member who
 * leaves loses them with no clean-up pass.
 *
 * Like the clan jutsu it is marked on the fighter AFTER sealing, and only by the
 * party call sites (via applyClanJutsuToParty). The marker is written or removed
 * for every fighter passed in, so no save field can claim it, and the engine
 * refuses spirits in Tower PvP as well.
 */

/** The sealed fighter field that lets a fighter call a spirit: the grant's end. */
export const CLAN_SPIRITS_FIGHTER_FIELD = 'clanSpiritsUntil';

export function cleanClanSpiritGrant(value: unknown): ClanSpiritGrant | null {
    const grant = value as ClanSpiritGrant | null;
    if (!grant || typeof grant !== 'object') return null;
    const until = Number(grant.until) || 0;
    return until > 0 ? { grantedAt: Number(grant.grantedAt) || 0, until } : null;
}

/** A new grant runs four weeks from now; a win while one is live extends it from its end. */
export function grantClanSpirits(current: unknown, now: number): ClanSpiritGrant {
    const live = cleanClanSpiritGrant(current);
    const from = live && live.until > now ? live.until : now;
    return { grantedAt: now, until: from + CLAN_SPIRITS_DURATION_MS };
}

// A grant changes only on a win, so a short cache keeps party starts to one
// read per clan every few seconds.
const GRANT_CACHE_MS = 10_000;
const grantCache = new Map<string, { at: number; grant: ClanSpiritGrant | null }>();
export function evictClanSpiritsCache(): void { grantCache.clear(); }

export async function liveClanSpiritGrant(slug: string, now: number): Promise<ClanSpiritGrant | null> {
    if (!slug) return null;
    const cached = grantCache.get(slug);
    let grant = cached && now - cached.at < GRANT_CACHE_MS ? cached.grant : undefined;
    if (grant === undefined) {
        const record = await kv.get<Record<string, unknown>>(`save:clan-${slug}`);
        grant = cleanClanSpiritGrant(record?.clanSpirits);
        grantCache.set(slug, { at: now, grant });
    }
    return grant && grant.until > now ? grant : null;
}

/**
 * Mark each fighter who wears the Summoning Contract in their Scroll slot and
 * whose clan holds live spirits, and clear the mark from everyone else.
 * Mutates each character in place. Never throws: a fight must never fail to
 * start over the spirits (a failure leaves nobody marked).
 */
export async function applyClanSpiritsToParty(fighters: Array<{ clan: unknown; character: Record<string, unknown>; scroll?: unknown; uses?: unknown }>, now = Date.now()): Promise<void> {
    for (const fighter of fighters) delete fighter.character[CLAN_SPIRITS_FIGHTER_FIELD];
    try {
        const grants = new Map<string, ClanSpiritGrant | null>();
        for (const fighter of fighters) {
            const slug = clanBareSlug(String(fighter.clan ?? ''));
            if (!slug || fighter.scroll !== CLAN_SPIRIT_SCROLL_ID) continue;
            if (!grants.has(slug)) grants.set(slug, await liveClanSpiritGrant(slug, now));
            const grant = grants.get(slug);
            // A contract with no calls left marks nobody.
            if (grant && sealClanScrollUses(fighter.character, fighter.uses as Record<string, unknown> | undefined, CLAN_SPIRIT_SCROLL_ID, grant.grantedAt)) {
                fighter.character[CLAN_SPIRITS_FIGHTER_FIELD] = grant.until;
            }
        }
    } catch (error) {
        for (const fighter of fighters) delete fighter.character[CLAN_SPIRITS_FIGHTER_FIELD];
        console.error('[clan-spirits] apply failed', safeLogValue(error));
    }
}
