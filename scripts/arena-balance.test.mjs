import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PET_CATALOG } from '../api/pet/_catalog.ts';
import { chooseArenaPets, sealArenaTeam } from '../api/_pet-tactics/arena-showdown.ts';
import { chooseShowdownAiCommands } from '../api/_pet-showdown/ai.ts';
import { growthPointsEarned, growthPointsSpent } from '../api/pet/_growth.ts';
import { companionFixtures, formation, partners, runArenaAudit } from './lib/arena-balance.mjs';

// Deliberately allocate unevenly to detect accidental use of a normalized
// competitive build in place of the carried pet's saved training.
const power = (level, earned) => {
    assert.equal(earned, growthPointsEarned(level));
    return { vitality: 0, power: earned, guard: 0, agility: 0 };
};

test('Arena analysis seals the exact four owned pets in every slot, both benches and seats included', () => {
    const roster = companionFixtures({ level: 100, kit: '1' }, power);
    assert.deepEqual(roster.map(p => p.id), Object.keys(PET_CATALOG).sort());
    const lead = roster.find(p => p.id === 'starter-earth-l');
    const opponent = roster.find(p => p.id === 'standard-11');
    const pool = roster.filter(p => !p.starter);
    const [ours, theirs] = partners(pool, lead, opponent, 179, true);
    assert.equal(new Set([lead, opponent, ...ours, ...theirs]).size, 8);
    assert.deepEqual(ours.map(p => p.a.rarity), theirs.map(p => p.a.rarity));
    assert.deepEqual(partners(pool, lead, opponent, 179, false), [ours, ours]);
    for (const seat of ['a', 'b']) {
        for (const swap of [false, true]) {
            const team = [lead, ...ours];
            if (swap) [team[0], team[1]] = [team[1], team[0]];
            const pets = team.map(p => p.pet);
            const snapshot = structuredClone(pets);
            const ids = pets.map(p => p.id);
            const chosen = chooseArenaPets({ pets, activePetId: ids[0], activePetId2v2: ids[1] }, ids);
            const sealed = formation(lead, ours, seat, swap);
            assert.deepEqual(sealed, sealArenaTeam(chosen, seat));
            assert.deepEqual(sealed.map(p => p.benched), [false, false, true, true]);
            assert.deepEqual(pets, snapshot);
            for (const pet of pets) {
                assert.equal(growthPointsSpent(pet.growthAllocation), 297);
                assert.equal(pet.growthAllocation.power, 297);
                assert.equal(pet.rankedBuild.speciesId, pet.templateId);
            }
        }
    }
});

test('the paired Arena survey uses real commands, omits unavailable evolutions and counts both sides exactly once', () => {
    const config = { level: 50, kit: 'native', teams: 'independent', seeds: 2, offset: 12, focus: 'rare-36', versus: 'rare-6' };
    let starts = 0;
    const commandsFor = (session, side) => {
        if (!session.round && side === 'player') {
            starts++;
            assert.equal(session.playerName, 'RILL');
            assert.equal(session.format, '2v2');
            assert.equal(session.pvp, true);
            assert.equal(session.rewardEligible, false);
            assert.equal(session.partnerRules, true);
            assert.equal(session.tier, 'champion');
            for (const squad of [session.player, session.enemy]) {
                assert.equal(squad.length, 4);
                assert.equal(squad.filter(p => !p.benched).length, 2);
                assert.equal(new Set(squad.map(p => p.id)).size, 4);
                assert(squad.every(p => p.hp === p.maxHp && p.stamina === p.maxStamina));
            }
        }
        return chooseShowdownAiCommands(session, side);
    };
    const result = runArenaAudit(config, { balancedAllocation: power, commandsFor });
    assert.equal(starts, 4);
    assert.equal(result.species.find(p => p.id === 'starter-water')?.arenaTierStat, 1.04);
    assert.equal(result.species.find(p => p.id === 'starter-water-r')?.arenaTierStat, 1.05);
    assert.ok(result.species.filter(p => !p.id.startsWith('starter-')).every(p => !('arenaTierStat' in p)));
    assert(!result.species.some(p => p.id === 'starter-water-l'));
    assert.equal(result.matchups.length, 1);
    const [row] = result.matchups;
    const [a, b] = [result.groups.species[row.a], result.groups.species[row.b]];
    assert.equal(a.games, 4);
    assert.equal(b.games, 4);
    assert.equal(a.wins + b.wins + row.draws, row.games);
    assert.equal(a.score + b.score, 1);
    assert.equal(a.rounds, b.rounds);
    assert.equal(a.wins, row.wins);
    assert.equal(result.seatA.games, 4);
    assert.equal(Object.values(result.rounds).reduce((n, count) => n + count, 0), 4);
    assert(result.usage.orders.move > 0);
    assert.deepEqual(runArenaAudit({ ...config, focus: config.versus, versus: config.focus },
        { balancedAllocation: power, commandsFor }), { ...result, focus: config.versus, versus: config.focus });
});

