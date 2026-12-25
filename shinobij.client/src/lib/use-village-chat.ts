import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { TavernMessage } from '../types/pvp-ui';
import { isTavernTranscript, receiptAlreadySeen } from './village-chat-api';
import { useChatPushRefresh } from './use-chat-push';

/**
 * A tavern room's transcript (api/village/chat.ts): the player's village, or the
 * server-wide Global room (shared/chat-push.ts GLOBAL_CHAT_ROOM). The GET is the
 * only source: a socket hint, a reconnect or the two-minute reconcile poll all
 * just refetch it (lib/use-chat-push.ts), so the server's block-list filter and
 * guest lock apply to every read.
 *
 * The state is keyed to the room, so switching the Tavern's tab never shows the
 * other room's lines for a moment, and the "nothing changed" skip below starts
 * fresh in each room.
 *
 * `enabled` must be false while the player is a locked guest or the lock is
 * still unanswered — the server answers 403 to both, so there is nothing to
 * fetch and no room to join.
 */
export function useVillageChat<T extends TavernMessage>(village: string, enabled: boolean) {
    const room = enabled ? village : null;
    const [state, setState] = useState({ room, messages: [] as T[], loading: true, failed: false });
    if (state.room !== room) setState({ room, messages: [], loading: true, failed: false });

    // The header shortcut is only valid for a transcript we still display.
    // A failed visit to another room must also invalidate the old headers.
    const lastRef = useRef<{ room: string | null; messages?: T[] }>({ room });
    useLayoutEffect(() => {
        lastRef.current = { room };
    }, [room]);

    const setMessages = useCallback((incoming: T[], source: "read" | "post" = "post") => {
        const previous = lastRef.current;
        if (previous.room !== village) return;
        const messages = source === "post" && previous.messages && receiptAlreadySeen(previous.messages, incoming)
            ? previous.messages : incoming;
        lastRef.current = { room: village, messages };
        setState(prev => prev.room === village ? { room: village, messages, loading: false, failed: false } : prev);
    }, [village]);

    const fetchMessages = useCallback(async (isActive: () => boolean) => {
        const before = lastRef.current;
        // A POST may settle while a previous GET is in flight. Keep the
        // confirmed transcript until a read started after that write returns.
        const current = () => isActive() && lastRef.current === before && before.room === village;
        let denied = false;
        try {
            const res = await fetch(`/api/village/chat?village=${encodeURIComponent(village)}`, { signal: AbortSignal.timeout?.(20_000) });
            if (!current()) return;
            if (!res.ok) {
                denied = res.status === 401 || res.status === 403;
                throw new Error("Chat unavailable");
            }
            const count = Number(res.headers.get("X-Message-Count") ?? -1);
            const lastTs = Number(res.headers.get("X-Last-Ts") ?? -1);
            // A full log accepts new lines without changing the count.
            if (before.messages && count === before.messages.length && lastTs === (before.messages.at(-1)?.ts ?? 0)) {
                setState(prev => prev.room === village && (prev.loading || prev.failed)
                    ? { ...prev, loading: false, failed: false } : prev);
                return;
            }
            const data: unknown = await res.json();
            if (!isTavernTranscript(data)) throw new Error("Unreadable transcript");
            if (current()) setMessages(data as T[], "read");
        } catch {
            if (!current()) return;
            if (denied) lastRef.current = { room: village };
            setState(prev => prev.room === village
                ? { ...prev, messages: denied ? [] : prev.messages, loading: false, failed: true }
                : prev);
        }
    }, [village, setMessages]);

    const refresh = useChatPushRefresh('village', village, enabled, fetchMessages);
    const retry = () => {
        setState(prev => ({ ...prev, loading: true, failed: false }));
        refresh();
    };
    return { messages: state.messages, setMessages, loading: state.loading, failed: state.failed, retry };
}
