import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ELEMENTAL_BOSS_FORM_TUNING, ELEMENTAL_BOSS_KITS, ELEMENTAL_BOSS_PLANS } from '../api/dungeon/_elemental-bosses.js';
import { soloPveBossFormMultiplier } from '../api/solo-pve/_boss-forms.js';
import { applySoloPveAction } from '../api/solo-pve/_engine.js';
import type { SoloPveSession } from '../api/solo-pve/_session.js';
import { DUNGEON_ELEMENTS, ELEMENTAL_DUNGEONS, type DungeonElement } from '../shared/elemental-dungeons.js';
import { dungeonBossSession } from './dungeon-boss-balance-audit.js';

/** A fight the player cannot lose, so a mechanic can be watched for as long as it takes. */
function watched(element: DungeonElement): SoloPveSession {
    const session = dungeonBossSession(element, 75, 'Ninjutsu', true);
    session.player = { ...session.player, hp: 5_000_000, maxHp: 5_000_000 };
    return session;
}
const wait = (session: SoloPveSession): SoloPveSession => {
    const result = applySoloPveAction(session, { type: 'wait' });
    assert.ok(result.applied, result.reason);
    return result.session;
};
function pass(session: SoloPveSession, rounds: number): SoloPveSession {
    const until = session.round + rounds;
    for (let guard = 0; session.status === 'active' && session.round < until && guard < 200; guard++) session = wait(session);
    return session;
}
const atHealth = (session: SoloPveSession, pct: number): SoloPveSession =>
    ({ ...session, enemy: { ...session.enemy, hp: Math.max(1, Math.floor(session.enemy.maxHp * pct / 100)) } });

test('every dungeon boss fight seals its three forms, and the audit can still fight it without them', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const session = dungeonBossSession(element, 50, 'Taijutsu', false);
        assert.equal(session.bossForms?.plan.id, ELEMENTAL_BOSS_PLANS[element].id, element);
        assert.deepEqual(session.bossForms?.triggered, []);
        assert.equal(dungeonBossSession(element, 50, 'Taijutsu', false, false).bossForms, undefined);
        assert.equal(dungeonBossSession(null, 50, 'Taijutsu', false).bossForms, undefined, 'the plain Warden has none');
    }
});

test('each form is entered once as the boss’s health falls to it, with no heal', () => {
    for (const element of DUNGEON_ELEMENTS) {
        for (const phase of ELEMENTAL_BOSS_PLANS[element].phases) {
            let session = wait(atHealth(watched(element), phase.atHpPct - 1));
            const forms = session.bossForms!;
            assert.ok(forms.triggered.includes(phase.id), `${element}: ${phase.id} at ${phase.atHpPct}%`);
            assert.equal(forms.last?.healed ?? 0, 0);
            assert.ok(session.log.some(line => line.includes(phase.formName)), `${element}: the log names ${phase.formName}`);
            const seq = forms.seq;
            session = pass(session, 2);
            assert.equal(session.bossForms!.seq, seq, `${element}: ${phase.id} does not happen twice`);
        }
    }
});

test('the stance turns most attacks and opens to the counter element and one school', () => {
    const { taken, weak } = ELEMENTAL_BOSS_FORM_TUNING.stance;
    for (const element of DUNGEON_ELEMENTS) {
        const session = wait(atHealth(watched(element), 79));
        const counter = ELEMENTAL_DUNGEONS[element].weakTo, school = ELEMENTAL_BOSS_KITS[element].stanceSchool;
        const other = school === 'Genjutsu' ? 'Bukijutsu' : 'Genjutsu';
        assert.equal(soloPveBossFormMultiplier(session, 'player', { element, type: other }), taken, `${element}: its own nature is turned`);
        assert.equal(soloPveBossFormMultiplier(session, 'player', { element: counter, type: other }), weak, `${element}: ${counter} breaks in`);
        assert.equal(soloPveBossFormMultiplier(session, 'player', { element, type: school }), weak, `${element}: ${school} breaks in`);
        assert.equal(soloPveBossFormMultiplier(session, 'enemy'), 1, `${element}: the stance hits no harder`);
    }
});

test('the charge gathers, lands if ignored, and breaks into a stagger when answered', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const name = ELEMENTAL_BOSS_PLANS[element].phases[1].mechanic!.name;
        let session = wait(atHealth(watched(element), 49));
        for (let guard = 0; !session.bossForms!.charge && guard < 12; guard++) session = wait(session);
        const charge = session.bossForms!.charge!;
        assert.ok(charge, `${element}: ${name} is gathered`);
        assert.equal(charge.breakAt, Math.floor(session.enemy.maxHp * ELEMENTAL_BOSS_FORM_TUNING.charge.breakPct / 100));

        const ignored = pass(structuredClone(session), 2);
        assert.ok(ignored.log.some(line => line.includes(`releases ${name}`)), `${element}: an ignored ${name} lands`);

        // Answered: the boss has lost the break share since it began gathering.
        const answered = structuredClone(session);
        answered.enemy = { ...answered.enemy, hp: Math.min(answered.enemy.hp, charge.hpAtArm) - charge.breakAt };
        const after = wait(answered);
        assert.equal(after.bossForms!.charge, undefined);
        assert.ok(after.log.some(line => line.includes(`${name} is broken`)), `${element}: ${name} breaks`);
        assert.equal(after.log.some(line => line.includes(`releases ${name}`)), false, 'a broken charge never lands');
    }
});

test('the burn hits harder, costs the boss its own health, and leads with a signature it learned', () => {
    for (const element of DUNGEON_ELEMENTS) {
        let session = wait(atHealth(watched(element), 19));
        assert.ok(session.bossForms!.triggered.includes(`${element.toLowerCase()}-burn`));
        assert.equal(soloPveBossFormMultiplier(session, 'enemy'), ELEMENTAL_BOSS_FORM_TUNING.burn.dealt);
        const kit = ELEMENTAL_BOSS_KITS[element];
        const ids = (session.enemy.character.jutsu as Array<{ id: string }>).map(jutsu => jutsu.id);
        assert.ok(ids.includes(kit.signature), `${element}: learned ${kit.signature}`);
        assert.equal(ids.includes(kit.utilities[0]), false, `${element}: dropped ${kit.utilities[0]}`);
        // The cost shows in the log every turn; the boss's own kit can heal, so the log is read rather than its health.
        const before = session.log.length;
        session = pass(session, 3);
        const burn = Math.floor(session.enemy.maxHp * ELEMENTAL_BOSS_FORM_TUNING.burn.burnPct / 100);
        const costs = session.log.slice(before).map(line => /costs .+? (\d+) HP/.exec(line)?.[1]).filter(Boolean).map(Number);
        assert.ok(costs.length >= 2, `${element}: the burn was paid ${costs.length} times in three rounds`);
        assert.ok(costs.every(cost => cost === burn), `${element}: each turn costs ${burn}, not ${costs.join(', ')}`);
    }
});
