import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { validateBossTransformationPlan } from './boss-transformations.js';
import { infilLayout, type Infiltration } from './infiltration.js';
import { infilGhostRoute } from './infiltration-solver.js';
import { merchantWalks } from './merchant-run.js';
import { CASTLE_SECTORS, VILLAGE_OUTSKIRTS } from './sector-geo.js';
import {
    HOLDOUT_CELLAR_FLOORS, HOLDOUT_ASSAULT_COOLDOWN_MS, HOLDOUT_ASSAULT_TIME_MS, HOLDOUT_BOSS_DEFEATS_NEEDED, HOLDOUT_DEFENCES, HOLDOUT_FIGHT_MS, HOLDOUT_GATE_GUARDS,
    HOLDOUT_GHOST_SABOTAGE, HOLDOUT_OPEN_MS, HOLDOUT_PAY_BOSS, HOLDOUT_PAY_PER_SABOTAGE, HOLDOUT_PAY_PER_STAGE, HOLDOUT_PAY_SABOTAGE_CAP,
    HOLDOUT_PAY_STAGE_CAP, HOLDOUT_RESOURCE_DRAWS, HOLDOUT_SABOTAGE_NEEDED, HOLDOUT_SECTORS, HOLDOUT_SEEN_SABOTAGE, HOLDOUT_SNEAK_ATTEMPTS, HOLDOUT_SNEAK_LOCKOUT_MS,
    HOLDOUT_GUARD_HP_SHARE, HOLDOUT_HUNGRY_HP_CUT, HOLDOUT_TIMEOUT_SHARE, HOLDOUT_TOWER_LOOKOUTS,
    holdoutAssaultStart, holdoutBossDefeats, holdoutBossPlan, holdoutCellarId, holdoutCellarKey, holdoutCredit, holdoutDefenceEffect, holdoutPaidShare, holdoutPlayerSettle, holdoutPoints,
    holdoutReward, holdoutSector, holdoutShare, holdoutSneakAct, holdoutSneakFightSettled, holdoutSneakSource, holdoutStageSettled, holdoutStageSource, holdoutStageSpec,
    holdoutStageStarted, holdoutStagesAhead, holdoutStands, holdoutTimedOut, holdoutView, newHoldout, newHoldoutPlayer, parseHoldoutFightSource,
    type Holdout, type HoldoutPlayer, type HoldoutTally,
} from './bandit-holdout.js';

const NOW = 1_800_000_000_000;
const SECRET = '0123456789abcdef0123456789abcdef';
const fresh = (id = 'abcdef0123456789') => newHoldout({ id, secret: SECRET, now: NOW })!;
/** A stand-in for the seed only the server can make. */
const seedOf = (n: number) => createHash('sha256').update(`test-seed:${n}`).digest('hex').slice(0, 40);
const SEED = seedOf(0);
const tally = (part: Partial<HoldoutTally> & { sabotage?: Partial<HoldoutTally['sabotage']> } = {}): HoldoutTally =>
    ({ jobs: 0, stages: 0, bossWins: 0, ...part, sabotage: { tower: 0, powder: 0, supply: 0, ...part.sabotage } });
const must = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => { assert.equal(result.ok, true, JSON.stringify(result)); return result as Extract<T, { ok: true }>; };
const run = (player: HoldoutPlayer): Infiltration => { assert.ok(player.job); return player.job.run; };

/** Take a job against `defence`, go in, and walk the unseen route to the way out. */
function ghostToExit(holdout: Holdout, player: HoldoutPlayer, slug: string, defence: 'tower' | 'powder' | 'supply', now = NOW): HoldoutPlayer {
    void slug;
    let next = must(holdoutSneakAct(player, holdout, 'accept', { defence, seed: SEED }, now)).player;
    next = must(holdoutSneakAct(next, holdout, 'enter', {}, now)).player;
    const route = infilGhostRoute(run(next));
    assert.ok(route, 'every cellar has an unseen route');
    for (const [dx, dy] of route) next = must(holdoutSneakAct(next, holdout, 'step', { dx, dy }, now)).player;
    return next;
}

