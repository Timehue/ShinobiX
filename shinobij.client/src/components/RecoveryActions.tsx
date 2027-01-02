import { recoverToStart, recoverToVillage, resetLocalSaveAndReload } from "../lib/recovery";

type RecoveryActionsProps = {
    compact?: boolean;
    highlightVillage?: boolean;
    onReload?: () => void;
};

// A failed import can also be a timeout. Neither boundary can verify that
// a new version exists or that the most recent autosave succeeded.
export function RecoveryMessage({ loadFailed, inline = false }: { loadFailed: boolean; inline?: boolean }) {
    const hint = loadFailed
        ? "Check your connection and try again."
        : inline
            ? "You can still open another screen from the menu."
            : "An unexpected error interrupted the game.";
    return <>{hint} These actions reload the game. You may lose progress since your last autosave.</>;
}

// These controls also render when the main stylesheet is unavailable.
const recoveryButtonStyle = {
    cursor: "pointer",
    font: "700 14px/1.3 var(--font-body, system-ui, sans-serif)",
    minHeight: 48,
    maxWidth: "100%",
    overflowWrap: "anywhere",
    borderRadius: 4,
    padding: "10px 14px",
    color: "var(--paper, #f8ead2)",
    background: "#211b16",
    border: "1px solid #96764a",
} as const;

const villageButtonStyle = {
    ...recoveryButtonStyle,
    background: "linear-gradient(180deg, var(--sj-gold-bright, #e6c477), #d1a758)",
    color: "#1a1306",
} as const;

export function RecoveryActions({ compact = false, highlightVillage = true, onReload }: RecoveryActionsProps) {
    return (
        <>
            <div
                style={{
                    display: "flex",
                    flexDirection: compact ? "column" : "row",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    gap: 10,
                }}
            >
                <button
                    type="button"
                    onClick={recoverToVillage}
                    style={highlightVillage ? villageButtonStyle : recoveryButtonStyle}
                >
                    Return to village
                </button>
                <button
                    type="button"
                    onClick={recoverToStart}
                    style={{ ...recoveryButtonStyle, paddingBlock: 6, lineHeight: 1.2 }}
                >
                    Return to start
                    <span style={{ display: "block", fontWeight: 400 }}>Ends this session</span>
                </button>
                {onReload && (
                    <button type="button" onClick={onReload} style={recoveryButtonStyle}>
                        Reload the game
                    </button>
                )}
            </div>
            <details
                style={{
                    width: "100%", marginTop: 6, color: "#d8cdb9", fontSize: 14,
                    textAlign: "start",
                }}
                onToggle={({ currentTarget }) => {
                    // Reveal the warning with the action, without moving focus to Reset.
                    if (currentTarget.open) currentTarget.scrollIntoView({ block: "nearest", behavior: "instant" });
                }}
            >
                <summary style={{
                    cursor: "pointer", display: "list-item", listStylePosition: "inside",
                    width: "fit-content", maxWidth: "100%",
                    boxSizing: "border-box", minHeight: 48, padding: "14px 0", lineHeight: "20px",
                }}>Advanced recovery options</summary>
                {/* Keep Reset away from the opening tap even when the stylesheet fails. */}
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: "4px 12px" }}>
                    <p style={{ flex: "1 0 180px", margin: "4px 0", lineHeight: 1.45 }}>“Reset local save” clears this device’s cached session data. Your server save is not deleted.</p>
                    <button
                        type="button"
                        onClick={resetLocalSaveAndReload}
                        style={{ ...recoveryButtonStyle, background: "#481914", color: "#ffe1d8", borderColor: "#b95c49" }}
                    >
                        Reset local save…
                    </button>
                </div>
            </details>
        </>
    );
}
