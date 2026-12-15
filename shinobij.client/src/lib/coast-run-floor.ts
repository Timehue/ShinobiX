/*
 * Where each step of an expedition happens on its painted floors. A run has one
 * floor per act; at any moment one painted spot is "lit", and walking to it
 * offers that step's choices. The server still runs the expedition: this only
 * says where to stand.
 */
import type { CoastStation } from "../../../shared/coast-world-rules";
import type { CoastExpeditionStage } from "../../../shared/coast-expeditions";

import type { CoastWorld } from "./quest-lines-api";

export type CoastRoomClue = {
    floor: number;
    station: string;
    examine: () => Promise<{ text: string; order?: boolean }>;
};

/**
 * The building an expedition is entered from, by site id (shared/coast-expeditions.ts): its own
 * painted gate (plan 4a). The sites that stood in before the gates were painted are ordinary again.
 */
export const EXPEDITION_AT: Readonly<Record<string, string>> = {
    "saltstair-gate-107": "emptied-garrison",
    "brackwater-gate-113": "relay-ford",
    "briarwood-gate-121": "antler-run",
    "whitecrown-gate-131": "horned-rim-climb",
    "hushcrown-gate-147": "keelroot-descent",
    // The Warlord trials and the Throne (shared/coast-warlord-trials.ts), on the same engine.
    "hushcrown-trial-143": "shattered-standard",
    "hushcrown-trial-141": "nameless-hunt",
    "hushcrown-trial-145": "black-covenant",
    "hushcrown-throne-150": "throne-of-exiles",
};

/** The party can be resumed from another gate. Use the active expedition,
 * even when a teammate accepted the invite in a different region. */
export function coastRunFloors(sectors: CoastWorld["sectors"], expedition: string, sector: number) {
    return sectors[sector]?.sites.find(site => EXPEDITION_AT[site.id] === expedition)?.floors;
}

/** A run is walked only where all three acts are painted. */
export const COAST_RUN_FLOORS = 3;

const FLOOR_OF: Readonly<Partial<Record<CoastExpeditionStage, number>>> = {
    route: 0, act1: 0, check1: 0, detour: 0,
    shrine: 1, act2: 1, check2: 1,
    act3: 2, champion: 2, check3: 2,
};
export const coastRunFloor = (stage: CoastExpeditionStage) => FLOOR_OF[stage];

export const isCamp = (station: CoastStation) => /\bhagino\b|\bcamp\b/i.test(station.name);
export const isShrine = (station: CoastStation) => /shrine/i.test(station.name);

/** The name of the lit spot on this stage's floor, or undefined when the stage has none. */
export function coastRunSpot(stations: readonly CoastStation[], stage: CoastExpeditionStage, fightIndex: number,
    choice?: { route: string | null; bypass?: boolean; trial: boolean }): string | undefined {
    const camp = stations.find(isCamp);
    const fights = stations.filter((station) => !isCamp(station) && !isShrine(station));
    if (!fights.length) return stations[0]?.name;
    const last = fights[fights.length - 1]!;
    switch (stage) {
        case "route": return (camp ?? fights[0]!).name;
        case "shrine": return (stations.find(isShrine) ?? fights[0]!).name;
        case "check1": case "check2": case "check3": return (camp ?? last).name;
        case "detour": case "champion": return last.name;
        case "act1": {
            // Trial grounds have an actual station for each approach. Keep
            // both fights of a long approach on the selected branch.
            if (choice?.trial) {
                const branch = choice.route === "third" ? 2 : choice.route === "follow" ? 1 : 0;
                return (fights[branch] ?? last).name;
            }
            return (fights[choice?.route === "third" ? 1 : Math.max(0, fightIndex)] ?? last).name;
        }
        case "act2": case "act3": {
            // The alarm post stays empty when the party bypassed it.
            const skipped = stage === "act2" && choice?.bypass ? 1 : 0;
            return (fights[Math.max(0, fightIndex) + skipped] ?? last).name;
        }
        default: return undefined;
    }
}

/** Trial stations in Act I are orders, such as "Silence the bell ringer".
 * A traveller walks to the person named in the briefing. */
export function coastWalkLabel(stage: CoastExpeditionStage, trial: boolean, spot: string, enemy?: string) {
    if (trial && stage === "act1" && enemy) return "Approach " + enemy;
    return "Walk to " + spot;
}
