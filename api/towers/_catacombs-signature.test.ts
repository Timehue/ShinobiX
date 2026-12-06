import test from 'node:test';
import assert from 'node:assert/strict';
import type { TowerActor, TowerSession } from './_tower-session.js';
import { hexDistance } from '../combat-core/grid.js';
import {
    CATACOMBS_SIGNATURE_COUNTERS,
    primeCatacombsSignature,
    resolveCatacombsSignature,
    type CatacombsSignatureKind,
} from './_catacombs-signature.js';

const W = 10, H = 10, BOSS_TILE = 44;
const NAMES: Record<CatacombsSignatureKind, string> = {
    muster: 'Muster the Dead', snuff: 'Snuff the Lamps', shackle: 'Grave Chain', 'death-mark': 'Death Mark',
    leech: 'Ash Palm', exchange: 'Grave Exchange', toll: 'The Toll', sunder: 'Sunder the Wards', entomb: 'Entomb',
};

function actor(id: string, side: TowerActor['side'], pos: number, over: Partial<TowerActor> = {}): TowerActor {
    return {
        id, side, name: id, ownerSlug: side === 'squad' ? id : null, ai: side !== 'squad',
        hp: 1000, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        shield: 0, statuses: [], cooldowns: {}, pos, character: {}, ...over,
    };
}

/** The lowest tile exactly `distance` from `from` that no one in `taken` uses. */
function tileAt(distance: number, from = BOSS_TILE, taken: number[] = []): number {
    for (let t = 0; t < W * H; t++) if (!taken.includes(t) && hexDistance(t, from, W) === distance) return t;
    throw new Error(`no tile at distance ${distance}`);
}

function fight(kind: CatacombsSignatureKind | null, squad: TowerActor[], extra: TowerActor[] = [], round = 2): TowerSession {
    const session = {
        round, log: [] as string[],
        map: { width: W, height: H, blockedTiles: [], hazardTiles: [], objectiveTiles: [] },
        actors: [actor('boss', 'enemy', BOSS_TILE, { name: 'The Warden', hp: 5000, maxHp: 10000 }), ...extra, ...squad],
        phaseState: { bossId: 'boss', pendingPhases: [], triggeredPhases: [] },
        catacombs: kind
            ? { runId: 'run', floor: 5, bossId: 'warden', signature: { kind, name: NAMES[kind], everyRounds: 3, firstRound: 2 } }
            : { runId: 'run', floor: 5, bossId: 'warden' },
    };
    return session as unknown as TowerSession;
}
const get = (session: TowerSession, id: string) => session.actors.find(a => a.id === id)!;
function round(session: TowerSession): void {
    primeCatacombsSignature(session);
    resolveCatacombsSignature(session);
}

test('a session with no signature is untouched by both calls', () => {
    for (const session of [
        fight(null, [actor('a', 'squad', tileAt(6))]),
        (() => { const s = fight(null, [actor('a', 'squad', tileAt(6))]); delete s.catacombs; return s; })(),
    ]) {
        const before = structuredClone(session);
        round(session);
        assert.deepEqual(session, before);
    }
});

test('a move that is not due logs nothing and records nothing', () => {
    for (const r of [1, 3, 4, 6]) {
        const session = fight('snuff', [actor('a', 'squad', tileAt(6))], [], r);
        const before = structuredClone(session);
        round(session);
        assert.deepEqual(session, before, `round ${r}`);
    }
    for (const r of [2, 5, 8]) {
        const session = fight('snuff', [actor('a', 'squad', tileAt(6))], [], r);
        primeCatacombsSignature(session);
        assert.equal(session.catacombs!.signatureState!.primedRound, r);
        assert.deepEqual(session.log, [`⚠ The Warden: Snuff the Lamps. ${CATACOMBS_SIGNATURE_COUNTERS.snuff}`]);
    }
});

test('a prime from an earlier round never lands late', () => {
    const session = fight('snuff', [actor('a', 'squad', tileAt(6))]);
    primeCatacombsSignature(session);
    session.round = 3;
    resolveCatacombsSignature(session);
    assert.equal(get(session, 'a').hp, 1000);
    assert.equal(session.catacombs!.signatureState!.primedRound, undefined);
});

test('a dead boss primes nothing and resolves nothing', () => {
    const unprimed = fight('snuff', [actor('a', 'squad', tileAt(6))]);
    get(unprimed, 'boss').hp = 0;
    const before = structuredClone(unprimed);
    round(unprimed);
    assert.deepEqual(unprimed, before);

    const session = fight('snuff', [actor('a', 'squad', tileAt(6))]);
    primeCatacombsSignature(session);
    get(session, 'boss').hp = 0;
    const logged = session.log.length;
    resolveCatacombsSignature(session);
    assert.equal(get(session, 'a').hp, 1000);
    assert.equal(session.log.length, logged);
});

