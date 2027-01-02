import { createPortal } from "react-dom";

/** The session-expiry re-auth prompt (verbatim drain from App.tsx).
 *
 * It exists to prevent the "refresh and lose levels" data loss: the player's
 * unsaved progress is still in memory, so they re-enter the password, App
 * mints a fresh token WITHOUT reloading, and the live state persists.
 *
 * "Log out instead" is deliberately NOT disabled while a verify is busy — an
 * escape hatch a busy flag can disable is no hatch at all (a hung verify used
 * to trap the player behind this modal with every control dead).
 *
 * It PORTALS TO BODY and sits at --z-reauth for the same reason GameAlertHost
 * does. Mounted inline inside AdaptiveGameShell at z-index 100000 it rendered
 * BENEATH every overlay in the ad-hoc 10000-1000002 band - rails,
 * GameAlert, card-pack opening, VN cinematics, the Warfront takeover. A session
 * expiring while any of those was open left the player looking at a screen they
 * could not dismiss, whose only escape was the refresh that discards the
 * unsaved progress this modal exists to save.
 *
 * It carries dialog semantics for the same reason ModalDialogScrim does. The
 * password field already had autoFocus, so focus lands in the right place — but
 * with no role, no aria-modal and no label, a screen reader announced a bare
 * password box with no statement of what it belonged to or why it appeared. On
 * the one prompt standing between a player and their session, "type your
 * password" with no context is the worst possible thing to say.
 */
export function SessionExpiredModal({ password, error, busy, onPasswordChange, onContinue, onLogout }: {
    password: string;
    error: string;
    busy: boolean;
    onPasswordChange: (value: string) => void;
    onContinue: () => void;
    onLogout: () => void;
}) {
    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="session-expired-title"
            aria-describedby="session-expired-body"
            style={{
                position: "fixed", inset: 0, zIndex: "var(--z-reauth)",
                display: "grid", placeItems: "center",
                background: "rgba(2, 6, 23, 0.82)", padding: "1rem",
            }}
        >
            <div
                style={{
                    background: "var(--sj-surface-low)", border: "1px solid var(--sj-border-soft)",
                    borderRadius: 12, padding: "1.5rem", maxWidth: 380, width: "100%",
                    boxShadow: "0 10px 40px rgba(0,0,0,0.5)",
                }}
            >
                <h3 id="session-expired-title" style={{ marginTop: 0, color: "var(--sj-text-secondary)" }}>Session timed out</h3>
                <p id="session-expired-body" style={{ color: "var(--sj-text-secondary)", fontSize: "0.95rem" }}>
                    Your login session expired. Enter your password to keep playing (a guest just presses Continue; a Google account logs out and signs in again).{" "}
                    <strong>Progress is saved once you continue.</strong>
                </p>
                <input
                    aria-label="Password"
                    type="password"
                    autoComplete="current-password"
                    readOnly={busy}
                    value={password}
                    onChange={(e) => onPasswordChange(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !busy) onContinue(); }}
                    placeholder="Password"
                    autoFocus
                    style={{
                        width: "100%", padding: "0.55rem 0.7rem", marginBottom: "0.5rem",
                        borderRadius: 8, border: "1px solid var(--sj-border-soft)",
                        background: "var(--sj-surface-low)", color: "var(--sj-text-secondary)", boxSizing: "border-box",
                    }}
                />
                {error && (
                    <p role="alert" style={{ color: "var(--red-300)", fontSize: "0.85rem", margin: "0 0 0.5rem" }}>{error}</p>
                )}
                <button
                    onClick={() => { if (!busy) onContinue(); }}
                    disabled={busy}
                    style={{
                        width: "100%", padding: "0.6rem", borderRadius: 8, border: "none",
                        background: busy ? "var(--sj-surface-high)" : "var(--sj-gold-bright)",
                        color: busy ? "var(--sj-text-secondary)" : "var(--sj-void)", cursor: busy ? "default" : "pointer", fontWeight: 600,
                    }}
                >
                    {busy ? "Signing in…" : "Continue playing"}
                </button>
                <button
                    onClick={onLogout}
                    style={{
                        width: "100%", padding: "0.5rem", marginTop: "0.5rem",
                        borderRadius: 8, border: "1px solid var(--sj-border-soft)",
                        background: "transparent", color: "var(--sj-text-secondary)", cursor: "pointer",
                    }}
                >
                    Log out instead
                </button>
            </div>
        </div>,
        document.body,
    );
}
