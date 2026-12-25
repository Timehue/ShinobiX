import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { NPC_ACCOUNT_SLUGS } from '../shared/npc-village-roster.js';
import { RoomInvitations } from './_room-invitations.js';

function fixture() {
    let now = 1000;
    const book = new RoomInvitations(() => now);
    const store = { get: async (key: string) => key === 'save:missing' ? null : { character: {} } };
    const send = (target: unknown, overrides: Partial<Parameters<RoomInvitations['send']>[0]> = {}) =>
        book.send({ target, store, host: 'lark', room: 'first', capacity: 3, members: ['lark'], expires: now + 3600000, ...overrides });
    return { book, send, advance: (ms: number) => { now += ms; } };
}

test('a block on either side stops a named invitation', async () => {
    const { book, send } = fixture();
    for (const [owner, blocked] of [['lark', 'sedge'], ['sedge', 'lark']]) {
        const store = { get: async (key: string) => key === `player-blocks:${owner}` ? [blocked] : key.startsWith('save:') ? { character: {} } : null };
        assert.match(String(await send('Sedge', { store })), /player block/);
    }
    assert.deepEqual(book.inbox('sedge'), []);
});

test('only the named player can use or decline a notice, including names with spaces', async () => {
    const { book, send } = fixture();
    for (const bad of [null, {}, '', '!', 'Lark', 'missing', NPC_ACCOUNT_SLUGS[0]]) assert.ok(await send(bad));
    assert.ok(await send('Sedge', { members: ['lark', 'sedge'] }));
    assert.equal(await send('Sky Finch'), null);
    const [offer] = book.inbox('skyfinch');
    assert.equal(offer.host, 'lark');
    assert.equal(await send('SKYFINCH'), null);
    assert.deepEqual(book.inbox('skyfinch'), [offer]);
    assert.deepEqual(book.pending('first', 'lark'), ['skyfinch']);
    assert.deepEqual(book.pending('first', 'sedge'), []);
    assert.deepEqual(book.inbox('sedge'), []);
    assert.equal(book.forPlayer(offer.id, 'sedge'), undefined);
    book.decline(offer.id, 'sedge');
    assert.equal(book.forPlayer(offer.id, 'skyfinch')?.room, 'first');
    book.decline(offer.id, 'skyfinch');
    assert.equal(book.forPlayer(offer.id, 'skyfinch'), undefined);
    assert.deepEqual(book.pending('first', 'lark'), []);
});

test('pending seats are bounded and revocation or a replacement room invalidates the old invitation', async () => {
    const { book, send } = fixture();
    const attempts = await Promise.all(['rook', 'sedge', 'finch'].map(name => send(name)));
    assert.equal(attempts.filter(value => !value).length, 2);
    const [one, two] = book.pending('first', 'lark');
    const [stale] = book.inbox(one);
    assert.equal(await send(one, { room: 'second' }), null);
    assert.equal(book.forPlayer(stale.id, one), undefined);
    assert.deepEqual(book.pending('first', 'lark'), [two]);
    book.revoke('first', 'lark', two);
    assert.deepEqual(book.inbox(two), []);
    assert.equal(book.inbox(one)[0].room, 'second');
    book.revoke('second', 'lark');
    assert.deepEqual(book.inbox(one), []);
});

test('expiry follows the room deadline, capped at ten minutes even when an invite is retried', async () => {
    const { book, send, advance } = fixture();
    assert.ok(await send('rook', { expires: 999 }));
    assert.equal(await send('rook', { expires: 1100 }), null);
    assert.equal(await send('sedge'), null);
    const [offer] = book.inbox('rook');
    advance(99);
    assert.equal(await send('rook'), null);
    advance(1);
    assert.equal(book.forPlayer(offer.id, 'rook'), undefined);
    assert.deepEqual(book.inbox('rook'), []);
    assert.deepEqual(book.pending('first', 'lark'), ['sedge']);
    advance(600000 - 100);
    assert.deepEqual(book.pending('first', 'lark'), []);
});
