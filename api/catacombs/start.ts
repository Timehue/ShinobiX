import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import {
    TOWER_PARTY_ID,
    TOWER_PARTY_REQUEST_ID,
    activateTowerPartyLaunch,
    loadTowerParty,
    prepareTowerPartyLaunch,
    reopenTowerPartyLaunch,
    towerPartyHumanMembers,
} from '../towers/_party.js';
import { CATACOMBS_MIN_LEVEL, CATACOMBS_PARTY_MAX, CATACOMBS_PARTY_MIN, CATACOMBS_RUNS_PER_DAY } from '../../shared/catacombs.js';
import { CATACOMBS_PARTY_BINDING, catacombsPartyDeps, catacombsPartyError, catacombsPartyView } from './_party.js';
import { catacombsCaller, catacombsCharacter, sameCatacombsClan } from './_http.js';
import { catacombsBossesFor } from './_boss-fight.js';
import { catacombsRunsPerDay } from './_clan-pass.js';
import { CATACOMBS_CLOSED_ERROR, catacombsClosed } from './_switch.js';
import { catacombsRunView, createCatacombsRun, loadCatacombsRun, releaseCatacombsDay, reserveCatacombsDay } from './_run.js';

/**
 * The isolated in-memory QA server (playwright.live.config.ts) may pin every run's seed, so the live
 * spec walks a floor it knows. Anywhere else a run always draws a fresh seed.
 */
const qaCatacombsSeed = (): string | undefined => process.env.NODE_ENV === 'test' && process.env.SHINOBIX_QA_MEMORY_KV === '1'
    ? process.env.SHINOBIX_QA_CATACOMBS_SEED || undefined : undefined;

const deps = catacombsPartyDeps();

