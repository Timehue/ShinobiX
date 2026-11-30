import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { sanitizeCharacterSave } from './[name].js';
import { CLASSIFIED_CHARACTER_FIELDS, CLASSIFIED_TOPLEVEL_FIELDS } from './_state-ownership.js';
import { keepStoredUnknownSaveFields, resetUnknownFieldLogThrottle } from './_unknown-fields.js';
import { mergePreservingImages } from '../_utils.js';
import { createCharacter } from '../../shinobij.client/src/lib/create-character.js';

/*
 * A generic save never takes a field the ownership manifest does not list:
 * the stored copy wins, or the field is dropped if it was never stored.
 * The POST handler persists mergePreservingImages(sanitized, existing), so the
 * `persisted` helper below is what actually lands in the database.
 */

type Rec = Record<string, unknown>;
const charOf = (save: Rec) => save.character as Rec;
const persisted = (incoming: Rec, existing: Rec | null, opts: Parameters<typeof sanitizeCharacterSave>[2] = {}): Rec => {
    const sanitized = sanitizeCharacterSave(incoming, existing === null ? null : structuredClone(existing), opts);
    return (existing ? mergePreservingImages(sanitized, existing) : sanitized) as Rec;
};

let warnings: unknown[][] = [];
const originalWarn = console.warn;
beforeEach(() => {
    warnings = [];
    resetUnknownFieldLogThrottle();
    console.warn = (...args: unknown[]) => { warnings.push(args); };
});
afterEach(() => { console.warn = originalWarn; });

