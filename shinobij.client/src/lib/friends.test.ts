import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { addFriend, removeFriend, follow, getFollowing, refreshSocialLists, subscribeFollowing, subscribeFriends, unfollow } from './friends';

const originalFetch = globalThis.fetch;
const cleanups: (() => void)[] = [];
afterEach(() => { cleanups.splice(0).forEach(fn => fn()); globalThis.fetch = originalFetch; });
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
const tick = () => new Promise(resolve => setImmediate(resolve));

test('same-list edits serialize, repeats coalesce, and a failed edit does not erase a later success', async () => {
    const first = deferred<Response>(); const requests: string[] = [];
    globalThis.fetch = async (_url, init) => {
        if (!init?.method) return response({ following: [], friends: [] });
        const { targetName } = JSON.parse(String(init.body)); requests.push(targetName);
        return requests.length === 1 ? first.promise : response({ following: ['Second'] });
    };
    cleanups.push(subscribeFollowing('serial-player', () => {})); await refreshSocialLists();
    const failed = assert.rejects(follow('serial-player', 'First'), /offline/);
    const second = follow('serial-player', 'Second');
    const repeat = follow('serial-player', 'Second');
    await tick(); assert.deepEqual(requests, ['First']);
    first.resolve(response({ error: 'offline' }, 503));
    await Promise.all([failed, second, repeat]);
    assert.deepEqual(requests, ['First', 'Second']); assert.deepEqual(getFollowing(), ['Second']);
});

test('a delayed directory load cannot undo an accepted mutation', async () => {
    const read = deferred<Response>();
    globalThis.fetch = async (_url, init) => init?.method ? response({ following: ['New'] }) : read.promise;
    cleanups.push(subscribeFollowing('late-read-player', () => {}));
    await follow('late-read-player', 'New'); read.resolve(response({ following: [], friends: [] }));
    await refreshSocialLists(); assert.deepEqual(getFollowing(), ['New']);
});

test('switching accounts clears immediately and rejects old responses even after switching back', async () => {
    const old = deferred<Response>();
    globalThis.fetch = async (_url, init) => init?.method ? old.promise : response({ following: [], friends: [] });
    cleanups.push(subscribeFollowing('account-a', () => {})); await refreshSocialLists();
    const mutation = assert.rejects(follow('account-a', 'PrivateFriend'), /account changed/);
    await tick();
    const observed: string[][] = [];
    cleanups.push(subscribeFollowing('account-b', list => observed.push([...list])));
    assert.deepEqual(observed[0], []);
    cleanups.push(subscribeFollowing('account-a', () => {})); await refreshSocialLists();
    old.resolve(response({ following: ['PrivateFriend'] })); await mutation;
    assert.deepEqual(getFollowing(), []);
    assert.ok(observed.every(list => list.length === 0));
});

test('malformed acknowledgements roll back and a reconnect refresh recovers server membership', async () => {
    let stored = false;
    globalThis.fetch = async (_url, init) => {
        if (init?.method) { stored = true; return response({ ok: true }); }
        return response({ following: stored ? ['Accepted'] : [], friends: [] });
    };
    cleanups.push(subscribeFollowing('reconnect-player', () => {})); await refreshSocialLists();
    await assert.rejects(follow('reconnect-player', 'Accepted'), /confirm/);
    assert.deepEqual(getFollowing(), []);
    await refreshSocialLists(); assert.deepEqual(getFollowing(), ['Accepted']);
});

test('follow then unfollow preserves click order and case-insensitive membership', async () => {
    const methods: string[] = [];
    globalThis.fetch = async (_url, init) => {
        if (!init?.method) return response({ following: [], friends: [] });
        methods.push(init.method!); return response({ following: init.method === 'POST' ? ['Rival'] : [] });
    };
    cleanups.push(subscribeFollowing('ordered-player', () => {})); await refreshSocialLists();
    await Promise.all([follow('ordered-player', 'Rival'), unfollow('ordered-player', 'rival')]);
    assert.deepEqual(methods, ['POST', 'DELETE']); assert.deepEqual(getFollowing(), []);
});

