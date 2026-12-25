import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CatacombsError, fetchCatacombsParty, postCatacombsParty } from './catacombs-api';

test('an incomplete party does not replace the lobby and the next request can recover', async (t) => {
    const emptyLobby = {
        party: null, invitations: [],
        entry: { slug: 'cedar', minLevel: 50, level: 72, eligible: true, clan: '', runsToday: 0, runsPerDay: 2, activeRunId: null },
    };
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [{}, { ...emptyLobby, invitations: null }, { ...emptyLobby, party: { members: [] } }]) {
        const incomplete = (err: unknown) => err instanceof CatacombsError && err.code === 'incomplete-party';
        await assert.rejects(fetchCatacombsParty('Cedar'), incomplete);
        await assert.rejects(postCatacombsParty('Cedar', 'create'), incomplete);
    }
    reply = emptyLobby;
    assert.deepEqual(await fetchCatacombsParty('Cedar'), emptyLobby);
    assert.deepEqual(await postCatacombsParty('Cedar', 'leave'), emptyLobby);
});
