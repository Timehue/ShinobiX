import { randomInt, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, safeName } from '../_utils.js';
import { SaveDebitRefusal } from '../_save-debit-saga.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { findTowerBattleStartConflict } from '../_tower-battle-guard.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { resolvePveGapClosingJutsu, teachPveGapClosingJutsu } from '../_ai-opponent-loadout.js';
import { pveAiItemCharges } from '../combat-core/ai-items.js';
import { CLAN_OBJECTIVE_FLOOR_BASE, getFloor, TAILED_BEAST_FLOOR_BASE } from '../towers/_floor-catalog.js';
import { initializeTowerTactics } from '../towers/_combat-tactics.js';
import { clanBossWeekId } from '../clan-boss/_storage.js';
import { tailedBeast, tailedBeastForClan, type TailedBeastDef } from '../../shared/tailed-beasts.js';
import { buildTowerEncounter, type SquadMemberInput } from '../towers/_encounter.js';
import { MAX_ROUNDS, runAiUntilHuman, startRound } from '../towers/_engine.js';
import { makeRng } from '../towers/_sim.js';
import { stampTurnClock } from '../towers/_tower-mp.js';
import { sealTowerFighter, sealTowerItemCharges } from '../towers/_seal.js';
import { applyClanJutsuToParty, clanScrollUsesOf, wornClanScroll } from './_clan-jutsu.js';
import { isTowerRunLapsed, readSession, settleConsumedItemsForMember, setTowerInvite, writeSession } from '../towers/_tower-store.js';
import { claimTowerBattleLeases, releaseTowerBattleLeases, towerBattleLeaseMembers } from '../towers/_battle-lease.js';
import { buildGenericTowerAiCharacter } from '../towers/_generic-party-ai.js';
import type { TowerSession } from '../towers/_tower-session.js';
import { projectClanBossContributions } from '../clan-boss/_contribution.js';
import { FINALE_BONUS, type ClanObjectiveId, type ClanObjectiveRun } from '../../shared/clan-objectives.js';
import {
    barTotals, clanObjectiveKey, cleanRun, eligibleRosterSlugs, evictClanObjectiveCache, loadRunPoints, membership, runBarsFull, runPayoutPending,
    storedHallTier, writeClanObjectiveRun,
} from './_objective-store.js';
import { readKvProjection } from '../_storage-projection.js';
import { payClanObjective, type ClanObjectivePayoutResult } from './_objective-payout.js';

/*
 * The clan objective finale (docs/clan-objectives-plan.md).
 *
 * When all three bars are full, members mark themselves ready and any ready
 * member starts the fight for up to four of them. A lone member gets one
 * novice AI ally. The fight is a Battle Towers session on a reserved floor,
 * so the shared action loop and fight screen run it unchanged.
 *
 *   clan-objective-finale:<clanSlug> → { objectiveRunId, ready, active?, last? }
 *
 * The result is read from the finished session, never from the client. A loss
 * leaves the bars full so the clan can try again; a win pays once.
 */

export const FINALE_FLOORS: Readonly<Record<ClanObjectiveId, number>> = {
    festival: CLAN_OBJECTIVE_FLOOR_BASE,
    'training-grounds': CLAN_OBJECTIVE_FLOOR_BASE + 1,
    'claim-new-ground': CLAN_OBJECTIVE_FLOOR_BASE + 2,
    'avenge-the-clan': CLAN_OBJECTIVE_FLOOR_BASE + 3,
    'forge-blade': CLAN_OBJECTIVE_FLOOR_BASE + 4,
    'forbidden-scroll': CLAN_OBJECTIVE_FLOOR_BASE + 5,
    // The one-tail floor. The real sealing floor is this week's beast for the
    // clan's hall (finaleFloorId), so a bigger hall seals a bigger beast.
    'seal-beast': TAILED_BEAST_FLOOR_BASE,
    'summoning-contract': CLAN_OBJECTIVE_FLOOR_BASE + 6,
    'clear-catacombs': CLAN_OBJECTIVE_FLOOR_BASE + 7,
};

