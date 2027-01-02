import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-faction-test-secret';

/*
 * Coast factions: standing as the player has it, invitations at Proven, and
 * the pledge with its 7-day wait and its "between contests" rule
 * (docs/coast-of-exiles-plan.md, sections 5.2 and 5.3).
 */

type Json = Record<string, any>;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let faction: Handler;
let land: typeof import('./_land.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    faction = (await import('./faction.js')).default as unknown as Handler;
    land = await import('./_land.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

let names = 0;
async function seed(character: Json = {}, questLines: Json = { v: 1, active: {}, done: {} }) {
    const name = `faction-p${names += 1}`;
    await kv.set(`save:${name}`, { _saveVersion: 1, questLines, character: { name, level: 85, ryo: 0, ...character } });
    return name;
}
const done = (...ids: string[]) => ({ v: 1, active: {}, done: Object.fromEntries(ids.map((id, i) => [id, { at: i + 1, marks: 1 }])) });

async function call(name: string, body: Json) {
    const out = { status: 200, body: {} as Json };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    const token = await issueToken(name);
    await faction({ method: 'POST', body: { playerName: name, ...body }, query: {}, headers: { 'x-player-name': name, 'x-player-token': token },
        socket: { remoteAddress: `127.0.1.${names}` } }, res);
    return out;
}
const of = (view: Json, id: string) => view.factions.find((f: Json) => f.id === id);

test('standing is earned plus credited, and Proven brings the invitation', async () => {
    // Boatwright's Tools I-III credit 225 with the Sovereigns; 80 earned on top makes Proven.
    const name = await seed({ coastStanding: { sovereigns: 80 }, questStandings: ['tale-collar-cut'] }, done('boatwright-tools-1', 'boatwright-tools-2', 'boatwright-tools-3'));
    const { status, body } = await call(name, { action: 'state' });
    assert.equal(status, 200);
    const sovereigns = of(body.view, 'sovereigns');
    assert.equal(sovereigns.standing, 305);
    assert.equal(sovereigns.rankName, 'Proven');
    assert.equal(sovereigns.invited, true);
    assert.deepEqual(sovereigns.next, { name: 'Sworn', at: 700 });
    assert.deepEqual({ standing: of(body.view, 'wild').standing, invited: of(body.view, 'wild').invited }, { standing: 25, invited: false });
    assert.equal(body.view.pledge, null);
});

test('a pledge needs the invitation, and standing with every faction is kept when it changes', async () => {
    const name = await seed({ coastStanding: { sovereigns: 300, banner: 400, wild: 120 } });
    const refused = await call(name, { action: 'pledge', faction: 'wild' });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.errorCode, 'not-invited');
    assert.equal((await call(name, { action: 'pledge', faction: 'smugglers' })).body.errorCode, 'invalid-faction');

    const pledged = await call(name, { action: 'pledge', faction: 'sovereigns' });
    assert.equal(pledged.status, 200, JSON.stringify(pledged.body));
    assert.equal(pledged.body.changed, true);
    const committed = (await kv.get<Json>('save:' + name))!;
    assert.deepEqual(pledged.body.character, committed.character);
    assert.equal(pledged.body._saveVersion, committed._saveVersion);
    assert.equal(pledged.body.view.pledge.faction, 'sovereigns');
    const again = await call(name, { action: 'pledge', faction: 'sovereigns' });
    assert.deepEqual(again.body.character, committed.character);
    assert.equal(again.body._saveVersion, committed._saveVersion);
    assert.equal(again.body.changed, false, 'the same pledge again changes nothing');

    // Within the week a change is refused.
    const early = await call(name, { action: 'pledge', faction: 'banner' });
    assert.equal(early.status, 409);
    assert.equal(early.body.errorCode, 'repledge-wait');

    // A week later it may change, and nothing is lost.
    const save = (await kv.get<Json>(`save:${name}`))!;
    save.character.coastPledge = { faction: 'sovereigns', at: Date.now() - 7 * 86_400_000 - 1 };
    await kv.set(`save:${name}`, save);
    const moved = await call(name, { action: 'pledge', faction: 'banner' });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(moved.body.view.pledge.faction, 'banner');
    assert.deepEqual(['sovereigns', 'banner', 'wild'].map((id) => of(moved.body.view, id).standing), [300, 400, 120]);
});

test('no pledge changes while the clan has a coast contest posted or running', async () => {
    const sector = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120]
        .find((s) => land.isContestableCoastSector(s));
    assert.ok(sector, 'a contestable coast sector exists');
    const name = await seed({ clan: 'Tide Hall', coastStanding: { veil: 300 } });
    const now = Date.now();
    await kv.set(land.coastContestKey(sector!), { id: 'c1', sector, clan: 'Other', clanSlug: 'other', generation: 'g', declaredBy: 'x',
        declaredAt: now - 1000, opensAt: now + 3_600_000, closesAt: now + 50 * 3_600_000, target: 15, perPlayerCap: 5, roster: [], wins: {}, score: 0, proofs: [],
        defender: { clan: 'Tide Hall', clanSlug: (await import('../_utils.js')).clanBareSlug('Tide Hall'), generation: 'g2', landingEpoch: 1, roster: [] } });
    const blocked = await call(name, { action: 'pledge', faction: 'veil' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.errorCode, 'contest-running', 'the holder is in the contest too');

    await kv.del(land.coastContestKey(sector!));
    assert.equal((await call(name, { action: 'pledge', faction: 'veil' })).status, 200);
});
