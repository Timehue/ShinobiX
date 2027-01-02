import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

/*
 * Minimal in-app abuse/content report control (EU DSA notice-and-action + UK
 * Online Safety Act in-service reporting). Renders ONE compact, muted flag icon;
 * clicking it opens a compact dialog (reason + optional note) that POSTs to
 * /api/report. Deliberately unobtrusive — a tiny trigger, not another prominent
 * action button — so it adds a report path without cluttering the UI while
 * retaining a reliable touch target.
 *
 * Auth is attached automatically by the global fetch interceptor (authFetch.ts)
 * for /api/ calls, so this just calls plain fetch. The server (api/report.ts)
 * identifies the reporter from their session — never from the body.
 */

export type ReportTargetType = "player" | "message" | "profile" | "clan-chat" | "player-model" | "other";

// value MUST match the server's CATEGORIES allowlist in api/report.ts.
const CATEGORIES: ReadonlyArray<{ value: string; label: string }> = [
    { value: "harassment", label: "Harassment or bullying" },
    { value: "hate", label: "Hate speech" },
    { value: "sexual", label: "Sexual or explicit content" },
    { value: "threats", label: "Threats or self-harm" },
    { value: "spam", label: "Spam" },
    { value: "scam", label: "Scam or phishing" },
    { value: "cheating", label: "Cheating or exploits" },
    { value: "impersonation", label: "Impersonation" },
    { value: "other", label: "Something else" },
];

const NOTE_MAX = 1000;

const triggerBase: CSSProperties = {
    display: "inline-grid",
    placeItems: "center",
    width: 32,
    height: 32,
    background: "transparent",
    border: "none",
    color: "var(--sj-text-secondary)",
    cursor: "pointer",
    fontSize: 16,
    lineHeight: 1,
    padding: 0,
    flexShrink: 0,
};
const fieldLabel: CSSProperties = {
    display: "flex", flexDirection: "column", gap: 5,
    fontSize: 12, fontWeight: 700, letterSpacing: "0.04em",
    textTransform: "uppercase", color: "var(--sj-gold-bright)",
};
const inputStyle: CSSProperties = {
    width: "100%", minHeight: 48, padding: "9px 10px",
    border: "1px solid var(--sj-border-strong)", background: "var(--sj-surface-low)",
    color: "var(--sj-text-primary)", font: "400 16px/1.4 var(--font-body)", textTransform: "none",
};

export function ReportControl({
    targetType,
    targetName,
    targetId,
    targetVersion,
    context,
    style,
}: {
    targetType: ReportTargetType;
    targetName?: string;
    targetId?: string;
    targetVersion?: string;
    context?: string;
    /** Merged onto the default muted-icon trigger style (e.g. marginLeft:"auto"). */
    style?: CSSProperties;
}) {
    const trigger = useRef<HTMLButtonElement>(null);
    const actions = useRef<HTMLDivElement>(null);
    const session = useRef(0);
    const [open, setOpen] = useState(false);
    const [category, setCategory] = useState("");
    const [note, setNote] = useState("");
    const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
    const [errorMsg, setErrorMsg] = useState("");

    // The alert adds a line above the focused action in a short, scrolling dialog.
    useLayoutEffect(() => {
        const row = actions.current;
        if (errorMsg && row?.contains(document.activeElement)) {
            row.scrollIntoView({ block: "nearest", behavior: "instant" });
        }
    }, [errorMsg]);

    const model = targetType === "player-model";
    const label = targetName ? (model ? `${targetName}'s world model` : `"${targetName}"`) : "this content";
    const triggerLabel = `Report ${model ? label : targetName ?? "content"}`;

    function close() {
        // A late response from a closed form must leave the next report alone.
        session.current++;
        setOpen(false);
        setCategory(""); setNote(""); setStatus("idle"); setErrorMsg("");
    }

    async function submit() {
        if (!category || status === "sending") return;
        const current = session.current;
        setStatus("sending"); setErrorMsg("");
        try {
            const r = await fetch("/api/report", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ targetType, targetName, targetId, targetVersion, context, category, note }),
            });
            if (current !== session.current) return;
            if (r.ok) { setStatus("done"); return; }
            setStatus("error");
            if (r.status === 429) setErrorMsg("You've filed several reports recently. Please try again later.");
            else if (r.status === 401) setErrorMsg("Please sign in to submit a report.");
            else if (model && r.status === 404) setErrorMsg("This world model is no longer available to report.");
            else setErrorMsg("Could not submit your report. Please try again.");
        } catch {
            if (current !== session.current) return;
            setStatus("error"); setErrorMsg("Network error. Please try again.");
        }
    }

    return (
        <>
            <button
                ref={trigger}
                type="button"
                onClick={() => setOpen(true)}
                aria-haspopup="dialog"
                title={triggerLabel}
                aria-label={triggerLabel}
                style={{ ...triggerBase, ...style }}
            >
                ⚑
            </button>

            <Modal open={open} onClose={close} returnFocusRef={trigger} size="sm" title="Report">
                {status === "done" ? (
                    <div style={{ textAlign: "center" }}>
                        <p role="status" style={{ margin: "4px 0 16px", lineHeight: 1.5 }}>
                            Thanks, our moderation team will review this.
                        </p>
                        <Button variant="primary" autoFocus onClick={close}>Close</Button>
                    </div>
                ) : (
                    <div
                        style={{ display: "flex", flexDirection: "column", gap: 12 }}
                        onFocus={event => {
                            const field = event.target;
                            if (field.matches(":focus-visible")) {
                                (field.closest("label") ?? field).scrollIntoView({ block: "nearest", behavior: "instant" });
                            }
                        }}
                    >
                        <p style={{ margin: 0, color: "var(--sj-text-secondary)", lineHeight: 1.5, overflowWrap: "anywhere" }}>
                            Reporting {label}. Reports are private and reviewed by staff. If someone is in
                            immediate danger, contact local emergency services.
                        </p>
                        <label style={fieldLabel}>
                            Reason
                            <select value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}>
                                <option value="">Choose a reason…</option>
                                {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                            </select>
                        </label>
                        <label style={fieldLabel}>
                            Details (optional)
                            <textarea
                                value={note}
                                onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
                                maxLength={NOTE_MAX}
                                rows={3}
                                placeholder="Add anything that helps us understand the problem."
                                style={{ ...inputStyle, resize: "vertical" }}
                            />
                        </label>
                        {errorMsg && <p role="alert" style={{ margin: 0, color: "var(--red-300)" }}>{errorMsg}</p>}
                        <div ref={actions} style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
                            <Button onClick={close}>Cancel</Button>
                            <Button
                                variant="primary"
                                aria-disabled={status === "sending" || undefined}
                                disabled={!category}
                                onClick={() => void submit()}
                            >
                                {status === "sending" ? "Submitting…" : "Submit report"}
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>
        </>
    );
}
