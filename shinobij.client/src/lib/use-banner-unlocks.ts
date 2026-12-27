import { useEffect, useRef } from "react";
import { AVATAR_BANNERS, bannerProgress, type AvatarBannerId } from "../../../shared/avatar-banners";
import type { Character } from "../types/character";
import { gameToast } from "../components/GameToast";

/** Only announce new progress within a session. Returning players see their
 * existing collection in the profile without a burst of historical notices. */
export function useBannerUnlocks(character: Character | null | undefined, deferred: boolean) {
    const seen = useRef<{ name: string; ids: Set<AvatarBannerId> } | null>(null);
    const { name, storyProgress, serverTitles, weeklyBossKills, rankedWins, ranked2v2Wins, petRankedWins, rankedSeasonsWon } = character ?? {};
    useEffect(() => {
        if (!name) { seen.current = null; return; }
        const previous = seen.current?.name === name ? seen.current.ids : null;
        // Keep the previous evidence while a battle or story scene is covering the screen.
        if (deferred && previous) return;
        const record = { storyProgress, serverTitles, weeklyBossKills, rankedWins, ranked2v2Wins, petRankedWins, rankedSeasonsWon };
        const earned = AVATAR_BANNERS.filter(banner => bannerProgress(banner, record) === banner.goal);
        const unlocked = previous ? earned.filter(banner => !previous.has(banner.id)) : [];
        seen.current = { name, ids: new Set([...(previous ?? []), ...earned.map(banner => banner.id)]) };
        if (unlocked.length) {
            const names = unlocked.map(banner => banner.name).join(" · ");
            gameToast(`Avatar ${unlocked.length === 1 ? "banner" : "banners"} earned · ${names}. Equip in Profile.`, { kind: "success" });
        }
    }, [name, storyProgress, serverTitles, weeklyBossKills, rankedWins, ranked2v2Wins, petRankedWins, rankedSeasonsWon, deferred]);
}
