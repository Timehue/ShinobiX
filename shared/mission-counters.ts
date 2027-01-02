import { addClanContrib, nextMissionTotal } from './clan-contrib-month.js';
import { advanceLastDailyReset } from './daily-reset-stamp.js';

type Counters = Record<string, unknown>;

/** Read the lifetime floor before clearing contributions from the previous month. */
export function markLifetimeMissionFields(char: Counters, month: string) {
    return {
        ...addClanContrib(char, 'clanMissionContrib', month),
        totalMissionsCompleted: nextMissionTotal(char),
    };
}

/** A late settlement may advance lifetime history without rewinding today's activity limits. */
export function markMissionCompletedFields(char: Counters, day: string, month = day.slice(0, 7)) {
    const stored = typeof char.lastDailyReset === 'string' ? char.lastDailyReset : '';
    return {
        ...markLifetimeMissionFields(char, month),
        ...(stored > day ? {} : {
            ...advanceLastDailyReset(char, day),
            dailyMissionsCompleted: stored === day ? Number(char.dailyMissionsCompleted ?? 0) + 1 : 1,
            lastDailyReset: day,
        }),
    };
}

/** Hunter Guild claims have a separate daily pool. */
export function markHuntCompletedFields(char: Counters, day: string, month = day.slice(0, 7)) {
    const stored = typeof char.lastHuntReset === 'string' ? char.lastHuntReset : '';
    return {
        ...markLifetimeMissionFields(char, month),
        ...(stored > day ? {} : {
            dailyHuntsCompleted: stored === day ? Number(char.dailyHuntsCompleted ?? 0) + 1 : 1,
            lastHuntReset: day,
        }),
    };
}