/** The beast a Seal a Tailed Beast finale fights: this week's, for the clan's hall. */
export function sealingBeast(record: Record<string, unknown> | null | undefined, now: number): TailedBeastDef {
    return tailedBeastForClan(storedHallTier(record), clanBossWeekId(now));
}

/** The tails of the beast a finished sealing session fought, read from its floor. */
export function sealedBeastTails(floorId: unknown): number {
    const tails = Number(floorId) - TAILED_BEAST_FLOOR_BASE + 1;
    return Number.isInteger(tails) && tailedBeast(tails) ? tails : 0;
}

function finaleFloorId(objectiveId: ClanObjectiveId, record: Record<string, unknown> | null | undefined, now: number): number {
    if (objectiveId !== 'seal-beast') return FINALE_FLOORS[objectiveId];
    return TAILED_BEAST_FLOOR_BASE + sealingBeast(record, now).tails - 1;
}
export const FINALE_PARTY_MAX = 4;
export const FINALE_READY_TTL_MS = 5 * 60_000;
export const FINALE_RUN_PREFIX = 'cobjf-';
const LOBBY_TTL_SEC = 45 * 24 * 60 * 60;

export type FinaleLobby = {
    objectiveRunId: string;
    ready: Record<string, number>;
    active?: { towerRunId: string; party: string[]; startedAt: number };
    last?: { towerRunId: string; won: boolean; settledAt: number; bonus: Record<string, number>; beastTails?: number };
};
export const clanObjectiveFinaleKey = (clan: string) => `clan-objective-finale:${clanBareSlug(clan)}`;

function cleanLobby(value: unknown, objectiveRunId: string): FinaleLobby {
    const lobby = value as FinaleLobby | null;
    if (!lobby || typeof lobby !== 'object' || lobby.objectiveRunId !== objectiveRunId) return { objectiveRunId, ready: {} };
    return { ...lobby, ready: lobby.ready && typeof lobby.ready === 'object' ? lobby.ready : {} };
}

export type FinaleView = {
    ready: string[];
    imReady: boolean;
    active: { towerRunId: string; party: string[]; startedAt: number } | null;
    last: { won: boolean; settledAt: number } | null;
};

function readyMembers(lobby: FinaleLobby, now: number, roster?: readonly string[]): string[] {
    return Object.entries(lobby.ready)
        .filter(([slug, at]) => Number.isFinite(at) && now - at < FINALE_READY_TTL_MS && (!roster || roster.includes(slug)))
        .sort((a, b) => a[1] - b[1])
        .map(([slug]) => slug);
}

export async function finaleView(
    clan: string, run: ClanObjectiveRun | null, player: string, now = Date.now(), roster?: readonly string[],
): Promise<FinaleView | null> {
    if (!run) return null;
    const lobby = cleanLobby(await kv.get(clanObjectiveFinaleKey(clan)), run.runId);
    const ready = readyMembers(lobby, now, roster);
    return {
        ready, imReady: ready.includes(safeName(player)),
        active: lobby.active ?? null,
        last: lobby.last ? { won: lobby.last.won, settledAt: lobby.last.settledAt } : null,
    };
}

async function openRun(clan: string, roster: string[], now = Date.now()): Promise<ClanObjectiveRun> {
    // A finale whose fight is gone or over is settled (or dropped back to
    // filling) first, so a dead lobby never blocks the clan.
    await healStaleClanFinale(clan, now).catch(() => undefined);
    const run = cleanRun(await kv.get(clanObjectiveKey(clan)));
    if (!run || run.status === 'won') throw new SaveDebitRefusal(409, 'Your clan has no objective waiting for its finale.');
    const totals = barTotals(run, await loadRunPoints(run, roster));
    if (!runBarsFull(run, totals)) throw new SaveDebitRefusal(409, 'The finale opens when all three bars are full.');
    return run;
}

