import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'kage-story-local-test-secret-32-bytes';

test('first and later personal finales report only the shared change each actually caused', async () => {
    const { kv } = await import('../_storage.js');
    const { issuePlayerToken } = await import('../_auth.js');
    const handler = (await import('./kage.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    const village = 'Ashen Leaf Village';
    const key = 'village:kage:ashen-leaf-village';
    const chat = 'chat:village:ashen-leaf-village';
    async function unlock(player: string) {
        const out = { status: 200, body: {} as Record<string, unknown> };
        const res = {
            setHeader: () => res, status: (value: number) => { out.status = value; return res; },
            json: (body: Record<string, unknown>) => { out.body = body; return res; }, end: () => res,
        };
        await handler({ method: 'POST', query: {}, body: { action: 'unlock', village, playerName: player }, headers: { 'x-player-token': issuePlayerToken(player), 'x-forwarded-for': '198.51.100.88' }, socket: { remoteAddress: '198.51.100.88' } } as never, res as never);
        assert.equal(out.status, 200);
        return out.body;
    }
    for (const name of ['firstfixture', 'laterfixture']) await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, village, storyVillage: village, level: 100, storyProgress: 9 } });
    const first = await unlock('firstfixture');
    assert.equal(first.firstLiberator, 'firstfixture');
    assert.equal(first.seatedKage, 'firstfixture');
    const announcements = await kv.get<unknown[]>('game:announcements');
    assert.equal(announcements?.length, 1);
    await kv.set(key, { ...await kv.get<Record<string, unknown>>(key), seatedKage: 'currentchampion' });
    const later = await unlock('laterfixture');
    assert.equal(later.firstLiberator, 'firstfixture');
    assert.equal(later.seatedKage, 'currentchampion');
    assert.deepEqual(await kv.get('game:announcements'), announcements);
    const messages = await kv.get<{ text: string }[]>(chat);
    const personal = messages!.filter(row => row.text.includes('A Village Story Completed'));
    assert.equal(personal.length, 2);
    assert.ok(personal.every(row => /Root Liberator/.test(row.text)));
    assert.ok(personal.every(row => !/seat stands open|first to|seated Kage/.test(row.text)));
    await unlock('laterfixture');
    assert.deepEqual(await kv.get(chat), messages, 'rereading the confirmed grant emits no new achievement');
});

