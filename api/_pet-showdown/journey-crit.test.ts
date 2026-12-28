/*
 * First Pact critical hits. Only a session with `journeyCrit` sealed on it has
 * them; every other mode must resolve exactly as before.
 */
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    createShowdownSession, estimateShowdownMoveDamage, nextRand, resolveShowdownRound, showdownStateView,
    type ShowdownPet, type ShowdownSession,
} from './engine.js';
import { chooseShowdownAiCommands } from './ai.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import type { ShowdownCommand, ShowdownEvent } from '../../shared/pet-showdown-contract.js';
import type { Pet } from '../_pet-sim/pet-types.js';

const pet = (id: string, species = 'standard-0', level = 20): Pet =>
    ({ ...structuredClone(PET_CATALOG[species]), templateId: species, id, name: id, level }) as Pet;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function fight(format: '1v1' | '2v2' = '1v1', seed = 4242, level = 20): ShowdownSession {
    const session = createShowdownSession({
        sessionId: 'journey-crit', playerName: 'Tester', format, tier: 'warrior', seed, journeyPartySize: 6,
        playerPets: [pet('p0', 'standard-0', level), pet('p1', 'standard-3', level)],
        enemyPets: [pet('e0', 'standard-1', level), ...(format === '2v2' ? [pet('e1', 'standard-4', level)] : [])],
        enemyTeamName: 'Wild', rewardEligible: false, rulesetVersion: 'progression-v3', partnerRules: true,
    });
    session.createdAt = 0;
    return session;
}
const always = { p0: 1, p1: 1 };
function seal(session: ShowdownSession, chance: Record<string, number> = always, spareWild = false, rng = 99) {
    session.journeyCrit = { rng, chance, ...(spareWild && { spareWild: true as const }) };
    return session;
}
/** p0 swings one plain technique at an opponent that cannot answer. */
function ready(session: ShowdownSession, kind = 'damage') {
    const [hero] = session.player, [foe] = session.enemy;
    hero.role = 'defender';
    hero.moves[0] = { ...hero.moves[0], kind, power: 60, cost: 0, hold: 0 };
    delete hero.moves[0].reuseRounds;
    foe.winded = true;
    return session;
}
const strike: ShowdownCommand = { kind: 'move', petId: 'p0', moveIndex: 0, targetId: 'e0' };
const swing = (session: ShowdownSession, command: ShowdownCommand = strike) => resolveShowdownRound(session, [command], []);
type Action = Extract<ShowdownEvent, { t: 'action' }>;
const actionOf = (events: ShowdownEvent[], id = 'p0') => events.find((e): e is Action => e.t === 'action' && e.actorId === id)!;
const hitOf = (events: ShowdownEvent[], target = 'e0') => actionOf(events).targets.find(t => t.id === target)!;
const isCritical = (hit: { procs?: string[] }) => !!hit.procs?.includes('Critical');
/** The ordinary and the critical damage of the same roll. */
function bothHits(build: () => ShowdownSession) {
    const plain = hitOf(swing(build())).damage, critical = hitOf(swing(seal(build()))).damage;
    return { plain, critical };
}

function playOut(session: ShowdownSession) {
    const events: ShowdownEvent[] = [];
    while (!session.finished) {
        const mine = chooseShowdownAiCommands(session, 'player');
        events.push(...resolveShowdownRound(session, mine, chooseShowdownAiCommands(session)));
    }
    return events;
}

test('a fight with nothing sealed and one with a chance of 0 play out identically', () => {
    for (const format of ['1v1', '2v2'] as const) for (const seed of [1, 727, 7171]) {
        const bare = fight(format, seed), none = seal(fight(format, seed), { p0: 0, p1: 0 }), wild = seal(fight(format, seed), { p0: 0 }, true);
        const script = digest(playOut(bare));
        assert.equal('journeyCrit' in bare, false);
        for (const session of [none, wild]) {
            assert.equal(digest(playOut(session)), script);
            assert.equal(session.journeyCrit!.rng, 99, 'a chance of 0 never rolls');
            const { journeyCrit: _seal, ...rest } = session;
            assert.equal(digest(rest), digest(bare));
        }
    }
});

test('a critical hit doubles the damage and leaves the ordinary dice alone', () => {
    const plain = ready(fight()), critical = seal(ready(fight()));
    // Weak enough that the doubled hit stays under the one-hit limit.
    plain.player[0].moves[0].power = critical.player[0].moves[0].power = 15;
    const before = hitOf(swing(plain)), after = hitOf(swing(critical));
    assert.equal(isCritical(before), false);
    assert.equal(isCritical(after), true);
    assert.ok(Math.abs(after.damage - before.damage * 2) <= 1, before.damage + ' then ' + after.damage);
    assert.equal(critical.rng, plain.rng);
    const dice = { rng: 99 };
    nextRand(dice);
    assert.equal(critical.journeyCrit!.rng, dice.rng, 'one roll for one hit');
});

