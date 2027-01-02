import { useState, useSyncExternalStore } from "react";
import { useNoticeTimeout } from "./useNoticeTimeout";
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

export function SageWhisper({ text, kicker = "A whisper on the road", onClose, atlas = false, sector = false }: {
    text: string;
    kicker?: string;
    onClose: () => void;
    atlas?: boolean;
    sector?: boolean;
}) {
    const short = useSyncExternalStore(watchHeight, isShort, () => false);
    const compact = sector || (atlas && short);
    const [reading, setReading] = useState(false);
    const [read, setRead] = useState(false);
    // Unopened portrait notes stay available while the player pans the map.

    if (compact || reading) {
        return <>
            <button type="button" className="wm-road-note" aria-haspopup="dialog"
                aria-label={`Read road message, ${kicker}`} title={kicker} onClick={event => {
                    event.currentTarget.focus({ preventScroll: true });
                    setReading(true);
                }}>
                <img src={sageFace} alt="" width="40" height="40" />
                {sector && kicker}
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

    return <RoadNotice text={text} kicker={kicker} onClose={onClose} />;
}

function RoadNotice({ text, kicker, onClose }: { text: string; kicker: string; onClose: () => void }) {
    const pause = useNoticeTimeout(text, kicker, AUTO_DISMISS_MS, onClose);
    return createPortal(
        <div className="sage-whisper" role="status" {...pause}>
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
        </div>,
        document.body,
    );
}
