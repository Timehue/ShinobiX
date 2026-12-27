import type { ReactNode } from "react";

// Both the pending and interactive entry occupy the same space in the logbook.
// This heading needs no case script, terrain or combat code.
export function CompactJournal({ children, open = false, onToggle, busy = false }: {
    children?: ReactNode;
    open?: boolean;
    onToggle?: () => void;
    busy?: boolean;
}) {
    return (
        <section className="summary-box mission-board-section compact-casebook" aria-label="The Compact">
            <div className="compact-heading">
                <div><h3>The Compact</h3><p className="hint">An optional Cinderhold investigation.</p></div>
                <button type="button" aria-expanded={open} onClick={onToggle} disabled={busy || !onToggle}>
                    {open ? "Close case" : "Open case"}
                </button>
            </div>
            {children}
        </section>
    );
}