test('the chance is what the sealed dice decide', () => {
    let landed = 0;
    const dice = { rng: 5 };
    for (let i = 0; i < 400; i++) {
        const session = seal(ready(fight()), { p0: .35 }, false, dice.rng);
        const critical = isCritical(hitOf(swing(session)));
        assert.equal(critical, nextRand(dice) < .35);
        landed += Number(critical);
    }
    assert.ok(landed > 100 && landed < 180, landed + ' of 400');
});

test('the one-hit limit still holds on a critical hit', () => {
    const session = seal(ready(fight()));
    session.player[0].moves[0].power = 5000;
    const hit = hitOf(swing(session));
    assert.equal(isCritical(hit), true);
    assert.ok(hit.damage <= session.enemy[0].maxHp * .65 + 1);
});

test('guard, Protect, a dodge, a signature, splash and a move without power never roll', () => {
    const cases: Array<[string, (session: ShowdownSession) => void, ShowdownCommand?]> = [
        ['guard', s => { s.enemy[0].guarding = true; }],
        ['dodge', s => { s.enemy[0].consumable = { id: 'x', name: 'x', dodge: 1, mitigate: 0, endure: 0, thorns: 0, lifeline: 0, cleanse: 0 }; }],
        ['signature and splash', s => {
            const hero = s.player[0];
            hero.meter = 100;
            hero.readiness = 10;
            hero.signatureMove = { ...hero.signatureMove, abilityId: 'test', kind: 'damage', power: 60, unlockLevel: 1, hold: 0 };
        }, { kind: 'super', petId: 'p0', targetId: 'e0' }],
        ['no power', s => { s.player[0].moves[0].power = 0; }],
        ['shield', s => { s.player[0].moves[0].kind = 'shield'; }],
        ['heal', s => { s.player[0].moves[0].kind = 'heal'; }],
    ];
    for (const [name, change, command] of cases) {
        const session = seal(ready(fight('2v2')), { p0: 1 });
        for (const foe of session.enemy) foe.winded = true;
        change(session);
        const events = swing(session, command);
        assert.ok(actionOf(events), name);
        assert.equal(actionOf(events).targets.some(isCritical), false, name);
        assert.equal(session.journeyCrit!.rng, 99, name);
    }
    // Protect resolves first, in the same round.
    const session = seal(ready(fight()));
    session.enemy[0].winded = false;
    session.enemy[0].moves[0] = { ...session.enemy[0].moves[0], kind: 'protect', cost: 0, hold: 0 };
    const blocked = hitOf(resolveShowdownRound(session, [strike], [{ kind: 'move', petId: 'e0', moveIndex: 0, targetId: 'e0' }]));
    assert.deepEqual([blocked.applied, blocked.damage], ['protect', 0]);
    assert.equal(session.journeyCrit!.rng, 99);
});

test('the inspector offers a chance on exactly the arts that can land a critical hit', async () => {
    // A plain string keeps the browser's module out of the server typecheck.
    const browser: string = '../../shinobij.client/src/lib/showdown-hud.js';
    const { showdownCritChance } = await import(browser) as
        { showdownCritChance: (move: { kind: string; power: number; signature: boolean }, chance: number) => number };
    const offered = new Set<string>(), withheld = new Set<string>();
    for (const species of Object.keys(PET_CATALOG)) {
        const kit = createShowdownSession({ sessionId: 'kit', playerName: 'Tester', format: '1v1', tier: 'warrior', seed: 9,
            playerPets: [pet('p0', species, 60)], enemyPets: [pet('e0', 'standard-1', 60)], enemyTeamName: 'Wild', rewardEligible: false, rulesetVersion: 'progression-v3' });
        for (const [index, shown] of showdownStateView(kit).player[0].moves.entries()) {
            if (shown.signature) { assert.equal(showdownCritChance(shown, 1), 0); continue; }
            const session = seal(structuredClone(kit), { p0: 1 });
            Object.assign(session.player[0].moves[index], { cost: 0, hold: 0, unlockLevel: 1 });
            session.enemy[0].winded = true;
            const action = actionOf(swing(session, { kind: 'move', petId: 'p0', moveIndex: index, targetId: 'e0' }));
            assert.equal(action?.moveName, shown.name, species);
            const landed = action.targets.some(isCritical);
            assert.equal(showdownCritChance(shown, 1) > 0, landed, species + ' ' + shown.name + ' ' + shown.kind);
            (landed ? offered : withheld).add(shown.kind);
        }
    }
    assert.ok(offered.size > 5 && withheld.has('heal') && withheld.has('barrier'), [...offered, '|', ...withheld].join(' '));
});

