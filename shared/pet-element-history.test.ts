import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formerPetElements } from './pet-element-history.js';
import { rankedBuildForPet, validateTacticsBuild } from './pet-tactics-build.js';
import { PET_TACTICS_IDENTITIES } from './pet-tactics-catalog.js';
import { TACTICS_MOVES, tacticsPoolForElement, tacticsPreset, tacticsSpecies } from './pet-tactics-roster.js';

const allocation = { vitality: 1, power: 19, guard: 17, agility: 12 };

function* choices(pool: string[]) {
    for (let a = 0; a < pool.length; ++a)
        for (let b = a + 1; b < pool.length; ++b)
            for (let c = b + 1; c < pool.length; ++c)
                for (let d = c + 1; d < pool.length; ++d)
                    yield [pool[c], pool[a], pool[d], pool[b]];
}

test('every formerly legal ranked build retains investment and the maximum compatible moves in place', () => {
    let formerPools = 0, builds = 0, conflicts = 0;
    for (const [id] of PET_TACTICS_IDENTITIES) for (const old of formerPetElements(id)) {
        ++formerPools;
        const current = tacticsSpecies(id)!;
        assert.notEqual(current.element, old);
        const former = tacticsPoolForElement(current, old);
        assert.equal(new Set(former).size, 10, id);
        for (const moveIds of choices(former)) {
            const moves = moveIds.map(move => TACTICS_MOVES[move]);
            if (!moves.some(move => move.power && !move.cooldown && !move.hold)) continue;
            if (moves.filter(move => move.kind === 'stun').length > 1) continue;
            if (moves.filter(move => move.power && move.element !== 'None' && move.element !== old).length > 1) continue;
            ++builds;
            const rankedBuild = { speciesId: id, moveIds, allocation: { ...allocation }, item: 'ward-charm' };
            const pet = { id: id + ':RILL', templateId: id, rankedBuild };
            const frozen = structuredClone(pet);
            const result = rankedBuildForPet(pet)!;
            assert.deepEqual(pet, frozen);
            assert.deepEqual(validateTacticsBuild(result), result, id);
            assert.equal(result.ownedPetId, pet.id);
            assert.equal(result.speciesId, id);
            assert.equal(result.item, rankedBuild.item);
            assert.deepEqual(result.allocation, allocation);
            const retained = moves.filter(move => current.pool.includes(move.id));
            const offElement = retained.filter(move => move.power && move.element !== 'None' && move.element !== current.element);
            const conflict = offElement.length > 1;
            if (conflict) ++conflicts;
            const lost = retained.filter(move => result.moveIds[moveIds.indexOf(move.id)] !== move.id);
            assert.equal(lost.length, conflict ? 1 : 0, id + ' ' + moveIds.join(', '));
            if (conflict) assert.ok(offElement.includes(lost[0]));
            assert.deepEqual(rankedBuildForPet({ ...pet, rankedBuild: result }), result, id);
        }
    }
    assert.deepEqual({ formerPools, builds, conflicts }, { formerPools: 39, builds: 7335, conflicts: 28 });
});

test('only valid old saves get an affinity projection and new submissions stay strict', () => {
    const speciesId = 'standard-11';
    const rankedBuild = { speciesId, item: 'ward-charm', allocation, moveIds: ['fire-breaker', 'mend', 'purify', 'ember-scar'] };
    const pet = { id: speciesId + ':RILL', templateId: speciesId, rankedBuild };
    assert.throws(() => validateTacticsBuild(rankedBuild), /pool/);
    assert.deepEqual(rankedBuildForPet(pet)?.moveIds, ['wind-breaker', 'mend', 'purify', 'wind-pulse']);
    for (const patch of [{ allocation: { ...allocation, power: 75 } }, { item: 'unknown' },
        { moveIds: ['mend', 'purify', 'fire-breaker', 'aegis'] }, { moveIds: ['mend', 'mend', 'fire-breaker', 'ember-scar'] }]) {
        assert.deepEqual(rankedBuildForPet({ ...pet, rankedBuild: { ...rankedBuild, ...patch } }),
            { ...tacticsPreset(speciesId), ownedPetId: pet.id });
    }
});
