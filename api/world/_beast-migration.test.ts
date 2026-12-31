import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'beast-migration-test-secret';
process.env.ADMIN_PASSWORD = 'beast-migration-admin';

import { onlineStore } from '../_realtime/online-store.js';
import { MERCHANT_VILLAGES } from '../../shared/merchant-run.js';
import { isNightOnlyWildPet } from '../../shared/night-pets.js';
import {
    MIGRATION_ALARM_BOLT, MIGRATION_FACE_MS, MIGRATION_HOP_MS, MIGRATION_MOVES, MIGRATION_OPENING_FIGHT, MIGRATION_STALK_MS, MIGRATION_STALKS, MIGRATION_STARTS, MIGRATION_STOPS, MIGRATION_TEMPERS,
    MIGRATION_WARY_ALARM, MIGRATION_BEASTS, migrationGrade, type Migration, type MigrationKind, type MigrationMove, type MigrationOpening, type MigrationView,
} from '../../shared/beast-migration.js';
import {
    beastMigrationAct, beastMigrationDiscovery, beastMigrationFor, beastMigrationOpening, loadMigrationThrow, meetMigrationThrow, readMigrationPlayerRow, readMigrationRow, rollMigrationHerd,
    startMigration, stopMigration, type MigrationAction,
} from './_beast-migration.js';

/*
 * The Beast migration on the server: everything is done from the beast's own
 * sector, every beat is played from the server's row, the opening a throw earns
 * reaches the capture fight and nothing else does, and no reply says what the
 * player has to work out.
 */

const PLAYERS = ['ann', 'ben', 'cal'];
type Handler = (req: never, res: never) => Promise<unknown>;
type Reply = { status: number; body?: Record<string, any> };
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let world: Handler, admin: Handler, encounterStart: Handler, wildBinding: Handler, decline: Handler;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    world = (await import('./beast-migration.js')).default as unknown as Handler;
    admin = (await import('../admin/beast-migration.js')).default as unknown as Handler;
    encounterStart = (await import('../pet/encounter-start.js')).default as unknown as Handler;
    wildBinding = (await import('../pet/wild-binding.js')).default as unknown as Handler;
    decline = (await import('../pet/encounter-decline.js')).default as unknown as Handler;
});
const wipe = async (...patterns: string[]) => { for (const pattern of patterns) { const keys = await kv.keys(pattern); if (keys.length) await kv.del(...keys); } };
beforeEach(async () => {
    await wipe('migration:*', 'migration-stalk:*', 'save:*', 'auth:*', 'lock:*', 'chat:*', 'ratelimit:*', 'rl:*', 'pet-encounter*', 'pet:wild-binding:*');
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    for (const name of PLAYERS) {
        await kv.set(`auth:${name}`, { salt: 's', hash: 'scrypt:16384:8:1:00' });
        // An old befriending receipt: the first binding fight is a tutorial with rules of its own.
        await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, level: 40, village: MERCHANT_VILLAGES[0], hp: 100, maxHp: 100, inventory: [], itemStacks: [], pets: [], redeemedPetEncounters: ['old-friend'] } });
    }
});

const save = (name: string) => kv.get<{ character: Record<string, unknown> }>(`save:${name}`);
const stand = (name: string, sector: number) => { onlineStore.remove(name); onlineStore.upsert({ name, sector, character: { name } }); };
type Input = { kind?: MigrationKind; move?: MigrationMove; beat?: number };
const act = async (name: string, action: MigrationAction, input: Input = {}, now?: number) => beastMigrationAct(name, await save(name), action, input, now);
async function done(name: string, action: MigrationAction, input: Input = {}, now?: number): Promise<MigrationView> {
    const result = await act(name, action, input, now);
    if (!result.ok) assert.fail(result.error);
    return result.state.migration!;
}
const seen = async (name: string, now?: number) => (await beastMigrationFor(name, await save(name), now))!.migration;
const stored = async (name: string) => (await readMigrationPlayerRow(name))!;
async function setOut(input: { sector?: number } = {}): Promise<Migration> {
    const started = await startMigration(input);
    if (!started.ok) assert.fail(started.error);
    for (const name of PLAYERS) stand(name, started.migration.route[0]!);
    return started.migration;
}
/** Answer the beast as it stands, rightly or wrongly, from the stored row. */
async function answer(name: string, grade: 'quiet' | 'startled'): Promise<MigrationView> {
    const stalk = (await stored(name)).stalk!, beat = stalk.history.length;
    const moves = MIGRATION_MOVES.filter((move) => move !== 'bait' || stalk.baits > 0);
    const move = moves.find((option) => migrationGrade(stalk.temper, stalk.signs[beat]!, option) === grade) ?? moves.find((option) => migrationGrade(stalk.temper, stalk.signs[beat]!, option) === 'stirred')!;
    return done(name, 'beat', { move, beat });
}
async function spook(name: string, kind: MigrationKind) {
    let view = await done(name, 'stalk', { kind });
    while (view.stalk!.status === 'stalking') view = await answer(name, 'startled');
    assert.equal(view.stalk!.status, 'bolted');
    return view;
}
/** Stalk until the throw would open the fight this well, then throw. */
async function throwAt(name: string, kind: MigrationKind, opening: MigrationOpening): Promise<MigrationView> {
    let view = await done(name, 'stalk', { kind });
    while (view.stalk!.opening !== opening) { assert.equal(view.stalk!.status, 'stalking'); view = await answer(name, 'quiet'); }
    view = await done(name, 'throw', { beat: view.stalk!.beat });
    assert.equal(view.thrown!.opening, opening);
    return view;
}

