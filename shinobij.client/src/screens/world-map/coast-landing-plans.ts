import type { CoastFloor } from "../../../../shared/coast-world-rules";
import { GRID, open, pathTo } from "./coast-grid";

export type LandingPlan = { name: string; scene: string; sprite: string; description: string; floors: CoastFloor[] };

const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const target = (value: number[]) => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);

function usablePlan(plan: LandingPlan) {
    if (!text(plan?.name) || !text(plan.scene) || !text(plan.sprite) || !text(plan.description)
        || !Array.isArray(plan.floors) || !plan.floors[0]?.doors?.length) return false;
    return plan.floors.every((room, index) => {
        if (!text(room?.title) || !text(room.art) || !Array.isArray(room.mask)
            || room.mask.length !== GRID || !room.mask.every(row => typeof row === "string" && row.length === GRID)
            || !Number.isInteger(room.spawn) || !open(room.mask, room.spawn)) return false;
        const reaches = (tile: number) => Number.isInteger(tile) && pathTo(room.mask, room.spawn, tile) !== null;
        return Array.isArray(room.doors) && room.doors.every(reaches)
            && Array.isArray(room.stations) && room.stations.every(s =>
                text(s?.name) && text(s.detail) && target(s.target) && reaches(s.approach))
            && Array.isArray(room.stairs) && room.stairs.every(s => {
                if (!text(s?.label) || !target(s.target) || !reaches(s.tile) || !Number.isInteger(s.to) || s.to === index) return false;
                const next = plan.floors[s.to];
                return Array.isArray(next?.mask) && Number.isInteger(s.arrival) && open(next.mask, s.arrival)
                    && Array.isArray(next.stairs) && next.stairs.some(back => back?.to === index);
            });
    });
}

/** The array index is the built tier. Dropping a damaged entry would put
 * visitors in a different hall. Let them retry the original catalogue. */
export function readLandingPlans(value: unknown, tier = 1): LandingPlan[] {
    if (!Array.isArray(value) || !Number.isInteger(tier) || tier < 1 || !value[tier - 1] || !value.every(usablePlan)) {
        throw new Error("These building plans are unavailable.");
    }
    return value;
}
