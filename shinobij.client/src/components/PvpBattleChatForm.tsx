import { useState } from "react";

// Owns the unsent draft so that typing does not re-render the battle board.
// Keep it mounted while chat is collapsed: `visible` hides the form without
// dropping the draft. `onSend` resolves true once the server confirms.
export function PvpBattleChatForm({ visible, disabled, sending, spectator, onSend }: {
    visible: boolean;
    disabled: boolean;
    sending: boolean;
    spectator: boolean;
    onSend: (draft: string) => Promise<true | void>;
}) {
    const [value, setValue] = useState("");
    if (!visible) return null;
    return (
        <form className="battle-chat-input-row" onSubmit={e => {
            e.preventDefault();
            const sent = value.trim();
            // Preserve a newer draft typed while the send was in flight.
            void onSend(value).then(ok => { if (ok) setValue(draft => draft.trim() === sent ? "" : draft); });
        }}>
            <input
                aria-label="Battle chat message"
                type="text"
                value={value}
                onChange={e => setValue(e.target.value)}
                placeholder={disabled
                    ? "Link a Google account to chat"
                    : spectator ? "Chat as spectator…" : "Type a message…"}
                maxLength={200}
                disabled={disabled}
            />
            <button type="submit" disabled={disabled || sending || !value.trim()}>{sending ? "Sending…" : "Send"}</button>
        </form>
    );
}
