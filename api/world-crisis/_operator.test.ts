import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'test-crisis-operator';

type View = { runId: string; revision: number; status: string; targetPerVillage: number };

for (const level of [37, 80]) {
    test(`level ${level} overrides check the displayed crisis and run`, async () => {
        const handler = (level === 37
            ? (await import('../world-crisis.js')).default
            : (await import('../world-crisis-80.js')).default) as unknown as typeof import('../world-crisis.js').default;
        const call = async (body?: Record<string, unknown>) => {
            let status = 200;
            let json: { ok?: boolean; crisis?: View; error?: string } = {};
            const response = {
                status(code: number) { status = code; return this; },
                setHeader() { return this; },
                json(data: typeof json) { json = data; return this; },
                end() { return this; },
            };
            await handler({
                method: body ? 'POST' : 'GET', body, query: { fresh: '1' },
                headers: body ? { 'x-admin-password': process.env.ADMIN_PASSWORD } : {},
                socket: { remoteAddress: '127.0.0.91' },
            } as never, response as never);
            return { status, ...json };
        };
        const initial = (await call()).crisis;
        assert.ok(initial);
        const scope = (view: View) => ({ expectedRunId: view.runId, expectedRevision: view.revision });
        const change = await call({ action: 'set-target', targetPerVillage: 65, ...scope(initial) });
        assert.equal(change.ok, true);
        assert.equal(change.crisis?.targetPerVillage, 65);
        const edited = change.crisis;
        assert.ok(edited);
        assert.equal((await call({ action: 'awaken-now', ...scope(initial) })).status, 409);
        assert.equal((await call({ action: 'stand-down', reason: 'scheduled work', ...scope(edited), expectedRunId: 'wrong' })).status, 409);
        const current = (await call()).crisis;
        assert.deepEqual(current, edited);
        assert.equal(Object.hasOwn(current, 'appliedProofIds'), false);
        assert.equal(Object.hasOwn(current, 'contributors'), false);
        const active = (await call({ action: 'awaken-now', ...scope(edited) })).crisis;
        assert.ok(active);
        assert.equal(active.status, 'active');
        assert.equal((await call({ action: 'resolve', ...scope(active) })).status, 400);
        const done = (await call({ action: 'resolve', ...scope(active), reason: 'end drill' })).crisis;
        assert.ok(done);
        assert.equal(done.status, 'resolved');
        const restart = await call({ action: 'arm', ...scope(done) });
        if (level === 37) assert.equal(restart.status, 409);
        else {
            assert.equal(restart.status, 200);
            assert.equal(restart.crisis?.status, 'armed');
            assert.notEqual(restart.crisis?.runId, done.runId);
            assert.equal(restart.crisis?.targetPerVillage, 65);
        }
    });
}
