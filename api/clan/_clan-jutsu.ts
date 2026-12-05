import { kv } from '../_storage.js';
import { clanBareSlug } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { sanitizeJutsuList } from '../pvp/session.js';
import { COMBAT_RESOURCES_V2, v2JutsuCosts } from '../_combat-resources.js';
import { JUTSU_MAX_LEVEL } from '../combat-core/formulas.js';
import { readKvProjection } from '../_storage-projection.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { SaveDebitRefusal } from '../_save-debit-saga.js';
import { applyBeastCloakToParty } from './_beast-cloak.js';
import { applyClanSpiritsToParty, evictClanSpiritsCache, liveClanSpiritGrant } from './_clan-spirits.js';
import { CLAN_SPIRIT_SCROLL_ID } from '../../shared/clan-spirits.js';
import { CLAN_SCROLL_USES_FIELD, clanScrollUsesLeft, clearClanScrollSeal, sealClanScrollUses } from './_clan-scroll-uses.js';
import {
    CLAN_JUTSU_DEF, CLAN_JUTSU_DURATION_MS, CLAN_JUTSU_ID, clanJutsuPowerMultiplier, type ClanJutsuGrant,
} from '../../shared/clan-jutsu.js';

/*
 * The clan jutsu grant lives on the clan record as `clanJutsu` (server-owned:
 * api/_clan-save-validate.ts). Every member of the clan at fight time carries
 * it, so a member who leaves loses it with no clean-up pass.
 *
 * It is injected AFTER sealTowerFighter, and only by the party call sites
 * (towers/start, clan-boss/assault-start, clan/_objective-finale,
 * world-boss-event/_encounter). sealTowerFighter itself is shared with Tower
 * PvP and 1v1 PvP hydration, so those never see it.
 */

export function cleanClanJutsuGrant(value: unknown): ClanJutsuGrant | null {
    const grant = value as ClanJutsuGrant | null;
    if (!grant || typeof grant !== 'object') return null;
    const until = Number(grant.until) || 0;
    return until > 0 ? { grantedAt: Number(grant.grantedAt) || 0, until } : null;
}

/** A new grant runs four weeks from now; a win while one is live extends it from its end. */
export function grantClanJutsu(current: unknown, now: number): ClanJutsuGrant {
    const live = cleanClanJutsuGrant(current);
    const from = live && live.until > now ? live.until : now;
    return { grantedAt: now, until: from + CLAN_JUTSU_DURATION_MS };
}

// Every party start reads each member clan's grant; a grant changes only on a
// win, so a short cache keeps that to one read per clan every few seconds.
const GRANT_CACHE_MS = 10_000;
const grantCache = new Map<string, { at: number; grant: ClanJutsuGrant | null }>();
export function evictClanJutsuCache(): void { grantCache.clear(); }

async function liveGrant(slug: string, now: number): Promise<ClanJutsuGrant | null> {
    const cached = grantCache.get(slug);
    let grant = cached && now - cached.at < GRANT_CACHE_MS ? cached.grant : undefined;
    if (grant === undefined) {
        const record = await kv.get<Record<string, unknown>>(`save:clan-${slug}`);
        grant = cleanClanJutsuGrant(record?.clanJutsu);
        grantCache.set(slug, { at: now, grant });
    }
    return grant && grant.until > now ? grant : null;
}

/** The clan jutsu as sealed for one fighter, power scaled by their clanmates in the fight. */
export function sealClanJutsu(character: Record<string, unknown>, clanmates: number): Record<string, unknown> {
    const specialty = String(character.specialty ?? '');
    const type = ['Taijutsu', 'Bukijutsu', 'Genjutsu', 'Ninjutsu'].includes(specialty) ? specialty : 'Taijutsu';
    const effectPower = Math.min(60, Math.round(CLAN_JUTSU_DEF.effectPower * clanJutsuPowerMultiplier(clanmates) * 10) / 10);
    const [sealed] = sanitizeJutsuList([{ ...CLAN_JUTSU_DEF, tags: CLAN_JUTSU_DEF.tags.map((t) => ({ ...t })), type, effectPower }]) as Array<Record<string, unknown>>;
    const level = Number(character.level) || 1;
    const costs = COMBAT_RESOURCES_V2 ? v2JutsuCosts(sealed as { ap?: number; type?: string }, level, specialty) : {};
    return { ...sealed, ...costs, image: CLAN_JUTSU_DEF.image, clanJutsu: true, clanmates: Math.max(0, Math.min(3, clanmates)) };
}

/** The equipment slot the scroll is worn in. Not an inventory slot: no item is owned. */
export const CLAN_SCROLL_SLOT = 'scroll';

