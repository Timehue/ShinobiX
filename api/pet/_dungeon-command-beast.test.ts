import assert from 'node:assert/strict';
import test from 'node:test';
import { DUNGEON_ELEMENTS } from '../../shared/elemental-dungeons.js';
import { sealShowdownPet } from '../_pet-showdown/engine.js';
import { buildDungeonCommandBeast, DUNGEON_GUARDIAN_BEAST_TEMPLATES } from './_dungeon-command-beast.js';
import { PET_CATALOG } from './_catalog.js';

test('a run without an element keeps the Earth beast it always had', () => {
    for (const element of [undefined, null, '', 'earth', 'Shadow']) {
        const beast = buildDungeonCommandBeast(element);
        assert.equal(beast.templateId, 'rare-2');
        assert.equal(beast.element, 'Earth');
        assert.equal(beast.name, 'Sealed Rare Beast');
    }
});

test('each element meets a rare assassin of its own nature with an element kit', () => {
    const legacy = buildDungeonCommandBeast();
    for (const element of DUNGEON_ELEMENTS) {
        const beast = buildDungeonCommandBeast(element);
        const species = PET_CATALOG[DUNGEON_GUARDIAN_BEAST_TEMPLATES[element]];
        assert.equal(beast.templateId, species.id, element);
        assert.equal(beast.element, element);
        assert.equal(species.rarity, 'rare');
        assert.equal(beast.name, `Relic ${species.name}`);
        assert.equal(beast.rarity, 'rare');
        assert.equal(beast.role, 'tracker', 'every guardian keeps the old beast role');
        assert.deepEqual(beast.growthAllocation, legacy.growthAllocation, 'and its growth budget');
        const sealed = sealShowdownPet(beast);
        assert.equal(sealed.element, element);
        assert.ok(sealed.moves.some((move) => move.element === element), `${element}: the kit carries the element`);
    }
    assert.equal(new Set(Object.values(DUNGEON_GUARDIAN_BEAST_TEMPLATES)).size, 5);
});
