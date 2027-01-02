import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { randomInt } from 'node:crypto';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { catacombsCaller, catacombsCharacter } from '../catacombs/_http.js';
import { cleanCoastPledge } from '../../shared/coast-factions.js';
import {
    TOWER_PARTY_ID,
    TOWER_PARTY_REQUEST_ID,
    activateTowerPartyLaunch,
    loadTowerParty,
    prepareTowerPartyLaunch,
    reopenTowerPartyLaunch,
    towerPartyHumanMembers,
} from '../towers/_party.js';
import {
    COAST_EXP_PARTY_BINDING,
    COAST_EXP_PARTY_MIN,
    coastExpLaunchIdForRun,
    coastExpPartyDeps,
    coastExpPartyError,
    coastExpPartyView,
    coastExpRunIdForLaunch,
    loadCoastRally,
    readCoastQuestGate,
} from './_expedition-party.js';
import { coastRunBrief } from '../../shared/coast-run-brief.js';
import { COAST_REGION_LEVELS } from '../../shared/world-maps.js';
import {
    COAST_BOONS,
    COAST_EXPEDITION_PARTY_MAX,
    COAST_EXPEDITION_REQUEST_ID,
    COAST_EXPEDITION_RUNS_PER_DAY,
    COAST_EXPEDITIONS,
    COAST_FREIGHT_COST,
    COAST_FREIGHT_LOAD_STAGES,
    COAST_FREIGHT_PAYOUT,
    COAST_FREIGHT_SEIZE_ONE_IN,
    COAST_INFAMY,
    COAST_SHOP,
    coastBankPayout,
    coastExpeditionFoes,
    coastExpeditionRanks,
    coastOpeningSpoils,
    coastExpeditionLevel,
    coastInfamyOf,
    coastInfamySpoilsPct,
    type CoastBoonId,
    type CoastExpeditionRoute,
    type CoastFreightWay,
    type CoastShopItemId,
} from '../../shared/coast-expeditions.js';
import {
    activeCoastExpRunId,
    applyCoastExpChoice,
    coastExpeditionDef,
    coastExpRunLive,
    coastExpRunsToday,
    coastNewBlessings,
    createCoastExpRun,
    editCoastExpRun,
    endCoastExpRun,
    finishCoastExpRun,
    loadCoastExpRun,
    newCoastExpRunId,
    releaseCoastExpDay,
    reserveCoastExpDay,
    type CoastExpChoice,
    type CoastExpeditionRun,
    COAST_SEAL_AHEAD,
    loadCoastExpFreight,
    payCoastExpFreight,
    useCoastExpGood,
} from './_expedition.js';
import { COAST_SPECIALTY_GOODS, isCoastKeptGood } from '../../shared/coast-broker-catalog.js';
import { coastExpNextFoe, coastFavourStat, settleCoastExpFight, startCoastExpFight } from './_expedition-fight.js';
import { coastFactionActionCheck } from './_banner.js';
import { adviseCoastParty, coastAdviceView } from './_expedition-advice.js';
import { coastWarlordRunRefusal } from './_warlord.js';
import { COAST_WARLORD_RUNS, isCoastWarlordRun } from '../../shared/coast-warlord-trials.js';

/** An expedition, or a Warlord trial or the Throne, which run on the same engine and pay nothing (api/coast/_warlord.ts). */
const runDef = (id: unknown) => COAST_EXPEDITIONS[String(id ?? '')] ?? COAST_WARLORD_RUNS[String(id ?? '')];