/** Mark the player ready (or not) for the finale. Ready marks last five minutes. */
export async function setFinaleReady(playerName: string, ready: boolean, now = Date.now()): Promise<void> {
    const { name, clan, record } = await membership(playerName);
    const run = await openRun(clan, await eligibleRosterSlugs(record), now);
    const key = clanObjectiveFinaleKey(clan);
    await withKvLock(key, async () => {
        const lobby = cleanLobby(await kv.get(key), run.runId);
        if (ready) lobby.ready[name] = now;
        else delete lobby.ready[name];
        await kv.set(key, lobby, { ex: LOBBY_TTL_SEC });
    }, { failClosed: true });
}

/**
 * Start the finale for the ready members (the starter always included). A retry
 * while a finale runs returns that same fight, so a lost reply never starts two.
 */
export async function startClanObjectiveFinale(playerName: string, hostLoadout: Record<string, unknown>, now = Date.now()): Promise<{ runId: string; session: TowerSession; replayed: boolean }> {
    const { name, clan, record } = await membership(playerName);
    // Banned and ghost roster rows neither count toward the bars nor join the party.
    const roster = await eligibleRosterSlugs(record);
    const run = await openRun(clan, roster, now);
    const floor = getFloor(finaleFloorId(run.objectiveId, record, now));
    if (!floor) throw new Error('Clan objective finale floor missing.');
    const key = clanObjectiveFinaleKey(clan);
    return await withKvLock(key, async () => {
        const lobby = cleanLobby(await kv.get(key), run.runId);
        if (lobby.active) {
            const existing = await readSession(lobby.active.towerRunId);
            if (existing && (existing.status === 'active' || existing.rewardSettlementState !== 'settled')) {
                if (!lobby.active.party.includes(name)) throw new SaveDebitRefusal(409, 'Your clanmates are already fighting the finale.');
                return { runId: lobby.active.towerRunId, session: existing, replayed: true };
            }
        }
        // A sealed win the run has not recorded yet (openRun's heal could not
        // finish it) must not be fought over: a second finale would replace it.
        if (lobby.last?.won) throw new SaveDebitRefusal(409, 'Your clan’s finale win is still being recorded. Try again in a minute.');
        const party = [name, ...readyMembers(lobby, now, roster).filter(slug => slug !== name)]
            .slice(0, FINALE_PARTY_MAX);
        if (await findTowerBattleStartConflict(party)) throw new SaveDebitRefusal(409, 'A party member is already in another battle.');
        const towerRunId = `${FINALE_RUN_PREFIX}${randomUUID().replace(/-/g, '')}`;
        const lease = await claimTowerBattleLeases({ runId: towerRunId, members: party });
        if (!lease.ok) throw new SaveDebitRefusal(409, 'A party member is already in another battle.');
        try {
            const [admin, saves] = await Promise.all([loadAdminCombatContent(), kv.mget<Record<string, unknown>[]>(...party.map((slug) => `save:${slug}`))]);
            const squad: SquadMemberInput[] = [];
            for (const [index, slug] of party.entries()) {
                const save = await augmentSaveWithForgedDefs(saves[index] ?? null);
                const character = save?.character as Record<string, unknown> | undefined;
                if (!save || !character) throw new SaveDebitRefusal(409, `${slug}'s save is unavailable. Try again without them.`);
                if (clanBareSlug(String(character.clan ?? '')) !== clanBareSlug(clan)) throw new SaveDebitRefusal(409, `${slug} is no longer in the clan.`);
                if (isIncapacitated(character, now)) throw new SaveDebitRefusal(409, `${String(character.name ?? slug)} needs to recover at the hospital first.`);
                squad.push({
                    id: `sq-${squad.length}`, name: String(character.name ?? slug), ownerSlug: slug, ai: false,
                    character: sealTowerFighter(character, save, slug === name ? hostLoadout : {}, admin),
                    itemCharges: sealTowerItemCharges(character),
                });
            }
            // Every finale fighter is in this clan (checked above).
            await applyClanJutsuToParty(squad.map((member, index) => ({
                clan, character: member.character, scroll: wornClanScroll(saves[index]?.character as Record<string, unknown> | undefined),
                uses: clanScrollUsesOf(saves[index]?.character as Record<string, unknown> | undefined),
            })), now);
            if (squad.length === 1) {
                squad.push({ id: 'sq-1', name: 'Clan Recruit (AI)', ownerSlug: '', ownerless: true, ai: true,
                    character: buildGenericTowerAiCharacter(Number.MAX_SAFE_INTEGER), itemCharges: {} });
            }
            const seed = randomInt(1, 0x7fffffff);
            const session = buildTowerEncounter({ floor, squad, runId: towerRunId, seed, partySize: squad.length, towerId: 'clan-objective', now });
            // The forge finale's protected NPC is the clan's smith.
            for (const actor of session.actors) if (actor.side === 'npc') { actor.name = 'The Clan Smith'; actor.character.name = 'The Clan Smith'; }
            // The sealing turns on the Seal Stones (disruptable pylons), and its
            // round budget is a real deadline, as in a Clan Boss assault.
            if (run.objectiveId === 'seal-beast') {
                initializeTowerTactics(session);
                session.roundCap = Math.max(1, Math.min(MAX_ROUNDS, Math.floor(floor.roundBudget)));
            }
            const gapClosing = resolvePveGapClosingJutsu(admin);
            for (const actor of session.actors) if (actor.side === 'enemy') {
                teachPveGapClosingJutsu(actor.character, gapClosing);
                actor.itemCharges = pveAiItemCharges(actor.character);
            }
            startRound(session);
            runAiUntilHuman(session, floor, makeRng(seed));
            stampTurnClock(session, now);
            await writeSession(session);
            for (const slug of party) await setTowerInvite(slug, towerRunId).catch(() => undefined);
            lobby.active = { towerRunId, party, startedAt: now };
            lobby.ready = {};
            await kv.set(key, lobby, { ex: LOBBY_TTL_SEC });
            await setRunStatus(clan, run.runId, 'finale');
            return { runId: towerRunId, session, replayed: false };
        } catch (error) {
            const published = await readSession(towerRunId).catch(() => null);
            if (!published) await releaseTowerBattleLeases(towerRunId, party).catch(() => undefined);
            throw error;
        }
    }, { failClosed: true });
}

