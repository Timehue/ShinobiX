import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { LockContendedError } from '../_lock.js';
import { isPlayerSaveVersionConflict } from '../save/_projected-write.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { coastFactionView, pledgeCoastFaction } from './_faction.js';
import { coastJobDay } from '../../shared/coast-faction-jobs.js';
import { claimCoastJob, readCoastJobs, takeCoastJob } from './_faction-jobs.js';
import { buyCoastBrokerGood, listCoastBrokers } from './_broker-shop.js';
import { readCoastBanner, setCoastBanner } from './_banner.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { blowCoastWhistle, coastWhistleView } from './_whistle.js';
import { claimWarlordRegalia, coastWarlordView } from './_warlord.js';
import { claimCoastBracketPick, coastBracketPrizeView, useCoastBracketRestock } from './_bracket-prize.js';
import { cleanCoastPledge } from '../../shared/coast-factions.js';

/*
 * POST /api/coast/faction  { playerName, action, ... }
 *
 *   state                 -> { ok, view, banner }  standing, ranks and invitations for all five, the pledge, the clan banner
 *   banner  { faction|null } -> { ok, changed, banner }  founder or leader sets the clan's coast banner
 *   pledge  { faction }   -> { ok, changed, view, character, _saveVersion }
 *   jobs                  -> { ok, jobs }  today's faction job board and what the player took
 *   take-job  { job, day? }  -> { ok, jobs }
 *   claim-job { job, day? }  -> { ok, paid, jobs, character, _saveVersion }
 *   brokers               -> { ok, brokers }  this week's goods at all five brokers
 *   buy { good, requestId } -> { ok, bought, remaining, tideCoins, character, _saveVersion, brokers }
 *   check-buy, check-bracket-pick { good, requestId } -> a matching receipt only, with no new charge or grant
 *   whistle               -> { ok, whistle }  the coast hunting table, whistles held and the marked trail
 *   blow-whistle { region, requestId } -> { ok, whistle, character, _saveVersion }  the Wild Ascendants' Tracked Whistle (api/coast/_whistle.ts)
 *   bracket-pick { good, requestId } -> { ok, itemId, count, character, _saveVersion, brokers }  a free coast bracket pick (api/coast/_bracket-prize.ts)
 *   bracket-restock       -> { ok, brokers }  the champion faction's free broker restock
 *   warlord               -> { ok, warlord }  the five territory stamps and the Conqueror's Seals (api/coast/_warlord.ts)
 *
 * The brokers reply carries `bracket`: picks left and the faction's open restock.
 *
 * Standing and the pledge are written by the server only
 * (docs/coast-of-exiles-plan.md, sections 5.2 and 5.3).
 */
