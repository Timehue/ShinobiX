import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, clanRecordKey, safeName } from '../_utils.js';
import { isCleanText } from '../_text-moderation.js';
import { SaveDebitRefusal } from '../_save-debit-saga.js';
import { safeLogValue } from '../_safe-log.js';
import { buildNamedItem, rollNamedForge } from '../craft/_named.js';
import { NAMED_ITEM_LEVEL_REQ } from '../../shared/item-level-gate.js';
import { clanLeadershipRole } from './_leadership.js';
import {
    CLAN_BLADE_ART, CLAN_BLADE_COOLDOWN_MS, CLAN_BLADE_HOLD_MS, CLAN_BLADE_NAME_MAX, clanBladeArt, clanBladeField,
    type ClanBlade, type ClanBladeHolder, type ClanBladeSlot, type ClanBladeView,
} from '../../shared/clan-blade.js';
import { storedHallTier } from '../../shared/clan-hall-tier.js';

/**
 * A clan may carry a second blade while it flies the Iron Sovereigns banner
 * and its Hall is a Fortified Dojo or better: the same rule as every coast
 * faction action (api/coast/_banner.ts, COAST_ACTION_HALL_TIER = 1). It is
 * read from the clan record, so a banner change takes the second blade out of
 * fights at once, and puts it back when the banner returns.
 */
export function clanSecondBladeAllowed(record: Record<string, unknown> | null | undefined): boolean {
    return !!record && record.coastBanner === 'sovereigns' && storedHallTier(record) >= 1;
}

/*
 * The clan legendary blade (shared/clan-blade.ts). It lives on the clan record
 * as `clanBlade` (server-owned: api/_clan-save-validate.ts). It is never in an
 * inventory: at fight hydration the current holder's hand slot takes it
 * (applyClanBladeToSave, called from augmentSaveWithForgedDefs, which every
 * fight path runs), so it works in PvE and PvP alike and cannot be traded,
 * sold or dropped. Its stats are a real named-weapon roll, sealed at forging.
 */

export function cleanClanBlade(value: unknown): ClanBlade | null {
    const blade = value as ClanBlade | null;
    if (!blade || typeof blade !== 'object' || !blade.def || typeof blade.def.id !== 'string') return null;
    return {
        def: blade.def, art: clanBladeArt(blade.art).id, forgedAt: Number(blade.forgedAt) || 0,
        holder: blade.holder && typeof blade.holder.slug === 'string' ? blade.holder : null,
        history: Array.isArray(blade.history) ? blade.history.filter((h) => h && typeof h.slug === 'string') : [],
    };
}

/** Roll the clan's blade: a legendary named weapon, stats and tag percentages as rolled. */
export function forgeClanBlade(clanName: string, now: number, slot: ClanBladeSlot = 1): ClanBlade {
    const name = `${clanName} ${slot === 2 ? 'Second Blade' : 'Blade'}`.slice(0, CLAN_BLADE_NAME_MAX);
    const def = buildNamedItem(rollNamedForge('weapon'), name, `The ${slot === 2 ? 'second ' : ''}legendary blade of ${clanName}, forged together.`) as ClanBlade['def'];
    // The second blade starts on the next picture, so the two read apart on the clan card.
    return { def: { ...def, clanBlade: true }, art: CLAN_BLADE_ART[slot === 2 ? 1 : 0].id, forgedAt: now, holder: null, history: [] };
}

/**
 * Pass the blade to the first member in `ranked` (top contributor first) who
 * meets its level and has not held it in the last four weeks. With nobody
 * eligible, it rests in the hall until the next win. `other` is the clan's
 * other blade (an Iron Sovereigns clan's pair): its holder this week is
 * skipped, and its recent holders wait too, so the 4 weeks count either blade.
 */
export function rotateClanBlade(blade: ClanBlade, ranked: Array<{ slug: string; level: number }>, now: number, other?: ClanBlade | null): ClanBlade {
    const recent = new Set([...blade.history, ...(other?.history ?? [])].filter((h) => now - h.from < CLAN_BLADE_COOLDOWN_MS).map((h) => h.slug));
    const busy = other ? liveClanBladeHolder(other, now) : null;
    const next = ranked.find((m) => m.level >= NAMED_ITEM_LEVEL_REQ && !recent.has(m.slug) && m.slug !== busy);
    if (!next) return { ...blade, holder: null };
    const holder: ClanBladeHolder = { slug: next.slug, from: now, until: now + CLAN_BLADE_HOLD_MS };
    return { ...blade, holder, history: [holder, ...blade.history].slice(0, 8) };
}

export function clanBladeView(blade: ClanBlade | null, now: number, slot: ClanBladeSlot = 1, resting = false): ClanBladeView | null {
    if (!blade) return null;
    const live = !resting && blade.holder && blade.holder.until > now ? blade.holder : null;
    return {
        name: String(blade.def.name), art: clanBladeArt(blade.art).src,
        holder: live?.slug ?? null, holderUntil: live?.until ?? null,
        tags: Array.isArray(blade.def.weaponTags) ? blade.def.weaponTags as ClanBladeView['tags'] : [],
        slot, ...(resting ? { resting: true } : {}),
    };
}

/** The live holder's slug, or null. */
export function liveClanBladeHolder(blade: ClanBlade | null, now: number): string | null {
    return blade?.holder && blade.holder.until > now ? blade.holder.slug : null;
}

/**
 * A won objective's blade changes on the clan record (api/clan/_objective-payout.ts):
 * the first win of Forge a Legendary Blade forges the blade; a Sovereign
 * clan's next win of it forges the second. Every won objective then passes
 * each blade whose holder's week is up, never to the member who carries the
 * other one. The second blade only moves while the clan may carry it.
 */
