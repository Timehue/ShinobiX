// Player-specific art and music for the intro cinematic. Before 2026-12 every
// new player saw the same waterfall from the first frame, and nothing in the
// intro read their bloodline. Now the opening is the film for their starter
// look (introShots.ts), their bloodline art flares when Shiranui first speaks,
// and one song (VN_SCORE_TRACKS.intro) plays once, then their village's theme.
import { BLOODLINE_PRESENTATION } from "../character-creator/characterCreatorCopy";
import type { VnScoreKey } from "../../lib/vn-cinematic-score";

const VILLAGE_KEYS: Record<string, Exclude<VnScoreKey, "hollow" | "intro">> = {
    "Stormveil Village": "stormveil",
    "Ashen Leaf Village": "ashen",
    "Frostfang Village": "frostfang",
    "Moonshadow Village": "moonshadow",
};

/** The village's story theme, which takes over when the intro's song ends.
 * Unknown villages use Stormveil's, like the VN stage. */
export function introVillageScoreKey(village: string): VnScoreKey {
    return VILLAGE_KEYS[village] ?? "stormveil";
}

/** The bloodline card art from the character creator, or "" when unknown. */
export function introBloodlineArt(bloodline: string | undefined): { src: string; alt: string } | null {
    const name = bloodline === "Blue Blade Eyes" ? "Ashen Eyes" : bloodline ?? "";
    const presentation = BLOODLINE_PRESENTATION[name];
    return presentation ? { src: presentation.image, alt: presentation.alt } : null;
}
