import assert from 'node:assert/strict';
import test from 'node:test';
import { setActivePlayer } from '../authFetch';
import { fetchClanChat, sendClanChat } from './clan-chat-api';

const player = 'Brook';
const clan = 'Glen';
const post = { id: 'a', ts: 500, name: player, text: 'Meet at the mill.' };
const receipt = { ok: true, message: post, messages: [post] };

test('only a complete clan post receipt confirms a send', async t => {
    let response: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(response));
    for (response of [{}, null, { ok: true }, { ...receipt, ok: false }, { ...receipt, error: 'Refused' },
        { ...receipt, messages: [null] }, { ...receipt, messages: [post, post] },
        { ...receipt, messages: [] }, { ...receipt, message: { ...post, id: 'b' } },
        { ...receipt, messages: [{ ...post, text: 'Different' }] },
        { ok: true, message: { ...post, name: 'Ibis' }, messages: [{ ...post, name: 'Ibis' }] }]) {
        assert.equal((await sendClanChat(player, clan, post.text)).ok, false);
    }
    response = receipt;
    assert.deepEqual(await sendClanChat('brook', clan, '  '+post.text+'  '), { ok: true, messages: [post] });
});

test('a read distinguishes an empty clan from unreachable or damaged data', async t => {
    let response: unknown;
    let status = 200;
    t.mock.method(globalThis, 'fetch', async () => Response.json(response,{status}));
    for (response of [{}, null, { ok: false, messages: [] }, { messages: ['?'] },
        { messages: [{ ...post, ts: -5 }] }, { messages: [post, post] }]) {
        await assert.rejects(fetchClanChat(player, clan));
    }
    response = { messages: [] };
    assert.deepEqual(await fetchClanChat(player, clan), []);
    status = 403;
    await assert.rejects(fetchClanChat(player, clan));
    status = 500;
    await assert.rejects(fetchClanChat(player, clan));
});

test('clan chat preserves a refusal without exposing an internal error', async t => {
    let status = 403;
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Try later.' }, { status }));
    assert.equal((await sendClanChat(player, clan, post.text)).error, 'Try later.');
    status = 500;
    assert.notEqual((await sendClanChat(player, clan, post.text)).error, 'Try later.');
});

test('a late reply cannot follow the player across sign-ins', async t => {
    setActivePlayer(player);
    t.after(() => setActivePlayer(null));
    t.mock.method(globalThis, 'fetch', async () => {
        setActivePlayer(null);
        setActivePlayer(player);
        return Response.json(receipt);
    });
    assert.equal((await sendClanChat(player, clan, post.text)).ok, false);
    await assert.rejects(fetchClanChat(player, clan));
});