async function setRunStatus(clan: string, runId: string, status: ClanObjectiveRun['status'], extra: Partial<ClanObjectiveRun> = {}): Promise<ClanObjectiveRun | null> {
    const key = clanObjectiveKey(clan);
    const next = await withKvLock(key, async () => {
        const current = cleanRun(await kv.get(key));
        if (!current || current.runId !== runId) return null;
        if (current.status === 'won') return current;
        const updated = { ...current, status, ...extra };
        await writeClanObjectiveRun(updated, Date.now());
        return updated;
    }, { failClosed: true });
    evictClanObjectiveCache(clan);
    return next;
}

export type FinaleSettleResult = {
    settled: true; won: boolean; replayed: boolean;
    bonus: Record<string, number>;
    payout: ClanObjectivePayoutResult | null;
    /** The objective the finale belonged to, so the reply can name what the clan won. */
    objectiveId: ClanObjectiveId;
};

/**
 * Settle a finished finale from the authoritative session. A win marks the
 * objective won and pays every contributor once; a loss reopens the finale.
 * Any current clan member may settle it, so a fight whose party walked away
 * never holds the clan. A session that is gone settles as a loss.
 */
export async function settleClanObjectiveFinale(playerName: string, towerRunId: string, now = Date.now()): Promise<FinaleSettleResult> {
    const { name, clan } = await membership(playerName);
    if (!towerRunId.startsWith(FINALE_RUN_PREFIX)) throw new SaveDebitRefusal(404, 'Not a clan objective finale.');
    // A fight its party left past its expiry is forfeit first (the lapse hook
    // below then settles it), outside the lobby lock.
    const peek = await readSession(towerRunId);
    if (peek && peek.status === 'active' && isTowerRunLapsed(peek, now)) {
        const { terminalizeLapsedTowerRun } = await import('../towers/_lapse.js');
        await terminalizeLapsedTowerRun(towerRunId).catch(() => undefined);
    }
    return settleFinaleCore(clan, towerRunId, name, now);
}

