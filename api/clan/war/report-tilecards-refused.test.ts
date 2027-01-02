/* Every accepted challenge mode resolves through its own battle service. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'cw-report-tilecards-refused-secret-32!';
process.env.ADMIN_PASSWORD = 'cw-report-fixture-local-only';

type Handler = (req: never, res: never) => Promise<unknown>;
const WAR = 'war-report-cards';
const modes = ['tilecards', 'pvp1v1', 'pvp2v2', 'pet1v1', 'pet2v2', 'unsupported', 'old-mode'] as const;
let report: Handler;
let kv: typeof import('../../_storage.js').kv;
let issuePlayerToken: (name: string) => string | null;

before(async () => {
    ({ kv } = await import('../../_storage.js'));
    ({ issuePlayerToken } = await import('../../_auth.js'));
    report = (await import('./report.js')).default as unknown as Handler;
    await kv.set('save:cardash', { _saveVersion: 1, character: { name: 'cardash', clan: 'Ash', level: 30 } });
    await kv.set(`clan-war:${WAR}`, {
        id: WAR, clans: ['Ash', 'Rime'], startedAt: Date.now(), endsAt: Date.now() + 86_400_000, scores: { Ash: 0, Rime: 0 },
        hp: { Ash: 1000, Rime: 1000 }, completedChallenges: [],
        pendingChallenges: modes.map(mode => ({
            id: 'cw-' + mode, mode, status: 'accepted', fromClan: 'Ash', fromPlayer: 'cardash', acceptedPlayer: 'cardrime',
            ...(mode === 'old-mode' ? { tentativeResult: 'from-wins', tentativeBy: 'cardash', tentativeAt: Date.now() - 3_600_000 } : {}),
        })),
    });
});

after(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

async function reportChallenge(mode: string, asAdmin = false) {
    const out = { statusCode: 200, body: {} as Record<string, unknown> };
    const res = {
        setHeader: () => res,
        status: (code: number) => { out.statusCode = code; return res; },
        json: (b: Record<string, unknown>) => { out.body = b; return res; },
        end: () => res,
    };
    await report({
        method: 'POST', query: {}, body: { warId: WAR, challengeId: 'cw-' + mode, result: 'from-wins' },
        headers: asAdmin ? { 'x-admin-password': process.env.ADMIN_PASSWORD } : { 'x-player-name': 'cardash', 'x-player-token': issuePlayerToken('cardash') ?? '' },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return out;
}

describe('clan-war report refuses player-submitted results', () => {
    for (const mode of modes) it(`does not settle a ${mode} challenge from player input`, async () => {
        const out = await reportChallenge(mode);
        assert.equal(out.statusCode, 409, JSON.stringify(out.body));
        const expected = mode === 'old-mode' || mode === 'unsupported' ? /Unsupported clan war challenge mode/
            : mode === 'tilecards' ? /Card duels are settled by the server/
            : mode.startsWith('pet') ? /Pet battles are settled by the server/ : /sealed battle session/;
        assert.match(String(out.body.error), expected);
        const war = await kv.get<{ pendingChallenges: Array<{ id: string; status: string; tentativeResult?: unknown }> }>(`clan-war:${WAR}`);
        const challenge = war?.pendingChallenges.find(c => c.id === 'cw-' + mode);
        assert.equal(challenge?.status, 'accepted');
        assert.equal(challenge?.tentativeResult, mode === 'old-mode' ? 'from-wins' : undefined);
    });
    it('retains administrator dispute resolution without applying a challenge twice', async () => {
        assert.equal((await reportChallenge('old-mode', true)).statusCode, 409);
        const result = await reportChallenge('pet1v1', true);
        assert.equal(result.statusCode, 200, JSON.stringify(result.body));
        assert.equal(result.body.tentative, false);
        assert.equal((result.body.challenge as { result: string }).result, 'from-wins');
        const before = await kv.get(`clan-war:${WAR}`);
        assert.equal((await reportChallenge('pet1v1', true)).statusCode, 404);
        assert.deepEqual(await kv.get(`clan-war:${WAR}`), before);
    });
});