async function bracketView(slug: string) {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    return coastBracketPrizeView(slug, cleanCoastPledge(save?.character?.coastPledge)?.faction ?? null);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const { slug, input } = caller;
        const action = String(input.action ?? 'state');
        const reading = action === 'state' || action === 'jobs' || action === 'brokers' || action === 'whistle' || action === 'warlord';
        if (!enforceRateLimit(req, res, `coast-faction-${reading ? 'read' : 'act'}`, reading ? 90 : 20, 60_000, slug)) return;

        if (action === 'state') {
            const save = await kv.get<Record<string, unknown>>(`save:${slug}`);
            if (!save) return res.status(404).json({ error: 'Your save could not be read.', errorCode: 'save-missing' });
            return res.status(200).json({ ok: true, view: coastFactionView(save), banner: await readCoastBanner(slug) });
        }
        if (action === 'banner') {
            const result = await setCoastBanner({ playerName: slug, faction: input.faction ?? null });
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, changed: result.changed, banner: result.banner });
        }
        if (action === 'pledge') {
            const result = await pledgeCoastFaction(slug, input.faction);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, changed: result.changed, view: result.view,
                character: result.character, _saveVersion: result._saveVersion });
        }
        if (action === 'jobs') return res.status(200).json({ ok: true, jobs: await readCoastJobs(slug) });
        const now = Date.now();
        if ((action === 'take-job' || action === 'claim-job') && input.day !== undefined && input.day !== coastJobDay(now)) {
            return res.status(409).json({ error: 'The job board changed. Check today’s jobs.', errorCode: 'board-changed',
                jobs: await readCoastJobs(slug, now) });
        }
        if (action === 'take-job') {
            const result = await takeCoastJob(slug, input.job, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, jobs: result.view });
        }
        if (action === 'claim-job') {
            const result = await claimCoastJob(slug, input.job, now);
            if (!result.ok && result.code === 'claimed') {
                // The first reply might have been lost after the hand-in.
                const save = await kv.get<{ character?: unknown; _saveVersion?: number }>(`save:${slug}`);
                return res.status(result.status).json({ error: result.error, errorCode: result.code, jobs: await readCoastJobs(slug, now),
                    character: save?.character, _saveVersion: save?._saveVersion });
            }
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, paid: result.paid, jobs: result.view,
                character: result.character, _saveVersion: result._saveVersion });
        }
        if (action === 'brokers') {
            const brokers = await listCoastBrokers(slug);
            if (!brokers) return res.status(404).json({ error: 'Your save could not be read.', errorCode: 'save-missing' });
            return res.status(200).json({ ok: true, brokers, bracket: await bracketView(slug) });
        }
        if (action === 'buy' || action === 'check-buy') {
            const requestId = String(input.requestId ?? '');
            if (!/^[A-Za-z0-9_-]{8,96}$/.test(requestId)) return res.status(400).json({ error: 'That purchase could not be read. Try again.', errorCode: 'invalid-request' });
            const result = await buyCoastBrokerGood({ slug, goodId: input.good, requestId, checkOnly: action === 'check-buy' });
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.errorCode });
            return res.status(200).json({ ok: true, requestId, order: 'buy', goodId: result.good.id,
                ...(result.drawn ? { drawn: { ...result.drawn, name: ITEM_CATALOG[result.drawn.itemId]?.name ?? result.drawn.itemId } } : {}), bought: result.bought, remaining: result.remaining, tideCoins: result.tideCoins, replayed: result.replayed,
                character: result.character, _saveVersion: result._saveVersion, brokers: await listCoastBrokers(slug) });
        }
        if (action === 'warlord') return res.status(200).json({ ok: true, warlord: await coastWarlordView(slug) });
        if (action === 'claim-regalia') {
            const claimed = await claimWarlordRegalia(slug, String(input.regalia ?? ''));
            if (!claimed.ok) return res.status(claimed.status).json({ ok: false, code: claimed.code, error: claimed.error });
            return res.status(200).json({ ok: true, regalia: claimed.regalia, character: claimed.character, _saveVersion: claimed._saveVersion, warlord: await coastWarlordView(slug) });
        }
        if (action === 'whistle') return res.status(200).json({ ok: true, whistle: await coastWhistleView(slug) });
        if (action === 'blow-whistle') {
            const result = await blowCoastWhistle({ slug, region: input.region, order: input.requestId });
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, replayed: result.replayed, whistle: await coastWhistleView(slug),
                ...(result.character ? { character: result.character, _saveVersion: result._saveVersion } : {}) });
        }
        if (action === 'bracket-pick' || action === 'check-bracket-pick') {
            const requestId = String(input.requestId ?? '');
            if (!/^[A-Za-z0-9_-]{8,96}$/.test(requestId)) return res.status(400).json({ error: 'Missing request id.', errorCode: 'invalid-request' });
            const result = await claimCoastBracketPick({ slug, goodId: input.good, requestId, checkOnly: action === 'check-bracket-pick' });
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, requestId, order: 'bracket-pick', goodId: input.good,
                replayed: result.replayed, itemId: result.itemId, name: ITEM_CATALOG[result.itemId]?.name ?? result.itemId, count: result.count,
                character: result.character, _saveVersion: result._saveVersion, brokers: await listCoastBrokers(slug), bracket: await bracketView(slug) });
        }
        if (action === 'bracket-restock') {
            const result = await useCoastBracketRestock(slug);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
            return res.status(200).json({ ok: true, brokers: await listCoastBrokers(slug), bracket: await bracketView(slug) });
        }
        return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
    } catch (error) {
        // Two requests for the same player or the same shared row: nothing was
        // written, and the same request succeeds on a retry.
        if (error instanceof LockContendedError || isPlayerSaveVersionConflict(error)) {
            return res.status(503).json({ error: 'The faction hall is busy. Please retry.', errorCode: 'busy', retryable: true });
        }
        console.error('[coast/faction]', error instanceof Error ? error.message : String(error));
        return res.status(500).json({ error: 'The faction record could not be read.', errorCode: 'server-error' });
    }
}