describe('forged unknown fields', () => {
    it('drops an unclassified character field that was never stored', () => {
        const out = persisted({ character: { name: 'Probe', forgedRewardFlag: true, ryoMultiplier: 50 } }, { character: { name: 'Probe' } });
        assert.equal(charOf(out).forgedRewardFlag, undefined);
        assert.equal(charOf(out).ryoMultiplier, undefined);
    });

    it('keeps the stored copy when the client sends a different value', () => {
        const stored = { character: { name: 'Probe', legacyBadge: { tier: 1 } } };
        const out = persisted({ character: { name: 'Probe', legacyBadge: { tier: 99 } } }, stored);
        assert.deepEqual(charOf(out).legacyBadge, { tier: 1 });
    });

    it('drops an unclassified top-level field and keeps a stored one', () => {
        const stored = { character: { name: 'Probe' }, legacyTopLevel: 'kept' };
        const out = persisted({ character: { name: 'Probe' }, legacyTopLevel: 'forged', forgedTop: 1 }, stored);
        assert.equal(out.legacyTopLevel, 'kept');
        assert.equal(out.forgedTop, undefined);
    });

    it('a __proto__ key can neither pollute nor persist', () => {
        const incoming = JSON.parse('{"character":{"name":"Probe","__proto__":{"isAdmin":true}},"__proto__":{"polluted":true}}') as Rec;
        const out = sanitizeCharacterSave(incoming, { character: { name: 'Probe' } });
        assert.equal(Object.prototype.hasOwnProperty.call(out, '__proto__'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(charOf(out), '__proto__'), false);
        assert.equal(({} as Rec).isAdmin, undefined);
        assert.equal(({} as Rec).polluted, undefined);
    });

    it('newly classified server-owned fields keep the stored copy', () => {
        const stored = { character: { name: 'Probe',
            activeWandererFavor: { id: 'favor-1', reward: { ryo: 40 } },
            questTitles: ['Road Warden'], petRankedWins: 3, aiKills: { bandit: 2 }, riftCooldownUntil: 1000 } };
        const out = persisted({ character: { name: 'Probe',
            activeWandererFavor: { id: 'favor-1', reward: { ryo: 40_000 } },
            questTitles: ['Road Warden', 'Forged Title'], petRankedWins: 900, aiKills: { bandit: 99 }, riftCooldownUntil: 0 } }, stored);
        for (const field of ['activeWandererFavor', 'questTitles', 'petRankedWins', 'aiKills', 'riftCooldownUntil']) {
            assert.deepEqual(charOf(out)[field], stored.character[field as keyof typeof stored.character], field);
        }
    });
});

describe('client-owned fields still save', () => {
    it('takes client-state and preference fields from the client', () => {
        const stored = { character: { name: 'Probe', seenHints: [], wandererCooldowns: {}, guardQueued: false, wandererMemories: {} } };
        const out = persisted({ character: { name: 'Probe', seenHints: ['world'], wandererCooldowns: { w1: 5 }, guardQueued: true,
            wandererMemories: { w1: 2 }, cardClashTutorialSeen: true, nindo: 'Never give up' } }, stored);
        assert.deepEqual(charOf(out).seenHints, ['world']);
        assert.deepEqual(charOf(out).wandererCooldowns, { w1: 5 });
        assert.equal(charOf(out).guardQueued, true);
        assert.deepEqual(charOf(out).wandererMemories, { w1: 2 });
        assert.equal(charOf(out).cardClashTutorialSeen, true);
        assert.equal(charOf(out).nindo, 'Never give up');
    });

    it('logs no warning for an ordinary autosave of known fields', () => {
        persisted({ character: { name: 'Probe', seenHints: ['world'] }, acceptedMissionIds: ['m1'], _baseSaveVersion: 4 },
            { character: { name: 'Probe' } });
        assert.deepEqual(warnings, []);
    });
});

describe('legacy saves', () => {
    it('keeps a stored field the manifest has never heard of, whether the client omits or echoes it', () => {
        const stored = { character: { name: 'Elder', retiredCounter: 12, oldShape: { a: [1, 2] } }, retiredTop: { x: 1 } };
        const omitted = persisted({ character: { name: 'Elder' } }, stored);
        assert.equal(charOf(omitted).retiredCounter, 12);
        assert.deepEqual(charOf(omitted).oldShape, { a: [1, 2] });
        assert.deepEqual(omitted.retiredTop, { x: 1 });
        const echoed = persisted({ character: { name: 'Elder', retiredCounter: 12, oldShape: { a: [1, 2] } }, retiredTop: { x: 1 } }, stored);
        assert.equal(charOf(echoed).retiredCounter, 12);
        assert.deepEqual(charOf(echoed).oldShape, { a: [1, 2] });
        assert.deepEqual(echoed.retiredTop, { x: 1 });
        assert.deepEqual(warnings, [], 'echoing the stored value is not worth a log line');
    });

    it('an unknown field cannot be erased by sending null', () => {
        const stored = { character: { name: 'Elder', retiredCounter: 12 } };
        const out = persisted({ character: { name: 'Elder', retiredCounter: null } }, stored);
        assert.equal(charOf(out).retiredCounter, 12);
    });
});

describe('first save', () => {
    it('keeps every field of the real starter character and drops a forged extra', () => {
        const starter = createCharacter('Newcomer', 'Stormveil Village', 'Ninjutsu', 'None') as unknown as Rec;
        for (const field of Object.keys(starter)) {
            assert.ok(CLASSIFIED_CHARACTER_FIELDS.has(field), `starter field ${field} must be classified or the first save drops it`);
        }
        const out = sanitizeCharacterSave({ character: { ...starter, forgedStarterBonus: 5000 }, acceptedMissionIds: [] }, null);
        assert.equal(charOf(out).forgedStarterBonus, undefined);
        assert.equal(charOf(out).onboardingStep, 'academyIntro');
        assert.equal(charOf(out).storyVillage, 'Stormveil Village');
    });
});

describe('admin content slots', () => {
    it('still publishes shared content and drops an unknown top-level field', () => {
        const stored = { character: { name: 'Admin 1' }, creatorJutsus: [] };
        const jutsu = { id: 'creator-flame', name: 'Creator Flame' };
        const out = persisted({ character: { name: 'Admin 1' }, creatorJutsus: [jutsu], editablePets: [{ id: 'p1' }], unknownAdminBlob: 1 },
            stored, { adminContentSlot: true });
        assert.deepEqual(out.creatorJutsus, [jutsu]);
        assert.deepEqual(out.editablePets, [{ id: 'p1' }]);
        assert.equal(out.unknownAdminBlob, undefined);
    });

    it('a character-less admin write keeps the same rule', () => {
        const out = sanitizeCharacterSave({ creatorEvents: [], unknownAdminBlob: 1 }, { creatorEvents: [] }, { adminContentSlot: true });
        assert.deepEqual(out.creatorEvents, []);
        assert.equal(out.unknownAdminBlob, undefined);
    });
});

describe('logging', () => {
    it('logs each ignored field name at most once a minute', () => {
        const save = () => ({ character: { name: 'Probe', forgedA: 1, forgedB: 2 }, forgedTop: 3 });
        keepStoredUnknownSaveFields(save(), { character: { name: 'Probe' } }, 1_000);
        keepStoredUnknownSaveFields(save(), { character: { name: 'Probe' } }, 30_000);
        assert.equal(warnings.length, 2, 'one line per scope, then silence inside the minute');
        keepStoredUnknownSaveFields(save(), { character: { name: 'Probe' } }, 62_000);
        assert.equal(warnings.length, 4);
        const fields = warnings.flatMap((w) => (w[1] as { fields: string[] }).fields);
        assert.deepEqual([...new Set(fields)].sort(), ['forgedA', 'forgedB', 'forgedTop']);
    });
});

describe('classification ratchet for the client save shape', () => {
    // The guard freezes any unclassified field, so a field the client writes
    // must be classified before it ships or it silently stops saving.
    const characterTypeFields = (): string[] => {
        const src = readFileSync(join(process.cwd(), 'shinobij.client', 'src', 'types', 'character.ts'), 'utf8').split('\n');
        const start = src.findIndex((line) => line.startsWith('export type Character = {'));
        assert.ok(start >= 0, 'Character type not found — update this scan');
        const fields: string[] = [];
        let depth = 0;
        for (let i = start; i < src.length; i += 1) {
            const line = src[i].replace(/\/\/.*$/, '');
            if (depth === 1) {
                const match = /^\s*(?:readonly\s+)?([A-Za-z_][A-Za-z0-9_]*)\??\s*:/.exec(line);
                if (match) fields.push(match[1]);
            }
            depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
            if (i > start && depth === 0) break;
        }
        return fields;
    };

    it('every field on the client Character type is classified', () => {
        const fields = characterTypeFields();
        assert.ok(fields.length > 200, `parsed only ${fields.length} Character fields — update this scan`);
        const missing = fields.filter((field) => !CLASSIFIED_CHARACTER_FIELDS.has(field)).sort();
        assert.deepEqual(missing, [], 'classify these in api/save/_state-ownership.ts, or a generic save keeps their stored copy');
    });

    it('every top-level field of the client save payload is classified', () => {
        const src = readFileSync(join(process.cwd(), 'shinobij.client', 'src', 'lib', 'player-save-types.ts'), 'utf8');
        const block = /export type PlayerSaveFields = \{([\s\S]*?)\n\};/.exec(src);
        assert.ok(block, 'PlayerSaveFields not found — update this scan');
        const fields = [...block[1].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\??\s*:/gm)].map((m) => m[1]);
        assert.ok(fields.length >= 10);
        assert.deepEqual(fields.filter((field) => !CLASSIFIED_TOPLEVEL_FIELDS.has(field)), []);
    });
});
