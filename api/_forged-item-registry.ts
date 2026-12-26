/*
 * Durable registry for player-forged named gear (P0-3).
 *
 * A forged `named-weapon-*` / `named-armor-*` definition historically existed
 * in exactly one place: the owner's top-level `creatorItems` array — a
 * client-mirrored save field. Lose that entry (stale POST, historical data
 * loss) while the id stays in `character.equipment`, and the piece resolves to
 * nothing and is dropped from every fight (logged since de50b3385, but still
 * dropped). This was once thought to gate STRICT_RAW_SAVE_LEDGER=1, but strict
 * mode never reads this registry; it is fight-time recovery only.
 *
 * Fix: api/craft/named.ts now records every minted definition under its own
 * KV key (`forged-item:<id>`, no TTL — a forged item is permanent), and the
 * fighter-sealing entry points graft missing definitions back into the save
 * before hydration (`augmentSaveWithForgedDefs`). The save's own copy still
 * wins when present; the registry is a recovery source, not a new authority.
 *
 * Pre-existing forged items (minted before this landed) are not in the
 * registry until backfilled — the P1-4 live-data scanner is the planned
 * backfill (walk saves, record every FORGED_ITEM_ID definition found).
 */
import type { KvLike } from './_storage.js';
import { safeLogValue } from './_safe-log.js';
import { NAMED_ITEM_LEVEL_REQ } from '../shared/item-level-gate.js';

type RegistryKv = Pick<KvLike, 'get' | 'set'>;

async function getDefaultKv(): Promise<RegistryKv> {
    return (await import('./_storage.js')).kv;
}

// KEEP IN SYNC with FORGED_ITEM_ID in api/save/[name].ts. Duplicated (same as
// api/_admin-item-catalog.ts) to keep this module free of the save handler's
// import graph; the sync is pinned by _forged-item-registry.test.ts.
export const FORGED_ITEM_ID = /^(?:named-(?:weapon|armor)-[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}|forged-(?:rare|epic|legendary|mythic)-(?:weapon|armor)-[0-9a-f]{32})$/i;

export const FORGED_ITEM_KEY_PREFIX = 'forged-item:';

export function forgedItemKey(id: string): string {
    return `${FORGED_ITEM_KEY_PREFIX}${id.toLowerCase()}`;
}

/** Mint-time writes may be required before the paid save mutation commits. */
export async function recordForgedItem(item: Record<string, unknown>, opts: { kv?: RegistryKv; required?: boolean } = {}): Promise<void> {
    const id = typeof item?.id === 'string' ? item.id : '';
    if (!id || !FORGED_ITEM_ID.test(id)) {
        if (opts.required) throw new Error('invalid-forged-item-id');
        return;
    }
    const store = opts.kv ?? await getDefaultKv();
    if (opts.required) {
        if (await store.set(forgedItemKey(id), item) !== 'OK') {
            throw new Error('forged-item-registry-write-failed');
        }
        return;
    }
    await store.set(forgedItemKey(id), item).catch((err) => {
        console.error('[forged-registry] record failed', safeLogValue(id), safeLogValue(err));
    });
}

/** One forged definition by id, or null. Never throws: a gift must still land when the registry cannot be read. */
export async function readForgedItem(id: unknown, opts: { kv?: RegistryKv } = {}): Promise<Record<string, unknown> | null> {
    if (typeof id !== 'string' || !FORGED_ITEM_ID.test(id)) return null;
    try {
        const item = await (opts.kv ?? await getDefaultKv()).get<Record<string, unknown>>(forgedItemKey(id));
        return item && typeof item === 'object' && item.id === id ? item : null;
    } catch (err) {
        console.error('[forged-registry] read failed', safeLogValue(id), safeLogValue(err));
        return null;
    }
}

/** The save patch that gives `record`'s owner this definition. A piece without one shows no name, art or stats. */
export function forgedItemPatch(record: Record<string, unknown>, item: Record<string, unknown> | null, cap: number): Record<string, unknown> {
    if (!item) return {};
    const kept = (Array.isArray(record.creatorItems) ? record.creatorItems as Array<Record<string, unknown>> : []).filter((it) => it?.id !== item.id);
    return { creatorItems: [...kept.slice(-(cap - 1)), item] };
}

/**
 * Return the save record with any equipped-but-missing forged definitions
 * grafted back into `creatorItems` from the registry. Returns the SAME record
 * when nothing is missing (the overwhelmingly common case — zero KV reads
 * beyond none; the scan is pure). Never throws: recovery must not stop a
 * fight from starting.
 */
export async function augmentSaveWithForgedDefs<T extends Record<string, unknown>>(saveIn: T | null, opts: { kv?: RegistryKv } = {}): Promise<T | null> {
    if (!saveIn) return saveIn;
    // The clan legendary blade's holder wields it in every fight, PvE and PvP
    // (api/clan/_clan-blade.ts). Only a clan member at the blade's level pays
    // for the lookup; everyone else keeps the zero-read path.
    const holderChar = saveIn.character as Record<string, unknown> | undefined;
    const save = holderChar?.clan && (Number(holderChar.level) || 0) >= NAMED_ITEM_LEVEL_REQ
        ? await (await import('./clan/_clan-blade.js')).applyClanBladeToSave(saveIn)
        : saveIn;
    if (!save) return save;
    try {
        const char = save.character as Record<string, unknown> | undefined;
        const equipment = char?.equipment;
        if (!equipment || typeof equipment !== 'object') return save;
        const equippedForged = [...new Set(
            Object.values(equipment as Record<string, unknown>)
                .filter((v): v is string => typeof v === 'string' && FORGED_ITEM_ID.test(v)),
        )];
        if (equippedForged.length === 0) return save;
        const creatorItems = Array.isArray(save.creatorItems) ? save.creatorItems as Array<Record<string, unknown>> : [];
        const present = new Set(creatorItems.map((it) => (it && typeof it === 'object' ? String(it.id ?? '').toLowerCase() : '')));
        const missing = equippedForged.filter((id) => !present.has(id.toLowerCase()));
        if (missing.length === 0) return save;
        const store = opts.kv ?? await getDefaultKv();
        const recovered = (await Promise.all(missing.map(async (id) => store.get<Record<string, unknown>>(forgedItemKey(id)).catch(() => null))))
            .filter((it): it is Record<string, unknown> => !!it && typeof it === 'object' && typeof it.id === 'string');
        if (recovered.length === 0) {
            // Still unresolvable — the existing [pvp-items] warn fires downstream.
            return save;
        }
        console.warn(
            '[forged-registry] recovered equipped forged definition(s)',
            safeLogValue(char?.name),
            safeLogValue(recovered.map((it) => it.id).join(',')),
        );
        return { ...save, creatorItems: [...creatorItems, ...recovered] };
    } catch (err) {
        console.error('[forged-registry] augment failed', safeLogValue(err));
        return save;
    }
}
