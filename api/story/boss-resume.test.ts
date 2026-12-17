import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { STORY_LEVELS } from './_settle.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'story-boss-resume-test-secret-32b';

// A story fight lives only in the open tab, so a refresh used to send the
// player back through boss-start, which abandoned the fight still open on the
// server as a walk-away loss and sealed the boss again. boss-start now hands
// that fight back (./_resume-boss.ts).
test('a refreshed tab gets its open story boss fight back; a lost one is sealed afresh', async () => {
    const fixtureLateModule = '../../scripts/story-late-balance-audit.js';
    const { lateStorySave } = await import(fixtureLateModule);
    const { kv } = await import('../_storage.js');
    const { issuePlayerToken } = await import('../_auth.js');
    const { readSoloPveSession, writeSoloPveSession } = await import('../solo-pve/_store.js');
    type Handler = (req: never, res: never) => Promise<unknown>;
    const start = (await import('./boss-start.js')).default as unknown as Handler;
    const action = (await import('../solo-pve/action.js')).default as unknown as Handler;
    async function call(handler: Handler, name: string, body: Record<string, unknown> = {}) {
        const out = { status: 200, body: {} as Record<string, unknown> };
        const res = { setHeader() { return this; }, status(code: number) { out.status = code; return this; },
            json(value: Record<string, unknown>) { out.body = value; return this; }, end() { return this; } };
        await handler({ method: 'POST', body: { playerName: name, ...body },
            headers: { 'x-player-token': issuePlayerToken(name) }, socket: { remoteAddress: '198.51.100.94' } } as never, res as never);
        return out;
    }
    const name = 'resumestoryfixture';
    const save = lateStorySave(75, 'Ninjutsu', false);
    Object.assign(save.character, { name, village: 'Ashen Leaf Village', storyProgress: STORY_LEVELS.indexOf(75), ryo: 100 });
    save.currentSector = 0;
    await kv.set(`save:${name}`, { ...save, _saveVersion: 1 });

    const first = await call(start, name);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const runId = String(first.body.runId);

    const refreshed = await call(start, name);
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.equal(refreshed.body.runId, runId, 'the same fight comes back');
    assert.equal(refreshed.body.resumed, true);
    assert.equal((await readSoloPveSession(runId))?.status, 'active', 'it was not abandoned');

    // A win whose settle never landed comes back too, so the fight screen
    // settles it on open instead of the player beating the boss twice.
    const live = await readSoloPveSession(runId) as SoloPveSession;
    await writeSoloPveSession({ ...live, status: 'done', winner: 'player', outcome: 'win' });
    const unpaid = await call(start, name);
    assert.equal(unpaid.body.runId, runId, 'an unpaid win is handed back for settlement');

    // A loss is not resumable: the next start seals a fresh fight.
    await writeSoloPveSession(live);
    const lost = await call(action, name, { sessionId: runId, expectedVersion: live.version, moveToken: 'resume-loss', type: 'abandon' });
    assert.equal(lost.status, 200, JSON.stringify(lost.body));
    const again = await call(start, name);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.notEqual(again.body.runId, runId, 'a lost fight is not resumed');
    assert.equal(again.body.resumed, undefined);
});
