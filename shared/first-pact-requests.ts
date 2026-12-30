// What happens when a traveler talks to someone on the frontier. The screen
// asks `frontierTouch` what the next press will do, and the server applies the
// same answer, so the words on the button are always what the server does.
import { earnedJourneyLevel, JOURNEY_ROADS, type JourneyProgress } from './first-pact-journey.js';
import { applyJourneyExperience, earnJourneyExperience, journeyNextXp, journeyTrainingLimit } from './first-pact-experience.js';
import {
    FRONTIER_ART, FRONTIER_REQUESTS, frontierEncounterId, frontierMeets,
    type FrontierElement, type FrontierRequest, type FrontierState, type RequestStep,
} from './first-pact-frontier.js';
import type { JourneySite } from './first-pact-journey-world.js';

type Request = FrontierRequest & { district: number };
export type FrontierTouch =
    | { kind: 'offer'; request: Request; text: string; action: string }
    | { kind: 'step'; request: Request; step: RequestStep; last: boolean; text: string; action: string; blocked?: string }
    | { kind: 'find'; gives: 'meal' | 'charm'; text: string; action: string }
    | { kind: 'line'; text: string };

const at = (step: { at: readonly [string, string] } | undefined, area: string, site: string) => !!step && step.at[0] === area && step.at[1] === site;
const state = (j: JourneyProgress): FrontierState => j.frontier ?? {};
const stepDone = (j: JourneyProgress, step: RequestStep) => step.kind === 'win' && j.cleared.includes(frontierEncounterId(step.at[0], step.at[1]));

/** The step a request is waiting on. Wins already on record are passed over. */
export function requestStep(j: JourneyProgress, request: FrontierRequest) {
    let index = state(j).requests?.[request.id];
    if (index === undefined) return;
    while (index < request.steps.length && stepDone(j, request.steps[index])) index++;
    return { index, step: request.steps[index] as RequestStep | undefined };
}
export function requestOpen(j: JourneyProgress, request: Request) {
    const f = state(j);
    return !f.done?.includes(request.id) && f.requests?.[request.id] === undefined
        && (request.district === 0 || j.cleared.includes(JOURNEY_ROADS[request.district - 1].id + '-keeper'))
        && frontierMeets(j, request.needs, JOURNEY_ROADS);
}
export function activeRequests(j: JourneyProgress) {
    return Object.keys(state(j).requests ?? {}).flatMap(id => {
        const request = FRONTIER_REQUESTS.get(id), progress = request && requestStep(j, request);
        return request && progress ? [{ request, ...progress }] : [];
    });
}
// A person's line is read before the button; a find or an art is described first and answers after.
const stepAction = (step: RequestStep, last: boolean) => step.say ?? (step.kind === 'find' ? 'Take it'
    : step.kind === 'art' ? 'Use ' + FRONTIER_ART[step.element!] : last ? 'Glad to help' : 'I’ll see to it');

const bringElement = (element: FrontierElement) =>
    'Bring ' + (element === 'Earth' ? 'an ' : 'a ') + element + ' companion in your party.';
export function frontierTouch(j: JourneyProgress, area: string, site: JourneySite, elements: readonly string[]): FrontierTouch | undefined {
    for (const { request, index, step } of activeRequests(j)) {
        if (!step || !at(step, area, site.id) || step.kind === 'win') continue;
        const last = index === request.steps.length - 1;
        const blocked = step.kind === 'art' && !elements.includes(step.element!)
            ? 'This needs ' + FRONTIER_ART[step.element!] + '. ' + bringElement(step.element!) : undefined;
        return { kind: 'step', request, step, last, text: step.kind === 'talk' ? step.text : site.text ?? step.hint, action: stepAction(step, last), blocked };
    }
    const offered = [...FRONTIER_REQUESTS.values()].find(request => at({ at: request.giver }, area, site.id) && requestOpen(j, request));
    if (offered) return { kind: 'offer', request: offered, text: offered.offer, action: 'Take this on' };
    if (site.find && site.find !== 'thing' && site.key && !state(j).finds?.includes(site.key))
        return { kind: 'find', gives: site.find, text: site.text ?? '', action: 'Take it' };
    const given = [...FRONTIER_REQUESTS.values()].filter(request => at({ at: request.giver }, area, site.id));
    const waiting = given.map(request => ({ request, progress: requestStep(j, request) })).find(row => row.progress?.step);
    if (waiting) return { kind: 'line', text: waiting.progress!.step!.hint };
    const thanked = given.filter(request => state(j).done?.includes(request.id)).at(-1);
    if (thanked) return { kind: 'line', text: thanked.thanks };
}