test('muster raises the fallen guard with the lowest id at 40% on its own tile', () => {
    const guards = [actor('g2', 'enemy', 12, { hp: 0, maxHp: 500 }), actor('g1', 'enemy', 13, { hp: 0, maxHp: 800 })];
    const session = fight('muster', [actor('a', 'squad', tileAt(6))], guards);
    round(session);
    assert.equal(get(session, 'g1').hp, 320);
    assert.equal(get(session, 'g1').pos, 13);
    assert.equal(get(session, 'g2').hp, 0);
    assert.equal(session.log.at(-1), 'g1 rises again.');
});

test('muster moves the guard to the nearest free tile when its own is taken, and needs a free tile', () => {
    const session = fight('muster', [actor('a', 'squad', 13)], [actor('g1', 'enemy', 13, { hp: 0 })]);
    round(session);
    const guard = get(session, 'g1');
    assert.equal(guard.hp, 400);
    const ring = Array.from({ length: W * H }, (_, t) => t).filter(t => hexDistance(t, 13, W) === 1);
    assert.equal(guard.pos, Math.min(...ring));

    const full = fight('muster', [actor('a', 'squad', 13)], [actor('g1', 'enemy', 13, { hp: 0 })]);
    full.map.blockedTiles = Array.from({ length: W * H }, (_, t) => t).filter(t => t !== 13 && t !== BOSS_TILE);
    round(full);
    assert.equal(get(full, 'g1').hp, 0);
});

test('muster with no fallen guard is silent', () => {
    const session = fight('muster', [actor('a', 'squad', tileAt(6))], [actor('g1', 'enemy', 13)]);
    const before = structuredClone(session);
    round(session);
    assert.deepEqual(session, before);
});

test('snuff hits fighters more than three tiles from the boss', () => {
    const session = fight('snuff', [actor('far', 'squad', tileAt(4)), actor('near', 'squad', tileAt(3))]);
    round(session);
    assert.equal(get(session, 'far').hp, 920);
    assert.equal(get(session, 'near').hp, 1000);
    assert.equal(session.log.at(-1), 'far is caught by Snuff the Lamps for 80 damage (920/1000 HP remaining).');
});

test('shackle chains the two fighters farthest apart', () => {
    const squad = () => [actor('a', 'squad', 0), actor('b', 'squad', 1), actor('c', 'squad', 99)];
    const punished = fight('shackle', squad());
    primeCatacombsSignature(punished);
    assert.deepEqual(punished.catacombs!.signatureState!.targetIds, ['a', 'c']);
    assert.equal(punished.log[0], `⚠ The Warden: Grave Chain. a and c are chained. ${CATACOMBS_SIGNATURE_COUNTERS.shackle}`);
    resolveCatacombsSignature(punished);
    assert.deepEqual(['a', 'b', 'c'].map(id => get(punished, id).hp), [920, 1000, 920]);

    const avoided = fight('shackle', squad());
    primeCatacombsSignature(avoided);
    get(avoided, 'c').pos = tileAt(3, 0, [1]);
    resolveCatacombsSignature(avoided);
    assert.deepEqual(['a', 'b', 'c'].map(id => get(avoided, id).hp), [1000, 1000, 1000]);

    const oneDown = fight('shackle', squad());
    primeCatacombsSignature(oneDown);
    get(oneDown, 'c').hp = 0;
    resolveCatacombsSignature(oneDown);
    assert.equal(get(oneDown, 'a').hp, 1000);
});

test('shackle holds a lone fighter to the tile they started on', () => {
    const start = tileAt(5);
    const punished = fight('shackle', [actor('a', 'squad', start)]);
    primeCatacombsSignature(punished);
    assert.match(punished.log[0]!, /^⚠ The Warden: Grave Chain\. a is chained to the spot\./);
    get(punished, 'a').pos = tileAt(3, start, [BOSS_TILE]);
    resolveCatacombsSignature(punished);
    assert.equal(get(punished, 'a').hp, 920);

    const avoided = fight('shackle', [actor('a', 'squad', start)]);
    primeCatacombsSignature(avoided);
    get(avoided, 'a').pos = tileAt(2, start, [BOSS_TILE]);
    resolveCatacombsSignature(avoided);
    assert.equal(get(avoided, 'a').hp, 1000);
});

test('death mark weakens the healthiest fighter and hits them beside the boss', () => {
    const squad = () => [actor('a', 'squad', tileAt(1), { hp: 600 }), actor('b', 'squad', tileAt(1, BOSS_TILE, [tileAt(1)]), { hp: 900 })];
    const punished = fight('death-mark', squad());
    get(punished, 'b').statuses.push({ name: 'Increase Damage Taken', percent: 25, rounds: 1, activeRound: 1, kind: 'negative', source: 'Death Mark' });
    primeCatacombsSignature(punished);
    assert.deepEqual(get(punished, 'b').statuses, [
        { name: 'Increase Damage Taken', percent: 25, rounds: 1, activeRound: 2, kind: 'negative', source: 'Death Mark' },
    ]);
    assert.deepEqual(get(punished, 'a').statuses, []);
    resolveCatacombsSignature(punished);
    assert.equal(get(punished, 'b').hp, 800);
    assert.equal(get(punished, 'a').hp, 600);

    const avoided = fight('death-mark', squad());
    primeCatacombsSignature(avoided);
    get(avoided, 'b').pos = tileAt(2);
    resolveCatacombsSignature(avoided);
    assert.equal(get(avoided, 'b').hp, 900);
});

