/**
 * Squad strikes (owner 2026-12-10): bosses that fight more than one player
 * rotate a SOAK (a marked circle whose hit is split among everyone standing in
 * it) and a CHANNEL (a round-long charge the squad breaks with damage or a
 * Stun) into their telegraphed strikes. Solo runs keep the floor's own strike.
 */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { createTowerSession, type TowerActor, type TowerSession, type TowerMap } from './_tower-session.js';
import { FLOOR_CATALOG, type TowerFloor } from './_floor-catalog.js';
import { validateFloor } from './_floor-validate.js';
import { buildTowerEncounter, sealSquadStrikes } from './_encounter.js';
import {
    endTurn, startRound, pickAiAction, activeSquadStrike, creditChannelRestore,
    SOAK_MAX_PCT, CHANNEL_MAX_PCT, BROKEN_CHANNEL_EXPOSE_PCT,
} from './_engine.js';

const MAP: TowerMap = { width: 10, height: 10, blockedTiles: [], hazardTiles: [], objectiveTiles: [] };
const FIGHTER = { specialty: 'Taijutsu', level: 100, stats: { taijutsuOffense: 1200, taijutsuDefense: 1200 } };

function actor(id: string, side: TowerActor['side'], pos: number): TowerActor {
    return {
        id, side, name: id, ownerSlug: side === 'squad' ? id : null, ai: side !== 'squad',
        hp: 4000, maxHp: 4000, chakra: 300, maxChakra: 300, stamina: 300, maxStamina: 300,
        shield: 0, statuses: [], cooldowns: {}, pos, character: { ...FIGHTER },
    };
}
function floor(): TowerFloor {
    return {
        id: 1, name: 'Test', biome: 'forest', objective: 'defeat-boss', roundBudget: 20,
        map: { width: 10, height: 10 }, fieldRule: { kind: 'none' }, enemies: [], firstClearReward: {},
    };
}
/** Three fighters at tiles 44, 45, 54 and the boss far off at tile 9. */
function squadFight(): TowerSession {
    const session = createTowerSession({
        towerId: 't', runId: 'r', floor: 1, seed: 7, partySize: 3, map: MAP, bossId: 'boss',
        actors: [actor('sq-1', 'squad', 44), actor('sq-2', 'squad', 45), actor('sq-3', 'squad', 54), actor('boss', 'enemy', 9)],
        objectiveKind: 'defeat-boss', now: 1000,
    });
    startRound(session);
    return session;
}
const squad = (s: TowerSession) => s.actors.filter(a => a.side === 'squad');
const boss = (s: TowerSession) => s.actors.find(a => a.id === 'boss')!;
function finishRound(session: TowerSession): void {
    session.activeIndex = session.turnQueue.length - 1;
    endTurn(session, floor());
}

