// Client half of Google sign-in. The server does the whole OAuth exchange (see
// api/_google-auth.ts); this file only has to start the redirect, remember a
// nonce across it, and trade the returned ticket for a session token.
//
// There is no Google SDK here on purpose — the site's CSP blocks Google-hosted
// scripts and iframes, and a plain redirect needs neither.
//
// Both network calls ride sessionLoadFetch's deadline. A plain fetch here let a
// stalled connection pin the boot "Restoring…" gate (claim) or the login-gate
// controls (start) forever — and the redirect return is the most stall-prone
// moment in the app: a fresh page load on a renegotiating mobile radio.

import { sessionLoadFetch } from "./session-load-authority";
import { capturePlayerSession } from "../authFetch";
import { isAppShell } from "./surface";

/**
 * The nonce ties a completed sign-in back to the browser that started it.
 * sessionStorage, not localStorage: it belongs to this tab's attempt, and it
 * should not outlive the tab or be shared with another one.
 */
const NONCE_STORAGE = "shinobix:googleNonce";

export type GoogleAuthOutcome = "ok" | "signup" | "linked" | "taken" | "expired" | "error";

export type GoogleClaimResult =
    | { status: "signed-in"; name: string; token?: string; linked?: boolean }
    | { status: "needs-signup"; suggestedName: string; signupTicket: string; nonce: string }
    | { status: "banned"; message: string }
    | { status: "failed"; message: string };

function randomNonce(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function rememberNonce(nonce: string): void {
    try { sessionStorage.setItem(NONCE_STORAGE, nonce); } catch { /* private mode */ }
}

function recallNonce(): string {
    try { return sessionStorage.getItem(NONCE_STORAGE) ?? ""; } catch { return ""; }
}

export function forgetGoogleNonce(expected?: string): void {
    if (expected !== undefined && recallNonce() !== expected) return;
    try { sessionStorage.removeItem(NONCE_STORAGE); } catch { /* private mode */ }
}

/**
 * The start request's body. Inside the Flutter shell it also asks the server to
 * send the finished sign-in back to the app: Google refuses to sign in inside a
 * WebView, so the shell runs the Google pages in a Chrome Auth Tab, and only the
 * app can catch the return and load it back into this WebView — where the nonce
 * lives.
 */
export function googleStartBody(nonce: string, mode: "login" | "link", password?: string): { nonce: string; mode: "login" | "link"; client?: "android-app"; password?: string } {
    // A password account proves its password to LINK (the server refuses a
    // token alone, since a link outlives every password change). Only ever sent
    // in link mode, and only when the player typed one.
    const proof = mode === "link" && password ? { password } : {};
    return isAppShell() ? { nonce, mode, client: "android-app", ...proof } : { nonce, mode, ...proof };
}

/**
 * Begin sign-in: ask the server for an authorize URL, then hand the browser to
 * Google. `mode: "link"` attaches Google to the account already signed in, and
 * needs the request to carry auth headers — which is why this is a POST through
 * the patched fetch rather than a plain link.
 */
export async function startGoogleSignIn(mode: "login" | "link" = "login", password?: string): Promise<string | null> {
    const current = capturePlayerSession();
    const nonce = randomNonce();
    rememberNonce(nonce);
    if (recallNonce() !== nonce) return "Allow session storage in this tab to sign in with Google.";
    try {
        const response = await sessionLoadFetch("/api/auth/google/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(googleStartBody(nonce, mode, password)),
        });
        const data = await response.json().catch(() => null) as { ok?: boolean; url?: string; error?: string } | null;
        if (recallNonce() !== nonce) return "Another sign-in has started in this tab.";
        if (!current()) {
            forgetGoogleNonce(nonce);
            return "Your session changed. Start Google sign-in again.";
        }
        if (!response.ok || data?.ok !== true || typeof data.url !== "string" || !data.url) {
            forgetGoogleNonce(nonce);
            return typeof data?.error === "string" && data.error ? data.error : "Google sign-in is unavailable right now.";
        }
        window.location.href = data.url;
        return null;
    } catch {
        forgetGoogleNonce(nonce);
        return "Could not reach the server to start Google sign-in.";
    }
}

/**
 * Read the outcome the callback left in the URL, and strip it immediately.
 *
 * The ticket is single-use and short-lived, but a credential-shaped value has
 * no business sitting in the address bar, browser history, or the referrer of
 * the next request — so it comes out of the URL before anything else happens.
 */