async function unlock(player: string, village: string) {
    const { issuePlayerToken } = await import('../_auth.js');
    const handler = (await import('./kage.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    const out = { status: 200, body: {} as Record<string, unknown> };
    const res = {
        setHeader: () => res, status: (value: number) => { out.status = value; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; }, end: () => res,
    };
    await handler({ method: 'POST', query: {}, body: { action: 'unlock', village, playerName: player }, headers: { 'x-player-token': issuePlayerToken(player), 'x-forwarded-for': '198.51.100.89' }, socket: { remoteAddress: '198.51.100.89' } } as never, res as never);
    return out;
}

test('a finished story unlocks only the village it was told in', async () => {
    const { kv } = await import('../_storage.js');
    await kv.set('save:stormfixture', { _saveVersion: 1, character: { name: 'stormfixture', village: 'Stormveil Village', storyVillage: 'Stormveil Village', level: 100, storyProgress: 9 } });
    const foreign = await unlock('stormfixture', 'Frostfang Village');
    assert.equal(foreign.status, 403);
    assert.equal(await kv.get('village:kage:frostfang-village'), null, 'a foreign unlock writes no Kage state');
    const save = await kv.get<{ character: { serverTitles?: unknown } }>('save:stormfixture');
    assert.equal(save?.character.serverTitles, undefined, 'a foreign unlock grants no liberator title');

    // A player who transferred after finishing keeps storyVillage: the story's
    // village still unlocks, the new home village does not.
    await kv.set('save:movedfixture', { _saveVersion: 1, character: { name: 'movedfixture', village: 'Frostfang Village', storyVillage: 'Stormveil Village', level: 100, storyProgress: 9 } });
    assert.equal((await unlock('movedfixture', 'Frostfang Village')).status, 403);
    assert.equal((await unlock('movedfixture', 'Stormveil Village')).status, 200);
});

test('a title write interrupted after liberation can be recovered without a second seat or announcement', async (t) => {
    const { kv } = await import('../_storage.js');
    const name = 'titlefixture', village = 'Moonshadow Village';
    const saveKey = 'save:' + name, key = 'village:kage:moonshadow-village';
    const chat = 'chat:village:moonshadow-village';
    await kv.set(saveKey, { _saveVersion: 1, character: { name, village, storyVillage: village, level: 100, storyProgress: 9 } });
    const one = kv.compareSet.bind(kv), many = kv.compareSetMany!.bind(kv);
    let down = true;
    t.mock.method(kv, 'compareSet', (...args: Parameters<typeof one>) => {
        if (down && args[0] === saveKey) throw new Error('Interrupted personal title save');
        return one(...args);
    });
    t.mock.method(kv as { compareSetMany: typeof many }, 'compareSetMany', (...args: Parameters<typeof many>) => {
        if (down && args[0].some(op => op.key === saveKey)) throw new Error('Interrupted personal title save');
        return many(...args);
    });

    const pending = await unlock(name, village);
    assert.equal(pending.status, 200);
    assert.equal(pending.body.firstLiberator, name);
    assert.equal(pending.body.liberatorRewardPending, true);
    assert.equal(pending.body.character, undefined);
    const news = () => kv.get<{ village?: string }[]>('game:announcements');
    const notices = await news();
    assert.equal(notices?.filter(n => n.village === village).length, 1);
    const original = await kv.get<Record<string, unknown>>(key);
    await kv.set(key, { ...original, seatedKage: 'newchampion' });

    down = false;
    const confirmed = await unlock(name, village);
    assert.equal(confirmed.body.seatedKage, 'newchampion');
    assert.equal(confirmed.body.firstLiberator, name);
    assert.equal(confirmed.body.liberatorRewardPending, undefined);
    assert.deepEqual((confirmed.body.character as { serverTitles: string[] }).serverTitles, ['Moon Unmasked']);
    assert.equal(confirmed.body._saveVersion, 2);
    assert.equal((await unlock(name, village)).body._saveVersion, 2);
    assert.deepEqual(await news(), notices);
    const messages = await kv.get<{ text: string }[]>(chat);
    assert.equal(messages?.filter(m => m.text.includes('A Village Story Completed')).length, 1);
});

test('a delayed Hall write preserves the first story winner after another player takes the seat', async t => {
    const { kv } = await import('../_storage.js');
    const village = 'Frostfang Village', name = 'frostwinner', later = 'frosttraveler';
    const key = 'village:kage:frostfang-village';
    const receipt = 'hall:nx:kage-first-liberation:frostfang-village';
    for (const player of [name, later]) {
        await kv.set('save:' + player, { _saveVersion: 1, character: {
            name: player, village, storyVillage: village, level: 100, storyProgress: 9,
        } });
    }
    const write = kv.set.bind(kv);
    const interruption = t.mock.method(kv, 'set', async (...args: Parameters<typeof write>) => {
        if (args[0] === 'hall:entries') throw new Error('Hall temporarily unavailable');
        return write(...args);
    });
    const first = await unlock(name, village);
    interruption.mock.restore();
    assert.equal(first.status, 200);
    assert.equal(first.body.firstLiberator, name);
    assert.equal((await kv.get<{ status: string }>(receipt))?.status, 'pending');
    const news = await kv.get('game:announcements');
    const original = await kv.get<Record<string, unknown>>(key);
    await kv.set(key, { ...original, seatedKage: later });
    const recovered = await unlock(later, village);
    assert.equal(recovered.body.seatedKage, later);
    assert.equal((await kv.get<{ status: string }>(receipt))?.status, 'done');
    assert.equal((await unlock(name, village)).body._saveVersion, first.body._saveVersion);
    const entries = await kv.get<{ village: string; player: string }[]>('hall:entries');
    assert.deepEqual(entries?.filter(row => row.village === village).map(row => row.player), [name]);
    assert.deepEqual(await kv.get('game:announcements'), news);
});

test('a missing or incomplete Hall receipt cannot claim first place on a later completion', async () => {
    const { kv } = await import('../_storage.js');
    const { HALL_KEY, resumePendingHallEntry } = await import('../_announce.js');
    const original = await kv.get(HALL_KEY);
    const nxKey = 'reserved-frost-test';
    await resumePendingHallEntry(nxKey);
    assert.equal(await kv.get('hall:nx:' + nxKey), null);
    for (const marker of ['1', { status: 'pending', player: 'firstfixture' }, { status: 'done' }]) {
        await kv.set('hall:nx:' + nxKey, marker);
        await resumePendingHallEntry(nxKey);
        assert.deepEqual(await kv.get('hall:nx:' + nxKey), marker);
    }
    assert.deepEqual(await kv.get(HALL_KEY), original);
});

test('a replay cannot make a hidden first-place entry public or undo a correction', async () => {
    const { kv } = await import('../_storage.js');
    const { addHallEntry, readHallEntries, resumePendingHallEntry, updateHallEntry } = await import('../_announce.js');
    const nxKey = 'first-liberation-hidden-test';
    const record = { entryType: 'server_first', title: 'First liberation', player: 'ridgewalker', description: 'Frostfang Village' };
    const entry = await addHallEntry(record, { nxKey });
    assert.ok(entry);
    const marker = 'hall:nx:' + nxKey;
    const pending = { status: 'pending', player: record.player, entry: record, updatedAt: entry.ts };
    const hidden = await updateHallEntry(entry.id, { status: 'hidden', correctionNote: 'Under review' });
    assert.ok(hidden);
    // Hall write committed. The durable receipt still reflects the earlier reservation.
    await kv.set(marker, pending);
    await resumePendingHallEntry(nxKey);
    assert.equal((await readHallEntries()).some(row => row.id === entry.id), false);
    const matches = (await readHallEntries({ includeHidden: true })).filter(row => row.meta?.hallNxKey === nxKey);
    assert.deepEqual(matches, [hidden]);
    assert.equal((await kv.get<{ entryId: number }>(marker))?.entryId, entry.id);
    const correction = await updateHallEntry(entry.id, { status: 'corrected', title: 'First village liberation' });
    assert.ok(correction);
    await kv.set(marker, pending);
    await resumePendingHallEntry(nxKey);
    assert.deepEqual((await readHallEntries()).filter(row => row.meta?.hallNxKey === nxKey), [correction]);
});