test('Friends keeps canonical names from the server and validates acknowledgements', async () => {
    let list: string[] = []; let count = 0;
    globalThis.fetch = async (_url, init) => {
        if (!init?.method) return response({ following: [], friends: [] });
        count++; return response(count === 1 ? { friends: ['CanonicalName'] } : { friends: [123] });
    };
    cleanups.push(subscribeFriends('friends-player', next => { list = next; })); await refreshSocialLists();
    await addFriend('friends-player', 'Display Alias'); assert.deepEqual(list, ['CanonicalName']);
    await assert.rejects(addFriend('friends-player', 'Other'), /confirm/);
    assert.deepEqual(list, ['CanonicalName']);
});

test('returning to the same account refreshes changes made while the social screen was closed', async () => {
    let following = ['Before']; let reads = 0;
    globalThis.fetch = async () => { reads++; return response({ following, friends: [] }); };
    const leave = subscribeFollowing('returning-player', () => {});
    cleanups.push(leave); await refreshSocialLists(); leave();
    following = ['ChangedElsewhere'];
    let visible: string[] = [];
    cleanups.push(subscribeFollowing('returning-player', list => { visible = list; }));
    await tick();
    assert.equal(reads, 2, 'a remount must revalidate the cached server list');
    assert.deepEqual(visible, ['ChangedElsewhere']);
});

test('a refused legacy follow displays the reason and keeps the current server list', async () => {
    globalThis.fetch = async (_url, init) => init?.method === 'POST'
        ? response({ following: ['Maple'], notice: 'No such player.' })
        : response({ following: [], friends: [] });
    cleanups.push(subscribeFollowing('missing-player', () => {}));
    await refreshSocialLists();
    await assert.rejects(follow('missing-player', 'Ridge'), /No such player/);
    assert.deepEqual(getFollowing(), ['Maple']);
});

test('an interrupted list load and edit each release the next request', async t => {
    const read = new AbortController(), edit = new AbortController();
    const signals = [read.signal, edit.signal];
    t.mock.method(AbortSignal, 'timeout', () => signals.shift() ?? new AbortController().signal);
    let firstRead = true;
    const waitForAbort = (init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) { reject(new Error('missing request deadline')); return; }
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    let readSignal: AbortSignal | null | undefined;
    globalThis.fetch = async (_url, init) => {
        if (firstRead) { firstRead = false; readSignal = init?.signal; return waitForAbort(init); }
        if (JSON.parse(String(init?.body ?? '{}')).targetName === 'Lost') return waitForAbort(init);
        return response({ following: ['Brook'], friends: [] });
    };
    cleanups.push(subscribeFollowing('interrupt-player', () => {}));
    const loading = refreshSocialLists();
    read.abort(new DOMException('Lost connection', 'TimeoutError'));
    await loading;
    assert.equal(readSignal, read.signal);
    const failed = assert.rejects(follow('interrupt-player', 'Lost'), /confirm|timed out/i);
    const next = follow('interrupt-player', 'Brook');
    await tick();
    edit.abort(new DOMException('Lost connection', 'TimeoutError'));
    await Promise.all([failed, next]);
    assert.deepEqual(getFollowing(), ['Brook']);
    await refreshSocialLists();
    assert.deepEqual(getFollowing(), ['Brook']);
});

test('a failed friend removal leaves the previous list and a retry removes just that player', async () => {
    const calls: string[] = [];
    globalThis.fetch = async (_url, init) => {
        if (!init?.method) return response({ following: [], friends: ['Rill', 'Vale'] });
        calls.push(init.method);
        assert.deepEqual(JSON.parse(String(init.body)), { playerName: 'cedar', targetName: 'Rill', list: 'friends' });
        return response(calls.length === 1 ? { error: 'Offline' } : { friends: ['Vale'] }, calls.length === 1 ? 503 : 200);
    };
    let visible: string[] = [];
    cleanups.push(subscribeFriends('cedar', next => { visible = next; })); await refreshSocialLists();
    await assert.rejects(removeFriend('cedar', 'Rill'), /Offline/);
    assert.deepEqual(visible, ['Rill', 'Vale']);
    await removeFriend('cedar', 'Rill');
    assert.deepEqual(visible, ['Vale']);
    assert.deepEqual(calls, ['DELETE', 'DELETE']);
});

