import { useEffect, useMemo, useRef, useState } from "react";
import { FESTIVAL_SECTOR, MAX_WILD_SECTOR } from "../../../shared/sector-geo";
import type { Wanderer } from "../../../shared/wanderer-roster";
import type { TracesModalState } from "../components/SectorTraces";
import { applyTraceChange, fetchSectorTraces, isSectorTracesEnabled, type SectorTracesView, type TraceChange } from "./sector-traces";

type Visit = { sector: number | null; playerName: string };
type Entry = { visit: Visit; traces: SectorTracesView | null; modal: TracesModalState | null };
const empty = (visit: Visit): Entry => ({ visit, traces: null, modal: null });

/** A background read and opening the sheet can race. The first valid snapshot
 * fills an empty visit. Only confirmed actions can then change its contents. */
function snapshot(visit: Visit, traces: SectorTracesView) {
    return (entry: Entry): Entry => {
        if (entry.visit !== visit) return { ...empty(visit), traces };
        return entry.traces ? entry : { ...entry, traces };
    };
}

export function useSectorTraces(sector: number | null, playerName: string, onTrack?: (wanderer: Wanderer) => void) {
    // A return trip to the same sector is a new visit. The player's own sparks
    // and any actions still awaiting a reply belong only to the original visit.
    const visit = useMemo(() => ({ sector, playerName }), [sector, playerName]);
    const [entry, setEntry] = useState(() => empty(visit));
    const current = useRef(visit);
    const own = entry.visit === visit ? entry : empty(visit);
    useEffect(() => {
        current.current = visit;
        if (!isSectorTracesEnabled() || sector == null || sector < 1 || sector > MAX_WILD_SECTOR || sector === FESTIVAL_SECTOR) return;
        let cancelled = false, timer = 0;
        const load = (attempt: number) => void fetchSectorTraces(sector, playerName).then((view) => {
            if (cancelled) return;
            if (view && view.sector === sector) setEntry(snapshot(visit, view));
            else if (attempt < 3) timer = window.setTimeout(() => load(attempt + 1), 2000 * (attempt + 1));
        });
        load(0);
        return () => { cancelled = true; window.clearTimeout(timer); };
    }, [visit, sector, playerName]);

    function setModal(modal: TracesModalState | null) {
        if (current.current === visit) setEntry(previous => ({ ...(previous.visit === visit ? previous : empty(visit)), modal }));
    }
    function open(state: TracesModalState) {
        setModal(state);
        if (own.traces || sector == null) return;
        void fetchSectorTraces(sector, playerName).then(view => {
            if (view && view.sector === sector && current.current === visit) setEntry(snapshot(visit, view));
        });
    }
    function setTraces(change: TraceChange) {
        setEntry(previous => previous.visit === visit && previous.traces
            ? { ...previous, traces: applyTraceChange(previous.traces, change) } : previous);
    }
    return {
        traces: own.traces, modal: own.modal, open, setTraces, setModal,
        lifeProps: { lifeTraces: own.traces, onOpenLifeTraces: (view: TracesModalState["view"]) => open({ view }), onLifeTrack: onTrack },
    };
}
