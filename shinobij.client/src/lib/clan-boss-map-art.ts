/**
 * The Clan Bosses' world-map walk sheets: four equal frames in one row, a
 * shared bottom-centre foot anchor, the same format as the world bosses'
 * (public/world-boss/*-walk-v1.webp). Brief: docs/clan-boss-walk-art-brief.md.
 *
 * A boss listed here paces its operation sector (lib/world-boss-patrol
 * clanBossPatrol); one without a sheet stands on its spot in its idle battle
 * painting, because sliding a still painting across the board reads as a
 * cutout. The nine tailed beasts have sheets too (public/clan-boss/<id>-walk-v1),
 * painted by Codex on 2026-12-02; every sheet's .txt spec says it faces left.
 */
import { TAILED_BEAST_IDS } from "../../../shared/tailed-beast-art";

export type ClanBossWalkSheet = Readonly<{ sheet: string; facing: "left" | "right" }>;

const leftSheet = (id: string): ClanBossWalkSheet => ({ sheet: `/clan-boss/${id}-walk-v1.webp`, facing: "left" });

export const CLAN_BOSS_WALK_SHEETS: Readonly<Record<string, ClanBossWalkSheet>> = Object.fromEntries(
    ["oni-warlord", "abyss-leviathan", "fallen-kage", "stone-golem", ...TAILED_BEAST_IDS]
        .map((id) => [id, leftSheet(id)]),
);

export function clanBossWalkSheet(bossId: string): ClanBossWalkSheet | null {
    return Object.hasOwn(CLAN_BOSS_WALK_SHEETS, bossId) ? CLAN_BOSS_WALK_SHEETS[bossId]! : null;
}
