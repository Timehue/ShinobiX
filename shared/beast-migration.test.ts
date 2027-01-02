import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { merchantNeighbours } from './merchant-run.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';
import {
    MIGRATION_ALARM_BOLT, MIGRATION_BAITS, MIGRATION_BEASTS, MIGRATION_BEATS, MIGRATION_FACE_MS, MIGRATION_GRADES, MIGRATION_HABITS, MIGRATION_HOP_MS, MIGRATION_KINDS, MIGRATION_MOVES,
    MIGRATION_NOTES, MIGRATION_OPENING_AT, MIGRATION_OPENING_FIGHT, MIGRATION_READS, MIGRATION_SIGNS, MIGRATION_STALK_MS, MIGRATION_STALKS, MIGRATION_STARTS, MIGRATION_STOPS, MIGRATION_TEMPERS,
    MIGRATION_WARY_ALARM, MIGRATION_WARY_MAX, MIGRATION_WARY_SETTLES,
    applyMigrationOpening, isMigrationRequestId, migrationBeat, migrationCredit, migrationGrade, migrationLeave, migrationOpening, migrationPlayerSettle, migrationSector, migrationSign,
    migrationStalkStart, migrationStatus, migrationThrowNow, migrationThrowOpen, migrationView, migrationWary, newMigration, newMigrationPlayer, planMigrationRoute,
    type Migration, type MigrationHerd, type MigrationKind, type MigrationMove, type MigrationOpening, type MigrationPlayer, type MigrationResult, type MigrationStalk,
} from './beast-migration.js';

const NOW = 1_800_000_000_000;
const herd: MigrationHerd = {
    straggler: { species: 'standard-1', name: 'Straggler', rarity: 'standard' }, grown: { species: 'rare-1', name: 'Grown', rarity: 'rare' }, leader: { species: 'rare-2', name: 'Leader', rarity: 'rare' },
};
const herds = Array.from({ length: MIGRATION_STOPS }, () => herd);
const fresh = (id = 'abcdef0123456789'): Migration => newMigration({ id, now: NOW, herds })!;
/** A stand-in for the server's dice: every roll comes from the key. */
const dice = (seed: number | string) => {
    const key = createHash('sha256').update(`key:${seed}`).digest('hex').slice(0, 32);
    return { key, roll: (label: string) => createHash('sha256').update(`${key}:${label}`).digest().readUInt32BE(0) / 2 ** 32 };
};
const must = (result: MigrationResult): MigrationPlayer => { if (!result.ok) assert.fail(result.error); return result.player; };
const HERD = fresh();
const start = (kind: MigrationKind, seed: number | string = 0, migration = HERD) => must(migrationStalkStart(newMigrationPlayer(migration.id), migration, kind, dice(seed), NOW));
const beat = (player: MigrationPlayer, move: MigrationMove) => must(migrationBeat(player, move, player.stalk!.history.length));
const answer = (stalk: MigrationStalk, grade: 'quiet' | 'startled') =>
    MIGRATION_MOVES.find((move) => migrationGrade(stalk.temper, stalk.signs[stalk.history.length]!, move) === grade && (move !== 'bait' || stalk.baits > 0));