let requests = 0;
async function send(handler: Handler, body: Record<string, unknown>, name: string, method = 'POST'): Promise<Reply> {
    const output: Reply = { status: 200 };
    const res = { setHeader: () => res, status: (value: number) => { output.status = value; return res; }, json: (value: Record<string, any>) => { output.body = value; return res; }, end: () => res };
    const input = { playerName: name, requestId: `migration-req-${requests += 1}`, ...body };
    await handler({ method, body: input, query: input, headers: name ? { 'x-player-name': name, 'x-player-token': issueToken(name) } : { 'x-admin-password': 'beast-migration-admin' },
        socket: { remoteAddress: '127.0.0.43' } } as never, res as never);
    return output;
}

describe('the herd', () => {
    it('sets out one at a time, through the wilds, and every village is told', async () => {
        assert.equal(await seen('ann'), null);
        assert.equal((await act('ann', 'stalk', { kind: 'grown' })).ok, false);
        const migration = await setOut();
        assert.equal(migration.route.length, MIGRATION_STOPS);
        assert.equal((await startMigration()).ok, false);
        assert.equal((await kv.keys('chat:village:*')).length, MERCHANT_VILLAGES.length);
        const view = (await seen('ann'))!;
        assert.deepEqual([view.status, view.sector, view.next, view.me.here, view.me.stalksLeft], ['walking', migration.route[0], migration.route[1], true, MIGRATION_STALKS]);
        assert.equal((await seen('ann', migration.startedAt + MIGRATION_HOP_MS))!.sector, migration.route[1]);
        assert.equal(await stopMigration(), true);
        assert.equal(await stopMigration(), false);
        assert.equal((await seen('ann'))!.status, 'stopped');
        assert.equal((await startMigration({ sector: 0 })).ok, false);
        assert.equal((await setOut({ sector: MIGRATION_STARTS[3]! })).route[0], MIGRATION_STARTS[3]);
    });

    it('is made of the game\'s own wild pets, and the harder stalk is the better beast', async () => {
        const { wildPetOfSpecies } = await import('../pet/_encounter.js');
        const grown = new Set<string>();
        for (let i = 0; i < 300; i += 1) {
            const herd = rollMigrationHerd();
            const beasts = [herd.straggler, herd.grown, herd.leader];
            assert.equal(new Set(beasts.map((beast) => beast.species)).size, 3);
            assert.deepEqual([herd.straggler.rarity, herd.leader.rarity], ['standard', 'rare']);
            grown.add(herd.grown.rarity);
            for (const beast of beasts) {
                const pet = wildPetOfSpecies(beast.species, Math.random);
                assert.deepEqual([pet?.name, pet?.rarity], [beast.name, beast.rarity]);
                assert.equal(isNightOnlyWildPet(beast.species), false);
            }
        }
        assert.deepEqual([...grown].sort(), ['rare', 'standard']);
    });

    it('starts warier for everyone after a beast bolts', async () => {
        await setOut();
        const spooked = await spook('ann', 'grown');
        assert.equal(spooked.wary, 1);
        const view = (await seen('ben'))!;
        assert.equal(view.wary, 1);
        assert.equal(view.beasts[0]!.alarm, MIGRATION_BEASTS.straggler.alarm + MIGRATION_WARY_ALARM);
        assert.equal((await done('ben', 'stalk', { kind: 'straggler' })).stalk!.alarm, MIGRATION_BEASTS.straggler.alarm + MIGRATION_WARY_ALARM);
        // Reading again counts nothing twice, and a count that was lost is made good.
        await seen('ann'); await seen('ann');
        assert.equal((await readMigrationRow())!.wary, 1);
        const row = (await readMigrationRow())!;
        await kv.set('migration:current', { ...row, wary: 0, bolts: {} });
        assert.equal((await seen('ann'))!.wary, 1);
    });
});

