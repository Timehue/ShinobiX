import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-hill-test';

let kv: typeof import('../_storage.js').kv;
let hill: typeof import('./_hill.js');
let rules: typeof import('../../shared/coast-hill.js');
let clanRecordKey: typeof import('../_utils.js').clanRecordKey;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    hill = await import('./_hill.js');
    rules = await import('../../shared/coast-hill.js');
    ({ clanRecordKey } = await import('../_utils.js'));
});

const MIN = 60_000;

async function clan(name: string, founder: string, members: string[]) {
    await kv.set(clanRecordKey(name), { name, founderName: founder, members: members.map((member) => ({ name: member })), level: 10 });
    for (const member of members) {
        await kv.set(`save:${member}`, { _saveVersion: 1, character: { name: member, displayName: member, level: 85, clan: name, inventory: [], itemStacks: [] } });
    }
}

type Spot = Record<string, number>;
/** A presence feed from a fixed map of player -> tile, all in sector 110. */
const at = (spots: Spot): import('./_hill.js').HillPresence => () => Object.entries(spots).map(([slug, tile]) => ({ slug, tile }));

/** Tick from `from` to `to` in 2 s steps with the same presence. */
async function play(id: string, from: number, to: number, spots: Spot) {
    let row = null;
    for (let t = from; t <= to; t += 2_000) row = await hill.tickCoastHill(id, t, at(spots));
    return row!;
}

