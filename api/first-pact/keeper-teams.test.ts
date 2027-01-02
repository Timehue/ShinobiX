import assert from 'node:assert/strict';
import test from 'node:test';
import { petPvpGear, petTraits } from '../_pet-sim/pet-config.js';
import { sealShowdownPet } from '../_pet-showdown/engine.js';
import { SHOWDOWN_PRIORITY_HEAVY } from '../../shared/pet-showdown-contract.js';
import { JOURNEY_ENCOUNTERS, journeyEncounter, journeyOpponentCount } from '../../shared/first-pact-journey.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { KEEPER_TEAMS, keeperTeam } from './_keeper-teams.js';

const catalogBefore = structuredClone(PET_CATALOG);
const keepers = JOURNEY_ENCOUNTERS.filter(e => e.kind === 'keeper');
const slotsOf = (id: string) => {
    const team = KEEPER_TEAMS[id];
    return [...team.leads, ...team.extra, ...team.rest];
};
const bring = (id: string, party = 6, hard = false) => keeperTeam(id, journeyEncounter(id)!.level, party, hard)!;
const names = (id: string, party = 6) => bring(id, party).map(pet => pet.name + ' ' + pet.level);

test('every keeper has a team of real companions that no other keeper brings', () => {
    assert.deepEqual(Object.keys(KEEPER_TEAMS), keepers.map(e => e.id));
    const all = keepers.flatMap(e => slotsOf(e.id));
    assert.equal(all.length, 36);
    assert.equal(new Set(all.map(slot => slot.id)).size, 36);
    for (const slot of all) {
        assert.ok(PET_CATALOG[slot.id], slot.id);
        if (slot.trait) assert.ok(petTraits.includes(slot.trait), slot.trait);
        if (slot.gear) assert.ok(petPvpGear.some(gear => gear.id === slot.gear), slot.gear);
    }
});

test('each team keeps to its keeper’s element, with one ace and at most one legendary', () => {
    for (const encounter of keepers) {
        const slots = slotsOf(encounter.id);
        const others = slots.filter(slot => PET_CATALOG[slot.id].element !== encounter.element);
        assert.ok(others.length <= 1, encounter.id);
        const rarities = slots.map(slot => PET_CATALOG[slot.id].rarity);
        assert.ok(rarities.every(rarity => rarity === 'rare' || rarity === 'legendary'), encounter.id);
        assert.equal(rarities.filter(rarity => rarity === 'legendary').length, encounter.id === 'floodbell-keeper' ? 0 : 1);

        const top = Math.max(...slots.map(slot => slot.level));
        const aces = slots.filter(slot => slot.level === top);
        assert.equal(aces.length, 1, encounter.id);
        assert.equal(slots.indexOf(aces[0]), encounter.id === 'reedglass-keeper' ? 0 : 5, encounter.id);
        assert.equal(PET_CATALOG[aces[0].id].element, encounter.element);
        assert.ok(aces[0].trait);
        assert.equal(!!aces[0].gear, encounter.id !== 'floodbell-keeper');
        for (const slot of slots) if (slot !== aces[0]) assert.ok(!slot.trait && !slot.gear, slot.id);
    }
});

test('the full teams come out in the written order at the written levels', () => {
    assert.deepEqual(Object.fromEntries(keepers.map(e => [e.id, names(e.id)])), {
        'floodbell-keeper': ['Tide Otter 9', 'Glacier Marten 9', 'Mist Lynx 9', 'Duskwings Bat 9', 'Frost Seal 10', 'Brine Cormorant 11'],
        'lanternwood-keeper': ['Blaze Caracal 24', 'Ember Ocelot 24', 'Scoria Mongoose 24', 'Shrine Salamander 24', 'Cinder Weasel 25', 'Ember Phoenix 27'],
        'reedglass-keeper': ['Thunder Raiju 42', 'Steel Beetle 39', 'Surge Stoat 39', 'Glass Serpent 39', 'Static Meerkat 40', 'Thorn Stag 40'],
        'embervault-keeper': ['Granite Wombat 54', 'Terra Porcupine 54', 'Stoneback Tapir 54', 'Quartz Aardvark 54', 'Bamboo Ape 55', 'Granite Gargoyle 57'],
        'saltwake-keeper': ['Frost Hare 69', 'Tidal Mink 69', 'Coral Serval 69', 'Azure Toad 69', 'Frostbite Cub 70', 'Abyss Kraken 72'],
        'skyweir-keeper': ['Zephyr Osprey 84', 'Pearl Crane 84', 'Gust Tern 84', 'Drift Albatross 84', 'Arc Buzzard 85', 'Storm Roc 87'],
    });
});

test('a keeper brings as many as the team sheet says, and never leaves the ace home', () => {
    for (const encounter of keepers) {
        const sizes = [1, 2, 3, 4, 5, 6].map(party => bring(encounter.id, party).length);
        assert.deepEqual(sizes, encounter.id === 'floodbell-keeper' ? [3, 3, 3, 4, 5, 6] : [4, 4, 4, 4, 5, 6]);
        assert.deepEqual(sizes, [1, 2, 3, 4, 5, 6].map(party => journeyOpponentCount(encounter, party)));
        const ace = slotsOf(encounter.id).find(slot => slot.trait)!;
        for (let party = 1; party <= 6; party++) {
            const team = bring(encounter.id, party);
            assert.equal(team.findIndex(pet => pet.templateId === ace.id), encounter.id === 'reedglass-keeper' ? 0 : team.length - 1);
        }
    }
    assert.deepEqual(names('floodbell-keeper', 3), ['Tide Otter 9', 'Glacier Marten 9', 'Brine Cormorant 11']);
    assert.deepEqual(names('floodbell-keeper', 4), ['Tide Otter 9', 'Glacier Marten 9', 'Frost Seal 10', 'Brine Cormorant 11']);
    assert.deepEqual(names('saltwake-keeper', 5), ['Frost Hare 69', 'Tidal Mink 69', 'Coral Serval 69', 'Frostbite Cub 70', 'Abyss Kraken 72']);
    assert.deepEqual(names('embervault-keeper', 5), ['Granite Wombat 54', 'Terra Porcupine 54', 'Stoneback Tapir 54', 'Bamboo Ape 55', 'Granite Gargoyle 57']);
});

