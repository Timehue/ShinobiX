import { capturePlayerSession } from "../authFetch";
import { playerSlug } from "./utils";

export const DELETE_ACCOUNT_ERRORS = {
    auth: "Your sign-in could not be verified. Sign in again and check Settings before retrying deletion.",
    waiting: "The deletion request is not ready. Open Settings to check the 24-hour waiting period.",
    network: "Couldn't confirm deletion with the server. Check your connection and retry to finish safely.",
    server: "The server could not fully delete this character. Try again in a moment to finish the deletion.",
} as const;

export type DeletionStatus = {
    name: string;
    requestedAt: number | null;
    availableAt: number | null;
    serverNow: number;
    ready: boolean;
};

/** The server owns the clock. A contradictory or incomplete receipt must
 * never enable permanent deletion or claim a cancellation succeeded. */
export function confirmedDeletionStatus(
    value: unknown, player: string, action?: "request" | "cancel",
): value is DeletionStatus {
    if (!value || typeof value !== "object") return false;
    const data = value as Partial<DeletionStatus> & { ok?: boolean; error?: unknown };
    const { serverNow, availableAt, requestedAt, ready } = data;
    // The server answers with the account slug ("darkwolf" for "Dark Wolf").
    if (data.ok !== true || data.error || typeof data.name !== "string" || playerSlug(data.name) !== playerSlug(player)
        || typeof serverNow !== "number" || !Number.isSafeInteger(serverNow) || serverNow <= 0) return false;
    if (requestedAt === null) return action !== "request" && availableAt === null && ready === false;
    return action !== "cancel" && typeof requestedAt === "number" && Number.isSafeInteger(requestedAt)
        && requestedAt > 0 && availableAt === requestedAt + 86_400_000 && availableAt <= 8.64e15
        && ready === (serverNow >= availableAt);
}

export type AccountDeletionResult =
    | { ok: true }
    | { ok: false; reason: "auth" | "server" | "network" | "waiting" };

export async function deleteServerAccount(accountName: string, password = ""): Promise<AccountDeletionResult> {
    const slug = accountName.toLowerCase();
    const passwordHeaders: Record<string, string> = password ? { "x-player-password": password } : {};
    const rejected = (response: Response) => response.status === 401 || response.status === 403;
    const current = capturePlayerSession();
    const settled = async (response: Response) => {
        if (response.status === 204) return true;
        if (!response.ok) return false;
        const data = await response.json().catch(() => null);
        return data?.ok === true && !data.error;
    };
    try {
        // Delete the save before revoking the auth record. In the token path,
        // firing these requests in parallel allowed auth deletion to rotate the
        // session epoch while save deletion was still authenticating, producing
        // an intermittent 401 and leaving the character behind. A partial server
        // failure is retryable. A missing route cannot confirm either step.
        const saveRes = await fetch(`/api/save/${encodeURIComponent(slug)}`, {
            method: "DELETE",
            signal: AbortSignal.timeout(20_000),
            headers: passwordHeaders,
        });
        if (saveRes.status === 409) return { ok: false, reason: "waiting" };
        if (!await settled(saveRes) || !current()) return { ok: false, reason: rejected(saveRes) ? "auth" : "server" };

        const authRes = await fetch("/api/player-auth", {
            method: "POST",
            signal: AbortSignal.timeout(20_000),
            headers: { "Content-Type": "application/json", ...passwordHeaders },
            body: JSON.stringify({ action: "delete", name: slug, ...(password ? { password } : {}) }),
        });
        if (authRes.status === 409) return { ok: false, reason: "waiting" };
        if (await settled(authRes) && current()) return { ok: true };
        return { ok: false, reason: rejected(authRes) ? "auth" : "server" };
    } catch {
        return { ok: false, reason: "network" };
    }
}
