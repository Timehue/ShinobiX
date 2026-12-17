import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Village Home check-ins: an idle check-in writes only `home-visit:<name>`,
// XP still lands at 10/h, and a retry or a crash between the two writes can
// neither repeat nor lose a reward (see _home-visit.ts).

const epoch = Date.parse('2026-12-14T01:00:00Z');
const XP_MS = 360_000; // 10 XP per hour at full rate
type Save = { character: Record<string, unknown> & { residence?: Record<string, unknown> }; _saveVersion: number };

async function harness(name: string) {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'home-visit-row-test-key-only-32-bytes-long';
    const { issuePlayerToken } = await import('../_auth.js');
    const { kv } = await import('../_storage.js');
    const { onlineStore } = await import('../_realtime/online-store.js');
    const { homeVisitKey, liveResidence } = await import('./_home-visit.js');
    const handler = (await import('./home.js')).default as unknown as (req: unknown, res: unknown) => Promise<unknown>;
    const visit = randomUUID();
    await kv.set('save:' + name, { character: { name, village: 'Frostfang Village', level: 15 }, _saveVersion: 1 });
    async function post(action: string, extra: Record<string, unknown> = {}) {
        onlineStore.upsert({ name, sector: 0, character: null });
        let code = 0;
        let body: Record<string, unknown> = {};
        const res = { setHeader() {}, status(n: number) { code = n; return res; }, json(b: Record<string, unknown>) { body = b; }, end() {} };
        await handler({ method: 'POST', body: { playerName: name, skill: 'hunter', hidden: false, visit, action, ...extra },
            headers: { 'x-player-name': name, 'x-player-token': issuePlayerToken(name)! }, socket: { remoteAddress: '127.0.0.1' } }, res);
        return { code, body };
    }
    const save = async () => (await kv.get<Save>('save:' + name))!;
    const live = async () => liveResidence(name, (await save()).character);
    return { kv, post, save, live, rowKey: homeVisitKey(name) };
}

test('idle check-ins between XP ticks never rewrite the save, and XP lands at the same rate', async () => {
    mock.timers.enable({ apis: ['Date'], now: epoch });
    try {
        const h = await harness('hearthrow');
        assert.equal((await h.post('start')).code, 200);
        // The legacy save had no checkpoint mark, so the start writes it once.
        const startVersion = (await h.save())._saveVersion;
        assert.ok(startVersion > 1);
        let elapsed = 0;
        let saveWrites = 0;
        let version = startVersion;
        for (let i = 0; i < 66; i++) {
            elapsed += 55_000;
            mock.timers.setTime(epoch + elapsed);
            const before = JSON.stringify(await h.save());
            const { code, body } = await h.post('pulse');
            assert.equal(code, 200);
            const after = await h.save();
            const guide = Number((await h.live())?.guide);
            assert.equal(guide, Math.floor(elapsed / XP_MS), `XP after ${elapsed} ms`);
            // The reply carries the live visit, so the client's next-XP timer is unchanged.
            const reply = (body.character as { residence: { guide: number; active: { cursor: number } } }).residence;
            assert.equal(reply.guide, guide);
            assert.equal(reply.active.cursor, epoch + elapsed);
            if (after._saveVersion !== version) {
                saveWrites++;
                version = after._saveVersion;
                assert.equal(Number(after.character.residence?.guide), guide, 'a save write carries the reward');
                assert.equal(await h.kv.get(h.rowKey), null, 'the row is retired after a save write');
            } else {
                assert.equal(JSON.stringify(after), before, 'an idle check-in leaves save:<name> byte-identical');
                assert.equal(body._saveVersion, version);
            }
        }
        // 66 check-ins over 60.5 minutes: exactly one save write per XP point.
        assert.equal(saveWrites, Math.floor(elapsed / XP_MS));
        assert.equal(saveWrites, 10);
    } finally {
        mock.timers.reset();
    }
});

test('a retried or concurrent check-in pays nothing twice, and a crash between the save and row writes neither repeats nor loses XP', async () => {
    mock.timers.enable({ apis: ['Date'], now: epoch });
    try {
        const h = await harness('hearthretry');
        assert.equal((await h.post('start')).code, 200);
        for (let t = 55_000; t <= 330_000; t += 55_000) {
            mock.timers.setTime(epoch + t);
            assert.equal((await h.post('pulse')).code, 200); // idle: row only
        }
        const staleRow = await h.kv.get(h.rowKey);
        assert.ok(staleRow);

        // XP lands at 360 s. The same request retried (lost reply) and a
        // concurrent duplicate settle an empty interval.
        mock.timers.setTime(epoch + XP_MS + 1_000);
        assert.equal((await h.post('pulse')).code, 200);
        const paid = await h.save();
        assert.equal(Number(paid.character.residence?.guide), 1);
        const results = await Promise.all([h.post('pulse'), h.post('pulse'), h.post('pulse')]);
        for (const r of results) assert.ok(r.code === 200 || r.code === 503, `unexpected ${r.code}`);
        assert.equal(Number((await h.live())?.guide), 1);
        assert.equal((await h.save())._saveVersion, paid._saveVersion, 'empty retries do not touch the save');

        // Crash after the save commit but before the row delete: the old row
        // survives. Its mark no longer matches, so it cannot replay the 360 s.
        await h.kv.set(h.rowKey, staleRow);
        assert.equal(Number((await h.live())?.guide), 1);
        mock.timers.setTime(epoch + XP_MS + 2_000);
        assert.equal((await h.post('pulse')).code, 200);
        assert.equal(Number((await h.live())?.guide), 1, 'a retired row cannot pay twice');

        // The fraction carried by the live row is not lost either: the next
        // tick lands on schedule, exactly once.
        for (let t = XP_MS + 57_000; t <= 2 * XP_MS + 1_000; t += 55_000) {
            mock.timers.setTime(epoch + t);
            assert.equal((await h.post('pulse')).code, 200);
        }
        mock.timers.setTime(epoch + 2 * XP_MS + 1_000);
        assert.equal((await h.post('pulse')).code, 200);
        assert.equal(Number((await h.live())?.guide), 2);
        assert.equal(Number((await h.save()).character.residence?.guide), 2);
    } finally {
        mock.timers.reset();
    }
});

test('busy checks see the live lease after the save copy has aged past the timeout', async () => {
    mock.timers.enable({ apis: ['Date'], now: epoch });
    try {
        const h = await harness('hearthbusy');
        const { HOME_TIMEOUT_MS } = await import('../../shared/residence.js');
        const { liveHomeCharacter } = await import('./_home-visit.js');
        assert.equal((await h.post('start')).code, 200);
        for (let t = 55_000; t <= 220_000; t += 55_000) {
            mock.timers.setTime(epoch + t);
            assert.equal((await h.post('pulse')).code, 200);
        }
        const stored = (await h.save()).character;
        const storedLease = (stored.residence as { active: { cursor: number } }).active;
        assert.ok(epoch + 220_000 - storedLease.cursor > HOME_TIMEOUT_MS, 'the save copy alone would look abandoned');
        const liveLease = ((await liveHomeCharacter('hearthbusy', stored)).residence as { active: { cursor: number } }).active;
        assert.equal(liveLease.cursor, epoch + 220_000);
        assert.equal((await h.post('stop')).code, 200);
        assert.equal((await h.live())?.active, null);
    } finally {
        mock.timers.reset();
    }
});
