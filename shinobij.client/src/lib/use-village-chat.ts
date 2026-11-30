import { useCallback, useRef, useState } from 'react';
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
export function useVillageChat<T extends { ts: number }>(village: string, enabled: boolean) {
    const [state, setState] = useState<{ room: string; messages: T[]; loading: boolean }>({ room: village, messages: [], loading: true });
    // A new room starts empty and loading (derived state, reset during render:
    // React re-runs this render at once and discards the stale pass's output).
    if (state.room !== village) setState({ room: village, messages: [], loading: true });
    // Last known count + newest ts, per room, so we skip re-parsing when nothing
    // changed. At the cap every append keeps the count constant, so count alone
    // would hide new lines (e.g. World Herald broadcasts).
    const lastRef = useRef<{ room: string; count: number; ts: number }>({ room: '', count: -1, ts: -1 });

    const setMessages = useCallback((messages: T[]) => {
        setState(prev => prev.room === village ? { ...prev, messages } : prev);
    }, [village]);

    const fetchMessages = useCallback(async (isActive: () => boolean) => {
        try {
            const res = await fetch(`/api/village/chat?village=${encodeURIComponent(village)}`);
            if (!res.ok) return;
            // Server sends X-Message-Count + X-Last-Ts so we can skip the JSON
            // parse when nothing changed. Both must match: at the cap the count
            // never moves, only the newest ts does. Older servers without
            // X-Last-Ts fall back to the count-only check (lastTs stays -1).
            const count = Number(res.headers.get("X-Message-Count") ?? -1);
            const lastTs = Number(res.headers.get("X-Last-Ts") ?? -1);
            const last = lastRef.current;
            if (last.room === village && count !== -1 && count === last.count && (lastTs === -1 || lastTs === last.ts)) return;
            const parsed = await res.json();
            if (!isActive()) return;
            const data: T[] = Array.isArray(parsed) ? parsed : [];
            lastRef.current = { room: village, count: data.length, ts: data.length ? data[data.length - 1].ts : 0 };
            setMessages(data);
        } catch { /* silently ignore network errors */ }
        finally { if (isActive()) setState(prev => prev.room === village && prev.loading ? { ...prev, loading: false } : prev); }
    }, [village, setMessages]);

    useChatPushRefresh('village', village, enabled, fetchMessages);

    return { messages: state.messages, setMessages, loading: state.loading };
}