/*
 * POST /api/coast/expedition  { playerName, action, ... }
 *
 *   state                                  -> { ok, expeditions, runsLeft, run }
 *   start    { expedition, infamy[], requestId }      enter alone
 *   start    { expedition, infamy[], requestId, partyId, expectedVersion }   the host enters with their ready room (api/coast/expedition-party.ts)
 *   advise   { runId, decision, prior, option }  suggest one choice or withdraw it
 *   route    { route, requestId }          act I's choice
 *   continue { requestId }                 go on from a checkpoint
 *   reveal   { requestId }                 the shrine shows two more boons
 *   boon     { boon, requestId }           take a shrine boon
 *   favour   { requestId }                 take your school's favour instead
 *   shop     { item, requestId }           buy from the keeper at a checkpoint
 *   bank     { requestId }                 leave at a checkpoint and be paid
 *   forfeit  { requestId }                 give up: nothing is paid
 *   prep     { good }                      use a kept specialty good on this run (any member)
 *   load-freight                           Black Veil: load the run's freight slot (any member, before check 1)
 *   freight  { way, requestId }            at check 1: 'direct' (the 1-in-3 seizure roll) or 'detour' (escort fight)
 *   fight                                  start the stage's next fight -> { fightId }
 *   settle                                 read that fight back
 *
 * Every payout is the server's: Spoils are counted from fights the server read
 * back, and only a bank pays them (docs/coast-of-exiles-plan.md, section 9).
 */

const partyDeps = coastExpPartyDeps();

const CHOICES = new Set(['route', 'continue', 'reveal', 'boon', 'favour', 'shop', 'bank', 'forfeit', 'freight']);

export type CoastExpeditionView = ReturnType<typeof viewOf>;

function viewOf(run: CoastExpeditionRun, viewer: string, now: number) {
    const def = coastExpeditionDef(run);
    const foe = run.status === 'active' ? coastExpNextFoe(run) : null;
    const banked = coastBankPayout(run.spoils);
    return {
        id: run.id,
        expedition: def.id,
        name: def.name,
        keeper: def.keeper,
        /** A Warlord trial or the Throne: no banking, no freight, and nothing paid but the first clear's title. */
        trial: isCoastWarlordRun(def.id),
        status: run.status,
        end: run.end ?? null,
        stage: run.stage,
        route: run.route ?? null,
        bypass: !!(run.route && def.routes[run.route]?.pouch),
        advice: coastAdviceView(run),
        fightIndex: run.fightIndex,
        level: run.level,
        infamy: run.infamy,
        infamyIds: run.infamyIds,
        spoils: run.spoils,
        spoilsPct: coastInfamySpoilsPct(run.infamy),
        bankWorth: banked,
        startedAt: run.startedAt,
        endsAt: run.endsAt,
        now,
        leader: run.leader,
        members: run.members.map((member) => ({ ...member, hpPct: run.hpPct[member.slug] ?? 100 })),
        boons: run.boons.map((id) => COAST_BOONS.find((boon) => boon.id === id)!).filter(Boolean),
        shrine: run.stage === 'shrine' && run.shrine
            ? { offers: run.shrine.offers.map((id) => COAST_BOONS.find((boon) => boon.id === id)!).filter(Boolean), revealed: !!run.shrine.revealed,
                more: coastNewBlessings(run).length }
            : null,
        shop: COAST_SHOP.map((item) => ({ ...item, left: Math.max(0, item.perRun - (run.shop[item.id] ?? 0)) })),
        routes: run.stage === 'route'
            ? (Object.entries(def.routes) as [CoastExpeditionRoute, typeof def.routes[CoastExpeditionRoute]][]).map(([id, route]) => ({
                id, name: route.name, detail: route.detail, pledge: route.pledge ?? null, fights: route.foes.length,
                bypass: !!route.pouch, spoils: coastOpeningSpoils(route, run.infamy),
            }))
            : null,
        nextFight: foe ? { key: foe.key, name: foe.name, situation: foe.situation, visual: foe.visual,
            ...coastExpeditionRanks(foe.count, run.infamyIds) } : null,
        prep: Object.keys(run.prep ?? {}).map((id) => COAST_SPECIALTY_GOODS.find((good) => good.reward.kind === 'kept' && good.reward.good === id)?.name ?? id),
        // A Cartographer's Seal shows the next act's fights at a checkpoint, before the party chooses to go on.
        ahead: run.prep?.['cartographers-seal'] && COAST_SEAL_AHEAD[run.stage]
            ? coastExpeditionFoes(def, COAST_SEAL_AHEAD[run.stage]!, run.route).map((entry) => ({ name: entry.name, situation: entry.situation, ...coastExpeditionRanks(entry.count, run.infamyIds) }))
            : null,
        // Contraband freight. The seizure chance shown is the real one (plan 7).
        freight: run.freight?.state === 'loaded'
            ? { by: run.members.find((member) => member.slug === run.freight!.by)?.displayName ?? run.freight.by, cost: run.freight.cost, payout: COAST_FREIGHT_PAYOUT,
                seizeOneIn: COAST_FREIGHT_SEIZE_ONE_IN, way: run.freight.way ?? null, result: run.freight.result ?? null, paid: run.freight.paid?.tideCoins ?? null }
            : null,
        freightOffer: !run.freight && run.status === 'active' && !isCoastWarlordRun(def.id) && COAST_FREIGHT_LOAD_STAGES.includes(run.stage)
            ? { cost: COAST_FREIGHT_COST, payout: COAST_FREIGHT_PAYOUT, seizeOneIn: COAST_FREIGHT_SEIZE_ONE_IN } : null,
        fightId: run.fight?.id ?? null,
        beaten: run.beaten.length,
        ...(run.status === 'over' && {
            endedAt: run.endedAt, cleared: run.beaten.includes(def.champion.key),
            routeName: run.route && def.routes[run.route]?.name,
        }),
        paid: run.paid?.[viewer] ?? null,
    };
}