test('a challenge is answered, starts ten minutes later and is scored from where the named players stand', async () => {
    await clan('Saltjaw', 'sj1', ['sj1', 'sj2', 'sj3', 'sj4', 'sj5']);
    await clan('Reedcut', 'rc1', ['rc1', 'rc2', 'rc3', 'rc4']);
    const t0 = 1_000_000_000_000;

    assert.equal((await hill.challengeCoastHill('sj2', { clan: 'Reedcut', roster: ['sj1', 'sj2', 'sj3', 'sj4'] }, t0) as { code?: string }).code, 'not-leader');
    assert.equal((await hill.challengeCoastHill('sj1', { clan: 'Reedcut', roster: ['sj1', 'sj2', 'sj3'] }, t0) as { code?: string }).code, 'bad-roster');
    assert.equal((await hill.challengeCoastHill('sj1', { clan: 'Reedcut', roster: ['sj1', 'sj2', 'sj3', 'rc1'] }, t0) as { code?: string }).code, 'not-member');
    assert.equal((await hill.challengeCoastHill('sj1', { clan: 'Saltjaw', roster: ['sj1', 'sj2', 'sj3', 'sj4'] }, t0) as { code?: string }).code, 'same-clan');

    const sent = await hill.challengeCoastHill('sj1', { clan: 'Reedcut', roster: ['sj1', 'sj2', 'sj3', 'sj4'] }, t0);
    assert.equal(sent.ok, true);
    const id = (sent as { match: { id: string } }).match.id;
    assert.equal((await hill.challengeCoastHill('sj1', { clan: 'Reedcut', roster: ['sj1', 'sj2', 'sj3', 'sj5'] }, t0) as { code?: string }).code, 'busy');
    assert.equal((await hill.answerCoastHill('sj1', { id, accept: true, roster: ['sj1', 'sj2', 'sj3', 'sj4'] }, t0) as { code?: string }).code, 'no-challenge', 'only the challenged clan answers');

    const accepted = await hill.answerCoastHill('rc1', { id, accept: true, roster: ['rc1', 'rc2', 'rc3', 'rc4'] }, t0 + MIN);
    assert.equal(accepted.ok, true);
    const start = t0 + MIN + rules.HILL_NOTICE_MS;

    // Before the start, nothing scores, wherever anyone stands.
    let row = await hill.tickCoastHill(id, start - 2_000, at({ sj1: 27 }));
    assert.equal(row!.status, 'scheduled');

    // Saltjaw stand alone on West Cairn for a minute: capture after 5 s, then a point every 5 s.
    row = await play(id, start, start + MIN, { sj1: 27, sj2: 26 + 13, rc1: 100 });
    assert.equal(row.status, 'live');
    assert.equal(row.score.holder, 'challenger');
    assert.equal(row.score.points.challenger, 11);
    assert.equal(row.score.points.defender, 0);

    // Reedcut contest it: the score holds still.
    row = await play(id, start + MIN + 2_000, start + 2 * MIN, { sj1: 27, rc1: 27 });
    assert.equal(row.score.points.challenger, 11);

    // A player not named does not count.
    row = await play(id, start + 2 * MIN + 2_000, start + 2 * MIN + 30_000, { sj5: 27, rc1: 27 });
    assert.equal(row.score.points.challenger, 11, 'sj5 is not named, so Reedcut stood alone');
    assert.equal(row.score.holder, 'defender');

    // On Splitstone Crest (minutes 3 to 6) Reedcut hold alone to the bell of that window, then Tideward Rise.
    row = await play(id, start + 3 * MIN, start + 6 * MIN - 2_000, { rc1: 44, rc2: 45 });
    assert.equal(row.score.hill, 1);
    assert.ok(row.score.points.defender > 30, `defender ${row.score.points.defender}`);
    row = await play(id, start + 6 * MIN, start + 9 * MIN + 2_000, { rc3: 115 });
    assert.equal(row.status, 'done');
    assert.equal(row.winner, 'defender');
    assert.equal(row.score.points.defender, rules.HILL_WIN_POINTS);

    // The deposit: a named winner, standing at the ledge, once.
    const ledge = { sector: rules.HILL_SECTOR, tile: rules.HILL_DEPOSIT_TILE };
    assert.equal((await hill.harvestCoastHillDeposit('sj1', id, row.endedAt! + 1, ledge) as { code?: string }).code, 'no-harvest', 'the losers have none');
    assert.equal((await hill.harvestCoastHillDeposit('rc1', id, row.endedAt! + 1, { sector: 110, tile: 100 }) as { code?: string }).code, 'not-at-deposit');
    const took = await hill.harvestCoastHillDeposit('rc1', id, row.endedAt! + 1, ledge);
    assert.equal(took.ok, true, JSON.stringify(took));
    assert.equal((took as { replayed: boolean }).replayed, false);
    const again = await hill.harvestCoastHillDeposit('rc1', id, row.endedAt! + 2, ledge);
    assert.equal((again as { replayed: boolean }).replayed, true, 'a second harvest is the first one again');
    const save = await kv.get<{ character: { tideCoins?: number } }>('save:rc1');
    for (const { itemId } of rules.HILL_DEPOSIT_ITEMS) assert.ok(JSON.stringify(save).includes(itemId), itemId);
    assert.equal(save!.character.tideCoins, rules.HILL_DEPOSIT_TIDE_COINS, 'paid once, however often it is asked');
    // A second match the same day pays nothing more: the ledge pays a player once a day.
    const row2 = { ...(await kv.get<Record<string, unknown>>(hill.coastHillKey(id)))!, id: `${id}-b`, harvested: [] };
    await kv.set(hill.coastHillKey(`${id}-b`), row2);
    assert.equal((await hill.harvestCoastHillDeposit('rc1', `${id}-b`, row.endedAt! + 2, ledge) as { code?: string }).code, 'daily-paid');
    // The save keeps only so many receipts. Once this one rolls off, the match row still refuses a second harvest.
    const stored = await kv.get<{ _saveVersion: number; character: Record<string, unknown> }>('save:rc1');
    await kv.set('save:rc1', { ...stored!, character: { ...stored!.character, serverSettlementReceipts: [] } });
    assert.equal((await hill.harvestCoastHillDeposit('rc1', id, row.endedAt! + 3, ledge) as { code?: string }).code, 'already-harvested');
    assert.equal((await hill.harvestCoastHillDeposit('rc2', id, row.endedAt! + rules.HILL_DEPOSIT_WINDOW_MS + 1, ledge) as { code?: string }).code, 'lapsed');

    const view = await hill.coastHillView('rc1', row.endedAt! + 5);
    assert.equal(view.matches[0]!.harvest, 'taken');
    assert.equal(view.matches[0]!.winner, 'defender');
});

