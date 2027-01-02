import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { MAX_ROUNDS } from '../combat-core/constants.js';
import type { PvpFighter } from '../pvp/session.js';
import { applySoloPveAction } from './_engine.js';
import { bossHoldFloor, bossHoldRaised, bossHoldStands, sealBossHold } from './_boss-hold.js';
import { breakRaisedBossHoldsAtRest, settleRaisedBossHolds, type BossHoldProofs } from './_boss-hold-proof.js';
import { executeSoloPveAction, type SoloPveActionServiceDeps } from './_action-service.js';
import { createSoloPveSession, SOLO_PVE_TERMINAL_TTL_SECONDS, type SoloPveSession } from './_session.js';
import { DUNGEON_BOSS_ACTIVE_TTL_SECONDS, dungeonBossHoldLinks } from '../dungeon/_ai-fight.js';

/*
 * Phase 4 spike (docs/elemental-relic-dungeons-plan.md): an Elemental Relic
 * Dungeon boss fight pauses at its Card Hold (66%) and Beast Hold (33%). The
 * fight stays parked as a solo-PvE session while the player wins the duel in
 * its own mode, and resumes only when the run holds that duel's win. These run
 * the real engine and the real action service over an in-memory store.
 */

const NOW = 1_800_000_000_000;
const RUN = 'run-token-holds-1';

function makeFighter(name: string, pos: number, over: Partial<PvpFighter> = {}): PvpFighter {
    return {
        name,
        hp: 1_000, maxHp: 1_000, chakra: 500, maxChakra: 500, stamina: 500, maxStamina: 500,
        shield: 0, statuses: [], pos,
        character: {
            level: 100, specialty: 'Taijutsu',
            stats: { taijutsuOffense: 1_200, taijutsuDefense: 600 },
            jutsu: [], pvpItems: [], equipment: {},
        },
        ...over,
    };
}

/** A held elemental boss fight, its boss on `enemyHp` of 2,000. */
function heldFight(enemyHp: number): SoloPveSession {
    const session = createSoloPveSession({
        sessionId: 'aifight-holds', ownerSlug: 'alice',
        encounter: { kind: 'generic-ai', id: 'dungeon-boss', level: 50 },
        player: makeFighter('Alice', 62),
        enemy: makeFighter('Cinder Warden', 63, {
            hp: enemyHp, maxHp: 2_000,
            character: { level: 50, specialty: 'Taijutsu', stats: { taijutsuOffense: 50, taijutsuDefense: 100 }, jutsu: [], pvpItems: [], equipment: {} },
        }),
        now: NOW,
        difficultyEnemyLevel: 50,
        activeTtlSeconds: DUNGEON_BOSS_ACTIVE_TTL_SECONDS,
    });
    const [card, beast] = dungeonBossHoldLinks({ runToken: RUN, element: 'Fire' });
    sealBossHold(session, card, [beast]);
    return session;
}

function memoryDeps(start: SoloPveSession, proofs: () => BossHoldProofs, now: () => number) {
    const rows = new Map<string, SoloPveSession>([[start.sessionId, structuredClone(start)]]);
    let writes = 0;
    const deps: SoloPveActionServiceDeps = {
        read: async (id) => structuredClone(rows.get(id) ?? null),
        write: async (value) => { writes++; rows.set(value.sessionId, structuredClone(value)); },
        lock: async (_key, fn) => fn(),
        now,
        engineOptions: { escapeSucceeds: () => true },
        holdProofs: async (owner, runToken) => (owner === 'alice' && runToken === RUN ? proofs() : { card: false, pet: false }),
        reconcileLapsed: async () => { throw new Error('a parked fight must not lapse'); },
    };
    return { deps, rows, writes: () => writes };
}

let move = 0;
const command = (session: SoloPveSession, action: Parameters<typeof applySoloPveAction>[1]) => ({
    sessionId: session.sessionId, ownerSlug: 'alice', expectedVersion: session.version,
    moveToken: `hold-move-${++move}-abcdef`, action,
});

