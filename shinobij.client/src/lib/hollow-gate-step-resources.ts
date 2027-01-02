import type { HollowGateShrineRun } from "../types/character";

// A step increments the server's counter. A relic at N was applied after
// step N and before N + 1. Keep this marker through React state spreads,
// but never serialize it into a character save or send it to the server.
const checkpoint = Symbol("shrine step");
type OrderedRun = HollowGateShrineRun & {
    [checkpoint]?: { token?: string; floor: number; step: number };
};
type Resources = { torch?: number; threat?: number; wardSteps?: number; stepVersion?: number };

export function projectShrineResources(run: OrderedRun, state: Resources, source: "step" | "relic"): HollowGateShrineRun {
    const seen = run[checkpoint];
    const step = state.stepVersion;
    if (step != null && seen && seen.token === run.runToken && seen.floor === run.floor
        && (step < seen.step || (source === "step" && step === seen.step))) return run;
    const updated: OrderedRun = {
        ...run,
        torch: state.torch ?? run.torch,
        threat: state.threat ?? run.threat,
        wardSteps: state.wardSteps ?? run.wardSteps,
    };
    if (step != null) updated[checkpoint] = { token: run.runToken, floor: run.floor, step };
    return updated;
}
