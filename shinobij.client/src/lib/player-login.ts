// The credential half of signing in, drained verbatim out of App.tsx.
//
// This is only the "is this really you" conversation with the server. Loading
// the save and painting the game stays in App, which owns that state. Keeping
// the two apart is what lets Google sign-in, guest resume, and a remembered
// account all reuse the same second half without re-implementing this first one.

import { beginSessionLoad, sessionLoadFetch } from "./session-load-authority";
import { readPlayerSaveSnapshot } from './save-api';
import { isTokenExpired } from "../authFetch";
import { accountKey, forgetAccountToken, loadPlayerAccounts, savePlayerAccounts } from "./player-accounts";
import { clearSavePreview } from "./save-preview";
import { clearGuestSessionFor, loadGuestSession, resumeGuestSession } from "./guest-play";
import { DISCORD_INVITE_URL } from "../constants/game";
import {
    authRateLimitMessage,
    requiresLegacyAdminRecovery,
    type PlayerAuthResponse,
} from "./player-auth-policy";

/** An interrupted registration can leave a login without a save. Only a
 * confirmed release lets the player reuse that name. The server checks for
 * a live save before releasing the record. */
export async function releaseIncompleteRegistration(name: string, password?: string): Promise<boolean> {
    try {
        const response = await sessionLoadFetch("/api/player-auth", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete", name: accountKey(name), ...(password ? { password } : {}) }),
        });
        if (!response.ok) return false;
        const receipt = await response.json();
        return receipt?.ok === true && !receipt.error;
    } catch {
        return false;
    }
}

export function forgetRemovedPlayer(name: string): void {
    const key = accountKey(name);
    if (!key) return;
    const accounts = loadPlayerAccounts();
    delete accounts[key];
    savePlayerAccounts(accounts);
    clearSavePreview(name);
    clearGuestSessionFor(name, (a, b) => accountKey(a) === accountKey(b));
}

export const FORGOT_PASSWORD_HINT =
    `Player name or password is incorrect.\n\nCheck for typos and capitals in your name. If you've forgotten your password, choose "Forgotten your password?" to use a recovery code. Without one, ask a moderator on Discord (${DISCORD_INVITE_URL.replace(/^https:\/\//, "")}) to verify your character and reset it.`;

export type PlayerLoginResult =
    /** Credentials accepted. `token` is absent when SESSION_SECRET is unset server-side. */
    | { status: "ok"; token?: string; name?: string }
    /** The attempt was abandoned because a newer session load started. */
    | { status: "superseded" }
    /** Show `message` and stay on the login screen. */
    | { status: "rejected"; message: string }
    /** This account signs in another way entirely. */
    | { status: "passwordless"; google: boolean; message: string };

/**
 * Fetch a player's save, retrying once past a storage hiccup.
 *
 * Null means the request never got an answer at all — distinct from a response
 * that says 404, which is a real (and separately handled) verdict about the
 * account. Callers must not treat "could not reach the server" as "no save".
 */
export async function fetchPlayerSave(name: string, isCurrent: () => boolean): Promise<Response | null> {
    let response: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 2000));
            if (!isCurrent()) return null;
            // authFetch attaches the minted token to this relative /api/ URL.
            response = await sessionLoadFetch(`/api/save/${encodeURIComponent(name.toLowerCase())}`, undefined, 20000);
            if (!isCurrent()) return null;
            if (response.ok) {
                try { await readPlayerSaveSnapshot(await response.clone().json(), name); }
                catch { response = new Response(null, { status: 503 }); }
                if (!isCurrent()) return null;
            }
            if (response.status !== 503) break; // 503 = storage unavailable, retry
        } catch { /* timeout/network — retry */ }
    }
    return response;
}

/**
 * What a failed save pull actually said.
 *
 * 401/403 is the CREDENTIAL dying, not the save going missing. They are
 * different failures with different fixes, and reporting the second when it was
 * really the first is how a player concludes the game ate their character.
 */
export type SaveLoadFailure = "expired" | "no-save" | "unreachable";

export function saveLoadFailure(status: number): SaveLoadFailure {
    if (status === 401 || status === 403) return "expired";
    if (status === 404) return "no-save";
    // 5xx / storage unavailable. Say nothing about the save — it is fine.
    return "unreachable";
}

/**
 * Said whenever a stored credential turns out to be dead — the same sentence
 * whether the gate could tell locally or only found out from a 401, because to
 * the player it is one situation with one fix. The last clause is the whole
 * point: this message replaced one that told them their save was missing.
 */
export const SESSION_ENDED_MESSAGE =
    "That shinobi's session has ended on this device. Sign in again. No progress is lost.";

export const SAVE_UNREACHABLE_MESSAGE = "Could not load your save from the server. Try again in a moment.";

const VERIFY_UNREACHABLE = "Could not reach server to verify password. Check your connection and try again.";