describe('the herd', () => {
    it('crosses connected wild sectors, none twice and none a village gate', () => {
        assert.ok(MIGRATION_STARTS.length > 10);
        const gates = Object.values(VILLAGE_OUTSKIRTS);
        for (let i = 0; i < 60; i += 1) {
            const route = planMigrationRoute(`herd${i}`)!;
            assert.equal(new Set(route).size, MIGRATION_STOPS);
            route.forEach((sector, at) => {
                assert.equal(gates.includes(sector), false);
                if (at) assert.ok(merchantNeighbours(route[at - 1]!).includes(sector));
            });
        }
        assert.equal(planMigrationRoute('herd', MIGRATION_STARTS[2])![0], MIGRATION_STARTS[2]);
        assert.equal(planMigrationRoute('herd', gates[0]), null);
        assert.equal(newMigration({ id: 'x', now: NOW, herds, sector: gates[0] }), null);
    });

    it('walks by the clock and is gone after its last stop', () => {
        const migration = fresh();
        for (let hop = 0; hop < MIGRATION_STOPS; hop += 1) {
            assert.equal(migrationSector(migration, NOW + hop * MIGRATION_HOP_MS), migration.route[hop]);
            const view = migrationView(migration, newMigrationPlayer(migration.id), { here: () => true, seals: 0 }, NOW + hop * MIGRATION_HOP_MS);
            assert.deepEqual([view.sector, view.next, view.leavesInMs], [migration.route[hop], migration.route[hop + 1] ?? null, MIGRATION_HOP_MS]);
        }
        assert.equal(migrationStatus(migration, NOW + MIGRATION_STOPS * MIGRATION_HOP_MS - 1), 'walking');
        assert.equal(migrationStatus(migration, NOW + MIGRATION_STOPS * MIGRATION_HOP_MS), 'gone');
        assert.equal(migrationStatus({ ...migration, stopped: true }, NOW), 'stopped');
    });

    it('grows warier for everyone with each beast that bolts, and settles as it walks', () => {
        const once = migrationCredit(fresh(), 'ann', 1, NOW);
        assert.equal(migrationWary(once, NOW), 1);
        assert.equal(migrationCredit(once, 'ann', 1, NOW), once, 'the same count changes nothing');
        const more = migrationCredit(once, 'ben', 3, NOW);
        assert.equal(migrationWary(more, NOW), 4);
        const next = must(migrationStalkStart(newMigrationPlayer(more.id), more, 'straggler', dice(1), NOW));
        assert.equal(next.stalk!.alarm, MIGRATION_BEASTS.straggler.alarm + 4 * MIGRATION_WARY_ALARM);
        assert.equal(migrationWary(more, NOW + MIGRATION_HOP_MS), 4 - MIGRATION_WARY_SETTLES);
        assert.equal(migrationWary(migrationCredit(more, 'cal', 3, NOW), NOW), MIGRATION_WARY_MAX);
        assert.equal(migrationCredit(more, 'cal', 3, NOW + 99 * MIGRATION_HOP_MS), more);
    });
});

describe('the reads', () => {
    it('gives every sign of every temper one right answer and one it will put up with', () => {
        for (const temper of MIGRATION_TEMPERS) for (const sign of MIGRATION_SIGNS) {
            const grades = MIGRATION_MOVES.map((move) => migrationGrade(temper, sign, move)).sort();
            assert.deepEqual(grades, ['quiet', 'startled', 'startled', 'stirred']);
        }
    });

    it('needs the temper as well as the sign, and no two tempers play alike', () => {
        for (const sign of MIGRATION_SIGNS) assert.ok(new Set(MIGRATION_TEMPERS.map((temper) => MIGRATION_READS[temper][sign].right)).size >= 2, sign);
        for (const a of MIGRATION_TEMPERS) for (const b of MIGRATION_TEMPERS) {
            if (a !== b) assert.ok(MIGRATION_SIGNS.filter((sign) => MIGRATION_READS[a][sign].right !== MIGRATION_READS[b][sign].right).length >= 3, `${a} and ${b}`);
        }
    });

    it('tells the player in words exactly what the table says', () => {
        const signWord = { grazing: /graz|head is down/, staring: /stare/, scenting: /wind/, listening: /listen|a sound/, pawing: /paw/ };
        const moveWord = { creep: /creep/i, freeze: /keep still/i, circle: /circle/i, bait: /lay bait/i };
        for (const temper of MIGRATION_TEMPERS) {
            // The last sentence lists the answers, one clause each.
            const clauses = MIGRATION_NOTES[temper].split('. ').at(-1)!.split(/, (?:and )?/);
            for (const sign of MIGRATION_SIGNS) {
                const clause = clauses.filter((text) => signWord[sign].test(text));
                assert.equal(clause.length, 1, `${temper} ${sign}`);
                assert.match(clause[0]!, moveWord[MIGRATION_READS[temper][sign].right], `${temper} ${sign}`);
            }
        }
    });

    it('shows a beast\'s habits more often than anything else it does', () => {
        for (const temper of MIGRATION_TEMPERS) {
            const seen = new Map<string, number>();
            for (let i = 0; i < 700; i += 1) { const sign = migrationSign(temper, i / 700); seen.set(sign, (seen.get(sign) ?? 0) + 1); }
            assert.equal(seen.size, MIGRATION_SIGNS.length);
            for (const habit of MIGRATION_HABITS[temper]) for (const sign of MIGRATION_SIGNS) if (!MIGRATION_HABITS[temper].includes(sign)) assert.ok(seen.get(habit)! > seen.get(sign)!);
        }
    });
});

