import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'event-calendar-test-secret';

import { worldEventStarts, type WorldEventKind } from '../../shared/world-event-calendar.js';
import { WORLD_EVENT_CALENDAR_KEY, resetWorldEventCalendarForTests, startScheduledWorldEvent } from './_event-calendar.js';
import { HOLDOUT_KEY, startHoldout, stopHoldout } from './_bandit-holdout.js';
import { MIGRATION_KEY } from './_beast-migration.js';
import { RIFT_SURGE_KEY } from './_rift-surge.js';
import { MESSENGER_KEY } from './_sealed-messenger.js';
import { MASTER_KEY } from './_wandering-master.js';

const KEYS: Record<WorldEventKind, string> = { holdout: HOLDOUT_KEY, messenger: MESSENGER_KEY, surge: RIFT_SURGE_KEY, master: MASTER_KEY, migration: MIGRATION_KEY };
const HOUR = 3_600_000;
const on = {} as NodeJS.ProcessEnv;

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    resetWorldEventCalendarForTests();
    await kv.del(WORLD_EVENT_CALENDAR_KEY, ...Object.values(KEYS));
    for (const pattern of ['lock:*', 'chat:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
});

/** The next day of an event, from today. */
function dayOf(kind: WorldEventKind) {
    const today = Math.floor(Date.now() / (24 * HOUR));
    for (let day = today + 1; ; day += 1) { const starts = worldEventStarts(day); if (starts[0]!.kind === kind) return starts; }
}

describe('starting the world events on their days', () => {
    for (const kind of Object.keys(KEYS) as WorldEventKind[]) {
        it(`starts the ${kind} once, at its hour`, async () => {
            const [due] = dayOf(kind);
            const now = due!.at + 5 * 60_000;
            assert.equal(await startScheduledWorldEvent(now, { DISABLE_SCHEDULED_JOBS: '1' } as NodeJS.ProcessEnv), null, 'off where scheduled jobs are off');
            assert.equal(await startScheduledWorldEvent(now, on), kind);
            const row = await kv.get<Record<string, unknown>>(KEYS[kind]);
            assert.ok(row);
            if (due!.endsAt !== null) assert.equal(row.endsAt, due!.endsAt, 'an all-day event ends with its day, however late it began');
            if (due!.villages) assert.deepEqual([row.defendVillage, row.raidVillage], [due!.villages.defend, due!.villages.raid]);
            // Another server, which has seen nothing, reads the row and leaves it alone, even once the event is gone.
            resetWorldEventCalendarForTests();
            await kv.del(KEYS[kind]);
            assert.equal(await startScheduledWorldEvent(now + 60_000, on), null);
            assert.equal(await kv.get(KEYS[kind]), null);
        });
    }

    it('starts one event when many players read at once', async () => {
        const now = dayOf('surge')[0]!.at + 1_000;
        const started = await Promise.all(Array.from({ length: 8 }, () => startScheduledWorldEvent(now, on)));
        assert.deepEqual(started.filter(Boolean), ['surge']);
    });

    it('starts a short event once in its day', async () => {
        const [due] = dayOf('migration');
        assert.equal(await startScheduledWorldEvent(due!.at, on), 'migration');
        for (const hours of [4, 12, 20]) assert.equal(await startScheduledWorldEvent(due!.at + hours * HOUR, on), null);
    });

    it('waits for one an admin has standing, then starts its own for what is left of the day', async () => {
        const [due] = dayOf('holdout');
        assert.equal((await startHoldout({ openMs: 24 * HOUR }, due!.at - HOUR)).ok, true);
        assert.equal(await startScheduledWorldEvent(due!.at, on), null);
        await stopHoldout(due!.at + HOUR);
        assert.equal(await startScheduledWorldEvent(due!.at + 1_000, on), null, 'it does not ask again at once');
        assert.equal(await startScheduledWorldEvent(due!.at + 2 * HOUR, on), 'holdout');
        assert.equal((await kv.get<{ endsAt: number }>(HOLDOUT_KEY))!.endsAt, due!.endsAt);
    });
});
