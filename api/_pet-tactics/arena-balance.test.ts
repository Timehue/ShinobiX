import assert from 'node:assert/strict';
import test from 'node:test';
import { JOURNEY_PARTY_SIZE } from '../../shared/first-pact-journey.js';
import { petBattleChannels } from '../../shared/pet-battle-stats.js';
import { tacticsPreset } from '../../shared/pet-tactics-roster.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { petConsumables, petPvpGear } from '../_pet-sim/pet-config.js';
import { createOwnedPet } from '../pet/_owned-pet.js';
import { growthPointsEarned, normalizePetGrowth } from '../pet/_growth.js';
import { petJutsuPowerCeil, petStatCeil } from '../_pet-stat-ceil.js';
import { sealShowdownTeam, type ShowdownMove, type ShowdownPet } from '../_pet-showdown/engine.js';
import { chooseArenaPets, createArenaBattle, resolveArenaRound, sealArenaTeam } from './arena-showdown.js';

const forms = ['standard-30', 'rare-36', 'legendary-7', 'mythic-0'];
function roster(ids: string[], level: number, training: 'vitality' | 'power' | 'guard' | 'agility' = 'power') {
    return ids.map(id => normalizePetGrowth({
        ...createOwnedPet(id, {
            instanceId: id + '-1000000000000', trait: 'Loyal',
            origin: id.startsWith('starter-') ? 'starter' : 'wild', secureInt: min => min,
        }),
        level, growthAllocation: { [training]: growthPointsEarned(level) },
    }));
}
function pick(pets: Record<string, unknown>[], supporter = false) {
    return chooseArenaPets({
        name: 'RILL', pets, activePetId: pets[0].id, activePetId2v2: pets[1].id, patreon: { active: supporter },
    }, pets.map(p => p.id));
}

test('Arena numbers apply only to a fresh team and leave saved progress and other Showdown seals alone', () => {
    const pets = roster(forms, 50);
    const saved = structuredClone(pets);
    const chosen = pick(pets);
    const standalone = () => sealShowdownTeam(chosen, '2v2', 'progression-v3', false);
    const original = standalone();
    const a = sealArenaTeam(chosen, 'a');
    const b = sealArenaTeam(pick(pets), 'b');
    assert.ok(a.some((pet, index) => pet.attack !== original[index].attack));
    assert.deepEqual(pets, saved);
    assert.deepEqual(standalone(), original);
    const reserves = pick(roster(['standard-1', 'rare-2', 'standard-2', 'standard-4'], 50));
    const travelers = [...chosen, ...reserves.slice(0, 2)];
    assert.equal(sealArenaTeam(travelers, 'a', JOURNEY_PARTY_SIZE).length, JOURNEY_PARTY_SIZE);
    assert.equal(a.length, 4);
    assert.throws(() => chooseArenaPets({ name: 'RILL', pets: travelers }, travelers.map(p => p.id)), /Choose four/);
    const road = sealArenaTeam(chosen, 'a', JOURNEY_PARTY_SIZE);
    assert.deepEqual(road.map(({ appearance, ...pet }) => ({ ...pet, id: pet.id.slice(2) })), original);
    assert.deepEqual(a, sealArenaTeam(pick(pets), 'a'));
    assert.deepEqual(a.map(pet => ({ ...pet, id: 'b:' + pet.id.slice(2) })), b);

    // A retained room can have numbers from a previous version on either
    // seat. Building the battle must copy those seals without tuning again.
    a[0].attack = 27;
    const battle = createArenaBattle('retained', { a: 'RILL', b: 'Sparring team' }, { a, b }, 73);
    assert.deepEqual(battle.player, a);
    assert.deepEqual(battle.enemy, b);
    assert.equal(battle.rewardEligible, false);
    battle.player[0].hp--;
    assert.equal(a[0].hp, a[0].maxHp);
    assert.deepEqual(pets, saved);
});

test('the server assigns a rising damage tier to each starter line only on new Arena teams', () => {
    const ids = Object.keys(PET_CATALOG).filter(id => id.startsWith('starter-'));
    assert.equal(ids.length, 15);
    for (const id of ids) {
        const pets = roster([id, ...forms.slice(0, 3)], 100).map(pet => ({ ...pet, arenaTierStat: 99 }));
        const selected = pick(pets);
        const expected = id.endsWith('-l') ? 1.06 : id.endsWith('-r') ? 1.05 : 1.04;
        for (const side of ['a', 'b'] as const) {
            const [starter, ...wild] = sealArenaTeam(selected, side);
            assert.equal(starter.arenaTierStat, expected, id);
            assert.ok(wild.every(pet => pet.arenaTierStat === undefined));
            assert.ok(sealArenaTeam(selected, side, JOURNEY_PARTY_SIZE).every(pet => pet.arenaTierStat === undefined));
        }
        assert.ok(sealShowdownTeam(selected, '2v2', 'progression-v3', false)
            .every(pet => pet.arenaTierStat === undefined));
        assert.ok(pets.every(p => p.arenaTierStat === 99));
    }
});

