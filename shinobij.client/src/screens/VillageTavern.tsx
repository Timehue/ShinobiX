import { TitleIcon } from "../components/TitleIcon";
import { sharedAvatarFor } from "../lib/shared-avatar";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import "../styles/index/40-village-social-panels.css";
import {
    type Character,
    type TavernMessage,
} from "../App";
import { type PlayerRecord } from "../types/character";
import { titleStyleColor, useLegacyAvailability } from "../lib/legacy";
import { tavernGossipLine } from "../lib/legacy-rumors";
import { GuestSocialLock } from "../components/GuestSocialLock";
import { ReportControl } from "../components/ReportControl";
import { useSocialLock } from "../lib/account-status";
import { GiCrown, GiLaurelCrown, GiTalk } from "../components/icons/LightweightGameIcons";
import { FacilityHero } from "../components/FacilityHero";
import { useVillageChat } from "../lib/use-village-chat";
import { displayPlayerName } from "../../../shared/player-name";
import { GLOBAL_CHAT_ROOM } from "../../../shared/chat-push";
import { handleHorizontalTabKeyDown } from "../lib/tab-keyboard";

// Server-added optional fields (api/village/chat.ts ChatMessage): paid title
// cosmetics + legacy prestige derived from the author's save, and the
// server-authored `system` flag on World Herald lines (never settable by
// players).
type TavernMsg = TavernMessage & {
    customTitleStyle?: string;
    customTitleIcon?: string;
    legacyStage?: number;
    system?: boolean;
};

const STAGE_ROMAN = ["", "I", "II", "III", "IV", "V"];

