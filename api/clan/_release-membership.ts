import { kv } from '../_storage.js';
import { invalidateClanDirectory } from '../clans/_clan-public-view.js';
import { clanBareSlug, clanRecordKey } from '../_utils.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { equipmentWithoutClanScroll } from './_clan-scroll-uses.js';
import { clanStandingReleasePatch } from './_member-release.js';

type ClanRecord = Record<string, unknown>;

/** Caller holds the clan lock. Leave and kick both release the same equipment,
 * standing and character flags. A no-longer-attached save is left alone. */
export async function releaseClanMembership(
    player: string, clan: string, record: ClanRecord | null, changes: ClanRecord,
) {
    const key = clanRecordKey(clan);
    const value = record && { ...record, ...clanStandingReleasePatch(record, player), ...changes };
    const together = typeof kv.compareSetMany === 'function';
    const left = await mutatePlayerSave<boolean>(player, ({ character }) => {
        if (clanBareSlug(String(character.clan ?? '')) !== clanBareSlug(clan)) {
            return { ok: true, value: false, character, write: false };
        }
        const equipment = equipmentWithoutClanScroll(character);
        return {
            ok: true, value: true,
            character: {
                ...character, clan: null, clanFounder: false, guardQueued: false,
                clanUpgradeLevels: null, clanDoctrine: null, clanBeastBoost: null,
                ...(equipment ? { equipment } : {}),
            },
            ...(together && record && value ? { clanRelease: { key, expected: record, value } } : {}),
        };
    });
    if (!left.ok && (!record || !left.code)) return left;
    // A departed or missing player may still have an obsolete roster entry.
    // The older single-key driver also reaches here after clearing the save.
    // Never replace changes made since the caller read the clan.
    if (record && value && (!together || !left.ok || !left.value)) {
        if (!await kv.compareSet(key, record, value)) {
            return { ok: false as const, status: 409, error: 'The roster changed. Reopen the hall to check membership.' };
        }
    }
    invalidateClanDirectory();
    return {
        ok: true as const,
        character: left.ok ? left.character : null,
        _saveVersion: left.ok ? left._saveVersion : 0,
    };
}