describe('the stalk', () => {
    it('closes the gap on right answers and bolts on wrong ones', () => {
        let good = start('straggler');
        const before = good.stalk!;
        good = beat(good, answer(good.stalk!, 'quiet')!);
        assert.equal(good.stalk!.distance, before.distance - MIGRATION_GRADES.quiet.closes);
        assert.ok(good.stalk!.alarm < before.alarm);

        let bad = start('leader');
        while (bad.stalk!.status === 'stalking') bad = beat(bad, answer(bad.stalk!, 'startled')!);
        assert.equal(bad.stalk!.status, 'bolted');
        assert.equal(bad.stalk!.alarm, MIGRATION_ALARM_BOLT);
        assert.equal(bad.bolts, 1);
        assert.equal(bad.stalk!.distance, MIGRATION_BEASTS.leader.distance);
        assert.equal(migrationBeat(bad, 'creep', bad.stalk!.history.length).ok, false);
        assert.equal(migrationThrowNow(bad, 'herd_x', bad.stalk!.history.length, NOW).ok, false);
        // That beast is gone for this player, and the others are not.
        const migration = fresh();
        assert.equal(migrationStalkStart(bad, migration, 'leader', dice(3), NOW).ok, false);
        assert.equal(migrationStalkStart(bad, migration, 'grown', dice(3), NOW).ok, true);
        assert.equal(migrationStalkStart(bad, migration, 'leader', dice(3), NOW + MIGRATION_HOP_MS).ok, true, 'the next sector has its own');
    });

    it('plays a beat sent twice once, and counts the bait', () => {
        let player = start('grown');
        player = beat(player, 'bait');
        assert.equal(migrationBeat(player, 'bait', 0).ok, false);
        assert.equal(migrationThrowNow(player, 'herd_x', 0, NOW).ok, false);
        assert.equal(player.stalk!.baits, MIGRATION_BAITS - 1);
        player = { ...player, stalk: { ...player.stalk!, baits: 0 } };
        assert.equal(migrationBeat(player, 'bait', 1).ok, false);
    });

    it('ends when its time runs out, when it is called off, and after its last beat', () => {
        const migration = fresh(), player = start('straggler');
        assert.equal(migrationPlayerSettle(player, migration, NOW + MIGRATION_STALK_MS - 1), player);
        assert.equal(migrationPlayerSettle(player, migration, NOW + MIGRATION_STALK_MS).stalk!.status, 'lost');
        assert.equal(migrationPlayerSettle(player, { ...migration, stopped: true }, NOW).stalk!.status, 'left');
        assert.equal(must(migrationLeave(player)).stalk!.status, 'left');
        let last = { ...player, stalk: { ...player.stalk!, history: Array(MIGRATION_BEATS - 1).fill({ sign: 'grazing', move: 'creep', grade: 'quiet' }) } } as MigrationPlayer;
        last = beat(last, answer(last.stalk!, 'quiet') ?? 'freeze');
        assert.equal(last.stalk!.status, 'lost');
    });

    it('holds a player to so many stalks, one at a time, and one throw at a time', () => {
        const migration = fresh();
        let player = start('straggler');
        assert.equal(migrationStalkStart(player, migration, 'grown', dice(1), NOW).ok, false);
        player = must(migrationThrowNow(player, 'herd_a', 0, NOW));
        assert.equal(migrationStalkStart(player, migration, 'grown', dice(1), NOW).ok, false);
        assert.equal(migrationThrowOpen(player.thrown, NOW + MIGRATION_FACE_MS), false);
        assert.equal(migrationThrowOpen({ ...player.thrown!, metAt: NOW }, NOW + MIGRATION_FACE_MS), true, 'a beast already met is the capture\'s to finish');
        player = { ...player, thrown: { ...player.thrown!, result: 'lost' } };
        assert.equal(migrationStalkStart(player, migration, 'grown', dice(1), NOW).ok, true);
        assert.equal(migrationStalkStart({ ...player, stalks: MIGRATION_STALKS }, migration, 'grown', dice(1), NOW).ok, false);
        assert.equal(migrationStalkStart(newMigrationPlayer('x'), migration, 'wolf', dice(1), NOW).ok, false);
    });
});

