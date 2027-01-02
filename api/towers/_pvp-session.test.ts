import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    TOWER_PVP_AFK_STRIKES_TO_FORFEIT,
    TOWER_PVP_FLOOR,
    activateReadyTowerPvpMatch,
    advanceExpiredTowerPvpTurn,
    assignTowerPvpTeams,
    createTowerPvpMatch,
    projectTowerPvpMatchForViewer,
    projectTowerPvpTerminal,
    towerPvpCombatRoster,
    type TowerPvpFighterSeed,
} from './_pvp-session.js';
import { checkTowerWinner, endTurn } from './_engine.js';
import { TURN_AFK_MS } from './_tower-mp.js';
import { hexDistance } from '../combat-core/grid.js';

const MATCH_ID = `tpvp-${'a'.repeat(32)}`;
const NOW = 1_800_000_000_000;

function fighter(slug: string, skill: number): TowerPvpFighterSeed {
    return {
        slug,
        displayName: slug.toUpperCase(),
        skill,
        character: {
            name: slug,
            level: 40,
            specialty: 'Taijutsu',
            maxHp: 1_000,
            maxChakra: 100,
            maxStamina: 100,
            stats: { strength: 200, speed: 160, defense: 150, intelligence: 120 },
            jutsu: [],
            pvpItems: [],
        },
    };
}

function seeds(): TowerPvpFighterSeed[] {
    return [fighter('alpha', 400), fighter('bravo', 300), fighter('charlie', 200), fighter('delta', 100)];
}

function match() {
    return createTowerPvpMatch({ matchId: MATCH_ID, fighters: seeds(), seed: 7, now: NOW });
}