test('opponents never land one, even with the same id sealed', () => {
    const session = seal(fight(), { e0: 1 });
    session.enemy[0].moves[0] = { ...session.enemy[0].moves[0], kind: 'damage', power: 60, cost: 0, hold: 0 };
    const events = resolveShowdownRound(session, [{ kind: 'rest', petId: 'p0' }], [{ kind: 'move', petId: 'e0', moveIndex: 0, targetId: 'p0' }]);
    const hit = actionOf(events, 'e0').targets[0];
    assert.ok(hit.damage > 0);
    assert.equal(isCritical(hit), false);
    assert.equal(session.journeyCrit!.rng, 99);
});

test('estimates and opponent choices never touch the critical dice or see them', () => {
    const plain = ready(fight()), sealed = seal(ready(fight()));
    const estimate = (s: ShowdownSession) => estimateShowdownMoveDamage(s, s.player[0], s.enemy[0], s.player[0].moves[0]);
    assert.equal(estimate(sealed), estimate(plain));
    assert.deepEqual(chooseShowdownAiCommands(sealed), chooseShowdownAiCommands(plain));
    assert.equal(sealed.journeyCrit!.rng, 99);
});

test('the state view sends the chance for the player and never the dice', () => {
    const session = seal(fight(), { p0: .2 }, true, 1234567891);
    session.journeyCrit!.sparedRound = 0;
    const view = showdownStateView(session);
    assert.deepEqual(view.player.map(p => p.critChance), [.2, 0]);
    assert.equal(view.enemy.some(p => 'critChance' in p), false);
    const text = JSON.stringify(view);
    assert.equal(text.includes('1234567891') || text.includes('journeyCrit') || text.includes('spare') || text.includes('"rng"'), false);
    assert.equal(JSON.stringify(showdownStateView(fight())).includes('critChance'), false, 'nothing sealed, nothing sent');
});

test('a wild animal is left at 1 health when only the extra damage would fell it', () => {
    const build = () => ready(fight()), { plain, critical } = bothHits(build);
    const session = seal(build(), always, true);
    session.enemy[0].hp = plain + 1;
    const hit = hitOf(swing(session));
    assert.deepEqual([hit.damage, hit.ko, isCritical(hit)], [plain, false, true]);
    assert.deepEqual([session.enemy[0].hp, session.finished], [1, false]);
    // Outside a wild fight the same hit is a knockout.
    const trainer = seal(build());
    trainer.enemy[0].hp = plain + 1;
    assert.equal(hitOf(swing(trainer)).ko, true);
    // With room to spare it is a full critical hit.
    const healthy = seal(build(), always, true);
    assert.equal(hitOf(swing(healthy)).damage, critical);
});

test('an ordinary hit that would knock the animal out still does, and is not called critical', () => {
    const build = () => ready(fight()), { plain } = bothHits(build);
    const session = seal(build(), always, true), reference = build();
    session.enemy[0].hp = reference.enemy[0].hp = plain;
    const events = swing(session);
    assert.equal(digest(events), digest(swing(reference)));
    assert.equal(hitOf(events).ko, true);
    assert.equal(session.rng, reference.rng, 'the dice went back before the second calculation');
});

test('the ordinary hit is worked out with the Mark it would really have had', () => {
    const mark = (s: ShowdownSession) => { s.enemy[0].statuses = [{ kind: 'mark', rounds: 3, magnitude: 1.25, bornRound: 0 }]; return s; };
    const unmarked = bothHits(() => ready(fight())).plain, marked = bothHits(() => mark(ready(fight()))).plain;
    assert.ok(marked > unmarked);
    // Only the marked ordinary hit reaches this much health.
    const session = seal(mark(ready(fight())), always, true);
    session.enemy[0].hp = marked;
    const hit = hitOf(swing(session));
    assert.deepEqual([hit.ko, isCritical(hit), hit.procs?.includes('Mark')], [true, false, true]);
    // One point more and it is spared, with the Mark spent once.
    const spared = seal(mark(ready(fight())), always, true);
    spared.enemy[0].hp = marked + 1;
    const held = hitOf(swing(spared));
    assert.deepEqual([held.ko, isCritical(held), spared.enemy[0].hp], [false, true, 1]);
    assert.deepEqual(held.procs?.filter(proc => proc === 'Mark'), ['Mark']);
    assert.equal(spared.enemy[0].statuses.some(s => s.kind === 'mark'), false);
});

