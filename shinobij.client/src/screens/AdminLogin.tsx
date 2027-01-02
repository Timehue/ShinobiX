import { useLayoutEffect, useRef, useState } from "react";
import { useAdminView } from "../lib/use-admin-view";
import { playerSlug } from "../lib/utils";
import { normalizeRecoveryCode } from "../lib/recovery-code";
import { gameConfirm } from "../components/GameAlert";
import { type AdminAccount, type AdminRole, type Screen } from "../App";
import { PLAYER_PASSWORD_MAX_LENGTH, playerPasswordPolicyError } from "../lib/player-auth-policy";
import { RecoveryCodeReveal } from "../components/RecoveryCodeCard";

const ADMIN_PW_MISSING = "❌ Admin password missing. Log out and back into admin.";

export function AdminLogin({ onLogin, setScreen }: { onLogin: (account: AdminAccount, password: string, role: AdminRole, token: string | null) => void; setScreen: (screen: Screen) => void }) {
    // Require direct entry on this screen; never shuttle an admin password
    // through browser storage merely to avoid retyping it.
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const pending = useRef<AbortController | null>(null);
    useLayoutEffect(() => () => { pending.current?.abort(); }, []);

    async function submit() {
        const pw = password.trim();
        if (!pw || pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setLoading(true);
        setError("");
        try {
            const response = await fetch('/api/admin-auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: pw }),
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
            });
            const data = await response.json().catch(() => null);
            if (controller.signal.aborted) return;
            // Legacy servers omitted both fields together. Never infer a role
            // from a partial or conflicting modern response.
            const legacy = data?.account === undefined && data?.role === undefined && data?.token == null;
            const validPair = (data?.account === "Admin 1" && data?.role === "full")
                || (data?.account === "Admin 2" && data?.role === "content");
            if (!response.ok || data?.success !== true || data.error || (!validPair && !legacy)
                || (data.token != null && (typeof data.token !== "string" || !data.token.trim()))) {
                setError(typeof data?.error === "string" && data.error ? data.error : "Sign-in could not be confirmed.");
                setPassword("");
                return;
            }
            onLogin(legacy ? "Admin 1" : data.account, pw, legacy ? "full" : data.role, data.token ?? null);
        } catch {
            if (!controller.signal.aborted) setError("Could not reach server. Try again.");
        } finally {
            if (!controller.signal.aborted) setLoading(false);
            pending.current = null;
        }
    }

    return (
        <div className="card creator-card">
            <h2>Admin Login</h2>
            <label htmlFor="admin-login-pw">Password</label>
            <input
                id="admin-login-pw"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="Enter admin password"
                disabled={loading}
            />
            {error && <p style={{ color: "var(--danger, #e55)", margin: "4px 0" }}>{error}</p>}
            <div className="menu">
                <button onClick={submit} disabled={loading || !password.trim()}>
                    {loading ? "Checking…" : "Login"}
                </button>
                <button onClick={() => setScreen("start")} disabled={loading}>Back</button>
            </div>
        </div>
    );
}

/*
 * Operator-assisted account recovery.
 *
 * Two tools, and the order they appear in is the order to reach for them.
 *
 * The default issues a RECOVERY CODE to relay to the player, who then sets
 * their own password. The operator never learns a working credential for
 * somebody else's shinobi, and nothing that ends up on the account has passed
 * through a Discord log. This is the right answer to "I forgot my password",
 * which is nearly every request.
 *
 * Setting a password directly is kept behind a disclosure, for the case the
 * code hand-off cannot serve: an account someone else is ALREADY in. There the
 * point is to make the attacker's known password stop working immediately
 * rather than whenever the player gets round to redeeming a code.
 */
type Repair = "admin-recovery" | "adminreset" | "delete";
const emptyForm = { targetName: "", newPw: "", dropGoogle: false, showDirectReset: false };

