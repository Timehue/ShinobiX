import { useCallback, useRef, useState } from 'react';
import { ClanChatUnavailable, fetchClanChat, type ClanChatMessage } from './clan-chat-api';
import { useChatPushRefresh } from './use-chat-push';

/** Mirrors the server's ring buffer (api/clan/chat/_storage.ts CLAN_CHAT_MAX_MESSAGES). */
export const CLAN_CHAT_KEEP = 50;

/**
 * A clan's chat while its tab is mounted. Fetches with a `since` cursor, so a
 * refetch that finds nothing new transfers an empty list; a socket hint, a
 * reconnect or the two-minute reconcile poll triggers it (lib/use-chat-push.ts).
 * Reading stays open to guests, matching the GET.
 */
export function useClanChatFeed(playerName: string, clan: string) {
    const [messages, setMessages] = useState<ClanChatMessage[]>([]);
    const [status, setStatus] = useState<'loading' | 'failed' | 'ready'>('loading');
    const sinceRef = useRef(0);

    // Both callers mount a separate feed for each player and room. Reconcile a
    // POST and an older GET by id without moving the read cursor backwards.
    const merge = useCallback((incoming: ClanChatMessage[]) => {
        setStatus('ready');
        if (!incoming.length) return;
        for (const m of incoming) sinceRef.current = Math.max(sinceRef.current, m.ts);
        setMessages(prev => {
            const seen = new Set(prev.map(m => m.id));
            const fresh = incoming.filter(m => !seen.has(m.id));
            if (!fresh.length) return prev;
            return [...prev, ...fresh].sort((a, b) => a.ts - b.ts).slice(-CLAN_CHAT_KEEP);
        });
    }, []);

    const refresh = useCallback(async (isActive: () => boolean) => {
        const since = sinceRef.current;
        try {
            const incoming = await fetchClanChat(playerName, clan, since);
            if (isActive()) merge(incoming);
        } catch (error) {
            if (!isActive()) return;
            if (error instanceof ClanChatUnavailable && error.denied) {
                sinceRef.current = 0;
                setMessages([]);
            } else if (since !== sinceRef.current) return;
            setStatus('failed');
        }
    }, [playerName, clan, merge]);

    const retry = useChatPushRefresh('clan', clan, true, refresh);
    return { messages, merge, loading: status === 'loading', failed: status === 'failed', retry };
}
