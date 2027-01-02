import { kv } from '../../_storage.js';
import { clanRecordKey, safeName } from '../../_utils.js';

// Clan pet-escort offers. Each active offer is a single KV key with a 1h TTL
// so offers naturally expire if the Pet Tamer doesn't refresh. Storage shape
// is minimal — the key itself encodes clan + Pet Tamer; the value is just a
// timestamp for display.

export const OFFER_TTL_S = 60 * 60;

function escortKey(clanName: string, petTamerName: string): string {
    return `clan-pet-escort:${clanName.toLowerCase()}:${petTamerName.toLowerCase()}`;
}

function escortPrefix(clanName: string): string {
    return `clan-pet-escort:${clanName.toLowerCase()}:`;
}

export async function offerEscort(clanName: string, petTamerName: string): Promise<void> {
    await kv.set(escortKey(clanName, petTamerName), { offeredAt: Date.now() }, { ex: OFFER_TTL_S });
}

export async function cancelEscort(clanName: string, petTamerName: string): Promise<void> {
    await kv.del(escortKey(clanName, petTamerName));
}

/** Offering and serving an escort require an active seat in the same clan. */
export function escortRoster(clan: Record<string, unknown> | null): Set<string> {
    const members = Array.isArray(clan?.members) ? clan.members : [];
    return new Set(members.map(member => safeName(String(member?.name ?? ''))).filter(Boolean));
}

export async function listActiveEscorters(clanName: string): Promise<string[]> {
    try {
        const prefix = escortPrefix(clanName);
        const keys = (await kv.keys(`${prefix}*`)).filter(key => key.startsWith(prefix) && key.length > prefix.length);
        if (keys.length === 0) return [];
        const names = keys.map(key => key.slice(prefix.length));
        // Read the offer versions with the roster and players. A cancellation
        // during enumeration must not count, and cleanup must spare fresh offers.
        const [clan, ...rows] = await kv.mget<Record<string, unknown>[]>(
            clanRecordKey(clanName), ...names.map(name => `save:${name}`), ...keys,
        );
        const members = escortRoster(clan);
        const valid: string[] = [];
        await Promise.all(names.map(async (name, i) => {
            const offer = rows[names.length + i];
            if (!offer) return;
            const character = rows[i]?.character as Record<string, unknown> | undefined;
            if (members.has(name) && character?.profession === 'petTamer'
                && typeof character.clan === 'string' && character.clan.toLowerCase() === clanName.toLowerCase()) {
                valid.push(name);
            } else {
                await kv.delIfEqual(keys[i], offer).catch(() => false);
            }
        }));
        return valid;
    } catch {
        return [];
    }
}
