import { useCallback, useEffect, useRef, useState } from "react";
import { askCoastWhistle, readCoastWhistleView, type CoastWhistleView } from "./coast-whistle-api";

type Book = { player: string; sector?: number; view: CoastWhistleView | null };

/** Both the broker and the den follow the server's trail deadline. An
 * encounter that was already discovered stays available past that deadline. */
export function useCoastWhistle(player: string, sector?: number) {
    const [book, setBook] = useState<Book | null>(null);
    const request = useRef<symbol | null>(null);
    const latest = book?.player === player && book.sector === sector ? book : null;
    const view = latest?.view ?? null;
    const accept = useCallback((next: CoastWhistleView) => {
        request.current = null;
        setBook({ player, sector, view: next });
    }, [player, sector]);
    const reload = useCallback(async () => {
        if (!player) return;
        const id = Symbol();
        request.current = id;
        const reply = await askCoastWhistle(player, { action: "whistle" }).catch(() => null);
        if (id !== request.current) return;
        const next = reply?.ok && reply.data?.ok === true ? readCoastWhistleView(reply.data.whistle) : null;
        setBook({ player, sector, view: next });
        return next;
    }, [player, sector]);
    useEffect(() => {
        void reload();
        return () => { request.current = null; };
    }, [reload]);
    useEffect(() => {
        if (!view?.trail || view.trail.found) return;
        const now = Number.isSafeInteger(view.serverNow) ? view.serverNow! : Date.now();
        const delay = view.trail.expiresAt - now;
        const timer = window.setTimeout(() => void reload(), delay > 0 ? Math.min(delay + 50, 2_147_483_647) : 60_000);
        return () => window.clearTimeout(timer);
    }, [reload, view]);
    return { view, failed: !!latest && !view, reload, accept };
}