describe('the opening', () => {
    it('is better the closer the player and the calmer the beast, and a throw from the start is a bad one', () => {
        assert.equal(migrationOpening(0, 0), 'asleep');
        assert.equal(migrationOpening(MIGRATION_OPENING_AT.calm.distance, MIGRATION_OPENING_AT.asleep.alarm), 'calm');
        assert.equal(migrationOpening(0, MIGRATION_OPENING_AT.calm.alarm), 'calm');
        assert.equal(migrationOpening(0, MIGRATION_OPENING_AT.wary.alarm), 'wary');
        assert.equal(migrationOpening(0, MIGRATION_OPENING_AT.wary.alarm + 1), 'enraged');
        for (const kind of MIGRATION_KINDS) assert.equal(must(migrationThrowNow(start(kind), 'herd_a', 0, NOW)).thrown!.opening, 'enraged', kind);
    });

    it('sets the beast\'s side of the fight and leaves an ordinary opening ordinary', () => {
        const foe = () => ({ hp: 900, maxHp: 900, attack: 100, spAttack: 80 });
        const opened = (opening: MigrationOpening) => { const pet = foe(); return { pet, resolve: applyMigrationOpening(pet, opening) }; };
        assert.deepEqual(opened('wary'), { pet: foe(), resolve: 100 });
        assert.deepEqual(opened('asleep'), { pet: { ...foe(), hp: Math.round(900 * MIGRATION_OPENING_FIGHT.asleep.hp) }, resolve: MIGRATION_OPENING_FIGHT.asleep.resolve });
        assert.ok(opened('asleep').pet.hp < opened('calm').pet.hp && opened('calm').pet.hp < 900);
        assert.ok(opened('enraged').pet.attack > 100 && opened('enraged').pet.spAttack > 80 && opened('enraged').pet.hp === 900);
        assert.equal(isMigrationRequestId('herd_0123'), true);
        assert.equal(isMigrationRequestId('whistle_0123'), false);
    });
});

describe('the view', () => {
    it('never holds the key, the temper or a sign still to come', () => {
        const migration = fresh();
        for (let seed = 0; seed < 40; seed += 1) {
            let player = start('grown', seed);
            while (player.stalk!.status === 'stalking') {
                const { stalk } = player;
                const view = migrationView(migration, player, { here: () => true, seals: 1 }, NOW);
                const sent = JSON.stringify(view);
                assert.equal(sent.includes(stalk!.key.slice(0, 10)), false);
                assert.equal(/"(key|temper|signs|secret)"/.test(sent), false);
                for (const temper of MIGRATION_TEMPERS) assert.equal(sent.includes(temper), false);
                assert.equal(view.stalk!.sign, stalk!.signs[stalk!.history.length]);
                // A stalk that differs only in what is hidden looks exactly the same.
                const other = { ...player, stalk: { ...stalk!, key: 'f'.repeat(32), temper: MIGRATION_TEMPERS.find((t) => t !== stalk!.temper)!, signs: stalk!.signs.map((sign, at) => at > stalk!.history.length ? 'pawing' as const : sign) } };
                assert.deepEqual(migrationView(migration, other, { here: () => true, seals: 1 }, NOW), view);
                player = beat(player, seed % 2 ? 'freeze' : 'circle');
            }
        }
    });
});

// ─── how well each way of playing does ──────────────────────────────────────

