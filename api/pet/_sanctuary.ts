import { createHash } from 'node:crypto';
import { withKvLock } from '../_lock.js';
import { kv, type KvCasOp, type KvLike } from '../_storage.js';
import type { AtomicSaveTransaction } from '../save/_commit-player-save.js';
import { safeName } from '../_utils.js';
import { suspendPetHappiness } from './_happiness.js';

export const PET_SANCTUARY_SCHEMA_VERSION = 1;
export const PET_SANCTUARY_PAGE_SIZE = 24;
export const PET_SANCTUARY_LIST_LIMIT = 24;
export const PET_SANCTUARY_LIST_MAX_LIMIT = 48;

export type PetSanctuarySource = 'wild' | 'bred' | 'roster';

export type PetSanctuaryIndexEntry = {
    token: string;
    petId: string;
    name: string;
    nickname?: string;
    element?: string;
    rarity?: string;
    level: number;
    origin?: string;
    trait?: string;
    paletteVariantId?: string;
    storedAt: number;
    source: PetSanctuarySource;
};

export type PetSanctuaryItem = {
    schemaVersion: typeof PET_SANCTUARY_SCHEMA_VERSION;
    pet: Record<string, unknown>;
    page: number;
    storedAt: number;
    source: PetSanctuarySource;
};

type PetSanctuaryPage = {
    schemaVersion: typeof PET_SANCTUARY_SCHEMA_VERSION;
    page: number;
    entries: PetSanctuaryIndexEntry[];
};

type PetSanctuaryMeta = {
    schemaVersion: typeof PET_SANCTUARY_SCHEMA_VERSION;
    total: number;
    lastPage: number;
    revision: number;
};

export type PetSanctuaryFilters = {
    search?: string;
    element?: string;
    rarity?: string;
    origin?: string;
};

export type ListPetSanctuaryOptions = PetSanctuaryFilters & {
    cursor?: string;
    limit?: number;
    excludePetIds?: Iterable<string>;
    /** More words a search may match for an entry, beyond what the index stores. */
    extraText?: (entry: PetSanctuaryIndexEntry) => string;
};

export type PetSanctuaryListResult = {
    items: PetSanctuaryItem[];
    total: number;
    nextCursor: string | null;
};

const emptyMeta = (): PetSanctuaryMeta => ({
    schemaVersion: PET_SANCTUARY_SCHEMA_VERSION,
    total: 0,
    lastPage: 0,
    revision: 0,
});

const sanctuaryPrefix = (playerName: string) => `pet-sanctuary:${safeName(playerName)}`;
export const petSanctuaryMetaKey = (playerName: string) => `${sanctuaryPrefix(playerName)}:meta`;
const petSanctuaryPageKey = (playerName: string, page: number) => `${sanctuaryPrefix(playerName)}:page:${page}`;

export function petSanctuaryToken(playerName: string, petId: string): string {
    return createHash('sha256')
        .update(`pet-sanctuary-v1:${safeName(playerName)}:${petId}`)
        .digest('hex');
}

const petSanctuaryItemKeyFromToken = (playerName: string, token: string) => `${sanctuaryPrefix(playerName)}:item:${token}`;
export const petSanctuaryItemKey = (playerName: string, petId: string) => petSanctuaryItemKeyFromToken(playerName, petSanctuaryToken(playerName, petId));

