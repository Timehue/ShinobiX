/*
 * Shared unread-mail count, driven by ONE poller shared across every badge that
 * subscribes (desktop right-rail + mobile nav), so the count can appear in
 * several places without multiplying /api/messages polls.
 *
 * Mirrors the subscribe pattern used by lib/pet-music's audio-mute switch. Auth
 * rides the global window.fetch interceptor (authFetch.ts) — a bare /api/ fetch
 * is signed automatically — so there is nothing to wire here. The poller only
 * runs while at least one badge is mounted, pauses while the tab is hidden,
 * re-polls on focus so the badge is fresh when the player returns, and skips
 * any session that carries no player credential of its own.
 */

import { capturePlayerSession, hasPlayerIdentity } from "../authFetch";
import { visiblePoll } from "./poll";

const POLL_MS = 30000;

let unread = 0;
let ownerIsCurrent: (() => boolean) | undefined;
let inFlight: AbortController | undefined;
const subs = new Set<(n: number) => void>();
let stopPoll: (() => void) | null = null;

function emit(): void {
    subs.forEach((cb) => {
        try { cb(unread); } catch { /* a bad subscriber must not break the rest */ }
    });
}

async function poll(): Promise<void> {
    const signedIn = hasPlayerIdentity();
    if (!signedIn || (ownerIsCurrent && !ownerIsCurrent())) {
        inFlight?.abort();
        ownerIsCurrent = undefined;
        unread = 0;
        emit();
    }
    if (!signedIn || (typeof document !== "undefined" && document.hidden)) return;

    // A read receipt may need an immediate refresh during a scheduled poll.
    // The older response must never undo it, even on a return to this name.
    const isCurrent = ownerIsCurrent ??= capturePlayerSession();
    inFlight?.abort();
    const request = inFlight = new AbortController();
    try {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)]);
        const r = await fetch("/api/messages", { signal });
        if (!r.ok) return;
        const inbox = await r.json();
        if (signal.aborted || !isCurrent() || !hasPlayerIdentity()) return;
        if (!Array.isArray(inbox) || !inbox.every(e => typeof e?.with === "string" && e.with.trim()
            && Number.isSafeInteger(e.unread) && e.unread >= 0)) return;
        const next = inbox.reduce((sum: number, e) => sum + e.unread, 0);
        if (Number.isSafeInteger(next) && next !== unread) {
            unread = next;
            emit();
        }
    } catch {
        /* offline — keep last known count */
    } finally {
        if (inFlight === request) inFlight = undefined;
    }
}

function start(): void {
    if (stopPoll) return;
    stopPoll = visiblePoll(poll, POLL_MS, 0.1, { immediate: true });
}

function stop(): void {
    inFlight?.abort();
    if (stopPoll) { stopPoll(); stopPoll = null; }
}

export function getUnreadMail(): number {
    return ownerIsCurrent?.() && hasPlayerIdentity() ? unread : 0;
}

/** Subscribe to unread-count changes; immediately invoked with the current value. */
export function subscribeUnreadMail(cb: (n: number) => void): () => void {
    subs.add(cb);
    cb(getUnreadMail());
    if (subs.size === 1) start();
    return () => {
        subs.delete(cb);
        if (subs.size === 0) stop();
    };
}

/**
 * Re-poll now. Called by the Messages screen right after it opens a conversation
 * (which marks it read server-side), so the badge clears promptly instead of
 * waiting up to a full poll interval.
 */
export function refreshUnreadMail(): void {
    void poll();
}
