import { activeCarriedPets } from '../_entitlements.js';
import { kv, type KvCasOp } from '../_storage.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { withoutUnbackedPetUnlocks } from '../pet/_pet-unlocks.js';
import { listPetSanctuary, petSanctuaryItemKey, PET_SANCTUARY_LIST_LIMIT, PET_SANCTUARY_LIST_MAX_LIMIT, storedSanctuaryItems, type PetSanctuaryItem } from '../pet/_sanctuary.js';
import { courtPartyKeys, type JourneyProgress, type JourneyStoragePage } from '../../shared/first-pact-journey.js';
import { journeyChoice } from './_journey-party.js';

type SavePet = Record<string, unknown>;
/** `items` holds the rows exactly as read, by party key, so a battle can assert them. */
type Stored = { pets: SavePet[]; items: Map<string, PetSanctuaryItem> };
const OWNED = 'owned:';
/** The ordinary keys, plus room for the few companions a request names itself. */
const ATTACH_LIMIT = PET_SANCTUARY_LIST_MAX_LIMIT + 16;

/** Sanctuary companions travel in memory beside the character, never inside it.
 *  Nothing that saves or answers with the character can carry them along. */
const stored = new WeakMap<object, Stored>();

const carriedPets = (character: SavePet): SavePet[] => (Array.isArray(character.pets) ? character.pets as SavePet[] : [])
    .filter(pet => !!pet && typeof pet === 'object');

/** Every companion that may travel: carried, preserved overflow, then stored. Carried wins. */
export function journeyPets(character: SavePet): SavePet[] {
    const seen = new Set<string>();
    return [...activeCarriedPets<SavePet>(character), ...carriedPets(character), ...(stored.get(character)?.pets ?? [])]
        .filter(pet => {
            const id = String(pet.id ?? '');
            if (!id || seen.has(id)) return false;
            seen.add(id);
            return true;
        });
}

/** Resting in the Sanctuary right now, and not also in the carried roster. */
export function isStoredCompanion(character: SavePet, key: string): boolean {
    return !!stored.get(character)?.items.has(key) && !carriedPets(character).some(pet => OWNED + pet.id === key);
}

function attach(character: SavePet, pets: SavePet[], items: Stored['items']): SavePet {
    const copy = { ...character };
    // Gear sold while its wearer was stored must not come back on the road.
    stored.set(copy, { pets: pets.map(pet => withoutUnbackedPetUnlocks(pet, character)), items });
    return copy;
}

/**
 * Copy of the character with the named Sanctuary companions attached in memory.
 * Only this player's own rows are read, and the browser supplies nothing but ids.
 *
 * Call it last and hand the result straight to the reader: spreading the
 * character afterwards loses the companions. Never save the copy or return it.
 *
 * `recheck` reads the save once more for a companion found in neither place. A
 * withdrawal can land between the caller's save read and the Sanctuary read.
 */
export async function withStoredCompanions(playerName: string, character: SavePet, keys: Iterable<unknown>,
    options: { recheck?: boolean } = {}): Promise<SavePet> {
    const carried = new Set(carriedPets(character).map(pet => OWNED + pet.id));
    const wanted = new Set<string>();
    for (const key of keys) {
        if (wanted.size >= ATTACH_LIMIT) break;
        if (typeof key === 'string' && key.startsWith(OWNED) && key.length > OWNED.length
            && key.length <= OWNED.length + 96 && !carried.has(key)) wanted.add(key);
    }
    // Nearly every player carries the whole party, and pays for no read here.
    if (!wanted.size) return character;
    const found = await storedSanctuaryItems(playerName, [...wanted].map(key => key.slice(OWNED.length)));
    // Companions attached earlier stay; the ones named now are always read fresh.
    const before = stored.get(character);
    const pets = (before?.pets ?? []).filter(pet => !wanted.has(OWNED + pet.id));
    const items = new Map([...(before?.items ?? [])].filter(([key]) => !wanted.has(key)));
    for (const [id, item] of found) {
        pets.push(item.pet);
        items.set(OWNED + id, item);
    }
    if (options.recheck && found.size < wanted.size) {
        const latest = await kv.get<{ character?: SavePet }>('save:' + playerName);
        for (const pet of carriedPets(latest?.character ?? {})) {
            const key = OWNED + pet.id;
            if (wanted.has(key) && !items.has(key)) pets.push(pet);
        }
    }
    return attach(character, pets, items);
}

/** Keys an ordinary reply needs. At most 48, so one read. Travelers come first, so the cut never drops one. */
export function journeyStorageKeys(j: JourneyProgress): string[] {
    const used = [...j.members].reverse()
        .filter(member => member.xp || member.roadWins || member.allocation || member.useGear || member.useTrait)
        .map(member => member.key);
    const keys = [...j.party, ...courtPartyKeys(j), j.lastWild?.recruit, ...(j.camp?.favorites ?? []), ...used]
        .filter((key): key is string => typeof key === 'string' && key.startsWith(OWNED));
    return [...new Set(keys)].slice(0, PET_SANCTUARY_LIST_MAX_LIMIT);
}

/** Assert the Sanctuary rows a team was built from, so a release or withdrawal cannot
 *  slip in before the battle commits. Carried companions are covered by the save's own assert. */
export function storedCompanionAsserts(playerName: string, character: SavePet, keys: readonly string[]): KvCasOp[] {
    const items = stored.get(character)?.items;
    return [...new Set(keys)].flatMap((key): KvCasOp[] => {
        const item = isStoredCompanion(character, key) ? items?.get(key) : undefined;
        return item ? [{ op: 'assert', key: petSanctuaryItemKey(playerName, key.slice(OWNED.length)), expected: item }] : [];
    });
}

/** Lets a search for "sage" find companions whose index entry has no role. */
const roleByName = new Map(Object.values(PET_CATALOG).map(pet => [String(pet.name), String(pet.role ?? 'defender')]));

/** One page of the Sanctuary for the bowls, newest first. Read-only. */
export async function listJourneyStorage(playerName: string, character: SavePet, body: Record<string, unknown>): Promise<JourneyStoragePage> {
    const page = await listPetSanctuary(playerName, {
        limit: PET_SANCTUARY_LIST_LIMIT,
        cursor: typeof body.cursor === 'string' ? body.cursor.slice(0, 32) : undefined,
        search: typeof body.search === 'string' ? body.search.slice(0, 64) : undefined,
        excludePetIds: carriedPets(character).map(pet => String(pet.id ?? '')),
        extraText: entry => roleByName.get(entry.name) ?? '',
    });
    const traveler = attach(character, page.items.map(item => item.pet), new Map(page.items.map(item => [OWNED + item.pet.id, item])));
    return {
        stored: stored.get(traveler)!.pets.flatMap(pet => journeyChoice(traveler, pet) ?? []),
        total: page.total, nextCursor: page.nextCursor,
    };
}
