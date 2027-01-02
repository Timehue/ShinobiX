import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'bracket-local-test-session-identity';
process.env.ADMIN_PASSWORD = 'bracket-local-test-manager';

let kv: typeof import('./_storage.js').kv;
let handler: (req: never, res: never) => Promise<unknown>;
let issuePlayerToken: typeof import('./_auth.js').issuePlayerToken;

const key = 'game:arena:tournament';
const circuit = 'game:dojo-circuit:enabled';
const bracket = { id: 'fall-cup', name: 'Fall Cup', participants: ['Ash Wind', 'Brook', 'Leaf'], advancedPlayers: ['Ash Wind', 'Brook'] };
const admin = { 'x-admin-password': process.env.ADMIN_PASSWORD };
type Row = Record<string, unknown>;

before(async () => {
    ({ kv } = await import('./_storage.js'));
    ({ issuePlayerToken } = await import('./_auth.js'));
    handler = (await import('./game-state.js')).default as unknown as typeof handler;
});

beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    await kv.set(circuit, true);
    for (const name of bracket.participants) {
        await kv.set('save:' + name.toLowerCase().replace(' ', ''), {
            _saveVersion: 4, _saveAt: Date.now(), _regenAt: Date.now(),
            character: { name, level: 44, totalTournamentsCompleted: 3, pets: [], inventory: [] },
        });
    }
    await kv.set(key, bracket);
});

async function post(body: Row, headers: Row = admin) {
    const out = { status: 200, body: {} as Row };
    const res = {
        setHeader() { return res; }, status(status: number) { out.status = status; return res; },
        json(value: Row) { out.body = value; return res; }, end() { return res; },
    };
    await handler({ method: 'POST', query: {}, headers, body, socket: { remoteAddress: '127.0.0.98' } } as never, res as never);
    return out;
}

const declare = (winnerName: string) => ({ kind: 'arenaTournamentWinner', tournamentId: bracket.id, winnerName });
const update = (tournament: unknown) => ({ kind: 'arenaTournament', tournament });
const wins = async (name: string) => (await kv.get<{ character: Row }>('save:' + name))?.character.totalTournamentsCompleted;

test('only a full admin can edit a bracket or confirm an advanced player while the Circuit is enabled', async () => {
    const player = { 'x-player-token': issuePlayerToken('ashwind') };
    for (const command of [declare('Ash Wind'), update(null)]) {
        assert.equal((await post(command, player)).status, 403);
    }
    assert.equal((await post(update(undefined))).status, 400);
    assert.equal((await post(update({ ...bracket, winnerName: 'Brook' }))).status, 400);
    assert.equal((await post(declare('Birch'))).status, 400);
    assert.equal((await post(declare('Leaf'))).status, 409);
    await kv.set(circuit, false);
    assert.equal((await post(declare('Ash Wind'))).status, 409);
    assert.equal((await post(update(bracket))).status, 409);
    assert.deepEqual(await kv.get(key), bracket);
    assert.equal(await wins('ashwind'), 3);
});

test('the champion, save and achievements finish together and an older edit cannot erase the result', async () => {
    const command = declare('ashwind');
    const first = await post(command);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal((first.body.tournament as Row).winnerName, 'Ash Wind');
    assert.equal(first.body._saveVersion, 5);
    const result = await kv.get(key);
    assert.deepEqual(first.body.tournament, result);
    const retry = await post(command);
    assert.equal(retry.body.replayed, true);
    assert.equal(retry.body._saveVersion, 5);
    assert.equal((await post(declare('Brook'))).status, 409);
    assert.equal((await post(update(bracket))).status, 409);
    assert.deepEqual(await kv.get(key), result);
    assert.equal(await wins('ashwind'), 4);
    assert.equal(await wins('brook'), 3);
    assert.equal((await post(update(null))).status, 200);
    assert.equal((await post(update({ ...bracket, id: 'spring-cup' }))).status, 200);
    assert.equal((await post(command)).status, 409);
});

test('losing a bracket comparison cannot leave a win behind', async () => {
    const original = kv.compareSetMany!;
    let together = false;
    kv.compareSetMany = async ops => {
        together = ops.some(op => op.key === 'save:ashwind') && ops.some(op => op.key === key && op.op === 'cas');
        return false;
    };
    try {
        assert.ok((await post(declare('Ash Wind'))).status >= 400);
    } finally { kv.compareSetMany = original; }
    assert.ok(together);
    assert.deepEqual(await kv.get(key), bracket);
    assert.equal(await wins('ashwind'), 3);
    assert.equal((await post(declare('Brook'))).status, 200);
    assert.equal(await wins('brook'), 4);
});

test('a single-row store releases only its own reservation after a known failed save', async () => {
    const original = kv.compareSet, many = kv.compareSetMany;
    kv.compareSetMany = undefined;
    kv.compareSet = async (row, expected, value, options) => row === 'save:ashwind'
        ? false : original.call(kv, row, expected, value, options);
    try {
        assert.ok((await post(declare('Ash Wind'))).status >= 400);
        assert.deepEqual(await kv.get(key), bracket);
        assert.equal(await wins('ashwind'), 3);
        assert.equal((await post(declare('Brook'))).status, 200);
        assert.equal((await post(declare('Brook'))).body.replayed, true);
        assert.equal(await wins('brook'), 4);
    } finally {
        kv.compareSet = original;
        kv.compareSetMany = many;
    }
});