function useAccountRepair(adminPw: string) {
    const { owner, clear, request, view, busy, message } = useAdminView<string>(adminPw);
    const [form, setForm] = useState({ owner, ...emptyForm });
    const draft = form.owner === owner ? form : emptyForm;
    const name = playerSlug(draft.targetName);
    const disabled = busy || !adminPw;
    const policyError = draft.showDirectReset && draft.newPw ? playerPasswordPolicyError(draft.newPw) : null;

    function update(patch: Partial<typeof emptyForm>) {
        if (busy) return;
        clear();
        setForm({ owner, ...draft, ...patch });
    }

    function target(targetName: string) {
        update({ targetName, newPw: "", dropGoogle: false });
    }

    function submit(action: Repair) {
        if (disabled || !name || (action === "adminreset" && (!draft.newPw.trim() || policyError))) return;
        const unlink = action === "adminreset" && draft.dropGoogle;
        const prompt = action === "delete"
            ? `Clear the sign-in record, linked sign-in and recovery code for ${name}? This repair requires a missing character save.`
            : action === "adminreset"
                ? `Reset the password for ${name}${unlink ? " and remove any linked Google account" : ""}? This signs the player out on every device.`
                : `Issue a new recovery code for ${name}? This replaces the previous code and signs the player out on every device.`;
        const confirmLabel = action === "delete" ? "Clear lock" : action === "adminreset" ? "Confirm reset" : "Issue code";
        const success = action === "delete"
            ? `Auth lock cleared for ${name}. They can register again.`
            : action === "adminreset"
                ? `Password reset for ${name}${unlink ? " and any Google link removed" : ""}. Ask the player to change it.`
                : `Code generated for ${name}. Existing sessions have been signed out.`;

        void request(async signal => {
            const response = await fetch("/api/player-auth", {
                method: "POST", signal,
                headers: { "Content-Type": "application/json", "x-admin-password": adminPw },
                body: JSON.stringify({
                    action, name,
                    ...(action === "delete" ? { onlyIfNoSave: true } : {}),
                    ...(action === "adminreset" ? { newPassword: draft.newPw } : {}),
                    ...(unlink ? { dropGoogle: true } : {}),
                }),
            });
            const data = await response.json().catch(() => null);
            signal.throwIfAborted();
            if (!response.ok || data?.ok !== true || data.error || (data.name !== undefined && data.name !== name)) {
                throw new Error(typeof data?.error === "string" ? data.error : "Check the player record before retrying.");
            }
            if (action === "admin-recovery") {
                const code = normalizeRecoveryCode(data.recoveryCode);
                if (data.name !== name || !code) throw new Error("The code or account could not be verified.");
                return code;
            }
            setForm({ owner, ...emptyForm });
            return "";
        }, success, signal => gameConfirm(prompt, { title: "Confirm account recovery", confirmLabel, danger: true, signal }));
    }

    const feedback = !adminPw ? ADMIN_PW_MISSING : policyError || message;
    const success = view !== undefined && !busy && !!adminPw;
    const status = feedback && (
        <p role={busy || success ? "status" : "alert"} className="hint"
            style={{ color: busy ? undefined : success ? "var(--green-400)" : "var(--red-400)", margin: 0 }}>
            {feedback}
        </p>
    );
    const playerField = (
        <input aria-label="Player name" placeholder="Player name" disabled={disabled} value={draft.targetName}
            onChange={e => target(e.target.value)} style={{ flex: 1, minWidth: 140 }} />
    );
    return { draft, disabled, name, policyError, playerField, status, submit, update, issuedCode: busy ? "" : view, clear };
}

export function AdminPasswordReset({ adminPw }: { adminPw: string }) {
    const { draft, disabled, name, policyError, playerField, status, submit, update, issuedCode, clear } = useAccountRepair(adminPw);
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <p className="hint" style={{ margin: 0 }}>
                Verify who the player is before sending a recovery code. They redeem it on the login screen and choose their own password.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {playerField}
                {!draft.showDirectReset && <button type="button" disabled={disabled || !name || !!issuedCode}
                    onClick={() => submit("admin-recovery")}>Generate recovery code</button>}
            </div>
            {issuedCode && <RecoveryCodeReveal code={issuedCode} onDone={clear}
                warning="Send this code to the verified player. It is shown once and works once." />}
            {status}
            {!draft.showDirectReset ? (
                <button type="button" className="recovery-code-dismiss" style={{ alignSelf: "flex-start" }} disabled={disabled}
                    onClick={() => update({ showDirectReset: true })}>
                    Set a password directly instead
                </button>
            ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <p className="hint" style={{ margin: 0 }}>
                        Only use this for a compromised account. A recovery code leaves the old password valid until redeemed.
                        Ask the player to choose a new password as soon as they sign in.
                    </p>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <input type="password" aria-label="New password" autoComplete="new-password" disabled={disabled}
                            placeholder="New password (8-128, letter + number)" value={draft.newPw} maxLength={PLAYER_PASSWORD_MAX_LENGTH}
                            onChange={e => update({ newPw: e.target.value })} style={{ flex: 1, minWidth: 160 }} />
                        <button type="button" disabled={disabled || !name || !draft.newPw.trim() || !!policyError}
                            onClick={() => submit("adminreset")}>Reset password</button>
                        <button type="button" className="recovery-code-dismiss" disabled={disabled}
                            onClick={() => update({ showDirectReset: false, newPw: "", dropGoogle: false })}>Cancel</button>
                    </div>
                    <label className="hint" style={{ display: "flex", gap: 6, alignItems: "center", margin: 0 }}>
                        <input type="checkbox" disabled={disabled} checked={draft.dropGoogle} onChange={e => update({ dropGoogle: e.target.checked })} />
                        Also remove any linked Google account (an attacker may have linked their own)
                    </label>
                </div>
            )}
        </div>
    );
}

export function AdminClearAuthLock({ adminPw }: { adminPw: string }) {
    const { disabled, name, playerField, status, submit } = useAccountRepair(adminPw);
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <p className="hint" style={{ margin: 0 }}>Use this when a sign-in record with no character save blocks registration. For a player with a save, use account recovery.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {playerField}
                <button type="button" disabled={disabled || !name} onClick={() => submit("delete")}>Clear Auth Lock</button>
            </div>
            {status}
        </div>
    );
}
