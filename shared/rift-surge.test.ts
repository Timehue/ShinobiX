import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    SURGE_CONDITION_POINTS, SURGE_EXPIRED_SHARE, SURGE_FULL_POINTS, SURGE_NEEDED, SURGE_OPEN_MS, SURGE_RANK_POINTS, SURGE_RESOURCE_DRAWS, SURGE_SECTORS,
    newRiftSurge, riftSurgeView, surgeMouthText, surgePaidShare, surgeReward, surgeRiftClosed, surgeRiftPoints, surgeTimedOut, type RiftSurge,
} from './rift-surge.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';

const NOW = 1_800_000_000_000;
const RIFTS = [{ id: 'low', levelReq: 12 }, { id: 'mid', levelReq: 30 }, { id: 'high', levelReq: 52 }, { id: 'top', levelReq: 80 }];
const fresh = (over: Partial<Parameters<typeof newRiftSurge>[0]> = {}): RiftSurge => { const surge = newRiftSurge({ id: 'a'.repeat(16), now: NOW, pick: 0.5, ...over }); assert.ok(surge); return surge; };
const close = (surge: RiftSurge, slug: string, run: string, points = 4, conditionKept = false, at = NOW + 1) => surgeRiftClosed(surge, slug, { run, points, conditionKept }, at);

describe('the rift surge', () => {
    it('opens on wild land that can be walked to, never at a village gate', () => {
        const gates = Object.values(VILLAGE_OUTSKIRTS);
        for (const pick of [0, 0.25, 0.5, 0.999, 1]) assert.ok(SURGE_SECTORS.includes(fresh({ pick }).sector));
        for (const gate of gates) { assert.equal(SURGE_SECTORS.includes(gate), false); assert.equal(newRiftSurge({ id: 'x', now: NOW, pick: 0, sector: gate }), null); }
        assert.equal(newRiftSurge({ id: 'x', now: NOW, pick: 0, sector: 'nowhere' }), null);
        assert.equal(fresh({ sector: SURGE_SECTORS[3] }).sector, SURGE_SECTORS[3]);
        assert.equal(fresh().endsAt, NOW + SURGE_OPEN_MS);
        assert.equal(fresh({ openMs: 5 }).endsAt, NOW + SURGE_OPEN_MS);
        assert.equal(fresh({ needed: 3 }).needed, 3);
    });

    it('is worth the most for the hardest rift in reach, at every level', () => {
        assert.deepEqual(surgeRiftPoints(RIFTS, 11), []);
        assert.deepEqual(surgeRiftPoints(RIFTS, 12), [{ id: 'low', points: SURGE_RANK_POINTS[0] }]);
        assert.deepEqual(surgeRiftPoints(RIFTS, 85).map((rift) => [rift.id, rift.points]), [['top', 4], ['high', 2], ['mid', 1], ['low', 1]]);
    });

    it('counts a run once, adds for a kept condition, and shuts at the mark', () => {
        let surge = close(fresh({ needed: 10 }), 'ayame', 'run-1', 4, true);
        assert.equal(surge.closed, 4 + SURGE_CONDITION_POINTS);
        assert.equal(close(surge, 'ayame', 'run-1'), surge);
        assert.equal(close(surge, 'ayame', 'run-9', 0), surge);
        assert.equal(close(surge, 'ayame', 'run-9', 99), surge);
        assert.equal(surge.status, 'open');
        surge = close(surge, 'botan', 'run-2', 4);
        assert.deepEqual([surge.status, surge.closed], ['shut', 10]);
        assert.equal(close(surge, 'chika', 'run-3'), surge);
        assert.deepEqual(surge.parts, { ayame: { points: 6, rifts: 1, kept: 1 }, botan: { points: 4, rifts: 1, kept: 0 } });
    });

    it('expires when its time runs out, and a rift closed after that does not count', () => {
        const surge = close(fresh(), 'ayame', 'run-1');
        assert.equal(surgeTimedOut(surge, surge.endsAt - 1), surge);
        const over = close(surge, 'ayame', 'run-2', 4, false, surge.endsAt);
        assert.deepEqual([over.status, over.closed], ['expired', 4]);
    });

    it('pays by a player\'s part, less when the mouth was not shut, and nothing when called off', () => {
        const half = { ...fresh(), parts: { ayame: { points: SURGE_FULL_POINTS / 2, rifts: 1, kept: 0 }, botan: { points: 99, rifts: 9, kept: 0 } } };
        assert.deepEqual(surgeReward({ ...half, status: 'shut' }, 'ayame', 1000), { ryo: 500, draws: Math.round(SURGE_RESOURCE_DRAWS / 2) });
        assert.deepEqual(surgeReward({ ...half, status: 'shut' }, 'botan', 1000), { ryo: 1000, draws: SURGE_RESOURCE_DRAWS });
        assert.equal(surgeReward({ ...half, status: 'expired' }, 'botan', 1000).ryo, 1000 * SURGE_EXPIRED_SHARE);
        for (const status of ['open', 'stopped'] as const) assert.equal(surgePaidShare({ ...half, status }, 'botan'), 0);
        assert.deepEqual(surgeReward({ ...half, status: 'shut' }, 'nobody', 1000), { ryo: 0, draws: 0 });
    });

    it('needs more than one player: nobody can shut it alone in a day of runs', () => {
        assert.ok(SURGE_NEEDED > 3 * (SURGE_RANK_POINTS[0] + SURGE_CONDITION_POINTS));
    });

    it('shows a player their own part and nobody else\'s', () => {
        const surge = close(close(fresh(), 'ayame', 'run-1'), 'botan', 'run-2');
        const view = riftSurgeView(surge, { slug: 'ayame', here: true, fullRyo: 1000 }, NOW + 2);
        assert.deepEqual([view.me.points, view.closed, view.players], [4, 8, 2]);
        assert.equal(view.me.ryoIfShut, 500);
        assert.equal(JSON.stringify(view).includes('botan'), false);
        assert.equal(JSON.stringify(view).includes('run-2'), false);
        assert.equal(new Set([0, 1, 10, 20].map((closed) => surgeMouthText({ closed, needed: 24 }))).size, 4);
    });
});
