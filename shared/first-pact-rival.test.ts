import assert from 'node:assert/strict';
import test from 'node:test';
import { PET_CATALOG } from '../api/pet/_catalog.js';
import { journeyEncounter, journeyOpponentCount, nameFenAce, type FieldElement } from './first-pact-journey.js';
import { FEN_FIRST_SLOT, FEN_TEAMS, fenElement, fenFirstForm, fenTeam } from './first-pact-rival.js';

const ELEMENTS: FieldElement[] = ['Fire', 'Wind', 'Lightning', 'Earth', 'Water'];

test('Fen answers each starter with the element that beats it', () => {
    assert.deepEqual(['Wind', 'Lightning', 'Earth', 'Water', 'Fire'].map(fenElement),
        ['Fire', 'Wind', 'Lightning', 'Earth', 'Water']);
    assert.equal(fenElement('None'), 'Water');
    assert.equal(fenElement(undefined), 'Water');
});

test('Fen brings the written team to every bout, for every element', () => {
    const first: Record<FieldElement, [string, string]> = {
        Fire: ['Red Fox', 'Crimson Fox'], Wind: ['Forest Hawk', 'Cyclone Harrier'], Lightning: ['Spark Shrew', 'Volt Polecat'],
        Earth: ['Rock Badger', 'Granite Badger'], Water: ['River Otter', 'Tide Otter'],
    };
    for (const element of ELEMENTS) {
        const [young, grown] = first[element];
        const bouts: Record<string, string[]> = {
            'fen-first': [young + ' 1'],
            'floodbell-spur-b': ['Storm Gull 12', young + ' 13'],
            'lanternwood-spur-b': ['Storm Gull 20', 'Blue Frog 21', young + ' 22'],
            'reedglass-spur-b': ['Storm Gull 33', 'Blue Frog 33', grown + ' 35'],
            'embervault-spur-b': ['Stormfin Gull 50', 'Blue Frog 50', 'Ashen Crow 51', grown + ' 52'],
            'saltwake-spur-b': ['Stormfin Gull 63', 'Azure Toad 63', 'Ashen Crow 64', grown + ' 65'],
            'skyweir-spur-b': ['Stormfin Gull 80', 'Azure Toad 80', 'Ashwing Raven 81', grown + ' 82'],
        };
        assert.deepEqual(Object.keys(bouts), Object.keys(FEN_TEAMS));
        for (const [id, expected] of Object.entries(bouts)) {
            const team = fenTeam(id, element)!;
            assert.deepEqual(team.map(slot => PET_CATALOG[slot.templateId].name + ' ' + slot.level), expected, id);
            assert.equal(new Set(team.map(slot => slot.templateId)).size, team.length, id);
        }
    }
});

test('Fen’s team fits the encounter: its size, its level and the companion he names', () => {
    for (const id of Object.keys(FEN_TEAMS)) {
        const encounter = journeyEncounter(id)!;
        assert.equal(encounter.name, 'Fen', id);
        assert.equal(encounter.format, '1v1', id);
        for (const element of ELEMENTS) {
            const team = fenTeam(id, element)!, last = team.at(-1)!;
            assert.equal(team.length, journeyOpponentCount(encounter), id);
            assert.equal(last.level, encounter.level, id);
            assert.ok(team.slice(0, -1).every(slot => slot.level < last.level), id);
            assert.equal(last.templateId, fenFirstForm(element, id));
            const species = PET_CATALOG[last.templateId];
            assert.equal(species.element, element);
            assert.equal(nameFenAce('{ace}', encounter.district, element), species.name, id);
        }
    }
});

test('at the Court and on Stilt Row only the first companion is named, in its grown form', () => {
    assert.deepEqual(FEN_FIRST_SLOT, { 'sitting-1': 0, 'stilt-row-fen': 5 });
    for (const [id, slot] of Object.entries(FEN_FIRST_SLOT)) {
        assert.ok(slot < journeyOpponentCount(journeyEncounter(id)!), id);
        for (const element of ELEMENTS) {
            assert.equal(fenTeam(id, element), null);
            const species = PET_CATALOG[fenFirstForm(element, id)];
            assert.deepEqual([species.rarity, species.element], ['rare', element]);
        }
    }
});

test('anyone else has no Fen team, and an unreadable element still gives one', () => {
    for (const id of ['floodbell-handler', 'floodbell-keeper', 'sitting-2', 'toString', '']) assert.equal(fenTeam(id, 'Fire'), null);
    assert.equal(fenFirstForm('constructor' as FieldElement, 'fen-first'), 'standard-4');
});
