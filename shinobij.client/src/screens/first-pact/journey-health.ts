import type { JourneyEncounter, JourneyProgress } from '../../../../shared/first-pact-journey';
import { friendlyJourneyBout, journeyHealthShare, restoresJourneyHealth, usesJourneyHealth, JOURNEY_HEALTH_FULL } from '../../../../shared/first-pact-health';

/** Whole percent for a hurt companion. Nothing for one at full health. */
export function hurtPercent(j: Pick<JourneyProgress, 'health'>, key: string): number | undefined {
    const share = journeyHealthShare(j, key);
    return share < JOURNEY_HEALTH_FULL ? Math.max(1, Math.min(99, Math.round(share / 10))) : undefined;
}
/** Added to a companion's small line, and only when it is hurt. */
export const healthNote = (percent?: number) => percent === undefined ? '' : ' · ' + percent + '% health';

/** What the team sheet says about health before this fight. Percentages are left out where the party is restored first. */
export function boutHealth(j: JourneyProgress, encounter: JourneyEncounter, keys: readonly string[]): { shown: boolean; line?: string } {
    if (!keys.some(key => hurtPercent(j, key) !== undefined)) return { shown: false };
    if (restoresJourneyHealth(encounter)) return { shown: false, line: encounter.kind === 'keeper'
        ? 'The shrine keepers see to your companions before the bout.'
        : 'Your companions are restored before the sitting.' };
    if (friendlyJourneyBout(encounter)) return { shown: false, line: 'Everyone starts a friendly bout at full health. It leaves their health on the road as it is.' };
    return { shown: usesJourneyHealth(j, encounter) };
}

export const HALF_HEALTH_LINE = 'Your companions got back half the health they were missing. A bed or a trail meal restores the rest.';
/** The party was whole before this fight, and somebody is hurt after it. */
export const firstHurt = (before: JourneyProgress | undefined, after: JourneyProgress) => !!before && !before.health && !!after.health;

type Traveler = { id: string; level: number; health?: number; disabled?: string; preferred?: boolean };
const healthOf = (row: Traveler) => row.health ?? 100;
const fit = (row: Traveler) => healthOf(row) >= 80;
/** Nobody is worth a change over a few points, or when both are in fair health. */
const clearlyFitter = (row: Traveler, than: Traveler) => !fit(than) && (fit(row) || healthOf(row) >= healthOf(than) + 20);
/** Who meets a wild animal first. The one marked for this trail goes, hurt or not. A hurt lead steps back for
 * the next companion in fair health, or a clearly healthier one, but never for one far below its level.
 * `choice` says why the player should be asked first: the lead was replaced, or whoever goes is hurt and
 * a clearly healthier companion is waiting. With no better choice the fight opens at once. */
export function wildLead<T extends Traveler>(team: readonly T[]): { sent: T; lead: T; choice?: 'replaced' | 'hurt' } | undefined {
    const ready = team.filter(row => !row.disabled), lead = ready[0];
    if (!lead) return undefined;
    const marked = ready.find(row => row.preferred);
    const able = marked ? [] : ready.filter(row => row.level >= lead.level - 5 && clearlyFitter(row, lead));
    const sent = marked ?? able.find(fit) ?? able.reduce((best, row) => healthOf(row) > healthOf(best) ? row : best, lead);
    if (!marked && sent !== lead) return { sent, lead, choice: 'replaced' };
    return { sent, lead, ...(ready.some(row => clearlyFitter(row, sent)) && { choice: 'hurt' as const }) };
}

/** What a meal did. Below the training limit it gives experience as well as health. */
export const mealNews = (name: string, wasHurt: boolean, atLimit: boolean) =>
    name + (!wasHurt ? ' finished training.' : atLimit ? ' is back to full health.' : ' is back to full health and finished training.');
