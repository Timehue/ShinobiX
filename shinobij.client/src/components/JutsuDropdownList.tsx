import { jutsuArtSrc } from "../lib/jutsu-art";
import { JutsuImage } from "./JutsuImage";
/**
 * JutsuDropdownList — filterable/sortable technique browser used by the
 * jutsu training hall, bloodline maker, and admin creator tools. Pure
 * presentational component (render-prop based); extracted verbatim from
 * App.tsx with no behavior change. getJutsuSelectOptions / specialties /
 * jutsuElements are imported back from ../App (same pattern as TagPicker).
 */
/* eslint-disable react-hooks/set-state-in-effect */ // matches App.tsx's file-wide suppression; logic moved verbatim
import { useId, useState, useEffect, useMemo, type ReactNode } from "react";
import { allTags } from "../lib/tags";
import { getJutsuSelectOptions, jutsuMatchesOffense } from "../lib/jutsu-options";
import { specialties, jutsuElements } from "../data/jutsu";
import { hasBloodlineMarker } from "../lib/bloodline-marker";
import type { Jutsu } from "../types/combat";
import type { JutsuType, JutsuElement, JutsuSort } from "../types/core";

export type TechniqueView = "grid" | "list";

/** Remembers the Training Hall library's grid/list choice on this device. */
const TECHNIQUE_VIEW_STORAGE_KEY = "sj.jutsuLibraryView";

/**
 * The view a toggle-enabled library opens in: the player's last choice, or
 * (first visit) the layout the library always had — a one-column list on
 * phones, a grid everywhere wider.
 */
function initialTechniqueView(): TechniqueView {
    if (typeof window === "undefined") return "grid";
    try {
        const stored = window.localStorage.getItem(TECHNIQUE_VIEW_STORAGE_KEY);
        if (stored === "grid" || stored === "list") return stored;
    } catch { /* storage blocked: fall through to the width default */ }
    return typeof window.matchMedia === "function" && window.matchMedia("(max-width: 560px)").matches ? "list" : "grid";
}