async function settleFinaleCore(clan: string, towerRunId: string, caller: string, now: number): Promise<FinaleSettleResult> {
    const key = clanObjectiveFinaleKey(clan);
    const objective = cleanRun(await kv.get(clanObjectiveKey(clan)));
    if (!objective) throw new SaveDebitRefusal(404, 'Your clan has no objective.');
    const outcome = await withKvLock(key, async () => {
        const lobby = cleanLobby(await kv.get(key), objective.runId);
        if (lobby.last?.towerRunId === towerRunId) return { lobby, won: lobby.last.won, bonus: lobby.last.bonus, beastTails: lobby.last.beastTails ?? 0, replayed: true };
        if (lobby.active?.towerRunId !== towerRunId) throw new SaveDebitRefusal(404, 'That finale is not your clan’s current fight.');
        const party = lobby.active.party;
        const session = await readSession(towerRunId);
        if (session && session.status !== 'done') throw new SaveDebitRefusal(409, 'The finale is not finished yet.');
        if (session) {
            for (const slug of towerBattleLeaseMembers(session)) {
                const usage = await settleConsumedItemsForMember({ session, slug });
                if (!usage.consumed && !['none', 'already-consumed'].includes(usage.reason ?? '')) throw new Error('Finale item usage is still being saved.');
            }
        }
        // A session that is gone proves nothing, so it settles as a loss.
        const won = session?.winner === 'squad';
        const contributions = session ? projectClanBossContributions(session) : {};
        const bonus = Object.fromEntries(party.map((slug) => [slug, won ? FINALE_BONUS[contributions[slug]?.threshold ?? 'none'] : 0]));
        // A sealing records the beast it fought, so the payout seals that one
        // even if the week has turned since the fight began.
        const beastTails = won && objective.objectiveId === 'seal-beast' ? sealedBeastTails(session?.floor) : 0;
        lobby.last = { towerRunId, won, settledAt: now, bonus, ...(beastTails ? { beastTails } : {}) };
        delete lobby.active;
        await kv.set(key, lobby, { ex: LOBBY_TTL_SEC });
        if (session && session.rewardSettlementState !== 'settled') { session.rewardSettlementState = 'settled'; await writeSession(session); }
        await releaseTowerBattleLeases(towerRunId, session ? towerBattleLeaseMembers(session) : party).catch(() => undefined);
        return { lobby, won, bonus, beastTails, replayed: false };
    }, { failClosed: true });

    let payout: ClanObjectivePayoutResult | null = null;
    if (outcome.won) {
        // The payout inputs ride on the won run, so the run cannot be replaced
        // until every share has committed (runPayoutPending), and the heal can
        // finish a payout whose settle reply was lost.
        await setRunStatus(clan, objective.runId, 'won', {
            wonAt: objective.wonAt ?? now,
            payout: { bonus: outcome.bonus, ...(outcome.beastTails ? { beastTails: outcome.beastTails } : {}) },
        });
        payout = await finishRunPayout(clan, objective.runId, caller, now, { bonus: outcome.bonus, beastTails: outcome.beastTails });
    } else if (!outcome.lobby.active) {
        // A replayed loss never reopens a run whose next finale is already under way.
        await setRunStatus(clan, objective.runId, 'filling');
    }
    return { settled: true, won: outcome.won, replayed: outcome.replayed, bonus: outcome.bonus, payout, objectiveId: objective.objectiveId };
}