export function clanBladePayoffPatch(record: Record<string, unknown>, forgeWin: boolean, clanName: string,
    ranked: Array<{ slug: string; level: number }>, now: number): Record<string, unknown> {
    const patch: Record<string, unknown> = {};
    const existing = cleanClanBlade(record.clanBlade);
    let first = existing ?? (forgeWin ? forgeClanBlade(clanName, now, 1) : null);
    let second = cleanClanBlade(record.clanBlade2);
    const allowed = clanSecondBladeAllowed(record);
    // The first blade's own forging win does not also forge the second.
    if (!second && existing && forgeWin && allowed) second = forgeClanBlade(clanName, now, 2);
    if (first && !liveClanBladeHolder(first, now)) {
        first = rotateClanBlade(first, ranked, now, allowed ? second : null);
        patch.clanBlade = first;
    }
    if (second && allowed && !liveClanBladeHolder(second, now)) {
        patch.clanBlade2 = rotateClanBlade(second, ranked, now, first);
    } else if (second && !allowed && second.holder) {
        // A resting blade has no holder. Otherwise its old holder could be handed
        // the first blade meanwhile and hold both once the clan may carry two again.
        patch.clanBlade2 = { ...second, holder: null };
    } else if (second && !record.clanBlade2) {
        patch.clanBlade2 = second;
    }
    return patch;
}

/** Leadership renames a blade or picks its picture from the game's legendary weapon art. */
export async function styleClanBlade(clan: string, player: string, input: { name?: unknown; art?: unknown; slot?: unknown }): Promise<void> {
    const slot: ClanBladeSlot = input.slot === 2 || input.slot === '2' ? 2 : 1;
    const field = clanBladeField(slot);
    const key = clanRecordKey(clan);
    await withKvLock(key, async () => {
        const record = await kv.get<Record<string, unknown>>(key);
        if (!record) throw new SaveDebitRefusal(404, 'Clan not found.');
        const role = clanLeadershipRole(record, player);
        if (role !== 'founder' && role !== 'leader') throw new SaveDebitRefusal(403, 'Only the clan leader can name the blade.');
        const blade = cleanClanBlade(record[field]);
        if (!blade) throw new SaveDebitRefusal(409, slot === 2 ? 'Your clan has not forged its second blade.' : 'Your clan has not forged its blade yet.');
        const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : String(blade.def.name);
        if (name.length < 3 || name.length > CLAN_BLADE_NAME_MAX) throw new SaveDebitRefusal(400, `Name the blade in 3 to ${CLAN_BLADE_NAME_MAX} characters.`);
        if (!isCleanText(name)) throw new SaveDebitRefusal(400, 'That name is not allowed.');
        const art = input.art === undefined ? blade.art : CLAN_BLADE_ART.find((a) => a.id === input.art)?.id;
        if (!art) throw new SaveDebitRefusal(400, 'Choose one of the blade pictures.');
        const next = { ...record, [field]: { ...blade, art, def: { ...blade.def, name } } };
        if (!(await kv.compareSet(key, record, next))) throw new Error('clan-blade-style-conflict');
    }, { failClosed: true });
    bladeCache.delete(clanBareSlug(clan));
}

// Every fight start reads the holder's clan blade; a blade changes only on a win
// or a rename, so a short cache keeps that to one read per clan every few seconds.
const BLADE_CACHE_MS = 10_000;
const bladeCache = new Map<string, { at: number; blades: ClanBlade[] }>();
export function evictClanBladeCache(): void { bladeCache.clear(); }

/**
 * Put the clan blade in the holder's hand for a fight. Returns the save
 * unchanged for everyone else. The projection is on the save record itself, so
 * every fold that reads `save.character.equipment` sees the same hand, and the
 * definition joins `creatorItems`, where the forged-weapon budget applies.
 * Never throws: a fight must never fail to start over the blade.
 */
export async function applyClanBladeToSave<T extends Record<string, unknown>>(save: T | null, now = Date.now()): Promise<T | null> {
    if (!save) return save;
    try {
        const character = save.character as Record<string, unknown> | undefined;
        const slug = clanBareSlug(String(character?.clan ?? ''));
        const player = safeName(String(character?.name ?? ''));
        if (!character || !slug || !player || (Number(character.level) || 0) < NAMED_ITEM_LEVEL_REQ) return save;
        const cached = bladeCache.get(slug);
        let blades = cached && now - cached.at < BLADE_CACHE_MS ? cached.blades : undefined;
        if (blades === undefined) {
            const record = await kv.get<Record<string, unknown>>(`save:clan-${slug}`);
            // The second blade fights only while the clan may carry it (Iron Sovereigns banner, Fortified Dojo).
            blades = [cleanClanBlade(record?.clanBlade), clanSecondBladeAllowed(record) ? cleanClanBlade(record?.clanBlade2) : null]
                .filter((entry): entry is ClanBlade => !!entry);
            bladeCache.set(slug, { at: now, blades });
        }
        const blade = blades.find((entry) => entry.holder?.slug === player && entry.holder.until > now);
        if (!blade) return save;
        const def = { ...blade.def, image: clanBladeArt(blade.art).src };
        const creatorItems = (Array.isArray(save.creatorItems) ? save.creatorItems as Array<Record<string, unknown>> : [])
            .filter((item) => item?.id !== def.id);
        const equipment = character.equipment && typeof character.equipment === 'object' ? character.equipment as Record<string, unknown> : {};
        return { ...save, creatorItems: [...creatorItems, def], character: { ...character, equipment: { ...equipment, hand: def.id } } };
    } catch (error) {
        console.error('[clan-blade] apply failed', safeLogValue(error));
        return save;
    }
}
