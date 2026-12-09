import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-faction-jobs-test-secret';

/*
 * Daily coast faction jobs (docs/coast-of-exiles-plan.md, section 6): every
 * broker posts three a day, a player takes up to 6, only activity after a job
 * is taken counts, each event counts once, and a claim pays Tide Coins and
 * standing with the posting faction exactly once.
 */

type Json = Record<string, any>;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let faction: Handler;
let jobs: typeof import('./_faction-jobs.js');
let board: typeof import('../../shared/coast-faction-jobs.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    faction = (await import('./faction.js')).default as unknown as Handler;
    jobs = await import('./_faction-jobs.js');
    board = await import('../../shared/coast-faction-jobs.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

let names = 0;
async function seed(character: Json = {}) {
    const name = `jobs-p${names += 1}`;
    await kv.set(`save:${name}`, { _saveVersion: 1, questLines: { v: 1, active: {}, done: {} }, character: { name, level: 85, ryo: 0, ...character } });
    return name;
}
async function call(name: string, body: Json) {
    const out = { status: 200, body: {} as Json };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    const token = await issueToken(name);
    await faction({ method: 'POST', body: { playerName: name, ...body }, query: {}, headers: { 'x-player-name': name, 'x-player-token': token },
        socket: { remoteAddress: `127.0.2.${names}` } }, res);
    return out;
}
const character = async (name: string) => (await kv.get<Json>(`save:${name}`))!.character;

test('each broker posts three jobs a day, the same for everyone, and the board changes by day', () => {
    const day = board.coastJobDay(Date.UTC(2026, 11, 7, 9));
    const posted = board.coastJobBoard(day);
    assert.equal(posted.length, 15);
    for (const id of ['banner', 'sovereigns', 'wild', 'nameless', 'veil']) {
        const mine = posted.filter((job) => job.faction === id);
        assert.equal(mine.length, 3);
        assert.equal(new Set(mine.map((job) => job.kind)).size, 3);
    }
    assert.deepEqual(board.coastJobBoard(day), posted);
    const week = Array.from({ length: 7 }, (_, i) => JSON.stringify(board.coastJobBoard(board.coastJobDay(Date.UTC(2026, 11, 7 + i)))));
    assert.ok(new Set(week).size > 1, 'the posted jobs rotate from day to day');
    assert.equal(board.coastJobResetAt(Date.UTC(2026, 11, 7, 23, 59)), Date.UTC(2026, 11, 8));
});

test('a job counts only what is done after it is taken, each event once, and pays once', async () => {
    const name = await seed({ tideCoins: 10, coastStanding: { wild: 90 } });
    const listed = await call(name, { action: 'jobs' });
    assert.equal(listed.status, 200);
    const counted = listed.body.jobs.board.filter((entry: Json) => entry.kind !== 'deliver');
    const job = counted.find((entry: Json) => entry.faction === 'wild' && entry.kind !== 'patrol') ?? counted.find((entry: Json) => entry.faction === 'wild')
        ?? counted.find((entry: Json) => entry.kind !== 'patrol') ?? counted[0];
    assert.equal(job.status, 'open');

    // Before the job is taken, the activity does not count toward it.
    await jobs.noteCoastJobActivity(name, job.kind, 'early-event');
    const taken = await call(name, { action: 'take-job', job: job.id });
    assert.equal(taken.status, 200);
    assert.equal(taken.body.jobs.board.find((entry: Json) => entry.id === job.id).progress, 0);
    assert.equal((await call(name, { action: 'claim-job', job: job.id })).body.errorCode, 'not-done');

    for (let i = 0; i < job.need; i++) {
        await jobs.noteCoastJobActivity(name, job.kind, `event-${i}`);
        await jobs.noteCoastJobActivity(name, job.kind, `event-${i}`); // a replayed event adds nothing
    }
    const other = (['explore', 'gather', 'patrol', 'garrison'] as const).find((kind) => kind !== job.kind)!;
    await jobs.noteCoastJobActivity(name, other, 'other-kind');
    const ready = await call(name, { action: 'jobs' });
    const row = ready.body.jobs.board.find((entry: Json) => entry.id === job.id);
    assert.deepEqual({ status: row.status, progress: row.progress }, { status: 'ready', progress: job.need });

    const claimed = await call(name, { action: 'claim-job', job: job.id });
    assert.equal(claimed.status, 200);
    assert.deepEqual(claimed.body.paid, { tideCoins: board.COAST_JOB_TIDE_COINS, standing: board.COAST_JOB_STANDING, faction: job.faction });
    const after = await character(name);
    assert.equal(after.tideCoins, 10 + board.COAST_JOB_TIDE_COINS);
    assert.equal(after.coastStanding[job.faction], (job.faction === 'wild' ? 90 : 0) + board.COAST_JOB_STANDING);

    const again = await call(name, { action: 'claim-job', job: job.id });
    assert.equal(again.body.errorCode, 'claimed');
    assert.equal((await character(name)).tideCoins, 10 + board.COAST_JOB_TIDE_COINS);
    if (job.faction === 'wild') assert.equal((await call(name, { action: 'state' })).body.view.factions.find((f: Json) => f.id === 'wild').rankName, 'Trusted');
});

test('a player takes at most 6 jobs a day, and a new day brings a fresh board', async () => {
    const name = await seed();
    const today = Date.UTC(2026, 11, 7, 12);
    const posted = board.coastJobBoard(board.coastJobDay(today));
    for (const job of posted.slice(0, 6)) assert.equal((await jobs.takeCoastJob(name, job.id, today)).ok, true);
    const seventh = await jobs.takeCoastJob(name, posted[6].id, today);
    assert.equal(seventh.ok, false);
    assert.equal(!seventh.ok && seventh.code, 'daily-limit');
    // Taking the same job twice is not a second job.
    assert.equal((await jobs.takeCoastJob(name, posted[0].id, today)).ok, true);
    assert.equal((await jobs.readCoastJobs(name, today)).taken, 6);

    const tomorrow = today + 24 * 60 * 60 * 1000;
    assert.equal((await jobs.readCoastJobs(name, tomorrow)).taken, 0);
    const fresh = board.coastJobBoard(board.coastJobDay(tomorrow))[0];
    assert.equal((await jobs.takeCoastJob(name, fresh.id, tomorrow)).ok, true);
    // Yesterday's job is not posted today.
    const stale = posted.find((job) => !board.coastJobBoard(board.coastJobDay(tomorrow)).some((next) => next.id === job.id));
    if (stale) assert.equal((await jobs.takeCoastJob(name, stale.id, tomorrow)).ok, false);
});

test('faction jobs open at the coast level', async () => {
    const name = await seed({ level: 60 });
    const job = board.coastJobBoard(board.coastJobDay(Date.now()))[0];
    const refused = await call(name, { action: 'take-job', job: job.id });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.errorCode, 'level');
});

test('every kind is posted across a month, and a delivery job hands its materials in as it pays', async () => {
    const kinds = new Set<string>();
    for (let i = 0; i < 30; i++) for (const job of board.coastJobBoard(board.coastJobDay(Date.UTC(2026, 11, 1 + i)))) kinds.add(job.kind);
    assert.deepEqual([...kinds].sort(), ['deliver', 'explore', 'garrison', 'gather', 'patrol']);

    let at = Date.UTC(2026, 11, 1, 12);
    let posting = board.coastJobBoard(board.coastJobDay(at)).find((job) => job.kind === 'deliver');
    while (!posting) { at += 24 * 60 * 60 * 1000; posting = board.coastJobBoard(board.coastJobDay(at)).find((job) => job.kind === 'deliver'); }
    const item = board.COAST_JOB_DELIVERY[posting.faction];
    assert.equal(posting.itemId, item);
    const name = await seed({ tideCoins: 0, inventory: Array.from({ length: posting.need - 1 }, () => item) });
    assert.equal((await jobs.takeCoastJob(name, posting.id, at)).ok, true);
    const view = await jobs.readCoastJobs(name, at);
    assert.equal(view.board.find((job) => job.id === posting!.id)!.status, 'ready', 'a delivery is ready once taken');

    const short = await jobs.claimCoastJob(name, posting.id, at);
    assert.equal(!short.ok && short.code, 'missing-materials');
    assert.equal((await character(name)).tideCoins, 0, 'nothing paid without the materials');

    await kv.set(`save:${name}`, { ...(await kv.get<Json>(`save:${name}`)), character: { ...(await character(name)), inventory: Array.from({ length: posting.need + 2 }, () => item) } });
    const paid = await jobs.claimCoastJob(name, posting.id, at);
    assert.equal(paid.ok, true);
    const after = await character(name);
    assert.equal(after.tideCoins, board.COAST_JOB_TIDE_COINS);
    assert.equal((after.inventory as string[]).filter((id) => id === item).length, 2, 'exactly the job\'s count was handed in');
    const again = await jobs.claimCoastJob(name, posting.id, at);
    assert.equal(!again.ok && again.code, 'claimed');
    assert.equal((after.inventory as string[]).filter((id) => id === item).length, 2);
});
