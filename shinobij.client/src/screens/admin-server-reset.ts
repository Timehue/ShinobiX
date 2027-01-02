/*
 * Full-server-reset admin flow — drained out of AdminPanel.tsx.
 *
 * The server deletes everything that is not on its preserve list
 * (api/admin/server-reset.ts), so the confirmation cannot be a hand-written
 * description of what a reset "does" — that copy is exactly what fell out of
 * date and let a reset leave ~795 live records behind. It is built from a dry
 * run against the real store instead: run the preview, show the counts and the
 * biggest groups on both sides, and only then destroy anything.
 */
import { PLAYER_ACCOUNTS_STORAGE, STORAGE } from "../constants/game";

/** Shape of `POST /api/admin/server-reset`, dry run or real. */
export type ResetPreview = {
    dryRun?: boolean;
    ok?: boolean;
    error?: string;
    totalKeys?: number;
    deletedCount?: number;
    preservedCount?: number;
    sessionsRevoked?: number;
    wouldDeleteByNamespace?: Record<string, number>;
    wouldPreserveByNamespace?: Record<string, number>;
    // Paid Tebex supporter subscriptions on the saves being deleted. The reset
    // cancels them first, since the save holds the only copy of each reference.
    subscriptionsToCancel?: string[];
    subscriptionCancelConfigured?: boolean;
    subscriptionsCancelled?: string[];
    subscriptionsParked?: Array<{ slug: string; reason: string }>;
};

export type ServerResetDeps = {
    adminPw: string;
    signal?: AbortSignal;
    setMessage: (message: string) => void;
    onPlayersCleared: () => void;
    confirm: (message: string, options: { danger: boolean; confirmLabel: string; signal?: AbortSignal }) => Promise<boolean>;
};

// Namespace counts → the handful of lines that fit in a confirm dialog.
const PREVIEW_ROWS = 8;

export function formatResetNamespaces(counts: Record<string, number> | undefined): string {
    const entries = Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return "  (none)";
    const shown = entries.slice(0, PREVIEW_ROWS).map(([ns, n]) => `  • ${ns} — ${n}`);
    const rest = entries.length - shown.length;
    if (rest > 0) shown.push(`  • …and ${rest} more group${rest === 1 ? "" : "s"}`);
    return shown.join("\n");
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function subscriptionConfirmLines(preview: ResetPreview): string {
    const names = preview.subscriptionsToCancel;
    // Absent means the server did not check, which is not the same as "none".
    if (!names) return "";
    if (names.length === 0) return "No paid Supporter subscriptions are on the accounts being deleted.\n\n";
    return `💳 ${plural(names.length, "paid Supporter subscription")} will be CANCELLED at Tebex first `
        + `(${names.join(", ")}), so nobody keeps paying for a character that no longer exists.\n`
        + (preview.subscriptionCancelConfigured === false
            ? "⚠️ TEBEX_CHECKOUT_API_KEY is not set, so none can be cancelled automatically. They will be "
                + "listed in tebex:orphaned-subscriptions for you to cancel in the Tebex dashboard.\n"
            : "")
        + "\n";
}

export function resetConfirmMessage(preview: ResetPreview): string {
    return "⚠️ FULL SERVER RESET ⚠️\n\n"
        + `${preview.deletedCount} of ${preview.totalKeys} stored records will be DELETED.\n`
        + `${preview.preservedCount} will be KEPT.\n\n`
        + `Largest groups being deleted:\n${formatResetNamespaces(preview.wouldDeleteByNamespace)}\n\n`
        + `Largest groups being kept:\n${formatResetNamespaces(preview.wouldPreserveByNamespace)}\n\n`
        + subscriptionConfirmLines(preview)
        + "Ordinary player accounts and saves are deleted. Returning players create new characters. Kage seats, "
        + "village wars, clans, ladders, tower clears, legacy progress and passwords all reset.\n\n"
        + "KEPT: your uploaded images, admin-created content, save snapshots, moderation "
        + "records, and the protected accounts.\n\n"
        + "This CANNOT be undone. Are you absolutely sure?";
}

function subscriptionDoneNote(data: ResetPreview): string {
    const cancelled = data.subscriptionsCancelled ?? [];
    const parked = data.subscriptionsParked ?? [];
    let note = "";
    if (cancelled.length > 0) {
        note += ` 💳 Cancelled ${plural(cancelled.length, "Supporter subscription")} (${cancelled.join(", ")}).`;
    }
    if (parked.length > 0) {
        // The reset has already run, so this is the only place the admin learns
        // that someone is still being billed. It must read as an action item.
        note += ` ⚠️ ${plural(parked.length, "subscription")} could NOT be cancelled `
            + `(${parked.map((p) => `${p.slug}: ${p.reason}`).join(", ")}). Cancel them in the Tebex dashboard;`
            + " they are listed in tebex:orphaned-subscriptions.";
    }
    return note;
}

export function resetDoneMessage(data: ResetPreview): string {
    return `✅ Server reset complete — ${data.deletedCount ?? 0} records wiped, ${data.preservedCount ?? 0} kept`
        + `${data.sessionsRevoked ? `, ${data.sessionsRevoked} sessions revoked` : ""}.`
        + " Images, admin content and save snapshots preserved. Players start fresh on next login."
        + subscriptionDoneNote(data)
        // The ranked season goes with the old world, and the cron rollover
        // no-ops ('inactive') until one exists — so the new world has no ranked
        // ladder until someone presses Start. Easy to forget; say it here.
        + " ⚠️ Next step: start a new Ranked Season above — the reset cleared the old one.";
}

/**
 * Local caches that describe the OLD world. Cleared on a successful reset so
 * the admin's own tab doesn't keep painting a village state the server no
 * longer has. `STORAGE` (the admin session) is deliberately spared.
 */
export function clearLocalWorldCaches() {
    // Never throws. This runs AFTER the server has already been wiped, so a
    // storage failure here must not be reportable as a reset failure — an admin
    // told "network error" after a successful reset would run it again.
    try {
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || key === STORAGE) continue;
            if (
                key.startsWith("village-state-")
                || key.startsWith("shinobij-village-war-")
                || key.startsWith("shinobij-sector-territory-")
                || key === PLAYER_ACCOUNTS_STORAGE
            ) {
                toRemove.push(key);
            }
        }
        toRemove.forEach((k) => localStorage.removeItem(k));
    } catch { /* storage unavailable */ }
    // Drop sessionStorage image-category caches so portraits re-fetch fresh
    // from the leader portraits the server re-seeded.
    try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const key = sessionStorage.key(i);
            if (key?.startsWith("imgcat:")) sessionStorage.removeItem(key);
        }
    } catch { /* storage unavailable */ }
}

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const named = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const names = (value: unknown) => Array.isArray(value) && value.every(named);