export
function VillageTavern({ character, onBack, sharedImages, onViewProfile, playerRoster }: { character: Character; onBack: () => void; sharedImages: Record<string, string>; onViewProfile?: (name: string) => void; playerRoster: PlayerRecord[] }) {
    const legacyAvailable = useLegacyAvailability();
    // The tavern is shut to unclaimed guests, reading included — the server
    // answers 403 on both GET and POST, so there is nothing to show and nothing
    // to poll for. `loading` covers the gap before the server has answered.
    const { locked, loading: lockLoading } = useSocialLock(character.name);
    // Fetch, socket push and the reconcile poll all live in the hook; none of
    // them run while locked or while the lock is still unanswered.
    // Village (members only) or Global (every player, shared/chat-push.ts). Same endpoint and rules.
    const [tab, setTab] = useState<"village" | "global">("village");
    const room = tab === "global" ? GLOBAL_CHAT_ROOM : character.village;
    const { messages, setMessages, loading } = useVillageChat<TavernMsg>(room, !locked && !lockLoading);
    const [input, setInput] = useState("");
    const [sending, setSending] = useState(false);
    // The message the player is replying to (null = a fresh, un-quoted message).
    const [replyingTo, setReplyingTo] = useState<TavernMsg | null>(null);
    // The village's currently seated Kage (fetched once on mount) — used to
    // badge that author's messages live, regardless of the stale snapshot the
    // message was posted with.
    const [seatedKage, setSeatedKage] = useState<string | null>(null);
    // Rotating "gossip of the day" strip — a second Legacy discovery surface.
    // Only shown while the public capability confirms Legacy is live;
    // world-flavored, never this player's stats.
    const [gossipDayBucket] = useState(() => Math.floor(Date.now() / 86_400_000));
    const gossip = useMemo(() => {
        if (!legacyAvailable) return null;
        return tavernGossipLine(character.name, gossipDayBucket);
    }, [character.name, gossipDayBucket, legacyAvailable]);
    const logRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Live identity lookup: name → the roster's CURRENT character, so a message
    // shows the author's live level/rank/title instead of the values frozen in
    // at post time. Falls back to the message snapshot when the author isn't in
    // the roster (offline / not yet loaded). Zero extra server cost — the roster
    // is already polled by the app shell. Self is always included so the
    // player's own messages update the instant they level.
    const liveByName = useMemo(() => {
        const map = new Map<string, Character>();
        for (const p of playerRoster) {
            if (p?.name && p.character) map.set(p.name.toLowerCase(), p.character);
        }
        map.set(character.name.toLowerCase(), character);
        return map;
    }, [playerRoster, character]);

    // Newest first — the tavern reads top-to-bottom with the latest message on
    // top. The server stores oldest→newest, so reverse a shallow copy.
    const ordered = useMemo(() => messages.slice().reverse(), [messages]);
    // One formatter per render instead of one per message row. Built here (not
    // at module scope) so the current default locale/time zone resolve on every
    // render, exactly as the per-row toLocaleTimeString did.
    const timeFormat = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" });

    function startReply(m: TavernMsg) {
        setReplyingTo(m);
        // Focus the box so the mobile keyboard opens straight onto the reply.
        inputRef.current?.focus();
    }

    // Fetch the seated Kage once per village. Cheap (server caches the kage key
    // ~30s) and one request per visit, not per poll — Kage changes are rare.
    useEffect(() => {
        if (locked || lockLoading) return;
        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch(`/api/village/kage?village=${encodeURIComponent(character.village)}`);
                if (!res.ok) return;
                const data = await res.json().catch(() => null) as { seatedKage?: unknown } | null;
                if (!cancelled) setSeatedKage(typeof data?.seatedKage === "string" ? data.seatedKage : null);
            } catch { /* ignore — the badge just won't show */ }
        })();
        return () => { cancelled = true; };
    }, [character.village, locked, lockLoading]);

    // Newest is on top, so jump the log to the top when a new message arrives
    // (useVillageChat only calls setMessages when the count actually changed, so
    // this never yanks a player who's merely re-polling with no new messages).
    useEffect(() => { logRef.current?.scrollTo({ top: 0, behavior: "smooth" }); }, [messages]);

    async function send() {
        const text = input.trim();
        if (!text || sending) return;
        setSending(true);
        setInput("");
        // Capture + clear the reply target before the request so a fast
        // follow-up message isn't accidentally sent as a reply too.
        const reply = replyingTo;
        setReplyingTo(null);
        try {
            const res = await fetch(`/api/village/chat?village=${encodeURIComponent(room)}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    author: character.name,
                    text,
                    rank: character.rankTitle,
                    customTitle: character.customTitle,
                    level: character.level,
                    ...(reply ? { replyTo: { author: reply.author, text: reply.text } } : {}),
                }),
            });
            if (res.ok) {
                setMessages(await res.json());
            } else {
                // Surface the server rejection (silenced, rate-limited, 5xx)
                // AND restore the typed text so the player can edit/retry.
                // Previously the cleared input + silent failure made it
                // look like the message just vanished.
                const errData = await res.json().catch(() => ({} as { error?: string }));
                alert(errData?.error ?? `Failed to send (${res.status}).`);
                // The input stays live while sending (disabling it blurred the
                // field and closed the phone keyboard), so keep anything newer.
                setInput((typed) => typed || text);
                setReplyingTo(reply);
            }
        } catch {
            alert("Network error. Your message was not sent.");
            setInput((typed) => typed || text);
            setReplyingTo(reply);
        }
        setSending(false);
    }

    return (
        <div className="card tavern-screen civic-tavern-screen">
            <FacilityHero
                facility="tavern"
                eyebrow={`${character.village} · Lantern Row`}
                title={`${character.village} Tavern`}
                description="The village common room, where people trade stories, pass on warnings and catch up with friends."
                onBack={onBack}
                compact
                metrics={[
                    { label: "Room", value: locked ? "Closed" : tab === "global" ? "Every village" : "Members only", tone: locked ? "warning" : "good" },
                    { label: "Recent voices", value: loading ? "Listening…" : messages.length.toLocaleString() },
                    { label: "Village Kage", value: seatedKage ? displayPlayerName(seatedKage) : "Unseated" },
                ]}
            />
            {/* Hold the room back until the server has answered, rather than
                flashing the compose box at a guest and taking it away again. */}
            {lockLoading && <p className="tavern-empty">Checking your standing…</p>}
            {locked && (
                <GuestSocialLock what="The tavern is closed to guest characters, so the room and its talk stay out of reach." />
            )}
            {!locked && !lockLoading && (<>
            {legacyAvailable && gossip && (
                <div className="tavern-gossip">
                    <span style={{ fontStyle: "normal", opacity: .7, marginRight: 6 }}><GiTalk aria-hidden="true" /> Overheard</span>
                    {gossip}
                </div>
            )}
            <div className="tavern-tabs" role="tablist" aria-label="Tavern rooms">
                {(["village", "global"] as const).map((id) => (
                    <button key={id} type="button" role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
                        className={tab === id ? "active" : ""} onKeyDown={handleHorizontalTabKeyDown} onClick={() => { setTab(id); setReplyingTo(null); }}>
                        {id === "global" ? "Global" : "Village"}
                    </button>
                ))}
            </div>
            <div className="tavern-log" ref={logRef} role="tabpanel" aria-label={`${room} chat`}>
                {loading && <p className="tavern-empty">Loading messages…</p>}
                {!loading && messages.length === 0 && <p className="tavern-empty">The tavern is quiet. Be the first to speak.</p>}
                {ordered.map((m) => {
                    const avatar = sharedAvatarFor(sharedImages, m.author) || (m.author === character.name ? character.avatarImage : '');
                    // Live identity — falls back to the message's post-time snapshot.
                    const live = liveByName.get(m.author.toLowerCase());
                    const level = live?.level ?? m.level;
                    const rankTitle = live?.rankTitle ?? m.rank;
                    const customTitle = live?.customTitle ?? m.customTitle;
                    // Paid title cosmetics follow the same live-first rule.
                    const titleStyle = live?.customTitleStyle ?? m.customTitleStyle;
                    const titleIcon = live?.customTitleIcon ?? m.customTitleIcon;
                    // The seated Kage is this village's; in Global it would badge only one of four.
                    const isKage = tab === "village" && !!seatedKage && m.author.toLowerCase() === seatedKage.toLowerCase();
                    // format() throws on an invalid Date where toLocaleTimeString
                    // returned "Invalid Date"; keep that output.
                    const sentAt = new Date(m.ts);
                    const sentTime = Number.isNaN(sentAt.getTime()) ? "Invalid Date" : timeFormat.format(sentAt);
                    const authorName = displayPlayerName(m.author);
                    return (
                        <div key={`${m.ts}-${m.author}`} className={`tavern-message ${m.author === character.name ? "tavern-mine" : ""}${m.system ? " tavern-herald" : ""}`}>
                            <div className="tavern-avatar-col">
                                <div
                                    className="tavern-avatar"
                                    onClick={() => onViewProfile?.(m.author)}
                                    style={onViewProfile ? { cursor: "pointer" } : undefined}
                                    title={onViewProfile ? `View ${authorName}'s profile` : undefined}
                                >
                                    {avatar
                                        ? <img src={avatar} alt={authorName} />
                                        : <span>{m.author.slice(0, 2).toUpperCase()}</span>}
                                </div>
                                {level != null && <div className="tavern-level-badge">Lv{level}</div>}
                            </div>
                            <div className="tavern-body">
                                <div className="tavern-meta">
                                    <span
                                        className="tavern-author"
                                        onClick={() => onViewProfile?.(m.author)}
                                        role={onViewProfile ? "button" : undefined}
                                        tabIndex={onViewProfile ? 0 : undefined}
                                        onKeyDown={(e) => { if (onViewProfile && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onViewProfile(m.author); } }}
                                        style={onViewProfile ? { cursor: "pointer" } : undefined}
                                        title={onViewProfile ? `View ${authorName}'s profile` : undefined}
                                    >{authorName}</span>
                                    {isKage && <span className="tavern-kage" title={`${character.village} Kage`}><GiCrown aria-hidden="true" /> Kage</span>}
                                    {rankTitle && <span className="tavern-rank">{rankTitle}</span>}
                                    {customTitle && (
                                        <span className="tavern-custom-title" style={titleStyle ? { color: titleStyleColor(titleStyle) } : undefined}>
                                            «<TitleIcon value={titleIcon} />{customTitle}»
                                        </span>
                                    )}
                                    {/* Legacy prestige chip — message-derived ONLY (the server
                                        stamps it from the author's save, so it can't be spoofed;
                                        presence copies are client-claimed). */}
                                    {(m.legacyStage ?? 0) >= 2 && (
                                        <span
                                            title={`Legacy Stage ${STAGE_ROMAN[m.legacyStage!] ?? m.legacyStage}`}
                                            style={{ fontSize: ".72rem", fontWeight: 800, color: "var(--sj-gold-bright)" }}
                                        ><GiLaurelCrown aria-hidden="true" />{STAGE_ROMAN[m.legacyStage!] ?? m.legacyStage}</span>
                                    )}
                                    <span className="tavern-time">{sentTime}</span>
                                    <button
                                        type="button"
                                        className="tavern-reply-btn"
                                        onClick={() => startReply(m)}
                                        aria-label={`Reply to ${authorName}`}
                                    >↩ Reply</button>
                                    {/* Same in-app report path as clan chat / DMs / profiles
                                        (api/report.ts). Own and World Herald lines are exempt. */}
                                    {m.author !== character.name && !m.system && (
                                        <ReportControl targetType="message" targetName={m.author} targetId={`${m.ts}`} context="village-chat" />
                                    )}
                                </div>
                                {m.replyTo && (
                                    <div className="tavern-quote">
                                        <span className="tavern-quote-author">↩ {displayPlayerName(m.replyTo.author)}</span>
                                        <span className="tavern-quote-text">{m.replyTo.text}</span>
                                    </div>
                                )}
                                <p className="tavern-text">{m.text}</p>
                            </div>
                        </div>
                    );
                })}
            </div>
            <div className="tavern-compose">
                {replyingTo && (
                    <div className="tavern-reply-banner">
                        <div className="tavern-reply-banner-info">
                            <span className="tavern-reply-banner-label">Replying to {displayPlayerName(replyingTo.author)}</span>
                            <span className="tavern-reply-banner-text">{replyingTo.text}</span>
                        </div>
                        <button
                            type="button"
                            className="tavern-reply-cancel"
                            onClick={() => setReplyingTo(null)}
                            aria-label="Cancel reply"
                        >✕</button>
                    </div>
                )}
                <div className="tavern-input-row">
                    <input
                        ref={inputRef}
                        className="tavern-input"
                        value={input}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => setInput(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") void send(); }}
                        placeholder={replyingTo ? `Reply to ${displayPlayerName(replyingTo.author)}...` : `Say something to ${character.village}...`}
                        aria-label={replyingTo ? `Your reply to ${displayPlayerName(replyingTo.author)}` : "Message the tavern"}
                        enterKeyHint="send"
                        maxLength={300}
                    />
                    <button type="button" className="tavern-send-btn" onClick={() => void send()} disabled={!input.trim() || sending}>
                        {sending ? "…" : "→ Send"}
                    </button>
                </div>
            </div>
            </>)}
        </div>
    );
}