type Read = (stalk: MigrationStalk, roll: (label: string) => number) => MigrationMove;
const allowed = (stalk: MigrationStalk) => MIGRATION_MOVES.filter((move) => move !== 'bait' || stalk.baits > 0);
/** Uses only what is on the screen: the signs seen and how each answer was taken, against the notes. */
const reader: Read = (stalk) => {
    const could = MIGRATION_TEMPERS.filter((temper) => stalk.history.every((past) => migrationGrade(temper, past.sign, past.move) === past.grade));
    const sign = stalk.signs[stalk.history.length]!;
    const worth = (move: MigrationMove) => could.reduce((sum, temper) => sum - MIGRATION_GRADES[migrationGrade(temper, sign, move)].alarm, 0);
    return [...allowed(stalk)].sort((a, b) => worth(b) - worth(a))[0]!;
};
const guesser: Read = (stalk, roll) => { const moves = allowed(stalk); return moves[Math.floor(roll(`guess:${stalk.history.length}`) * moves.length)]!; };
const creeper: Read = () => 'creep';

/** Every player throws by the same sense: at the best opening, or before one more mistake would cost them the one they have. */
function play(kind: MigrationKind, seed: number, read: Read): MigrationOpening | 'none' {
    const rolls = dice(`sim:${seed}`);
    let player = start(kind, `sim:${seed}`);
    for (;;) {
        const stalk = player.stalk!;
        if (stalk.status !== 'stalking') return 'none';
        const now = migrationOpening(stalk.distance, stalk.alarm);
        const slip = stalk.alarm + Math.round(MIGRATION_GRADES.startled.alarm * MIGRATION_BEASTS[kind].nerves);
        const lastBeat = stalk.history.length === MIGRATION_BEATS - 1;
        if (now === 'asleep' || (now !== 'enraged' && (lastBeat || slip > MIGRATION_OPENING_AT[now].alarm))) return now;
        player = beat(player, read(stalk, rolls.roll));
    }
}

describe('reading the beast', () => {
    const RUNS = 4_000;
    const results = Object.fromEntries(Object.entries({ reader, guesser, creeper }).map(([name, read]) => [name, Object.fromEntries(MIGRATION_KINDS.map((kind) => {
        const tally: Record<MigrationOpening | 'none', number> = { asleep: 0, calm: 0, wary: 0, enraged: 0, none: 0 };
        for (let seed = 0; seed < RUNS; seed += 1) tally[play(kind, seed, read)] += 1;
        return [kind, tally];
    }))])) as Record<'reader' | 'guesser' | 'creeper', Record<MigrationKind, Record<MigrationOpening | 'none', number>>>;
    const good = (who: keyof typeof results, kind: MigrationKind) => (results[who][kind].asleep + results[who][kind].calm) / RUNS;
    const none = (who: keyof typeof results, kind: MigrationKind) => results[who][kind].none / RUNS;

    it('clearly beats guessing, and creeping every time mostly fails', (t) => {
        for (const who of ['reader', 'guesser', 'creeper'] as const) for (const kind of MIGRATION_KINDS) {
            t.diagnostic(`${who} ${kind}: ${Object.entries(results[who][kind]).map(([what, count]) => `${what} ${(100 * count / RUNS).toFixed(1)}%`).join(', ')}`);
        }
        for (const kind of MIGRATION_KINDS) {
            assert.ok(good('reader', kind) > 0.6, `${kind}: a good reader mostly gets a good opening (${good('reader', kind)})`);
            assert.ok(good('reader', kind) > good('guesser', kind) + 0.3, `${kind}: reading clearly beats guessing`);
            assert.ok(none('guesser', kind) > 0.1, `${kind}: guessing sometimes loses the beast (${none('guesser', kind)})`);
            assert.ok(none('guesser', kind) > none('reader', kind) * 2);
            assert.ok(good('creeper', kind) < 0.4, `${kind}: always creeping mostly fails (${good('creeper', kind)})`);
        }
        assert.ok(good('reader', 'straggler') > good('reader', 'leader'), 'the leader is the harder stalk');
        assert.ok(good('guesser', 'straggler') > good('guesser', 'leader'));
    });
});
