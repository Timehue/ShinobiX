/*
 * Where each step of an expedition happens on its painted floors. A run has one
 * floor per act; at any moment one painted spot is "lit", and walking to it
 * offers that step's choices. The server still runs the expedition: this only
 * says where to stand.
 */
import type { CoastStation } from "../../../shared/coast-world-rules";
import type { CoastExpeditionStage } from "../../../shared/coast-expeditions";

/** A run is walked only where all three acts are painted. */
export const COAST_RUN_FLOORS = 3;

const FLOOR_OF: Readonly<Partial<Record<CoastExpeditionStage, number>>> = {
    route: 0, act1: 0, check1: 0, detour: 0,
    shrine: 1, act2: 1, check2: 1,
    act3: 2, champion: 2, check3: 2,
};
export const coastRunFloor = (stage: CoastExpeditionStage) => FLOOR_OF[stage];

const isCamp = (station: CoastStation) => /\bhagino\b|\bcamp\b/i.test(station.name);
const isShrine = (station: CoastStation) => /shrine/i.test(station.name);

/** The name of the lit spot on this stage's floor, or undefined when the stage has none. */
export function coastRunSpot(stations: readonly CoastStation[], stage: CoastExpeditionStage, fightIndex: number): string | undefined {
    const camp = stations.find(isCamp);
    const fights = stations.filter((station) => !isCamp(station) && !isShrine(station));
    if (!fights.length) return stations[0]?.name;
    const last = fights[fights.length - 1]!;
    switch (stage) {
        case "route": return (camp ?? fights[0]!).name;
        case "shrine": return (stations.find(isShrine) ?? fights[0]!).name;
        case "check1": case "check2": case "check3": return (camp ?? last).name;
        case "detour": case "champion": return last.name;
        case "act1": case "act2": case "act3": return fights[Math.min(Math.max(0, fightIndex), fights.length - 1)]!.name;
        default: return undefined;
    }
}
