import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { JourneyChoice, JourneyStoragePage } from '../../../../shared/first-pact-journey';

type Shelf = {
    /** What the current search found, newest first. */
    rows: JourneyChoice[];
    /** Every companion seen since the sheet opened, so a chosen one survives a new search. */
    known: JourneyChoice[];
    /** The whole Sanctuary, whatever the search. */
    total: number;
    more: boolean; loading: boolean; failed: boolean;
};
type ReadPage = (playerName: string, search: string, cursor: string | undefined, signal: AbortSignal) => Promise<JourneyStoragePage>;

const CLOSED: Shelf = { rows: [], known: [], total: 0, more: false, loading: false, failed: false };
const SEARCH_LIMIT = 64, SEARCH_PAUSE_MS = 250;

const readPage: ReadPage = async (playerName, search, cursor, signal) => {
    const response = await fetch('/api/first-pact/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ playerName, action: 'journey-storage', ...(search && { search }), ...(cursor && { cursor }) }) });
    const page = await response.json().catch(() => null);
    // A server from before this action answers with something else.
    if (!response.ok || !Array.isArray(page?.stored)) throw new Error('The Sanctuary did not answer.');
    return page;
};

/** One row per companion. The newest copy wins and the order stays. */
const join = (rows: JourneyChoice[], next: JourneyChoice[]) => [...new Map([...rows, ...next].map(row => [row.key, row])).values()];

/** The Sanctuary list for one opening of the bowls. Only the latest request can change it. */
export function journeyShelf(playerName: string, read: ReadPage = readPage) {
    let shelf: Shelf = { ...CLOSED, loading: true };
    let search: string | undefined, cursor: string | undefined, request: AbortController | undefined;
    const listeners = new Set<() => void>();
    const show = (next: Partial<Shelf>) => { shelf = { ...shelf, ...next }; listeners.forEach(tell => tell()); };
    async function load() {
        request?.abort();
        const mine = request = new AbortController();
        show({ loading: true, failed: false });
        try {
            const page = await read(playerName, search ?? '', cursor, mine.signal);
            if (request !== mine) return;
            cursor = page.nextCursor ?? undefined;
            show({ rows: join(shelf.rows, page.stored), known: join(shelf.known, page.stored), total: page.total, more: !!cursor, loading: false });
        } catch {
            if (request === mine) show({ loading: false, failed: true });
        }
    }
    return {
        snapshot: () => shelf,
        subscribe(tell: () => void) { listeners.add(tell); return () => { listeners.delete(tell); }; },
        find(text: string) {
            const next = text.trim().slice(0, SEARCH_LIMIT);
            if (next === search) return;
            search = next;
            cursor = undefined;
            show({ rows: [], more: false });
            void load();
        },
        loadMore() { if (shelf.more && !shelf.loading) void load(); },
        /** Ask again for the page that did not arrive. The rows already shown stay. */
        retry() { if (shelf.failed) void load(); },
        close() { request?.abort(); request = search = undefined; },
    };
}

const never = () => () => {}, closed = () => CLOSED, nothing = () => {};

/** Companions resting in the Sanctuary, read while the party sheet is open and forgotten when it closes. */
export function useJourneyStorage(playerName: string, open: boolean, search: string) {
    const shelf = useMemo(() => open ? journeyShelf(playerName) : undefined, [open, playerName]);
    const state = useSyncExternalStore(shelf?.subscribe ?? never, shelf?.snapshot ?? closed);
    useEffect(() => () => shelf?.close(), [shelf]);
    useEffect(() => {
        if (!shelf) return;
        // The first page loads at once. Typing waits for a pause.
        const timer = window.setTimeout(() => shelf.find(search), search ? SEARCH_PAUSE_MS : 0);
        return () => window.clearTimeout(timer);
    }, [shelf, search]);
    return { ...state, loadMore: shelf?.loadMore ?? nothing, retry: shelf?.retry ?? nothing };
}
