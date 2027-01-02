/** Account-scoped social lists. Server replies own membership; mutations serialize
 * per list so a late response or rollback cannot erase another successful edit. */
import { playerSlug } from './utils';

type ListKind = 'following' | 'friends';
type Listener = (list: string[]) => void;
export type ListStatus = 'loading' | 'ready' | 'failed';
type StatusListener = (status: ListStatus) => void;
const status: Record<ListKind, ListStatus> = { following: 'loading', friends: 'loading' };
const subscribers: Record<ListKind, Map<Listener, { name: string; onStatus?: StatusListener }>> = { following: new Map(), friends: new Map() };
let owner = '';
let epoch = 0;
let lists: Record<ListKind, string[]> = { following: [], friends: [] };
let revisions: Record<ListKind, number> = { following: 0, friends: 0 };
let queues: Record<ListKind, Promise<void>> = { following: Promise.resolve(), friends: Promise.resolve() };
let loading: Promise<void> | null = null;
let pending: Record<ListKind, number> = { following: 0, friends: 0 };
let removeRefreshListeners: (() => void) | null = null;
const eq = (a: string, b: string) => playerSlug(a) === playerSlug(b);
const SOCIAL_REQUEST_MS = 12_000;
const validList = (value: unknown): value is string[] => Array.isArray(value)
    && value.every(item => typeof item === 'string' && !!playerSlug(item))
    && new Set(value.map(playerSlug)).size === value.length;

function emit(kind: ListKind) {
    subscribers[kind].forEach(({ name, onStatus }, callback) => {
        const current = eq(name, owner);
        try {
            callback(current ? lists[kind] : []);
            onStatus?.(current ? status[kind] : 'loading');
        } catch { /* isolated subscriber */ }
    });
}