const readQuestGate = (slug: string) => readCoastQuestGate(slug);

/** Why one player may not set out on this expedition now, or null. */
async function entryRefusal(slug: string, def: NonNullable<ReturnType<typeof runDef>>, regionLow: number) {
    const character = await catacombsCharacter(slug);
    if (!character) return { status: 404, error: 'A save could not be read.', errorCode: 'save-missing', name: slug };
    const name = character.displayName;
    if (character.level < regionLow) return { status: 403, error: `${name} must reach level ${regionLow} to enter ${def.name}.`, errorCode: 'level-gate', name };
    const quests = await readQuestGate(slug);
    if (quests.region < def.region) return { status: 403, error: `${name} must open region ${def.region} of the coast first.`, errorCode: 'region-gate', name };
    if (def.requiresQuest && !quests.done(def.requiresQuest.id)) {
        return { status: 403, error: `${def.name} stays shut for ${name} until ${def.requiresQuest.name} is finished.`, errorCode: 'quest-gate', name };
    }
    if (isCoastWarlordRun(def.id)) {
        const shut = await coastWarlordRunRefusal(slug, def.id, character.level);
        if (shut) return { status: 403, error: `${name}: ${shut.error}`, errorCode: shut.code, name };
    }
    if (character.hospitalized) return { status: 409, error: `${name} must leave the hospital before setting out.`, errorCode: 'hospitalized', name };
    if (await activeCoastExpRunId(slug)) return { status: 409, error: `${name} is already on an expedition.`, errorCode: 'already-on-run', name };
    return null;
}

/**
 * The host of a coast ready room starts the run for everyone in it. Every
 * member must be ready and pass the expedition's gates now, and every member's
 * day counts it. A retry with the same request id returns the run already started.
 */
