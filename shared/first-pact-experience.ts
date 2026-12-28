import type { JourneyMember } from './first-pact-journey.js';

/** Travel levels use the companion growth curve. XP on a member is the
 * remainder within its current level, including for pre-XP saves (zero). */
export function journeyLevelXp(level: number) {
    return 50 * level * (level - 1);
}

export function journeyNextXp(level: number) {
    return 100 * level;
}

export function journeyMemberXp(member: Pick<JourneyMember, 'level' | 'xp'>) {
    return Number.isSafeInteger(member.xp)
        ? Math.min(journeyNextXp(member.level) - 1, Math.max(0, member.xp!)) : 0;
}

export type JourneyExperience = {
    key: string;
    from: number;
    to: number;
    before: number;
    after: number;
    gained: number;
    bonus: number;
    limit: number;
};

export function journeyTrainingLimit(routeLevel: number, champion: boolean) {
    // Leave room to train before a tough match. The last level belongs to
    // the final sitting, even for a companion that trained on every road.
    return Math.min(champion ? 100 : 99, routeLevel + 3);
}

export function earnJourneyExperience(
    member: JourneyMember, limit: number, shared: number, fighting: number,
): JourneyExperience | undefined {
    const before = journeyMemberXp(member);
    const from = member.level;
    if (from >= limit) return;
    const room = journeyLevelXp(limit) - journeyLevelXp(from) - before;
    const gained = Math.min(room, shared + fighting);
    if (gained <= 0) return;
    let to = from, after = before + gained;
    while (to < limit && after >= journeyNextXp(to)) {
        after -= journeyNextXp(to);
        to++;
    }
    return { key: member.key, from, to, before, after, gained, bonus: Math.max(0, gained - shared), limit };
}

export function applyJourneyExperience(members: JourneyMember[], gains: readonly JourneyExperience[]) {
    if (!gains.length) return members;
    return members.map(member => {
        const gain = gains.find(row => row.key === member.key);
        if (!gain) return member;
        const trained = { ...member, level: gain.to };
        if (gain.after) trained.xp = gain.after;
        else delete trained.xp;
        return trained;
    });
}

/** What each companion keeps of a wild bout's XP, by how many of the party entered it. */
export const WILD_XP_SHARE = [1, .6, .45, .36, .3, .26] as const;

export function wildJourneyExperience(member: JourneyMember, limit: number, wildLevel: number, rare: boolean, entered = 1) {
    // Most wild bouts pay about half a bar. A stronger animal is worth more, up to
    // five levels above the companion, and a pact earns the same XP as a knockout.
    const level = Math.max(1, Math.min(member.level + 5, wildLevel));
    const share = WILD_XP_SHARE[Math.min(WILD_XP_SHARE.length, Math.max(1, entered)) - 1];
    return earnJourneyExperience(member, limit, 0, Math.round((rare ? 85 : 60) * level * share));
}

/** What a companion fighting alone would earn from an animal whose level is already known. */
export function wildLevelForecast(member: JourneyMember, limit: number, rare: boolean, wildLevel: number) {
    const gain = wildJourneyExperience(member, limit, wildLevel, rare);
    return { level: wildLevel, xp: gain?.gained ?? 0, levelUp: !!gain && gain.to > member.level, above: wildLevel - member.level };
}
