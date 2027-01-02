import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'guard-battle-roundtrip-test-secret';
delete process.env.ADMIN_PASSWORD;

// Keep the real time between calls. Each request alone can succeed while a
// fast session creation leaves the newly selected defender without a notice.
test('a fast raid notifies the right defender once under the normal guard post limits', async () => {
    const { askVillageGuardPost, notifyVillageGuard } = await import('../shinobij.client/src/lib/village-guard-api.js');
    const { stringifyPvpSessionPayload } = await import('../shinobij.client/src/lib/pvp-session.js');
    const { createPvpSessionWithRecovery } = await import('../shinobij.client/src/lib/pvp-session-create.js');
    const { kv } = await import('../api/_storage.js');
    const { onlineStore } = await import('../api/_realtime/online-store.js');
    const { issuePlayerToken } = await import('../api/_auth.js');
    const guard = (await import('../api/village-guard/challenge.js')).default;
    const session = (await import('../api/pvp/session.js')).default;
    const from = 'reedraider', to = 'stoneguard', sector = 18, village = 'Ashen Leaf Village';
    for (const name of [from, to]) {
        await kv.set('save:' + name, {
            _saveVersion: 1, currentSector: sector,
            character: {
                name, level: 40, village: name === to ? village : 'Frostfang Village',
                hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, chakra: 100, maxChakra: 100,
                stats: {}, equipment: {}, ryo: 4000, jutsu: [], pets: [],
            },
        });
        onlineStore.upsert({ name, sector, character: null });
    }
    await kv.set('guard:' + to, { name: to, village, level: 40, lastSeen: Date.now() }, { ex: 300 });

    const receipts: Array<[string, number, number]> = [];
    const dispatch: typeof fetch = async (url, init) => {
        let status = 200;
        let result: unknown;
        const res = {
            setHeader() {}, end() {},
            status(value: number) { status = value; return this; },
            json(value: unknown) { result = value; return this; },
        };
        const handler = url === '/api/village-guard/challenge' ? guard : session;
        const body = String(init?.body);
        await handler({
            method: 'POST', body: JSON.parse(body), query: {},
            headers: { 'x-player-token': issuePlayerToken(from), 'x-player-name': from },
            socket: { remoteAddress: '127.0.0.76' },
        } as never, res as never);
        receipts.push([String(url), status, body.length]);
        return Response.json(result, { status });
    };

    const body = { attackerCharacter: { name: from, history: 'y'.repeat(350_000) }, village, guardName: to };
    const scope = { signal: new AbortController().signal, isCurrent: () => true };
    const selection = await askVillageGuardPost(body, dispatch, scope.signal);
    assert.equal(selection.kind, 'duel');
    const selectedAt = performance.now();
    const request = stringifyPvpSessionPayload({
        p1Character: { name: from }, p2Character: { name: selection.guard.name },
        baseRewards: true, rewardSector: sector, useCurrentVitals: true, requireWorldCoLocation: true,
    });
    const created = await createPvpSessionWithRecovery(dispatch, from, request, scope);
    assert.equal(created.kind, 'created');
    const notified = await notifyVillageGuard({ ...body, battleId: created.battleId }, selectedAt, scope, dispatch);
    assert.ok(notified, JSON.stringify(receipts));
    assert.equal(receipts.length, 3);
    assert.ok(receipts.every(([, status, bytes]) => status === 200 && bytes < 512));
    const inbox = await kv.get<Array<{ battleId: string; fromName: string; challenger: Record<string, unknown> }>>('challenges:' + to);
    assert.equal(inbox?.length, 1);
    assert.equal(inbox[0].battleId, created.battleId);
    assert.equal(inbox[0].fromName, from);
    assert.equal(inbox[0].challenger.level, 40);
    assert.equal(inbox[0].challenger.ryo, undefined);
});