describe('the stalk', () => {
    it('is played only from the beast\'s own sector, which the herd may leave', async () => {
        const migration = await setOut();
        const [first, second] = migration.route;
        stand('ann', second!);
        const refused = await act('ann', 'stalk', { kind: 'grown' });
        assert.equal(refused.ok, false);
        assert.match((refused as { error: string }).error, new RegExp(`sector ${first}`));
        assert.equal((await stored('ann'))?.stalk ?? null, null);
        stand('ann', first!);
        const late = migration.startedAt + MIGRATION_HOP_MS - 1_000;
        onlineStore.get('ann')!.lastSeenAt = late;
        await done('ann', 'stalk', { kind: 'grown' }, late);
        const after = late + 5_000, move = 'freeze' as const;
        assert.equal((await seen('ann', after))!.sector, second, 'the herd has walked on');
        await done('ann', 'beat', { move, beat: 0 }, after);
        stand('ann', second!);
        onlineStore.get('ann')!.lastSeenAt = after;
        for (const [action, input] of [['beat', { move, beat: 1 }], ['throw', { beat: 1 }]] as const) assert.equal((await act('ann', action, input, after)).ok, false);
        assert.equal((await done('ann', 'leave', {}, after)).stalk!.status, 'left');
        onlineStore.remove('ann');
        assert.equal((await act('ann', 'stalk', { kind: 'leader' }, after)).ok, false);
    });

    it('plays a beat sent twice once, even when both arrive together', async () => {
        await setOut();
        await done('ann', 'stalk', { kind: 'grown' });
        const both = await Promise.all([act('ann', 'beat', { move: 'freeze', beat: 0 }), act('ann', 'beat', { move: 'freeze', beat: 0 })]);
        assert.equal(both.filter((result) => result.ok).length, 1);
        assert.equal((await stored('ann')).stalk!.history.length, 1);
        const throws = await Promise.all([act('ann', 'throw', { beat: 1 }), act('ann', 'throw', { beat: 1 })]);
        assert.equal(throws.filter((result) => result.ok).length, 1);
    });

    it('is lost when its time runs out and ends when the migration is called off', async () => {
        await setOut();
        await done('ann', 'stalk', { kind: 'grown' });
        const expiresAt = (await stored('ann')).stalk!.expiresAt;
        assert.equal((await seen('ann', expiresAt - 1))!.stalk!.status, 'stalking');
        assert.equal((await seen('ann', expiresAt))!.stalk!.status, 'lost');
        assert.ok(expiresAt - Date.now() <= MIGRATION_STALK_MS);
        await done('ben', 'stalk', { kind: 'grown' });
        await stopMigration();
        assert.equal((await seen('ben'))!.stalk!.status, 'left');
    });

    it('is refused before it starts when no capture could follow it', async () => {
        const migration = await setOut();
        const day = new Date().toISOString().slice(0, 10), sector = migration.route[0]!;
        await kv.set(`pet-encounter-attempt:ann:${day}`, 9_999);
        const limited = await act('ann', 'stalk', { kind: 'grown' });
        assert.deepEqual([limited.ok, (limited as { status: number }).status], [false, 429]);
        assert.match((limited as { error: string }).error, /every wild pet search today/);
        await kv.set('pet-encounter-active:ben', { playerName: 'ben', requestId: 'someotherhunt1', outcome: 'hit', token: 'a'.repeat(32), pet: { id: 'x' }, sector, mintedAt: Date.now(), battleRequired: true });
        assert.match((await act('ben', 'stalk', { kind: 'grown' }) as { error: string }).error, /Finish the wild encounter/);
        for (const name of ['ann', 'ben']) assert.equal(await readMigrationPlayerRow(name), null, 'no stalk was spent');
        // The same is asked again at the throw, and the stalk is kept.
        const view = await done('cal', 'stalk', { kind: 'grown' });
        await kv.set(`pet-encounter-attempt:cal:${day}`, 9_999);
        assert.equal((await act('cal', 'throw', { beat: view.stalk!.beat })).ok, false);
        assert.equal((await stored('cal')).stalk!.status, 'stalking');
    });
});

