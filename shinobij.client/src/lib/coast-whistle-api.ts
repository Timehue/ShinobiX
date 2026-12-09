/*
 * The Tracked Whistle's two reads and one write (api/coast/_whistle.ts through
 * /api/coast/faction). Shared by the broker's whistle sheet, which blows it,
 * and the den in the coast world, where the hunter meets what answered.
 */
export type CoastWhistleSpecies = { id: string; name: string; rarity: string; element: string };
export type CoastWhistleTrail = {
    id: string; requestId: string; species: string; name: string; rarity: string; element: string;
    region: number; regionName: string; sector: number; sectorName: string; expiresAt: number; found: boolean;
};
export type CoastWhistleView = {
    whistles: number;
    regionOpen: number;
    regions: Array<{ region: number; name: string; open: boolean; species: CoastWhistleSpecies[] }>;
    trail: CoastWhistleTrail | null;
};

export const askCoastWhistle = (playerName: string, body: Record<string, unknown>) =>
    fetch("/api/coast/faction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName, ...body }) })
        .then(async response => ({ ok: response.ok, status: response.status, data: await response.json().catch(() => null) }));

/** "Rare, Water": the beast's rarity and element, capitalised. */
export const coastBeastKind = (beast: { rarity: string; element: string }) =>
    [beast.rarity, beast.element].filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(", ");

/** The time a trail goes cold, as the hunter's clock shows it. */
export const coastTrailCold = (expiresAt: number) => new Date(expiresAt).toLocaleTimeString(undefined, { timeStyle: "short" });
