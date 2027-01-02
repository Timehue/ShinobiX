import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { validateBossTransformationPlan } from './boss-transformations.js';
import { merchantNeighbours } from './merchant-run.js';
import { CASTLE_SECTORS, VILLAGE_OUTSKIRTS } from './sector-geo.js';
import {
    MASTERS, MASTER_FIGHTS_PER_DAY, MASTER_FIGHT_MS, MASTER_HALT_SHARE, MASTER_IDS, MASTER_LAST_STAT_BONUS, MASTER_MATCHES_PER_DAY, MASTER_MIN_OPENING, MASTER_MOVE_MS, MASTER_OPEN_MS,
    MASTER_PAY_FLOOR, MASTER_PAY_PER_LOSS, MASTER_PAY_STRONG, MASTER_PAY_WEAK, MASTER_RESOURCE_DRAWS, MASTER_ROAD_STAT_BONUS, MASTER_SECTORS, MASTER_STRONG_TABLE_WEAR, MASTER_TABLES,
    MASTER_TABLE_HEAL, MASTER_TABLE_HEAL_CAP, MASTER_WEAK_TABLE_WEAR,
    masterBoutSettle, masterFightSettled, masterFightSource, masterFightSpec, masterFightStarted, masterFightsLeft, masterMatchReleased, masterMatchSettled, masterMatchStarted, masterMatchesLeft,
    masterOpening, masterPayShare, masterPlan, masterReward, masterRoads, masterStrongAt, masterView, masterWalked, newMasterBout, newWanderingMaster, parseMasterFightSource,
    type MasterBout, type MasterDraw, type MasterId, type MasterResult, type MasterTable, type WanderingMaster,
} from './wandering-master.js';

