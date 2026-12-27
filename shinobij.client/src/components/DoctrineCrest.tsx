/*
 * Doctrine crest — the generated heraldic emblem for a clan's chosen doctrine,
 * shown wherever a doctrine appears (creation picker, hall, browse, rankings).
 * Falls back to a painted clan emblem for "none"/unknown so nothing ever renders empty.
 */
import type { ClanDoctrine } from "../lib/clan-doctrines";
import { GameArtIcon } from "./GameArtIcon";

// The largest slot in the hall is 26 CSS pixels, including in the picker.
const CRESTS: Partial<Record<ClanDoctrine, string>> = {
    warmonger: "/ui/menu-v1/clan-doctrine-warmonger.webp",
    merchant: "/ui/menu-v1/clan-doctrine-merchant.webp",
    scholars: "/ui/menu-v1/clan-doctrine-scholars.webp",
    medics: "/ui/menu-v1/clan-doctrine-medics.webp",
};

export function DoctrineCrest({ doctrine, size = 22 }: { doctrine?: ClanDoctrine; size?: number }) {
    const src = doctrine ? CRESTS[doctrine] : undefined;
    if (!src) return <GameArtIcon kind="clanHall" size={size} title={doctrine === "none" || !doctrine ? "No doctrine" : doctrine} />;
    return <img src={src} alt="" width={size} height={size} style={{ verticalAlign: "-0.28em", objectFit: "contain", display: "inline-block" }} />;
}