function matchesTotal(groups: ResetPreview["wouldDeleteByNamespace"], total: number) {
    if (!groups || typeof groups !== "object" || Array.isArray(groups)) return false;
    const entries = Object.entries(groups);
    return entries.every(([key, n]) => named(key) && count(n))
        && entries.reduce((sum, [, n]) => sum + n, 0) === total;
}

function validResetReport(data: ResetPreview | null, preview: boolean): boolean {
    if (data?.ok !== true || data.dryRun !== preview || !count(data.totalKeys)
        || !count(data.deletedCount) || !count(data.preservedCount)
        || data.deletedCount + data.preservedCount !== data.totalKeys) return false;
    if (preview) {
        return matchesTotal(data.wouldDeleteByNamespace, data.deletedCount)
            && matchesTotal(data.wouldPreserveByNamespace, data.preservedCount)
            && names(data.subscriptionsToCancel) && typeof data.subscriptionCancelConfigured === "boolean";
    }
    return count(data.sessionsRevoked) && names(data.subscriptionsCancelled) && Array.isArray(data.subscriptionsParked)
        && data.subscriptionsParked.every(row => named(row?.slug) && named(row?.reason));
}

async function postReset(adminPw: string, dryRun: boolean, signal?: AbortSignal): Promise<{ res: Response; data: ResetPreview }> {
    const timeout = AbortSignal.timeout(dryRun ? 120_000 : 300_000);
    const res = await fetch('/api/admin/server-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': adminPw },
        body: JSON.stringify(dryRun ? { dryRun: true } : {}),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    return { res, data: await res.json().catch(() => ({})) as ResetPreview };
}

const UNKNOWN_RESET = "⚠️ Reset unconfirmed. Check the audit log, server state and subscription status before taking further action.";

export async function runServerReset(deps: ServerResetDeps): Promise<void> {
    const { signal } = deps;
    if (!deps.adminPw || signal?.aborted) return;
    deps.setMessage("⏳ Checking what a reset would delete…");
    let preview: ResetPreview;
    try {
        const { res, data } = await postReset(deps.adminPw, true, signal);
        if (signal?.aborted) return;
        if (!res.ok || data?.ok !== true) {
            const reason = named(data?.error) ? data.error : `HTTP ${res.status}`;
            deps.setMessage(`❌ Preview failed (${reason}). No reset was submitted and nothing was deleted.`);
            return;
        }
        if (!validResetReport(data, true)) {
            deps.setMessage("❌ Incomplete reset preview. Check the audit log before trying again.");
            return;
        }
        preview = data;
    } catch {
        if (!signal?.aborted) deps.setMessage("❌ Network error during preview. No reset was submitted.");
        return;
    }

    const confirmed = await deps.confirm(resetConfirmMessage(preview), { danger: true, confirmLabel: "Reset server", signal });
    if (signal?.aborted) return;
    if (confirmed !== true) {
        deps.setMessage("");
        return;
    }

    deps.setMessage("⏳ Wiping server…");
    // Navigating away cannot undo a submitted write. Wait for its receipt
    // before releasing the tab's maintenance lock. Never retry automatically.
    let result: ResetPreview;
    try {
        const { res, data } = await postReset(deps.adminPw, false);
        if (signal?.aborted) return;
        if (!res.ok || !validResetReport(data, false)) {
            deps.setMessage(UNKNOWN_RESET);
            return;
        }
        result = data;
    } catch {
        if (!signal?.aborted) deps.setMessage(UNKNOWN_RESET);
        return;
    }
    clearLocalWorldCaches();
    const message = resetDoneMessage(result);
    try {
        deps.onPlayersCleared();
    } catch {
        deps.setMessage(`${message} Please refresh the player list.`);
        return;
    }
    deps.setMessage(message);
}
