import { GameLettering } from "../components/GameLettering";
/*
 * Direct messages (mail) — inbox + conversation + compose.
 *
 * Polling-based (every 8s) against /api/messages. Auth headers are attached
 * globally by the window.fetch interceptor (authFetch.ts), so plain fetch() is
 * fine here. Single-pane (inbox OR conversation) so it works on mobile.
 */
import { displayPlayerName } from "../../../shared/player-name";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { usePlayerBlocks } from "../lib/use-player-blocks";
import { playerSlug } from "../lib/utils";
import { visiblePoll } from "../lib/poll";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingState } from "../components/ui/LoadingState";
import { GiChatBubble, GiTrashCan } from "../components/icons/LightweightGameIcons";
import "../styles/courier.css";
import courierHero from "../assets/facilities/messages-courier-hero.webp";
import { ReportControl } from "../components/ReportControl";
import type { Character } from "../types/character";
import { refreshUnreadMail } from "../lib/mail-unread";
import { GuestSocialLock } from "../components/GuestSocialLock";
import { useSocialLock } from "../lib/account-status";
import { gameConfirm } from "../components/GameAlert";

import { capturePlayerSession } from "../authFetch";
import { confirmsLetter, prepareLetter, type Letter, type PendingLetter } from "../lib/letter-delivery";
type InboxEntry = { with: string; lastTs: number; lastText: string; unread: number };

function isInbox(data: unknown): data is InboxEntry[] {
    return Array.isArray(data) && data.every(row => typeof row?.with === "string" && !!playerSlug(row.with)
        && typeof row.lastText === "string" && Number.isSafeInteger(row.lastTs)
        && Number.isSafeInteger(row.unread) && row.unread >= 0);
}

function isConversation(data: unknown): data is Letter[] {
    return Array.isArray(data) && data.every(line => typeof line?.from === "string" && !!playerSlug(line.from)
        && typeof line.text === "string" && Number.isSafeInteger(line.ts)
        && (line.requestId === undefined || typeof line.requestId === "string"));
}

/** A read cut off by its own 12 s timeout failed; one retired by the screen did not. */
function timedOut(signal: AbortSignal): boolean {
    return signal.reason instanceof DOMException && signal.reason.name === "TimeoutError";
}

/** Same length and same last line: a poll that brought nothing new. */
function sameThread(a: readonly Letter[], b: readonly Letter[]): boolean {
    if (a.length !== b.length) return false;
    const x = a[a.length - 1], y = b[b.length - 1];
    return !x || !y || (x.ts === y.ts && x.from === y.from && x.text === y.text);
}

function timeAgo(ts: number): string {
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
}

