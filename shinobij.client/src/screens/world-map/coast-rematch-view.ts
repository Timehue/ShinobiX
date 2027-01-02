import { COAST_REMATCH_DEPOTS, type CoastRematchView } from "../../../../shared/coast-rematch";

export function sectorRematches(views: CoastRematchView[], sector: number) {
    if (!Array.isArray(views)) throw new Error("Missing depot records.");
    const rows = views.filter(view => view?.sector === sector);
    for (const view of rows) {
        if (!/^crm-[a-f0-9]{24}$/.test(view.id) || !["holders", "raiders"].includes(view.side)
            || !["open", "notice", "closed"].includes(view.phase)
            || ![view.opensAt, view.closesAt, view.now].every(Number.isSafeInteger) || view.opensAt >= view.closesAt
            || !Array.isArray(view.depots) || view.depots.length !== COAST_REMATCH_DEPOTS
            || !view.depots.every((depot, i) => depot?.index === i)) throw new Error("Incomplete depot record.");
    }
    // Results remain on the clan board for a day. They must never cover a live rematch.
    const live = rows.filter(view => view.phase !== "closed");
    if (live.length) return live.sort((a, b) => a.opensAt - b.opensAt);
    return rows.sort((a, b) => b.closesAt - a.closesAt).slice(0, 1);
}

/** One mark per side. The other clan's mark cannot end this clan's attempt. */
export function depotAction(view: CoastRematchView, index: number): "guard" | "supply" | "ambush" | null {
    const depot = view.depots[index];
    if (!depot || view.phase !== "open") return null;
    if (view.side === "raiders") return depot.raidedBy ? null : "guard";
    if (depot.defendedBy) return null;
    return depot.suppliedBy ? "ambush" : "supply";
}