/**
 * The scrolls the slot can hold, one at a time: the Forbidden Scroll (the clan
 * jutsu) and the Summoning Contract (the clan spirits, owner ruling 2026-12-03).
 */
export const CLAN_SCROLL_IDS: readonly string[] = [CLAN_JUTSU_ID, CLAN_SPIRIT_SCROLL_ID];

/** The scroll a raw (unsealed) save wears, for ClanJutsuFighter.scroll. */
export function wornClanScroll(character: Record<string, unknown> | null | undefined): unknown {
    const equipment = character?.equipment as Record<string, unknown> | null | undefined;
    return equipment && typeof equipment === 'object' ? equipment[CLAN_SCROLL_SLOT] : undefined;
}

function wornScrollId(character: Record<string, unknown>): string | null {
    const worn = wornClanScroll(character);
    return typeof worn === 'string' && CLAN_SCROLL_IDS.includes(worn) ? worn : null;
}

/**
 * `until`/`equipped` describe the Forbidden Scroll (the shape the slot first
 * had); `contractUntil` is the Summoning Contract's grant end, and `worn` names
 * whichever scroll is in the slot. `uses` holds the uses left of each scroll the
 * clan holds (CLAN_SCROLL_USES per win); a scroll with none left is not held.
 */
export type ClanScrollStatus = {
    until: number | null; equipped: boolean; contractUntil: number | null; worn: string | null;
    uses: Record<string, number>;
};

type ScrollGrants = Record<string, ClanJutsuGrant | null>;

async function clanScrollGrants(slug: string, now: number): Promise<ScrollGrants> {
    grantCache.delete(slug);
    evictClanSpiritsCache();
    return {
        [CLAN_JUTSU_ID]: slug ? await liveGrant(slug, now) : null,
        [CLAN_SPIRIT_SCROLL_ID]: slug ? await liveClanSpiritGrant(slug, now) : null,
    };
}

/** The uses left of each scroll the clan holds for this member, 0 for a used-up one. */
function scrollUses(grants: ScrollGrants, character: Record<string, unknown>): Record<string, number> {
    const uses: Record<string, number> = {};
    for (const id of CLAN_SCROLL_IDS) {
        const grant = grants[id];
        if (grant) uses[id] = clanScrollUsesLeft(character, id, grant.grantedAt);
    }
    return uses;
}

function scrollStatus(grants: ScrollGrants, worn: string | null, character: Record<string, unknown>): ClanScrollStatus {
    const uses = scrollUses(grants, character);
    const until = (id: string) => (uses[id] ?? 0) > 0 ? grants[id]?.until ?? null : null;
    return { until: until(CLAN_JUTSU_ID), equipped: worn === CLAN_JUTSU_ID, contractUntil: until(CLAN_SPIRIT_SCROLL_ID), worn, uses };
}

/** The slot's state for one player: when each of their clan's scrolls runs out, its uses left, and which is worn. */
export async function clanScrollStatus(playerName: string, now = Date.now()): Promise<ClanScrollStatus> {
    const [row] = await readKvProjection(kv, [`save:${playerName}`], {
        clan: ['character', 'clan'], equipment: ['character', 'equipment'], uses: ['character', CLAN_SCROLL_USES_FIELD],
    });
    const grants = await clanScrollGrants(clanBareSlug(String(row?.clan ?? '')), now);
    return scrollStatus(grants, wornScrollId({ equipment: row?.equipment }), { [CLAN_SCROLL_USES_FIELD]: row?.uses });
}

const SCROLL_SPENT: Record<string, string> = {
    [CLAN_JUTSU_ID]: 'Your Forbidden Scroll has no uses left. It refills when your clan recovers another.',
    [CLAN_SPIRIT_SCROLL_ID]: 'Your Summoning Contract has no calls left. It refills when your clan wins another.',
};

const SCROLL_MISSING: Record<string, string> = {
    [CLAN_JUTSU_ID]: 'Your clan holds no Forbidden Scroll right now. Recover one from the clan objective board.',
    [CLAN_SPIRIT_SCROLL_ID]: 'Your clan holds no Summoning Contract right now. Win one from the clan objective board.',
};

/**
 * Wear a clan scroll, or take the worn one off (`equip` false). `true` is the
 * Forbidden Scroll, as before the Summoning Contract existed; a scroll id picks
 * either. Wearing needs that scroll's clan grant to be live and replaces the
 * other scroll; taking it off always works. The scrolls are not items, so
 * nothing moves in the backpack, and a save never writes this slot
 * (api/save/_sanitize-ledger.ts).
 */