test('an unanswered challenge lapses, and a withdrawn or declined one frees both clans', async () => {
    await clan('Gullrest', 'gr1', ['gr1', 'gr2', 'gr3', 'gr4']);
    await clan('Pitchmark', 'pm1', ['pm1', 'pm2', 'pm3', 'pm4']);
    const t0 = 2_000_000_000_000;
    const roster = ['gr1', 'gr2', 'gr3', 'gr4'];
    const first = await hill.challengeCoastHill('gr1', { clan: 'Pitchmark', roster }, t0) as { match: { id: string } };
    const lapsed = await hill.tickCoastHill(first.match.id, t0 + rules.HILL_CHALLENGE_MS, at({}));
    assert.equal(lapsed!.status, 'expired');
    assert.equal((await hill.answerCoastHill('pm1', { id: first.match.id, accept: true, roster: ['pm1', 'pm2', 'pm3', 'pm4'] }, t0 + rules.HILL_CHALLENGE_MS) as { code?: string }).code, 'closed');

    const second = await hill.challengeCoastHill('gr1', { clan: 'Pitchmark', roster }, t0 + rules.HILL_CHALLENGE_MS + 1) as { match: { id: string } };
    assert.equal((await hill.cancelCoastHill('gr1', second.match.id)).ok, true);
    const third = await hill.challengeCoastHill('gr1', { clan: 'Pitchmark', roster }, t0 + rules.HILL_CHALLENGE_MS + 2) as { match: { id: string } };
    assert.equal((await hill.answerCoastHill('pm1', { id: third.match.id, accept: false }, t0 + rules.HILL_CHALLENGE_MS + 3)).ok, true);
    const fourth = await hill.challengeCoastHill('pm1', { clan: 'Gullrest', roster: ['pm1', 'pm2', 'pm3', 'pm4'] }, t0 + rules.HILL_CHALLENGE_MS + 4);
    assert.equal(fourth.ok, true);
});

test('a match nobody scored in opens no deposit, so empty matches cannot be farmed', async () => {
    await clan('Brineholt', 'bh1', ['bh1', 'bh2', 'bh3', 'bh4']);
    await clan('Kelpwatch', 'kw1', ['kw1', 'kw2', 'kw3', 'kw4']);
    const t0 = 3_000_000_000_000;
    const sent = await hill.challengeCoastHill('bh1', { clan: 'Kelpwatch', roster: ['bh1', 'bh2', 'bh3', 'bh4'] }, t0) as { match: { id: string } };
    await hill.answerCoastHill('kw1', { id: sent.match.id, accept: true, roster: ['kw1', 'kw2', 'kw3', 'kw4'] }, t0);
    const start = t0 + rules.HILL_NOTICE_MS;
    const row = await play(sent.match.id, start, start + rules.HILL_MATCH_MS + 2_000, {});
    assert.equal(row.status, 'done');
    assert.equal(row.winner, 'draw');
    const ledge = { sector: rules.HILL_SECTOR, tile: rules.HILL_DEPOSIT_TILE };
    assert.equal((await hill.harvestCoastHillDeposit('bh2', sent.match.id, row.endedAt! + 1, ledge) as { code?: string }).code, 'no-harvest');
    assert.equal((await hill.harvestCoastHillDeposit('kw3', sent.match.id, row.endedAt! + 1, ledge) as { code?: string }).code, 'no-harvest');
    assert.equal((await hill.coastHillView('bh2', row.endedAt! + 1)).matches[0]!.harvest, null);
});

test('a level match with a score is a draw, and the deposit is open to both clans', async () => {
    await clan('Foamreach', 'fr1', ['fr1', 'fr2', 'fr3', 'fr4']);
    await clan('Shoalgate', 'sg1', ['sg1', 'sg2', 'sg3', 'sg4']);
    const t0 = 3_500_000_000_000;
    const sent = await hill.challengeCoastHill('fr1', { clan: 'Shoalgate', roster: ['fr1', 'fr2', 'fr3', 'fr4'] }, t0) as { match: { id: string } };
    await hill.answerCoastHill('sg1', { id: sent.match.id, accept: true, roster: ['sg1', 'sg2', 'sg3', 'sg4'] }, t0);
    const start = t0 + rules.HILL_NOTICE_MS;
    let row = await hill.tickCoastHill(sent.match.id, start, at({}));
    assert.equal(row!.status, 'live');
    // Both sides have scored the same: the rest of the match is empty.
    await kv.set(hill.coastHillKey(sent.match.id), { ...row, score: { ...row!.score, points: { challenger: 7, defender: 7 } } });
    row = await play(sent.match.id, start + 2_000, start + rules.HILL_MATCH_MS + 2_000, {});
    assert.equal(row!.winner, 'draw');
    const ledge = { sector: rules.HILL_SECTOR, tile: rules.HILL_DEPOSIT_TILE };
    assert.equal((await hill.harvestCoastHillDeposit('fr2', sent.match.id, row!.endedAt! + 1, ledge)).ok, true);
    assert.equal((await hill.harvestCoastHillDeposit('sg3', sent.match.id, row!.endedAt! + 1, ledge)).ok, true);
});

