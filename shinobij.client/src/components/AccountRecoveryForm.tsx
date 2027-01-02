/*
 * "Forgotten your password?" — redeeming a recovery code for a new one.
 *
 * The only unauthenticated form in the game that can set a credential, so the
 * copy has two jobs beyond collecting three fields.
 *
 * The first is not lying about coverage. A player who never generated a code
 * cannot be recovered by anything on this screen, and saying so immediately is
 * kinder than letting them try their name a dozen times first. The moderator
 * route stays visible for exactly that person.
 *
 * The second is not becoming an oracle. The server answers a wrong code, an
 * account with no code, and a name nobody has ever registered with one
 * identical response — the shinobi leaderboard is a public list of names worth
 * probing. This form must not undo that by rendering different messages, so it
 * shows whatever the server said and never adds its own interpretation of it.
 */
import { useRef, useState, type InputHTMLAttributes } from "react";
import { useGateError } from "../lib/use-gate-error";
import { formatRecoveryCode, formatRecoveryCodeInput, looksLikeRecoveryCode, normalizeRecoveryCode } from "../lib/recovery-code";
import { PLAYER_PASSWORD_MAX_LENGTH, playerPasswordPolicyError } from "../lib/player-auth-policy";

export type AccountRecoveryFormProps = {
    /** Prefills the name field when we already know who was trying to sign in. */
    initialName?: string;
    /** Handed the name and new password on success, so the caller can sign in. */
    onRecovered: (name: string, password: string) => void | Promise<void>;
    onCancel: () => void;
    /** Where a player with no code is sent instead. */
    helpUrl: string;
};

type RecoveryField = "name" | "code" | "next" | "confirm";

// Opening or finishing recovery replaces a taller view. Keep the previous
// scroll position from dropping the player halfway through the new form.
function focusStep(node: HTMLElement | null) {
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "start", behavior: "instant" });
}

type RecoverResponse = { ok?: boolean; error?: string; token?: string; recoveryCode?: string };