describe('the holdout', () => {
    it('stands on open wild land, never at a village gate or in Central', () => {
        assert.ok(HOLDOUT_SECTORS.length > 10);
        const gates = Object.values(VILLAGE_OUTSKIRTS);
        for (const sector of HOLDOUT_SECTORS) {
            assert.equal(gates.includes(sector), false);
            assert.equal(CASTLE_SECTORS.includes(sector), false);
            assert.equal(merchantWalks(sector), true);
        }
        const holdout = fresh();
        assert.equal(holdout.sector, holdoutSector(holdout.id));
        assert.ok(HOLDOUT_SECTORS.includes(holdout.sector));
        assert.equal(holdout.endsAt, NOW + HOLDOUT_OPEN_MS);
        // The sector follows the id, and different ids spread out.
        assert.ok(new Set(Array.from({ length: 40 }, (_, i) => holdoutSector(`holdout${i}`))).size > 5);
    });

    it('takes a named sector only when a holdout can stand there', () => {
        assert.equal(newHoldout({ id: 'abcdef', secret: SECRET, now: NOW, sector: HOLDOUT_SECTORS[3] })?.sector, HOLDOUT_SECTORS[3]);
        assert.equal(newHoldout({ id: 'abcdef', secret: SECRET, now: NOW, sector: VILLAGE_OUTSKIRTS['Stormveil Village'] }), null);
        assert.equal(newHoldout({ id: 'abcdef', secret: SECRET, now: NOW, sector: CASTLE_SECTORS[0] }), null);
        assert.equal(newHoldout({ id: 'abcdef', secret: SECRET, now: NOW, openMs: 5 * 60_000 })?.endsAt, NOW + 5 * 60_000);
        // No holdout without a secret to seed its cellars from.
        assert.equal(newHoldout({ id: 'abcdef', secret: '', now: NOW }), null);
        assert.equal(newHoldout({ id: 'abcdef', secret: 'abcdef', now: NOW }), null);
    });

    it('runs out of time once, and not before', () => {
        const holdout = fresh();
        assert.equal(holdoutTimedOut(holdout, holdout.endsAt - 1), holdout);
        const late = holdoutTimedOut(holdout, holdout.endsAt + 5);
        assert.equal(late.status, 'expired');
        assert.equal(late.endedAt, holdout.endsAt);
        assert.equal(holdoutTimedOut(late, holdout.endsAt + 10), late);
    });

    it('counts a player once however often their tally is sent, and a defence falls at the threshold', () => {
        let holdout = fresh();
        holdout = holdoutCredit(holdout, 'ann', tally({ sabotage: { tower: HOLDOUT_GHOST_SABOTAGE }, jobs: 1 }), NOW + 1);
        assert.equal(holdoutPoints(holdout, 'tower'), HOLDOUT_GHOST_SABOTAGE);
        assert.equal(holdoutStands(holdout, 'tower'), true);
        // The same tally again is the same row.
        assert.equal(holdoutCredit(holdout, 'ann', tally({ sabotage: { tower: HOLDOUT_GHOST_SABOTAGE }, jobs: 1 }), NOW + 2), holdout);
        // A smaller one never takes anything away.
        assert.equal(holdoutCredit(holdout, 'ann', tally(), NOW + 2), holdout);
        holdout = holdoutCredit(holdout, 'ben', tally({ sabotage: { tower: HOLDOUT_SABOTAGE_NEEDED - HOLDOUT_GHOST_SABOTAGE }, jobs: 1 }), NOW + 3);
        assert.equal(holdoutStands(holdout, 'tower'), false);
        assert.equal(holdout.fallen.tower, NOW + 3);
        assert.equal(holdoutStands(holdout, 'powder'), true);
        assert.equal(holdout.status, 'standing');
        assert.match(holdout.log.at(-1)!.text, /watchtower has fallen/);
    });

    it('falls for everyone when the chief has been beaten often enough, and counts nothing after', () => {
        let holdout = fresh();
        for (let n = 1; n < HOLDOUT_BOSS_DEFEATS_NEEDED; n += 1) holdout = holdoutCredit(holdout, `p${n}`, tally({ stages: 3, bossWins: 1 }), NOW + n);
        assert.equal(holdout.status, 'standing');
        assert.equal(holdoutBossDefeats(holdout), HOLDOUT_BOSS_DEFEATS_NEEDED - 1);
        holdout = holdoutCredit(holdout, 'last', tally({ stages: 3, bossWins: 1 }), NOW + 50);
        assert.equal(holdout.status, 'fallen');
        assert.equal(holdout.endedAt, NOW + 50);
        assert.equal(holdoutCredit(holdout, 'late', tally({ stages: 9, bossWins: 1 }), NOW + 60), holdout);
        // Its ruin lies there until its time would have run out.
        const seen = (at: number) => holdoutView(holdout, newHoldoutPlayer(), { slug: 'ann', here: true, fullRyo: 1000 }, at).leftMs;
        assert.equal(seen(NOW + 60), holdout.endsAt - NOW - 60);
        assert.equal(seen(holdout.endsAt + 1), 0);
    });
});

