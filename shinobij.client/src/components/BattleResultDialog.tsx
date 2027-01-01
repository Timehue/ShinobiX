import React, { useId } from "react";
import { useOverlayFocus } from "../lib/useOverlayFocus";

// Render the recommended action first. A save retry takes priority over
// leaving the fight, even when both controls must stay available.
export function BattleResultDialog({ title, step, children, eyebrow, startFailure }: {
    title: string;
    step?: string;
    children: React.ReactNode;
    eyebrow?: React.ReactNode;
    startFailure?: boolean;
}) {
    const id = useId();
    const focus = useOverlayFocus(true, step);

    return (
        <div className="battle-ended-overlay"
            role={startFailure ? "alert" : undefined}
            style={startFailure ? { position: "fixed", zIndex: 4000 } : undefined}>
            <div className="card battle-ended-card" role="dialog" aria-modal="true" aria-labelledby={id} {...focus}>
                {eyebrow}
                <h2 id={id}>{title}</h2>
                {children}
            </div>
        </div>
    );
}