describe('soak strike', () => {
    const soak = (s: TowerSession, tiles: number[]) => {
        s.bossStrike = { tiles, round: s.round, pct: 5, kind: 'soak', soakers: 3, center: tiles[0], label: 'crushing mark' };
    };

    it('splits the hit among everyone standing in it', () => {
        const s = squadFight();
        soak(s, [44, 45, 54]);
        finishRound(s);
        for (const a of squad(s)) assert.equal(a.hp, 4000 - 200, `${a.id} takes a third of 15%`);
        assert.ok(s.vfx?.some(p => p.key === 'squadSoakCrush' && p.tiles?.includes(44)), 'the shared hit lands as a painted impact');
    });

    it('a fighter alone in it takes the whole hit, and nobody else is touched', () => {
        const s = squadFight();
        soak(s, [44]);
        finishRound(s);
        assert.equal(squad(s).find(a => a.id === 'sq-1')!.hp, 4000 - 600);
        assert.equal(squad(s).find(a => a.id === 'sq-2')!.hp, 4000);
        assert.equal(squad(s).find(a => a.id === 'sq-3')!.hp, 4000);
    });

    it('nobody in it means it hits the whole squad', () => {
        const s = squadFight();
        soak(s, [0, 1]);
        finishRound(s);
        for (const a of squad(s)) assert.equal(a.hp, 4000 - 600);
        assert.ok(s.log.some(l => l.startsWith('Nobody shares')));
    });

    it('never asks fighters to step off it, and squad AI walks into it', () => {
        const s = squadFight();
        s.round = 3;
        boss(s).character.bossStrike = [{ kind: 'soak', pct: 5, radius: 1, soakers: 3, everyRounds: 3, firstRound: 3 }];
        s.actors.find(a => a.id === 'sq-3')!.pos = 99;
        startRound(s);
        const strike = activeSquadStrike(s, 'soak');
        assert.ok(strike, 'the soak primes on its round');
        for (const t of strike!.tiles) assert.ok(!(s.map.nextRoundHazardTiles ?? []).includes(t), 'a soak tile is not hazard ground');
        const far = s.actors.find(a => a.id === 'sq-3')!;
        far.ai = true;
        s.activeAp = 100;
        const move = pickAiAction(s, far, () => 0.5) as { type: string; tile?: number };
        assert.equal(move.type, 'move');
    });

    it('a Story recruit walks into a soak that still needs fighters, then holds it', () => {
        const s = squadFight();
        const recruit = s.actors.find(a => a.id === 'sq-3')!;
        recruit.ai = true; recruit.ownerSlug = null; recruit.pos = 99;
        recruit.character = { ...FIGHTER, towerGenericAiProfile: 'story-recruit-v1' };
        s.bossStrike = { tiles: [44, 45, 55], round: s.round, pct: 5, kind: 'soak', soakers: 3, center: 44, label: 'crushing mark' };
        s.activeAp = 100; s.actionsThisTurn = 0;
        for (let seed = 1; seed < 6; seed++) {      // skip a hesitating seed
            s.seed = seed;
            const act = pickAiAction(s, recruit, () => 0.5) as { type: string; tile?: number };
            if (act.type === 'wait') continue;
            assert.equal(act.type, 'move');
            assert.ok(act.tile! < 99, 'it steps toward the circle');
            break;
        }
        recruit.pos = 55;
        s.actors.find(a => a.id === 'boss')!.pos = 0;
        const stay = pickAiAction(s, recruit, () => 0.5) as { type: string };
        assert.notEqual(stay.type, 'move', 'inside the circle it does not wander off');
    });

    it('a solo share is capped', () => {
        assert.ok(SOAK_MAX_PCT <= 30);
    });
});

describe('channel', () => {
    const channel = (s: TowerSession) => {
        const b = boss(s);
        s.bossStrike = { tiles: [b.pos], round: s.round, pct: 12, kind: 'channel', center: b.pos, breakHp: 400, hpAtPrime: b.hp + b.shield, label: 'gathering storm' };
    };

    it('unbroken, it hits every fighter wherever they stand', () => {
        const s = squadFight();
        channel(s);
        finishRound(s);
        for (const a of squad(s)) assert.equal(a.hp, 4000 - 480);
        assert.ok(s.log.some(l => l.includes('dealt 0 of the 400 damage')));
        assert.ok(s.vfx?.some(p => p.key === 'squadChannelRelease'));
    });

    it('enough damage this round breaks it and exposes the boss', () => {
        const s = squadFight();
        channel(s);
        boss(s).hp -= 400;
        finishRound(s);
        for (const a of squad(s)) assert.equal(a.hp, 4000);
        const exposed = boss(s).statuses.find(st => st.source === 'Broken channel');
        assert.equal(exposed?.name, 'Increase Damage Taken');
        assert.equal(exposed?.percent, BROKEN_CHANNEL_EXPOSE_PCT);
        assert.ok(s.vfx?.some(p => p.key === 'squadChannelBreak' && p.target === 'boss'));
    });

    it('a Stun landed this round breaks it; an old Stun does not', () => {
        const s = squadFight();
        channel(s);
        boss(s).statuses.push({ name: 'Stun', percent: 0, rounds: 1, activeRound: s.round, kind: 'negative' } as never);
        finishRound(s);
        assert.equal(squad(s)[0]!.hp, 4000 - 480, 'a Stun from before the channel does not count');

        const t = squadFight();
        channel(t);
        boss(t).statuses.push({ name: 'Stun', percent: 0, rounds: 1, activeRound: t.round + 1, kind: 'negative' } as never);
        finishRound(t);
        for (const a of squad(t)) assert.equal(a.hp, 4000);
    });

    it('does not start while the boss cannot be damaged', () => {
        const s = createTowerSession({
            towerId: 't', runId: 'r', floor: 1, seed: 7, partySize: 2, map: MAP, bossId: 'boss',
            actors: [actor('sq-1', 'squad', 44), actor('sq-2', 'squad', 45), actor('boss', 'enemy', 9), actor('add', 'enemy', 8)],
            objectiveKind: 'kill-adds-first', now: 1000,
        });
        s.round = 2;
        boss(s).character.bossStrike = [{ kind: 'channel', pct: 12, breakPct: 4, everyRounds: 2, firstRound: 2 }];
        startRound(s);
        assert.equal(activeSquadStrike(s, 'channel'), undefined);
    });

    it('HP or shield a rule restores mid-round (a form change, an aegis) does not count against the break', () => {
        const s = squadFight();
        channel(s);
        boss(s).hp -= 400;              // the squad's damage
        boss(s).hp += 900;              // a form change sets new HP
        creditChannelRestore(s, boss(s), 900);
        finishRound(s);
        for (const a of squad(s)) assert.equal(a.hp, 4000, 'the squad still broke it');
    });

    it('a world boss breaks against the raid budget, not the shared event pool', () => {
        const s = squadFight();
        const b = boss(s);
        b.maxHp = 5_000_000; b.hp = 5_000_000;
        s.worldBossEvent = { defenseHpBudget: 40_000 } as never;
        s.round = 2;
        b.character.bossStrike = [{ kind: 'channel', pct: 12, breakPct: 4, everyRounds: 2, firstRound: 2 }];
        startRound(s);
        assert.equal(activeSquadStrike(s, 'channel')?.breakHp, 1600);
    });

    it('is capped per fighter', () => {
        assert.ok(CHANNEL_MAX_PCT <= 22);
    });
});