test('the smaller opening tier ends at the same level as the first heavy attacks unlock', () => {
    for (const element of ['water', 'earth', 'fire', 'wind', 'lightning']) {
        for (const level of [1, 5, 9, 10, 11, 49, 50, 90, 100]) {
            const party = roster(['starter-' + element, ...forms.slice(1)], level);
            const [starter, ...wild] = sealArenaTeam(pick(party), 'a');
            assert.equal(starter.arenaTierStat, level < 10 ? 1.02 : 1.04);
            assert.ok(wild.every(p => p.arenaTierStat === undefined));
        }
    }
});

test('each side of a hit respects the sealed starter tier and retained rooms fall back to their original rarity', () => {
    const b = sealArenaTeam(pick(roster(forms, 100)), 'b');
    for (const id of ['starter-water', 'starter-water-r', 'starter-water-l']) {
        const a = sealArenaTeam(pick(roster([id, ...forms.slice(1)], 100)), 'a');
        const original = structuredClone(a);
        delete original[0].arenaTierStat;
        const exchange = (team: ShowdownPet[]) => {
            let dealt = 0, taken = 0;
            for (let seed = 1; seed <= 24; seed++) {
                const battle = createArenaBattle('exchange', { a: 'RILL', b: 'Sparring team' }, { a: team, b }, seed);
                assert.equal(battle.player[0].arenaTierStat, team[0].arenaTierStat);
                resolveArenaRound(battle, [
                    { kind: 'move', petId: team[0].id, moveIndex: 0, targetId: b[0].id },
                    { kind: 'guard', petId: team[1].id },
                ], [
                    { kind: 'move', petId: b[0].id, moveIndex: 0, targetId: team[0].id },
                    { kind: 'guard', petId: b[1].id },
                ]);
                dealt += b[0].hp - battle.enemy[0].hp;
                taken += team[0].hp - battle.player[0].hp;
            }
            assert.ok(dealt > 0 && taken > 0);
            return { dealt, taken };
        };
        const previous = exchange(original);
        const fresh = exchange(a);
        const oldFactor = id.endsWith('-l') ? 1.09 : id.endsWith('-r') ? 1.06 : 1;
        original[0].arenaTierStat = oldFactor;
        assert.deepEqual(exchange(original), previous);
        const direction = Math.sign(a[0].arenaTierStat! - oldFactor);
        assert.equal(Math.sign(fresh.dealt - previous.dealt), direction, id);
        assert.equal(Math.sign(previous.taken - fresh.taken), direction, id);
    }
});

test('the same four carried pets have identical battle strength with support perks and cosmetic changes', () => {
    const pets = roster(forms, 100);
    const plain = sealArenaTeam(pick(pets), 'a');
    const styled = pets.map(p => ({ ...p, loadout: { collar: 'indigo' }, paletteVariantId: 'dusk' }));
    const equipped = sealArenaTeam(pick(styled, true), 'a');
    assert.equal(equipped.length, 4);
    for (const [i, pet] of equipped.entries()) {
        assert.deepEqual(pet.appearance, { collarId: 'indigo', paletteVariantId: 'dusk' });
        assert.deepEqual({ ...pet, appearance: plain[i].appearance }, plain[i]);
    }
});

