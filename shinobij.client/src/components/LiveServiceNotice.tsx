import { useEffect, useState } from "react";
import { liveServiceNotice } from "../lib/live-service-notice";
import { useLiveCapabilities } from "../lib/live-capabilities-context";
import { subscribeLiveCrisisFeed } from "../lib/live-crisis-feed";
import { activeWorldCrises, crisisHeraldUnseen, markCrisisHeraldSeen, type ActiveWorldCrisis } from "../lib/world-crisis-herald";
import { BATTLE_SCREENS } from "../lib/screen-guards";
import { BoostEventBanner } from "./BoostEventBanner";
import { Modal } from "./ui/Modal";
import type { Screen } from "../types/core";
import type { WorldCrisisProjection } from "../../../shared/world-crisis";
import type { WorldCrisis80Projection } from "../../../shared/world-crisis-80";
import "./LiveServiceNotice.css";

/**
 * A world crisis is announced ONCE per run, as a single popup. It used to be a
 * red banner pinned above every screen until dismissed, which pushed mobile
 * layouts down and stacked a second banner when both crises were live. After
 * the popup closes, the Daily Briefing's "World crisis" section carries it.
 * The popup waits while the player is in a fight or already on World Crisis.
 */
export function LiveServiceNotice({ screen, onNavigate }: { screen: Screen; onNavigate: (screen: Screen) => void }) {
    const { snapshot: { capabilities } } = useLiveCapabilities();
    const notice = capabilities ? liveServiceNotice(screen, capabilities) : null;
    const [crisis, setCrisis] = useState<WorldCrisisProjection | null>(null);
    const [reckoning, setReckoning] = useState<WorldCrisis80Projection | null>(null);
    const [closedRuns, setClosedRuns] = useState("");
    // Shared poll (lib/live-crisis-feed.ts): this component remounts on every
    // screen change, and the feed keeps its one poll running across that.
    useEffect(() => subscribeLiveCrisisFeed((frame) => {
        if (frame.crisis) setCrisis(frame.crisis);
        if (frame.reckoning) setReckoning(frame.reckoning);
    }), []);
    const unseen = activeWorldCrises(crisis, reckoning).filter(crisisHeraldUnseen);
    const runs = unseen.map((entry) => entry.runId).join("|");
    const pending = unseen.length > 0 && runs !== closedRuns;
    // Never stack on another dialog (the Daily Briefing, a reward, a story
    // scene): wait until the screen is clear, checking every 1.5s while pending.
    const [otherDialogOpen, setOtherDialogOpen] = useState(true);
    useEffect(() => {
        if (!pending) return;
        const check = () => setOtherDialogOpen([...document.querySelectorAll('[role="dialog"][aria-modal="true"]')]
            .some((dialog) => !dialog.querySelector(".world-crisis-popup")));
        check();
        const timer = window.setInterval(check, 1_500);
        return () => window.clearInterval(timer);
    }, [pending]);
    if (notice) return (
        <aside role="status" aria-live="polite" aria-label="Live service status" className="live-service-notice">
            <strong>{notice.title}</strong><span>{notice.body}</span>
        </aside>
    );
    const holdBack = BATTLE_SCREENS.has(screen) || screen === "worldCrisis";
    const open = pending && !holdBack && !otherDialogOpen;
    function close() {
        unseen.forEach(markCrisisHeraldSeen);
        setClosedRuns(runs);
    }
    function openNews() {
        try { window.sessionStorage?.setItem("hall.initialTab", "news"); } catch { /* best effort */ }
        close();
        onNavigate("hallOfLegends");
    }
    return (
        <>
            <BoostEventBanner />
            {open && <Modal open onClose={close} bare size="md" ariaLabel="Global world crisis announcement" className="world-crisis-popup-shell">
                <div className="world-crisis-popup">
                    <button type="button" className="world-crisis-popup__close" onClick={close} aria-label="Dismiss announcement">×</button>
                    <svg className="world-crisis-popup__seal" aria-hidden="true" viewBox="0 0 56 56" fill="none" stroke="currentColor">
                    <circle cx="28" cy="28" r="21" strokeDasharray="2 2" />
                    <path d="m28 1 6 6-6 6-6-6zM1 28l6-6 6 6-6 6zm42 0 6-6 6 6-6 6zM28 43l6 6-6 6-6-6z" fill="#44221b" />
                    <path d="m28 14 4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#b44631" />
                </svg>
                    {unseen.map((entry: ActiveWorldCrisis) => (
                        <div key={entry.runId} className="world-crisis-popup__item">
                            <small>GLOBAL ANNOUNCEMENT · {entry.omen}</small>
                            <strong>{entry.awakenedBy} awakened {entry.title}</strong>
                            <span>{entry.summary}</span>
                        </div>
                    ))}
                    <p className="world-crisis-popup__later">You can find this later in your Daily Briefing.</p>
                    <div className="world-crisis-popup__actions">
                        <button type="button" onClick={openNews}>Watch report</button>
                        <button type="button" className="is-quiet" onClick={close}>Close</button>
                    </div>
                </div>
            </Modal>}
        </>
    );
}