export function AccountRecoveryForm({ initialName = "", onRecovered, onCancel, helpUrl }: AccountRecoveryFormProps) {
    const [name, setName] = useState(initialName);
    const [code, setCode] = useState("");
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const sending = useRef(false);
    const [busy, setBusy] = useState(false);
    const { error, setError, alertProps, invalidField } = useGateError<RecoveryField>();
    const [replacement, setReplacement] = useState("");
    const [done, setDone] = useState(false);

    function field(key: RecoveryField, label: string, input: InputHTMLAttributes<HTMLInputElement>) {
        const id = "recover-" + key;
        return (
            <div className="start-field">
                <label htmlFor={id} className="start-field-label">{label}</label>
                <input
                    id={id}
                    className="start-input"
                    readOnly={busy}
                    {...input}
                    {...invalidField(key)}
                />
                {error?.field === key && <p {...alertProps}>{error.message}</p>}
            </div>
        );
    }

    async function submit() {
        if (sending.current) return;
        setError(undefined);
        if (name.trim().length < 2) return setError({ field: "name", message: "Enter your shinobi name." });
        if (!looksLikeRecoveryCode(code)) {
            return setError({ field: "code", message: "A recovery code is 20 characters, in four groups of five." });
        }
        const policyError = playerPasswordPolicyError(next);
        if (policyError) return setError({ field: "next", message: policyError });
        if (next !== confirm) return setError({ field: "confirm", message: "New passwords do not match." });

        sending.current = true;
        setBusy(true);
        try {
            const r = await fetch("/api/player-auth", {
                method: "POST",
                signal: AbortSignal.timeout(20_000),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "recover",
                    name: name.trim(),
                    recoveryCode: normalizeRecoveryCode(code),
                    newPassword: next,
                }),
            });
            const data = (await r.json().catch(() => ({}))) as RecoverResponse;
            if (r.ok && data?.ok === true && !data.error) {
                // A fresh code comes back with the new password, so nobody
                // finishes recovery holding nothing. Show it before signing in.
                setReplacement(formatRecoveryCode(normalizeRecoveryCode(data.recoveryCode)));
                setCode("");
                setConfirm("");
                setDone(true);
                return;
            }
            if (r.status === 429) {
                setError({ message: "Too many attempts. Wait a few minutes and try again." });
                return;
            }
            // Echo the server verbatim. Anything cleverer risks distinguishing
            // "no such shinobi" from "wrong code", which is the whole point of
            // the single message on that side.
            setError({ message: typeof data?.error === "string" && data.error || "Could not recover this account." });
        } catch {
            setError({ message: "Could not confirm the reset. Try signing in with the new password before using the code again." });
        } finally {
            sending.current = false;
            setBusy(false);
        }
    }

    if (done) {
        return (
            <div className="gate-recovery-form" role="group" aria-label="Account recovered">
                <h2 key="done" className="gate-section-label" ref={focusStep} tabIndex={-1}>Password reset</h2>
                {replacement ? (
                    <>
                        <p className="start-hint">
                            Your password is set. Here is your <strong>new</strong> recovery code. The
                            one you just used is spent. Write this one down.
                        </p>
                        <output className="recovery-code-value">{replacement}</output>
                    </>
                ) : (
                    <p className="start-hint">
                        Your password is set. Generate a new recovery code from Settings. The one
                        you just used is spent.
                    </p>
                )}
                <button
                    className="start-primary-btn"
                    onClick={() => void onRecovered(name.trim(), next)}
                >
                    Enter village
                </button>
            </div>
        );
    }

    return (
        <div
            className="gate-recovery-form"
            onChange={() => error && setError(undefined)}
            // Enter in the last field submits. It is handled here, not in the
            // field's own props, because submit() reads the double-submit ref
            // and field() runs during render.
            onKeyDown={e => e.key === "Enter" && (e.target as HTMLElement).id === "recover-confirm" && void submit()}
        >
            <h2 className="gate-section-label" ref={focusStep} tabIndex={-1}>Recover with a code</h2>
            {error && !error.field && <p {...alertProps}>{error.message}</p>}

            {field("name", "Name", {
                value: name,
                onChange: e => setName(e.target.value),
                placeholder: "Your shinobi name",
                autoComplete: "username",
            })}
            {field("code", "Recovery code", {
                className: "start-input recovery-code-input",
                value: code,
                onChange: e => setCode(formatRecoveryCodeInput(e.target.value)),
                placeholder: "XXXXX-XXXXX-XXXXX-XXXXX",
                autoComplete: "one-time-code",
                spellCheck: false,
                autoCapitalize: "characters",
            })}
            {field("next", "New password", {
                type: "password",
                value: next,
                onChange: e => setNext(e.target.value),
                maxLength: PLAYER_PASSWORD_MAX_LENGTH,
                placeholder: "New password",
                autoComplete: "new-password",
            })}
            {field("confirm", "Confirm password", {
                type: "password",
                value: confirm,
                onChange: e => setConfirm(e.target.value),
                maxLength: PLAYER_PASSWORD_MAX_LENGTH,
                placeholder: "Confirm new password",
                autoComplete: "new-password",
            })}

            <button className="start-primary-btn" onClick={() => void submit()} disabled={busy}>
                {busy ? "Checking…" : "Reset password"}
            </button>
            {busy && <p className="start-hint" role="status">The reset may still finish if you leave. Stay to see your new recovery code.</p>}
            <button type="button" className="landing-auth-secondary" onClick={onCancel}>
                Back to sign in
            </button>

            <p className="start-hint landing-auth-help">
                No recovery code? Accounts have no email address. A moderator can help reset your
                password after verifying that this character is yours.
                <a href={helpUrl} target="_blank" rel="noopener noreferrer">Get help on Discord</a>
            </p>
        </div>
    );
}
