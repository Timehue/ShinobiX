import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { Modal } from "./ui/Modal";
import { createPortal } from "react-dom";
import sageFace from "../assets/wanderers/legacy/wandering-sage.webp";

const AUTO_DISMISS_MS = 9000;

const SHORT_VIEW = "(max-height: 800px)";
const isShort = () => typeof matchMedia === "function" && matchMedia(SHORT_VIEW).matches;
function watchHeight(update: () => void) {
    if (typeof matchMedia !== "function") return () => {};
    const query = matchMedia(SHORT_VIEW);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
}

export function SageWhisper({ text, kicker = "A whisper on the road", onClose, atlas = false }: {
    text: string;
    kicker?: string;
    onClose: () => void;
    atlas?: boolean;
}) {
    const short = useSyncExternalStore(watchHeight, isShort, () => false);
    const compact = atlas && short;
    const [reading, setReading] = useState(false);
    const [read, setRead] = useState(false);
    const dismiss = useEffectEvent(onClose);
    // Polling the map must not restart a visible card's countdown. Unopened
    // portrait notes stay available, including while the player is panning.
    useEffect(() => {
        if (compact || reading) return;
        const timer = setTimeout(() => dismiss(), AUTO_DISMISS_MS);
        return () => clearTimeout(timer);
    }, [text, kicker, compact, reading]);

    if (compact || reading) {
        return <>
            <button type="button" className="wm-road-note" aria-haspopup="dialog"
                aria-label={`Read road message, ${kicker}`} title={kicker} onClick={event => {
                    event.currentTarget.focus({ preventScroll: true });
                    setReading(true);
                }}>
                <img src={sageFace} alt="" width="40" height="40" />
                {!read && <span aria-hidden="true">!</span>}
            </button>
            {reading && <Modal open title={kicker} size="sm" onClose={() => {
                setRead(true);
                setReading(false);
                if (!compact) onClose();
            }}>
                <div className="wm-road-story">
                    <img src={sageFace} alt="" width="60" height="60" />
                    <p>“{text}”</p>
                </div>
            </Modal>}
        </>;
    }

    return createPortal(
        <div
            className="sage-whisper"
            role="status"
            style={{
                position: "fixed", left: "50%", transform: "translateX(-50%)",
                zIndex: 3000, width: "min(440px, calc(100vw - 28px))", boxSizing: "border-box",
                display: "flex", gap: 12, alignItems: "center", cursor: "pointer",
                padding: "12px 16px",
                border: "1px solid var(--sj-gold)",
                animation: "sage-whisper-in .45s ease-out",
            }}
        >
            <img
                src={sageFace} alt=""
                style={{ width: 52, height: 52, borderRadius: "50%", border: "2px solid var(--sj-gold)", flexShrink: 0, objectFit: "contain" }}
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
            />
            <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: ".72rem", letterSpacing: ".08em", textTransform: "uppercase", fontWeight: 700, marginBottom: 2 }}>
                    {kicker}
                </div>
                <div style={{ fontSize: ".8rem", color: "var(--sj-text-primary)", fontStyle: "italic", lineHeight: 1.45 }}>
                    “{text}”
                </div>
            </div>
            <button type="button" className="sage-whisper-dismiss"
                aria-label="Dismiss road message" onClick={onClose} />
            <style>{`
                .sage-whisper > .sage-whisper-dismiss {
                    position: absolute; inset: 0; width: 100%; height: 100%; padding: 0;
                    background: transparent; border: 0; box-shadow: none; cursor: pointer;
                }
                @media (prefers-reduced-motion: reduce) {
                    .sage-whisper { animation: none !important; }
                }
                .sage-whisper { bottom: 24px; }
                @media (max-width: 979px) {
                    /* Clear the 44px context tip and its 8px gaps above navigation. */
                    .sage-whisper { bottom: calc(var(--mobile-aaa-nav-height, 72px) + env(safe-area-inset-bottom, 0px) + 60px); }
                }
                @keyframes sage-whisper-in { from { opacity: 0; transform: translateX(-50%) translateY(14px); } to { opacity: 1; transform: translateX(-50%) translateY(0); } }
            `}</style>
        </div>,
        document.body,
    );
}