const NOW = Date.UTC(2027, 0, 10, 6);
const SECRET = '0123456789abcdef0123456789abcdef';
const draw: MasterDraw = (what, count) => parseInt(createHash('sha256').update(`${SECRET}:${what}`).digest('hex').slice(0, 12), 16) % count;
const fresh = (input: Partial<Parameters<typeof newWanderingMaster>[0]> = {}): WanderingMaster => newWanderingMaster({ id: 'abcdef0123456789', secret: SECRET, now: NOW, draw, ...input })!;
const must = (result: MasterResult): MasterBout => { assert.equal(result.ok, true, JSON.stringify(result)); return (result as { bout: MasterBout }).bout; };
const bout = (who: MasterId = 'genzo'): MasterBout => newMasterBout({ id: 'abcdef0123456789', who }, NOW);
const fight = (from: MasterBout, won: boolean, left = 1, now = NOW): MasterBout => masterFightSettled(must(masterFightStarted(from, from.fightNo, now)), from.fightNo, won, left);
const play = (from: MasterBout, table: MasterTable, outcome: 'won' | 'lost' | 'draw'): MasterBout => masterMatchSettled(must(masterMatchStarted(from, table, 'match-id', NOW)), 'match-id', outcome);
const other = (table: MasterTable): MasterTable => table === 'cards' ? 'pets' : 'cards';
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`);

describe('the master on the road', () => {
    it('stands only in open wild land that has a road to more of it', () => {
        assert.ok(MASTER_SECTORS.length > 10);
        const gates = new Set(Object.values(VILLAGE_OUTSKIRTS));
        for (const sector of MASTER_SECTORS) {
            assert.equal(gates.has(sector) || (CASTLE_SECTORS as readonly number[]).includes(sector), false, `sector ${sector}`);
            assert.ok(masterRoads(sector).length > 0);
        }
        assert.equal(newWanderingMaster({ id: 'a', secret: SECRET, now: NOW, draw, sector: [...gates][0] }), null);
        assert.equal(newWanderingMaster({ id: 'a', secret: SECRET, now: NOW, draw, who: 'nobody' }), null);
        assert.equal(newWanderingMaster({ id: 'a', secret: 'short', now: NOW, draw }), null);
    });

    it('moves on by road, one sector at a time, and goes home when his time is up', () => {
        let master = fresh();
        assert.equal(masterWalked(master, NOW + MASTER_MOVE_MS - 1, draw), master);
        for (let hop = 1; hop <= 30; hop += 1) {
            const next = masterWalked(master, NOW + hop * MASTER_MOVE_MS, draw);
            assert.equal(next.hops, hop);
            assert.ok(merchantNeighbours(master.sector).includes(next.sector));
            if (masterRoads(master.sector).length > 1) assert.notEqual(next.sector, master.from);
            master = next;
        }
        // Looking late gives the same road as looking all the way along.
        assert.deepEqual(masterWalked(fresh(), NOW + 30 * MASTER_MOVE_MS, draw), master);
        const home = masterWalked(master, NOW + MASTER_OPEN_MS, draw);
        assert.equal(home.status, 'gone');
        assert.equal(home.endedAt, NOW + MASTER_OPEN_MS);
        assert.equal(masterWalked(home, NOW + 10 * MASTER_OPEN_MS, draw), home);
    });
});

describe('the road fight', () => {
    it('is fought from full health down to the halt, and a win sits him down', () => {
        assert.equal(masterOpening(bout()), 1 - MASTER_HALT_SHARE);
        const sealed = must(masterFightStarted(bout(), 0, NOW));
        const spec = masterFightSpec(sealed);
        assert.deepEqual([spec.stage, spec.statBonus, spec.hpShare, spec.bossTransformation], ['road', MASTER_ROAD_STAT_BONUS, 1 - MASTER_HALT_SHARE, undefined]);
        const sat = masterFightSettled(sealed, 0, true, 0);
        assert.deepEqual([sat.stage, sat.share, sat.fightNo], ['halt', MASTER_HALT_SHARE, 1]);
        assert.equal(masterFightStarted(sat, 1, NOW).ok, false);
    });

    it('carries his health out of a lost fight and into the next one', () => {
        const once = fight(bout(), false, 0.5);
        near(once.share, MASTER_HALT_SHARE + (1 - MASTER_HALT_SHARE) * 0.5);
        near(masterOpening(once), (1 - MASTER_HALT_SHARE) * 0.5);
        const twice = fight(once, false, 0.5);
        near(masterOpening(twice), Math.max(MASTER_MIN_OPENING, (1 - MASTER_HALT_SHARE) * 0.25));
        assert.equal(twice.fightsLost, 2);
        // Never below a fight worth having, and never healthier than he was.
        const worn = fight(twice, false, 0.01);
        assert.equal(masterOpening(worn), MASTER_MIN_OPENING);
        assert.equal(fight(worn, false, 1).share, worn.share);
        assert.equal(fight(once, false, 7).share, once.share);
        assert.equal(fight(once, false, Number.NaN).share, once.share);
    });

    it('is the same fight when asked for again, and only the one under way can be settled', () => {
        const sealed = must(masterFightStarted(bout(), 0, NOW));
        assert.equal(must(masterFightStarted(sealed, 0, NOW + 5)), sealed);
        assert.equal(sealed.fightsToday, 1);
        assert.equal(masterFightStarted(bout(), 3, NOW).ok, false);
        assert.equal(masterFightSettled(sealed, 1, true, 0), sealed);
        const lost = masterFightSettled(sealed, 0, false, 0.4);
        assert.equal(masterFightSettled(lost, 0, true, 0), lost);
    });

    it('is limited by the day, and a fight nobody finished is lost with nothing carried', () => {
        let mine = bout();
        for (let n = 0; n < MASTER_FIGHTS_PER_DAY; n += 1) mine = fight(mine, false, 1);
        assert.equal(masterFightsLeft(mine), 0);
        assert.equal(masterFightStarted(mine, mine.fightNo, NOW).ok, false);
        const tomorrow = masterBoutSettle(mine, NOW + 24 * 60 * 60_000);
        assert.equal(masterFightsLeft(tomorrow), MASTER_FIGHTS_PER_DAY);
        assert.equal(tomorrow.share, mine.share);
        const left = masterBoutSettle(must(masterFightStarted(bout(), 0, NOW)), NOW + MASTER_FIGHT_MS);
        assert.deepEqual([left.fight, left.fightNo, left.fightsLost, left.share], [null, 1, 1, 1]);
        assert.equal(masterBoutSettle(left, NOW + MASTER_FIGHT_MS), left);
    });
});

describe('the halt', () => {
    const halted = (who: MasterId = 'genzo') => fight(bout(who), true);

    it('wears him down more at his strong table, and costs him his last form there', () => {
        for (const who of MASTER_IDS) {
            const { strong } = MASTERS[who];
            const hard = play(halted(who), strong, 'won'), easy = play(halted(who), other(strong), 'won');
            near(hard.share, MASTER_HALT_SHARE - MASTER_STRONG_TABLE_WEAR);
            near(easy.share, MASTER_HALT_SHARE - MASTER_WEAK_TABLE_WEAR);
            assert.deepEqual([hard.stage, hard.settled, easy.stage, easy.settled], ['last', strong, 'last', other(strong)]);
            const a = masterFightSpec(hard), b = masterFightSpec(easy);
            assert.equal(a.statBonus, MASTER_LAST_STAT_BONUS);
            assert.ok(a.hpShare < b.hpShare);
            assert.equal(a.bossTransformation!.phases.length, 1);
            assert.equal(b.bossTransformation!.phases.length, 2);
            assert.notEqual(a.bossTransformation!.phases[0]!.cutscene.lines[0], b.bossTransformation!.phases[0]!.cutscene.lines[0]);
        }
    });

    it('gives him health back when he wins, up to a limit, and nothing changes on a draw', () => {
        let mine = halted();
        assert.equal(play(mine, 'pets', 'draw').share, mine.share);
        mine = play(mine, 'cards', 'lost');
        near(mine.share, MASTER_HALT_SHARE + MASTER_TABLE_HEAL);
        for (let day = 1; day < 6; day += 1) mine = play(masterBoutSettle(mine, NOW + day * 24 * 60 * 60_000), 'pets', 'lost');
        near(mine.share, MASTER_TABLE_HEAL_CAP);
        assert.equal(mine.matchesLost, 6);
        assert.equal(mine.stage, 'halt');
        // The rest he got is still on him in the last fight.
        near(masterOpening(play(mine, 'pets', 'won')), MASTER_TABLE_HEAL_CAP - MASTER_WEAK_TABLE_WEAR);
    });

    it('is one match at a time, within the day, and only while he sits', () => {
        assert.equal(masterMatchStarted(bout(), 'cards', 'x', NOW).ok, false);
        const seated = must(masterMatchStarted(halted(), 'cards', 'first', NOW));
        assert.equal(must(masterMatchStarted(seated, 'cards', 'second', NOW)).match!.id, 'first');
        assert.equal(masterMatchStarted(seated, 'pets', 'second', NOW).ok, false);
        assert.equal(masterMatchSettled(seated, 'second', 'won'), seated);
        const released = masterMatchReleased(seated, 'first');
        assert.deepEqual([released.match, released.matchesToday], [null, 0]);
        let mine = halted();
        for (let n = 0; n < MASTER_MATCHES_PER_DAY; n += 1) mine = play(mine, 'cards', 'lost');
        assert.equal(masterMatchesLeft(mine), 0);
        assert.equal(masterMatchStarted(mine, 'pets', 'x', NOW).ok, false);
        assert.equal(masterMatchStarted(play(halted(), 'cards', 'won'), 'pets', 'x', NOW).ok, false);
    });
});

describe('the last fight and the pay', () => {
    it('carries over a loss as the road does, and ends the bout on a win', () => {
        const last = play(fight(bout(), true), 'cards', 'won');
        const lost = fight(last, false, 0.6);
        near(lost.share, last.share * 0.6);
        assert.equal(lost.stage, 'last');
        const beaten = fight(lost, true, 0);
        assert.deepEqual([beaten.stage, beaten.share], ['beaten', 0]);
        assert.equal(masterFightStarted(beaten, beaten.fightNo, NOW).ok, false);
        assert.deepEqual(masterReward(lost, 1000), { ryo: 0, draws: 0 });
        assert.equal(masterReward(beaten, 1000).ryo, Math.round(1000 * (MASTER_PAY_STRONG - MASTER_PAY_PER_LOSS)));
    });

    it('pays the strong table more, and each loss less, down to a floor', () => {
        const clean = { who: 'genzo' as const, fightsLost: 0, matchesLost: 0 };
        assert.equal(masterPayShare(clean, true), MASTER_PAY_STRONG);
        assert.equal(masterPayShare(clean, false), MASTER_PAY_WEAK);
        near(masterPayShare({ ...clean, fightsLost: 1, matchesLost: 1 }, true), MASTER_PAY_STRONG - 2 * MASTER_PAY_PER_LOSS);
        assert.equal(masterPayShare({ ...clean, fightsLost: 90 }, true), MASTER_PAY_FLOOR);
        const best = fight(play(fight(bout(), true), MASTERS.genzo.strong, 'won'), true);
        assert.deepEqual(masterReward(best, 1000), { ryo: 1000 * MASTER_PAY_STRONG, draws: MASTER_RESOURCE_DRAWS });
    });
});

describe('the words and the plans', () => {
    it('every plan is one the engine accepts', () => {
        for (const who of MASTER_IDS) for (const table of MASTER_TABLES) assert.deepEqual(validateBossTransformationPlan(masterPlan(who, table)), [], `${who} ${table}`);
    });

    it('names every fight without the secret, and reads only its own names', () => {
        assert.deepEqual(parseMasterFightSource(masterFightSource('abcdef0123456789', 12)), { id: 'abcdef0123456789', no: 12 });
        for (const bad of ['', 'mast-abc:1', 'hold-abcdef0123456789:0:0', 'mast-abcdef0123456789', 'mast-abcdef0123456789:x']) assert.equal(parseMasterFightSource(bad), null);
    });

    it('shows a hint for each table and never says which is the strong one before it is settled', () => {
        const master = fresh({ who: 'rokuro' });
        const view = masterView(master, fight(newMasterBout(master, NOW), true), { here: true, fullRyo: 1000 }, NOW);
        assert.deepEqual(view.me.tables!.map((entry) => entry.table), ['cards', 'pets']);
        assert.equal(new Set(view.me.tables!.map((entry) => entry.hint)).size, 2);
        const sent = JSON.stringify(view);
        assert.equal(sent.includes(SECRET), false);
        assert.equal(/"(secret|strong|from|who)":/.test(sent), false);
        assert.ok(view.me.ryoStrong > view.me.ryoWeak);
        const after = masterView(master, play(fight(newMasterBout(master, NOW), true), 'pets', 'won'), { here: true, fullRyo: 1000 }, NOW);
        assert.deepEqual(after.me.settled, { table: 'pets', strong: true });
        assert.equal(after.me.fight!.forms.length, 1);
    });

    it('is written in whole sentences with no dashes', () => {
        const words = MASTER_IDS.flatMap((who) => [MASTERS[who].style, MASTERS[who].greeting, MASTERS[who].halt, ...Object.values(MASTERS[who].hints),
            ...MASTER_TABLES.flatMap((table) => masterPlan(who, table).phases.flatMap((phase) => [phase.summary, ...phase.cutscene.lines, (phase.mechanic as { tell: string }).tell]))]);
        for (const line of words) {
            assert.match(line, /[.!?]$/);
            assert.doesNotMatch(line, /[–—]| - /);
        }
        assert.equal(MASTER_IDS.some((who) => masterStrongAt(who, 'cards')) && MASTER_IDS.some((who) => masterStrongAt(who, 'pets')), true);
    });
});