async function startPartyRun(res: ApiResponse, slug: string, input: Record<string, unknown>, now: number) {
    const partyId = String(input.partyId ?? '');
    const requestId = String(input.requestId ?? '');
    const expectedVersion = Number(input.expectedVersion);
    if (!TOWER_PARTY_ID.test(partyId)) return res.status(400).json({ error: 'Invalid party.', errorCode: 'invalid-party' });
    if (!TOWER_PARTY_REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'That request could not be read. Try again.', errorCode: 'invalid-request-id' });
    if (!Number.isSafeInteger(expectedVersion)) return res.status(400).json({ error: 'The ready room changed. Open it again and retry.', errorCode: 'invalid-version' });
    const def = runDef(input.expedition);
    if (!def) return res.status(400).json({ error: 'That expedition is not known.', errorCode: 'invalid-expedition' });
    const infamy = coastInfamyOf(Array.isArray(input.infamy) ? input.infamy : []);
    if (!infamy) return res.status(400).json({ error: 'That Infamy is not allowed.', errorCode: 'invalid-infamy' });
    const [regionLow] = COAST_REGION_LEVELS[def.region - 1] ?? [100];
    // A trial pays nothing, so it is not one of the day's expeditions.
    const counts = !isCoastWarlordRun(def.id);

    const party = await loadTowerParty(partyId, partyDeps);
    if (!party) return res.status(404).json({ error: 'That party no longer exists.', errorCode: 'party-not-found' });
    if (party.hostSlug !== slug) return res.status(403).json({ error: 'Only the party host can set out.', errorCode: 'host-required' });
    const replay = party.launch?.requestId === requestId && (party.status === 'launching' || party.status === 'active');
    if (!replay) {
        const members = towerPartyHumanMembers(party);
        if (members.length < COAST_EXP_PARTY_MIN || members.length > COAST_EXPEDITION_PARTY_MAX) {
            return res.status(409).json({ error: 'An expedition party needs two or three members.', errorCode: 'invalid-size' });
        }
        for (const member of members) {
            const refused = await entryRefusal(member.slug, def, regionLow);
            if (refused) return res.status(refused.status).json({ error: refused.error, errorCode: refused.errorCode, members: [refused.name] });
        }
    }
    const prepared = await prepareTowerPartyLaunch({
        partyId, hostSlug: slug, requestId, expectedVersion, binding: COAST_EXP_PARTY_BINDING, enforceStartCap: false,
    }, partyDeps);
    if (!prepared.ok) {
        const rally = await loadCoastRally(partyId);
        return res.status(prepared.status).json({
            error: coastExpPartyError(prepared.error), errorCode: prepared.code,
            party: prepared.party && prepared.party.status !== 'closed' ? coastExpPartyView(prepared.party, rally) : null,
        });
    }
    const launch = prepared.party.launch!;
    const runId = coastExpRunIdForLaunch(launch.runId);
    const sealed = towerPartyHumanMembers(prepared.party);
    let run = await loadCoastExpRun(runId);
    if (!run) {
        const characters = await Promise.all(sealed.map((member) => catacombsCharacter(member.slug)));
        // Every member's day counts the run. A member out of runs gives back the ones already counted and reopens the room.
        const counted: string[] = [];
        const spent: string[] = [];
        try {
            for (const [index, member] of sealed.entries()) {
                if (!counts) continue;
                if (await reserveCoastExpDay(member.slug, runId)) counted.push(member.slug);
                else spent.push(characters[index]?.displayName ?? member.displayName);
            }
            if (!spent.length) {
                run = await createCoastExpRun({
                    runId, def, leader: slug, partyId,
                    members: sealed.map((member, index) => ({ slug: member.slug, displayName: characters[index]?.displayName ?? member.displayName })),
                    infamy: infamy.infamy, infamyIds: infamy.ids,
                    level: coastExpeditionLevel(characters.map((character) => character?.level ?? regionLow), regionLow),
                });
            }
        } catch (error) {
            if (!(await loadCoastExpRun(runId).catch(() => null))) {
                await Promise.all(counted.map((name) => releaseCoastExpDay(name, runId, now).catch(() => undefined)));
                await reopenTowerPartyLaunch(partyId, requestId, partyDeps).catch(() => undefined);
            }
            throw error;
        }
        if (!run) {
            await Promise.all(counted.map((name) => releaseCoastExpDay(name, runId, now)));
            await reopenTowerPartyLaunch(partyId, requestId, partyDeps);
            return res.status(429).json({
                error: `${spent.join(', ')} ${spent.length === 1 ? 'has' : 'have'} been on an expedition today already (${COAST_EXPEDITION_RUNS_PER_DAY} a day).`,
                errorCode: 'daily-cap', members: spent,
            });
        }
    }
    await activateTowerPartyLaunch(partyId, requestId, coastExpLaunchIdForRun(run.id), partyDeps);
    return res.status(200).json({ ok: true, run: viewOf(run, slug, Date.now()) });
}

