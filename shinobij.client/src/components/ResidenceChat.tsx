import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GLOBAL_CHAT_ROOM } from "../../../shared/chat-push";
import { displayPlayerName } from "../../../shared/player-name";
import type { Character, PlayerRecord } from "../types/character";
import type { TavernMessage } from "../types/pvp-ui";
import { useSocialLock } from "../lib/account-status";
import { useVillageChat } from "../lib/use-village-chat";
import { postTavernMessage } from "../lib/village-chat-api";
import { TavernReadNotice } from "./TavernReadNotice";
import { useClanChatFeed } from "../lib/use-clan-chat-feed";
import { CLAN_CHAT_SEND_FAILED, sendClanChat } from "../lib/clan-chat-api";
import { handleHorizontalTabKeyDown } from "../lib/tab-keyboard";
import { playerSlug } from "../lib/utils";
import { AvatarBannerFrame } from "./AvatarBannerFrame";
import { SmallPortrait } from "./SmallPortrait";
import { PlayerTitle } from "./PlayerTitle";
import { sharedAvatarFor } from "../lib/shared-avatar";
import { safeImageSrc } from "../lib/nindo-bbcode";
import { GuestSocialLock } from "./GuestSocialLock";
import { ReportControl } from "./ReportControl";

const channels = ["Global", "Village", "Clan"] as const;
type Channel = typeof channels[number];
type Line = TavernMessage & { id?: string };
type Draft = { text: string; reply?: TavernMessage["replyTo"]; error?: string; sending?: boolean };
type ChatProps = { character: Character; images: Record<string, string>; roster: PlayerRecord[] };
type RoomProps = ChatProps & { channel: Channel; room: string; draft: Draft; save: (draft: Draft) => void };

// Keep drafts when moving between Home rooms, but subscribe only to the open feed.
// Include the actual room in the key so a change of clan can never forward a draft.
export const ResidenceChat = memo(function ResidenceChat({ open, ...props }: ChatProps & { open: boolean }) {
    const [channel, select] = useState<Channel>("Village");
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    if (!open) return null;
    const room = channel === "Global" ? GLOBAL_CHAT_ROOM : channel === "Village" ? props.character.village : props.character.clan;
    const key = JSON.stringify([props.character.name, channel, room]);
    const editor = {
        ...props, channel, room: room ?? "", draft: drafts[key] ?? { text: "" },
        save: (draft: Draft) => setDrafts(prev => ({ ...prev, [key]: draft })),
    };
    return <section className="rh-chat" aria-label="Home chat">
        <div className="rh-switch" role="tablist" aria-label="Chat channels">
            {channels.map(id => <button key={id} role="tab" id={"rh-tab-" + id} aria-controls="rh-conversation"
                aria-selected={channel === id} tabIndex={channel === id ? 0 : -1}
                onKeyDown={handleHorizontalTabKeyDown} onClick={() => select(id)}>{id}</button>)}
        </div>
        <div className="rh-conversation" id="rh-conversation" role="tabpanel" aria-labelledby={"rh-tab-" + channel}>
            {channel !== "Clan" ? <TavernFeed key={key} {...editor} /> : room ? <ClanFeed key={key} {...editor} />
                : <div className="rh-empty"><img src="/ui/icon-96/clanChat.webp" alt="" /><strong>Clan chat</strong>
                    <p>Join a clan to use this room.</p></div>}
        </div>
    </section>;
});

function TavernFeed(props: RoomProps) {
    const { character, room } = props;
    const { locked, loading: lockLoading } = useSocialLock(character.name);
    const { messages, setMessages, loading, failed, retry } = useVillageChat<Line>(room, !locked && !lockLoading);
    if (lockLoading) return <p>Checking chat access…</p>;
    if (locked) return <GuestSocialLock compact what="Guest characters cannot read or post in the Tavern." />;
    return <Transcript {...props} messages={messages} loading={loading} retry={failed ? retry : undefined} send={async (text, reply) => {
        setMessages(await postTavernMessage(room, character, text, reply));
    }} />;
}

function ClanFeed(props: RoomProps) {
    const { character, room } = props;
    const { locked, loading } = useSocialLock(character.name);
    const { messages, merge, loading: reading, failed, retry } = useClanChatFeed(character.name, room);
    const lines = useMemo(() => messages.map(m => ({ ...m, author: m.name })), [messages]);
    return <Transcript {...props} messages={lines} loading={reading} retry={failed ? retry : undefined} readOnly={locked} checking={loading} send={async text => {
        const result = await sendClanChat(character.name, room, text);
        if (!result.ok) throw new Error(result.error || CLAN_CHAT_SEND_FAILED);
        if (result.messages) merge(result.messages);
    }} />;
}

const sendFailed = "Your message could not be sent. Try again.";
const time = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" });

