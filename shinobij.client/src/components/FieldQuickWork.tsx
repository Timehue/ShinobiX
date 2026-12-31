import { useState, type ReactNode } from 'react';

/**
 * The Field tab's short explore-and-raid missions, folded under the longer
 * assignments (owner ruling 2026-12-25). It opens by itself while one of them
 * is accepted or recommended, and otherwise stays the way the player left it.
 */
export function FieldQuickWork({ startOpen, children }: { startOpen: boolean; children: ReactNode }) {
    const [open, setOpen] = useState(startOpen);
    const [seen, setSeen] = useState(startOpen);
    if (seen !== startOpen) {
        setSeen(startOpen);
        if (startOpen) setOpen(true);
    }
    return <details className="mh-field-quick" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary><strong>Quick field work</strong><span>Short explore-and-raid missions, D to S rank. Each one counts toward your daily missions.</span></summary>
        {children}
    </details>;
}
