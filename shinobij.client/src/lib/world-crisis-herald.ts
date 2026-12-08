/*
 * The world-crisis announcement, shared by the one-time popup
 * (components/LiveServiceNotice.tsx) and the Daily Briefing's
 * "World crisis" section (components/DailyBriefingModal.tsx).
 */
import type { WorldCrisisProjection } from "../../../shared/world-crisis";
import type { WorldCrisis80Projection } from "../../../shared/world-crisis-80";

/** The popup shows once per crisis run; these keys remember the last run seen. */
export const CRISIS_HERALD_SEEN = "worldCrisis.herald.seen";
export const CRISIS_80_HERALD_SEEN = "worldCrisis80.herald.seen";

export type ActiveWorldCrisis = {
    level: 37 | 80;
    runId: string;
    awakenedBy: string;
    omen: string;
    title: string;
    summary: string;
};

/** Every crisis running now, the Level 80 Reckoning first. */
export function activeWorldCrises(
    crisis: WorldCrisisProjection | null,
    reckoning: WorldCrisis80Projection | null,
): ActiveWorldCrisis[] {
    const out: ActiveWorldCrisis[] = [];
    if (reckoning?.status === "active") out.push({
        level: 80, runId: reckoning.runId, awakenedBy: String(reckoning.awakenedBy ?? "A shinobi"),
        omen: "THE FIRST WITNESS", title: "The Hollow Gate Reckoning",
        summary: "Collection Cells and pursuit packs are converging on every witness ledger.",
    });
    if (crisis?.status === "active") out.push({
        level: 37, runId: crisis.runId, awakenedBy: String(crisis.awakenedBy ?? "A shinobi"),
        omen: "THE FIRST OMEN", title: "The Fourfold Breach",
        summary: "Recall wardens are attacking every village outskirts.",
    });
    return out;
}

const seenKey = (entry: Pick<ActiveWorldCrisis, "level">) => entry.level === 80 ? CRISIS_80_HERALD_SEEN : CRISIS_HERALD_SEEN;

export function crisisHeraldUnseen(entry: ActiveWorldCrisis): boolean {
    try { return localStorage.getItem(seenKey(entry)) !== entry.runId; } catch { return true; }
}

export function markCrisisHeraldSeen(entry: ActiveWorldCrisis): void {
    try { localStorage.setItem(seenKey(entry), entry.runId); } catch { /* best effort */ }
}