describe('the assault', () => {
    it('is longer, harder and has one more form while every defence stands', () => {
        const holdout = fresh();
        assert.deepEqual(holdoutStagesAhead(holdout), [...Array(HOLDOUT_GATE_GUARDS).fill('gate'), ...Array(HOLDOUT_TOWER_LOOKOUTS).fill('lookout'), 'boss']);
        assert.equal(holdoutStageSpec(holdout, 'gate').hpShare, HOLDOUT_GUARD_HP_SHARE);
        const boss = holdoutStageSpec(holdout, 'boss');
        assert.equal(boss.hpShare, 1);
        assert.equal(boss.forms?.phases.length, 3);
        assert.equal(boss.challenge, true);
        assert.equal(holdoutStageSpec(holdout, 'gate').forms, null);

        const bare: Holdout = { ...holdout, fallen: { tower: NOW, powder: NOW, supply: NOW } };
        assert.deepEqual(holdoutStagesAhead(bare), [...Array(HOLDOUT_GATE_GUARDS).fill('gate'), 'boss']);
        assert.equal(holdoutStageSpec(bare, 'gate').hpShare, HOLDOUT_GUARD_HP_SHARE * (1 - HOLDOUT_HUNGRY_HP_CUT));
        assert.equal(holdoutStageSpec(bare, 'boss').hpShare, 1 - HOLDOUT_HUNGRY_HP_CUT);
        assert.equal(holdoutStageSpec(bare, 'boss').forms?.phases.length, 2);
    });

    it('gives the chief valid forms either way, and the last one is the powder store\'s', () => {
        for (const powder of [true, false]) {
            const plan = holdoutBossPlan(powder);
            assert.deepEqual(validateBossTransformationPlan(plan), []);
            assert.equal(plan.phases.some((phase) => phase.id === 'powder-fury'), powder);
        }
        assert.notEqual(holdoutBossPlan(true).id, holdoutBossPlan(false).id);
    });

    it('says in plain words what each defence adds and what its fall takes away', () => {
        for (const defence of HOLDOUT_DEFENCES) {
            assert.notEqual(holdoutDefenceEffect(defence, true), holdoutDefenceEffect(defence, false));
            assert.match(holdoutDefenceEffect(defence, true), /\.$/);
        }
        assert.match(holdoutDefenceEffect('tower', true), new RegExp(`^${HOLDOUT_TOWER_LOOKOUTS} lookouts`));
        assert.match(holdoutDefenceEffect('supply', false), new RegExp(`${HOLDOUT_HUNGRY_HP_CUT * 100}% less health`));
    });

    it('reads its own fight ids and nobody else\'s', () => {
        assert.deepEqual(parseHoldoutFightSource(holdoutStageSource('abcdef0123456789', 2, 3)), { type: 'stage', id: 'abcdef0123456789', no: 2, index: 3 });
        assert.deepEqual(parseHoldoutFightSource(holdoutSneakSource('abcdef0123456789', 2, { fights: 1, fightsLost: 0 })), { type: 'sneak', id: 'abcdef0123456789', job: 2, fight: 1 });
        assert.equal(parseHoldoutFightSource(`infil-${SEED.slice(0, 16)}:0`), null);
        assert.equal(parseHoldoutFightSource(`hsneak-${SEED.slice(0, 16)}:0`), null);
        assert.equal(parseHoldoutFightSource('mrun-abcdef:0:guard'), null);
        assert.equal(parseHoldoutFightSource('hold-abcdef:1'), null);
    });

    it('walks gate, lookouts and chief in order, each sealed as it starts', () => {
        const holdout = fresh();
        let player = must(holdoutAssaultStart(newHoldoutPlayer(holdout.id), holdout, NOW)).player;
        assert.equal(holdoutAssaultStart(player, holdout, NOW).ok, false);
        const kinds: string[] = [];
        const total = HOLDOUT_GATE_GUARDS + HOLDOUT_TOWER_LOOKOUTS + 1;
        for (let index = 0; index < total; index += 1) {
            // A later fight cannot be started early.
            if (index + 1 < total) assert.equal(holdoutStageStarted(player, holdout, 1, index + 1, NOW).ok, false);
            const started = must(holdoutStageStarted(player, holdout, 1, index, NOW));
            assert.equal(started.total, total);
            kinds.push(started.spec.kind);
            // Asking again hands back the same sealed fight and changes nothing.
            const again = must(holdoutStageStarted(started.player, holdout, 1, index, NOW + 5));
            assert.equal(again.player, started.player);
            assert.deepEqual(again.spec, started.spec);
            player = holdoutStageSettled(started.player, 1, index, true, NOW + 10);
            // The same result a second time is not this row's fight any more.
            assert.equal(holdoutStageSettled(player, 1, index, true, NOW + 11), player);
        }
        assert.deepEqual(kinds, ['gate', 'gate', 'lookout', 'lookout', 'boss']);
        assert.equal(player.assault, null);
        assert.equal(player.tally.stages, total);
        assert.equal(player.tally.bossWins, 1);
        assert.equal(player.assaultLockedUntil, 0);
    });

    it('seals a fight from the holdout as it stood, and plans the next from how it stands now', () => {
        const holdout = fresh();
        let player = must(holdoutAssaultStart(newHoldoutPlayer(holdout.id), holdout, NOW)).player;
        const first = must(holdoutStageStarted(player, holdout, 1, 0, NOW));
        assert.equal(first.spec.hpShare, HOLDOUT_GUARD_HP_SHARE);
        // Every defence falls while that fight is on.
        const bare: Holdout = { ...holdout, fallen: { tower: NOW + 1, powder: NOW + 1, supply: NOW + 1 } };
        assert.equal(must(holdoutStageStarted(first.player, bare, 1, 0, NOW + 2)).spec.hpShare, HOLDOUT_GUARD_HP_SHARE);
        player = holdoutStageSettled(first.player, 1, 0, true, NOW + 3);
        const second = must(holdoutStageStarted(player, bare, 1, 1, NOW + 4));
        assert.equal(second.spec.hpShare, HOLDOUT_GUARD_HP_SHARE * (1 - HOLDOUT_HUNGRY_HP_CUT));
        assert.equal(second.total, HOLDOUT_GATE_GUARDS + 1);
        player = holdoutStageSettled(second.player, 1, 1, true, NOW + 5);
        const boss = must(holdoutStageStarted(player, bare, 1, 2, NOW + 6));
        assert.equal(boss.spec.kind, 'boss');
        assert.equal(boss.spec.forms?.phases.length, 2);
    });

    it('ends on a lost fight, with a wait before the next', () => {
        const holdout = fresh();
        let player = must(holdoutAssaultStart(newHoldoutPlayer(holdout.id), holdout, NOW)).player;
        player = holdoutStageSettled(must(holdoutStageStarted(player, holdout, 1, 0, NOW)).player, 1, 0, false, NOW + 9);
        assert.equal(player.assault, null);
        assert.equal(player.tally.stages, 0);
        assert.equal(player.assaultLockedUntil, NOW + 9 + HOLDOUT_ASSAULT_COOLDOWN_MS);
        assert.equal(holdoutAssaultStart(player, holdout, NOW + 10).ok, false);
        const again = must(holdoutAssaultStart(player, holdout, NOW + 9 + HOLDOUT_ASSAULT_COOLDOWN_MS)).player;
        assert.equal(again.assault?.no, 2);
        // The first assault's fight ids are dead.
        assert.equal(holdoutStageStarted(again, holdout, 1, 0, NOW + 9 + HOLDOUT_ASSAULT_COOLDOWN_MS).ok, false);
    });

    it('loses a fight that never reports back, and breaks off an assault left too long', () => {
        const holdout = fresh();
        const begun = must(holdoutAssaultStart(newHoldoutPlayer(holdout.id), holdout, NOW)).player;
        assert.equal(holdoutPlayerSettle(begun, holdout, NOW + HOLDOUT_ASSAULT_TIME_MS - 1), begun);
        const idle = holdoutPlayerSettle(begun, holdout, NOW + HOLDOUT_ASSAULT_TIME_MS);
        assert.equal(idle.assault, null);
        assert.equal(idle.assaultLockedUntil, 0);
        const fighting = must(holdoutStageStarted(begun, holdout, 1, 0, NOW)).player;
        assert.equal(holdoutPlayerSettle(fighting, holdout, NOW + HOLDOUT_FIGHT_MS - 1), fighting);
        const lost = holdoutPlayerSettle(fighting, holdout, NOW + HOLDOUT_FIGHT_MS);
        assert.equal(lost.assault, null);
        assert.equal(lost.assaultLockedUntil, NOW + HOLDOUT_FIGHT_MS + HOLDOUT_ASSAULT_COOLDOWN_MS);
    });
});

