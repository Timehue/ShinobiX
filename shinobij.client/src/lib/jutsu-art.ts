import { CLAN_JUTSU_ID } from "../../../shared/clan-jutsu";
import { builtInJutsuIds, starterJutsus } from "../data/jutsu";
import { legacyJutsuArt } from "./legacy-jutsu-id";

// Resolve at display time. Sealed fights can omit artwork and returning saves
// can still carry earlier URLs. Custom techniques keep their own uploads.
const expansionArt = new Map(starterJutsus
    .filter(j => j.image?.startsWith("/jutsu/global/"))
    .map(j => [j.id, j.image + "?v=ink1"]));

export function jutsuArtSrc(id: string, customImage?: string): string {
    if (builtInJutsuIds.has(id) || id === CLAN_JUTSU_ID) {
        return expansionArt.get(id) ?? `/jutsu/ink/${id}.avif`;
    }
    return legacyJutsuArt(id) || customImage || "";
}