const party = (stem: string) => [1, 2, 3, 4].map(i => stem + i);

test('two invitations for the same clan cannot both reserve it', async () => {
    const now = 3_600_000_000_000;
    await clan('Ternstone', 'ts1', party('ts'));
    await clan('Galecrest', 'gc1', party('gc'));
    await clan('Plume Isle', 'pi1', party('pi'));
    const results = await Promise.all(['ts', 'gc'].map(stem =>
        hill.challengeCoastHill(stem + '1', { clan: 'Plume Isle', roster: party(stem) }, now)));
    assert.equal(results.filter(r => r.ok).length, 1);
    assert.ok(results.some(r => !r.ok && r.code === 'target-busy'));
    assert.equal((await hill.coastHillView('pi1', now)).matches.length, 1);
    const retry = await hill.challengeCoastHill('pi1', { clan: 'Galecrest', roster: party('pi') },
        now + rules.HILL_CHALLENGE_MS + 1);
    assert.ok(retry.ok, 'an expired challenge cannot require a separate poll to free the clan');
});

test('a broken hill does not stop another match advancing on the same scheduled tick', async () => {
    const now = 3_700_000_000_000;
    const pending = [];
    for (const [a, b] of [['ka', 'kb'], ['kc', 'kd']] as const) {
        await clan('Village ' + a, a + '1', party(a));
        await clan('Village ' + b, b + '1', party(b));
        const sent = await hill.challengeCoastHill(a + '1', { clan: 'Village ' + b, roster: party(a) }, now);
        assert.ok(sent.ok);
        pending.push(sent.match.id);
        const accept = await hill.answerCoastHill(b + '1', { id: sent.match.id, accept: true, roster: party(b) }, now);
        assert.ok(accept.ok);
    }
    const tick = now + rules.HILL_NOTICE_MS + 2_000;
    await hill.tickCoastHills(tick, rosters => {
        if (rosters.challenger.includes('ka1')) throw new Error('presence unavailable for one match');
        return [];
    });
    const advanced = await kv.get<import('./_hill.js').CoastHillMatch>(hill.coastHillKey(pending[1]!));
    assert.equal(advanced?.status, 'live');
    assert.equal(advanced?.lastTickAt, tick);
    await hill.tickCoastHills(tick + 1_000, at({}));
    assert.equal((await kv.get<{ status: string }>(hill.coastHillKey(pending[0]!)))?.status, 'live');
});

test('the harvest receipt survives a lost day marker and a retry across midnight', async () => {
    const midnight = Date.UTC(2091, 1, 11);
    const now = midnight - 2 * MIN;
    const place = { sector: rules.HILL_SECTOR, tile: rules.HILL_DEPOSIT_TILE };
    await clan('Bright Marsh', 'bm1', party('bm'));
    await clan('Mist Pass', 'mp1', party('mp'));
    const sent = await hill.challengeCoastHill('bm1', { clan: 'Mist Pass', roster: party('bm') }, now - rules.HILL_MATCH_MS);
    assert.ok(sent.ok);
    const match = { ...sent.match, status: 'done' as const, winner: 'challenger' as const,
        score: { ...sent.match.score, points: { challenger: 4, defender: 0 } }, endedAt: now };
    const secondId = match.id + '-later';
    await kv.set(hill.coastHillKey(match.id), match);
    await kv.set(hill.coastHillKey(secondId), { ...match, id: secondId });
    const key = 'coast:hill:clan:' + match.challenger.clanSlug;
    await kv.set(key, [match.id, secondId]);
    for (const slug of ['bm1', 'bm2']) {
        const first = await hill.harvestCoastHillDeposit(slug, match.id, now + 1, place);
        assert.ok(first.ok && !first.replayed);
    }
    // The durable save can be committed just before the daily index write is interrupted.
    await kv.del('coast:hill:paid:bm1:' + new Date(now).toISOString().slice(0, 10));
    const other = await hill.harvestCoastHillDeposit('bm1', secondId, now + 2, place);
    assert.ok(!other.ok && other.code === 'daily-paid');
    const view = await hill.coastHillView('bm2', now + 2);
    assert.equal(view.matches.find(m => m.id === secondId)?.harvest, 'daily-paid');
    const retry = await hill.harvestCoastHillDeposit('bm2', match.id, midnight + 1, place);
    assert.ok(retry.ok && retry.replayed);
    const fresh = await hill.harvestCoastHillDeposit('bm2', secondId, midnight + 2, place);
    assert.ok(fresh.ok && !fresh.replayed);
    assert.equal(fresh.character.tideCoins, 2 * rules.HILL_DEPOSIT_TIDE_COINS);
    const old = await hill.harvestCoastHillDeposit('bm2', match.id, midnight + 3, place);
    assert.ok(old.ok && old.replayed);
    assert.equal(old._saveVersion, fresh._saveVersion);
});


