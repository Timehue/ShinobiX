import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JUTSU_CATALOG } from '../api/pvp/_jutsu-catalog.js';
import { GLOBAL_JUTSU_VARIANTS, globalJutsuCapacity, globalJutsuLoadoutIds } from './global-jutsu-loadouts.js';

test('global diagnostic baselines reproduce the original roster selection and variants fit the slot budget', () => {
    const original = Object.values(JUTSU_CATALOG).filter(j => !/-[56]$/.test(j.id) && !j.id.startsWith('starter-any-'));
    for (const element of ['Earth', 'Wind', 'Lightning', 'Fire', 'Water']) {
        for (const discipline of ['nin', 'gen', 'tai', 'buki']) {
            for (const slots of [6, 12, 15]) for (const rotation of [0, 1, 2]) {
                const baseline = globalJutsuLoadoutIds(discipline, element, slots, rotation);
                const omitted = ['nin', 'gen', 'tai', 'buki'].filter(style => style !== discipline)[rotation];
                const historical = original.filter(j =>
                    j.id.startsWith(`starter-${discipline}-${element.toLowerCase()}-`)
                    || j.id === 'starter-universal-flicker'
                    || (slots > 6 && j.id.startsWith('starter-') && j.element === element && j.type === 'Any'
                        && (slots === 15 || !j.id.startsWith(`starter-${omitted}-`))),
                ).map(j => j.id).sort();
                assert.deepEqual(baseline, historical);
                for (const variant of GLOBAL_JUTSU_VARIANTS) {
                    const ids = globalJutsuLoadoutIds(discipline, element, slots, rotation, variant);
                    assert.equal(ids.length, slots);
                    assert.equal(new Set(ids).size, slots);
                    assert.ok(ids.every(id => JUTSU_CATALOG[id]));
                    assert.ok(ids.includes('starter-universal-flicker'));
                    assert.ok(ids.every(id => JUTSU_CATALOG[id].element === element || JUTSU_CATALOG[id].element === 'None'));
                    assert.equal(ids.filter(id => !baseline.includes(id)).length, variant === 'baseline' ? 0 : variant === 'expanded' ? 3 : 1);
                }
            }
        }
    }
});

test('global diagnostic rejects invalid selections instead of truncating loadouts', () => {
    assert.throws(() => globalJutsuLoadoutIds('nin', 'Wind', 7, 0), /slots/);
    assert.throws(() => globalJutsuLoadoutIds('nin', 'Wind', 6, 3), /rotation/);
    assert.throws(() => globalJutsuLoadoutIds('any', 'Wind', 6, 0), /discipline/);
    assert.throws(() => globalJutsuLoadoutIds('nin', 'None', 6, 0), /element/);
});

test('short controls use regular capacity and only the largest kit has the extra slot', () => {
    assert.deepEqual([6, 12, 14, 15].map(globalJutsuCapacity), [14, 14, 14, 15]);
    assert.throws(() => globalJutsuCapacity(16), /slots/);
    assert.throws(() => globalJutsuLoadoutIds('nin', 'Fire', 14, 9), /rotation/);
    assert.throws(() => globalJutsuLoadoutIds('gen', 'Earth', 14, 1.5), /rotation/);
});

test('a full regular kit can omit each secondary utility without losing a core technique', () => {
    for (const style of ['nin', 'gen', 'tai', 'buki']) for (const element of ['Earth', 'Wind', 'Lightning', 'Fire', 'Water']) {
        for (const variant of GLOBAL_JUTSU_VARIANTS) {
            const core = globalJutsuLoadoutIds(style, element, 6, 0, variant);
            const full = globalJutsuLoadoutIds(style, element, 15, 0, variant);
            const removed = new Set<string>();
            for (let rotation = 0; rotation < 9; rotation++) {
                const kit = globalJutsuLoadoutIds(style, element, 14, rotation, variant);
                assert.equal(kit.length, 14);
                assert.ok(core.every(id => kit.includes(id)));
                const omitted = full.filter(id => !kit.includes(id));
                assert.equal(omitted.length, 1);
                removed.add(omitted[0]);
            }
            assert.deepEqual(removed, new Set(full.filter(id => !core.includes(id))));
        }
    }
});
