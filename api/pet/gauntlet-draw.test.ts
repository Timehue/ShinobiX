import { GAUNTLET_POOL_VERSION } from '../../shared/pet-element-history.js';
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import * as engine from '../../shinobij.client/src/lib/pet-gauntlet.js';
import * as synergies from '../../shinobij.client/src/lib/pet-synergies.js';
import * as board from '../../shinobij.client/src/lib/pet-board-sim.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'gauntlet-draw-test-secret-at-least-32-chars';

/*
 * A rewarded Gauntlet run never hands the client a roll before the choice that
 * leads to it (2026-12-17). Before this, `start` returned the run's one seed,
 * and the client derives every shop, reroll and fight from it, so a modified
 * client could try every formation offline before committing to one.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let handler: typeof import('./gauntlet.js').default;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let player = '';

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    handler = (await import('./gauntlet.js')).default as unknown as typeof handler;
});
beforeEach(async () => {
    player = `gauntletdraw${Math.random().toString(36).slice(2, 10)}`;
    await kv.set(`save:${player}`, { _saveVersion: 1, character: { name: player, level: 90, ryo: 5000 } });
});

async function post(body: Json, as = player) {
    const out = { status: 200, body: {} as Json };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    await handler({ method: 'POST', body, headers: { 'x-player-token': issuePlayerToken(as) }, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    return out;
}
const start = () => post({ action: 'start', drawMode: 'reveal', poolVersion: GAUNTLET_POOL_VERSION });
const place = [{ row: 0, col: 0 }, { row: 2, col: 1 }, { row: 1, col: 2 }, { row: 0, col: 3 }, { row: 2, col: 4 }];
const draft = [{ k: 'buy', i: 0 }, { k: 'buy', i: 0 }, { k: 'buy', i: 0 }];

// The screen's own fight (components/PetGauntlet.tsx startRound), from a run's rolls.
function screenFightWon(run: ReturnType<typeof engine.startGauntletRun>): boolean {
    const squad = synergies.applySynergiesToSquad(engine.applyGauntletBuffs(engine.fieldedPets(run), run.buffs));
    const players = squad.map((pet, i) => ({ pet, row: place[i]?.row ?? 2, col: place[i]?.col ?? 0 }));
    const rows: Array<typeof squad> = [[], [], []];
    for (const pet of engine.enemySquadForRound(run)) {
        const role = pet.role ?? 'sage';
        rows[role === 'defender' ? 0 : role === 'assassin' || role === 'tracker' ? 2 : 1].push(pet);
    }
    const enemies = rows.flatMap((rowPets, row) => {
        const first = Math.max(0, Math.round((board.BOARD_COLS - rowPets.length) / 2));
        return rowPets.map((pet, i) => ({ pet, row, col: Math.min(board.BOARD_COLS - 1, first + i) }));
    });
    return board.runPetGridBattle(players, enemies, engine.gauntletFightSeed(run), { playerMods: engine.boardModsFromRelics(run.relics), accuracy: false }).result === 'win';
}

test('start reveals only round 1, and never the seed or the secret', async () => {
    const run = await start();
    assert.equal(run.status, 200, JSON.stringify(run.body));
    assert.deepEqual(Object.keys(run.body.draws).sort(), ['enemy:1', 'relic:1:0', 'shop:1:0']);
    assert.equal(run.body.poolVersion, GAUNTLET_POOL_VERSION);
    assert.equal(run.body.seed, undefined);
    assert.equal(run.body.secret, undefined);
    assert.equal(JSON.stringify(run.body).includes((await kv.get<Json>(`petgauntlet:tok:${run.body.runToken}`))!.secret), false);
});

test('a reroll or a fight roll is revealed only after that move is locked in', async () => {
    const run = await start();
    const token = run.body.runToken;
    const drafted = await post({ action: 'draw', runToken: token, transcript: draft });
    assert.equal(drafted.status, 200);
    assert.ok(!Object.keys(drafted.body.draws).some((label) => label.startsWith('fight:') || label === 'shop:1:1'), 'no fight or reroll roll before the move');

    const rerolled = await post({ action: 'draw', runToken: token, transcript: [...draft, { k: 'reroll' }] });
    assert.ok('shop:1:1' in rerolled.body.draws && 'relic:1:1' in rerolled.body.draws);
    assert.ok(!Object.keys(rerolled.body.draws).some((label) => label.startsWith('fight:')));

    const fought = await post({ action: 'draw', runToken: token, transcript: [...draft, { k: 'reroll' }, { k: 'fight', place }] });
    assert.ok('fight:1:3' in fought.body.draws, 'the first attempt of round 1 rolls with 3 hearts');
    assert.ok(!('fight:1:2' in fought.body.draws) || fought.body.draws['enemy:2'] === undefined, 'a later attempt is not revealed early');
});

test('locked-in moves cannot be rewritten, by a draw or by the report', async () => {
    const run = await start();
    const token = run.body.runToken;
    const formationA = [...draft, { k: 'fight', place }];
    const formationB = [...draft, { k: 'fight', place: [...place].reverse() }];
    assert.equal((await post({ action: 'draw', runToken: token, transcript: formationA })).status, 200);
    // Repeating the same moves (a lost reply) is fine and returns the same rolls.
    const again = await post({ action: 'draw', runToken: token, transcript: formationA });
    assert.equal(again.status, 200);
    const retried = await post({ action: 'draw', runToken: token, transcript: formationB });
    assert.equal(retried.status, 409);
    assert.equal(retried.body.code, 'GAUNTLET_MOVES_LOCKED');
    const shorter = await post({ action: 'draw', runToken: token, transcript: draft });
    assert.equal(shorter.status, 409);
    const before = await kv.get(`save:${player}`);
    const report = await post({ action: 'report', runToken: token, transcript: formationB });
    assert.equal(report.status, 409);
    assert.deepEqual(await kv.get(`save:${player}`), before, 'a rejected report pays nothing');
});

test('the client, playing from revealed rolls, reaches the result the server pays', async () => {
    const run = await start();
    const token = run.body.runToken;
    const moves: Json[] = [...draft];
    let draws: Record<string, number> = { ...run.body.draws };
    let local = engine.startGauntletRun(draws, run.body.poolVersion);
    for (const move of moves) local = engine.buyOffer(local, move.i);
    // Fight until the run ends, fetching each roll the way the screen does.
    for (let fights = 0; fights < 15 && local.status === 'drafting'; fights++) {
        moves.push({ k: 'fight', place });
        const reply = await post({ action: 'draw', runToken: token, transcript: moves });
        assert.equal(reply.status, 200);
        draws = { ...draws, ...reply.body.draws };
        const started = engine.beginFight({ ...local, draws });
        local = engine.applyRoundResult(started, screenFightWon(started));
    }
    const report = await post({ action: 'report', runToken: token, transcript: moves });
    assert.equal(report.status, 200, JSON.stringify(report.body));
    assert.equal(report.body.roundsCleared, local.roundsCleared);
    assert.equal(report.body.heartsLeft, local.hearts);
    assert.equal(await kv.get(`petgauntlet:commit:${token}`), null, 'the lock is retired with the run');
});

test('an outdated client is refused before any fee, and a stranger cannot draw', async () => {
    const before = await kv.get(`save:${player}`);
    const old = await post({ action: 'start' });
    assert.equal(old.status, 409);
    assert.equal(old.body.code, 'GAUNTLET_CLIENT_OUTDATED');
    for (const poolVersion of [undefined, 0, 1, GAUNTLET_POOL_VERSION + 1]) {
        const stale = await post({ action: 'start', drawMode: 'reveal', poolVersion });
        assert.equal(stale.status, 409);
        assert.equal(stale.body.code, 'GAUNTLET_CLIENT_OUTDATED');
    }
    assert.deepEqual(await kv.get(`save:${player}`), before);
    const run = await start();
    const stranger = `gauntletstranger${Math.random().toString(36).slice(2, 8)}`;
    await kv.set(`save:${stranger}`, { _saveVersion: 1, character: { name: stranger, level: 90 } });
    assert.equal((await post({ action: 'draw', runToken: run.body.runToken, transcript: [] }, stranger)).status, 403);
});

test('a lost admission reply keeps the original draft on retry and never charges again', async () => {
    const entry = await start();
    const id = entry.body.runToken;
    const key = 'petgauntlet:tok:' + id;
    const sealed = (await kv.get<Json>(key))!;
    assert.equal(sealed.poolVersion, GAUNTLET_POOL_VERSION);
    delete sealed.poolVersion; // admission made before the affinity changes
    await kv.set(key, sealed);
    const saved = await kv.get('save:' + player);
    const resumed = await post({ action: 'start', requestId: id, drawMode: 'reveal', poolVersion: GAUNTLET_POOL_VERSION });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.poolVersion, 0);
    assert.equal(resumed.body.resumed, true);
    assert.equal(resumed.body.chargedRyo, 0);
    assert.deepEqual(resumed.body.draws, entry.body.draws);
    assert.deepEqual(await kv.get('save:' + player), saved);
    assert.deepEqual(await kv.get(key), sealed);
});
