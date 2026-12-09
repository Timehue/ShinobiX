import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { LockContendedError } from '../_lock.js';
import { SaveDebitRefusal } from '../_save-debit-saga.js';
import { clanObjectiveView, donateToClanObjective, pickClanObjective } from './_objective-store.js';
import { finaleView, setFinaleReady, settleClanObjectiveFinale, startClanObjectiveFinale } from './_objective-finale.js';
import { recordAudit } from '../_audit.js';
import { CLAN_OBJECTIVES, type ClanObjectiveView } from '../../shared/clan-objectives.js';

async function withFinale(view: ClanObjectiveView, name: string): Promise<ClanObjectiveView> {
    return { ...view, finale: view.run ? await finaleView(view.clan, view.run, name) : null };
}

/**
 * Every admin POST here acts as a player, so each one leaves an audit row
 * (api/_audit.ts). The donation request id and objective are kept; free text
 * (a blade name) is clamped by recordAudit. Never throws.
 */
async function auditAdminAction(identity: { admin?: boolean }, player: string, input: Record<string, unknown>, after?: Record<string, unknown>): Promise<void> {
    if (!identity.admin) return;
    const pick = (key: string) => (input[key] === undefined ? {} : { [key]: typeof input[key] === 'string' ? String(input[key]).slice(0, 80) : input[key] });
    await recordAudit({
        domain: 'admin', actor: 'admin', action: `clan-objective.${String(input.action ?? 'unknown').slice(0, 40)}`,
        entityType: 'player', entityId: player,
        meta: { ...pick('objectiveId'), ...pick('itemId'), ...pick('count'), ...pick('requestId'), ...pick('runId'), ...pick('bladeName'), ...pick('bladeArt'), ...pick('bladeSlot') },
        ...(after ? { after } : {}),
    });
}

type ClanObjectiveEvent ={ kind: 'finale-won' | 'finale-lost' | 'scroll-granted' | 'blade-passed' | 'beast-host'; text: string };

/** One plain sentence for the player about what the settled finale did. Never throws. */
async function finaleObjectiveEvent(player: string, settled: { won: boolean; objectiveId: keyof typeof CLAN_OBJECTIVES }, now = Date.now()): Promise<ClanObjectiveEvent> {
    const def = CLAN_OBJECTIVES[settled.objectiveId];
    if (!settled.won) return { kind: 'finale-lost', text: `Your clan lost the ${def.name} finale, and the bars stay full for another try.` };
    if (def.payoff.kind === 'clan-jutsu') {
        return { kind: 'scroll-granted', text: 'Your clan recovered the Forbidden Scroll, so wear it in your Scroll slot for 5 casts in party fights.' };
    }
    if (def.payoff.kind === 'clan-spirits') {
        return { kind: 'scroll-granted', text: 'Your clan won the Summoning Contract, so wear it in your Scroll slot for 5 spirit calls in party fights.' };
    }
    const won: ClanObjectiveEvent = { kind: 'finale-won', text: `Your clan won the ${def.name} finale.` };
    try {
        const { membership, rosterDisplayNames } = await import('./_objective-store.js');
        const { record } = await membership(player);
        const display = (slug: string) => rosterDisplayNames(record)[slug] ?? slug;
        if (def.payoff.kind === 'beast-seal') {
            const { beastHostSlug } = await import('../../shared/beast-seal.js');
            const host = beastHostSlug(record.beastSeal, now);
            return host ? { kind: 'beast-host', text: `Your clan sealed the beast, and ${display(host)} is this week's Beast Host.` } : won;
        }
        // A blade handed over by this settle (or a moment before, on a retry): the first, or a Sovereign clan's second.
        for (const [field, label] of [['clanBlade', 'The clan blade'], ['clanBlade2', "The clan's second blade"]] as const) {
            const blade = record[field] as { holder?: { slug?: string; from?: number; until?: number } | null } | undefined;
            const holder = blade?.holder;
            if (holder?.slug && Number(holder.until) > now && Number(holder.from) >= now - 5 * 60_000) {
                return { kind: 'blade-passed', text: `${label} passed to ${display(holder.slug)}, who wields it for the next 7 days.` };
            }
        }
    } catch {
        // The event is a courtesy line; the settle already succeeded.
    }
    return won;
}

