// Player-specific art and music for the intro cinematic. Before 2026-12 every
// new player saw the same waterfall from the first frame, and nothing in the
// intro read their bloodline. Now the opening line plays over their own
// village's road, their bloodline art flares when Shiranui first speaks, and
// one song (VN_SCORE_TRACKS.intro) plays once, then their village's theme.
import { BLOODLINE_PRESENTATION } from "../character-creator/characterCreatorCopy";
import { villagePageImage } from "../../lib/village-page-image";
import type { VnScoreKey } from "../../lib/vn-cinematic-score";
import { readStarterWorldModel } from "../../../../shared/player-model-ref";

const VILLAGE_KEYS: Record<string, Exclude<VnScoreKey, "hollow" | "intro">> = {
    "Stormveil Village": "stormveil",
    "Ashen Leaf Village": "ashen",
    "Frostfang Village": "frostfang",
    "Moonshadow Village": "moonshadow",
};

/** The village's gate-and-road shot (storywide "threshold" scene). Villages
 * without one fall back to their village page art. */
export function introVillageSceneArt(village: string): string {
    const key = VILLAGE_KEYS[village];
    return key ? `/scenes/story/cinematic/storywide/${key}-threshold.webp` : villagePageImage(village);
}

/** The village's story theme, which takes over when the intro's song ends.
 * Unknown villages use Stormveil's, like the VN stage. */
export function introVillageScoreKey(village: string): VnScoreKey {
    return VILLAGE_KEYS[village] ?? "stormveil";
}

/** Full-body painted standee for the two starter looks (2026-12), so the
 * player stands in the scene instead of sitting in a framed portrait card.
 * Only when the portrait on screen IS that starter's: a player with their own
 * uploaded portrait keeps it. Art: public/intro-standees/, painted on flat
 * magenta and keyed (art-source/intro-standees/README.md). */
export function introStandeeFor(portrait: string): string | null {
    const starter = readStarterWorldModel(undefined, portrait);
    return starter ? `/intro-standees/${starter}.webp` : null;
}

/** The bloodline card art from the character creator, or "" when unknown. */
export function introBloodlineArt(bloodline: string | undefined): { src: string; alt: string } | null {
    const name = bloodline === "Blue Blade Eyes" ? "Ashen Eyes" : bloodline ?? "";
    const presentation = BLOODLINE_PRESENTATION[name];
    return presentation ? { src: presentation.image, alt: presentation.alt } : null;
}