describe('Dungeon boss Holds (Phase 4)', () => {
    it('floors the boss at 66%, raises the Card Hold and pauses the fight', () => {
        const session = heldFight(1_400);
        assert.equal(bossHoldFloor(session), 1_320);
        const hit = applySoloPveAction(session, { type: 'basicAttack' });
        assert.equal(hit.applied, true, String(hit.reason));
        assert.equal(hit.session.enemy.hp, 1_320, 'no blow takes the boss past the Hold');
        assert.equal(bossHoldRaised(hit.session), true);
        assert.ok(hit.session.log.some(line => line.startsWith('The Card Hold rises around Cinder Warden.')), hit.session.log.join(' | '));
        const refused = applySoloPveAction(hit.session, { type: 'basicAttack' });
        assert.deepEqual([refused.applied, refused.reason], [false, 'boss-hold-raised']);
        // Leaving is never refused by the Hold (the engine's own flee rules still apply).
        const fled = applySoloPveAction(hit.session, { type: 'flee' }, { escapeSucceeds: () => true });
        assert.notEqual(fled.reason, 'boss-hold-raised');
        const abandoned = applySoloPveAction(hit.session, { type: 'abandon' });
        assert.notEqual(abandoned.reason, 'boss-hold-raised');
    });

    it('parks an exhausted player at the Hold and continues the pending turn once after the duel', async () => {
        const start = heldFight(1_400);
        start.ap.player = 40;
        const hit = applySoloPveAction(start, { type: 'basicAttack' });
        assert.equal(hit.applied, true);
        const paused = hit.session;
        assert.ok(bossHoldRaised(paused));
        assert.equal(paused.round, start.round, paused.log.join(' | '));
        assert.equal(paused.enemy.hp, bossHoldFloor(paused));
        assert.equal(paused.ap.player, 0);
        assert.equal(paused.player.hp, start.player.hp);
        assert.equal(applySoloPveAction(paused, { type: 'abandon' }).session.outcome, 'loss');
        const store = memoryDeps(paused, () => ({ card: true, pet: false }), () => NOW);
        const atRest = { ...store.deps, readProofs: store.deps.holdProofs };
        const continued = (await breakRaisedBossHoldsAtRest(paused.sessionId, atRest))!;
        assert.equal(continued.round, start.round + 1);
        assert.equal(continued.activeSide, 'player');
        assert.equal(continued.expiresAt, paused.expiresAt);
        assert.equal(continued.version, paused.version + 1);
        assert.equal(bossHoldRaised(continued), false);
        assert.deepEqual(await breakRaisedBossHoldsAtRest(paused.sessionId, atRest), continued);
        assert.equal(store.writes(), 1);
    });

    it('continues an interrupted companion turn without giving the summon a second phase', async () => {
        const start = heldFight(1_321);
        start.companion = {
            ...makeFighter('Fang', 64), petId: 'pet-1', baseDamage: 100,
            happiness: 100, loyal: true, moves: [], cooldowns: {}, roundsLeft: 4, pveGearId: '',
        };
        const paused = applySoloPveAction(start, { type: 'wait' }).session;
        assert.ok(bossHoldRaised(paused), paused.log.join(' | '));
        assert.equal(paused.enemy.hp, 1_320);
        assert.equal(paused.activeSide, 'enemy');
        assert.equal(paused.player.hp, start.player.hp);
        assert.equal(paused.companion?.roundsLeft, 3);
        assert.equal(applySoloPveAction(paused, { type: 'abandon' }).session.outcome, 'loss');
        const companionActions = (s: SoloPveSession) => s.events.filter(event => event.actor === 'companion').length;
        const count = companionActions(paused);
        assert.ok(count > 0);
        const proofs = async () => ({ card: true, pet: false });
        assert.equal(await settleRaisedBossHolds(paused, proofs), true);
        assert.equal(paused.activeSide, 'player');
        assert.equal(paused.round, start.round + 1);
        assert.equal(paused.companion?.roundsLeft, 3);
        assert.equal(companionActions(paused), count);
        assert.equal(await settleRaisedBossHolds(paused, proofs), false);
    });

    it('keeps a terminal receipt if the resumed enemy turn reaches the round limit', async () => {
        const start = heldFight(1_400);
        start.ap.player = 40;
        start.round = MAX_ROUNDS;
        const paused = applySoloPveAction(start, { type: 'basicAttack' }).session;
        assert.equal(paused.status, 'active');
        assert.ok(bossHoldRaised(paused));
        const at = NOW + 90_000;
        const { deps, writes } = memoryDeps(paused, () => ({ card: true, pet: false }), () => at);
        const read = () => breakRaisedBossHoldsAtRest(paused.sessionId, { ...deps, readProofs: deps.holdProofs });
        const finished = (await read())!;
        assert.equal(finished.terminalReason, 'round-limit');
        assert.equal(finished.terminalEvidence?.finishedAt, at);
        assert.equal(finished.terminalEvidence?.finalVersion, paused.version + 1);
        assert.equal(finished.expiresAt, at + SOLO_PVE_TERMINAL_TTL_SECONDS * 1000);
        assert.deepEqual(await read(), finished);
        assert.equal(writes(), 1);
    });

    it('stays parked through a long duel, and resumes only on the run\'s own Card hold win', async () => {
        let clock = NOW;
        let proofs: BossHoldProofs = { card: false, pet: false };
        const store = memoryDeps(heldFight(1_400), () => proofs, () => clock);
        let current = store.rows.get('aifight-holds')!;

        const raise = await executeSoloPveAction(command(current, { type: 'basicAttack' }), store.deps);
        assert.equal(raise.body.applied, true, raise.body.reason ?? '');
        current = store.rows.get('aifight-holds')!;
        assert.equal(bossHoldRaised(current), true);

        // The player is away in a Chronicle match for 90 minutes. The session
        // (2 h after its last action) is still live, and nothing breaks the Hold.
        clock = NOW + 90 * 60_000;
        const early = await executeSoloPveAction(command(current, { type: 'basicAttack' }), store.deps);
        assert.equal(early.status, 200);
        assert.deepEqual([early.body.applied, early.body.reason], [false, 'boss-hold-raised']);
        assert.equal(bossHoldRaised(store.rows.get('aifight-holds')!), true);

        // A beast hold win does not open the Card Hold.
        proofs = { card: false, pet: true };
        const wrong = await executeSoloPveAction(command(current, { type: 'basicAttack' }), store.deps);
        assert.equal(wrong.body.reason, 'boss-hold-raised');

        proofs = { card: true, pet: false };
        const resumed = await executeSoloPveAction(command(current, { type: 'basicAttack' }), store.deps);
        assert.equal(resumed.body.applied, true, resumed.body.reason ?? '');
        current = store.rows.get('aifight-holds')!;
        assert.equal(current.bossHold?.name, 'Beast Hold', 'the Beast Hold now stands, un-raised');
        assert.equal(bossHoldRaised(current), false);
        assert.ok(current.enemy.hp < 1_320, 'the blow after the duel lands');
        assert.ok(current.log.includes('The Card Hold breaks, and the fight goes on.'), current.log.join(' | '));
        assert.equal(current.expiresAt, clock + DUNGEON_BOSS_ACTIVE_TTL_SECONDS * 1000);
    });

    it('floors at 33% for the Beast Hold, and the boss falls once both are broken', async () => {
        const session = heldFight(1_400);
        session.bossHold = { ...dungeonBossHoldLinks({ runToken: RUN, element: 'Fire' })[1], broken: false };
        session.enemy = { ...session.enemy, hp: 700 };
        const hit = applySoloPveAction(session, { type: 'basicAttack' });
        assert.equal(hit.session.enemy.hp, 660);
        assert.equal(bossHoldRaised(hit.session), true);
        assert.equal(await settleRaisedBossHolds(hit.session, async () => ({ card: true, pet: false })), false);
        assert.equal(await settleRaisedBossHolds(hit.session, async () => ({ card: true, pet: true })), true);
        assert.equal(bossHoldStands(hit.session), false);
        hit.session.enemy = { ...hit.session.enemy, hp: 5 };
        const done = applySoloPveAction(hit.session, { type: 'basicAttack' }).session;
        assert.deepEqual([done.status, done.winner], ['done', 'player']);
    });

    it('breaks a Hold the run already won in the same step it rises (a retried boss fight)', async () => {
        const store = memoryDeps(heldFight(1_400), () => ({ card: true, pet: false }), () => NOW);
        const current = store.rows.get('aifight-holds')!;
        const hit = await executeSoloPveAction(command(current, { type: 'basicAttack' }), store.deps);
        assert.equal(hit.body.applied, true, hit.body.reason ?? '');
        const saved = store.rows.get('aifight-holds')!;
        assert.equal(saved.bossHold?.name, 'Beast Hold');
        assert.equal(bossHoldRaised(saved), false);
    });

    it('breaks on the state read too, as a new session version', async () => {
        const raised = applySoloPveAction(heldFight(1_400), { type: 'basicAttack' }).session;
        assert.equal(bossHoldRaised(raised), true);
        const rows = new Map([[raised.sessionId, structuredClone(raised)]]);
        const deps = {
            read: async (id: string) => structuredClone(rows.get(id) ?? null),
            write: async (value: SoloPveSession) => { rows.set(value.sessionId, structuredClone(value)); },
            lock: async <T>(_key: string, fn: () => Promise<T>) => fn(),
            now: () => NOW + 60_000,
        };
        const unchanged = await breakRaisedBossHoldsAtRest(raised.sessionId, { ...deps, readProofs: async () => ({ card: false, pet: false }) });
        assert.equal(unchanged?.version, raised.version);
        const broken = await breakRaisedBossHoldsAtRest(raised.sessionId, { ...deps, readProofs: async () => ({ card: true, pet: false }) });
        assert.equal(broken?.version, raised.version + 1);
        assert.equal(bossHoldRaised(rows.get(raised.sessionId)!), false);
    });

    it('each lost hold duel costs 20% of max HP, charged once, and a win still breaks the Hold', async () => {
        const raised = applySoloPveAction(heldFight(1_400), { type: 'basicAttack' }).session;
        assert.equal(raised.bossHold?.charged, 0, 'sealed with the run\'s losses at the start');
        const hp = raised.player.hp;
        // Two Card hold duels lost: 2 x 200 of 1,000 max HP.
        assert.equal(await settleRaisedBossHolds(raised, async () => ({ card: false, pet: false, losses: { card: 2, pet: 0 } })), true);
        assert.equal(raised.player.hp, hp - 400);
        assert.equal(raised.bossHold?.charged, 2);
        assert.ok(raised.log.includes('Alice lost the Card duel and takes 400 damage while the Card Hold stands.'), raised.log.join(' | '));
        // Read again with nothing new: no second charge.
        assert.equal(await settleRaisedBossHolds(raised, async () => ({ card: false, pet: false, losses: { card: 2, pet: 0 } })), false);
        assert.equal(raised.player.hp, hp - 400);
        // A beast loss is not this Hold's to charge.
        assert.equal(await settleRaisedBossHolds(raised, async () => ({ card: false, pet: false, losses: { card: 2, pet: 3 } })), false);
        // A third loss, then the win, in one read: charged, then broken.
        assert.equal(await settleRaisedBossHolds(raised, async () => ({ card: true, pet: false, losses: { card: 3, pet: 3 } })), true);
        assert.equal(raised.player.hp, hp - 600);
        assert.equal(raised.bossHold?.name, 'Beast Hold');
        assert.equal(raised.bossHold?.charged, 0, 'the Beast Hold keeps its own sealed baseline');
    });

    it('losses from before this fight are never charged, and a charge to 0 HP loses the fight', async () => {
        const session = heldFight(1_400);
        const [card, beast] = dungeonBossHoldLinks({ runToken: RUN, element: 'Fire', lossesAtStart: { card: 4, pet: 1 } });
        sealBossHold(session, card, [beast]);
        const raised = applySoloPveAction(session, { type: 'basicAttack' }).session;
        assert.equal(await settleRaisedBossHolds(raised, async () => ({ card: false, pet: false, losses: { card: 4, pet: 1 } })), false);
        raised.player = { ...raised.player, hp: 150 };
        assert.equal(await settleRaisedBossHolds(raised, async () => ({ card: true, pet: false, losses: { card: 5, pet: 1 } })), true);
        assert.deepEqual([raised.player.hp, raised.status, raised.winner, raised.terminalReason], [0, 'done', 'enemy', 'knockout']);
        assert.equal(raised.bossHold?.name, 'Card Hold', 'a lost fight breaks nothing');
    });

    it('a parked fight lapses like any other once its 2 hours run out', async () => {
        const raised = applySoloPveAction(heldFight(1_400), { type: 'basicAttack' }).session;
        let lapsed = 0;
        const store = memoryDeps(raised, () => ({ card: true, pet: true }), () => raised.expiresAt + 1);
        store.deps.reconcileLapsed = async () => { lapsed++; };
        const late = await executeSoloPveAction(command(raised, { type: 'basicAttack' }), store.deps);
        assert.equal(late.status, 410);
        assert.equal(lapsed, 1);
    });
});

