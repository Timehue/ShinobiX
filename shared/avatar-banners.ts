/** A banner is a free portrait ornament. The save stores only the worn id.
 * Eligibility is derived from existing permanent records, including old saves.
 * The profile endpoint passes the stored character, never a request payload.
 */
type BannerRecord = {
    storyProgress?: unknown;
    serverTitles?: unknown;
    weeklyBossKills?: unknown;
    rankedWins?: unknown;
    ranked2v2Wins?: unknown;
    petRankedWins?: unknown;
    rankedSeasonsWon?: unknown;
    avatarBanner?: unknown;
};

export const AVATAR_BANNERS = [
    { id: 'lantern', name: 'Lantern Row', group: 'Village', requirement: 'Available to every shinobi.', goal: 1 },
    { id: 'first-light', name: 'First Light', group: 'Story', requirement: 'Finish your first village story chapter.', goal: 1 },
    { id: 'daybreak', name: 'Ninefold Dawn', group: 'Story', requirement: 'Finish all nine village story chapters.', goal: 9 },
    { id: 'pact', name: 'Shrine Keeper', group: 'Story', requirement: 'Earn Pactbound in The First Pact.', goal: 1 },
    { id: 'sunken-court', name: 'Sunken Court', group: 'Story', requirement: 'Seal the fourth age in Echoes of War.', goal: 1 },
    { id: 'fang', name: 'Iron Fang', group: 'Bosses', requirement: 'Receive a Weekly Boss reward.', goal: 1 },
    { id: 'hunt', name: 'Winter Hunt', group: 'Bosses', requirement: 'Earn Weekly Boss rewards in five different weeks.', goal: 5 },
    { id: 'steel', name: 'Twin Blades', group: 'Ranked', requirement: 'Win a ranked 1v1 or 2v2 battle.', goal: 1 },
    { id: 'wild', name: 'Wild Standard', group: 'Ranked', requirement: 'Win a ranked pet battle.', goal: 1 },
    { id: 'crown', name: 'Season Crown', group: 'Ranked', requirement: 'Finish a ranked season in first place.', goal: 1 },
] as const;

export type AvatarBanner = typeof AVATAR_BANNERS[number];
export type AvatarBannerId = AvatarBanner['id'];

const byId = new Map<string, AvatarBanner>(AVATAR_BANNERS.map(banner => [banner.id, banner]));

export function avatarBannerById(id: unknown): AvatarBanner | undefined {
    return typeof id === 'string' ? byId.get(id) : undefined;
}

function count(value: unknown): number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/** Number of credited steps, capped at the goal for the profile's progress display. */
export function bannerProgress(banner: AvatarBanner, record: BannerRecord): number {
    switch (banner.id) {
        case 'lantern': return 1;
        case 'first-light':
        case 'daybreak': return Math.min(banner.goal, count(record.storyProgress));
        case 'pact':
        case 'sunken-court': {
            const title = banner.id === 'pact' ? 'Pactbound' : 'Chronicler of the Sunken Court';
            return Number(Array.isArray(record.serverTitles) && record.serverTitles.includes(title));
        }
        case 'fang':
        case 'hunt': {
            const kills = record.weeklyBossKills;
            if (!kills || typeof kills !== 'object' || Array.isArray(kills)) return 0;
            const weeks = Object.values(kills).filter(id => typeof id === 'string' && id.trim());
            return Math.min(banner.goal, weeks.length);
        }
        case 'steel': return Number(count(record.rankedWins) > 0 || count(record.ranked2v2Wins) > 0);
        case 'wild': return Number(count(record.petRankedWins) > 0);
        case 'crown': return Number(count(record.rankedSeasonsWon) > 0);
    }
}

/** Resolve only against a full, authoritative character, before any public projection. */
export function equippedAvatarBanner(record: BannerRecord): AvatarBannerId | '' {
    const banner = avatarBannerById(record.avatarBanner);
    return banner && bannerProgress(banner, record) === banner.goal ? banner.id : '';
}