export function readGoogleRedirect(): { outcome: GoogleAuthOutcome; ticket: string } | null {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("gauth");
    if (!outcome) return null;
    const ticket = params.get("gticket") ?? "";

    params.delete("gauth");
    params.delete("gticket");
    const query = params.toString();
    try {
        window.history.replaceState(
            {},
            "",
            `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
        );
    } catch { /* replaceState can throw in exotic embedding contexts */ }

    return { outcome: outcome as GoogleAuthOutcome, ticket };
}

const OUTCOME_MESSAGES: Partial<Record<GoogleAuthOutcome, string>> = {
    taken: "That Google account is already linked to a different shinobi.",
    expired: "Your session ended while Google was signing you in. Sign in again, then link Google.",
    error: "Google sign-in did not complete. Try again.",
};

type GoogleRedirect = { outcome: GoogleAuthOutcome; ticket: string };
const pendingClaims = new WeakMap<GoogleRedirect, Promise<GoogleClaimResult>>();

/**
 * Route a finished redirect to whichever of the three things happens next:
 * bring the player in, send them to the character creator, or explain why not.
 * Keeping the fan-out here is what stops App.tsx growing a fourth login branch.
 */
export async function finishGoogleRedirect(
    redirect: GoogleRedirect,
    on: {
        isCurrent?: () => boolean;
        signedIn: (name: string, token?: string, linked?: boolean) => Promise<void> | void;
        needsSignup: (handoff: { suggestedName: string; signupTicket: string; nonce: string }) => void;
        failed: (message: string) => void;
    },
): Promise<void> {
    // React can replace a subscriber while the same single-use return is
    // waiting on the network. Both effects must await the same request.
    let request = pendingClaims.get(redirect);
    if (!request) {
        request = claimGoogleSignIn(redirect.outcome, redirect.ticket);
        pendingClaims.set(redirect, request);
    }
    const claimed = await request;
    pendingClaims.delete(redirect);
    if (on.isCurrent?.() === false) return;
    if (claimed.status === "needs-signup") {
        on.needsSignup({ suggestedName: claimed.suggestedName, signupTicket: claimed.signupTicket, nonce: claimed.nonce });
        return;
    }
    if (claimed.status === "signed-in") {
        await on.signedIn(claimed.name, claimed.token, claimed.linked);
        return;
    }
    on.failed(claimed.message);
}

/** Trade the callback's ticket for a session token, or for a signup handoff. */
export async function claimGoogleSignIn(
    outcome: GoogleAuthOutcome,
    ticket: string,
): Promise<GoogleClaimResult> {
    const nonce = recallNonce();
    if (outcome !== "ok" && outcome !== "signup" && outcome !== "linked") {
        forgetGoogleNonce();
        return { status: "failed", message: OUTCOME_MESSAGES[outcome] ?? "Google sign-in did not complete." };
    }
    if (!ticket || !nonce) {
        forgetGoogleNonce();
        return {
            status: "failed",
            message: "This sign-in has to finish in the same browser tab that started it. Try again here.",
        };
    }

    try {
        const response = await sessionLoadFetch("/api/auth/google/claim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ticket, nonce }),
        });
        const data = await response.json().catch(() => null) as {
            ok?: boolean;
            name?: string;
            token?: string;
            linked?: boolean;
            needsSignup?: boolean;
            suggestedName?: string;
            signupTicket?: string;
            error?: string;
        } | null;

        if (recallNonce() !== nonce) return { status: "failed", message: "Another sign-in has started in this tab." };
        if (response.status === 403) {
            forgetGoogleNonce(nonce);
            return { status: "banned", message: data?.error ?? "Account is banned." };
        }
        // Only character creation needs this nonce again.
        if (response.ok && data?.ok === true && data.needsSignup === true
            && typeof data.signupTicket === "string" && data.signupTicket.trim()) {
            return {
                status: "needs-signup",
                suggestedName: typeof data.suggestedName === "string" ? data.suggestedName : "",
                signupTicket: data.signupTicket,
                nonce,
            };
        }
        forgetGoogleNonce(nonce);
        if (!response.ok || data?.ok !== true || data.needsSignup
            || typeof data.name !== "string" || !data.name.trim() || typeof data.token !== "string" || !data.token.trim()) {
            return { status: "failed", message: data?.error ?? "Google sign-in did not complete. Try again." };
        }
        return { status: "signed-in", name: data.name, token: data.token, linked: data.linked === true };
    } catch {
        forgetGoogleNonce(nonce);
        return { status: "failed", message: "Could not reach the server to finish signing in." };
    }
}
