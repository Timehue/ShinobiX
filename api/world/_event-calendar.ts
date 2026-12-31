/*
 * Starts the shared world events on their days (shared/world-event-calendar.ts).
 *
 * Nothing ticks. Every event's own endpoint calls this when a player reads it,
 * so the first player seen after an event's hour sets it off. The row
 *
 *   world-events:calendar      { slot } the newest start that has gone off
 *
 * keeps one start from going off twice, on this server or another. An event an
 * admin has already started by hand holds the calendar's back until it is over.
 */
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { scheduledJobsDisabled } from '../_launch-controls.js';
import { worldEventDue, type WorldEventKind, type WorldEventStart } from '../../shared/world-event-calendar.js';
import { startHoldout } from './_bandit-holdout.js';
import { startMigration } from './_beast-migration.js';
import { startRiftSurge } from './_rift-surge.js';
import { startMessengerRun } from './_sealed-messenger.js';
import { startWanderingMaster } from './_wandering-master.js';

export const WORLD_EVENT_CALENDAR_KEY = 'world-events:calendar';
const ROW_TTL_SEC = 14 * 24 * 60 * 60;
/** How long to leave a start alone after it was refused or failed. */
const RETRY_MS = 30_000;

/** The newest start this server knows has gone off, so most reads skip the row. */
let seen = -Infinity;
let retryAt = 0;

function begin(due: WorldEventStart, now: number): Promise<{ ok: boolean }> {
    const openMs = due.endsAt === null ? undefined : due.endsAt - now;
    switch (due.kind) {
        case 'holdout': return startHoldout({ openMs }, now);
        case 'master': return startWanderingMaster({ openMs }, now);
        case 'messenger': return startMessengerRun({ defendVillage: due.villages?.defend, raidVillage: due.villages?.raid }, now);
        case 'surge': return startRiftSurge({}, now);
        case 'migration': return startMigration({}, now);
    }
}

/** Set off the event whose hour has come, if nobody has. Off wherever scheduled jobs are off. Never throws. */
export async function startScheduledWorldEvent(now = Date.now(), env: NodeJS.ProcessEnv = process.env): Promise<WorldEventKind | null> {
    const due = worldEventDue(now);
    if (!due || due.slot <= seen || now < retryAt || scheduledJobsDisabled(env)) return null;
    // Everyone else who reads while this one works is let past.
    retryAt = now + RETRY_MS;
    try {
        return await withKvLock(WORLD_EVENT_CALENDAR_KEY, async () => {
            const held = await kv.get<{ slot?: unknown }>(WORLD_EVENT_CALENDAR_KEY);
            if (typeof held?.slot === 'number' && held.slot >= due.slot) { seen = held.slot; return null; }
            if (!(await begin(due, now)).ok) return null;
            if ((await kv.set(WORLD_EVENT_CALENDAR_KEY, { slot: due.slot }, { ex: ROW_TTL_SEC })) === null) throw new Error('Calendar write rejected.');
            seen = due.slot;
            return due.kind;
        }, { failClosed: true, ttlSec: 20 });
    } catch (error) {
        console.warn('[event-calendar] start failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

/** For tests: forget what this process has seen of the calendar. */
export function resetWorldEventCalendarForTests(): void { seen = -Infinity; retryAt = 0; }
