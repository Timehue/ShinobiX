/** All three contributions share a single month. Move them together on the first new credit. */
export const CLAN_CONTRIB_FIELDS = ['clanBattleContrib', 'clanEventContrib', 'clanMissionContrib'] as const;
export type ClanContribField = typeof CLAN_CONTRIB_FIELDS[number];
export type ClanContribCounters = Record<ClanContribField, number> & { clanContribMonth: string };

const count = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

/**
 * The character's counters for `month` (YYYY-MM). Returns null when the stored
 * stamp is a LATER month: a late settlement from last month must not pull the
 * counters back to it.
 */
export function clanContribForMonth(character: Record<string, unknown>, month: string): ClanContribCounters | null {
    const stored = typeof character.clanContribMonth === 'string' ? character.clanContribMonth : '';
    if (stored > month) return null;
    const same = stored === month;
    return {
        clanBattleContrib: same ? count(character.clanBattleContrib) : 0,
        clanEventContrib: same ? count(character.clanEventContrib) : 0,
        clanMissionContrib: same ? count(character.clanMissionContrib) : 0,
        clanContribMonth: month,
    };
}

/** Fields to spread onto the character to add `amount` to one counter in `month`. */
export function addClanContrib(
    character: Record<string, unknown>,
    field: ClanContribField,
    month: string,
    amount = 1,
): Partial<ClanContribCounters> {
    const current = clanContribForMonth(character, month);
    if (!current) return {};
    return { ...current, [field]: current[field] + Math.max(0, Math.floor(amount)) };
}

export const currentClanContribMonth = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

/**
 * The lifetime mission count after one more completion. The exam and the
 * mission gates read max(totalMissionsCompleted, clanMissionContrib)
 * (api/exams/_pass.ts), because old saves kept their only mission history in
 * clanMissionContrib. A month roll now zeroes that counter, so every mission
 * writer folds it into the lifetime total first, or such a save would lose its
 * exam progress on its first mission of a new month.
 */
export function nextMissionTotal(character: Record<string, unknown>): number {
    return Math.max(count(character.totalMissionsCompleted), count(character.clanMissionContrib)) + 1;
}