describe('the sabotage', () => {
    it('takes no job without a seed, names only the walls in public, and deals the rest from the seed', () => {
        const holdout = fresh();
        const player = newHoldoutPlayer(holdout.id);
        for (const seed of [undefined, '', 'not-a-seed', 12, holdout.id, SECRET, seedOf(0).toUpperCase()]) assert.equal(holdoutSneakAct(player, holdout, 'accept', { defence: 'tower', seed }, NOW).ok, false);
        const jobs = Array.from({ length: 120 }, (_, n) => run(must(holdoutSneakAct(player, holdout, 'accept', { defence: 'tower', seed: seedOf(n) }, NOW)).player));
        for (const [n, job] of jobs.entries()) {
            // The id is one of a few public names for the walls; the seed is the run's key.
            assert.match(job.id, /^holdout-cellar-\d{1,2}$/);
            assert.equal(job.id, holdoutCellarId(seedOf(n)));
            assert.equal(job.key, holdoutCellarKey(seedOf(n)));
            assert.equal(job.id.includes(job.key!.slice(0, 6)), false);
            // The walls and the clutter are the same whoever's seed it is: the browser draws them from the public name alone.
            assert.deepEqual(infilLayout(job.id, job.key).floor, infilLayout(job.id).floor);
            assert.deepEqual(infilLayout(job.id, job.key).features, infilLayout(job.id).features);
        }
        assert.ok(new Set(jobs.map((job) => job.id)).size <= HOLDOUT_CELLAR_FLOORS);
        // Which room holds the key, and where the sentries stand, come from the seed: jobs with the same walls differ.
        const drawn = Array.from({ length: 1500 }, (_, n) => ({ id: holdoutCellarId(seedOf(n)), key: holdoutCellarKey(seedOf(n)) }));
        const keyRooms = new Map<string, Set<number>>();
        for (const { id, key } of drawn) keyRooms.set(id, (keyRooms.get(id) ?? new Set()).add(infilLayout(id, key).key));
        assert.equal(keyRooms.size, HOLDOUT_CELLAR_FLOORS);
        // And the walls' public name does not give the key room away.
        for (const [id, rooms] of keyRooms) assert.equal(rooms.size, 2, id);
        const sameWalls = drawn.flatMap(({ id }, n) => id === drawn[0]!.id ? [run(must(holdoutSneakAct(player, holdout, 'accept', { defence: 'tower', seed: seedOf(n) }, NOW)).player)] : []);
        assert.ok(sameWalls.length > 8);
        assert.ok(new Set(sameWalls.map((job) => job.guards.map((guard) => guard.pos).join(','))).size > sameWalls.length / 2);
        // The same seed is the same job, whatever the holdout, the defence or the player.
        const other = run(must(holdoutSneakAct(newHoldoutPlayer('ffffff'), fresh('ffffff'), 'accept', { defence: 'supply', seed: seedOf(0) }, NOW)).player);
        assert.deepEqual(other.guards, jobs[0]!.guards);
    });

    it('builds the job in the holdout\'s sector, and going in is what uses an attempt', () => {
        const holdout = fresh();
        const player = newHoldoutPlayer(holdout.id);
        assert.equal(holdoutSneakAct(player, holdout, 'accept', { defence: 'moat', seed: SEED }, NOW).ok, false);
        assert.equal(holdoutSneakAct(player, holdout, 'enter', {}, NOW).ok, false);
        const briefed = must(holdoutSneakAct(player, holdout, 'accept', { defence: 'powder', seed: SEED }, NOW)).player;
        assert.equal(run(briefed).sector, holdout.sector);
        assert.equal(run(briefed).status, 'briefed');
        assert.equal(run(briefed).key, holdoutCellarKey(SEED));
        assert.equal(briefed.job?.attempt, 0);
        assert.ok(run(briefed).expiresAt <= holdout.endsAt);
        assert.equal(briefed.attempts, 0);
        assert.equal(holdoutSneakAct(briefed, holdout, 'accept', { defence: 'tower', seed: SEED }, NOW).ok, false);
        // Walking away before going in costs nothing.
        const left = must(holdoutSneakAct(briefed, holdout, 'abandon', {}, NOW)).player;
        assert.equal(left.attempts, 0);
        assert.equal(left.sneakLockedUntil, 0);
        const inside = must(holdoutSneakAct(briefed, holdout, 'enter', {}, NOW)).player;
        assert.equal(inside.attempts, 1);
        assert.equal(run(inside).status, 'inside');
        // The assault waits for the sabotage, and the other way round.
        assert.equal(holdoutAssaultStart(inside, holdout, NOW).ok, false);
        const assaulting = must(holdoutAssaultStart(player, holdout, NOW)).player;
        assert.equal(holdoutSneakAct(assaulting, holdout, 'accept', { defence: 'tower', seed: SEED }, NOW).ok, false);
    });

    it('counts double for a ledger carried out unseen', () => {
        const holdout = fresh();
        const atExit = ghostToExit(holdout, newHoldoutPlayer(holdout.id), 'ann', 'tower');
        assert.equal(run(atExit).spotted, 0);
        assert.equal(atExit.tally.jobs, 0);
        const out = must(holdoutSneakAct(atExit, holdout, 'extract', {}, NOW)).player;
        assert.equal(run(out).status, 'done');
        assert.equal(run(out).rating, 'ghost');
        assert.deepEqual(out.tally, tally({ sabotage: { tower: HOLDOUT_GHOST_SABOTAGE }, jobs: 1 }));
        assert.equal(out.sneakLockedUntil, 0);
        // The job is over: nothing more can be done with it, and nothing is counted twice.
        assert.equal(holdoutSneakAct(out, holdout, 'extract', {}, NOW).ok, false);
        assert.equal(holdoutPlayerSettle(out, holdout, NOW + 99 * 60_000), out);
    });

    it('counts once for a ledger carried out after being seen', () => {
        const holdout = fresh();
        const atExit = ghostToExit(holdout, newHoldoutPlayer(holdout.id), 'ann', 'supply');
        const seen: HoldoutPlayer = { ...atExit, job: { ...atExit.job!, run: { ...run(atExit), spotted: 1 } } };
        const out = must(holdoutSneakAct(seen, holdout, 'extract', {}, NOW)).player;
        assert.equal(run(out).rating, 'quiet');
        assert.equal(out.tally.sabotage.supply, HOLDOUT_SEEN_SABOTAGE);
    });

    /** A player inside, standing on the key-room sentry's round with every other sentry down, then one wait. */
    function caught(holdout: Holdout, from = newHoldoutPlayer(holdout.id), now = NOW): HoldoutPlayer {
        let player = must(holdoutSneakAct(from, holdout, 'accept', { defence: 'tower', seed: SEED }, now)).player;
        player = must(holdoutSneakAct(player, holdout, 'enter', {}, now)).player;
        player = { ...player, job: { ...player.job!, run: { ...run(player), pos: run(player).guards[0]!.pos, guards: run(player).guards.map((guard) => guard.id === 0 ? guard : { ...guard, down: true }) } } };
        player = must(holdoutSneakAct(player, holdout, 'step', { dx: 0, dy: 0 }, now)).player;
        assert.equal(run(player).status, 'fight');
        return player;
    }

    it('locks the player out after a lost cellar fight, and lets a won one carry on', () => {
        const holdout = fresh();
        const held = caught(holdout);
        const source = parseHoldoutFightSource(holdoutSneakSource(holdout.id, held.job!.attempt, run(held)));
        assert.deepEqual(source, { type: 'sneak', id: holdout.id, job: 0, fight: 0 });
        // Another attempt's result, or a stale fight, changes nothing.
        assert.equal(holdoutSneakFightSettled(held, 1, 0, false, NOW), held);
        assert.equal(holdoutSneakFightSettled(held, 0, 1, false, NOW), held);

        const won = holdoutSneakFightSettled(held, 0, 0, true, NOW + 5);
        assert.equal(run(won).status, 'inside');
        assert.equal(won.sneakLockedUntil, 0);

        const lost = holdoutSneakFightSettled(held, 0, 0, false, NOW + 5);
        assert.equal(run(lost).status, 'failed');
        assert.equal(lost.sneakLockedUntil, NOW + 5 + HOLDOUT_SNEAK_LOCKOUT_MS);
        assert.equal(lost.tally.jobs, 0);
        const early = holdoutSneakAct(lost, holdout, 'accept', { defence: 'tower', seed: seedOf(7) }, NOW + 6);
        assert.equal(early.ok, false);
        assert.match((early as { error: string }).error, /on alert/);
        // After the wait the next attempt is a new job, numbered after the last.
        const next = must(holdoutSneakAct(lost, holdout, 'accept', { defence: 'tower', seed: seedOf(7) }, NOW + 5 + HOLDOUT_SNEAK_LOCKOUT_MS)).player;
        assert.equal(next.job?.attempt, 1);
        assert.equal(run(next).key, holdoutCellarKey(seedOf(7)));
    });

    it('allows only so many attempts on one holdout', () => {
        const holdout = fresh();
        let player = newHoldoutPlayer(holdout.id);
        for (let attempt = 0; attempt < HOLDOUT_SNEAK_ATTEMPTS; attempt += 1) {
            player = must(holdoutSneakAct(player, holdout, 'accept', { defence: 'tower', seed: SEED }, NOW)).player;
            player = must(holdoutSneakAct(player, holdout, 'enter', {}, NOW)).player;
            player = must(holdoutSneakAct(player, holdout, 'abandon', {}, NOW)).player;
        }
        assert.equal(player.attempts, HOLDOUT_SNEAK_ATTEMPTS);
        const refused = holdoutSneakAct(player, holdout, 'accept', { defence: 'tower', seed: SEED }, NOW);
        assert.equal(refused.ok, false);
        assert.match((refused as { error: string }).error, /every attempt/);
    });

    it('refuses a defence that has fallen, and ends every job when the holdout is over', () => {
        const holdout = fresh();
        const noTower: Holdout = { ...holdout, fallen: { ...holdout.fallen, tower: NOW } };
        assert.equal(holdoutSneakAct(newHoldoutPlayer(holdout.id), noTower, 'accept', { defence: 'tower', seed: SEED }, NOW).ok, false);
        const inside = must(holdoutSneakAct(must(holdoutSneakAct(newHoldoutPlayer(holdout.id), holdout, 'accept', { defence: 'powder', seed: SEED }, NOW)).player, holdout, 'enter', {}, NOW)).player;
        const fallen: Holdout = { ...holdout, status: 'fallen', endedAt: NOW + 1 };
        assert.equal(holdoutSneakAct(inside, fallen, 'step', { dx: 0, dy: 0 }, NOW + 2).ok, false);
        const settled = holdoutPlayerSettle(inside, fallen, NOW + 2);
        assert.equal(run(settled).status, 'abandoned');
        assert.equal(settled.sneakLockedUntil, 0);
        assert.equal(holdoutSneakAct(newHoldoutPlayer(holdout.id), fallen, 'accept', { defence: 'powder', seed: SEED }, NOW + 2).ok, false);
        assert.equal(holdoutAssaultStart(newHoldoutPlayer(holdout.id), fallen, NOW + 2).ok, false);
    });

    it('fails a job that runs out of time without a lockout, and a cellar fight never finished with one', () => {
        const holdout = fresh();
        const inside = must(holdoutSneakAct(must(holdoutSneakAct(newHoldoutPlayer(holdout.id), holdout, 'accept', { defence: 'powder', seed: SEED }, NOW)).player, holdout, 'enter', {}, NOW)).player;
        const late = holdoutPlayerSettle(inside, holdout, run(inside).expiresAt);
        assert.equal(run(late).status, 'failed');
        assert.equal(late.sneakLockedUntil, 0);
        const held = caught(holdout);
        const until = run(held).fight!.until;
        const dropped = holdoutPlayerSettle(held, holdout, until);
        assert.equal(run(dropped).status, 'failed');
        assert.equal(dropped.sneakLockedUntil, until + HOLDOUT_SNEAK_LOCKOUT_MS);
    });
});