export const Messages = memo(function Messages({ character, onBack, initialWith, onConsumeInitialWith }: {
    character: Character;
    onBack: () => void;
    initialWith?: string | null;
    /** Called with null once the opening conversation is taken, so a later visit opens the inbox. */
    onConsumeInitialWith?: (cleared: null) => void;
}) {
    const me = playerSlug(character.name);
    const [currentSession] = useState(capturePlayerSession);
    const mutation = useRef<AbortController | null>(null);
    const pending = useRef(new Map<string | null, PendingLetter>());
    useEffect(() => () => mutation.current?.abort(), []);
    const [inbox, setInbox] = useState<InboxEntry[]>([]);
    // The inbox reads as empty only after the server has answered; before that
    // it is loading, and a first read that fails says so instead of "no mail".
    const [inboxState, setInboxState] = useState<"loading" | "ready" | "failed">("loading");
    const [active, setActive] = useState<string | null>(initialWith ? initialWith.toLowerCase() : null);
    const activeKey = active ? active.toLowerCase() : null;
    const [loadedThread, setLoadedThread] = useState<{ withName: string; messages: Letter[] } | null>(null);
    const [threadFailed, setThreadFailed] = useState<string | null>(null);
    const thread = loadedThread && loadedThread.withName === activeKey ? loadedThread.messages : null;
    // An unfinished reply stays with its conversation. The new-letter form
    // has its own draft and never inherits text from a thread.
    const [drafts, setDrafts] = useState(() => new Map<string | null, string>());
    const draft = drafts.get(activeKey) ?? "";
    const setDraft = useCallback((text: string) => {
        pending.current.delete(activeKey);
        setDrafts(current => {
            const next = new Map(current);
            if (text) next.set(activeKey, text);
            else next.delete(activeKey);
            return next;
        });
    }, [activeKey]);
    const [composeTo, setComposeTo] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [error, setError] = useState("");
    const { blocked, blockStatus, retryBlocks, updateBlock } = usePlayerBlocks();
    const partnerBlocked = blocked.includes(playerSlug(active ?? composeTo));
    // Guests can still READ the mail they were sent — only sending is shut, so
    // the inbox and threads stay intact and only the composers go away.
    const { locked: sendLocked, loading: lockLoading } = useSocialLock(character.name);
    const composeDisabled = sendLocked || lockLoading;
    const threadRef = useRef<HTMLDivElement>(null);
    // `seenRef` remembers the last visible line so the shared unread
    // badge is re-read only when a conversation opens or grows, not on every
    // 8 s poll (each re-read is another GET /api/messages). `scrolledForRef`
    // and `nearBottomRef` keep a reader who scrolled up from being pulled back.
    const seenRef = useRef<{ key: string; count: number; last?: Letter } | null>(null);
    const scrolledForRef = useRef<string | null>(null);
    const nearBottomRef = useRef(true);

    useEffect(() => { if (initialWith) onConsumeInitialWith?.(null); }, [initialWith, onConsumeInitialWith]);

    const loadInbox = useCallback(async (signal: AbortSignal) => {
        try {
            const r = await fetch("/api/messages", { signal });
            if (!r.ok) throw new Error(`Inbox read answered ${r.status}`);
            const j = await r.json();
            if (signal.aborted || !currentSession()) return;
            if (!isInbox(j)) throw new Error("Incomplete inbox.");
            setInbox(j);
            setInboxState("ready");
        } catch {
            // Keep an inbox already on screen; the next poll retries either way.
            if (!signal.aborted || timedOut(signal)) setInboxState((state) => state === "ready" ? state : "failed");
        }
    }, [currentSession]);
    const loadThread = useCallback(async (withName: string, signal: AbortSignal) => {
        const key = withName.toLowerCase();
        try {
            const r = await fetch(`/api/messages?with=${encodeURIComponent(withName)}`, { signal });
            if (!r.ok) throw new Error(`Conversation read answered ${r.status}`);
            const j = await r.json();
            if (signal.aborted || !currentSession()) return;
            if (!isConversation(j)) throw new Error("Incomplete conversation.");
            const messages = j;
            // A poll that brought nothing new keeps the same array, so the list
            // neither re-renders nor scrolls under the reader.
            setLoadedThread((current) => current?.withName === key && sameThread(current.messages, messages) ? current : { withName: key, messages });
            setThreadFailed(null);
            // Reading a conversation marks it read server-side — nudge the
            // shared unread store so the nav badge clears without waiting a
            // full poll interval, but only when it opened or something arrived.
            const seen = seenRef.current;
            const last = messages[messages.length - 1];
            seenRef.current = { key, count: messages.length, last };
            // A full 200-line history still advances as the oldest line falls off.
            if (!seen || seen.key !== key || messages.length > seen.count || last?.ts !== seen.last?.ts
                || last?.from !== seen.last?.from || last?.text !== seen.last?.text) refreshUnreadMail();
        } catch {
            if (!signal.aborted || timedOut(signal)) setThreadFailed(key);
        }
    }, [currentSession]);

    // Back at the inbox: the next conversation opened is a fresh open.
    useEffect(() => {
        if (activeKey) return;
        seenRef.current = null;
        scrolledForRef.current = null;
        nearBottomRef.current = true;
    }, [activeKey]);
    // Own the initial read and subsequent polls together. Switching conversations
    // or starting a mutation retires both reads before they can replace newer UI.
    useEffect(() => {
        if (busy || deleting) return;
        const controller = new AbortController();
        const refresh = () => {
            if (!currentSession()) return;
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
            return Promise.all([loadInbox(signal), active ? loadThread(active, signal) : undefined]);
        };
        const stop = visiblePoll(refresh, 8000, 0.1, { immediate: true });
        return () => { controller.abort(); stop(); };
    }, [active, busy, currentSession, deleting, loadInbox, loadThread, me]);
    // Jump to the newest line when a conversation opens, when the reader is
    // already at the bottom, or when the newest line is their own reply.
    useEffect(() => {
        const el = threadRef.current;
        if (!el || !thread || !activeKey) return;
        const ownLast = playerSlug(thread.at(-1)?.from ?? "") === me;
        if (scrolledForRef.current !== activeKey || nearBottomRef.current || ownLast) el.scrollTop = el.scrollHeight;
        scrolledForRef.current = activeKey;
    }, [thread, activeKey, me]);

    const send = useCallback(async (to: string, text: string) => {
        const target = to.trim();
        const body = text.trim();
        if (!playerSlug(target) || !body || busy || composeDisabled || deleting || blocked.includes(playerSlug(target))) return;
        if (!currentSession() || mutation.current) return;
        const controller = mutation.current = new AbortController();
        const letter = prepareLetter(target, body, pending.current.get(activeKey));
        pending.current.set(activeKey, letter);
        setBusy(true); setError("");
        try {
            const r = await fetch("/api/messages", {
                method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(letter),
            });
            const data = await r.json().catch(() => null);
            if (controller.signal.aborted || !currentSession()) return;
            if (!r.ok && r.status < 500) {
                setError(typeof data?.error === "string" ? data.error : "Could not send message.");
                return;
            }
            if (!r.ok || !isConversation(data) || !confirmsLetter(data, me, letter)) {
                throw new Error("Missing send confirmation.");
            }
            setLoadedThread({ withName: target.toLowerCase(), messages: data });
            setDraft("");
            setActive(target.toLowerCase());
        } catch {
            if (currentSession() && !controller.signal.aborted) setError("Delivery is unconfirmed. You can retry this draft.");
        } finally {
            mutation.current = null;
            if (currentSession() && !controller.signal.aborted) setBusy(false);
        }
    }, [activeKey, blocked, busy, composeDisabled, currentSession, deleting, me, setDraft]);

    const setPlayerBlocked = useCallback(async (target: string, value: boolean) => {
        if (busy || mutation.current || !currentSession()) return;
        setBusy(true); setError("");
        try {
            await updateBlock({ target, blocked: value });
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not update this player.");
        } finally {
            setBusy(false);
        }
    }, [busy, currentSession, updateBlock]);

    const deleteConversation = useCallback(async (target: string) => {
        const partner = target.toLowerCase();
        if (busy || deleting || mutation.current || !currentSession()) return;
        const controller = mutation.current = new AbortController();
        try {
            const confirmed = await gameConfirm(
                `Delete your conversation with ${target}? This clears it from your inbox and hides its message history for you.`,
                { title: "Delete conversation", confirmLabel: "Delete", danger: true, signal: controller.signal },
            );
            if (!confirmed || controller.signal.aborted || !currentSession()) return;
            setDeleting(partner);
            setError("");
            const r = await fetch(`/api/messages?with=${encodeURIComponent(partner)}`, {
                method: "DELETE", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
            });
            const data = await r.json().catch(() => null);
            if (controller.signal.aborted || !currentSession()) return;
            if (!r.ok || data?.ok !== true) throw new Error(typeof data?.error === "string"
                ? data.error : "Could not confirm deletion. Check your inbox.");
            setInbox((current) => current.filter((entry) => entry.with.toLowerCase() !== partner));
            pending.current.delete(partner);
            setDrafts(current => {
                const next = new Map(current);
                next.delete(partner);
                return next;
            });
            setLoadedThread(current => current?.withName === partner ? null : current);
            if (active?.toLowerCase() === partner) setActive(null);
            refreshUnreadMail();
        } catch (cause) {
            if (currentSession() && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not delete this conversation.");
        } finally {
            mutation.current = null;
            if (currentSession() && !controller.signal.aborted) setDeleting(null);
        }
    }, [active, busy, currentSession, deleting]);

    return (
        <div className="card courier-desk">
            <div className="courier-hero">
                <img src={courierHero} alt="" />
                <button className="courier-back" onClick={onBack}>← Back</button>
                <div style={{ position: "absolute", left: 18, right: 18, bottom: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--sj-gold)" }}>Village Post · Courier Desk</div>
                    <h2 style={{ margin: "2px 0 0", fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 400, letterSpacing: ".02em" }}><GameLettering text="Messages" /></h2>
                </div>
            </div>
            <div className="courier-body">

            {active ? (
                <div className="summary-box courier-thread">
                    <div className="courier-partner">
                        <span>
                            <strong>{displayPlayerName(active)}</strong>
                            <ReportControl targetType="player" targetName={active} context="direct-message" />
                            <button
                                type="button"
                                disabled={busy || blockStatus === "loading"}
                                onClick={() => blockStatus === "failed" ? retryBlocks() : void setPlayerBlocked(active, !partnerBlocked)}
                                className="courier-block"
                            >
                                {blockStatus === "failed" ? "Retry block list" : partnerBlocked ? "Unblock" : "Block"}
                            </button>
                        </span>
                        <button className="courier-back" disabled={busy} onClick={() => { setActive(null); setError(""); setThreadFailed(null); }}>← Inbox</button>
                    </div>
                    <div className="courier-log" ref={threadRef} onScroll={(e) => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64; }}>
                        {thread === null ? (
                            threadFailed === activeKey
                                ? <p className="hint" role="status">This conversation could not be loaded. It will try again in a moment.</p>
                                : <LoadingState>Opening the conversation…</LoadingState>
                        ) : thread.length === 0 ? (
                            <EmptyState icon={<GiChatBubble size={28} style={{ color: "var(--sj-text-muted)" }} />}>No messages yet. Say hello.</EmptyState>
                        ) : thread.map((m, i) => {
                            const mine = playerSlug(m.from) === me;
                            return (
                                <div key={i} className={mine ? "courier-line is-mine" : "courier-line"}>
                                    <div>{m.text}</div>
                                    <time>{timeAgo(m.ts)}</time>
                                </div>
                            );
                        })}
                    </div>
                    {sendLocked ? (
                        <GuestSocialLock compact what="Guest characters can read the mail they are sent, but cannot reply." />
                    ) : (
                        <div className="courier-compose">
                            <input aria-label={`Reply to ${displayPlayerName(active)}`} enterKeyHint="send" disabled={busy || partnerBlocked || composeDisabled} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat && !e.nativeEvent.isComposing && !composeDisabled) void send(active, draft); }} placeholder={partnerBlocked ? `${displayPlayerName(active)} is blocked` : `Message ${displayPlayerName(active)}…`} maxLength={500} />
                            <button className="courier-send" disabled={busy || partnerBlocked || composeDisabled || !draft.trim()} onClick={() => void send(active, draft)}>Send</button>
                        </div>
                    )}
                    {error && <p className="courier-error" role="alert">{error}</p>}
                </div>
            ) : (
                <>
                    <div className="summary-box courier-new">
                        <strong>New message</strong>
                        {sendLocked ? (
                            <GuestSocialLock compact what="Guest characters cannot start a conversation." />
                        ) : (
                            <div className="courier-compose is-new">
                                <input aria-label="Recipient name" disabled={busy} value={composeTo} onChange={(e) => { pending.current.delete(null); setComposeTo(e.target.value); }} placeholder="Recipient name" />
                                <input aria-label="Message text" enterKeyHint="send" disabled={busy || composeDisabled || partnerBlocked} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat && !e.nativeEvent.isComposing && !composeDisabled) void send(composeTo, draft); }} placeholder="Message…" maxLength={500} />
                                <button className="courier-send" disabled={busy || !!deleting || partnerBlocked || composeDisabled || !playerSlug(composeTo) || !draft.trim()} onClick={() => void send(composeTo, draft)}>Send</button>
                            </div>
                        )}
                        {partnerBlocked && <p className="hint" role="status">Unblock this player in the User Hub to send them a letter.</p>}
                        {error && <p className="courier-error" role="alert">{error}</p>}
                    </div>
                    <div className="summary-box courier-inbox">
                        <strong>Inbox</strong>
                        {inbox.length === 0 && inboxState === "loading" ? (
                            <LoadingState>Checking the courier desk for your letters…</LoadingState>
                        ) : inbox.length === 0 && inboxState === "failed" ? (
                            <p className="hint" role="status">Your inbox could not be loaded. It will try again in a moment.</p>
                        ) : inbox.length === 0 ? (
                            <EmptyState icon={<GiChatBubble size={30} style={{ color: "var(--sj-text-muted)" }} />}>No conversations yet.</EmptyState>
                        ) : (
                            <div className="courier-letters">
                                {inbox.map((e) => (
                                    <div key={e.with} className={"courier-row" + (e.unread > 0 ? " is-unread" : "")}>
                                        <button className="courier-open" disabled={busy || deleting !== null} onClick={() => { setActive(e.with); setError(""); }}>
                                            <svg className="courier-letter" viewBox="0 0 36 32" fill="none" aria-hidden="true">
                                                <path d="M3 6h30v21H3zM3 27l11-10m19 10L22 17M3 6l15 14L33 6" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                                                <circle cx="18" cy="18" r="4.2" fill={e.unread ? "#a13c30" : "#322b24"} stroke="currentColor" />
                                            </svg>
                                            <span className="courier-copy">
                                                <strong>{displayPlayerName(e.with)}</strong>
                                                <small>{e.lastText}</small>
                                            </span>
                                            <span className="courier-date">
                                                <time>{timeAgo(e.lastTs)}</time>
                                                {e.unread > 0 && <b>{e.unread} unread</b>}
                                            </span>
                                        </button>
                                        <button
                                            className="courier-delete"
                                            type="button"
                                            aria-label={`Delete conversation with ${displayPlayerName(e.with)}`}
                                            title={`Delete conversation with ${displayPlayerName(e.with)}`}
                                            disabled={busy || deleting !== null}
                                            onClick={() => void deleteConversation(e.with)}
                                        >
                                            <GiTrashCan size={20} aria-hidden="true" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </>
            )}
            </div>
        </div>
    );
});
