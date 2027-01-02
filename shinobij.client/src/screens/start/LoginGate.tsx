import { useEffect, useRef, useState } from "react";
import { useGateError } from "../../lib/use-gate-error";
import { rememberedShinobi } from "../../lib/player-accounts";
import { loadPublicCapabilities } from "../../lib/live-capabilities";
import { useLiveCapabilities } from "../../lib/live-capabilities-context";
import { startGoogleSignIn } from "../../lib/google-signin";
import { useBfcacheRestore } from "../../lib/use-bfcache-restore";
import { AccountRecoveryForm } from "../../components/AccountRecoveryForm";
import { DISCORD_INVITE_URL } from "../../constants/game";
import { artBackdropStyle } from "../../lib/card-art-backdrop";
import "../../styles/art-backdrop.css";

const LOGIN_ART = "/landing/login-shinobi-ink.webp?v=20261211";

/*
 * The gate: the screen a returning player actually meets.
 *
 * Offer remembered characters and quick ways to begin. If the player
 * asks to use a password or returns with an expired session, put the
 * relevant fields first so they stay visible on a phone.
 */

/** Google's mark, drawn inline: the CSP blocks their hosted button script. */
function GoogleMark() {
    return (
        <svg className="gate-google-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5.1-4.4 6.6v5.5h7.1c4.1-3.8 6.6-9.4 6.6-16.1z" />
            <path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.6-3.9-12.3-9.1H4.3v5.7C7.9 41.1 15.4 46 24 46z" />
            <path fill="#FBBC05" d="M11.7 28.1c-.4-1.3-.7-2.7-.7-4.1s.2-2.8.7-4.1v-5.7H4.3C2.8 17.2 2 20.5 2 24s.8 6.8 2.3 9.8l7.4-5.7z" />
            <path fill="#EA4335" d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.4 2 7.9 6.9 4.3 14.2l7.4 5.7c1.7-5.2 6.6-9.1 12.3-9.1z" />
        </svg>
    );
}

function IconUser() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </svg>
    );
}

function IconLock() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="10" width="16" height="11" rx="2" />
            <path d="M8 10V7a4 4 0 1 1 8 0v3" />
        </svg>
    );
}

function IconEyeOpen() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    );
}

function IconEyeOff() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3l18 18" />
            <path d="M10.6 5.2A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.6 4.5" />
            <path d="M6.2 6.7A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 4.2-.9" />
        </svg>
    );
}

export type LoginGateProps = {
    onLogin: (name: string, password: string) => void | Promise<void>;
    onAdmin: (prefilledPassword?: string) => void;
    /** One-click return for a shinobi this browser still holds a token for. */
    onContinueAs: (name: string) => void | Promise<void>;
    /** Open the character creator in guest mode — no password, play immediately. */
    onPlayAsGuest: () => void;
    onCreateAccount: () => void;
    initialName: string;
    notice: string;
};