describe('what a player is sent', () => {
    it('never holds the key, the temper, or a sign still to come, in any reply', async () => {
        await setOut();
        const replies: string[] = [], keys: string[] = [];
        const say = async (body: Record<string, unknown>, method = 'POST') => {
            const reply = await send(world, body, 'ann', method);
            const text = JSON.stringify(reply.body);
            replies.push(text);
            const stalk = (await readMigrationPlayerRow('ann'))?.stalk;
            if (stalk) keys.push(stalk.key);
            const view = reply.body?.migration as MigrationView | undefined;
            if (view?.stalk && stalk?.status === 'stalking') {
                assert.equal(view.stalk.sign, stalk.signs[stalk.history.length]);
                assert.equal(view.stalk.history.length, stalk.history.length);
            }
            return reply;
        };
        for (const kind of ['straggler', 'grown', 'leader'] as const) {
            await say({ action: 'stalk', kind });
            for (let beat = 0; (await stored('ann')).stalk!.status === 'stalking' && beat < 4; beat += 1) {
                await say({ action: 'beat', move: MIGRATION_MOVES[beat % 4], beat });
                await say({ action: 'beat', move: 'creep', beat: 99 });
                await say({}, 'GET');
            }
            if ((await stored('ann')).stalk!.status === 'stalking') await say({ action: kind === 'leader' ? 'throw' : 'leave', beat: (await stored('ann')).stalk!.history.length });
        }
        await say({ action: 'dance' }); await say({}, 'GET');
        const all = replies.join('\n');
        assert.equal(new Set(keys).size, 3, 'every stalk has a key of its own');
        for (const key of keys) { assert.match(key, /^[a-f0-9]{32}$/); assert.equal(all.includes(key.slice(0, 12)), false); }
        assert.equal(/"(secret|key|seed|temper|signs)":/.test(all), false);
        for (const temper of MIGRATION_TEMPERS) assert.equal(all.includes(temper), false, temper);
        // The herald and the shared row know nothing of any stalk.
        const shared = JSON.stringify([await readMigrationRow(), ...await Promise.all((await kv.keys('chat:village:*')).map((key) => kv.get(key)))]);
        for (const key of keys) assert.equal(shared.includes(key.slice(0, 12)), false);
    });

    it('lets only a full admin start, stop, or read a stalk as stored', async () => {
        assert.equal((await send(admin, { action: 'start' }, 'ann')).status, 403);
        const started = await send(admin, { action: 'start' }, '');
        assert.equal(started.status, 200);
        assert.equal((await send(admin, { action: 'start' }, '')).status, 409);
        stand('ann', started.body!.migration.route[0]);
        assert.equal((await send(admin, { action: 'stalk', player: 'ann' }, '')).status, 404);
        await done('ann', 'stalk', { kind: 'leader' });
        assert.equal((await send(admin, { action: 'stalk', player: 'ann' }, 'ann')).status, 403);
        assert.deepEqual((await send(admin, { action: 'stalk', player: 'ann' }, '')).body!.stalk, (await stored('ann')).stalk);
        assert.equal((await send(admin, { action: 'stop' }, '')).body!.stopped, true);
    });
});

