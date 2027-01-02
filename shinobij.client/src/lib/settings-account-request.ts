import { capturePlayerSession, getSocketAuth, setActivePlayer } from "../authFetch";
import { renewActivePlayerToken } from "./player-accounts";
import { formatRecoveryCode, normalizeRecoveryCode } from "./recovery-code";

type Setting = { name: string } & (
    | { action: "change"; oldPassword?: string; newPassword: string }
    | { action: "recovery-issue"; password?: string }
    | { action: "google-unlink"; password: string }
    | { action: "logout-others" }
);

type Result = { ok: boolean; status: number; error?: string; recoveryCode?: string };

// Keep credential rotations in order across cards and Settings remounts.
// Only a session check lives here. Passwords and codes stay with the caller.
let pending: (() => boolean) | undefined;
const changed = { ok: false, status: 409, error: "Your session changed. Reopen Settings." };

export async function postAccountSetting(request: Setting): Promise<Result> {
    if (!request.name || getSocketAuth().name?.toLowerCase() !== request.name.toLowerCase()) return changed;
    if (pending?.()) return { ok: false, status: 409, error: "Another sign-in setting is still saving." };
    const current = capturePlayerSession();
    pending = current;
    try {
        const response = await fetch("/api/player-auth", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request),
            signal: AbortSignal.timeout(20_000),
        });
        const { status } = response;
        const data = await response.json().catch(() => null);
        if (!current()) return changed;
        if (!response.ok || data?.ok !== true || data.error) {
            return { ok: false, status, error: typeof data?.error === "string" ? data.error : undefined };
        }
        const recoveryCode = formatRecoveryCode(normalizeRecoveryCode(data.recoveryCode));
        if (request.action === "recovery-issue") {
            return { ok: !!recoveryCode, status, recoveryCode };
        }
        if (typeof data.token === "string" && data.token.trim()) {
            renewActivePlayerToken(data.token);
        } else if (data.token !== undefined || getSocketAuth().token) {
            return { ok: false, status, error: "Could not confirm your new session. Sign in again." };
        } else if (request.action === "change") {
            // A server without token support needs the password in memory.
            setActivePlayer(request.name, request.newPassword);
        }
        return { ok: true, status, recoveryCode: request.action === "change" ? recoveryCode : undefined };
    } finally {
        if (pending === current) pending = undefined;
    }
}