describe('the pay and the view', () => {
    it('splits the full pay by what a player did, each part with its own ceiling', () => {
        assert.equal(holdoutShare(undefined), 0);
        assert.equal(holdoutShare(tally()), 0);
        assert.equal(holdoutShare(tally({ sabotage: { tower: 2 } })), 2 * HOLDOUT_PAY_PER_SABOTAGE);
        assert.equal(holdoutShare(tally({ sabotage: { tower: 2, powder: 2, supply: 2 } })), HOLDOUT_PAY_SABOTAGE_CAP);
        assert.equal(holdoutShare(tally({ stages: 2 })), 2 * HOLDOUT_PAY_PER_STAGE);
        assert.equal(holdoutShare(tally({ stages: 40 })), HOLDOUT_PAY_STAGE_CAP);
        assert.equal(holdoutShare(tally({ bossWins: 3 })), HOLDOUT_PAY_BOSS);
        assert.equal(holdoutShare(tally({ sabotage: { tower: 9 }, stages: 40, bossWins: 1 })), 1);
        assert.ok(HOLDOUT_PAY_SABOTAGE_CAP + HOLDOUT_PAY_STAGE_CAP + HOLDOUT_PAY_BOSS <= 1 + 1e-9);
    });

    it('pays in full when it falls, in part when the time runs out, and nothing while it stands or when it is called off', () => {
        const standing = holdoutCredit(fresh(), 'ann', tally({ sabotage: { tower: 2 }, stages: 2 }), NOW);
        const share = 2 * HOLDOUT_PAY_PER_SABOTAGE + 2 * HOLDOUT_PAY_PER_STAGE;
        assert.deepEqual(holdoutReward(standing, 'ann', 1000), { ryo: 0, draws: 0 });
        const fallen: Holdout = { ...standing, status: 'fallen' };
        assert.equal(holdoutPaidShare(fallen, 'ann'), share);
        assert.deepEqual(holdoutReward(fallen, 'ann', 1000), { ryo: Math.round(1000 * share), draws: Math.max(1, Math.round(HOLDOUT_RESOURCE_DRAWS * share)) });
        const expired = holdoutTimedOut(standing, standing.endsAt);
        assert.equal(holdoutReward(expired, 'ann', 1000).ryo, Math.round(1000 * share * HOLDOUT_TIMEOUT_SHARE));
        assert.deepEqual(holdoutReward({ ...standing, status: 'stopped' }, 'ann', 1000), { ryo: 0, draws: 0 });
        assert.deepEqual(holdoutReward(fallen, 'nobody', 1000), { ryo: 0, draws: 0 });
    });

    it('shows the defences, the assault as it would be now, the player\'s own part and the time left', () => {
        const holdout = holdoutCredit(fresh(), 'ben', tally({ sabotage: { tower: HOLDOUT_SABOTAGE_NEEDED + 3 }, jobs: 3 }), NOW);
        const player = newHoldoutPlayer(holdout.id);
        const view = holdoutView(holdout, player, { slug: 'ann', here: true, fullRyo: 1000 }, NOW + 60_000);
        assert.equal(view.leftMs, HOLDOUT_OPEN_MS - 60_000);
        assert.deepEqual(view.defences.map((defence) => [defence.id, defence.standing, defence.points]), [['tower', false, HOLDOUT_SABOTAGE_NEEDED], ['powder', true, 0], ['supply', true, 0]]);
        assert.equal(view.defences[0]!.effect, holdoutDefenceEffect('tower', false));
        assert.deepEqual(view.plan.stages.map((stage) => stage.kind), ['gate', 'gate', 'boss']);
        assert.equal(view.plan.bossForms, 3);
        assert.equal(view.plan.hungry, false);
        assert.equal(view.me.attemptsLeft, HOLDOUT_SNEAK_ATTEMPTS);
        assert.equal(view.me.share, 0);
        assert.equal(view.sneak, null);
        assert.equal(view.assault, null);
        assert.equal(view.paid, null);
        // Nobody else's tally is in what one player is sent.
        assert.equal(JSON.stringify(view).includes('ben'), false);
    });

    it('shows the sabotage under way with this event\'s own fight id, and the assault\'s next fight', () => {
        const holdout = fresh();
        const inside = must(holdoutSneakAct(must(holdoutSneakAct(newHoldoutPlayer(holdout.id), holdout, 'accept', { defence: 'powder', seed: SEED }, NOW)).player, holdout, 'enter', {}, NOW)).player;
        const sneaking = holdoutView(holdout, inside, { slug: 'ann', here: true, fullRyo: 1000 }, NOW);
        assert.equal(sneaking.sneak?.live, true);
        assert.equal(sneaking.sneak?.defence, 'powder');
        assert.equal(sneaking.sneak?.run.status, 'inside');
        assert.equal(sneaking.me.attemptsLeft, HOLDOUT_SNEAK_ATTEMPTS - 1);
        // The view never carries a sentry the player cannot see, nor the rounds, nor the seed of the cellars.
        const sent = JSON.stringify(sneaking);
        assert.equal(sent.includes('"lanes"'), false);
        assert.equal(sent.includes(run(inside).key!), false);
        assert.equal(sent.includes(SECRET), false);
        assert.equal(sent.includes('"key":"'), false);
        assert.equal(sneaking.sneak?.run.id, holdoutCellarId(SEED));
        const held: HoldoutPlayer = { ...inside, job: { ...inside.job!, run: { ...run(inside), pos: run(inside).guards[0]!.pos, status: 'fight', fight: { guard: 0, until: NOW + 1000 } } } };
        assert.equal(holdoutView(holdout, held, { slug: 'ann', here: true, fullRyo: 0 }, NOW).sneak?.run.fight?.sourceId, holdoutSneakSource(holdout.id, 0, run(held)));

        let player = must(holdoutAssaultStart(newHoldoutPlayer(holdout.id), holdout, NOW)).player;
        player = holdoutStageSettled(must(holdoutStageStarted(player, holdout, 1, 0, NOW)).player, 1, 0, true, NOW);
        const view = holdoutView(holdout, player, { slug: 'ann', here: true, fullRyo: 1000 }, NOW);
        assert.deepEqual(view.assault?.next, { sourceId: holdoutStageSource(holdout.id, 1, 1), kind: 'gate', name: 'Stockade Gate Guard' });
        assert.equal(view.assault?.index, 1);
        assert.equal(view.assault?.total, HOLDOUT_GATE_GUARDS + HOLDOUT_TOWER_LOOKOUTS + 1);
        assert.equal(view.assault?.fighting, false);
        assert.equal(view.me.stages, 1);
        assert.equal(view.me.ryoIfFallen, Math.round(1000 * HOLDOUT_PAY_PER_STAGE));
        assert.equal(view.me.ryoIfExpired, Math.round(1000 * HOLDOUT_PAY_PER_STAGE * HOLDOUT_TIMEOUT_SHARE));
    });
});