/**
 * The host starts the run. Every member must be ready, level 50 or more, in
 * the host's clan, and have a run left today; the run counts against each member's day. A retry
 * with the same request id returns the run already started.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['POST']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'catacombs-start', 20, 60_000, slug)) return;
        const partyId = String(input.partyId ?? '');
        const requestId = String(input.requestId ?? '');
        const expectedVersion = Number(input.expectedVersion);
        if (!TOWER_PARTY_ID.test(partyId)) return res.status(400).json({ error: 'Invalid party.', errorCode: 'invalid-party' });
        if (!TOWER_PARTY_REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'A valid request ID is required.', errorCode: 'invalid-request-id' });
        if (!Number.isSafeInteger(expectedVersion)) return res.status(400).json({ error: 'A valid expectedVersion is required.', errorCode: 'invalid-version' });

        const party = await loadTowerParty(partyId, deps);
        if (!party) return res.status(404).json({ error: 'That party no longer exists.', errorCode: 'party-not-found' });
        if (party.hostSlug !== slug) return res.status(403).json({ error: 'Only the party host can start the run.', errorCode: 'host-required' });

        const replay = party.launch?.requestId === requestId && (party.status === 'launching' || party.status === 'active');
        const members = towerPartyHumanMembers(party);
        if (!replay) {
            // The owner's switch. A retry of a start that already went through is still answered with its run.
            if (await catacombsClosed()) return res.status(503).json({ ...CATACOMBS_CLOSED_ERROR, party: catacombsPartyView(party) });
            if (members.length < CATACOMBS_PARTY_MIN || members.length > CATACOMBS_PARTY_MAX) {
                return res.status(409).json({ error: 'A Catacombs party needs two or three members.', errorCode: 'invalid-size', party: catacombsPartyView(party) });
            }
            // The level gate, for every member, read from each save now.
            const characters = await Promise.all(members.map((member) => catacombsCharacter(member.slug)));
            const tooLow = members.filter((_, index) => !characters[index]?.eligible).map((member) => member.displayName);
            if (tooLow.length) {
                return res.status(403).json({
                    error: `${tooLow.join(', ')} must reach level ${CATACOMBS_MIN_LEVEL} to enter the Catacombs.`,
                    errorCode: 'level-gate', members: tooLow, requiredLevel: CATACOMBS_MIN_LEVEL,
                });
            }
            // A member in hospital fights nowhere, the Catacombs included.
            const admitted = members.filter((_, index) => characters[index]?.hospitalized).map((member) => member.displayName);
            if (admitted.length) {
                return res.status(409).json({ error: `${admitted.join(', ')} must leave the hospital before entering the Catacombs.`, errorCode: 'hospitalized', members: admitted });
            }
            // One clan: every member must be in the leader's clan now.
            const clan = characters[members.findIndex((member) => member.slug === slug)]?.clan ?? '';
            const outside = members.filter((_, index) => !sameCatacombsClan(clan, characters[index]?.clan ?? '')).map((member) => member.displayName);
            if (outside.length) {
                return res.status(403).json({
                    error: clan ? `${outside.join(', ')} must be in ${clan} to enter with this party.` : 'Join a clan to enter the Catacombs.',
                    errorCode: 'clan-gate', members: outside,
                });
            }
        }

        const prepared = await prepareTowerPartyLaunch({
            partyId, hostSlug: slug, requestId, expectedVersion, binding: CATACOMBS_PARTY_BINDING, enforceStartCap: false,
        }, deps);
        if (!prepared.ok) {
            return res.status(prepared.status).json({
                error: catacombsPartyError(prepared.error), errorCode: prepared.code,
                party: prepared.party ? catacombsPartyView(prepared.party) : null,
            });
        }
        const launch = prepared.party.launch!;
        const sealed = towerPartyHumanMembers(prepared.party);

        let run = await loadCatacombsRun(launch.runId);
        let runsPerDay: number = CATACOMBS_RUNS_PER_DAY;
        if (!run) {
            // Each member's model is sealed with the run, so teammates draw them as they are.
            const models = await Promise.all(sealed.map((member) => catacombsCharacter(member.slug)));
            const runMembers = sealed.map((member, index) => ({ slug: member.slug, displayName: member.displayName, ...models[index]?.model }));
            // The 2-a-day limit, for every member. A member out of runs gives
            // back the runs already counted and reopens the ready room.
            const counted: string[] = [];
            const spent: string[] = [];
            const startedAt = Date.now();
            // The leader's clan is sealed with the run. It is read from the saves just loaded, so a
            // retried start that skipped the gates above still records it.
            const clan = models[sealed.findIndex((member) => member.slug === slug)]?.clan ?? '';
            // 2 a day, or 3 while the clan holds the pass a won Clear the Catacombs objective gives.
            runsPerDay = await catacombsRunsPerDay(clan, startedAt);
            try {
                for (const member of runMembers) {
                    if (await reserveCatacombsDay(member.slug, launch.runId, {}, runsPerDay)) counted.push(member.slug);
                    else spent.push(member.displayName);
                }
                if (!spent.length) {
                    run = await createCatacombsRun({ runId: launch.runId, partyId, members: runMembers, seed: qaCatacombsSeed(), bosses: catacombsBossesFor, clan, pass: runsPerDay > CATACOMBS_RUNS_PER_DAY });
                }
            } catch (error) {
                // The run row is what makes the run exist. Without it nothing was started.
                if (!(await loadCatacombsRun(launch.runId).catch(() => null))) {
                    await Promise.all(counted.map((name) => releaseCatacombsDay(name, launch.runId, startedAt).catch(() => undefined)));
                    await reopenTowerPartyLaunch(partyId, requestId, deps).catch(() => undefined);
                }
                throw error;
            }
            if (!run) {
                await Promise.all(counted.map((name) => releaseCatacombsDay(name, launch.runId, startedAt)));
                await reopenTowerPartyLaunch(partyId, requestId, deps);
                return res.status(429).json({
                    error: `${spent.join(', ')} ${spent.length === 1 ? 'has' : 'have'} no Catacombs runs left today (${runsPerDay} a day).`,
                    errorCode: 'daily-cap', members: spent, runsPerDay,
                });
            }
        }
        await activateTowerPartyLaunch(partyId, requestId, run.id, deps);
        kickCatacombsPlayers(run.members.map((member) => member.slug).filter((name) => name !== slug), { reason: 'started', partyId, runId: run.id });
        return res.status(200).json({ ok: true, run: await catacombsRunView(run, slug) });
    } catch (error) {
        console.error('[catacombs/start]', error);
        return res.status(500).json({ error: 'The Catacombs run could not be started.' });
    }
}