test('leech heals 2% per fighter in reach, at most 6%, and never past full', () => {
    const near = (n: number) => {
        const taken: number[] = [];
        return Array.from({ length: n }, (_, i) => {
            const tile = tileAt(i < 3 ? 1 : 2, BOSS_TILE, taken);
            taken.push(tile);
            return actor(`f${i}`, 'squad', tile);
        });
    };
    const two = fight('leech', near(2));
    round(two);
    assert.equal(get(two, 'boss').hp, 5400);
    assert.match(two.log.at(-1)!, /recovers 400 HP \(5400\/10000 HP\)/);

    const five = fight('leech', near(5));
    round(five);
    assert.equal(get(five, 'boss').hp, 5600);

    const nearlyFull = fight('leech', near(3));
    get(nearlyFull, 'boss').hp = 9900;
    round(nearlyFull);
    assert.equal(get(nearlyFull, 'boss').hp, 10000);

    const full = fight('leech', near(3));
    get(full, 'boss').hp = 10000;
    round(full);
    assert.equal(get(full, 'boss').hp, 10000);
    assert.equal(full.log.length, 1, 'no heal, so only the warning is logged');

    const avoided = fight('leech', [actor('a', 'squad', tileAt(3))]);
    round(avoided);
    assert.equal(get(avoided, 'boss').hp, 5000);
    assert.equal(avoided.log.length, 1);
});

test('exchange swaps the boss with the farthest fighter', () => {
    const farTile = tileAt(6), nearTile = tileAt(1);
    const session = fight('exchange', [actor('near', 'squad', nearTile), actor('far', 'squad', farTile)]);
    round(session);
    assert.equal(get(session, 'boss').pos, farTile);
    assert.equal(get(session, 'far').pos, BOSS_TILE);
    assert.equal(get(session, 'near').pos, nearTile);

    const adjacent = fight('exchange', [actor('near', 'squad', nearTile)]);
    const before = structuredClone(adjacent);
    round(adjacent);
    assert.deepEqual(adjacent, before, 'no one beyond one tile: the move is not announced');
});

test('toll hits the weakest fighter harder each time and caps at 12%', () => {
    const session = fight('toll', [actor('strong', 'squad', tileAt(2), { hp: 900 }), actor('weak', 'squad', tileAt(3), { hp: 500 })]);
    const losses: number[] = [];
    for (const r of [2, 5, 8, 11]) {
        session.round = r;
        const before = get(session, 'weak').hp;
        round(session);
        losses.push(before - get(session, 'weak').hp);
    }
    assert.deepEqual(losses, [40, 80, 120, 120]);
    assert.equal(get(session, 'strong').hp, 900);
    assert.equal(session.catacombs!.signatureState!.tolls, 4);
});

test('sunder strips every raised shield and hits its owner', () => {
    const session = fight('sunder', [
        actor('shielded', 'squad', tileAt(2), { shield: 300, shieldExpiresAtRound: 4 }),
        actor('bare', 'squad', tileAt(3)),
    ]);
    round(session);
    const shielded = get(session, 'shielded');
    assert.equal(shielded.shield, 0);
    assert.equal(shielded.shieldExpiresAtRound, undefined);
    assert.equal(shielded.hp, 950);
    assert.equal(get(session, 'bare').hp, 1000);
});

test('entomb stuns the fighter nearest the boss unless they get clear', () => {
    const squad = () => [actor('a', 'squad', tileAt(4)), actor('b', 'squad', tileAt(2))];
    const punished = fight('entomb', squad());
    round(punished);
    assert.deepEqual(get(punished, 'b').statuses, [
        { name: 'Stun', percent: 0, rounds: 1, activeRound: 3, kind: 'negative', source: 'Entomb' },
    ]);
    assert.deepEqual(get(punished, 'a').statuses, []);

    const avoided = fight('entomb', squad());
    primeCatacombsSignature(avoided);
    get(avoided, 'b').pos = tileAt(3);
    get(avoided, 'a').pos = tileAt(1);
    resolveCatacombsSignature(avoided);
    assert.deepEqual(get(avoided, 'b').statuses, []);
    assert.deepEqual(get(avoided, 'a').statuses, [], 'the move stays on the fighter it chose');
});

test('every move has a counter sentence and clears its pending state', () => {
    for (const kind of Object.keys(NAMES) as CatacombsSignatureKind[]) {
        assert.match(CATACOMBS_SIGNATURE_COUNTERS[kind], /\.$/);
        const session = fight(kind, [actor('a', 'squad', tileAt(5)), actor('b', 'squad', tileAt(6))], [actor('g1', 'enemy', 13, { hp: 0 })]);
        round(session);
        const state = session.catacombs!.signatureState!;
        assert.equal(state.primedRound, undefined, kind);
        assert.equal(state.targetIds, undefined, kind);
        assert.equal(state.anchorTile, undefined, kind);
    }
});