describe('Tower MPvP session authority', () => {
    it('seals varied mirrored positions once without changing the roster', () => {
        const seen = new Set<string>();
        for (let seed = 0; seed < 20; seed++) {
            const input = { matchId: MATCH_ID, fighters: seeds(), seed, now: NOW };
            const created = createTowerPvpMatch(input);
            const positions = Object.fromEntries(created.combat.actors.map(a => [a.id, a.pos]));
            assert.deepEqual(created, createTowerPvpMatch(input));
            assert.equal(new Set(Object.values(positions)).size, 4);
            for (let i = 0; i < 2; i++) {
                assert.equal(positions[`violet-${i}`], 119 - positions[`amber-${i}`]!);
                assert.equal(hexDistance(positions[`amber-${i}`]!, positions[`violet-${i}`]!), 9);
            }
            seen.add(JSON.stringify(positions));
        }
        assert.ok(seen.size > 5);
    });

    it('assigns exact balanced 2v2 teams independently of queue order', () => {
        const roster = assignTowerPvpTeams([seeds()[2]!, seeds()[0]!, seeds()[3]!, seeds()[1]!]);
        assert.deepEqual(roster.filter(member => member.teamId === 'amber').map(member => member.slug), ['alpha', 'delta']);
        assert.deepEqual(roster.filter(member => member.teamId === 'violet').map(member => member.slug), ['bravo', 'charlie']);
        assert.equal(new Set(roster.map(member => member.actorId)).size, 4);
        assert.equal(new Set(roster.map(member => member.controllerId)).size, 4);
    });

    it('rejects duplicate or incomplete rosters before a session is minted', () => {
        assert.throws(() => assignTowerPvpTeams(seeds().slice(0, 3)), /exactly 4/);
        const duplicate = seeds();
        duplicate[3] = fighter('alpha', 1);
        assert.throws(() => assignTowerPvpTeams(duplicate), /unique/);
    });

    it('mints a neutral embedded no-reward arena with consumables disabled', () => {
        const created = match();
        assert.equal(created.status, 'ready');
        assert.equal(created.combat.towerId, 'tower-mpvp-v1');
        assert.equal(created.combat.encounterFloor?.id, 0);
        assert.equal(created.combat.floorProvenance, undefined);
        assert.equal(created.combat.sealedCatalogFloor, undefined);
        assert.equal(created.combat.rewardSettlementState, 'settled');
        assert.ok(created.combat.actors.every(actor => actor.ai === false && actor.ownerSlug));
        assert.ok(created.combat.actors.every(actor => Object.keys(actor.itemCharges ?? {}).length === 0));
        assert.equal(created.rules.rewards, 'none');
        assert.equal(created.rules.consumables, 'disabled');
    });

    it('projects canonical N-actor teams and player-owned controllers', () => {
        const created = match();
        const refs = towerPvpCombatRoster(created);
        assert.equal(refs.length, 4);
        assert.deepEqual(refs.map(ref => String(ref.teamId)), [
            'tower-pvp:amber', 'tower-pvp:amber', 'tower-pvp:violet', 'tower-pvp:violet',
        ]);
        assert.ok(refs.every(ref => String(ref.controllerId).startsWith('player:')));
    });

    it('returns a viewer-relative combat frame without mutating stored authority', () => {
        const created = match();
        created.combat.groundEffects.push({ id: 'zone', owner: 'p1', name: 'zone', tiles: [4], rounds: 1, tags: [] });
        created.combat.actors[0]!.statuses.push({
            name: 'Barrier', source: 'tower-grid:test-barrier', rounds: 2,
            amount: 26, kind: 'positive',
        });
        created.combat.winner = 'enemy';
        const violet = projectTowerPvpMatchForViewer(created, 'bravo');
        assert.ok(violet);
        assert.deepEqual(violet.viewer, { teamId: 'violet', actorId: 'violet-0' });
        assert.equal(violet.combat.actors.find(actor => actor.ownerSlug === 'bravo')?.side, 'squad');
        assert.equal(violet.combat.actors.find(actor => actor.ownerSlug === 'alpha')?.side, 'enemy');
        assert.equal(violet.combat.groundEffects[0]?.owner, 'p2');
        assert.equal(violet.combat.actors[0]?.statuses[0]?.source, 'tower-grid:test-barrier',
            'response projection preserves the server-authored Barrier grid provenance');
        assert.equal(violet.combat.winner, 'squad');
        assert.deepEqual(violet.combat.actors.map(actor => [actor.id, actor.pos]),
            created.combat.actors.map(actor => [actor.id, actor.pos]), 'both seats see the same sealed board coordinates');
        assert.equal(created.combat.actors.find(actor => actor.ownerSlug === 'bravo')?.side, 'enemy');
        assert.equal(created.combat.groundEffects[0]?.owner, 'p1');
    });

    it('starts only when all four members are ready', () => {
        const created = match();
        const positions = created.combat.actors.map(actor => actor.pos);
        created.roster.slice(0, 3).forEach(member => { member.ready = true; });
        assert.equal(activateReadyTowerPvpMatch(created, NOW + 1), false);
        assert.equal(created.combat.turnQueue.length, 0);
        created.roster[3]!.ready = true;
        assert.equal(activateReadyTowerPvpMatch(created, NOW + 2), true);
        assert.equal(created.status, 'active');
        assert.deepEqual(created.combat.turnQueue, ['amber-0', 'amber-1', 'violet-0', 'violet-1']);
        assert.equal(created.combat.turnStartedAt, NOW + 2);
        assert.deepEqual(created.combat.actors.map(actor => actor.pos), positions, 'ready acknowledgements do not reroll spawns');
    });

    it('gives one AFK pass then defeats only the repeat offender', () => {
        const created = match();
        created.roster.forEach(member => { member.ready = true; });
        activateReadyTowerPvpMatch(created, NOW);
        assert.equal(advanceExpiredTowerPvpTurn(created, NOW + TURN_AFK_MS + 1), true);
        assert.equal(created.afkStrikes.alpha, 1);
        assert.equal(created.combat.actors.find(actor => actor.ownerSlug === 'alpha')?.hp, 1_000);

        // Finish the other three human turns to return to alpha next round.
        endTurn(created.combat, TOWER_PVP_FLOOR);
        endTurn(created.combat, TOWER_PVP_FLOOR);
        endTurn(created.combat, TOWER_PVP_FLOOR);
        const secondTurn = NOW + TURN_AFK_MS + 10;
        created.combat.turnStartedAt = secondTurn;
        assert.equal(advanceExpiredTowerPvpTurn(created, secondTurn + TURN_AFK_MS + 1), true);
        assert.equal(created.afkStrikes.alpha, TOWER_PVP_AFK_STRIKES_TO_FORFEIT);
        assert.equal(created.combat.actors.find(actor => actor.ownerSlug === 'alpha')?.hp, 0);
        assert.equal(created.status, 'active', 'delta remains alive for amber');
    });

    it('adjudicates round-cap timeouts by remaining vitality instead of side bias', () => {
        const created = match();
        created.combat.status = 'done';
        created.combat.winner = 'enemy'; // engine default timeout side before projection
        created.combat.log.push('Round limit reached — floor failed.');
        for (const actor of created.combat.actors) actor.hp = actor.side === 'squad' ? 800 : 300;
        assert.equal(projectTowerPvpTerminal(created), true);
        assert.equal(created.winner, 'amber');
        assert.equal(created.combat.winner, 'squad');
        assert.match(created.combat.log.at(-1) ?? '', /remaining HP percentage/);
    });

    it('reports the same double knockout to every viewer, including saved matches', () => {
        const created = match();
        created.combat.actors.forEach(actor => { actor.hp = 0; });
        checkTowerWinner(created.combat, TOWER_PVP_FLOOR);
        assert.equal(projectTowerPvpTerminal(created), true);
        assert.equal(created.winner, 'draw');
        assert.equal(created.combat.winner, 'draw');
        assert.doesNotMatch(created.combat.log.at(-1)!, /floor|squad wiped/i);
        // An earlier release persisted the generic floor defeat beside the draw.
        created.combat.winner = 'enemy';
        for (const { slug } of created.roster) {
            const board = projectTowerPvpMatchForViewer(created, slug)!.combat;
            assert.equal(board.winner, 'draw');
            assert.equal(board.objectiveState.completed, false);
            assert.equal(board.objectiveState.failed, false);
        }
        assert.equal(created.combat.winner, 'enemy');
    });

    for (const defeated of ['squad', 'enemy'] as const) {
        it(`shows the objective relative to each viewer when ${defeated} is defeated`, () => {
            const created = match();
            for (const actor of created.combat.actors) if (actor.side === defeated) actor.hp = 0;
            checkTowerWinner(created.combat, TOWER_PVP_FLOOR);
            projectTowerPvpTerminal(created);
            for (const { slug, teamId } of created.roster) {
                const board = projectTowerPvpMatchForViewer(created, slug)!.combat;
                const won = teamId === created.winner;
                assert.equal(board.winner, won ? 'squad' : 'enemy');
                assert.equal(board.objectiveState.completed, won);
                assert.equal(board.objectiveState.failed, !won);
                assert.doesNotMatch(board.log.at(-1)!, /floor|squad wiped/i);
            }
        });
    }

    it('judges an actual round cap by health even when a later line is appended', () => {
        const created = match();
        for (const entry of created.roster) entry.ready = true;
        activateReadyTowerPvpMatch(created, NOW);
        created.combat.round = TOWER_PVP_FLOOR.roundBudget;
        for (const actor of created.combat.actors) actor.hp = actor.side === 'squad' ? 800 : 300;
        for (let i = 0; i < 8 && created.combat.status === 'active'; i++) endTurn(created.combat, TOWER_PVP_FLOOR);
        assert.equal(created.combat.status, 'done');
        created.combat.log.push('Match complete.');
        projectTowerPvpTerminal(created);
        assert.equal(created.winner, 'amber');
        assert.equal(created.combat.winner, 'squad');
        const first = structuredClone(created);
        projectTowerPvpTerminal(created);
        assert.deepEqual(created, first);
    });
});