function reward(j: JourneyProgress, request: FrontierRequest): JourneyProgress {
    const { meals = 0, charms = 0, xp = 0, keepsake } = request.reward;
    const camp = meals || charms ? { ...j.camp, gifts: {
        meals: (j.camp?.gifts?.meals ?? 0) + meals, charms: (j.camp?.gifts?.charms ?? 0) + charms } } : j.camp;
    const limit = journeyTrainingLimit(earnedJourneyLevel(j), !!j.finalists);
    const gains = xp ? j.members.flatMap(member => {
        if (!j.party.includes(member.key)) return [];
        const gain = earnJourneyExperience(member, limit, Math.round(journeyNextXp(member.level) * xp), 0);
        return gain ? [gain] : [];
    }) : [];
    const f = state(j);
    return { ...j, camp, members: applyJourneyExperience(j.members, gains),
        frontier: { ...f, ...(keepsake ? { keepsakes: [...new Set([...(f.keepsakes ?? []), keepsake])] } : {}) } };
}

/** Apply the touch the screen showed. Returns the same journey when nothing can change. */
export function applyFrontierTouch(j: JourneyProgress, area: string, site: JourneySite, elements: readonly string[]): JourneyProgress {
    const touch = frontierTouch(j, area, site, elements), f = state(j);
    if (!touch || touch.kind === 'line') return j;
    if (touch.kind === 'find') {
        const gifts = { ...j.camp?.gifts }, key = touch.gives === 'meal' ? 'meals' : 'charms';
        gifts[key] = (gifts[key] ?? 0) + 1;
        return { ...j, camp: { ...j.camp, gifts }, frontier: { ...f, finds: [...(f.finds ?? []), site.key!] } };
    }
    if (touch.kind === 'offer') return { ...j, frontier: { ...f, requests: { ...f.requests, [touch.request.id]: 0 } } };
    if (touch.blocked) return j;
    const { request, step } = touch, next = requestStep(j, request)!.index + 1;
    const finds = step.kind === 'find' ? [...new Set([...(f.finds ?? []), step.at.join('/')])] : f.finds;
    if (next < request.steps.length)
        return { ...j, frontier: { ...f, finds, requests: { ...f.requests, [request.id]: next } } };
    const requests = { ...f.requests };
    delete requests[request.id];
    return reward({ ...j, frontier: { ...f, finds, requests, done: [...(f.done ?? []), request.id] } }, request);
}

/** A way cleared by a field art stays clear. */
export function openFrontierWay(j: JourneyProgress, site: JourneySite, elements: readonly string[]): JourneyProgress | string {
    const obstacle = site.obstacle, f = state(j);
    if (!obstacle || !site.key || f.opened?.includes(site.key)) return j;
    if (!frontierMeets(j, site.needs, JOURNEY_ROADS)) return 'The way is shut for now.';
    if (!elements.includes(obstacle.element))
        return 'This needs ' + FRONTIER_ART[obstacle.element] + '. ' + bringElement(obstacle.element);
    return { ...j, frontier: { ...f, opened: [...(f.opened ?? []), site.key] } };
}
export const frontierElements = (elements: readonly string[]) => elements as readonly FrontierElement[];

export function requestReward(request: FrontierRequest) {
    const { meals, charms, xp, keepsake } = request.reward;
    return [meals && meals + (meals > 1 ? ' trail meals' : ' trail meal'), charms && charms + (charms > 1 ? ' paper charms' : ' paper charm'),
        xp && 'Training for your party', keepsake && 'Keepsake: ' + keepsake].filter(Boolean).join(' · ');
}