test('rarity comparisons distinguish the lower-tier elemental counter from a neutral matchup', () => {
    const options = { level: 100, kit: 'native', teams: 'shared', seeds: 2, offset: 314160 };
    const helpers = { balancedAllocation: power, commandsFor: chooseShowdownAiCommands };
    const { groups } = runArenaAudit({ ...options, focus: 'standard-4', versus: 'mythic-10' }, helpers);
    const { rarityEdge, rarityMatchup, species } = groups;
    assert.deepEqual(rarityEdge['standard vs mythic / strong'], species['standard-4']);
    assert.deepEqual(rarityEdge['mythic vs standard / weak'], species['mythic-10']);
    assert.deepEqual(rarityEdge['standard vs mythic / strong'], rarityMatchup['standard vs mythic']);
    assert.equal(Object.keys(rarityEdge).length, 2);
    const other = runArenaAudit({ ...options, focus: 'rare-36', versus: 'rare-6' }, helpers).groups;
    const mirror = other.rarityEdge['rare vs rare / neutral'];
    assert.equal(mirror.games, 8);
    assert.equal(mirror.score, 0.5);
    assert.deepEqual(mirror, other.rarityMatchup['rare vs rare']);
});

test('a single-lead trial changes only that pet against the same seven other pets in both seats', () => {
    const options = {
        level: 100, kit: '1', teams: 'independent', focus: 'standard-2', versus: 'mythic-9',
        seeds: 2, offset: 2085267,
    };
    const openings = [];
    const commandsFor = (battle, side) => {
        if (!battle.round && side === 'player') {
            const team = [...battle.player, ...battle.enemy];
            assert.equal(new Set(team.map(p => p.templateId)).size, 8);
            openings.push(structuredClone(team));
        }
        return chooseShowdownAiCommands(battle, side);
    };
    const audit = extra => runArenaAudit({ ...options, ...extra }, { balancedAllocation: power, commandsFor });
    const before = audit({});
    const after = audit({ focusKit: 'native' });
    assert.equal(after.focusKit, 'native');
    assert.equal(after.kit, before.kit);
    assert.equal(openings.length, 8);
    for (let i = 0; i < 4; i++) {
        // The survey visits the sorted pair once, reversing seats before swapping the leads.
        const seat = options.focus < options.versus ? i % 2 : 1 - i % 2;
        const slot = seat * 4 + Math.floor(i / 2);
        assert.equal(openings[i][slot].templateId, options.focus);
        for (const [j, pet] of openings[i].entries()) {
            const next = openings[i + 4][j];
            if (j !== slot) assert.deepEqual(pet, next);
            else {
                assert.equal(pet.id, next.id);
                assert.equal(pet.attack, next.attack);
                assert.notDeepEqual(pet.moves, next.moves);
            }
        }
    }
    assert.throws(() => audit({ focusKit: '0', focus: undefined }), /focus-kit/);
    assert.throws(() => audit({ focusKit: '1', compareKit: '0' }), /focus-kit/);
    assert.throws(() => audit({ focusKit: 'other' }), /focus-kit/);
});

test('move comparisons change one saved loadout and keep partners, seats and benched pets paired', () => {
    const options = { level: 100, kit: '0', compareKit: '1', teams: 'shared', seeds: 3, offset: 530002, focus: 'rare-36' };
    let openings = 0;
    const commandsFor = (battle, side) => {
        if (!battle.round && side === 'player') {
            const lead = openings % 4 < 2 ? 0 : 1;
            const seat = openings % 2 ? battle.enemy : battle.player;
            assert.equal(seat[lead].templateId, options.focus);
            assert.equal(seat[lead].moves.some(m => m.abilityId?.includes('-breaker:advanced')), true);
            assert.equal(new Set(seat.map(p => p.templateId)).size, 4);
            for (const [i, a] of battle.player.entries()) {
                const b = battle.enemy[i];
                assert.equal(a.templateId, b.templateId);
                assert.equal(a.attack, b.attack);
                assert.equal(a.maxHp, b.maxHp);
                if (i === lead) assert.notDeepEqual(a.moves, b.moves);
                else {
                    assert.deepEqual(a.moves, b.moves);
                    assert.ok(a.moves.every(m => !/^[^:]+-pulse:advanced/.test(m.abilityId ?? '')));
                }
            }
            openings++;
        }
        return chooseShowdownAiCommands(battle, side);
    };
    const helpers = { balancedAllocation: power, commandsFor };
    const result = runArenaAudit(options, helpers);
    assert.equal(openings, 6);
    assert.equal(result.matchups.length, 1);
    assert.equal(result.matchups[0].a, result.matchups[0].b);
    assert.equal(result.matchups[0].wins, result.groups.kits['0'].wins);
    assert.equal(result.groups.kits['0'].score + result.groups.kits['1'].score, 1);
    assert.throws(() => runArenaAudit({ ...options, teams: 'independent' }, helpers), /shared supports/);
    assert.throws(() => runArenaAudit({ ...options, compareKit: '0' }, helpers), /different move sets/);
});