function text(value: unknown, max = 96): string {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function finiteWhole(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : fallback;
}

function indexEntry(playerName: string, pet: Record<string, unknown>, storedAt: number, source: PetSanctuarySource): PetSanctuaryIndexEntry {
    const petId = text(pet.id);
    return {
        token: petSanctuaryToken(playerName, petId),
        petId,
        name: text(pet.name) || text(pet.templateId) || 'Companion',
        ...(text(pet.nickname) ? { nickname: text(pet.nickname) } : {}),
        ...(text(pet.element, 32) ? { element: text(pet.element, 32).toLowerCase() } : {}),
        ...(text(pet.rarity, 32) ? { rarity: text(pet.rarity, 32).toLowerCase() } : {}),
        level: Math.max(1, finiteWhole(pet.level, 1)),
        ...(text(pet.origin, 32) ? { origin: text(pet.origin, 32).toLowerCase() } : {}),
        ...(text(pet.trait, 64) ? { trait: text(pet.trait, 64) } : {}),
        ...(text(pet.paletteVariantId, 64) ? { paletteVariantId: text(pet.paletteVariantId, 64) } : {}),
        storedAt,
        source,
    };
}

function normalizedMeta(value: PetSanctuaryMeta | null): PetSanctuaryMeta {
    if (!value || value.schemaVersion !== PET_SANCTUARY_SCHEMA_VERSION) return emptyMeta();
    return {
        schemaVersion: PET_SANCTUARY_SCHEMA_VERSION,
        total: finiteWhole(value.total),
        lastPage: finiteWhole(value.lastPage),
        revision: finiteWhole(value.revision),
    };
}

function normalizedPage(value: PetSanctuaryPage | null, page: number): PetSanctuaryPage {
    return {
        schemaVersion: PET_SANCTUARY_SCHEMA_VERSION,
        page,
        entries: Array.isArray(value?.entries)
            ? value.entries.filter((entry) => entry && typeof entry.petId === 'string' && typeof entry.token === 'string').slice(0, PET_SANCTUARY_PAGE_SIZE)
            : [],
    };
}

type SanctuaryOps = [Extract<KvCasOp, { op: 'cas' | 'assert' }>, ...KvCasOp[]];
type SanctuaryChange = { item: PetSanctuaryItem; ops: SanctuaryOps };

/** Use the same guarded changes for standalone actions and for player-save commits. */
function sanctuarySaveProof([first, ...additionalOps]: SanctuaryOps): AtomicSaveTransaction {
    const { key, expected } = first;
    return first.op === 'assert'
        ? { key, expected, assertOnly: true, additionalOps }
        : { key, expected, value: first.value, additionalOps };
}

async function commitSanctuaryChange(store: KvLike, ops: SanctuaryOps) {
    if (!await store.compareSetMany?.(ops)) throw new Error('sanctuary-write-conflict');
}

// Before the newest page was opened every older page had to be full.
// Each recorded removal consumes two revisions relative to the net count
// (one for the deposit, one for the removal). Repairs can also advance the
// revision, so this bounds the gaps without scanning an uncapped archive.
function indexedTotal(meta: PetSanctuaryMeta, page: PetSanctuaryPage): number {
    if (page.page !== meta.lastPage) return meta.total;
    const priorCapacity = (page.page - 1) * PET_SANCTUARY_PAGE_SIZE;
    if (priorCapacity > meta.revision || meta.revision < meta.total) return meta.total;
    const possibleGaps = Math.floor((meta.revision - meta.total) / 2);
    const priorMinimum = Math.max(0, priorCapacity - possibleGaps);
    return Math.max(meta.total, priorMinimum + page.entries.length);
}

async function planSanctuaryDeposit(
    store: KvLike,
    playerNameRaw: string,
    pet: Record<string, unknown>,
    source: PetSanctuarySource,
    now: number,
    fromCarriedRoster = false,
): Promise<SanctuaryChange & { replayed: boolean }> {
    const playerName = safeName(playerNameRaw);
    const petId = text(pet.id);
    if (!playerName || !petId) throw new Error('invalid-sanctuary-pet');
    const itemKey = petSanctuaryItemKey(playerName, petId);
    const existing = await store.get<PetSanctuaryItem>(itemKey);
    const metaKey = petSanctuaryMetaKey(playerName);
    const storedMeta = await store.get<PetSanctuaryMeta>(metaKey);
    const meta = normalizedMeta(storedMeta);
    let pageNumber = Math.max(1, finiteWhole(existing?.page, meta.lastPage));
    let pageKey = petSanctuaryPageKey(playerName, pageNumber);
    let storedPage = await store.get<PetSanctuaryPage>(pageKey);
    let page = normalizedPage(storedPage, pageNumber);
    const counted = indexedTotal(meta, page);
    const indexed = page.entries.some(entry => entry.petId === petId);
    // An older transfer could leave two copies. Only the one in the player's
    // current locked save could have earned XP, changed gear or been renamed.
    const keepStored = existing !== null && !!existing.pet && !fromCarriedRoster;
    if (keepStored && indexed && pageNumber <= meta.lastPage && counted === meta.total) {
        return { item: existing, replayed: true, ops: [{ op: 'assert', key: itemKey, expected: existing }] };
    }
    if (indexed) page.entries = page.entries.filter(entry => entry.petId !== petId);
    if (page.entries.length >= PET_SANCTUARY_PAGE_SIZE) {
        pageNumber = Math.max(meta.lastPage, pageNumber) + 1;
        pageKey = petSanctuaryPageKey(playerName, pageNumber);
        // A previously emptied tail page may still have a stored row.
        storedPage = await store.get<PetSanctuaryPage>(pageKey);
        page = normalizedPage(storedPage, pageNumber);
        if (page.entries.length >= PET_SANCTUARY_PAGE_SIZE) throw new Error('sanctuary-page-conflict');
    }

    const item: PetSanctuaryItem = keepStored ? { ...existing, page: pageNumber } : {
        schemaVersion: PET_SANCTUARY_SCHEMA_VERSION,
        // The bond clock stops at the Sanctuary door. A stored pet is out of
        // `character.pets`, so it cannot be petted, fed or trained — decaying it
        // would charge the player for neglect they had no way to avoid. See
        // suspendPetHappiness. Every sanctuary write funnels through here, so no
        // caller (deposit, wild befriend, hatch-to-sanctuary) can miss it.
        pet: suspendPetHappiness(structuredClone(pet), now),
        page: pageNumber,
        storedAt: Math.max(0, Math.floor(now)),
        source,
    };
    page.entries.push(indexEntry(playerName, item.pet, item.storedAt, item.source));
    // A legacy deposit could save the page before advancing its metadata.
    // Count any recovered deposits in the revision as well as the total.
    const total = pageNumber > meta.lastPage
        ? counted + page.entries.length
        : Math.max(counted + (indexed ? 0 : 1), page.entries.length);
    const nextMeta: PetSanctuaryMeta = {
        schemaVersion: PET_SANCTUARY_SCHEMA_VERSION,
        total,
        lastPage: Math.max(meta.lastPage, pageNumber),
        revision: meta.revision + Math.max(1, total - meta.total),
    };
    return {
        item, replayed: Boolean(keepStored),
        ops: [
            { op: 'cas', key: itemKey, expected: existing, value: item },
            { op: 'cas', key: pageKey, expected: storedPage, value: page },
            { op: 'cas', key: metaKey, expected: storedMeta, value: nextMeta },
        ],
    };
}

/** Core storage primitive. Callers serialize it with the sanctuary meta lock. */
export async function storePetInSanctuaryCore(
    store: KvLike,
    playerNameRaw: string,
    pet: Record<string, unknown>,
    source: PetSanctuarySource,
    now = Date.now(),
): Promise<{ item: PetSanctuaryItem; replayed: boolean }> {
    const plan = await planSanctuaryDeposit(store, playerNameRaw, pet, source, now);
    await commitSanctuaryChange(store, plan.ops);
    return { item: plan.item, replayed: plan.replayed };
}

/** Include this deposit in the save that pays for the pet or removes it from the roster. */
export async function prepareSanctuaryDeposit(
    playerName: string,
    pet: Record<string, unknown>,
    source: PetSanctuarySource,
    now = Date.now(),
): Promise<{ item: PetSanctuaryItem; atomicProof: AtomicSaveTransaction }> {
    return withKvLock(petSanctuaryMetaKey(playerName), async () => {
        const plan = await planSanctuaryDeposit(kv, playerName, pet, source, now, source === 'roster');
        return { item: plan.item, atomicProof: sanctuarySaveProof(plan.ops) };
    }, { failClosed: true });
}

export async function getPetFromSanctuaryCore(store: KvLike, playerNameRaw: string, petId: string): Promise<PetSanctuaryItem | null> {
    const playerName = safeName(playerNameRaw);
    if (!playerName || !text(petId)) return null;
    return store.get<PetSanctuaryItem>(petSanctuaryItemKey(playerName, petId));
}

/** Every row one removal rewrites, worked out before anything is written. */
async function planSanctuaryRemoval(store: KvLike, playerNameRaw: string, petIdRaw: string): Promise<SanctuaryChange | null> {
    const playerName = safeName(playerNameRaw);
    const petId = text(petIdRaw);
    if (!playerName || !petId) return null;
    const itemKey = petSanctuaryItemKey(playerName, petId);
    const item = await store.get<PetSanctuaryItem>(itemKey);
    if (!item?.pet) return null;
    const pageNumber = Math.max(1, finiteWhole(item.page, 1));
    const pageKey = petSanctuaryPageKey(playerName, pageNumber);
    const storedPage = await store.get<PetSanctuaryPage>(pageKey);
    const page = normalizedPage(storedPage, pageNumber);
    const nextEntries = page.entries.filter((entry) => entry.petId !== petId);
    const nextPage = { ...page, entries: nextEntries };
    const remove: KvCasOp = { op: 'delete', key: itemKey, expected: item };
    // A legacy partial deposit may have written just the pet.
    if (nextEntries.length === page.entries.length) {
        return { item, ops: [{ op: 'assert', key: pageKey, expected: storedPage }, remove] };
    }
    const metaKey = petSanctuaryMetaKey(playerName);
    const storedMeta = await store.get<PetSanctuaryMeta>(metaKey);
    const meta = normalizedMeta(storedMeta);
    const beyondIndex = pageNumber > meta.lastPage;
    let lastPage = beyondIndex && nextEntries.length ? pageNumber : meta.lastPage;
    // Keep pagination bounded after a player releases the newest habitats.
    // Empty historical pages inside the collection are harmless, but an
    // empty tail should never force every future list request to scan it.
    if (pageNumber === lastPage && nextEntries.length === 0) {
        while (lastPage > 0) {
            lastPage -= 1;
            if (lastPage === 0) break;
            const prior = normalizedPage(await store.get<PetSanctuaryPage>(petSanctuaryPageKey(playerName, lastPage)), lastPage);
            if (prior.entries.length) break;
        }
    }
    // Removing an uncounted pet must not subtract one from the older pages.
    const counted = beyondIndex ? meta.total + page.entries.length : indexedTotal(meta, page);
    const total = Math.max(counted - 1, nextEntries.length);
    const nextMeta = { ...meta, total, lastPage, revision: meta.revision + 1 + (counted - meta.total) };
    return { item, ops: [
        { op: 'cas', key: pageKey, expected: storedPage, value: nextPage },
        remove,
        { op: 'cas', key: metaKey, expected: storedMeta, value: nextMeta },
    ] };
}

/** Reserve the exact indexed pet for the versioned save that adds it back to the roster. */
export async function prepareSanctuaryWithdrawal(playerName: string, petId: string): Promise<{
    item: PetSanctuaryItem;
    atomicProof: AtomicSaveTransaction;
} | null> {
    return withKvLock(petSanctuaryMetaKey(playerName), async () => {
        const plan = await planSanctuaryRemoval(kv, playerName, petId);
        if (!plan) return null;
        return { item: plan.item, atomicProof: sanctuarySaveProof(plan.ops) };
    }, { failClosed: true });
}

/** Core removal primitive. Callers serialize it with the sanctuary meta lock. */
export async function removePetFromSanctuaryCore(store: KvLike, playerNameRaw: string, petIdRaw: string): Promise<PetSanctuaryItem | null> {
    const plan = await planSanctuaryRemoval(store, playerNameRaw, petIdRaw);
    if (!plan) return null;
    await commitSanctuaryChange(store, plan.ops);
    return plan.item;
}

/** Remove a pet and commit `guard` in the same transaction. Nothing changes and
 * the answer is 'changed' when a guarded row moved. Same lock as above. */
export async function removePetFromSanctuaryGuardedCore(
    store: KvLike, playerNameRaw: string, petIdRaw: string, guard: readonly KvCasOp[],
): Promise<PetSanctuaryItem | 'changed' | null> {
    if (!store.compareSetMany) throw new Error('sanctuary-guard-unavailable');
    const plan = await planSanctuaryRemoval(store, playerNameRaw, petIdRaw);
    if (!plan) return null;
    const committed = await store.compareSetMany([...guard, ...plan.ops]);
    return committed ? plan.item : 'changed';
}

function cleanFilter(value: unknown): string {
    return text(value, 64).toLowerCase();
}

function matches(entry: PetSanctuaryIndexEntry, filters: ListPetSanctuaryOptions, excluded: Set<string>): boolean {
    if (excluded.has(entry.petId)) return false;
    const search = cleanFilter(filters.search);
    if (search) {
        const haystack = `${entry.name} ${entry.nickname ?? ''} ${entry.trait ?? ''} ${entry.element ?? ''} ${filters.extraText?.(entry) ?? ''}`.toLowerCase();
        if (!haystack.includes(search)) return false;
    }
    const element = cleanFilter(filters.element);
    if (element && element !== 'all' && entry.element !== element) return false;
    const rarity = cleanFilter(filters.rarity);
    if (rarity && rarity !== 'all' && entry.rarity !== rarity) return false;
    const origin = cleanFilter(filters.origin);
    if (origin && origin !== 'all' && entry.origin !== origin) return false;
    return true;
}

function parseCursor(cursor: unknown, lastPage: number): { page: number; offset: number } {
    const match = typeof cursor === 'string' ? /^(\d+):(\d+)$/.exec(cursor) : null;
    if (!match) return { page: lastPage, offset: 0 };
    return {
        page: Math.min(lastPage, Math.max(0, finiteWhole(match[1]))),
        offset: Math.min(PET_SANCTUARY_PAGE_SIZE, finiteWhole(match[2])),
    };
}

export async function listPetSanctuaryCore(
    store: KvLike,
    playerNameRaw: string,
    options: ListPetSanctuaryOptions = {},
): Promise<PetSanctuaryListResult> {
    const playerName = safeName(playerNameRaw);
    if (!playerName) return { items: [], total: 0, nextCursor: null };
    const meta = normalizedMeta(await store.get<PetSanctuaryMeta>(petSanctuaryMetaKey(playerName)));
    if (!meta.total || !meta.lastPage) return { items: [], total: 0, nextCursor: null };
    const limit = Math.max(1, Math.min(PET_SANCTUARY_LIST_MAX_LIMIT, finiteWhole(options.limit, PET_SANCTUARY_LIST_LIMIT)));
    const excluded = new Set(Array.from(options.excludePetIds ?? [], (id) => String(id)));
    let { page: pageNumber, offset } = parseCursor(options.cursor, meta.lastPage);
    const selected: PetSanctuaryIndexEntry[] = [];
    let nextCursor: string | null = null;

    while (pageNumber > 0 && selected.length < limit) {
        const page = normalizedPage(await store.get<PetSanctuaryPage>(petSanctuaryPageKey(playerName, pageNumber)), pageNumber);
        const newestFirst = [...page.entries].reverse();
        let index = offset;
        for (; index < newestFirst.length && selected.length < limit; index += 1) {
            const entry = newestFirst[index];
            if (matches(entry, options, excluded)) selected.push(entry);
        }
        if (selected.length >= limit) {
            nextCursor = index < newestFirst.length ? `${pageNumber}:${index}` : (pageNumber > 1 ? `${pageNumber - 1}:0` : null);
            break;
        }
        pageNumber -= 1;
        offset = 0;
    }

    const records = selected.length
        ? await store.mget<[PetSanctuaryItem]>(...selected.map((entry) => petSanctuaryItemKeyFromToken(playerName, entry.token)))
        : [];
    const items = records.filter((item): item is PetSanctuaryItem => Boolean(item?.pet));
    // `excludePetIds` hides the short-lived duplicate possible between the two
    // durable writes of a transfer. The authoritative stored count remains the
    // sanctuary meta total; carried ids that were never stored must not reduce it.
    return { items, total: meta.total, nextCursor };
}

export async function storePetInSanctuary(
    playerNameRaw: string,
    pet: Record<string, unknown>,
    source: PetSanctuarySource,
    now = Date.now(),
): Promise<{ item: PetSanctuaryItem; replayed: boolean }> {
    const playerName = safeName(playerNameRaw);
    if (!playerName) throw new Error('invalid-player-name');
    return withKvLock(petSanctuaryMetaKey(playerName), () => storePetInSanctuaryCore(kv, playerName, pet, source, now), { failClosed: true });
}

export async function getPetFromSanctuary(playerName: string, petId: string): Promise<PetSanctuaryItem | null> {
    return getPetFromSanctuaryCore(kv, playerName, petId);
}

/** Stored companions by id. A row whose pet id does not match is ignored. */
export async function storedSanctuaryItems(playerName: string, ids: string[]): Promise<Map<string, PetSanctuaryItem>> {
    const found = new Map<string, PetSanctuaryItem>();
    for (let offset = 0; offset < ids.length; offset += PET_SANCTUARY_LIST_MAX_LIMIT) {
        const page = ids.slice(offset, offset + PET_SANCTUARY_LIST_MAX_LIMIT);
        const records = await kv.mget<[PetSanctuaryItem]>(...page.map(id => petSanctuaryItemKey(playerName, id)));
        page.forEach((id, index) => {
            const item = records[index];
            if (item?.pet?.id === id) found.set(id, item);
        });
    }
    return found;
}

export async function storedSanctuaryPetIds(playerName: string, ids: string[]): Promise<string[]> {
    return [...(await storedSanctuaryItems(playerName, ids)).keys()];
}

export async function removePetFromSanctuary(playerNameRaw: string, petId: string): Promise<PetSanctuaryItem | null> {
    const playerName = safeName(playerNameRaw);
    if (!playerName) return null;
    return withKvLock(petSanctuaryMetaKey(playerName), () => removePetFromSanctuaryCore(kv, playerName, petId), { failClosed: true });
}

/** As above, but only while every `guard` row still holds. `guard` may be empty. */
export async function removePetFromSanctuaryGuarded(playerNameRaw: string, petId: string, guard: readonly KvCasOp[]): Promise<PetSanctuaryItem | 'changed' | null> {
    const playerName = safeName(playerNameRaw);
    if (!playerName) return null;
    return withKvLock(petSanctuaryMetaKey(playerName), () => removePetFromSanctuaryGuardedCore(kv, playerName, petId, guard), { failClosed: true });
}

export async function listPetSanctuary(playerName: string, options: ListPetSanctuaryOptions = {}): Promise<PetSanctuaryListResult> {
    return listPetSanctuaryCore(kv, playerName, options);
}
