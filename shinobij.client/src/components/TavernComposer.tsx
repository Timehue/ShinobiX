import { useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Character } from "../types/character";
import type { TavernMessage } from "../types/pvp-ui";
import { displayPlayerName } from "../../../shared/player-name";
import { GLOBAL_CHAT_ROOM } from "../../../shared/chat-push";
import { postTavernMessage, UNKNOWN_CHAT_DELIVERY } from "../lib/village-chat-api";

export type TavernComposerHandle = { reply: (message: TavernMessage) => void };

type Draft = {
    input: string;
    reply: TavernMessage | null;
    sending: boolean;
    error: string;
};
const empty: Draft = { input: "", reply: null, sending: false, error: "" };

type Props = {
    ref: Ref<TavernComposerHandle>;
    character: Character;
    room: string;
    onMessages: (messages: TavernMessage[]) => void;
};

/** Only the composer re-renders on a keystroke. Each async send retains its room,
 * so a late response can neither lose a different draft nor quote across rooms. */
export function TavernComposer({ ref, character, room, onMessages }: Props) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    const { input, reply, sending, error } = drafts[room] ?? empty;
    const replyName = reply && displayPlayerName(reply.author);

    function edit(change: Partial<Draft>) {
        setDrafts(prev => ({ ...prev, [room]: { ...(prev[room] ?? empty), ...change } }));
    }

    useImperativeHandle(ref, () => ({
        reply(message) {
            edit({ reply: message });
            inputRef.current?.focus();
        },
    }));

    async function send() {
        const text = input.trim();
        if (!text || sending) return;
        edit({ input: "", reply: null, sending: true, error: "" });
        let failure = "";
        try {
            onMessages(await postTavernMessage(room, character, text, reply));
        } catch (error) {
            failure = error instanceof Error ? error.message : UNKNOWN_CHAT_DELIVERY;
        }
        // Keep the phone keyboard open and preserve any follow-up already typed.
        setDrafts(prev => {
            const next = prev[room] ?? empty;
            const restore = failure && !next.input && !next.reply;
            return { ...prev, [room]: {
                ...next, ...(restore ? { input, reply } : {}), sending: false, error: failure,
            } };
        });
    }

    return (
        <div className="tavern-compose">
            {error && <div className="tavern-send-error" role="alert">{error}</div>}
            {reply && (
                <div className="tavern-reply-banner">
                    <div className="tavern-reply-banner-info">
                        <span className="tavern-reply-banner-label">Replying to {replyName}</span>
                        <span className="tavern-reply-banner-text">{reply.text}</span>
                    </div>
                    <button type="button" className="tavern-reply-cancel" aria-label="Cancel reply"
                        onClick={() => { edit({ reply: null }); inputRef.current?.focus(); }}>✕</button>
                </div>
            )}
            <div className="tavern-input-row">
                <input
                    ref={inputRef} className="tavern-input" value={input}
                    onChange={event => edit({ input: event.target.value, error: "" })}
                    onKeyDown={event => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) void send();
                    }}
                    placeholder={reply ? `Reply to ${replyName}…` : room === GLOBAL_CHAT_ROOM ? "Speak to every village…" : `Say something to ${room}…`}
                    aria-label={reply ? `Your reply to ${replyName}` : "Message the tavern"}
                    enterKeyHint="send" maxLength={300}
                />
                <button type="button" className="tavern-send-btn" onClick={() => void send()} disabled={!input.trim() || sending}>
                    {sending ? "Sending…" : "→ Send"}
                </button>
            </div>
        </div>
    );
}