/**
 * Pay a won run (idempotent per member and for the clan payoff), then stamp
 * `payout.paidAt` so leadership may pick the next objective. Throws when a
 * share is still pending; the run then stays won and unpaid for a retry.
 */
async function finishRunPayout(clan: string, runId: string, caller: string, now: number, sealed: { bonus: Record<string, number>; beastTails?: number }): Promise<ClanObjectivePayoutResult> {
    const payout = await payClanObjective({ clan, runId, bonus: sealed.bonus, caller, now, beastTails: sealed.beastTails ?? 0 });
    const key = clanObjectiveKey(clan);
    await withKvLock(key, async () => {
        const current = cleanRun(await kv.get(key));
        if (!current || current.runId !== runId || current.status !== 'won' || current.payout?.paidAt) return;
        await writeClanObjectiveRun({ ...current, payout: { ...sealed, ...current.payout, paidAt: now } }, now);
    }, { failClosed: true });
    evictClanObjectiveCache(clan);
    return payout;
}

/**
 * A finale must never block the clan. When the run says 'finale' but the lobby
 * has no fight, the run goes back to filling, unless the lobby holds a sealed
 * win, which is recorded and paid instead. When the fight's session is gone,
 * over, or lapsed, it is settled here: a won fight pays, a lost or vanished one
 * returns the run to filling. A live fight is left alone. Never throws.
 */
export async function healStaleClanFinale(clan: string, now = Date.now()): Promise<void> {
    try {
        const run = cleanRun(await kv.get(clanObjectiveKey(clan)));
        if (!run) return;
        if (run.status === 'won') {
            // A won run with a share still unpaid (a save write failed): finish it.
            if (runPayoutPending(run)) {
                await finishRunPayout(clan, run.runId, '', now, run.payout!).catch((error) => {
                    console.warn('[clan-objective] won finale payout still pending', clan, String(error));
                });
            }
            return;
        }
        const lobby = cleanLobby(await kv.get(clanObjectiveFinaleKey(clan)), run.runId);
        if (!lobby.active) {
            // The settle seals the result on the lobby before it writes the run.
            // A sealed win the run never heard of (that write failed) is finished
            // here from the sealed bonus, also when an earlier pass already put
            // the run back to filling. Only a loss, or no result, reopens the run.
            if (lobby.last?.won) {
                await settleFinaleCore(clan, lobby.last.towerRunId, '', now).catch((error) => {
                    console.warn('[clan-objective] sealed finale win not recorded yet', clan, String(error));
                });
                return;
            }
            if (run.status === 'finale') await setRunStatus(clan, run.runId, 'filling');
            return;
        }
        const towerRunId = lobby.active.towerRunId;
        const session = await readSession(towerRunId);
        if (session && session.status === 'active') {
            if (!isTowerRunLapsed(session, now)) return;
            // The lapse hook settles the finale once the run is forfeit.
            const { terminalizeLapsedTowerRun } = await import('../towers/_lapse.js');
            await terminalizeLapsedTowerRun(towerRunId).catch(() => undefined);
        }
        await settleFinaleCore(clan, towerRunId, '', now).catch((error) => {
            if (!(error instanceof SaveDebitRefusal)) console.warn('[clan-objective] stale finale not settled', clan, String(error));
        });
    } catch (error) {
        console.warn('[clan-objective] stale finale check failed', clan, String(error));
    }
}

/**
 * The lapse hook (api/towers/_lapse.ts, api/_battle-lapse.ts): a clan objective
 * finale that became terminal, or vanished, settles its objective run. The clan
 * is found from the fighters' saves (at most four reads). Never throws.
 */
