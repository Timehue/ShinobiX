/* Clan-war card duels are settled by api/clan/war/tilecards.ts. A participant
 * could still post a card result to /api/clan/war/report, and a tentative claim
 * auto-confirms after 15 minutes of silence (full-game audit 2026-11-29). */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'cw-report-tilecards-refused-secret-32!';

type Handler = (req: never, res: never) => Promise<unknown>;
const WAR = 'war-report-cards';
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
        pendingChallenges: [{ id: 'cw-cards', mode: 'tilecards', status: 'accepted', fromClan: 'Ash', fromPlayer: 'cardash', acceptedPlayer: 'cardrime' }],
    });
});

after(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    delete process.env.SESSION_SECRET;
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

describe('clan-war report refuses a client-reported card duel', () => {
    it('answers 409 and leaves the challenge unsettled', async () => {
        const out = { statusCode: 200, body: {} as Record<string, unknown> };
        const res = {
            setHeader: () => res,
            status: (code: number) => { out.statusCode = code; return res; },
            json: (b: Record<string, unknown>) => { out.body = b; return res; },
            end: () => res,
        };
        await report({
            method: 'POST', query: {}, body: { warId: WAR, challengeId: 'cw-cards', result: 'from-wins' },
            headers: { 'x-player-name': 'cardash', 'x-player-token': issuePlayerToken('cardash') ?? '' },
            socket: { remoteAddress: '127.0.0.1' },
        } as never, res as never);
        assert.equal(out.statusCode, 409, JSON.stringify(out.body));
        assert.match(String(out.body.error), /Card duels are settled by the server/);
        const war = await kv.get<{ pendingChallenges: Array<{ id: string; status: string; tentativeResult?: unknown }> }>(`clan-war:${WAR}`);
        const challenge = war?.pendingChallenges.find(c => c.id === 'cw-cards');
        assert.equal(challenge?.status, 'accepted');
        assert.equal(challenge?.tentativeResult, undefined);
    });
});