describe('the final cost of a paused dungeon duel', () => {
    const lost = () => ({ card: true, pet: false, losses: { card: 1, pet: 0 } });
    function parked() {
        const session = applySoloPveAction(heldFight(1_400), { type: 'basicAttack' }).session;
        session.player.hp = 200;
        session.itemsUsed = { 'field-tonic': 1 };
        return session;
    }
    function checkLoss(session: SoloPveSession, version: number, at: number) {
        assert.equal(session.status, 'done');
        assert.equal(session.player.hp, 0);
        assert.equal(session.terminalEvidence?.winner, 'enemy');
        assert.equal(session.terminalEvidence.outcome, 'loss');
        assert.equal(session.terminalEvidence.reason, 'knockout');
        assert.equal(session.terminalEvidence.finalVersion, version);
        assert.equal(session.terminalEvidence.finishedAt, at);
        assert.deepEqual(session.terminalEvidence.itemsUsed, { 'field-tonic': 1 });
        assert.equal(session.expiresAt, at + SOLO_PVE_TERMINAL_TTL_SECONDS * 1_000);
    }

    it('reconnecting just before the active deadline retains a complete loss until settlement', async () => {
        const raised = parked(), at = raised.expiresAt - 1;
        const { deps, writes } = memoryDeps(raised, lost, () => at);
        const stored = { read: deps.read, write: deps.write, lock: deps.lock, now: deps.now, readProofs: deps.holdProofs };
        const closed = (await breakRaisedBossHoldsAtRest(raised.sessionId, stored))!;
        checkLoss(closed, raised.version + 1, at);
        assert.deepEqual(await breakRaisedBossHoldsAtRest(raised.sessionId, stored), closed);
        assert.equal(writes(), 1);
    });

    it('a fatal charge before an action leaves a repeatable loss receipt without casting', async () => {
        const raised = parked(), at = NOW + 30_000;
        const { deps, rows, writes } = memoryDeps(raised, lost, () => at);
        const request = command(raised, { type: 'basicAttack' });
        const result = await executeSoloPveAction(request, deps);
        assert.equal(result.body.applied, false);
        const closed = rows.get(raised.sessionId)!;
        checkLoss(closed, raised.version + 1, at);
        assert.equal(closed.terminalEvidence?.finalMoveToken, request.moveToken);
        assert.equal(closed.enemy.hp, raised.enemy.hp);
        assert.equal((await executeSoloPveAction(request, deps)).body.duplicate, true);
        assert.equal(writes(), 1);
    });
});
