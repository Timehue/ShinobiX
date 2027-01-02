/*
 * The world event calendar: which of the five shared events is on today. One
 * event has each UTC day, in turn, so there is always something on and no two
 * of them are ever out together. The walking merchant keeps his own calendar
 * (shared/merchant-run.ts) and may share a day with one of these.
 *
 * Every event starts once, at 00:00 UTC: the evening in the United States (owner
 * ruling 2026-12-25). A long one lasts out its day; a short one ends by its own
 * rules.
 */
import { MERCHANT_ROTATION, MERCHANT_VILLAGES } from './merchant-run.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type WorldEventKind = 'holdout' | 'messenger' | 'surge' | 'master' | 'migration';

/**
 * The order of the days, and the UTC hours each event starts at. `allDay` lasts
 * until midnight UTC; the others last as long as their own rules say. The hour
 * keeps the messenger clear of the merchant (01:00 and 02:00), since both call
 * on the same villages. The hours are the owner's (2026-12-25).
 */
export const WORLD_EVENT_DAYS: ReadonlyArray<{ kind: WorldEventKind; hours: readonly number[]; allDay: boolean }> = [
    { kind: 'holdout', hours: [0], allDay: true },
    { kind: 'messenger', hours: [0], allDay: false },
    { kind: 'surge', hours: [0], allDay: false },
    { kind: 'master', hours: [0], allDay: true },
    { kind: 'migration', hours: [0], allDay: false },
];

/** How long a start waits for a player to be online. After that a short event is skipped until its next day. */
export const WORLD_EVENT_WINDOW_MS = 3 * HOUR_MS;
/** An all-day event may start late, but not with less than this left of its day. */
export const WORLD_EVENT_LEAST_MS = 2 * HOUR_MS;

export type WorldEventStart = {
    /** Counts up through time. No two starts share one. */
    slot: number;
    kind: WorldEventKind;
    at: number;
    /** The last moment it may still start. */
    until: number;
    /** When an all-day event ends. Null when its own rules decide. */
    endsAt: number | null;
    /** The messenger only: who sends the couriers, and who hunts them. */
    villages: { defend: string; raid: string } | null;
};

const dayOf = (now: number) => Math.floor(now / DAY_MS);
const wrap = (value: number, length: number) => ((value % length) + length) % length;

/** Everything that starts on one UTC day, earliest first. */
export function worldEventStarts(day: number): WorldEventStart[] {
    const entry = WORLD_EVENT_DAYS[wrap(day, WORLD_EVENT_DAYS.length)]!;
    const turn = Math.floor(day / WORLD_EVENT_DAYS.length);
    return entry.hours.map((hour, index) => {
        const at = day * DAY_MS + hour * HOUR_MS, endsAt = entry.allDay ? (day + 1) * DAY_MS : null;
        const [defend, raid] = MERCHANT_ROTATION[wrap(turn * entry.hours.length + index, MERCHANT_ROTATION.length)]!;
        return {
            slot: day * 24 + hour, kind: entry.kind, at, until: endsAt === null ? at + WORLD_EVENT_WINDOW_MS : endsAt - WORLD_EVENT_LEAST_MS, endsAt,
            // Each messenger day takes the next of the merchant's twelve pairings.
            villages: entry.kind === 'messenger' ? { defend: MERCHANT_VILLAGES[defend]!, raid: MERCHANT_VILLAGES[raid]! } : null,
        };
    });
}

/** The start whose hour has come and whose window is open, if there is one. */
export const worldEventDue = (now: number): WorldEventStart | null => worldEventStarts(dayOf(now)).filter((start) => start.at <= now && now < start.until).pop() ?? null;

/** Today's event, and tomorrow's start. */
export function worldEventOutlook(now: number): { today: WorldEventKind; tomorrow: WorldEventStart } {
    const day = dayOf(now);
    return { today: worldEventStarts(day)[0]!.kind, tomorrow: worldEventStarts(day + 1)[0]! };
}