/** Remembered entries keep their immutable ID even when the login label changes. */
export async function continueRememberedPlayer(
    name: string,
    enterWithToken: (name: string, token?: string, opts?: { silentExpiry?: boolean }) => Promise<SaveLoadFailure | "ok" | "superseded">,
    generation: Parameters<typeof beginSessionLoad>[0],
): Promise<void> {
    const stored = loadPlayerAccounts()[accountKey(name)]?.token;
    // Expired credentials cannot load a save. A revoked but unexpired token
    // still needs the server verdict before falling back to guest resume.
    if (stored && isTokenExpired(stored)) forgetAccountToken(name);
    else if (stored) {
        const outcome = await enterWithToken(name, stored, { silentExpiry: true });
        if (outcome !== "expired") return;
    }
    // Reserve this selection before waiting for a token. A later click, even on
    // the same character, owns the next sign-in and any messages it produces.
    const selection = beginSessionLoad(generation, name);
    const key = accountKey(name);
    const session = key && loadGuestSession(key);
    if (session) {
        const guest = await resumeGuestSession(session);
        if (!selection.isCurrent()) return;
        if (guest.status === "resumed") { await enterWithToken(guest.name, guest.token); return; }
        if (guest.status === "failed") { alert("Could not resume your guest character. Please try again."); return; }
    }
    alert(SESSION_ENDED_MESSAGE);
}

/**
 * Verify a name + password against the server.
 *
 * Retries once, because a cold Supabase connection routinely makes the first
 * call slow enough to look like a failure — and reporting a storage hiccup as a
 * wrong password is how a player concludes the game ate their account.
 */
export async function verifyPlayerCredentials(
    name: string,
    password: string,
    isCurrent: () => boolean,
): Promise<PlayerLoginResult> {
    let verified = false;
    let result: PlayerLoginResult = { status: "rejected", message: FORGOT_PASSWORD_HINT };

    for (let attempt = 0; attempt < 2 && !verified; attempt++) {
        try {
            if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 2000));
            if (!isCurrent()) return { status: "superseded" };
            const response = await sessionLoadFetch("/api/player-auth", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "verify", name: name.trim().toLowerCase(), password }),
            }, 15000);
            if (!isCurrent()) return { status: "superseded" };
            if (response.status === 503 && attempt < 1) continue; // storage unavailable — retry
            const data = (await response.json().catch(() => null) ?? {}) as PlayerAuthResponse;
            if (!isCurrent()) return { status: "superseded" };

            if (requiresLegacyAdminRecovery(response.status, data)) {
                // A save without a server credential cannot be claimed from
                // localStorage. Only authenticated admin recovery may bind a
                // password to it, so never enter the offline/local fallback.
                return {
                    status: "rejected",
                    message: "This legacy account does not yet have a server password. For your security, an administrator must verify ownership and reset the password before you can sign in.",
                };
            }
            if (response.status === 403) {
                // Banned. Show the detail and bail out — do not fall back to the
                // local cache, the server explicitly refused.
                const ban = data.ban;
                if (!ban) return { status: "rejected", message: "Your account is banned." };
                const when = ban.permanent ? "permanently" : `until ${new Date(ban.until).toLocaleString()}`;
                return {
                    status: "rejected",
                    message: `Your account is banned ${when}.\n\nReason: ${ban.reason || "(no reason given)"}`,
                };
            }
            if (response.status === 429) return { status: "rejected", message: authRateLimitMessage(data) };

            if (response.ok) {
                verified = true;
                const body = data as PlayerAuthResponse & { passwordless?: boolean; google?: boolean; error?: string };
                // There is no password on this account to be right or wrong.
                // Saying so is the difference between a Google player finding
                // their way in and one who assumes they have been locked out.
                if (body.passwordless === true) {
                    return {
                        status: "passwordless",
                        google: body.google === true,
                        message: typeof body.error === "string" && body.error || "This account signs in another way.",
                    };
                }
                // Token presence is NOT part of the verdict: the server returns
                // none when SESSION_SECRET is unset, which is the documented
                // password fallback. Requiring one rejected correct passwords.
                if (data.ok === false) return { status: "rejected", message: FORGOT_PASSWORD_HINT };
                if (data.ok !== true || data.error ||
                    (data.name !== undefined && (typeof data.name !== "string" || !data.name.trim())) ||
                    (data.token != null && (typeof data.token !== "string" || !data.token.trim()))) {
                    return { status: "rejected", message: "Could not confirm sign-in. Please try again." };
                }
                result = { status: "ok", token: data.token ?? undefined, ...(data.name ? { name: data.name } : {}) };
            } else {
                verified = true; // non-retriable HTTP error
                // A wrong password answers 200 { ok: false }, so nothing here is
                // one: say what the server said (maintenance, storage) instead.
                result = { status: "rejected", message: typeof data.error === "string" && data.error || (response.status < 500 ? FORGOT_PASSWORD_HINT : VERIFY_UNREACHABLE) };
            }
        } catch {
            // Network/timeout — retry once, then require an online login.
        }
    }

    if (!verified) {
        return {
            status: "rejected",
            message: VERIFY_UNREACHABLE,
        };
    }
    return result;
}