describe('rule-event plates', () => {
    it('a soak prime seals its circle and a channel prime draws power into the boss', () => {
        const s = squadFight();
        s.round = 2;
        boss(s).character.bossStrike = [{ kind: 'soak', pct: 5, radius: 1, soakers: 3, everyRounds: 2, firstRound: 2 }, { kind: 'channel', pct: 12, breakPct: 4 }];
        startRound(s);
        assert.ok(s.vfx?.some(p => p.key === 'squadSoak' && p.tiles?.length), 'soak prime plate');
        s.round = 4; s.bossStrike = undefined;
        startRound(s);
        assert.ok(s.vfx?.some(p => p.key === 'squadChannel' && p.target === 'boss'), 'channel prime plate');
    });

    it('a round-end hit stays in the batch when the next round starts with its own plate', () => {
        const s = squadFight();
        boss(s).character.bossStrike = [{ kind: 'soak', pct: 5, radius: 1, soakers: 3, everyRounds: 2, firstRound: 2 }];
        s.bossStrike = { tiles: [44, 45, 54], round: s.round, pct: 5, kind: 'soak', soakers: 3, center: 44, label: 'crushing mark' };
        finishRound(s); // round 1 soak lands, round 2 soak primes
        assert.ok(s.vfx?.some(p => p.key === 'squadSoakCrush'), 'the landed soak is still drawn');
        assert.ok(s.vfx?.some(p => p.key === 'squadSoak'), 'and the next soak is marked');
    });

    it('a rule that changes a fighter without a jutsu still draws it', () => {
        const s = squadFight();
        const sq1 = s.actors.find(a => a.id === 'sq-1')!;
        s.map.features = [...(s.map.features ?? []), { kind: 'hazard', tiles: [sq1.pos], percent: 5, label: 'embers' } as never];
        finishRound(s);
        assert.ok(s.vfx?.some(p => p.key === 'impact' && p.target === 'sq-1'), 'the hazard chip on sq-1 is drawn');
    });
});

