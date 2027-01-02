/*
 * Self-service password change.
 *
 * Posts the existing `change` action to /api/player-auth, which verifies the
 * current password server-side, re-hashes with scrypt, and mints a fresh
 * session token. We then update the locally-stored credential. Self-contained —
 * it only needs the player's name (the current password is typed, never read
 * from storage, so this works in token-first mode where the plaintext password
 * isn't persisted).
 *
 * Validation mirrors the server: 8-128 chars with a letter and a number.
 */
import { useState } from "react";
import { postAccountSetting } from "../lib/settings-account-request";
import { PLAYER_PASSWORD_MAX_LENGTH, playerPasswordPolicyError } from "../lib/player-auth-policy";
import { refreshAccountStatus } from "../lib/account-status";
import { clearGuestSessionFor } from "../lib/guest-play";
import { RecoveryCodeCard } from "./RecoveryCodeCard";

// Show a single code, whether it arrived with a first password or was
// explicitly replaced. Never put the credential in a React key or storage.
export function PasswordSettings({ playerName }: { playerName: string }) {
    const [code, setCode] = useState("");
    return <>
        <ChangePasswordCard playerName={playerName} onIssued={setCode} />
        <RecoveryCodeCard key={code ? "issued" : "form"} playerName={playerName} code={code} onCode={setCode} />
    </>;
}

function ChangePasswordCard({ playerName, onIssued }: { playerName: string; onIssued: (code: string) => void }) {
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const [show, setShow] = useState(false);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

    async function submit() {
        if (busy) return;
        setMsg(null);
        const policyError = playerPasswordPolicyError(next);
        if (policyError) return setMsg({ kind: "err", text: policyError });
        if (next !== confirm) return setMsg({ kind: "err", text: "New passwords do not match." });
        if (next === current) return setMsg({ kind: "err", text: "New password must differ from the current one." });

        setBusy(true);
        try {
            const data = await postAccountSetting({
                action: "change",
                name: playerName,
                ...(current ? { oldPassword: current } : {}),
                newPassword: next,
            });
            if (data.ok) {
                // A guest who just set their first password is no longer a
                // throwaway account, so the tavern and messages open. Re-read
                // the standing rather than assuming, and it lifts without a
                // reload. Harmless for an ordinary password change.
                void refreshAccountStatus();
                // The server has retired this guest's resume key, so the browser
                // must stop listing the character as a guest ("Guest" chip, the
                // two-week release warning).
                clearGuestSessionFor(playerName, (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase());
                // The same call that opens those surfaces is the one that
                // retires the browser's resume key, so this is also where the
                // replacement credential arrives.
                if (data.recoveryCode) onIssued(data.recoveryCode);
                setMsg({
                    kind: "ok",
                    text: data.recoveryCode
                        ? "Password set. Save the recovery code below."
                        : "Password changed.",
                });
                setCurrent(""); setNext(""); setConfirm("");
            } else {
                setMsg({ kind: "err", text: data.error || "Could not change password." });
            }
        } catch {
            setMsg({ kind: "err", text: "Could not confirm the change. Check whether your new password works before retrying." });
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="change-password-card">
            <h3>Change Password</h3>
            <div className="change-password-fields">
                <input
                    readOnly={busy}
                    type={show ? "text" : "password"}
                    aria-label="Current password"
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                    placeholder="Current password"
                    aria-describedby="change-password-current-help"
                    autoComplete="current-password"
                />
                <small id="change-password-current-help" className="hint">Leave blank if you sign in with Google or play as a guest without a password.</small>
                <input
                    readOnly={busy}
                    type={show ? "text" : "password"}
                    aria-label="New password"
                    value={next}
                    onChange={(e) => setNext(e.target.value)}
                    maxLength={PLAYER_PASSWORD_MAX_LENGTH}
                    placeholder="New password"
                    autoComplete="new-password"
                />
                <input
                    readOnly={busy}
                    type={show ? "text" : "password"}
                    aria-label="Confirm new password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    maxLength={PLAYER_PASSWORD_MAX_LENGTH}
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    onKeyDown={(e) => { if (e.key === "Enter") void submit(); }}
                />
            </div>
            <label className="change-password-show">
                <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
            </label>
            {msg && (
                <p className="hint" style={{ color: msg.kind === "ok" ? "var(--green-400)" : "var(--red-400)", marginTop: 6 }}>
                    {msg.text}
                </p>
            )}
            <button disabled={busy || !next || !confirm} onClick={() => void submit()}>
                {busy ? "Saving…" : "Update password"}
            </button>
        </div>
    );
}