test('new Arena teams keep training and appearances with equal combat numbers for every shop loadout', () => {
    const saved = roster(forms, 100);
    const trained = sealArenaTeam(pick(saved), 'a');
    const guarded = sealArenaTeam(pick(roster(forms, 100, 'guard')), 'a');
    const young = sealArenaTeam(pick(roster(forms, 1)), 'a');
    for (const [i, pet] of trained.entries()) {
        assert.ok(pet.hp > young[i].hp);
        assert.ok(pet.attack > guarded[i].attack);
        assert.ok(guarded[i].defense > pet.defense);
    }
    for (const { id: pvp } of petPvpGear) {
        for (const { id: consumable } of petConsumables) {
            const equipped = saved.map(pet => ({ ...pet, loadout: { pvp, consumable } }));
            const snapshot = structuredClone(equipped);
            const selected = pick(equipped);
            assert.deepEqual(sealArenaTeam(selected, 'a'), trained, pvp + ' with ' + consumable);
            assert.deepEqual(equipped, snapshot);
            const [practice] = sealShowdownTeam(selected, '2v2', 'progression-v3', false);
            assert.ok(practice.gear);
            assert.equal(practice.consumable?.id, consumable);
            if (pvp === 'pvp-aegis-pendant') {
                assert.equal(practice.statuses[0]?.kind, 'shield');
                assert.equal(practice.statuses[0]?.magnitude, Math.round(practice.maxHp * .25));
            }
        }
    }
});

test('all catalog entries retain their earned lessons, costs, seals and special channels inside the stat ceilings', () => {
    const identity = (move: ShowdownMove) => [
        move.name, move.abilityId, move.kind, move.unlockLevel, move.element, move.cls,
        move.upgrade, move.priority, move.hold, move.signature, move.cost, move.synergyElement,
    ];
    const ids = Object.keys(PET_CATALOG);
    for (const id of ids) {
        const team = pick(roster([id, ...forms.filter(other => other !== id).slice(0, 3)], 100));
        const [normal] = sealShowdownTeam(team, '2v2', 'progression-v3', false);
        const [pet] = sealArenaTeam(team, 'a');
        assert.equal(pet.templateId, id);
        assert.equal(pet.hp, pet.maxHp);
        assert.equal(pet.stamina, normal.stamina);
        assert.deepEqual(petBattleChannels(pet), { spAttack: pet.spAttack, spDefense: pet.spDefense });
        for (const key of ['hp', 'attack', 'defense', 'speed'] as const) {
            assert.ok(Number.isSafeInteger(pet[key]) && pet[key] > 0 && pet[key] <= petStatCeil(pet.rarity, key), id + ' ' + key);
        }
        const moves = [...pet.moves, pet.signatureMove];
        assert.deepEqual(moves.map(identity), [...normal.moves, normal.signatureMove].map(identity));
        assert.ok(moves.every(m => m.power > 0 && m.power <= petJutsuPowerCeil(pet.rarity)));
    }
});

test('the three Water trackers and Clay Tortoise follow their own elements through the early unlocks', () => {
    const ids = ['standard-1', 'standard-21', 'standard-33', 'standard-45'];
    for (const level of [1, 5, 9, 10, 20, 49, 50, 100]) {
        const selected = pick(roster(ids, level));
        const raw = sealShowdownTeam(selected, '2v2', 'progression-v3', false);
        const team = sealArenaTeam(selected, 'b');
        for (const [i, pet] of team.entries()) {
            const label = ids[i] + ' at ' + level;
            const clay = ids[i] === 'standard-45';
            assert.equal(pet.element, clay ? 'Earth' : 'Water', label);
            assert.equal(pet.role, 'tracker', label);
            // Water cancels the opening HP penalty. Earth has a smaller
            // percentage and up to three extra HP per five levels below 50.
            for (const key of ['maxHp', 'attack', 'defense'] as const) {
                const cap = petStatCeil(pet.rarity, key === 'maxHp' ? 'hp' : key);
                const extra = clay && key === 'maxHp' ? Math.round(3 * Math.max(0, 50 - level) / 5) : 0;
                assert.equal(pet[key], Math.min(cap, Math.round(raw[i][key] * (clay ? 119 : 121) / 100 + extra)), label + ' ' + key);
            }
            assert.equal(pet.speed, raw[i].speed, label);
            assert.equal(pet.hp, pet.maxHp, label);
        }
    }
});