describe('rotation and floors', () => {
    it('fires its entries in order on the first entry\'s cadence', () => {
        const s = squadFight();
        boss(s).character.bossStrike = [
            { kind: 'nova', pct: 10, radius: 1, everyRounds: 2, firstRound: 2 },
            { kind: 'channel', pct: 12, breakPct: 4 },
            { kind: 'nova', pct: 10, radius: 1 },
            { kind: 'soak', pct: 5, radius: 2, soakers: 3 },
        ];
        const fired: string[] = [];
        for (let round = 1; round <= 9; round++) {
            s.round = round;
            s.bossStrike = undefined;
            startRound(s);
            const primed = s.bossStrike as TowerSession['bossStrike'];
            if (primed?.round === round) fired.push(`${round}:${primed.kind}`);
        }
        assert.deepEqual(fired, ['2:nova', '4:channel', '6:nova', '8:soak']);
    });

    it('a squad meets the rotation, a solo run keeps the floor strike', () => {
        for (const f of FLOOR_CATALOG.filter(x => x.boss?.squadStrikes?.length)) {
            assert.deepEqual(validateFloor(f), [], `floor ${f.id} validates`);
            const build = (size: number) => buildTowerEncounter({
                floor: f, partySize: size, runId: `r-${f.id}-${size}`, seed: 11, now: 0, gapClosingJutsu: [],
                squad: Array.from({ length: size }, (_, i) => ({ id: `sq-${i}`, name: `S${i}`, ownerSlug: `s${i}`, ai: false, character: { ...FIGHTER } })),
            } as never) as TowerSession;
            const sealed = (s: TowerSession) => s.actors.find(a => a.id === s.phaseState.bossId)!.character.bossStrike;
            assert.ok(Array.isArray(sealed(build(3))), `floor ${f.id} squad gets the rotation`);
            const kinds = (sealed(build(3)) as Array<{ kind: string }>).map(x => x.kind);
            assert.ok(kinds.includes('soak') && kinds.includes('channel'), `floor ${f.id} rotation has both`);
            assert.deepEqual(sealed(build(1)), f.boss!.strike ? { ...f.boss!.strike } : undefined, `floor ${f.id} solo is unchanged`);
        }
    });

    it('a boss with no authored rotation gets the default one against a squad only', () => {
        const solo = actor('boss', 'enemy', 0);
        solo.character.bossStrike = { kind: 'nova', pct: 8, radius: 1, everyRounds: 4 };
        sealSquadStrikes(solo, 1);
        assert.deepEqual(solo.character.bossStrike, { kind: 'nova', pct: 8, radius: 1, everyRounds: 4 });

        const led = actor('boss', 'enemy', 0);
        led.character.bossStrike = { kind: 'nova', pct: 8, radius: 1, everyRounds: 4 };
        sealSquadStrikes(led, 3);
        assert.deepEqual((led.character.bossStrike as Array<{ kind: string }>).map(x => x.kind), ['nova', 'channel', 'nova', 'soak']);

        const bare = actor('boss', 'enemy', 0);
        sealSquadStrikes(bare, 2);
        assert.deepEqual((bare.character.bossStrike as Array<{ kind: string }>).map(x => x.kind), ['soak', 'channel']);

        sealSquadStrikes(led, 3); // idempotent: an already sealed rotation is kept
        assert.equal((led.character.bossStrike as unknown[]).length, 4);
    });

    it('every squad boss floor in the catalog seals a rotation for a squad', () => {
        for (const f of FLOOR_CATALOG.filter(x => x.boss)) {
            const s = buildTowerEncounter({
                floor: f, partySize: 3, runId: `r-${f.id}`, seed: 5, now: 0, gapClosingJutsu: [],
                squad: Array.from({ length: 3 }, (_, i) => ({ id: `sq-${i}`, name: `S${i}`, ownerSlug: `s${i}`, ai: false, character: { ...FIGHTER } })),
            } as never) as TowerSession;
            const b = s.actors.find(a => a.id === s.phaseState.bossId)!;
            const kinds = (b.character.bossStrike as Array<{ kind: string }>).map(x => x.kind);
            assert.ok(kinds.includes('soak') && kinds.includes('channel'), `floor ${f.id} (${f.name})`);
        }
    });

    it('every Story boss floor has a squad rotation', () => {
        const story = FLOOR_CATALOG.filter(f => f.id <= 15 && f.boss);
        assert.ok(story.length >= 6);
        for (const f of story) assert.ok(f.boss!.squadStrikes?.length, `floor ${f.id}`);
    });
});
