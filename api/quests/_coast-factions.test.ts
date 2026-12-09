import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COAST_CHOICE_CREDITS, COAST_QUEST_CREDITS } from '../../shared/coast-factions.js';
import { QUEST_LINE_CATALOGUE } from './_catalog.js';
import { sanitizeProgression } from '../save/_sanitize-progression.js';

test('every faction credit for a past choice names a standing some choice really leaves', () => {
    const stamped = new Set<string>();
    for (const line of Object.values(QUEST_LINE_CATALOGUE.lines)) {
        for (const stage of line.stages) {
            if (stage.kind !== 'choice') continue;
            for (const option of stage.choice.options) if (option.standing) stamped.add(option.standing);
        }
    }
    for (const key of Object.keys(COAST_CHOICE_CREDITS)) assert.ok(stamped.has(key), `no choice leaves the standing ${key}`);
});

test('every faction credit for a finished quest names a coast quest in the catalogue', () => {
    for (const id of Object.keys(COAST_QUEST_CREDITS)) {
        const line = QUEST_LINE_CATALOGUE.lines[id];
        assert.ok(line, `${id} is not a quest`);
        assert.equal(line.world, 'coast', `${id} is not a coast quest`);
    }
});

test('a generic save can neither forge nor clear coast standing or the pledge', () => {
    const stored = { coastStanding: { banner: 120 }, coastPledge: { faction: 'banner', at: 5 } };
    const forged = { coastStanding: { banner: 999_999, veil: 999_999 }, coastPledge: { faction: 'veil', at: 6 } };
    const char: Record<string, unknown> = { ...forged };
    sanitizeProgression(char, { ...stored }, { ...forged }, { character: stored }, false, {});
    assert.deepEqual(char.coastStanding, stored.coastStanding);
    assert.deepEqual(char.coastPledge, stored.coastPledge);

    const fresh: Record<string, unknown> = { ...forged };
    sanitizeProgression(fresh, {}, { ...forged }, { character: {} }, false, {});
    assert.equal(fresh.coastStanding, undefined);
    assert.equal(fresh.coastPledge, undefined);
});
