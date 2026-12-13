/** Keep replaced fixed-path badge art out of stale last-known-good image caches. */
export const ACHIEVEMENT_ART_REVISION = "20261212-bold-ink";

export function achievementBadgeSrc(id: string): string {
    const path = `/badges/${id}.webp`;
    return `${path}?v=${ACHIEVEMENT_ART_REVISION}`;
}