test('Earth lessons scale independently of native moves on the same pet', () => {
    const ids = ['standard-5', 'standard-47', 'mythic-9', 'standard-21'];
    // Stone Turtle, Dune Armadillo, Worldroot Colossus and a Water tracker.
    const personal = [121, 118, 85, 121];
    const learned = [137, 127, 95, 122];
    for (const level of [50, 100]) {
        const party = roster(ids, level);
        const loadouts = party.map((pet, i) => ({
            ...pet, rankedBuild: tacticsPreset(ids[i], 1), battleLoadoutVersion: 'progression-v3',
        }));
        const previous = structuredClone(loadouts);
        const selected = pick(loadouts);
        const base = sealShowdownTeam(selected, '2v2', 'progression-v3', false);
        const result = sealArenaTeam(selected, 'a');
        for (const [i, pet] of result.entries()) {
            const id = ids[i];
            const pulse = base[i].moves.findIndex(m => /^[^:]+-pulse:advanced/.test(m.abilityId ?? ''));
            const native = base[i].moves.findIndex(m => m.abilityId?.startsWith(id + ':') && m.kind === 'damage');
            assert.ok(pulse > 0 && native > 0, id);
            for (const [slot, percent] of [[pulse, learned[i]], [native, personal[i]]]) {
                const move = base[i].moves[slot];
                const power = Math.min(petJutsuPowerCeil(pet.rarity), Math.round(move.power * percent / 100));
                assert.deepEqual(pet.moves[slot], { ...move, power }, id + ' ' + move.name);
            }
        }
        assert.deepEqual(loadouts, previous);
    }
});

test('learning an elemental attack preserves native strike strength and the signature on either side of the Arena', () => {
    const ids = ['legendary-28', 'legendary-8', 'rare-38', 'standard-2'];
    const party = roster(ids, 100);
    const loadouts = party.map((pet, i) => ({
        ...pet, rankedBuild: tacticsPreset(ids[i], 1), battleLoadoutVersion: 'progression-v3',
    }));
    const base = sealShowdownTeam(pick(loadouts), '2v2', 'progression-v3', false);
    for (const side of ['a', 'b'] as const) {
        const native = sealArenaTeam(pick(party), side);
        const mixed = sealArenaTeam(pick(loadouts), side);
        for (const [i, id] of ids.entries()) {
            const personal = (pet: ShowdownPet) => pet.moves.find(m => m.abilityId?.startsWith(id + ':') && m.kind === 'damage');
            // The alternative basic may have its own name and saved id.
            const original = personal(native[i]);
            const trained = personal(mixed[i]);
            assert.ok(original && trained, id);
            assert.deepEqual(trained, { ...original, name: trained.name, abilityId: trained.abilityId }, id);
            assert.deepEqual(mixed[i].signatureMove, native[i].signatureMove, id);
            const pulse = base[i].moves.findIndex(m => /^[^:]+-pulse:advanced/.test(m.abilityId ?? ''));
            assert.ok(pulse > 0, id);
            const move = base[i].moves[pulse];
            const multiplier = [101.5, 103.5, 116, 132][i];
            const power = Math.min(petJutsuPowerCeil(mixed[i].rarity), Math.round(move.power * multiplier / 100));
            assert.deepEqual(mixed[i].moves[pulse], { ...move, power }, id);
        }
    }
});

test('the physical Breaker keeps its power edge while Pulse gives a special alternative for every lead', () => {
    const ids = Object.keys(PET_CATALOG).sort();
    for (const level of [50, 100]) {
        const legal = ids.filter(id => level >= 90 || !/^starter-.+-l$/.test(id));
        for (let start = 0; start < legal.length; start += 4) {
            const batch = legal.slice(start, start + 4);
            const squad = [...batch, ...legal.slice(0, 4 - batch.length)];
            const pets = roster(squad, level).map((p, i) => ({
                ...p, rankedBuild: tacticsPreset(squad[i], 0), battleLoadoutVersion: 'progression-v3',
            }));
            const picked = pick(pets);
            const base = sealShowdownTeam(picked, '2v2', 'progression-v3', false);
            const result = sealArenaTeam(picked, 'b');
            for (const [index, id] of batch.entries()) {
                const { moves, signatureMove, templateId } = result[index];
                assert.equal(templateId, id);
                const pulse = moves.find(m => /^[^:]+-pulse:advanced/.test(m.abilityId ?? ''));
                const breaker = moves.find(m => /^[^:]+-breaker:advanced/.test(m.abilityId ?? ''));
                assert.ok(pulse && breaker, id);
                assert.equal(pulse.cls, 'special', id);
                assert.equal(breaker.cls, 'physical', id);
                assert.ok(breaker.power > pulse.power, id);
                assert.ok(breaker.power - pulse.power <= 8, id);
                assert.equal(breaker.element, pulse.element);
                const rules = (m: ShowdownMove) => [m.abilityId, m.cost, m.priority, m.reuseRounds, m.kind, m.unlockLevel];
                assert.deepEqual([...moves, signatureMove].map(rules),
                    [...base[index].moves, base[index].signatureMove].map(rules));
            }
        }
    }
});

