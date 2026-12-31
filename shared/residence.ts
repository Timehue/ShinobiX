/** The server selects the residence. Future tiers can change the budget and scene independently. */
export const BASE_RESIDENCE = {
    style: 'courtyard', minutes: 300, xpLimit: 50, xpPerHour: 10, backgroundPercent: 50,
    stationTiers: {}, furniture: [], roamingSlots: 1, visitors: false,
} as const;
export const HOME_TIMEOUT_MS = 90_000;
export const HOME_UNIT = 3_600_000 * 100;
export const HOME_SKILLS = ['pet', 'vanguard', 'healer', 'petTamer', 'hunter', 'mining', 'harvesting', 'fishing', 'jutsu'] as const;
export type HomeSkill = typeof HOME_SKILLS[number];
export type HomeTarget = { skill: HomeSkill; id: string };
export type HomeRow = HomeTarget & { elapsed: number; earned: number; fraction: number; levels: number };
export type HomeLease = HomeTarget & {
    owner: string; cursor: number; hidden: boolean; paused: boolean;
};
export type HomeProgress = {
    day: string; elapsed: number; earned: number; rows: HomeRow[]; active: HomeLease | null;
    guide: number; gathered: Record<string, number>;
};
export const homeDay = (now: number) => new Date(now).toISOString().slice(0, 10);
export function homeProgress(saved: HomeProgress | undefined, now: number): HomeProgress {
    if (saved?.day === homeDay(now)) return saved;
    return { day: homeDay(now), elapsed: 0, earned: 0, rows: [], active: null,
        guide: saved?.guide ?? 0, gathered: saved?.gathered ?? {} };
}
/** Idle check-ins live beside the save (api/village/_home-visit.ts), so a save
 * refresh can carry an older Home than the last check-in reply. Keep the newer. */
export function latestHome(saved: HomeProgress | undefined, reply: HomeProgress | undefined): HomeProgress | undefined {
    if (!saved || !reply) return reply ?? saved;
    if (reply.active) return reply;
    if (saved.day !== reply.day) return saved.day > reply.day ? saved : reply;
    return saved.elapsed > reply.elapsed ? saved : reply;
}
export const sameTarget = (a: HomeTarget, b: HomeTarget) => a.skill === b.skill && a.id === b.id;
export const homeRate = (hidden: boolean) => BASE_RESIDENCE.xpPerHour * (hidden ? BASE_RESIDENCE.backgroundPercent : 100);
export const homeRemaining = (progress: HomeProgress) => Math.max(0, BASE_RESIDENCE.minutes * 60_000 - progress.elapsed);
export function homeTrainingBusy(character: Record<string, unknown>, skill: 'pet' | 'jutsu', id: string, now = Date.now()) {
    const home = character.residence as HomeProgress | undefined;
    const lease = home?.active;
    return !!lease && home?.day === homeDay(now) && now - lease.cursor <= HOME_TIMEOUT_MS
        && lease.id === id && lease.skill === skill;
}