export function refreshSocialLists(): Promise<void> {
    if (loading || !owner) return loading ?? Promise.resolve();
    const started = epoch;
    const versions = { ...revisions };
    const busy = { ...pending };
    const name = owner;
    const request = (async () => {
        let result: Record<string, unknown> | null = null;
        try {
            const response = await fetch(`/api/player/friends?playerName=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(SOCIAL_REQUEST_MS) });
            const data = await response.json();
            if (response.ok && data && !data.error && data.ok !== false) result = data;
        } catch { /* Keep confirmed entries visible until a successful refresh. */ }
        if (started !== epoch) return;
        for (const kind of ['following', 'friends'] as const) {
            if (busy[kind] || pending[kind] || versions[kind] !== revisions[kind]) continue;
            const value = result?.[kind];
            if (validList(value)) { lists[kind] = value; status[kind] = 'ready'; }
            else status[kind] = 'failed';
            emit(kind);
        }
    })();
    loading = request;
    void request.finally(() => { if (loading === request) loading = null; });
    return request;
}

function selectOwner(playerName: string) {
    if (eq(owner, playerName)) return;
    owner = playerName;
    epoch++;
    lists = { following: [], friends: [] };
    revisions = { following: 0, friends: 0 };
    queues = { following: Promise.resolve(), friends: Promise.resolve() };
    loading = null;
    pending = { following: 0, friends: 0 };
    status.following = status.friends = 'loading';
    emit('following'); emit('friends');
    void refreshSocialLists();
}

function subscribe(kind: ListKind, playerName: string, callback: Listener, onStatus?: StatusListener): () => void {
    selectOwner(playerName);
    subscribers[kind].set(callback, { name: playerName, onStatus });
    callback(lists[kind]);
    onStatus?.(status[kind]);
    // A same-account remount may follow edits on another device while no
    // refresh listeners were installed. Coalesce with an existing GET.
    void refreshSocialLists();
    if (!removeRefreshListeners && typeof window !== 'undefined') {
        const refresh = () => { if (!document.hidden) void refreshSocialLists(); };
        window.addEventListener('online', refresh);
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
        removeRefreshListeners = () => {
            window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }
    return () => {
        subscribers[kind].delete(callback);
        if (!subscribers.following.size && !subscribers.friends.size) { removeRefreshListeners?.(); removeRefreshListeners = null; }
    };
}

export const subscribeFollowing = (name: string, callback: Listener, onStatus?: StatusListener) => subscribe('following', name, callback, onStatus);
export const subscribeFriends = (name: string, callback: Listener, onStatus?: StatusListener) => subscribe('friends', name, callback, onStatus);
export const getFollowing = () => lists.following;

function mutate(kind: ListKind, playerName: string, target: string, method: 'POST' | 'DELETE'): Promise<void> {
    const clean = target.trim();
    if (!playerSlug(clean)) return Promise.reject(new Error('Enter a player name.'));
    selectOwner(playerName);
    const started = epoch;
    // Invalidate GETs both when queued and when committed, including reads that
    // begin while a mutation is in flight.
    revisions[kind]++;
    pending[kind]++;
    const operation = queues[kind].then(async () => {
        if (started !== epoch) throw new Error('Your account changed. Please try again.');
        const previous = lists[kind];
        const present = previous.some(item => eq(item, clean));
        if ((method === 'POST') === present) return;
        lists[kind] = method === 'POST' ? [...previous, clean] : previous.filter(item => !eq(item, clean));
        emit(kind);
        let notice = '';
        try {
            const response = await fetch('/api/player/friends', {
                method, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(SOCIAL_REQUEST_MS),
                body: JSON.stringify({ playerName, targetName: clean, ...(kind === 'friends' ? { list: kind } : {}) }),
            });
            const data = await response.json().catch(() => null) as Record<string, unknown> | null;
            if (started !== epoch) throw new Error('Your account changed. Please try again.');
            if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Could not update your social list. Try again.');
            const invalid = 'Could not confirm your social list. Reconnect and try again.';
            if (!data || data.ok === false || data.error || !validList(data[kind])) throw new Error(invalid);
            const next = data[kind];
            if (typeof data.notice === 'string') notice = data.notice;
            if (!notice) {
                const target = data.target;
                if (target !== undefined || data.requested !== undefined) {
                    if (data.requested !== playerSlug(clean) || typeof target !== 'string' || !playerSlug(target)
                        || next.some(entry => eq(entry, target)) !== (method === 'POST')) throw new Error(invalid);
                } else {
                    // Older servers can resolve an alias without echoing its ID.
                    const applied = method === 'POST'
                        ? next.some(entry => !previous.some(prior => eq(entry, prior)))
                        : !next.some(entry => eq(entry, clean));
                    if (!applied) throw new Error(invalid);
                }
            }
            lists[kind] = next;
            status[kind] = 'ready';
            emit(kind);
        } catch (error) {
            if (started === epoch) { lists[kind] = previous; emit(kind); }
            if (error instanceof Error && error.name === 'TimeoutError') throw new Error('Could not confirm the change in time. Refresh your list and try again.', { cause: error });
            throw error instanceof Error ? error : new Error('Could not update your social list. Try again.', { cause: error });
        }
        // A refusal can include a newer list. Keep it, even as we explain the refusal.
        if (notice) throw new Error(notice);
    }).finally(() => {
        if (started !== epoch) return;
        revisions[kind]++;
        pending[kind]--;
        // A refused or redundant first edit invalidates the opening read too.
        // If no edit supplied a list, let the player request a fresh one.
        if (!pending[kind] && status[kind] === 'loading') {
            status[kind] = 'failed';
            emit(kind);
        }
    });
    queues[kind] = operation.catch(() => {});
    return operation;
}

export const follow = (player: string, target: string) => mutate('following', player, target, 'POST');
export const unfollow = (player: string, target: string) => mutate('following', player, target, 'DELETE');
export const addFriend = (player: string, target: string) => mutate('friends', player, target, 'POST');
export const removeFriend = (player: string, target: string) => mutate('friends', player, target, 'DELETE');