export async function settleClanFinaleForTowerRun(towerRunId: string, members: readonly string[], now = Date.now()): Promise<boolean> {
    if (!towerRunId.startsWith(FINALE_RUN_PREFIX)) return false;
    try {
        const slugs = [...new Set(members.map((member) => safeName(member)).filter(Boolean))].slice(0, FINALE_PARTY_MAX);
        if (!slugs.length) return false;
        const rows = await readKvProjection(kv, slugs.map((slug) => `save:${slug}`), { clan: ['character', 'clan'] });
        const clans = [...new Set(rows.map((row) => String(row?.clan ?? '').trim()).filter(Boolean))];
        for (const clan of clans) {
            const run = cleanRun(await kv.get(clanObjectiveKey(clan)));
            if (!run) continue;
            const lobby = cleanLobby(await kv.get(clanObjectiveFinaleKey(clan)), run.runId);
            // The fight is the clan's current one, or its result is sealed on the
            // lobby but the run was never told (the run write failed).
            const sealedUnrecorded = lobby.last?.towerRunId === towerRunId && run.status !== 'won';
            if (lobby.active?.towerRunId !== towerRunId && !sealedUnrecorded) continue;
            await settleFinaleCore(clan, towerRunId, '', now);
            return true;
        }
    } catch (error) {
        console.warn('[clan-objective] lapsed finale not settled', towerRunId, String(error));
    }
    return false;
}

/**
 * Admin recovery for a stuck objective: a run in its finale goes back to
 * filling (the bars are kept), a won run is cleared so the board opens, and the
 * finale lobby is deleted either way. The fight itself, if any, ends through
 * the lapse path and releases its own leases.
 */
export async function resetClanObjectiveRun(clan: string, now = Date.now(), expected: {
    expectedRunId?: unknown; expectedStatus?: unknown; expectedFight?: unknown;
} = {}): Promise<{ before: Record<string, unknown> | null; after: Record<string, unknown> | null }> {
    const key = clanObjectiveKey(clan);
    const finaleKey = clanObjectiveFinaleKey(clan);
    // Match the start path's lock order. The lobby records a win before the
    // objective and its payment record are updated in a separate step.
    const result = await withKvLock(finaleKey, () => withKvLock(key, async () => {
        const current = cleanRun(await kv.get(key));
        const lobby = current ? cleanLobby(await kv.get(finaleKey), current.runId) : null;
        const activeFight = lobby?.active?.towerRunId ?? null;
        if ((expected.expectedRunId !== undefined && expected.expectedRunId !== current?.runId)
            || (expected.expectedStatus !== undefined && expected.expectedStatus !== current?.status)
            || (expected.expectedFight !== undefined && expected.expectedFight !== activeFight)) {
            throw new SaveDebitRefusal(409, 'The objective changed. Load the clan again before resetting it.');
        }
        const session = activeFight ? await readSession(activeFight) : null;
        if (runPayoutPending(current) || (current?.status !== 'won'
            && (lobby?.last?.won || (session?.status === 'done' && session.winner === 'squad')))) {
            throw new SaveDebitRefusal(409, 'Finale rewards are pending. Settle the win before resetting the objective.');
        }
        const before = current ? { runId: current.runId, objectiveId: current.objectiveId, status: current.status, activeFight } : null;
        let after: Record<string, unknown> | null = null;
        if (current?.status === 'finale') {
            const reopened: ClanObjectiveRun = { ...current, status: 'filling' };
            await writeClanObjectiveRun(reopened, now);
            after = { runId: current.runId, status: 'filling' };
        } else if (current?.status === 'won') {
            await kv.del(key);
        } else if (current) {
            after = { runId: current.runId, status: current.status };
        }
        await kv.del(finaleKey);
        // A fight that is gone or over holds its party's leases for nothing; a
        // live one keeps them until it ends or lapses.
        if (lobby?.active) {
            if (!session || session.status !== 'active') {
                await releaseTowerBattleLeases(lobby.active.towerRunId, session ? towerBattleLeaseMembers(session) : lobby.active.party).catch(() => undefined);
            }
        }
        return { before, after };
    }, { failClosed: true }), { failClosed: true });
    evictClanObjectiveCache(clan);
    return result;
}
