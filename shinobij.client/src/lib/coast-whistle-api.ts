/*
 * The Tracked Whistle's two reads and one write (api/coast/_whistle.ts through
 * /api/coast/faction). Shared by the broker's whistle sheet, which blows it,
 * and the den in the coast world, where the hunter meets what answered.
 */
import { isCoastSector } from "../../../shared/world-maps";

export type CoastWhistleSpecies = { id: string; name: string; rarity: string; element: string };
export type CoastWhistleTrail = {
    id: string; requestId: string; species: string; name: string; rarity: string; element: string;
    region: number; regionName: string; sector: number; sectorName: string; expiresAt: number; found: boolean;
};
export type CoastWhistleView = {
    serverNow?: number;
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

/** Read a whole hunting book or leave the last action unconfirmed. In
 * particular a truncated 200 response is never evidence of a paid trail. */
export function readCoastWhistleView(raw: unknown): CoastWhistleView | null {
    if (!raw || typeof raw !== "object") return null;
    const view = raw as CoastWhistleView;
    if (!Number.isSafeInteger(view.whistles) || view.whistles < 0 || !Number.isSafeInteger(view.regionOpen) || view.regionOpen < 0
        || (view.serverNow !== undefined && (!Number.isSafeInteger(view.serverNow) || view.serverNow < 0))
        || !Array.isArray(view.regions) || !view.regions.length
        || !view.regions.every((region, index) => region && region.region === index + 1
            && typeof region.name === "string" && region.name.trim() && region.open === (region.region <= view.regionOpen) && Array.isArray(region.species)
            && region.species.every((beast: CoastWhistleSpecies) => beast && typeof beast.id === "string" && beast.id.trim()
                && typeof beast.name === "string" && beast.name.trim()
                && typeof beast.rarity === "string" && typeof beast.element === "string"))) return null;
    const trail = view.trail;
    if (trail !== null && (!trail || ![trail.id, trail.requestId, trail.species, trail.name, trail.regionName, trail.sectorName]
        .every(text => typeof text === "string" && text.trim()) || typeof trail.found !== "boolean"
        || typeof trail.rarity !== "string" || typeof trail.element !== "string" || !isCoastSector(trail.sector)
        || !view.regions.some(region => region.region === trail.region)
        || !Number.isFinite(new Date(trail.expiresAt).getTime()) || !Number.isSafeInteger(trail.expiresAt) || trail.expiresAt <= 0)) return null;
    return view;
}