export function LoginGate({
    onLogin, onAdmin, onContinueAs, onPlayAsGuest, onCreateAccount, initialName, notice,
}: LoginGateProps) {
    const [loginName, setLoginName] = useState(initialName);
    const [loginPassword, setLoginPassword] = useState("");
    const [showLoginPw, setShowLoginPw] = useState(false);
    const [status, setStatus] = useState("");
    const { error, setError, alertProps, invalidField } = useGateError<"name" | "password">();
    // A pre-filled name means a session restore failed, so open straight on the
    // form that can fix it rather than hiding it behind a disclosure.
    const [passwordView, setPasswordView] = useState<"closed" | "expired" | "selected">(initialName ? "expired" : "closed");
    const showPasswordForm = passwordView !== "closed";
    const [recovering, setRecovering] = useState(false);
    // Which doors are actually open, from the live capability store: the
    // buttons follow every refresh, so a first check that failed (a deploy
    // blip) no longer hides Google and guest play until a reload. The last
    // known answer stays in force while a refresh is failing, as before.
    const { snapshot: capabilitySnapshot } = useLiveCapabilities();
    const googleReady = capabilitySnapshot.capabilities?.googleSignIn?.state === "available";
    const guestReady = capabilitySnapshot.capabilities?.guestPlay?.state === "available";

    // Shinobi this browser can return to in one click, plus a guest character if
    // one lives here. The guest is flagged rather than hidden: it is a character
    // the player made, so it belongs in the list — but it is the impermanent
    // one, and saying so here is the last chance to mention that before they
    // commit more time to it.
    const [remembered, setRemembered] = useState(rememberedShinobi);
    const [selection, setSelection] = useState("");
    const selectionId = useRef(0);
    const busy = Boolean(status || selection);

    // A different remembered character can supersede this one. Only the
    // latest attempt can re-enable the rest of the sign-in form.
    async function resume(name: string) {
        if (status || selection === name) return;
        const id = ++selectionId.current;
        setError(undefined);
        setSelection(name);
        try {
            await onContinueAs(name);
        } catch {
            if (selectionId.current === id) setError({ message: "Could not open your save. Please try again." });
        } finally {
            if (selectionId.current === id) {
                setRemembered(rememberedShinobi());
                setSelection("");
            }
        }
    }

    // Ask the server which doors are actually open rather than rendering a
    // button whose only possible answer is a 503. This only warms a cold store
    // (a fresh lease is reused); the answer arrives through the store above.
    useEffect(() => {
        void loadPublicCapabilities();
    }, []);

    // beginGoogle deliberately leaves status="Opening Google…" while the
    // browser navigates away — but pressing Back from Google's consent page
    // can restore this page FROM BFCACHE with that state intact, disabling
    // every control with nothing in flight. A bfcache restore announces
    // itself via pageshow with persisted=true; reset the transient status so
    // the gate is immediately usable again.
    useBfcacheRestore(() => setStatus(""));

    // Only "Admin 2" / "admin2" auto-routes to the admin login from the player
    // form. Admin 1 is intentionally NOT detected here — it flows through
    // logging in as Rill then the in-game Admin button, gating Admin 1 behind
    // both passwords.
    function isAdminTwo(raw: string): boolean {
        return raw.trim().toLowerCase().replace(/\s+/g, "") === "admin2";
    }

    async function enter(name: string, password: string) {
        if (busy) return;
        setStatus("Entering…");
        try {
            await onLogin(name, password);
        } catch {
            setError({ message: "Could not open your save. Please try again." });
        } finally {
            setRemembered(rememberedShinobi());
            setStatus("");
        }
    }

    async function submitLogin() {
        if (busy) return;
        setError(undefined);
        if (loginName.trim().length < 2) return setError({ field: "name", message: "Enter your shinobi name." });
        if (!loginPassword) return setError({ field: "password", message: "Enter your password." });
        if (isAdminTwo(loginName)) { onAdmin(loginPassword); return; }

        await enter(loginName.trim(), loginPassword);
    }

    async function beginGoogle() {
        setError(undefined);
        setStatus("Opening Google…");
        const failure = await startGoogleSignIn("login");
        // On success the browser is already navigating away, so only a failure
        // ever gets back here.
        if (failure) { setError({ message: failure }); setStatus(""); }
    }

    if (recovering) {
        return (
            <div className="landing-auth-card landing-login-card start-card login-gate">
                <AccountRecoveryForm
                    initialName={loginName.trim() || initialName}
                    helpUrl={DISCORD_INVITE_URL}
                    onCancel={() => {
                        setPasswordView("selected");
                        setRecovering(false);
                    }}
                    onRecovered={(name, password) => {
                        setRecovering(false);
                        setLoginName(name);
                        setLoginPassword("");
                        setPasswordView("selected");
                        return enter(name, password);
                    }}
                />
            </div>
        );
    }

    return (
        <div className="landing-auth-card landing-login-card start-card login-gate">
            <div className="landing-login-head">
                <div className="landing-login-art">
                    <span className="landing-login-art-media art-backdrop" style={artBackdropStyle(LOGIN_ART)}>
                        <img className="art-backdrop-feather" src={LOGIN_ART} alt="" aria-hidden="true" />
                    </span>
                    <div className="landing-login-art-copy">
                        <h2 className="start-card-title landing-login-art-title">Enter the village</h2>
                    </div>
                </div>
            </div>

            {notice && <p className="start-hint landing-auth-notice">{notice}</p>}
            {error && <p {...alertProps}>{error.message}</p>}

            {selection && <p role="status" className="start-hint">Loading your character…</p>}
            <div className="landing-auth-body">
                {showPasswordForm && (
                    <div className="gate-password-form" onChange={() => error && setError(undefined)}>
                        <div className="start-field">
                            <label className="start-field-label" htmlFor="gate-name">
                                <span className="start-field-icon"><IconUser /></span>
                                Name
                            </label>
                            <input
                                id="gate-name"
                                className="start-input"
                                {...invalidField("name")}
                                value={loginName}
                                readOnly={busy}
                                onChange={(e) => setLoginName(e.target.value)}
                                placeholder="Enter existing shinobi name"
                                autoComplete="username"
                                autoFocus={passwordView === "selected"}
                            />
                        </div>

                        <div className="start-field">
                            <label className="start-field-label" htmlFor="gate-password">
                                <span className="start-field-icon"><IconLock /></span>
                                Password
                            </label>
                            <span className="start-input-wrap">
                                <input
                                    id="gate-password"
                                    className="start-input has-toggle"
                                    {...invalidField("password")}
                                    type={showLoginPw ? "text" : "password"}
                                    value={loginPassword}
                                    readOnly={busy}
                                    onChange={(e) => setLoginPassword(e.target.value)}
                                    onKeyDown={(e) => e.key === "Enter" && void submitLogin()}
                                    placeholder="Enter your password"
                                    autoComplete="current-password"
                                />
                                <button
                                    type="button"
                                    className="start-eye-btn"
                                    onClick={() => setShowLoginPw((s) => !s)}
                                    aria-label={showLoginPw ? "Hide password" : "Show password"}
                                    aria-pressed={showLoginPw}
                                >
                                    {showLoginPw ? <IconEyeOff /> : <IconEyeOpen />}
                                </button>
                            </span>
                        </div>

                        <button
                            className="start-primary-btn landing-login-primary"
                            onClick={() => void submitLogin()}
                            disabled={busy}
                        >
                            {status || "Enter village"}
                        </button>
                    </div>
                )}

                {remembered.length > 0 && (
                    <div className="gate-remembered">
                        <p className="gate-section-label">Continue as</p>
                        {remembered.map(({ name, accountName, guest }) => (
                            <button
                                key={name}
                                type="button"
                                className="gate-account-chip"
                                // The visible label is just the name; spell the
                                // action out for screen readers, since a bare
                                // name gives no clue what pressing it does.
                                aria-label={`Continue as ${accountName || name}${guest ? " (guest character)" : ""}`}
                                disabled={Boolean(status) || selection === name}
                                onClick={() => void resume(name)}
                            >
                                {/* The player's initial, not a shared icon. Three
                                    identical crests read as an unfinished list;
                                    a letter distinguishes them using the only
                                    thing this browser actually knows offline —
                                    the saved blob deliberately keeps no portrait. */}
                                <span className="gate-account-avatar" aria-hidden="true">{(accountName || name).charAt(0).toUpperCase()}</span>
                                <span className="gate-account-name">{accountName || name}</span>
                                {guest && <span className="gate-account-tag">Guest</span>}
                                <span className="gate-account-go" aria-hidden="true">›</span>
                            </button>
                        ))}
                    </div>
                )}

                {(googleReady || guestReady) && (
                    <div className="gate-doors">
                        {remembered.length > 0 && <p className="gate-section-label">Or start fresh</p>}
                        {googleReady && (
                            <button
                                type="button"
                                className="gate-google-btn"
                                onClick={() => void beginGoogle()}
                                disabled={busy}
                            >
                                <GoogleMark />
                                <span>Sign in with Google</span>
                            </button>
                        )}
                        {guestReady && (<>
                            <button
                                type="button"
                                className="gate-guest-btn"
                                onClick={() => { setError(undefined); onPlayAsGuest(); }}
                                disabled={busy}
                            >
                                Play as a guest
                            </button>
                            {/* Say what a guest cannot do BEFORE the choice. A
                                player who finds the tavern shut after hours of
                                play reads it as the game breaking; the same
                                rule, known up front, reads as a fair trade. */}
                            <p className="hint gate-guest-note">
                                Guests unlock the tavern and messages by linking Google or adding a password in Settings.
                            </p>
                        </>)}
                    </div>
                )}

                {!showPasswordForm && (
                    <button
                        type="button"
                        className="landing-auth-secondary gate-password-toggle"
                        disabled={busy} onClick={() => setPasswordView("selected")}
                    >
                        Use a name and password
                    </button>
                )}

                <button type="button" className="landing-auth-secondary" disabled={busy} onClick={onCreateAccount}>
                    Create a new shinobi
                </button>

                {/* Recovery is self-serve for anyone holding a recovery code, and
                    still moderator-only for anyone who is not — accounts carry no
                    email, so there is no ownership signal to check against. The
                    form says so itself rather than letting people find out after
                    filling it in. */}
                <button
                    type="button"
                    className="landing-auth-secondary gate-recovery-toggle"
                    disabled={busy}
                    onClick={() => { setError(undefined); setRecovering(true); }}
                >
                    Forgotten your password?
                </button>
            </div>
        </div>
    );
}
