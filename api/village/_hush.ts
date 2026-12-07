import { kv, type KvLike } from '../_storage.js';
import { safeName } from '../_utils.js';
import { readPublicPlayerIndex } from '../player/_public-index-store.js';
import { earnedHushCandidates, normalizeHushSeats, leadershipVillageKey, type HushCandidate } from '../../shared/village-hush.js';
import { elderVillageKey } from './_elders.js';
import { elderCouncilKey, seatedKageOf } from './_elder-council.js';
import { normalizeElderAppointees } from '../../shared/village-elders.js';
import { withHushSeatField } from './_hush-seat-field.js';
import { isNpcVillage } from '../../shared/npc-village.js';
import { npcVillageHush } from '../_npc-war-roster.js';

type Store = Pick<KvLike, 'get'>;

/**
 * The seated Kage and the sitting Elders, as slugs. Reads the stored council
 * as it stands: an Anbu read never runs an Elder election. A village whose
 * council row was never written keeps the one legacy Kage-picked seat that
 * resolveElderCouncil will carry over, so that Elder counts here too.
 */
export async function villageLeaders(village: string, store: Store = kv): Promise<Set<string>> {
    const [kage, council] = await Promise.all([
        seatedKageOf(village, store),
        store.get<{ version?: unknown; seats?: unknown }>(elderCouncilKey(village)),
    ]);
    const seats = council?.version === 1
        ? normalizeElderAppointees(council.seats)
        : normalizeElderAppointees((await store.get<{ elderAppointees?: unknown }>(elderVillageKey(village)))?.elderAppointees).slice(0, 1);
    return new Set([kage, ...seats.map(name => safeName(name))].filter(Boolean));
}

export async function readVillageHush(village: string, snapshot?: Record<string, unknown>, store: Store = kv, indexedCandidates?: HushCandidate[]): Promise<{ appointed: [string, string, string]; earned: string[]; members: string[] }> {
    // Cinderhold appoints nobody: its Anbu are its roster Commanders, Elites
    // and Jonin (api/_npc-war-roster.ts), so its garrisons always have defenders.
    if (isNpcVillage(village)) return npcVillageHush();
    const [state, leaders] = await Promise.all([
        withHushSeatField(snapshot ?? await store.get<Record<string, unknown>>(elderVillageKey(village))),
        villageLeaders(village, store),
    ]);
    const validMember = async (name: string) => {
        // The Kage and the Elders hold higher offices. An Anbu seat one of them
        // was appointed to, or would earn, stays empty for them, the way an
        // Elder seat does for the Kage (validElderSeats).
        if (!name || leaders.has(safeName(name))) return '';
        const save = await store.get<{ character?: { village?: string } }>(`save:${safeName(name)}`);
        return save?.character && leadershipVillageKey(save.character.village) === leadershipVillageKey(village) ? name : '';
    };
    const appointed = await Promise.all(normalizeHushSeats(state?.hushAppointees).map(validMember)) as [string, string, string];
    // The public index is server-written and cheaply read as a hash. Old index
    // entries get a one-time backfill from saves for the new monthly fields.
    const candidates = indexedCandidates ?? (store === kv ? [...(await readPublicPlayerIndex({ backfill: true, logContext: 'hush-roster' })).entries.values()] : []);
    const eligible = earnedHushCandidates(candidates, village, appointed, new Date(Date.now()).toISOString().slice(0, 7), candidates.length);
    const earned: string[] = [];
    // A moved/deleted player must not occupy a seat or block the next eligible member.
    for (let offset = 0; offset < eligible.length && earned.length < 7; offset += 7) {
        earned.push(...(await Promise.all(eligible.slice(offset, offset + 7).map(player => validMember(player.name)))).filter(Boolean).slice(0, 7 - earned.length));
    }
    return { appointed, earned, members: [...appointed.filter(Boolean), ...earned] };
}
