import test from 'node:test';
import assert from 'node:assert/strict';
import { villageLeaders } from './_hush.js';
import { elderCouncilKey, elderKageSeatKey } from './_elder-council.js';
import { elderVillageKey } from './_elders.js';

const village = 'Leaf Village';
const storeOf = (rows: Record<string, unknown>) => ({
    get: async <T>(key: string) => (rows[key] ?? null) as T | null,
});

test('a village with no council row yet still counts its legacy Kage-picked Elder as a leader', async () => {
    const leaders = await villageLeaders(village, storeOf({
        [elderKageSeatKey(village)]: { seatedKage: 'Seated Kage' },
        // Only the first legacy seat carries over into the council (resolveElderCouncil).
        [elderVillageKey(village)]: { elderAppointees: ['Old Elder', 'Second', ''] },
    }) as never);
    assert.deepEqual([...leaders].sort(), ['seatedkage', 'oldelder'].sort());
});

test('once the council row exists, its seats are the Elders and the legacy list is ignored', async () => {
    const leaders = await villageLeaders(village, storeOf({
        [elderKageSeatKey(village)]: { seatedKage: 'Seated Kage' },
        [elderCouncilKey(village)]: { version: 1, seats: ['', 'Won Seat', ''] },
        [elderVillageKey(village)]: { elderAppointees: ['Old Elder', '', ''] },
    }) as never);
    assert.deepEqual([...leaders].sort(), ['seatedkage', 'wonseat'].sort());
});
