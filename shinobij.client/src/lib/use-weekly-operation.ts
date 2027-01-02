import type { WeeklyOpView } from '../../../shared/weekly-operation';
import { createModeStore, shaped } from './world-mode-store';

export { paidText as weeklyOpPayText } from './world-mode-store';

/*
 * This player's weekly Operation (api/world/weekly-operation.ts). Nothing in it
 * moves on a clock but the week's end, so it is never read on a timer.
 */

const store = createModeStore({
    path: 'weekly-operation',
    empty: { op: null as WeeklyOpView | null },
    read: (data) => ({ op: shaped<WeeklyOpView>(data.op, (o) => typeof o.week === 'string' && Array.isArray(o.stages)) }),
});
export const { useMode: useWeeklyOperation } = store;
/** The latest reading, for a callback that runs after a refresh has landed. */
export const weeklyOpNow = (): WeeklyOpView | null => store.current().op;

/**
 * "3 days and 4 hours" until the week ends. It reads the clock, so a screen
 * renders it inside a SharedClockLeaf, never straight from its own render.
 */
export function weeklyOpTimeLeft(endsAt: number): string {
    const left = Math.max(0, endsAt - Date.now());
    const days = Math.floor(left / 86_400_000), hours = Math.floor((left % 86_400_000) / 3_600_000);
    if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'} and ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
    if (hours > 0) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
    return 'less than an hour';
}
