import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import {
    applyDungeonCardTerminal,
    applyDungeonPetTerminal,
    dungeonCardMatchId,
    dungeonCardWasWon,
    dungeonPetWasWon,
    resolveDungeonCardAuthority,
    resolveDungeonPetAuthority,
    resolveExactDungeonRun,
} from './_encounter-proof.js';
import { dungeonCardHoldAttempt, dungeonHoldLosses } from './_proof-state.js';

const RUN_TOKEN = 'dungeonrun0001';
const WARDEN_PROOF = 'wardenproof0001';

function wardenCharacter() {
    return {
        name: 'Kiri',
        activeDungeonRun: {
            token: RUN_TOKEN,
            startedAt: 1,
            entry: 'key',
            combatAuthorityVersion: 1,
            wardenDefeated: true,
            wardenProofId: WARDEN_PROOF,
        },
    };
}

function wonCardCharacter() {
    const character = wardenCharacter();
    const matchId = dungeonCardMatchId(character.name, RUN_TOKEN);
    const out = applyDungeonCardTerminal({ character, dungeonRunToken: RUN_TOKEN, matchId, outcome: 'player', now: 20 });
    assert.equal(out.ok, true);
    if (!out.ok) throw new Error('Card proof fixture failed.');
    return { character: out.character, matchId };
}

