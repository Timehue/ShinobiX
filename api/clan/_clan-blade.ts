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
    CLAN_BLADE_ART, CLAN_BLADE_COOLDOWN_MS, CLAN_BLADE_HOLD_MS, CLAN_BLADE_NAME_MAX, clanBladeArt,
    type ClanBlade, type ClanBladeHolder, type ClanBladeView,
} from '../../shared/clan-blade.js';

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
export function forgeClanBlade(clanName: string, now: number): ClanBlade {
    const name = `${clanName} Blade`.slice(0, CLAN_BLADE_NAME_MAX);
    const def = buildNamedItem(rollNamedForge('weapon'), name, `The legendary blade of ${clanName}, forged together.`) as ClanBlade['def'];
    return { def: { ...def, clanBlade: true }, art: CLAN_BLADE_ART[0].id, forgedAt: now, holder: null, history: [] };
}

/**
 * Pass the blade to the first member in `ranked` (top contributor first) who
 * meets its level and has not held it in the last four weeks. With nobody
 * eligible, it rests in the hall until the next win.
 */
export function rotateClanBlade(blade: ClanBlade, ranked: Array<{ slug: string; level: number }>, now: number): ClanBlade {
    const recent = new Set(blade.history.filter((h) => now - h.from < CLAN_BLADE_COOLDOWN_MS).map((h) => h.slug));
    const next = ranked.find((m) => m.level >= NAMED_ITEM_LEVEL_REQ && !recent.has(m.slug));
    if (!next) return { ...blade, holder: null };
    const holder: ClanBladeHolder = { slug: next.slug, from: now, until: now + CLAN_BLADE_HOLD_MS };
    return { ...blade, holder, history: [holder, ...blade.history].slice(0, 8) };
}

export function clanBladeView(blade: ClanBlade | null, now: number): ClanBladeView | null {
    if (!blade) return null;
    const live = blade.holder && blade.holder.until > now ? blade.holder : null;
    return {
        name: String(blade.def.name), art: clanBladeArt(blade.art).src,
        holder: live?.slug ?? null, holderUntil: live?.until ?? null,
        tags: Array.isArray(blade.def.weaponTags) ? blade.def.weaponTags as ClanBladeView['tags'] : [],
    };
}

/** Leadership renames the blade or picks its picture from the game's legendary weapon art. */
export async function styleClanBlade(clan: string, player: string, input: { name?: unknown; art?: unknown }): Promise<void> {
    const key = clanRecordKey(clan);
    await withKvLock(key, async () => {
        const record = await kv.get<Record<string, unknown>>(key);
        if (!record) throw new SaveDebitRefusal(404, 'Clan not found.');
        const role = clanLeadershipRole(record, player);
        if (role !== 'founder' && role !== 'leader') throw new SaveDebitRefusal(403, 'Only the clan leader can name the blade.');
        const blade = cleanClanBlade(record.clanBlade);
        if (!blade) throw new SaveDebitRefusal(409, 'Your clan has not forged its blade yet.');
        const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : String(blade.def.name);
        if (name.length < 3 || name.length > CLAN_BLADE_NAME_MAX) throw new SaveDebitRefusal(400, `Name the blade in 3 to ${CLAN_BLADE_NAME_MAX} characters.`);
        if (!isCleanText(name)) throw new SaveDebitRefusal(400, 'That name is not allowed.');
        const art = input.art === undefined ? blade.art : CLAN_BLADE_ART.find((a) => a.id === input.art)?.id;
        if (!art) throw new SaveDebitRefusal(400, 'Choose one of the blade pictures.');
        const next = { ...record, clanBlade: { ...blade, art, def: { ...blade.def, name } } };
        if (!(await kv.compareSet(key, record, next))) throw new Error('clan-blade-style-conflict');
    }, { failClosed: true });
    bladeCache.delete(clanBareSlug(clan));
}

// Every fight start reads the holder's clan blade; a blade changes only on a win
// or a rename, so a short cache keeps that to one read per clan every few seconds.
const BLADE_CACHE_MS = 10_000;
const bladeCache = new Map<string, { at: number; blade: ClanBlade | null }>();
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
        let blade = cached && now - cached.at < BLADE_CACHE_MS ? cached.blade : undefined;
        if (blade === undefined) {
            const record = await kv.get<Record<string, unknown>>(`save:clan-${slug}`);
            blade = cleanClanBlade(record?.clanBlade);
            bladeCache.set(slug, { at: now, blade });
        }
        if (!blade?.holder || blade.holder.slug !== player || blade.holder.until <= now) return save;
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