test('earned growth, mastery and saved techniques remain useful when a starter evolves', () => {
    const combat = ['maxHp', 'attack', 'defense', 'speed', 'spAttack', 'spDefense'] as const;
    const moveKey = (move: ShowdownMove) => move.abilityId?.replace(/^starter-[^:]+:/, '');
    const moves = (pet: ShowdownPet) => [...pet.moves, pet.signatureMove];
    const carry = new Map<string, number>();
    for (const element of ['water', 'fire', 'earth', 'wind', 'lightning']) {
        const id = 'starter-' + element;
        for (const level of [50, 75, 90, 100]) {
            const ids = level < 90 ? [id, id + '-r'] : [id, id + '-r', id + '-l'];
            for (const preset of [null, 0, 1]) {
                const party = roster([...ids, ...forms.slice(ids.length)], level, 'guard');
                const saved = preset === null ? party : party.map((p, i) => ({
                    ...p, rankedBuild: tacticsPreset(ids[i] ?? forms[i], preset),
                    battleLoadoutVersion: 'progression-v3',
                }));
                const team = sealArenaTeam(pick(saved), 'a');
                for (let i = 1; i < ids.length; i++) {
                    const before = team[i - 1], after = team[i];
                    assert.equal(after.templateId, ids[i]);
                    for (const key of combat) assert.ok(after[key] >= before[key], ids[i] + ' ' + key);
                    for (const next of moves(after)) {
                        const prev = moves(before).find(m => moveKey(m) === moveKey(next));
                        if (!prev || next.kind !== prev.kind) continue;
                        assert.ok(next.power >= prev.power, ids[i] + ' ' + next.name);
                        carry.set(next.name, (carry.get(next.name) ?? 0) + 1);
                    }
                }
            }
        }
    }
    for (const name of ['Fire Breaker', 'Water Breaker', 'Tackle']) assert.ok((carry.get(name) ?? 0) >= 6);
});

test('learning a new attack cannot lower earlier stats at the novice and mastery boundaries', () => {
    const parties = [
        ['legendary-28', 'standard-15', 'starter-wind', 'rare-47'],
        ['rare-2', 'rare-19', 'rare-31', 'standard-18'],
        ['starter-earth', 'starter-water', 'starter-fire', 'starter-lightning'],
        ['standard-1', 'standard-21', 'standard-33', 'standard-45'],
        ['standard-10', 'standard-47', 'mythic-0', 'mythic-3'],
    ];
    for (const ids of parties) {
        for (const allocation of ['vitality', 'guard', 'power', 'agility'] as const) {
            let last;
            for (let level = 1; level <= 51; level++) {
                const team = sealArenaTeam(pick(roster(ids, level, allocation)), 'a');
                if (last) {
                    for (const [i, pet] of team.entries()) {
                        for (const key of ['maxHp', 'attack', 'defense', 'speed', 'spDefense', 'spAttack'] as const) {
                            assert.ok(pet[key] >= last[i][key], ids[i] + ' ' + level + ' ' + key);
                        }
                    }
                }
                last = team;
            }
        }
    }
});

test('early Crush power rises with mastery while sage moves retain their full strength', () => {
    const ids = ['rare-2', 'legendary-3', 'mythic-7', 'standard-36'];
    const at = (level: number) => sealArenaTeam(pick(roster(ids, level)), 'a');
    const final = at(20);
    assert.ok(at(9).every(pet => pet.moves.every(m => m.kind !== 'crush')));
    assert.deepEqual(final.map(pet => pet.role), ['assassin', 'sage', 'tracker', 'defender']);
    const power = (pet: ShowdownPet) => {
        const move = pet.moves.find(m => m.kind === 'crush');
        assert.ok(move);
        assert.equal(move.unlockLevel, 10);
        return move.power;
    };
    let previous = at(10);
    for (const [i, pet] of previous.entries()) {
        if (pet.role === 'sage') assert.equal(power(pet), power(final[i]));
        else assert.ok(power(pet) < power(final[i]));
    }
    for (let level = 11; level <= 21; level++) {
        const next = at(level);
        for (const [i, pet] of next.entries()) {
            assert.ok(power(pet) >= power(previous[i]));
            assert.ok(power(pet) <= power(final[i]));
            if (pet.role === 'sage' || level >= 20) assert.equal(power(pet), power(final[i]));
            const other = (p: ShowdownPet) => p.moves.filter(m => m.kind !== 'crush').map(m => m.power);
            assert.deepEqual(other(pet), other(final[i]));
            assert.equal(pet.signatureMove.power, final[i].signatureMove.power);
        }
        previous = next;
    }
});