describe('Dungeon encounter proof authority', () => {
    it('derives one stable Card match id and resolves only the exact active run', () => {
        const character = wardenCharacter();
        const lower = dungeonCardMatchId('kiri', RUN_TOKEN);
        assert.equal(lower, dungeonCardMatchId(' KIRI ', RUN_TOKEN));
        assert.match(lower, /^[0-9a-f]{64}$/);
        assert.equal(resolveExactDungeonRun(character, RUN_TOKEN).activeRun, character.activeDungeonRun);
        assert.equal(resolveDungeonCardAuthority({ playerName: 'Kiri', character, dungeonRunToken: RUN_TOKEN }).matchId, lower);
        assert.throws(() => resolveDungeonCardAuthority({
            playerName: 'Other', character, dungeonRunToken: RUN_TOKEN,
        }), /player does not match/);
        assert.throws(() => resolveExactDungeonRun(character, 'replacedrun0001'), /active Dungeon run/);
        assert.throws(() => resolveExactDungeonRun({ ...character, activeDungeonRun: null }, RUN_TOKEN), /active Dungeon run/);
        assert.throws(() => resolveDungeonCardAuthority({
            playerName: 'Kiri',
            character: { name: 'Kiri', activeDungeonRun: { token: RUN_TOKEN } },
            dungeonRunToken: RUN_TOKEN,
        }), /Warden win/);
    });

    it('binds Card proof identity to the canonical save slug, not display punctuation', () => {
        const character = { ...wardenCharacter(), name: 'Tyler R.' };
        const authority = resolveDungeonCardAuthority({
            playerName: 'tylerr',
            character,
            dungeonRunToken: RUN_TOKEN,
        });
        assert.equal(authority.playerName, 'tylerr');
        assert.equal(authority.matchId, dungeonCardMatchId('Tyler R.', RUN_TOKEN));
        const applied = applyDungeonCardTerminal({
            character,
            dungeonRunToken: RUN_TOKEN,
            matchId: authority.matchId,
            outcome: 'player',
            now: 21,
        });
        assert.equal(applied.ok, true);
    });

    it('records Card losses without qualifying and replays only an identical terminal proof', () => {
        const character = wardenCharacter();
        const matchId = dungeonCardMatchId(character.name, RUN_TOKEN);
        const loss = applyDungeonCardTerminal({ character, dungeonRunToken: RUN_TOKEN, matchId, outcome: 'opponent', now: 20 });
        assert.equal(loss.ok, true);
        if (!loss.ok) return;
        assert.equal(loss.alreadyApplied, false);
        assert.equal(dungeonCardWasWon(loss.character.activeDungeonRun as Record<string, unknown>), false);

        const replay = applyDungeonCardTerminal({ character: loss.character, dungeonRunToken: RUN_TOKEN, matchId, outcome: 'opponent', now: 99 });
        assert.equal(replay.ok, true);
        if (!replay.ok) return;
        assert.equal(replay.alreadyApplied, true);
        assert.equal(replay.character, loss.character);

        const drift = applyDungeonCardTerminal({ character: loss.character, dungeonRunToken: RUN_TOKEN, matchId, outcome: 'player', now: 99 });
        assert.equal(drift.ok, false);
        if (!drift.ok) assert.match(drift.error, /conflicts/);
    });

    it('accepts only the run-bound Card win and seals it against replacement', () => {
        const character = wardenCharacter();
        const matchId = dungeonCardMatchId(character.name, RUN_TOKEN);
        const unrelated = applyDungeonCardTerminal({ character, dungeonRunToken: RUN_TOKEN, matchId: 'unrelatedproof0001', outcome: 'player' });
        assert.equal(unrelated.ok, false);

        const won = applyDungeonCardTerminal({ character, dungeonRunToken: RUN_TOKEN, matchId, outcome: 'player', now: 20 });
        assert.equal(won.ok, true);
        if (!won.ok) return;
        assert.equal(dungeonCardWasWon(won.character.activeDungeonRun as Record<string, unknown>), true);
        const active = won.character.activeDungeonRun as Record<string, unknown>;
        assert.equal(active.cardProofId, matchId);
        assert.equal(active.cardSettledAt, 20);

        const replaced = applyDungeonCardTerminal({
            character: { ...won.character, activeDungeonRun: { ...active, token: 'newdungeonrun01' } },
            dungeonRunToken: RUN_TOKEN,
            matchId,
            outcome: 'player',
        });
        assert.equal(replaced.ok, false);
    });

    it('requires the first two seals before Pet proof can be recorded', () => {
        assert.throws(() => resolveDungeonPetAuthority({ character: wardenCharacter(), dungeonRunToken: RUN_TOKEN }), /Card win/);
        const premature = applyDungeonPetTerminal({
            character: wardenCharacter(), dungeonRunToken: RUN_TOKEN,
            proofId: 'petproof0001', outcome: 'win', petIds: ['pet-1'], now: 30,
        });
        assert.equal(premature.ok, false);
        const wonCard = wonCardCharacter();
        assert.equal(resolveDungeonPetAuthority({ character: wonCard.character, dungeonRunToken: RUN_TOKEN }).dungeonRunToken, RUN_TOKEN);
    });

    it('records Pet loss/draw evidence but qualifies only an exact authoritative win', () => {
        const { character } = wonCardCharacter();
        const loss = applyDungeonPetTerminal({
            character, dungeonRunToken: RUN_TOKEN,
            proofId: 'petproof0001', outcome: 'loss', petIds: ['pet-1'], now: 30,
        });
        assert.equal(loss.ok, true);
        if (!loss.ok) return;
        assert.equal(dungeonPetWasWon(loss.character.activeDungeonRun as Record<string, unknown>), false);
        const replay = applyDungeonPetTerminal({
            character: loss.character, dungeonRunToken: RUN_TOKEN,
            proofId: 'petproof0001', outcome: 'loss', petIds: ['pet-1'], now: 99,
        });
        assert.equal(replay.ok, true);
        if (replay.ok) {
            assert.equal(replay.alreadyApplied, true);
            assert.equal(replay.character, loss.character);
        }
        for (const changed of [
            { outcome: 'win' as const, petIds: ['pet-1'] },
            { outcome: 'loss' as const, petIds: ['pet-2'] },
        ]) {
            const drift = applyDungeonPetTerminal({
                character: loss.character, dungeonRunToken: RUN_TOKEN,
                proofId: 'petproof0001', ...changed,
            });
            assert.equal(drift.ok, false);
        }

        const fresh = wonCardCharacter().character;
        const win = applyDungeonPetTerminal({
            character: fresh, dungeonRunToken: RUN_TOKEN,
            proofId: 'petproof0002', outcome: 'win', petIds: ['pet-1'], now: 40,
        });
        assert.equal(win.ok, true);
        if (!win.ok) return;
        assert.equal(dungeonPetWasWon(win.character.activeDungeonRun as Record<string, unknown>), true);
        assert.deepEqual((win.character.activeDungeonRun as Record<string, unknown>).petLastPetIds, ['pet-1']);
        const replacedRun = applyDungeonPetTerminal({
            character: { ...win.character, activeDungeonRun: null }, dungeonRunToken: RUN_TOKEN,
            proofId: 'petproof0002', outcome: 'win', petIds: ['pet-1'],
        });
        assert.equal(replacedRun.ok, false);
    });
});