test('a shield counts with the animal\'s health', () => {
    const { plain, critical } = bothHits(() => ready(fight()));
    const shielded = (hp: number, pool: number) => {
        const session = seal(ready(fight()), always, true);
        session.enemy[0].hp = hp;
        session.enemy[0].statuses = [{ kind: 'shield', rounds: 5, magnitude: pool, bornRound: 0 }];
        return { session, hit: hitOf(swing(session)) };
    };
    // Raw damage is over its health, but the shield saves it: the hit is not cut down.
    const safe = shielded(10, critical - 5);
    assert.deepEqual([safe.hit.damage, safe.session.enemy[0].hp, isCritical(safe.hit)], [5, 5, true]);
    // The critical would go through both; the ordinary hit would not.
    const spared = shielded(10, plain - 5);
    assert.deepEqual([spared.hit.damage, spared.session.enemy[0].hp, isCritical(spared.hit)], [9, 1, true]);
});

test('a spared animal does not fall to a burn, a wound or its own confusion in the same round', () => {
    for (const kind of ['burn', 'wound', 'dot']) {
        const build = () => ready(fight(), kind), { plain } = bothHits(build);
        const session = seal(build(), always, true);
        session.enemy[0].hp = plain + 1;
        const events = swing(session);
        assert.equal(isCritical(hitOf(events)), true, kind);
        assert.ok(session.enemy[0].statuses.some(s => s.magnitude > 1), kind + ' stays on it');
        assert.deepEqual([session.enemy[0].hp, session.finished], [1, false], kind);
        // The next round is ordinary again: the player had the chance to use a seal.
        swing(session, { kind: 'rest', petId: 'p0' });
        assert.deepEqual([session.finished, session.outcome], [true, 'win'], kind);
    }
    // Afflictions it already carried, with a critical hit that did not fell it by itself.
    const { critical } = bothHits(() => ready(fight()));
    const session = seal(ready(fight()), always, true), foe = session.enemy[0];
    foe.hp = critical + 5;
    foe.statuses = ['burn', 'wound'].map(kind => ({ kind, rounds: 5, magnitude: 50, bornRound: 0 }));
    const events = swing(session);
    assert.equal(foe.hp, 1);
    const ticks = events.filter(e => e.t === 'dot');
    assert.deepEqual(ticks.map(e => e.t === 'dot' && [e.damage, e.ko]), [[4, false]]);

    let hurtItself = 0;
    for (let seed = 1; seed < 40; seed++) {
        const confused = seal(ready(fight('1v1', seed)), always, true), animal: ShowdownPet = confused.enemy[0];
        animal.winded = false;
        animal.speed = 1;
        confused.player[0].speed = 9999;
        animal.hp = 1 + bothHits(() => ready(fight('1v1', seed))).plain;
        animal.statuses = [{ kind: 'confuse', rounds: 5, magnitude: 1, bornRound: 0 }];
        const script = resolveShowdownRound(confused, [strike], [{ kind: 'move', petId: 'e0', moveIndex: 0, targetId: 'p0' }]);
        const self = script.find(e => e.t === 'confused');
        assert.equal(animal.ko, false);
        if (self?.t !== 'confused') continue;
        hurtItself++;
        assert.deepEqual([self.selfDamage, self.ko], [0, false]);
    }
    assert.ok(hurtItself > 0);
});

test('without a critical hit a burn still finishes a wild animal', () => {
    const session = seal(ready(fight()), { p0: 0 }, true);
    session.enemy[0].hp = 1;
    session.enemy[0].statuses = [{ kind: 'burn', rounds: 5, magnitude: 50, bornRound: 0 }];
    swing(session, { kind: 'rest', petId: 'p0' });
    assert.equal(session.outcome, 'win');
});

test('no wild fight ends in a round where a critical hit landed', () => {
    let hits = 0;
    for (const level of [3, 8, 20, 40, 80]) for (let seed = 1; seed <= 12; seed++) {
        const session = seal(fight('1v1', seed, level), { p0: .5, p1: .5 }, true, seed);
        while (!session.finished) {
            const events = resolveShowdownRound(session, chooseShowdownAiCommands(session, 'player'), chooseShowdownAiCommands(session));
            if (!events.some(e => e.t === 'action' && e.targets.some(isCritical))) continue;
            hits++;
            assert.equal(session.enemy[0].ko, false, level + '/' + seed);
        }
    }
    assert.ok(hits > 30, String(hits));
});

test('a saved fight resumes on the same critical dice', () => {
    const session = seal(fight('2v2'), { p0: .5, p1: .5 });
    const round = (s: ShowdownSession) => resolveShowdownRound(s, chooseShowdownAiCommands(s, 'player'), chooseShowdownAiCommands(s));
    round(session);
    const saved = JSON.parse(JSON.stringify(session)) as ShowdownSession;
    assert.deepEqual(round(saved), round(session));
    assert.deepEqual(saved.journeyCrit, session.journeyCrit);
});