test('only the eight players currently standing on the High Sill can score, including new arrivals', async t => {
    const { onlineStore } = await import('../_realtime/online-store.js');
    const now = Date.now();
    const { HILL_SECTOR: sector, HILLS, HILL_CAPTURE_MS: capture } = rules;
    const tile = HILLS[0]!.tile;
    const id = 'travel-on-hill';
    const row: import('./_hill.js').CoastHillMatch = {
        id, status: 'live', challenger: { clan: 'Fir', clanSlug: 'fir', roster: party('frw') },
        defender: { clan: 'Ash', clanSlug: 'ash', roster: party('ash') },
        createdAt: now - 2 * rules.HILL_NOTICE_MS, answerBy: now, startsAt: now,
        endsAt: now + rules.HILL_MATCH_MS, lastTickAt: now, score: rules.freshHillScore(), harvested: [],
    };
    await kv.set(hill.coastHillKey(id), row);
    t.after(() => { for (const name of ['frw1', 'ash1', 'observer']) onlineStore.remove(name); });
    const leaving = onlineStore.upsert({ name: 'frw1', character: null, sector, tile });
    assert.equal(rules.onHill(HILLS[0]!, leaving.tile), true);
    assert.ok(onlineStore.startTravel('frw1', sector - 1, now + 30_000, sector, 0));
    onlineStore.upsert({ name: 'observer', character: null, sector, tile });
    onlineStore.upsert({ name: 'ash1', character: null, sector: sector - 1, tile: 0 });
    assert.ok(onlineStore.startTravel('ash1', sector, now + 2 * capture, sector - 1, tile));

    const first = await hill.tickCoastHill(id, now + capture);
    assert.deepEqual(first?.score, rules.freshHillScore(), 'a departure tile and an observer cannot capture');
    // The destination becomes current without requiring another heartbeat.
    const second = await hill.tickCoastHill(id, now + 3 * capture);
    assert.equal(second?.score.holder, 'defender');
    const third = await hill.tickCoastHill(id, now + 4 * capture);
    assert.deepEqual(third?.score.points, { challenger: 0, defender: 1 });
});

test('a player who has started traveling cannot harvest at the departure tile', async t => {
    const { onlineStore } = await import('../_realtime/online-store.js');
    const now = Date.now(), id = 'travel-at-ledge';
    const sector = rules.HILL_SECTOR, tile = rules.HILL_DEPOSIT_TILE;
    const name = 'vio1';
    await clan('Violet Isle', name, party('vio'));
    await kv.set(hill.coastHillKey(id), {
        id, status: 'done', challenger: { clan: 'Violet Isle', clanSlug: 'violetisle', roster: party('vio') },
        defender: { clan: 'West', clanSlug: 'west', roster: party('west') }, winner: 'challenger',
        endedAt: now - 1, score: { ...rules.freshHillScore(), points: { challenger: 60, defender: 0 } }, harvested: [],
    });
    t.after(() => onlineStore.remove(name));
    const here = onlineStore.upsert({ name, character: null, sector, tile });
    assert.equal(here.tile, tile);
    assert.ok(onlineStore.startTravel(name, sector - 1, now + 30_000, sector, 0));
    const before = await kv.get('save:' + name);
    const refused = await hill.harvestCoastHillDeposit(name, id, now + 1);
    assert.ok(!refused.ok && refused.code === 'not-at-deposit');
    assert.deepEqual(await kv.get('save:' + name), before);
    const invalid = await hill.harvestCoastHillDeposit(name, id, now + 2, { sector, tile: Number.NaN });
    assert.ok(!invalid.ok && invalid.code === 'not-at-deposit');
    assert.equal((await hill.harvestCoastHillDeposit(name, id, now + 3, { sector, tile })).ok, true);
});
