import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { createCharacter } from '../shinobij.client/src/lib/create-character.js';
import { starterSavedBloodlines } from '../shinobij.client/src/data/jutsu.js';
import { sanitizeCharacterSave } from '../api/save/[name].js';
import { resolveEquippedLoadout } from '../api/pvp/session.js';

describe('first fight after character creation', () => {
    const names = [...starterSavedBloodlines.map(line => line.name), 'Blue Blade Eyes'];
    for (const bloodline of names) it('keeps the starting kit through save and load for ' + bloodline, () => {
        const initial = createCharacter('Vale', 'Stormveil Village', 'Ninjutsu', bloodline);
        const learned = initial.jutsuMastery.map(row => row.jutsuId);
        const equipped = [...initial.equippedJutsuIds];
        assert.equal(new Set(learned).size, 4);
        assert.equal(new Set(equipped).size, 3);
        const first = sanitizeCharacterSave({ character: initial }, null);
        for (const saved of [first, sanitizeCharacterSave(structuredClone(first), first)]) {
            const char = saved.character as Record<string, unknown>;
            assert.deepEqual(char.equippedJutsuIds, equipped);
            assert.deepEqual((char.jutsuMastery as { jutsuId: string }[]).map(row => row.jutsuId), learned);
            const sealed = resolveEquippedLoadout(char, saved, {}) as { id: string; ap: number }[];
            assert.deepEqual(sealed.map(jutsu => jutsu.id), equipped);
            assert.equal(sealed.filter(jutsu => jutsu.ap === 40).length, 1);
        }
    });
});