/** A run past its time ends as it stands. Anything not banked is lost. */
async function closeIfLapsed(run: CoastExpeditionRun, now: number): Promise<CoastExpeditionRun> {
    if (run.status !== 'active' || now < run.endsAt) return run;
    if (run.fight) {
        const settled = await settleCoastExpFight(run);
        run = settled.run;
    }
    if (run.status === 'active') {
        run = (await editCoastExpRun(run.id, (current) => {
            if (current.status !== 'active') return { run: null, value: current };
            const ended = endCoastExpRun(current, 'expired', now);
            return { run: ended, value: ended };
        })) ?? run;
    }
    return run;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const { slug, input } = caller;
        const action = String(input.action ?? 'state');
        if (!enforceRateLimit(req, res, `coast-exp-${action === 'state' || action === 'settle' ? 'read' : 'act'}`, action === 'state' || action === 'settle' ? 90 : 30, 60_000, slug)) return;
        const now = Date.now();

        let runId = await activeCoastExpRunId(slug);
        let run = runId ? await loadCoastExpRun(runId) : null;
        if (run) {
            run = await closeIfLapsed(run, now);
            if (run.status === 'over') run = await finishCoastExpRun(run);
        }
        const live = run && run.status === 'active' ? run : null;

        if (action === 'state') {
            // A run that ended is shown once more, with what it paid; the pointer is gone after this.
            const runsLeft = Math.max(0, COAST_EXPEDITION_RUNS_PER_DAY - await coastExpRunsToday(slug));
            const lastId = typeof input.runId === 'string' ? input.runId : '';
            const last = !run && lastId ? await loadCoastExpRun(lastId) : null;
            const shown = run ?? (last && last.members.some((member) => member.slug === slug) ? last : null);
            return res.status(200).json({
                ok: true, runsLeft, runsPerDay: COAST_EXPEDITION_RUNS_PER_DAY,
                expeditions: [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)].map(coastRunBrief),
                infamy: COAST_INFAMY,
                run: shown ? viewOf(shown, slug, now) : null,
            });
        }

        if (action === 'start' && input.partyId !== undefined) {
            if (live) return res.status(200).json({ ok: true, run: viewOf(live, slug, now) });
            return await startPartyRun(res, slug, input, now);
        }
        if (action === 'start') {
            const requestId = String(input.requestId ?? '');
            if (!COAST_EXPEDITION_REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'That request could not be read. Try again.', errorCode: 'invalid-request-id' });
            if (live) return res.status(200).json({ ok: true, run: viewOf(live, slug, now) });
            const def = runDef(input.expedition);
            if (!def) return res.status(400).json({ error: 'That expedition is not known.', errorCode: 'invalid-expedition' });
            const infamy = coastInfamyOf(Array.isArray(input.infamy) ? input.infamy : []);
            if (!infamy) return res.status(400).json({ error: 'That Infamy is not allowed.', errorCode: 'invalid-infamy' });
            const character = await catacombsCharacter(slug);
            if (!character) return res.status(404).json({ error: 'Your save could not be read.', errorCode: 'save-missing' });
            const [regionLow] = COAST_REGION_LEVELS[def.region - 1] ?? [100];
            if (character.level < regionLow) return res.status(403).json({ error: `Reach level ${regionLow} to enter ${def.name}.`, errorCode: 'level-gate', requiredLevel: regionLow });
            const quests = await readQuestGate(slug);
            if (quests.region < def.region) return res.status(403).json({ error: `Open region ${def.region} of the coast first.`, errorCode: 'region-gate' });
            if (def.requiresQuest && !quests.done(def.requiresQuest.id)) {
                return res.status(403).json({ error: `${def.name} stays shut until you finish ${def.requiresQuest.name}.`, errorCode: 'quest-gate' });
            }
            if (isCoastWarlordRun(def.id)) {
                const shut = await coastWarlordRunRefusal(slug, def.id, character.level);
                if (shut) return res.status(403).json({ error: shut.error, errorCode: shut.code });
            }
            if (character.hospitalized) return res.status(409).json({ error: 'Leave the hospital before setting out.', errorCode: 'hospitalized' });
            const id = newCoastExpRunId();
            // A trial pays nothing, so it is not one of the day's expeditions.
            const counted = !isCoastWarlordRun(def.id);
            if (counted && !(await reserveCoastExpDay(slug, id))) {
                return res.status(429).json({ error: `You have already been on an expedition today (${COAST_EXPEDITION_RUNS_PER_DAY} a day).`, errorCode: 'daily-cap' });
            }
            let created;
            try {
                created = await createCoastExpRun({
                    runId: id, def, leader: slug, members: [{ slug, displayName: character.displayName }],
                    infamy: infamy.infamy, infamyIds: infamy.ids, level: coastExpeditionLevel([character.level], regionLow),
                });
            } catch (error) {
                // The run never started, so it is not one of the day's expeditions.
                if (counted) await releaseCoastExpDay(slug, id, now).catch(() => undefined);
                throw error;
            }
            return res.status(200).json({ ok: true, run: viewOf(created, slug, now) });
        }

        if (!live) return res.status(409).json({ error: 'You are not on an expedition.', errorCode: 'no-run', ...(run ? { run: viewOf(run, slug, now) } : {}) });
        runId = live.id;
        // A choice from an old tab belongs only to the expedition it showed.
        // Existing clients can still omit these fields.
        if (action !== 'advise' && input.runId != null && input.runId !== runId) {
            return res.status(409).json({ error: 'That expedition has ended. Reopen the current run.', errorCode: 'stale-run' });
        }
        if (action === 'settle' && input.fightId != null && live.fight && live.fight.id !== input.fightId) {
            return res.status(409).json({ error: 'That battle has ended. Reopen the current fight.', errorCode: 'stale-fight' });
        }

        if (action === 'advise') {
            const result = await editCoastExpRun<ReturnType<typeof adviseCoastParty>>(runId, (current) => {
                const advice = adviseCoastParty(current, slug, {
                    runId: input.runId, decision: input.decision, prior: input.prior, option: input.option,
                }, Date.now());
                return { run: advice.ok && advice.changed ? advice.run : null, value: advice };
            });
            if (!result) return res.status(409).json({ error: 'That expedition is over.', errorCode: 'run-over' });
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, run: viewOf(result.run, slug, Date.now()) });
        }

        if (action === 'fight') {
            const started = await startCoastExpFight(live, slug);
            if (!started.ok) return res.status(started.status).json({ error: started.error, errorCode: started.code });
            const fresh = await loadCoastExpRun(runId);
            return res.status(200).json({ ok: true, fightId: started.id, foe: started.foe, run: viewOf(fresh ?? live, slug, Date.now()) });
        }
        if (action === 'prep') {
            const good = String(input.good ?? '');
            if (!isCoastKeptGood(good)) return res.status(400).json({ error: 'That cannot be used on an expedition.', errorCode: 'invalid-good' });
            const used = await useCoastExpGood(runId, slug, good);
            if (!used.ok) return res.status(used.status).json({ error: used.error, errorCode: used.code });
            return res.status(200).json({ ok: true, used: used.used, run: viewOf(used.run, slug, Date.now()) });
        }
        if (action === 'load-freight') {
            // Contraband freight is the Black Veil's faction action: the pledge, the banner and a Dojo.
            const allowed = await coastFactionActionCheck(slug, 'veil');
            if (!allowed.ok) return res.status(allowed.status).json({ error: allowed.error, errorCode: allowed.code });
            const loaded = await loadCoastExpFreight(runId, slug);
            if (!loaded.ok) return res.status(loaded.status).json({ error: loaded.error, errorCode: loaded.code });
            return res.status(200).json({ ok: true, loaded: loaded.loaded, tideCoins: loaded.tideCoins, run: viewOf(loaded.run, slug, Date.now()) });
        }
        if (action === 'settle') {
            const settled = await settleCoastExpFight(live);
            const delivered = await payCoastExpFreight(settled.run);
            const after = delivered.status === 'over' ? await finishCoastExpRun(delivered) : delivered;
            return res.status(200).json({ ok: true, outcome: settled.outcome, run: viewOf(after, slug, Date.now()) });
        }
        if (!CHOICES.has(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
        if (live.leader !== slug) return res.status(403).json({ error: 'Only the leader decides where the party goes.', errorCode: 'leader-required' });
        const requestId = String(input.requestId ?? '');
        if (!COAST_EXPEDITION_REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'That request could not be read. Try again.', errorCode: 'invalid-request-id' });

        let choice: CoastExpChoice;
        if (action === 'route') {
            const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
            const route = String(input.route ?? '') as CoastExpeditionRoute;
            const pledge = cleanCoastPledge(save?.character?.coastPledge)?.faction ?? null;
            // A faction's route is its faction action (plan 7): the pledge, the clan's banner and a Dojo.
            // Without the pledge the choice below refuses it as before; with it, the banner and hall are checked here.
            const faction = runDef(live.expedition)?.routes[route]?.pledge;
            if (faction && pledge === faction) {
                const allowed = await coastFactionActionCheck(slug, faction);
                if (!allowed.ok) return res.status(allowed.status).json({ error: allowed.error, errorCode: allowed.code });
            }
            choice = { kind: 'route', route, pledge };
        } else if (action === 'boon') choice = { kind: 'boon', boon: String(input.boon ?? '') as CoastBoonId };
        else if (action === 'favour') {
            const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
            choice = { kind: 'favour', slug, offense: coastFavourStat(save?.character?.specialty) };
        } else if (action === 'shop') choice = { kind: 'shop', item: String(input.item ?? '') as CoastShopItemId };
        // The seizure roll is the server's, made fresh for every new request; a replayed request id never reads it.
        else if (action === 'freight') choice = { kind: 'freight', way: String(input.way ?? '') as CoastFreightWay, seized: randomInt(COAST_FREIGHT_SEIZE_ONE_IN) === 0 };
        else choice = { kind: action as 'continue' | 'reveal' | 'bank' | 'forfeit' };

        const result = await editCoastExpRun<ReturnType<typeof applyCoastExpChoice>>(runId, (current) => {
            const applied = applyCoastExpChoice(current, choice, requestId, Date.now());
            if (!applied.ok) return { run: null, value: applied };
            return { run: applied.changed ? applied.run : null, value: applied };
        });
        if (!result) return res.status(409).json({ error: 'That expedition is over.', errorCode: 'run-over' });
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        const delivered = await payCoastExpFreight(result.run);
        const after = delivered.status === 'over' ? await finishCoastExpRun(delivered) : delivered;
        return res.status(200).json({ ok: true, run: viewOf(after, slug, Date.now()), ...(coastExpRunLive(after, Date.now()) ? {} : { over: true }) });
    } catch (error) {
        console.error('[coast/expedition]', error);
        return res.status(500).json({ error: 'The expedition could not be updated.' });
    }
}
