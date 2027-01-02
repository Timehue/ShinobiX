import assert from 'node:assert/strict';
import test from 'node:test';
import { dungeonEventForRun } from './dungeon-presentation';
import { craftDungeonEvents, hiddenDungeonVnEvent } from '../data/vn-events';
import { dungeonElementForEvent } from '../data/elemental-dungeon-events';
import { ELEMENTAL_DUNGEONS } from '../../../shared/elemental-dungeons';
import { mutateDungeonRunServer } from './dungeon-api';
import type { Character } from '../types/character';

test('every elemental dungeon keeps its scene and biome across serialized run recovery', () => {
    for (const event of craftDungeonEvents) {
        const element = dungeonElementForEvent(event.id)!;
        assert.ok(element, event.id);
        // The server records the element and its relic-dungeon id; either one picks the scene.
        const run = JSON.parse(JSON.stringify({ token: 'run12345678', startedAt: 1, entry: 'key', element, presentationEventId: ELEMENTAL_DUNGEONS[element].id }));
        assert.equal(dungeonEventForRun({ ...run, element: undefined }, []).id, event.id);
        assert.equal(dungeonEventForRun(run, []).id, event.id);
        assert.equal(dungeonEventForRun(run, []).biome, event.biome);
        const edit = { ...event, name: 'Old vault', image: '/uploaded-vault.webp', vnPages: [] };
        const restored = dungeonEventForRun(run, [edit]);
        assert.equal(restored.name, event.name);
        assert.equal(restored.image, edit.image);
        assert.deepEqual(restored.vnPages, event.vnPages, 'saved presentation cannot erase current dungeon dialogue');
        assert.equal(dungeonEventForRun(run, [], craftDungeonEvents.find(e => e.id !== event.id)), event,
            'another selected dungeon must not retheme an existing sealed run');
    }
    // A dungeon found while exploring now opens its rolled element too.
    const free = { token: 'free12345678', startedAt: 1, entry: 'free' as const, element: 'Lightning' as const };
    assert.equal(dungeonEventForRun(free, []).name, 'Lightning Relic Dungeon');
    assert.equal(dungeonEventForRun({ token: 'free12345678', startedAt: 1, entry: 'free' }, []), hiddenDungeonVnEvent);
    assert.equal(dungeonEventForRun({ token: 'key12345678', startedAt: 1, entry: 'key', presentationEventId: 'unrecognized' }, []), hiddenDungeonVnEvent);
    assert.equal(dungeonEventForRun({ token: 'old12345678', startedAt: 1 }, [], craftDungeonEvents[0]), craftDungeonEvents[0]);
});

test('the doors run Fire, Water, Wind, Earth, Lightning and name their keys', () => {
    assert.deepEqual(craftDungeonEvents.map(event => event.name),
        ['Fire Relic Dungeon', 'Water Relic Dungeon', 'Wind Relic Dungeon', 'Earth Relic Dungeon', 'Lightning Relic Dungeon']);
    for (const event of craftDungeonEvents) {
        const element = dungeonElementForEvent(event.id)!;
        assert.match(event.vnScene ?? '', new RegExp(ELEMENTAL_DUNGEONS[element].keyName));
    }
});

test('only start requests send the cosmetic dungeon identity', async () => {
    const realFetch = globalThis.fetch, bodies: Record<string, unknown>[] = [];
    globalThis.fetch = async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        const activeDungeonRun = bodies.at(-1)?.action === 'start' ? { token: 'run12345678', entry: 'key' } : null;
        return new Response(JSON.stringify({ ok: true, character: { name: 'QA', activeDungeonRun } as Character,
            token: 'run12345678', _saveVersion: 1 + bodies.length, alreadyApplied: false }));
    };
    try {
        await mutateDungeonRunServer('QA', 'start', '', 'relic-dungeon-water');
        await mutateDungeonRunServer('QA', 'settle', 'run12345678', 'relic-dungeon-water');
        assert.equal(bodies[0].presentationEventId, 'relic-dungeon-water');
        assert.equal('presentationEventId' in bodies[1], false);
    } finally { globalThis.fetch = realFetch; }
});