export async function setClanScrollEquipped(playerName: string, equip: boolean | string, now = Date.now()) {
    const want = equip === true ? CLAN_JUTSU_ID : equip === false ? null : String(equip);
    if (want !== null && !CLAN_SCROLL_IDS.includes(want)) throw new SaveDebitRefusal(400, 'That is not a clan scroll.');
    const result = await retryOnSaveVersionConflict(() => mutatePlayerSave<ClanScrollStatus>(playerName, async ({ character }) => {
        const grants = await clanScrollGrants(clanBareSlug(String(character.clan ?? '')), now);
        const equipment = { ...(character.equipment && typeof character.equipment === 'object' ? character.equipment as Record<string, unknown> : {}) };
        const grant = want !== null ? grants[want] : null;
        if (want !== null && !grant) return { ok: false, status: 409, error: SCROLL_MISSING[want]! };
        if (want !== null && grant && clanScrollUsesLeft(character, want, grant.grantedAt) <= 0) {
            return { ok: false, status: 409, error: SCROLL_SPENT[want]! };
        }
        if (want === wornScrollId(character)) return { ok: true, character, value: scrollStatus(grants, want, character), write: false };
        if (want) equipment[CLAN_SCROLL_SLOT] = want;
        else delete equipment[CLAN_SCROLL_SLOT];
        return { ok: true, character: { ...character, equipment }, value: scrollStatus(grants, want, character) };
    }));
    if (!result.ok) throw new SaveDebitRefusal(result.status, result.error);
    return { scroll: result.value, character: result.character, _saveVersion: result._saveVersion };
}

/** `scroll` and `uses` come from the raw save: wornClanScroll(save) and clanScrollUsesOf(save). */
export type ClanJutsuFighter = { clan: unknown; character: Record<string, unknown>; scroll?: unknown; uses?: unknown };

/** The raw save's scroll-use record, for ClanJutsuFighter.uses. */
export function clanScrollUsesOf(character: Record<string, unknown> | null | undefined): unknown {
    return character?.[CLAN_SCROLL_USES_FIELD];
}

/**
 * Add the clan jutsu to every fighter who wears the scroll and whose clan holds
 * a live grant. Clanmates
 * are counted among the fighters passed in (humans only; AI teammates are not
 * clan members). Mutates each character in place. Never throws: a fight must
 * never fail to start over the clan jutsu.
 */
export async function applyClanJutsuToParty(fighters: ClanJutsuFighter[], now = Date.now()): Promise<void> {
    // Only this pass writes the scroll-use seal, so no save field can claim one.
    for (const fighter of fighters) clearClanScrollSeal(fighter.character);
    try {
        const slugs = fighters.map((f) => clanBareSlug(String(f.clan ?? '')));
        const counts = new Map<string, number>();
        for (const slug of slugs) if (slug) counts.set(slug, (counts.get(slug) ?? 0) + 1);
        const grants = new Map<string, ClanJutsuGrant | null>();
        for (const slug of counts.keys()) grants.set(slug, await liveGrant(slug, now));
        fighters.forEach((fighter, index) => {
            const slug = slugs[index];
            const grant = slug ? grants.get(slug) : null;
            if (!grant || fighter.scroll !== CLAN_JUTSU_ID) return;
            const character = fighter.character;
            // A scroll with no uses left adds nothing.
            if (!sealClanScrollUses(character, fighter.uses as Record<string, unknown> | undefined, CLAN_JUTSU_ID, grant.grantedAt)) return;
            const jutsu = (Array.isArray(character.jutsu) ? character.jutsu : []).filter((j) => (j as { id?: unknown } | null)?.id !== CLAN_JUTSU_ID);
            character.jutsu = [...jutsu, sealClanJutsu(character, (counts.get(slug) ?? 1) - 1)];
            const mastery = (Array.isArray(character.jutsuMastery) ? character.jutsuMastery as Array<{ jutsuId: string; level: number }> : [])
                .filter((m) => m?.jutsuId !== CLAN_JUTSU_ID);
            // The engine caps mastery by the fighter's rank, so the scroll is at
            // full strength for whatever rank the member has reached.
            character.jutsuMastery = [...mastery, { jutsuId: CLAN_JUTSU_ID, level: JUTSU_MAX_LEVEL }];
        });
    } catch (error) {
        console.error('[clan-jutsu] apply failed', safeLogValue(error));
    }
    // The week's Beast Host wears the Beast Cloak in the same party fights.
    await applyBeastCloakToParty(fighters, now);
    // A member wearing a won Summoning Contract can call a clan spirit.
    await applyClanSpiritsToParty(fighters, now);
}