describe('Dungeon guardian and hold proof slots', () => {
    function bothGuardiansWon() {
        const { character } = wonCardCharacter();
        const pet = applyDungeonPetTerminal({ character, dungeonRunToken: RUN_TOKEN, proofId: 'guardianpet0001', outcome: 'win', petIds: ['pet-1'], now: 30 });
        assert.equal(pet.ok, true);
        if (!pet.ok) throw new Error('Pet proof fixture failed.');
        return pet.character;
    }

    it('keeps the guardian slot byte-identical to the old single proof', () => {
        assert.equal(dungeonCardMatchId('Kiri', RUN_TOKEN, 'guardian'), dungeonCardMatchId('Kiri', RUN_TOKEN));
        const { character, matchId } = wonCardCharacter();
        const run = character.activeDungeonRun as Record<string, unknown>;
        assert.equal(run.cardProofId, matchId);
        assert.equal(dungeonCardWasWon(run, 'guardian'), true);
        assert.equal(Object.keys(run).some((key) => key.startsWith('cardHold')), false, 'a guardian win writes no hold field');
    });

    it('gives the hold its own match id, and opens it only after both guardians', () => {
        const hold = dungeonCardMatchId('Kiri', RUN_TOKEN, 'hold');
        assert.match(hold, /^[0-9a-f]{64}$/);
        assert.notEqual(hold, dungeonCardMatchId('Kiri', RUN_TOKEN));
        assert.throws(() => dungeonCardMatchId('Kiri', RUN_TOKEN, 'boss' as never), /slot is invalid/);

        const onlyCard = wonCardCharacter().character;
        assert.throws(() => resolveDungeonCardAuthority({ playerName: 'Kiri', character: onlyCard, dungeonRunToken: RUN_TOKEN, slot: 'hold' }), /Both Dungeon guardians/);
        assert.equal(applyDungeonCardTerminal({ character: onlyCard, dungeonRunToken: RUN_TOKEN, matchId: hold, outcome: 'player', slot: 'hold' }).ok, false);

        const ready = bothGuardiansWon();
        const authority = resolveDungeonCardAuthority({ playerName: 'Kiri', character: ready, dungeonRunToken: RUN_TOKEN, slot: 'hold' });
        assert.equal(authority.matchId, hold);
        assert.equal(authority.slot, 'hold');
    });

    it('records a hold win apart from the guardian, and refuses the guardian proof for the hold', () => {
        const ready = bothGuardiansWon();
        const guardianId = dungeonCardMatchId('Kiri', RUN_TOKEN);
        assert.equal(applyDungeonCardTerminal({ character: ready, dungeonRunToken: RUN_TOKEN, matchId: guardianId, outcome: 'player', slot: 'hold' }).ok, false);

        const hold = dungeonCardMatchId('Kiri', RUN_TOKEN, 'hold');
        const lost = applyDungeonCardTerminal({ character: ready, dungeonRunToken: RUN_TOKEN, matchId: hold, outcome: 'opponent', slot: 'hold', now: 40 });
        assert.equal(lost.ok, true);
        if (!lost.ok) return;
        const afterLoss = lost.character.activeDungeonRun as Record<string, unknown>;
        assert.equal(dungeonCardWasWon(afterLoss, 'hold'), false);
        assert.equal(dungeonCardWasWon(afterLoss), true, 'losing the hold keeps the guardian win');

        const replay = applyDungeonCardTerminal({ character: { ...lost.character }, dungeonRunToken: RUN_TOKEN, matchId: hold, outcome: 'opponent', slot: 'hold', now: 41 });
        assert.equal(replay.ok, true, 'a replay of the same terminal is idempotent');
        if (!replay.ok) return;
        assert.equal(replay.alreadyApplied, true);
    });

    it('orders the beast hold after the card hold and keeps each Showdown session to its own slot', () => {
        const ready = bothGuardiansWon();
        assert.throws(() => resolveDungeonPetAuthority({ character: ready, dungeonRunToken: RUN_TOKEN, slot: 'hold' }), /Card hold must be broken/);
        const hold = dungeonCardMatchId('Kiri', RUN_TOKEN, 'hold');
        const cardHold = applyDungeonCardTerminal({ character: ready, dungeonRunToken: RUN_TOKEN, matchId: hold, outcome: 'player', slot: 'hold', now: 50 });
        assert.equal(cardHold.ok, true);
        if (!cardHold.ok) return;
        const run = cardHold.character.activeDungeonRun as Record<string, unknown>;
        assert.equal(dungeonCardWasWon(run, 'hold'), true);
        assert.equal(resolveDungeonPetAuthority({ character: cardHold.character, dungeonRunToken: RUN_TOKEN, slot: 'hold' }).slot, 'hold');

        const withSessions = { ...cardHold.character, activeDungeonRun: { ...run, petArenaSessionId: 'guardiansession1', petHoldArenaSessionId: 'holdsession00001' } };
        const crossed = applyDungeonPetTerminal({ character: withSessions, dungeonRunToken: RUN_TOKEN, proofId: 'guardiansession1', outcome: 'win', petIds: ['pet-1'], slot: 'hold' });
        assert.equal(crossed.ok, false, 'the guardian battle cannot prove the hold');

        const beastHold = applyDungeonPetTerminal({ character: withSessions, dungeonRunToken: RUN_TOKEN, proofId: 'holdsession00001', outcome: 'win', petIds: ['pet-1'], slot: 'hold', now: 60 });
        assert.equal(beastHold.ok, true);
        if (!beastHold.ok) return;
        const done = beastHold.character.activeDungeonRun as Record<string, unknown>;
        assert.equal(dungeonPetWasWon(done, 'hold'), true);
        assert.equal(done.petHoldProofId, 'holdsession00001');
        assert.equal(done.petProofId, 'guardianpet0001', 'the guardian proof is untouched');
    });

    it('counts each lost beast hold battle once, for the boss fight to charge', () => {
        const ready = bothGuardiansWon();
        const cardHold = applyDungeonCardTerminal({ character: ready, dungeonRunToken: RUN_TOKEN, matchId: dungeonCardMatchId('Kiri', RUN_TOKEN, 'hold'), outcome: 'player', slot: 'hold', now: 50 });
        if (!cardHold.ok) return assert.fail('card hold');
        const run = cardHold.character.activeDungeonRun as Record<string, unknown>;
        const character = { ...cardHold.character, activeDungeonRun: { ...run, petHoldArenaSessionId: 'holdsession00001' } };
        const lost = applyDungeonPetTerminal({ character, dungeonRunToken: RUN_TOKEN, proofId: 'holdsession00001', outcome: 'loss', petIds: ['pet-1'], slot: 'hold', now: 60 });
        if (!lost.ok) return assert.fail('loss');
        assert.deepEqual(dungeonHoldLosses(lost.character.activeDungeonRun as Record<string, unknown>), { card: 0, pet: 1 });
        const replay = applyDungeonPetTerminal({ character: lost.character, dungeonRunToken: RUN_TOKEN, proofId: 'holdsession00001', outcome: 'loss', petIds: ['pet-1'], slot: 'hold', now: 61 });
        if (!replay.ok) return assert.fail('replay');
        assert.equal(replay.alreadyApplied, true);
        assert.deepEqual(dungeonHoldLosses(replay.character.activeDungeonRun as Record<string, unknown>), { card: 0, pet: 1 }, 'a replay is not a second loss');
        const again = applyDungeonPetTerminal({ character: { ...lost.character, activeDungeonRun: { ...(lost.character.activeDungeonRun as object), petHoldArenaSessionId: 'holdsession00002' } },
            dungeonRunToken: RUN_TOKEN, proofId: 'holdsession00002', outcome: 'draw', petIds: ['pet-1'], slot: 'hold', now: 70 });
        if (!again.ok) return assert.fail('second');
        assert.deepEqual(dungeonHoldLosses(again.character.activeDungeonRun as Record<string, unknown>), { card: 0, pet: 2 }, 'a draw counts as a loss');
    });

    it('lets a lost Card hold be fought again as a new match, while a lost guardian stays lost', () => {
        const ready = bothGuardiansWon();
        const first = dungeonCardMatchId('Kiri', RUN_TOKEN, 'hold');
        const lost = applyDungeonCardTerminal({ character: ready, dungeonRunToken: RUN_TOKEN, matchId: first, outcome: 'opponent', slot: 'hold', now: 40 });
        assert.equal(lost.ok, true); if (!lost.ok) return;
        const run = lost.character.activeDungeonRun as Record<string, unknown>;
        assert.equal(dungeonCardHoldAttempt(run), 1);
        // The lost match's own settlement still replays.
        const replay = applyDungeonCardTerminal({ character: lost.character, dungeonRunToken: RUN_TOKEN, matchId: first, outcome: 'opponent', slot: 'hold', now: 41 });
        assert.equal(replay.ok && replay.alreadyApplied, true);
        // But it can never be turned into a win.
        assert.equal(applyDungeonCardTerminal({ character: lost.character, dungeonRunToken: RUN_TOKEN, matchId: first, outcome: 'player', slot: 'hold' }).ok, false);

        const second = dungeonCardMatchId('Kiri', RUN_TOKEN, 'hold', 1);
        assert.notEqual(second, first);
        assert.equal(resolveDungeonCardAuthority({ playerName: 'Kiri', character: lost.character, dungeonRunToken: RUN_TOKEN, slot: 'hold' }).matchId, second);
        const won = applyDungeonCardTerminal({ character: lost.character, dungeonRunToken: RUN_TOKEN, matchId: second, outcome: 'player', slot: 'hold', now: 50 });
        assert.equal(won.ok, true); if (!won.ok) return;
        assert.equal(dungeonCardWasWon(won.character.activeDungeonRun as Record<string, unknown>, 'hold'), true);

        // The guardian keeps its single match id and has no attempts.
        const guardianLoss = applyDungeonCardTerminal({ character: wardenCharacter(), dungeonRunToken: RUN_TOKEN, matchId: dungeonCardMatchId('Kiri', RUN_TOKEN), outcome: 'opponent', now: 20 });
        assert.equal(guardianLoss.ok, true); if (!guardianLoss.ok) return;
        assert.equal((guardianLoss.character.activeDungeonRun as Record<string, unknown>).cardHoldAttempt, undefined);
    });

    it('fights an elemental run guardians first: no Warden win is needed for either guardian', () => {
        const elemental = { name: 'Kiri', activeDungeonRun: { token: RUN_TOKEN, startedAt: 1, entry: 'key', element: 'Wind' } };
        assert.equal(resolveDungeonCardAuthority({ playerName: 'Kiri', character: elemental, dungeonRunToken: RUN_TOKEN }).slot, 'guardian');
        assert.throws(() => resolveDungeonPetAuthority({ character: elemental, dungeonRunToken: RUN_TOKEN }), /Card win/);
        const card = applyDungeonCardTerminal({ character: elemental, dungeonRunToken: RUN_TOKEN, matchId: dungeonCardMatchId('Kiri', RUN_TOKEN), outcome: 'player', now: 20 });
        assert.equal(card.ok, true); if (!card.ok) return;
        assert.equal(resolveDungeonPetAuthority({ character: card.character, dungeonRunToken: RUN_TOKEN }).slot, 'guardian');
        // A run with no element still needs its Warden first.
        assert.throws(() => resolveDungeonCardAuthority({ playerName: 'Kiri', character: { name: 'Kiri', activeDungeonRun: { token: RUN_TOKEN, startedAt: 1, entry: 'key' } }, dungeonRunToken: RUN_TOKEN }), /Warden win/);
    });
});