/*
 * /api/clan/objective — the clan's objective board (docs/clan-objectives-plan.md).
 *
 *   GET                                   → { view }   the live run, its bars and contributors, or the board
 *   POST { action:'pick', objectiveId }   → { view }   leadership picks or switches (switching clears the bars)
 *   POST { action:'donate', itemId, count, requestId } → { view, character, _saveVersion }
 *   GET  ?scroll=1                        → { scroll }  the clan scrolls' grant ends + which one is worn
 *   POST { action:'scroll-equip', scrollId? } | { action:'scroll-unequip' } → { scroll, character, _saveVersion }
 *        (no scrollId = the Forbidden Scroll; 'clan-summoning-contract' = the Summoning Contract)
 *
 * Bar points never come from the client: activities credit them where they
 * settle (api/clan/_objective-credit.ts). Donations are the one action taken
 * here, and they consume the items through the save-debit saga.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    res.setHeader('Cache-Control', 'private, no-store');
    try {
        const input = (req.method === 'GET' ? req.query : typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>;
        const name = identity.admin ? safeName(String(input.playerName ?? '')) : identity.name;
        if (!name) return res.status(400).json({ error: 'Choose a current clan member.' });
        if (req.method === 'GET' && input.scroll) {
            const { clanScrollStatus } = await import('./_clan-jutsu.js');
            return res.status(200).json({ scroll: await clanScrollStatus(name) });
        }
        if (req.method === 'GET') return res.status(200).json({ view: await withFinale(await clanObjectiveView(name), name) });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-objective', 30, 60_000, name))) return;
        if (input.action === 'scroll-equip' || input.action === 'scroll-unequip') {
            if (identity.admin) return res.status(403).json({ error: 'Only the player can wear their scroll.' });
            const { setClanScrollEquipped } = await import('./_clan-jutsu.js');
            // `scrollId` picks the Summoning Contract; without it the Forbidden Scroll, as before.
            const equip = input.action === 'scroll-equip' ? (typeof input.scrollId === 'string' ? input.scrollId.slice(0, 64) : true) : false;
            return res.status(200).json(await setClanScrollEquipped(name, equip));
        }
        if (input.action === 'pick') {
            const view = await pickClanObjective(name, input.objectiveId);
            await auditAdminAction(identity, name, input);
            return res.status(200).json({ view });
        }
        if (input.action === 'donate') {
            const donated = await donateToClanObjective(name, input);
            await auditAdminAction(identity, name, input);
            return res.status(200).json(donated);
        }
        if (input.action === 'blade-style') {
            const { styleClanBlade } = await import('./_clan-blade.js');
            const { membership } = await import('./_objective-store.js');
            await styleClanBlade((await membership(name)).clan, name, { name: input.bladeName, art: input.bladeArt, slot: input.bladeSlot });
            await auditAdminAction(identity, name, input);
            return res.status(200).json({ view: await withFinale(await clanObjectiveView(name), name) });
        }
        if (input.action === 'finale-ready' || input.action === 'finale-unready') {
            await setFinaleReady(name, input.action === 'finale-ready');
            await auditAdminAction(identity, name, input);
            return res.status(200).json({ view: await withFinale(await clanObjectiveView(name), name) });
        }
        if (input.action === 'finale-start') {
            const loadout = input.hostLoadout && typeof input.hostLoadout === 'object' ? input.hostLoadout as Record<string, unknown> : {};
            const started = await startClanObjectiveFinale(name, loadout);
            await auditAdminAction(identity, name, input, { towerRunId: started.runId, replayed: started.replayed });
            return res.status(200).json(started);
        }
        if (input.action === 'finale-settle') {
            const settled = await settleClanObjectiveFinale(name, String(input.runId ?? ''));
            const caller = settled.payout?.caller;
            await auditAdminAction(identity, name, input);
            return res.status(200).json({
                ...settled,
                payout: settled.payout ? { members: settled.payout.members, mine: caller?.payout ?? null } : null,
                objectiveEvent: await finaleObjectiveEvent(name, settled),
                ...(caller ? { character: caller.character, _saveVersion: caller._saveVersion } : {}),
            });
        }
        return res.status(400).json({ error: 'Unknown objective action.' });
    } catch (error) {
        if (error instanceof SaveDebitRefusal) return res.status(error.status).json({ error: error.message, ...error.details });
        if (error instanceof LockContendedError) return res.status(503).json({ error: 'The clan objective is busy. Retry shortly.' });
        console.error('[clan/objective]', error);
        return res.status(500).json({ error: 'The clan objective could not update. Retry the same action.' });
    }
}