test('stats follow the keeper curve, and hard fights stand at level 100', () => {
    const otter = bring('floodbell-keeper')[0];
    // 1.096 growth at level 9, times Eda's 1.04 budget for a party of six.
    const grown = (stat: 'hp' | 'attack' | 'defense' | 'speed', share: number) =>
        Math.round(Number(PET_CATALOG['rare-4'][stat]) * 1.096 * 1.04 * share);
    assert.deepEqual([otter.hp, otter.attack, otter.defense, otter.speed],
        [grown('hp', .72), grown('attack', 1.1), grown('defense', .85), grown('speed', .95)]);
    for (const encounter of keepers) {
        const team = bring(encounter.id, 6, true);
        assert.ok(team.every(pet => pet.level === 100), encounter.id);
        const lead = PET_CATALOG[team[0].templateId!];
        assert.equal(team[0].hp, Math.round(Number(lead.hp) * (1 + 99 * .012) * KEEPER_TEAMS[encounter.id].hard[5] * .72));
        assert.deepEqual(team.map(pet => pet.templateId), bring(encounter.id).map(pet => pet.templateId));
    }
});

test('a small party meets an easier team, and a lone starter one weighed for its element', () => {
    const attack = (id: string, party: number, hard = false, element?: string) =>
        keeperTeam(id, journeyEncounter(id)!.level, party, hard, element)![0].attack;
    for (const { id } of keepers) for (const hard of [false, true]) {
        const [one, two, three, ...full] = [1, 2, 3, 4, 5, 6].map(party => attack(id, party, hard));
        assert.ok(one < two && two < three, id);
        // From here the keeper's own numbers do most of the work.
        for (const strength of full) assert.ok(strength > two && Math.abs(strength / full[0] - 1) < .1, id);
    }
    const eda = (element?: string, party = 1, hard = false) => attack('floodbell-keeper', party, hard, element);
    const starters = ['Fire', 'Wind', 'Lightning', 'Earth', 'Water'];
    assert.deepEqual(Object.keys(KEEPER_TEAMS['floodbell-keeper'].alone!), starters);
    for (const element of starters) {
        assert.ok(eda(element) < eda(element, 2), element);
        assert.equal(eda(element, 2), eda(undefined, 2));
        assert.equal(eda(element, 1, true), eda(undefined, 1, true));
    }
    assert.ok(eda('Earth') > eda('Water') && eda('Water') > eda('Fire'));
    assert.ok(eda('Yin') > 0);
});

test('the leads can carry out their keeper’s tactic at their road level', () => {
    const kit = (id: string, index: number) => {
        const pet = sealShowdownPet(bring(id)[index], 'progression-v3');
        return pet.moves.filter(move => pet.level >= (move.unlockLevel ?? 1));
    };
    assert.deepEqual(bring('floodbell-keeper').slice(0, 2).map(pet => pet.role), ['defender', 'assassin']);
    assert.ok(kit('lanternwood-keeper', 1).some(move => move.kind === 'mark'));
    assert.ok(kit('reedglass-keeper', 0).some(move => move.kind === 'pull'));
    assert.ok(kit('embervault-keeper', 0).some(move => move.power > 0 && (move.hold > 0 || move.priority <= SHOWDOWN_PRIORITY_HEAVY)));
    // Corre's last beat is a heavy hit from whoever just came in, the roc included.
    assert.ok(kit('skyweir-keeper', 5).some(move => move.power > 0 && (move.hold > 0 || move.priority <= SHOWDOWN_PRIORITY_HEAVY)));
    // Valeh signals across both posts with a signature. The kraken and both leads need one.
    for (const index of [0, 1, 5]) {
        const pet = sealShowdownPet(bring('saltwake-keeper')[index], 'progression-v3');
        assert.notEqual(pet.signatureMove.abilityId, 'unavailable:signature');
    }
});

test('building a team is repeatable and never touches the shared catalog', () => {
    for (const encounter of keepers) for (let party = 1; party <= 6; party++) for (const hard of [false, true]) {
        const team = bring(encounter.id, party, hard);
        assert.deepEqual(team, bring(encounter.id, party, hard));
        assert.equal(new Set(team.map(pet => pet.id)).size, team.length);
        for (const pet of team) {
            pet.hp = 1;
            pet.jutsus[0].power = 999;
        }
    }
    assert.deepEqual(PET_CATALOG, catalogBefore);
});

test('nobody else has a keeper team', () => {
    for (const id of ['floodbell-handler', 'saltwake-acolyte-b', 'sitting-1', 'stilt-row-fen', 'fen-first', 'constructor', ''])
        assert.equal(keeperTeam(id, 10, 4, false), null, id);
});

test('a companion missing from the catalog refuses the fight instead of shrinking the team', () => {
    const slot = KEEPER_TEAMS['floodbell-keeper'].rest[1], id = slot.id;
    slot.id = 'rare-none';
    try {
        assert.throws(() => bring('floodbell-keeper'), { message: 'The opponent is still getting ready.', status: 503 });
    } finally { slot.id = id; }
});
