import assert from 'node:assert/strict';
import test from 'node:test';
import { openHollowBeastCache, openWarCrate } from './inventory-settlement';

test('an interrupted or unreadable crate response does not claim no change or encourage opening another', async () => {
    const original = globalThis.fetch;
    try {
        for (const fail of [
            async () => { throw new TypeError('Failed to fetch'); },
            async () => new Response('<html>gateway error</html>', { status: 502 }),
            async () => new Response('{}', { status: 200 }),
        ]) {
            globalThis.fetch = fail;
            const result = await openWarCrate('Aya');
            assert.equal(result.ok, false);
            if (result.ok) assert.fail('an incomplete receipt must not be treated as a paid reward');
            assert.match(result.error, /could not be confirmed.*Refresh your inventory/);
            assert.doesNotMatch(result.error, /Nothing was changed|please retry/);
        }
    } finally { globalThis.fetch = original; }
});

test('a lost war crate response retains its identity until the matching complete receipt arrives', async () => {
    const original = globalThis.fetch;
    const ids: string[] = [];
    const rewards = { relic: true, ryo: 500, boneCharms: 1, honorSeals: 0, dungeonKey: false };
    const paid = { ok: true, character: { name: 'Mira' }, _saveVersion: 3, rewards };
    const replies = [
        () => { throw new TypeError('lost after commit'); },
        () => Response.json({ error: 'Busy' }, { status: 429 }),
        () => Response.json({ ...paid, _saveVersion: 0 }),
        () => Response.json({ ...paid, character: { name: 'Lark' } }),
        () => Response.json({ ...paid, rewards: { ...rewards, ryo: -1 } }),
        () => Response.json({ ...paid, rewards: { ...rewards, relic: undefined } }),
        () => Response.json(paid),
        () => Response.json({ ...paid, _saveVersion: 4 }),
    ];
    try {
        globalThis.fetch = async (_input, init) => {
            ids.push(JSON.parse(String(init?.body)).requestId);
            return replies.shift()!();
        };
        for (let i = 0; i < 6; i++) assert.equal((await openWarCrate('Mira')).ok, false);
        assert.equal((await openWarCrate('Mira')).ok, true);
        assert.equal((await openWarCrate('Mira')).ok, true);
        assert.match(ids[0], /^[0-9a-f-]{36}$/i);
        assert.equal(new Set(ids.slice(0, 7)).size, 1);
        assert.notEqual(ids[7], ids[0]);
    } finally { globalThis.fetch = original; }
});

test('a cache opening requires a player, save version and complete reward, including on a wildcard key', async () => {
    const original = globalThis.fetch;
    const rewards = { ryo: 1500, boneCharms: 1, materialId: 'hunt-titan-bone', dungeonKey: true };
    const paid = { ok: true, character: { name: 'Mira' }, _saveVersion: 4, rewards };
    try {
        for (const bad of [
            { ...paid, rewards: {} },
            { ...paid, rewards: { ...rewards, materialId: '' } },
            { ...paid, rewards: { ...rewards, dungeonKeyId: 2 } },
            { ...paid, character: { name: 'Lark' } },
            { ...paid, _saveVersion: undefined },
        ]) {
            globalThis.fetch = async () => Response.json(bad);
            assert.equal((await openHollowBeastCache('Mira', 'same-opening-request')).ok, false);
        }
        globalThis.fetch = async () => Response.json(paid);
        assert.equal((await openHollowBeastCache('Mira', 'same-opening-request')).ok, true);
    } finally { globalThis.fetch = original; }
});
