import { GameArtIcon } from "./GameArtIcon";
import "./TavernReadNotice.css";

/** A failed refresh leaves the last confirmed lines available to read. */
export function TavernReadNotice({ cached, onRetry }: { cached: boolean; onRetry: () => void }) {
    return (
        <div className="tavern-read-notice">
            <GameArtIcon kind="clanNotices" size={24} />
            <span role="status">{cached ? "Showing earlier messages. New lines may be missing." : "Couldn’t load messages."}</span>
            <button type="button" onClick={onRetry}>Retry chat</button>
        </div>
    );
}