test('directory and profile spellings refer to one subscription and can be removed', async () => {
    const writes: string[] = [];
    globalThis.fetch = async (_url, init) => {
        if (!init?.method) return response({ following: ['River Mist'], friends: [] });
        writes.push(init.method);
        return response({ following: [], target: 'rivermist', requested: 'rivermist' });
    };
    cleanups.push(subscribeFollowing('fog-player', () => {}));
    await refreshSocialLists();
    await follow('fog-player', 'rivermist');
    assert.deepEqual(writes, []);
    await unfollow('fog-player', 'RiverMist');
    assert.deepEqual(writes, ['DELETE']);
    assert.deepEqual(getFollowing(), []);
});

test('a list failure keeps confirmed rows and has a retry state separate from an empty directory', async () => {
    let reply: unknown = { following: ['Brook'], friends: ['Ash'] };
    globalThis.fetch = async () => response(reply);
    let visible: string[] = [];
    const states: string[] = [];
    cleanups.push(subscribeFriends('ridge-player', next => { visible = next; }, state => states.push(state)));
    await refreshSocialLists();
    assert.equal(states.at(-1), 'ready');
    for (reply of [{ friends: ['   '] }, { friends: ['Sky Reed', 'skyreed'] }, null,
        { ok: false, friends: [] }, { error: 'Unavailable', friends: [] }]) {
        await refreshSocialLists();
        assert.equal(states.at(-1), 'failed');
        assert.deepEqual(visible, ['Ash']);
    }
    reply = { friends: [] };
    await refreshSocialLists();
    assert.equal(states.at(-1), 'ready');
    assert.deepEqual(visible, []);
});

test('the returned list must reflect the resolved target of the current edit', async () => {
    let reply: unknown;
    globalThis.fetch = async (_url, init) => response(init?.method ? reply : { following: [], friends: ['Amber'] });
    let visible: string[] = [];
    cleanups.push(subscribeFriends('hill-player', next => { visible = next; }));
    await refreshSocialLists();
    for (reply of [{ friends: [] }, { friends: ['Amber'] }, { requested: 'ivy', target: 'wood', friends: ['Wood'] },
        { requested: 'snow', target: 'wood', friends: ['Ivy'] }, { ok: false, friends: ['Snow'] }]) {
        await assert.rejects(addFriend('hill-player', 'Snow'), /confirm/);
        assert.deepEqual(visible, ['Amber']);
    }
    reply = { requested: 'snow', target: 'wood', friends: ['Amber', 'Wood'] };
    await addFriend('hill-player', 'Snow');
    assert.deepEqual(visible, ['Amber', 'Wood']);
    reply = { requested: 'wood', target: 'wood', friends: ['Amber', 'Wood'] };
    await assert.rejects(removeFriend('hill-player', 'Wood'), /confirm/);
    assert.deepEqual(visible, ['Amber', 'Wood']);
});

test('a refused edit during the first read leaves a retry instead of a permanent loading state', async () => {
    const initial = deferred<Response>();
    const states: string[] = [];
    let first = true;
    globalThis.fetch = async (_url, init) => {
        if (init?.method) return response({ error: 'No such player.' }, 404);
        if (first) { first = false; return initial.promise; }
        return response({ following: ['Fern'], friends: [] });
    };
    cleanups.push(subscribeFollowing('plain-player', () => {}, state => states.push(state)));
    const read = refreshSocialLists();
    await assert.rejects(follow('plain-player', 'Gone'), /No such player/);
    initial.resolve(response({ following: ['Old'], friends: [] }));
    await read;
    assert.equal(states.at(-1), 'failed');
    assert.deepEqual(getFollowing(), []);
    await refreshSocialLists();
    assert.equal(states.at(-1), 'ready');
    assert.deepEqual(getFollowing(), ['Fern']);
});