describe('the throw', () => {
    it('can be met only in its own sector, under its own id, while the beast waits', async () => {
        const migration = await setOut();
        const { requestId } = (await throwAt('ann', 'straggler', 'calm')).thrown!, sector = migration.route[0]!;
        assert.match(requestId, /^herd_[a-f0-9]{24}$/);
        assert.equal((await loadMigrationThrow('ann', requestId, sector))!.opening, 'calm');
        assert.equal(await loadMigrationThrow('ann', requestId, migration.route[1]!), null);
        assert.equal(await loadMigrationThrow('ben', requestId, sector), null);
        assert.equal(await loadMigrationThrow('ann', `herd_${'0'.repeat(24)}`, sector), null);
        assert.equal(await loadMigrationThrow('ann', requestId, sector, Date.now() + MIGRATION_FACE_MS + 1), null);
        // No fight is owed for it until the encounter has been met.
        assert.equal(await beastMigrationDiscovery('ann', requestId), false);
        await meetMigrationThrow('ann', requestId, Date.now());
        assert.equal(await beastMigrationDiscovery('ann', requestId), true);
        assert.equal(await beastMigrationOpening('ann', requestId), 'calm');
        assert.equal(await beastMigrationOpening('ann', 'explore-12345678'), null);
        assert.ok(await loadMigrationThrow('ann', requestId, sector, Date.now() + MIGRATION_FACE_MS + 1), 'once met, a lost reply can always be retried');
        // It outlives the migration it came from.
        await stopMigration(); await setOut();
        assert.equal((await seen('ann'))!.thrown!.requestId, requestId);
        assert.equal(await beastMigrationOpening('ann', requestId), 'calm');
        assert.equal((await act('ann', 'stalk', { kind: 'grown' })).ok, false, 'its beast comes first');
    });
});

// These two go through the real capture endpoints, which call loadMigrationThrow,
// meetMigrationThrow, beastMigrationDiscovery and beastMigrationOpening.
describe('the capture', () => {
    const OPENINGS: MigrationOpening[] = ['asleep', 'calm', 'wary', 'enraged'];
    it('opens as the throw earned it, and an ordinary one is unchanged', async () => {
        for (const opening of OPENINGS) {
            await wipe('migration:*', 'migration-stalk:*', 'pet-encounter*');
            const migration = await setOut(), sector = migration.route[0]!;
            const { thrown } = await throwAt('ann', 'straggler', opening);
            const met = await send(encounterStart, { sector, requestId: thrown!.requestId }, 'ann');
            assert.equal(met.status, 200, JSON.stringify(met.body));
            assert.equal(met.body!.pet.name, thrown!.beast.name);
            const again = await send(encounterStart, { sector, requestId: thrown!.requestId }, 'ann');
            assert.deepEqual([again.body!.token, again.body!.replayed], [met.body!.token, true]);
            assert.equal(JSON.stringify(met.body).includes(opening), false);

            const fight = await send(wildBinding, { action: 'start', token: met.body!.token }, 'ann');
            assert.equal(fight.status, 200, JSON.stringify(fight.body));
            const battle = (await kv.get<Record<string, any>>(`pet:wild-binding:ann:${met.body!.token}`))!;
            const foe = battle.enemy[0], { hp, resolve } = MIGRATION_OPENING_FIGHT[opening];
            assert.equal(foe.hp, Math.round(foe.maxHp * hp));
            assert.equal(battle.wild.resolve, resolve);
            assert.equal(fight.body!.wild.resolvePercent, resolve);
            assert.equal((await seen('ann'))!.thrown!.open, true);

            // Giving the fight up ends the throw, and the player may stalk again.
            const over = await send(wildBinding, { action: 'forfeit', token: met.body!.token }, 'ann');
            assert.equal(over.status, 200, JSON.stringify(over.body));
            assert.deepEqual([(await seen('ann'))!.thrown!.open, (await seen('ann'))!.thrown!.result], [false, 'lost']);
            assert.equal((await done('ann', 'stalk', { kind: 'grown' })).stalk!.status, 'stalking');
        }
    });

    it('is refused for a throw that was never made, and leaving the trail ends one that was', async () => {
        const migration = await setOut(), sector = migration.route[0]!;
        const forged = await send(encounterStart, { sector, requestId: `herd_${'a'.repeat(24)}` }, 'ann');
        assert.deepEqual([forged.status, forged.body!.reason], [409, 'trail-cold']);
        assert.equal((await kv.keys('pet-encounter:ann:*')).length, 0);
        const { thrown } = await throwAt('ann', 'straggler', 'calm');
        stand('ann', migration.route[1]!);
        assert.equal((await send(encounterStart, { sector: migration.route[1], requestId: thrown!.requestId }, 'ann')).status, 409);
        stand('ann', sector);
        const met = await send(encounterStart, { sector, requestId: thrown!.requestId }, 'ann');
        assert.equal((await send(decline, { token: met.body!.token }, 'ann')).status, 200);
        assert.equal((await seen('ann'))!.thrown!.result, 'lost');
    });
});

it('a beast bolts at the same alarm the player is told', () => assert.equal(MIGRATION_ALARM_BOLT, 100));
