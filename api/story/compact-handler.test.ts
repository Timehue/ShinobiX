import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { compactCanInteract, compactFloor, compactWalkable, type CompactCampaign, type CompactRun, type CompactSite } from '../../shared/compact-case.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'compact-story-preview-test-secret';

test('a private versioned Compact case can extract once through real combat and state handlers', async () => {
    type Handler = (req: ApiRequest, res: ApiResponse) => Promise<unknown>;
    // Load the browser validator at test time without adding the client to the server build.
    const specifier = '../../shinobij.client/src/features/compact/compact-client.js';
    const { isCompactReply }: { isCompactReply(value: unknown, name: string, command: boolean): boolean } = await import(specifier);
    const { default: compactHandler, parseCompactCommand } = await import('./compact.js');
    const compact = compactHandler as unknown as Handler;
    const combat = (await import('../solo-pve/action.js')).default as unknown as Handler;
    const { kv } = await import('../_storage.js');
    const { issuePlayerToken } = await import('../_auth.js');
    const { writeSoloPveSession } = await import('../solo-pve/_store.js');
    const { sessionIsSpar } = await import('../missions/_ai-fight-outcome.js');
    const owner = 'compactauthor';
    const saved = { name: owner, village: 'Stormveil Village', level: 60, storyProgress: 4, specialty: 'Ninjutsu',
        hp: 3500, maxHp: 3500, chakra: 650, maxChakra: 650, stamina: 650, maxStamina: 650,
        stats: { strength: 1000, ninjutsuOffense: 1000, ninjutsuDefense: 1000, taijutsuOffense: 1000,
            taijutsuDefense: 1000, bukijutsuDefense: 1000, genjutsuDefense: 1000 }, jutsu: [],
        inventory: [], pets: [], equipment: {}, ryo: 600, unspentStats: 0, starterCardsClaimed: true, tileCards: [] };
    await kv.set(`save:${owner}`, { currentSector: 59, _saveVersion: 1, character: saved });
    type Body = { case: CompactCampaign; session: SoloPveSession | null; character: typeof saved; _saveVersion: number; applied?: boolean };
    async function send(handler: typeof compact, method: 'GET' | 'POST', data?: Record<string, unknown> | string, identity = owner) {
        const req = { method, query: { playerName: owner }, body: typeof data === 'string' ? data : { playerName: owner, ...data },
            headers: { 'x-player-token': issuePlayerToken(identity) }, socket: { remoteAddress: '198.51.100.94' } };
        let status = 200;
        let body: unknown;
        const res = { setHeader() { return this; }, status(code: number) { status = code; return this; },
            json(value: unknown) { body = value; return this; }, end() { return this; } };
        await handler(req as unknown as ApiRequest, res as unknown as ApiResponse);
        return { status, body: body as Body };
    }
    assert.notEqual((await send(compact, 'GET')).status, 404, 'on with no environment variable set');
    assert.equal((await send(compact, 'GET', undefined, 'someoneelse')).status, 401);
    for (const value of ['null', '[]', 'true', '{']) assert.equal((await send(compact, 'POST', value)).status, 400);
    for (const compactCase of [{ schema: 2, revision: 0, phase: 'entry', clues: {}, reserved: 'future decision' }, { schema: 1, revision: 0 }]) {
        const newer = { currentSector: 59, _saveVersion: 1, character: { ...saved, compactCase } };
        await kv.set(`save:${owner}`, newer);
        assert.equal((await send(compact, 'GET')).status, 409);
        assert.equal((await send(compact, 'POST', { revision: 0, command: { type: 'begin' } })).status, 409);
        assert.deepEqual(await kv.get(`save:${owner}`), newer);
    }
    await kv.set(`save:${owner}`, { currentSector: 59, _saveVersion: 1, character: saved });
    assert.equal(parseCompactCommand({ type: 'battle-ended', id: 'arbitrary', won: true }), null);
    const first = await send(compact, 'GET');
    assert.equal(first.status, 200);
    assert.ok(isCompactReply(first.body, owner, false));
    let state = first.body.case;
    async function change(command: Record<string, unknown>, revision = state.revision) {
        const reply = await send(compact, 'POST', { command, revision });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.ok(isCompactReply(reply.body, owner, true), 'The Logbook can confirm ' + command.type);
        state = reply.body.case;
        return reply.body;
    }
    async function moveToSector(sector: number) {
        const key = `save:${owner}`;
        const latest = await kv.get<Record<string, unknown>>(key);
        await kv.set(key, { ...latest, currentSector: sector });
    }
    let n = 0;
    async function verifiedFinisher(session: SoloPveSession) {
        // Place both actors adjacent with the foe at 1 HP. The original action
        // handler, not a fabricated browser result, owns the actual terminal write.
        session.player.pos = 1;
        session.enemy.pos = 2;
        session.enemy.hp = 1;
        session.enemy.shield = 0;
        session.environment.blockedTiles = [];
        session.activeSide = 'player';
        await writeSoloPveSession(session);
        const hit = await send(combat, 'POST', { sessionId: session.sessionId, expectedVersion: session.version,
            moveToken: `compact-test-finisher-${++n}`, type: 'basicAttack' });
        assert.equal(hit.status, 200, JSON.stringify(hit.body));
        assert.equal(hit.body.applied, true, JSON.stringify(hit.body));
        assert.equal(hit.body.session?.winner, 'player');
    }
    function routeTo(run: CompactRun, site: CompactSite): Array<[number, number]> {
        const width = compactFloor().width;
        const steps: Array<[number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const queue = [{ p: run.pos, steps: [] as Array<[number, number]> }];
        const seen = new Set([run.pos]);
        for (const tile of queue) {
            if (compactCanInteract({ ...run, pos: tile.p }, site)) return tile.steps;
            for (const [dx, dy] of steps) {
                const x = tile.p % width + dx, p = tile.p + dx + dy * width;
                if (x < 0 || x >= width || seen.has(p) || !compactWalkable({ ...run, pos: tile.p }, p)) continue;
                queue.push({ p, steps: [...tile.steps, [dx, dy]] });
                seen.add(p);
            }
        }
        throw new Error(`No path to ${site}`);
    }
    await change({ type: 'begin' });
    const rival = (await change({ type: 'start-fight', kind: 'rival' })).session!;
    assert.ok(sessionIsSpar(rival));
    assert.equal((await send(compact, 'GET')).body.session!.sessionId, rival.sessionId, 'reload uses the same stored session');
    assert.equal((await change({ type: 'start-fight', kind: 'rival' })).session!.sessionId, rival.sessionId, 'replay does not start a second session');
    assert.equal((await send(compact, 'POST', { command: { type: 'settle-fight', won: true }, revision: state.revision })).status, 409);
    await verifiedFinisher(rival);
    await change({ type: 'settle-fight' });
    const choiceRevision = state.revision;
    await change({ type: 'choose', disposition: 'turn' });
    const alreadyChosen = await change({ type: 'choose', disposition: 'release' }, choiceRevision);
    assert.equal(alreadyChosen.case.disposition, 'turn');
    assert.equal((await send(compact, 'POST', { command: { type: 'inspect', leadId: 'empty-tally' }, revision: state.revision })).status, 409);
    async function nextChapter() {
        await change({ type: 'continue-story' });
        await change({ type: 'read-chapter' });
    }
    await nextChapter();
    await change({ type: 'inspect', leadId: 'convoy-wheel-scar' });
    await change({ type: 'inspect', leadId: 'convoy-second-tally' });
    await nextChapter();
    await moveToSector(60);
    await change({ type: 'story-decision', choice: 'hear-out' });
    await nextChapter();
    assert.deepEqual(state.clues, { where: 'convoy-verified-wagon' });
    assert.deepEqual((await send(compact, 'GET')).body.case, state);
    await change({ type: 'inspect', leadId: 'carter-statement' });
    await moveToSector(58);
    await change({ type: 'inspect', leadId: 'watch-change' });
    await change({ type: 'breach', route: 'service' });
    for (const [dx, dy] of routeTo(state.operation!, 'commander')) await change({ type: 'step', dx, dy });
    const commander = (await change({ type: 'start-fight', kind: 'commander' })).session!;
    assert.equal(commander.encounter.id, 'kat');
    assert.ok(sessionIsSpar(commander));
    await verifiedFinisher(commander);
    await change({ type: 'settle-fight' });
    assert.equal(state.phase, 'compound');
    assert.equal(state.operation?.defeated, true);
    for (const [dx, dy] of routeTo(state.operation!, 'exit')) await change({ type: 'step', dx, dy });
    const beforeExtract = state.revision;
    const extraction = await change({ type: 'extract' });
    assert.equal(extraction.case.phase, 'decision');
    const replay = await change({ type: 'extract' }, beforeExtract);
    assert.deepEqual(replay.case.extracted, extraction.case.extracted);
    assert.equal(replay._saveVersion, extraction._saveVersion);
    await change({ type: 'story-decision', choice: 'cover' });
    assert.equal(state.phase, 'chapter-end');
    assert.equal(state.story?.chapter, 50);
    assert.equal((await send(compact, 'POST', { command: { type: 'continue-story' }, revision: state.revision })).status, 409);
    for (const key of ['ryo', 'hp', 'chakra', 'stamina', 'storyProgress', 'inventory', 'unspentStats'] as const) {
        assert.deepEqual(extraction.character[key], saved[key], key);
    }
});