function Transcript({ character, images, roster, channel, room, messages, draft, save, send, loading, retry, readOnly, checking }: RoomProps & {
    messages: Line[]; loading?: boolean; retry?: () => void; readOnly?: boolean; checking?: boolean;
    send: (text: string, reply?: Draft["reply"]) => Promise<void>;
}) {
    const list = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const follow = useRef(true);
    const clan = channel === "Clan";
    const label = clan ? room : channel === "Global" ? "Global Tavern" : room.replace(/ Village$/, "") + " Tavern";
    const liveByName = useMemo(() => new Map(roster.map(p => [playerSlug(p.name), p.character])), [roster]);
    const self = playerSlug(character.name);
    const rows = useMemo(() => messages.map(message => ({
        message, slug: playerSlug(message.author), author: displayPlayerName(message.author),
        stamp: Number.isFinite(new Date(message.ts).getTime()) ? time.format(message.ts) : "—",
    })), [messages]);
    useLayoutEffect(() => {
        const node = list.current;
        if (node && follow.current) node.scrollTop = node.scrollHeight;
    }, [messages]);
    // Rotation and the on-screen keyboard resize the transcript independently
    // of new messages. Leave someone reading older messages where they are.
    useLayoutEffect(() => {
        const node = list.current;
        if (!node || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => {
            if (follow.current) node.scrollTop = node.scrollHeight;
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    async function submit() {
        const text = draft.text.trim();
        if (draft.sending || checking || readOnly || !text) return;
        save({ ...draft, error: undefined, sending: true });
        try {
            follow.current = true;
            await send(text, draft.reply);
            save({ text: "" });
        } catch (error) {
            save({ ...draft, sending: false, error: error instanceof Error && !(error instanceof TypeError) ? error.message : sendFailed });
        }
    }
    return <>
        <h3 className="rh-channel">{label}</h3>
        {retry && <TavernReadNotice cached={!!messages.length} onRetry={retry} />}
        <div ref={list} className="rh-transcript" role="log" aria-label={label} aria-relevant="additions" tabIndex={0}
            onScroll={e => {
                const node = e.currentTarget;
                follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 36;
            }}>
            {!retry && !messages.length && <p className="rh-quiet">{loading ? "Loading messages…" : "No messages yet."}</p>}
            {rows.map(({ message: m, slug, author, stamp }) => {
                const own = !m.system && self === slug;
                const live = m.system ? undefined : own ? character : liveByName.get(slug);
                // Another player's saved avatar is their own text: only show one this site serves.
                const avatar = sharedAvatarFor(images, m.author) || (own ? live?.avatarImage : safeImageSrc(live?.avatarImage));
                const level = live?.level ?? m.level;
                return <article key={m.id ?? m.ts + "/" + m.author} className={"rh-message" + (own ? " is-mine" : "")}>
                    <AvatarBannerFrame id={live?.avatarBanner ?? m.avatarBanner}>
                        <span className="rh-avatar" aria-hidden="true"><SmallPortrait src={avatar} name={author} /></span>
                    </AvatarBannerFrame>
                    <div>
                        <div className="rh-author">
                            <strong title={level ? author + " · Lv. " + level : author}>{author}</strong>
                            <time>{stamp}</time>
                            {!own && !m.system && <ReportControl targetType={clan ? "clan-chat" : "message"} targetName={m.author}
                                targetId={clan ? m.id : String(m.ts)} context={clan ? "clan-chat" : "village-chat"} />}
                        </div>
                        {!m.system && <PlayerTitle title={live?.customTitle ?? m.customTitle}
                            styleId={live?.customTitleStyle ?? m.customTitleStyle} icon={live?.customTitleIcon ?? m.customTitleIcon} />}
                        {m.replyTo && <blockquote>{displayPlayerName(m.replyTo.author)} · {m.replyTo.text}</blockquote>}
                        <p>{m.text}</p>
                        {!clan && !m.system && <button className="rh-reply" disabled={draft.sending}
                            onClick={() => {
                                save({ ...draft, reply: { author: m.author, text: m.text } });
                                input.current?.focus();
                            }}>Reply</button>}
                    </div>
                </article>;
            })}
        </div>
        {readOnly ? <GuestSocialLock compact what="Guest characters can follow their clan's chat but cannot post to it." />
            : <form className="rh-compose" onSubmit={e => { e.preventDefault(); void submit(); }}>
                {draft.reply && <div className="rh-quote">
                    <span>{displayPlayerName(draft.reply.author)} · {draft.reply.text}</span>
                    <button type="button" aria-label="Cancel reply" disabled={draft.sending}
                        onClick={() => save({ ...draft, reply: undefined })}>×</button>
                </div>}
                {draft.error && <p role="alert">{draft.error}</p>}
                <div className="rh-write">
                    <input aria-label={"Message " + channel} placeholder={"Message " + channel + "…"} ref={input}
                        value={draft.text} onChange={e => save({ ...draft, text: e.target.value, error: undefined })}
                        onKeyDown={e => { if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault(); }}
                        maxLength={clan ? 500 : 300} enterKeyHint="send" autoComplete="off" disabled={checking} readOnly={draft.sending} />
                    <button className="rh-primary" type="submit" disabled={checking || draft.sending || !draft.text.trim()}>
                        {draft.sending ? "Sending…" : "Send"}
                    </button>
                </div>
            </form>}
    </>;
}