export function JutsuDropdownList({
    jutsus,
    label,
    emptyText = "No jutsus available.",
    renderDetails,
    renderActions,
    onSelectJutsu,
    selectedJutsuId,
    highlightJutsuId,
    onReorder,
    bloodlineJutsuNames,
    viewToggle = false,
    onShowInfo,
}: {
    jutsus: Jutsu[];
    label: string;
    emptyText?: string;
    renderDetails: (jutsu: Jutsu) => ReactNode;
    renderActions?: (jutsu: Jutsu) => ReactNode;
    onSelectJutsu?: (jutsu: Jutsu) => void;
    /** Optional controlled selection used when a parent action targets a jutsu. */
    selectedJutsuId?: string;
    /** Optional Academy wayfinding target. Other list consumers leave this unset. */
    highlightJutsuId?: string;
    // When provided, the list is treated as a manually-ordered loadout: the
    // incoming `jutsus` order is preserved (no auto-sort), the Sort control is
    // hidden, and ◀/▶ buttons appear so the selected jutsu can be nudged a slot
    // at a time. `dir` is -1 (left) or +1 (right); the parent owns the order.
    onReorder?: (jutsuId: string, dir: -1 | 1) => void;
    /**
     * Opt-in bloodline marker: jutsu id -> granting bloodline name, as built by
     * bloodlineNamesByJutsuId. When set, bloodline jutsu (see hasBloodlineMarker)
     * get a corner badge naming their bloodline; when unset, as in the admin
     * creator tools, cards render exactly as before.
     */
    bloodlineJutsuNames?: ReadonlyMap<string, string>;
    /**
     * Opt-in grid/list switch in the header, as on the Profile's learned-jutsu
     * page. The Training Hall turns it on; lists that leave it unset keep their
     * single fixed layout and markup.
     */
    viewToggle?: boolean;
    /**
     * Opt-in "?" button in each card's bottom-right corner. Tapping the card
     * only selects it; the "?" selects it AND calls this (the Training Hall
     * opens its jutsu info dialog). With it set the library is a list of
     * card + "?" pairs instead of a listbox, since an option cannot hold a
     * second button.
     */
    onShowInfo?: (jutsu: Jutsu) => void;
}) {
    const filterId = useId();
    const [view, setViewState] = useState<TechniqueView>(() => viewToggle ? initialTechniqueView() : "grid");
    const setView = (next: TechniqueView) => {
        setViewState(next);
        try { window.localStorage.setItem(TECHNIQUE_VIEW_STORAGE_KEY, next); } catch { /* not remembered; still switches */ }
    };
    const [nameFilter, setNameFilter] = useState("");
    const [typeFilter, setTypeFilter] = useState<"All" | JutsuType>("All");
    const [elementFilter, setElementFilter] = useState<"All" | JutsuElement>("All");
    const [effectFilter, setEffectFilter] = useState("All");
    const [sortBy, setSortBy] = useState<JutsuSort>("name");
    const reorderable = typeof onReorder === "function";
    // Reorderable lists keep the parent-supplied order (manual loadout order);
    // everything else uses the filter/sort dropdowns as before. Memoized: the
    // parent screens re-render every second during idle regen, and the
    // "Effects" sort describes every jutsu in the catalog.
    const baseJutsus = useMemo(() => reorderable
        ? [...jutsus]
            .filter((jutsu) => jutsuMatchesOffense(jutsu, typeFilter))
            .filter((jutsu) => elementFilter === "All" || jutsu.element === elementFilter)
        : getJutsuSelectOptions(jutsus, typeFilter, elementFilter, sortBy),
    [reorderable, jutsus, typeFilter, elementFilter, sortBy]);
    const sortedJutsus = useMemo(() => baseJutsus
        .filter((jutsu) => jutsu.name.toLowerCase().includes(nameFilter.trim().toLowerCase()))
        .filter((jutsu) => effectFilter === "All" || jutsu.tags.some((tag) => tag.name === effectFilter)),
    [baseJutsus, nameFilter, effectFilter]);
    const [localSelectedId, setLocalSelectedId] = useState(sortedJutsus[0]?.id ?? "");
    const effectiveSelectedId = selectedJutsuId ?? localSelectedId;
    const selectedJutsu = sortedJutsus.find((jutsu) => jutsu.id === effectiveSelectedId) ?? sortedJutsus[0];
    const selectedIndex = selectedJutsu ? sortedJutsus.findIndex((jutsu) => jutsu.id === selectedJutsu.id) : -1;

    useEffect(() => {
        if (!selectedJutsu) {
            if (selectedJutsuId === undefined) setLocalSelectedId("");
            return;
        }
        if (!sortedJutsus.some((jutsu) => jutsu.id === effectiveSelectedId)) {
            if (selectedJutsuId === undefined) setLocalSelectedId(selectedJutsu.id);
            else onSelectJutsu?.(selectedJutsu);
        }
    }, [effectiveSelectedId, onSelectJutsu, selectedJutsu, selectedJutsuId, sortedJutsus]);

    if (jutsus.length === 0) return <div className="summary-box">{emptyText}</div>;

    return (
        <div className="jutsu-dropdown-list technique-browser">
            <div className="technique-header">
                <label>{label}</label>
                {reorderable && (
                    <div className="technique-reorder" role="group" aria-label="Reorder selected jutsu">
                        <button
                            type="button"
                            className="technique-reorder-btn"
                            title="Move selected jutsu one slot left"
                            aria-label="Move selected jutsu left"
                            disabled={selectedIndex <= 0}
                            onClick={() => selectedJutsu && onReorder?.(selectedJutsu.id, -1)}
                        >◀</button>
                        <span className="technique-reorder-hint">Move</span>
                        <button
                            type="button"
                            className="technique-reorder-btn"
                            title="Move selected jutsu one slot right"
                            aria-label="Move selected jutsu right"
                            disabled={selectedIndex < 0 || selectedIndex >= sortedJutsus.length - 1}
                            onClick={() => selectedJutsu && onReorder?.(selectedJutsu.id, 1)}
                        >▶</button>
                    </div>
                )}
                {viewToggle && (
                    <div className="technique-view-toggle" role="group" aria-label="Library view">
                        <button type="button" className={view === "grid" ? "active" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")} title="Grid view" aria-label="Grid view">▦</button>
                        <button type="button" className={view === "list" ? "active" : ""} aria-pressed={view === "list"} onClick={() => setView("list")} title="List view" aria-label="List view">☷</button>
                    </div>
                )}
                <span>{sortedJutsus.length}/{jutsus.length}</span>
            </div>
            <div className="technique-shell">
                <div className={`technique-grid${viewToggle ? (view === "list" ? " is-list-view" : " is-grid-view") : ""}`} role={onShowInfo ? "list" : "listbox"} aria-label={label}>
                    {sortedJutsus.length === 0 ? (
                        <div className="summary-box">{emptyText}</div>
                    ) : sortedJutsus.map((jutsu) => {
                        const selected = selectedJutsu?.id === jutsu.id;
                        const image = jutsuArtSrc(jutsu.id, jutsu.image, jutsu.name);
                        const isBloodline = Boolean(bloodlineJutsuNames && hasBloodlineMarker(jutsu, bloodlineJutsuNames));
                        const bloodlineName = bloodlineJutsuNames?.get(jutsu.id) ?? "";
                        const choose = () => {
                            setLocalSelectedId(jutsu.id);
                            onSelectJutsu?.(jutsu);
                        };
                        const card = (
                            <button
                                key={onShowInfo ? undefined : jutsu.id}
                                className={`technique-card ${selected ? "selected" : ""}${isBloodline ? " is-bloodline" : ""}${highlightJutsuId === jutsu.id ? " academy-click-target" : ""}`}
                                data-academy-hint={highlightJutsuId === jutsu.id ? "Next · choose this" : undefined}
                                data-academy-autoscroll={highlightJutsuId === jutsu.id ? "true" : undefined}
                                role={onShowInfo ? undefined : "option"}
                                aria-selected={onShowInfo ? undefined : selected}
                                aria-pressed={onShowInfo ? selected : undefined}
                                onClick={choose}
                                type="button"
                            >
                                <span className="technique-thumb">
                                    {image ? <JutsuImage src={image} lazy /> : <strong>{jutsu.type.slice(0, 3).toUpperCase()}</strong>}
                                </span>
                                <span className="technique-name">{jutsu.name}</span>
                                {isBloodline && (
                                    <span className="technique-bloodline" title={bloodlineName ? `Bloodline jutsu — ${bloodlineName}` : "Bloodline jutsu"}>◆ Bloodline</span>
                                )}
                                <span className="technique-cost" title={`${jutsu.ap} action points`}>{jutsu.ap}<span className="ui-sr-only"> action points</span></span>
                            </button>
                        );
                        if (!onShowInfo) return card;
                        return (
                            <div key={jutsu.id} className="technique-card-slot" role="listitem">
                                {card}
                                <button
                                    type="button"
                                    className="technique-info-btn"
                                    aria-label={`${jutsu.name} info`}
                                    title="Jutsu info"
                                    onClick={() => {
                                        choose();
                                        onShowInfo(jutsu);
                                    }}
                                ><span aria-hidden="true">?</span></button>
                            </div>
                        );
                    })}
                </div>

                <aside className="technique-filter-panel">
                    <label htmlFor={filterId + "-name"}>Name</label>
                    <input id={filterId + "-name"} value={nameFilter} onChange={(e) => setNameFilter(e.target.value)} placeholder="Name" />
                    <label htmlFor={filterId + "-offense"}>Offense</label>
                    <select id={filterId + "-offense"} aria-label="Filter by offense" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as "All" | JutsuType)}>
                        <option value="All">All offenses</option>
                        {specialties.map((type) => <option key={type} value={type}>{type}</option>)}
                    </select>
                    <label htmlFor={filterId + "-element"}>Element</label>
                    <select id={filterId + "-element"} aria-label="Filter by element" value={elementFilter} onChange={(e) => setElementFilter(e.target.value as "All" | JutsuElement)}>
                        <option value="All">All elements</option>
                        {jutsuElements.map((element) => <option key={element} value={element}>{element}</option>)}
                    </select>
                    <label htmlFor={filterId + "-effects"}>Effects</label>
                    <select id={filterId + "-effects"} aria-label="Filter by effect" value={effectFilter} onChange={(e) => setEffectFilter(e.target.value)}>
                        <option value="All">All effects</option>
                        {allTags.map((tagName) => <option key={tagName} value={tagName}>{tagName}</option>)}
                    </select>
                    {!reorderable && (
                        <>
                            <label htmlFor={filterId + "-sort"}>Sort</label>
                            <select id={filterId + "-sort"} aria-label="Sort jutsu" value={sortBy} onChange={(e) => setSortBy(e.target.value as JutsuSort)}>
                                <option value="name">Name</option>
                                <option value="type">Offense</option>
                                <option value="element">Element</option>
                                <option value="effect">Effects</option>
                                <option value="ap">AP</option>
                                <option value="range">Range</option>
                                <option value="effectPower">Effect power</option>
                            </select>
                        </>
                    )}
                    {reorderable && (
                        <p className="technique-reorder-note">Click a jutsu, then use ◀ ▶ above to set its slot order.</p>
                    )}
                    {selectedJutsu && (
                        <div className="technique-selected-panel">
                            {renderActions && <div className="menu">{renderActions(selectedJutsu)}</div>}
                            <h4>{selectedJutsu.name}</h4>
                            {renderDetails(selectedJutsu)}
                        </div>
                    )}
                </aside>
            </div>
        </div>
    );
}
