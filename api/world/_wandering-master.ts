/*
 * The Wandering Master (shared/wandering-master.ts has the rules): the shared
 * row, each player's own bout, where they really are, the three kinds of match,
 * and the pay.
 *
 *   master:current       the master: who he is, where he stands, when he moves.
 *   master-bout:<slug>   one player's bout with him.
 *
 * The two rows are never locked at once, and nothing but the bout is locked
 * while a match is opened or read.
 *
 * Nothing here trusts the browser:
 *   - every action is refused unless the server's own presence record puts the
 *     player in the sector the master stands in;
 *   - his fights are sealed world fights (kind `master`), scored once per fight
 *     token by api/missions/report-ai-fight.ts, which also says how much of him
 *     was left;
 *   - a card or companion match is opened here and its end is read here, from
 *     the game's own session for it. Neither match pays anything.
 * Pay is written once per player per master, behind a settlement receipt.
 *
 * Where he goes next and the seed of each companion match are drawn from a
 * secret made when he sets out: sha256(secret:what). The rules ship in the
 * browser bundle and his id is public, so the secret is the only thing between
 * a player and both answers. It stays on the shared row, and is in no view, id,
 * fight source or reply.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { postVillageHerald } from '../_announce.js';
import { recordEconomyTxn } from '../_economy.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { activeCarriedPets } from '../_entitlements.js';
import { buildShowdownAiTeam } from '../_pet-showdown/ai.js';
import { createShowdownSession, type ShowdownSession } from '../_pet-showdown/engine.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { onlineStore } from '../_realtime/online-store.js';
import { eventMedallion, withMedallion } from './_event-medallion.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { createAiMatch, type AiMatchSession } from '../card-clash/_ai-engine.js';
import { CARD_CLASH_AI_TOKEN_TTL_SECONDS, cardClashAiTokenKey } from '../card-clash/_ai-reward.js';
import { addOwned } from '../craft/_forge.js';
import { riftAmbushDeck } from '../hollow-gate/card-start.js';
import { projectCurrentPetSpecies } from '../pet/_owned-pet.js';
import { rankedPetUnavailable } from '../pet/_ranked-eligibility.js';
import { showdownAdmissionKey } from '../pet/_showdown-admission.js';
import { showdownBusyIssue } from '../pet/_showdown-readiness.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { MERCHANT_VILLAGES, merchantResourceDraws } from '../../shared/merchant-run.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import {
    MASTERS, MASTER_HALT_SHARE, MASTER_OPEN_MS, MASTER_RYO_SHARE, MASTER_TABLE_LEVELS, isMasterTable, masterBoutSettle, masterFightSettled, masterFightSpec, masterFightStarted,
    masterMatchReleased, masterMatchSettled, masterMatchStarted, masterReward, masterStrongAt, masterView, masterWalked, newMasterBout, newWanderingMaster, parseMasterFightSource,
    type MasterBout, type MasterDraw, type MasterFightSpec, type MasterPaid, type MasterResult, type MasterTable, type MasterView, type WanderingMaster,
} from '../../shared/wandering-master.js';

export const MASTER_KEY = 'master:current';
/** Both rows outlive the longest walk by two days, so a player who looks late is still paid. */
const ROW_TTL_SEC = Math.ceil((4 * MASTER_OPEN_MS + 2 * 24 * 60 * 60_000) / 1000);
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
/** Two companions lead and two wait on the bench, as in ranked. */
export const MASTER_PET_TEAM = 4;
const PET_SESSION_TTL_SEC = 45 * 60;
/** A match whose session is gone, or never appeared, was lost. The wait covers the moment between taking the seat and writing it. */
const MATCH_GONE_MS = 10_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const boutKey = (slug: string) => `master-bout:${slug}`;

type Save = { character?: Record<string, unknown> } | null | undefined;
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

/** The full pay is this share of a daily-login purse of Ryō for the player's level. */
export const masterFullRyo = (level: number): number => Math.round(dailyLoginRyo(level) * MASTER_RYO_SHARE);

/** Whole numbers drawn from the master's secret. Only the server can make one. */
const drawer = (secret: string): MasterDraw => (what, count) =>
    parseInt(createHash('sha256').update(`${secret}:${what}`).digest('hex').slice(0, 12), 16) % count;

// ─── the shared row ─────────────────────────────────────────────────────────

async function readMaster(): Promise<WanderingMaster | null> {
    const raw = await kv.get<WanderingMaster>(MASTER_KEY);
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.id === 'string' && typeof raw.secret === 'string' && !!MASTERS[raw.who] ? raw : null;
}
const writeMaster = (master: WanderingMaster) => kv.set(MASTER_KEY, master, { ex: ROW_TTL_SEC });
const walked = (master: WanderingMaster, now: number) => masterWalked(master, now, drawer(master.secret));

/** The master as he stands now. Takes the lock only when he has moved or gone home. */
async function currentMaster(now: number): Promise<WanderingMaster | null> {
    const seen = await readMaster();
    if (!seen || walked(seen, now) === seen) return seen;
    return withKvLock(MASTER_KEY, async () => {
        const fresh = await readMaster();
        if (!fresh) return null;
        const next = walked(fresh, now);
        if (next !== fresh) await writeMaster(next);
        return next;
    }, lockOptions);
}

function heraldAll(title: string, message: string, receipt: string): Promise<unknown> {
    return Promise.all(MERCHANT_VILLAGES.map((village) => postVillageHerald(village, title, message, { receiptId: `${receipt}:${village}` })))
        .catch((error) => console.warn('[wandering-master] herald failed', error instanceof Error ? error.message : String(error)));
}

/** The server's own word on whether this player is standing in that sector now. */
function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

// ─── the bout ───────────────────────────────────────────────────────────────

async function readBout(slug: string): Promise<MasterBout | null> {
    const raw = await kv.get<MasterBout>(boutKey(slug));
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.masterId === 'string' && !!MASTERS[raw.who] && Array.isArray(raw.proofs) ? raw : null;
}
const owed = (bout: MasterBout | null): bout is MasterBout => !!bout && bout.stage === 'beaten' && !bout.paid;

/** Change the bout that is stored, whichever master it is with. Nothing is written when `change` returns the same bout. */
async function changeStored<T>(slug: string, now: number, change: (bout: MasterBout) => { bout: MasterBout; value: T }, none: T): Promise<T> {
    return withKvLock(boutKey(slug), async () => {
        const seen = await readBout(slug);
        if (!seen) return none;
        const { bout, value } = change(masterBoutSettle(seen, now));
        if (bout !== seen) await kv.set(boutKey(slug), bout, { ex: ROW_TTL_SEC });
        return value;
    }, lockOptions);
}

/** Change a player's bout with this master, starting one if they have none. A win over an earlier master that is still owed is never written over. */
async function changeBout(slug: string, master: WanderingMaster, now: number, change: (bout: MasterBout) => MasterResult): Promise<MasterResult> {
    return withKvLock(boutKey(slug), async () => {
        const seen = await readBout(slug);
        if (seen && seen.masterId !== master.id && owed(seen)) return { ok: false as const, error: 'Your last bout is still being paid. Try again in a moment.' };
        const mine = seen?.masterId === master.id ? seen : null;
        const start = masterBoutSettle(mine ?? newMasterBout(master, now), now);
        const result = change(start);
        const next = result.ok ? result.bout : start;
        // A bout nobody has begun is not written until something happens in it.
        if (next !== mine && (mine || result.ok)) await kv.set(boutKey(slug), next, { ex: ROW_TTL_SEC });
        return result;
    }, lockOptions);
}

// ─── the matches at his table ───────────────────────────────────────────────

/** Four carried companions that can fight now, the active one first, or null when there are fewer. */
function petTeam(character: Record<string, unknown>): Pet[] | null {
    const carried = activeCarriedPets<Record<string, unknown>>(character).map(projectCurrentPetSpecies)
        .filter((pet) => pet && !rankedPetUnavailable(character, pet)) as unknown as Pet[];
    const active = String(character.activePetId ?? '');
    const ready = [...carried.filter((pet) => String(pet.id) === active), ...carried.filter((pet) => String(pet.id) !== active)]
        .filter((pet) => !showdownBusyIssue(character, [pet]));
    return ready.length >= MASTER_PET_TEAM ? ready.slice(0, MASTER_PET_TEAM) : null;
}

type LiveMatch = NonNullable<MasterBout['match']>;

/** How a match ended, from the game's own session for it. Null while it is still being played. */
async function readMatch(slug: string, match: LiveMatch, now: number): Promise<'won' | 'lost' | 'draw' | null> {
    const lapsed = now >= match.until;
    // A companion match given up is deleted by its own endpoint. Before the session is written, a missing one means nothing yet.
    const gone = !!match.opened || now - match.startedAt >= MATCH_GONE_MS;
    if (match.table === 'cards') {
        const duel = await kv.get<AiMatchSession>(cardClashAiTokenKey(match.id));
        if (!duel || duel.playerName !== slug) return gone ? 'lost' : null;
        if (duel.status === 'done' && duel.winner) return duel.winner === 'player' ? 'won' : duel.winner === 'draw' ? 'draw' : 'lost';
        return lapsed ? 'lost' : null;
    }
    const showdown = await kv.get<ShowdownSession>(showdownAdmissionKey(slug, match.id));
    if (!showdown) return gone ? 'lost' : null;
    if (showdown.finished && showdown.outcome) return showdown.outcome === 'win' ? 'won' : 'lost';
    return lapsed ? 'lost' : null;
}

/** Write the end of a match under way back to the bout, if it has ended. Safe to ask again. */
async function settleMatch(slug: string, now: number): Promise<void> {
    const match = (await readBout(slug))?.match;
    if (!match) return;
    const outcome = await readMatch(slug, match, now);
    if (outcome) await changeStored(slug, now, (bout) => ({ bout: masterMatchSettled(bout, match.id, outcome), value: null }), null);
}

/** Open the game's own session for a match the bout already holds. Opening it twice leaves the first one. */
async function openMatch(slug: string, character: Record<string, unknown>, master: WanderingMaster, match: LiveMatch, now: number): Promise<string | null> {
    const level = masterStrongAt(master.who, match.table) ? MASTER_TABLE_LEVELS.strong : MASTER_TABLE_LEVELS.weak;
    const { name } = MASTERS[master.who];
    if (match.table === 'cards') {
        const key = cardClashAiTokenKey(match.id);
        if (await kv.get(key)) return null;
        const { deck } = await riftAmbushDeck(slug, character, false);
        const session = createAiMatch(match.id, slug, deck, level.cards, now, Math.random, 'external', undefined, { name });
        await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS, nx: true });
        return null;
    }
    const key = showdownAdmissionKey(slug, match.id);
    if (await kv.get(key)) return null;
    const team = petTeam(character);
    if (!team) return NO_TEAM;
    const seed = 1 + drawer(master.secret)(`pets:${slug}:${match.no}`, 0x7ffffffe);
    const built = buildShowdownAiTeam(team, MASTER_PET_TEAM, level.pets, seed, { mirrorLevels: true });
    if (built.pets.length !== MASTER_PET_TEAM) return 'His companions would not come. Try again.';
    const session = createShowdownSession({
        partnerRules: true, sessionId: match.id, playerName: slug, format: '2v2', tier: level.pets, seed,
        playerPets: team, enemyPets: built.pets, enemyTeamName: name, rewardEligible: false,
    });
    await kv.set(key, session, { ex: PET_SESSION_TTL_SEC, nx: true });
    return null;
}
const NO_TEAM = 'You need four companions with you who are free to fight.';

// ─── the pay ────────────────────────────────────────────────────────────────

const receiptId = (masterId: string, slug: string) => `mast-${createHash('sha256').update(`${masterId}:${slug}`).digest('hex').slice(0, 40)}`;
type Payout = { paid: MasterPaid; character?: Record<string, unknown>; _saveVersion?: number };

/** Pay a beaten master, once. Null when it could not be written yet; the receipt makes the retry safe. */
async function payMaster(bout: MasterBout, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(bout.masterId, slug);
        const fingerprint = `wandering-master:${bout.masterId}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                return { ok: true as const, character, write: false, value: { paid: { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), items: Array.isArray(value.items) ? value.items as MasterPaid['items'] : [] }, balance: null as number | null } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The bout receipt could not be read.' };
            const reward = masterReward(bout, masterFullRyo(levelOf(character)));
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0)) + reward.ryo;
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Record<string, unknown> = { ...character, ryo: balance };
            const items = merchantResourceDraws(bout.masterId, slug, reward.draws).filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const medallion = reward.ryo > 0 ? eventMedallion('world', bout.masterId, slug) : [];
            stocked = withMedallion(stocked, medallion);
            const paid: MasterPaid = { ryo: reward.ryo, items: [...items, ...medallion] };
            return {
                ok: true as const, value: { paid, balance },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { masterId: bout.masterId, table: bout.settled, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balance } = saved.value;
        if (balance !== null && paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.wandering-master', balanceAfter: balance }, { list: false });
        await changeStored(slug, now, (stored) => ({ bout: stored.masterId === bout.masterId && !stored.paid ? { ...stored, paid } : stored, value: null }), null);
        return { paid, ...(balance !== null ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        console.warn('[wandering-master] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// ─── what the player sees and does ──────────────────────────────────────────

export type WanderingMasterState = { master: MasterView | null; petsReady?: boolean; payout?: Payout };

/**
 * The master and this player's bout as they stand now, or `master: null` when
 * none is out. Reads the end of a match that has finished, and pays a win.
 */
export async function wanderingMasterFor(slug: string, save: Save, now = Date.now()): Promise<WanderingMasterState | null> {
    const character = save?.character;
    if (!character) return null;
    await settleMatch(slug, now);
    const stored = await readBout(slug);
    const payout = owed(stored) ? await payMaster(stored, slug, now) : null;
    const master = await currentMaster(now);
    if (!master) return { master: null, ...(payout ? { payout } : {}) };
    const mine = stored?.masterId === master.id ? stored : null;
    const bout = masterBoutSettle(mine ?? newMasterBout(master, now), now);
    const view = masterView(master, payout && mine ? { ...bout, paid: payout.paid } : bout, { here: presentIn(slug, master.sector, now), fullRyo: masterFullRyo(levelOf(character)) }, now);
    return { master: view, ...(view.me.tables ? { petsReady: !!petTeam(character) } : {}), ...(payout ? { payout } : {}) };
}

export type MasterAction = 'sit' | 'concede';
export const MASTER_ACTIONS: readonly MasterAction[] = ['sit', 'concede'];
export type MasterActResult = { ok: true; state: WanderingMasterState } | { ok: false; status: number; error: string };

/** One thing the player does at his table: `sit` down at one (or back down at the one begun), or `concede` the match. */
export async function wanderingMasterAct(slug: string, save: Save, action: MasterAction, input: { table?: unknown }, now = Date.now()): Promise<MasterActResult> {
    const character = save?.character;
    const refuse = (error: string, status = 409): MasterActResult => ({ ok: false, status, error });
    if (!character) return refuse('No character.', 404);
    if (isIncapacitated(character, now)) return refuse('You are in the hospital.');
    const master = await currentMaster(now);
    if (!master || master.status !== 'walking') return refuse('No wandering master is on the road.');
    if (!presentIn(slug, master.sector, now)) return refuse(`${MASTERS[master.who].short} is in sector ${master.sector}. Go there first.`);
    // A match that has already ended is counted as it ended, whatever is asked next.
    await settleMatch(slug, now);

    if (action === 'concede') {
        const result = await changeBout(slug, master, now, (bout) => bout.match
            ? { ok: true, bout: masterMatchSettled(bout, bout.match.id, 'lost') } : { ok: false, error: 'There is no match to give up.' });
        if (!result.ok) return refuse(result.error);
        return { ok: true, state: (await wanderingMasterFor(slug, save, now))! };
    }

    if (!isMasterTable(input.table)) return refuse('Choose cards or companions.', 400);
    const table: MasterTable = input.table;
    // The companions are counted before a match is spent on them. One already begun has its team.
    const open = (await readBout(slug))?.match;
    if (table === 'pets' && !open && !petTeam(character)) return refuse(NO_TEAM);
    // Card sessions are named by a UUID and companion sessions by letters and digits, as each engine expects.
    const id = table === 'cards' ? randomUUID() : randomBytes(16).toString('hex');
    const seated = await changeBout(slug, master, now, (bout) => masterMatchStarted(bout, table, id, now));
    if (!seated.ok) return refuse(seated.error);
    const match = seated.bout.match!;
    const release = () => changeStored(slug, now, (bout) => ({ bout: masterMatchReleased(bout, match.id), value: null }), null);
    try {
        const problem = await openMatch(slug, character, master, match, now);
        if (problem) { await release(); return refuse(problem); }
        if (!match.opened) await changeStored(slug, now, (bout) => ({ bout: bout.match?.id === match.id ? { ...bout, match: { ...bout.match, opened: true } } : bout, value: null }), null);
    } catch (error) {
        await release().catch(() => undefined);
        throw error;
    }
    return { ok: true, state: (await wanderingMasterFor(slug, save, now))! };
}

// ─── the fights ─────────────────────────────────────────────────────────────

/** The start of a fight with him, for api/missions/_world-ai-fight.ts. Throws the reason when it is not this player's to start. */
export async function masterFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<MasterFightSpec> {
    const source = parseMasterFightSource(sourceId);
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!source) throw new Error('That fight is not yours to start.');
    if (!slug) throw new Error('world-save-missing');
    const master = await currentMaster(now);
    if (!master || master.status !== 'walking') throw new Error('No wandering master is on the road.');
    if (source.id !== master.id) throw new Error('That fight is not yours to start.');
    if (master.sector !== sector || !presentIn(slug, sector, now)) throw new Error(`${MASTERS[master.who].short} is in sector ${master.sector}.`);
    const started = await changeBout(slug, master, now, (bout) => masterFightStarted(bout, source.no, now));
    if (!started.ok) throw new Error(started.error);
    return masterFightSpec(started.bout);
}

/**
 * Score a fight the server has settled, once per fight token. `enemyShare` is
 * what he had left of the health that fight gave him, from the settled session.
 * A fight begun before he moved on, or went home, still counts. Never throws.
 */
export async function recordMasterFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; enemyShare: number; now?: number }): Promise<{ counted: boolean }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseMasterFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        if (!source || !slug) return { counted: false };
        const proof = createHash('sha256').update(`fight:${input.proofId}`).digest('hex').slice(0, 32);
        return await changeStored<{ counted: boolean }>(slug, now, (bout) => {
            if (bout.masterId !== source.id || bout.proofs.includes(proof)) return { bout, value: { counted: false } };
            const settled = masterFightSettled(bout, source.no, input.won, input.enemyShare);
            if (settled === bout) return { bout, value: { counted: false } };
            return { bout: { ...settled, proofs: [...bout.proofs, proof].slice(-40) }, value: { counted: true } };
        }, { counted: false });
    } catch (error) {
        console.warn('[wandering-master] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

// ─── starting and stopping (admin) ──────────────────────────────────────────

/** The shared row without its secret, for the admin page. */
export type MasterPublicRow = Omit<WanderingMaster, 'secret'>;
export const masterPublicRow = (master: WanderingMaster): MasterPublicRow => { const { secret: _secret, ...rest } = master; return rest; };
export const readMasterPublicRow = async (now = Date.now()): Promise<MasterPublicRow | null> => { const master = await currentMaster(now); return master ? masterPublicRow(master) : null; };
/** The rows as stored, secret and all. For this file's tests only: never hand them to a reply. */
export const readMasterRow = (now = Date.now()): Promise<WanderingMaster | null> => currentMaster(now);
export const readMasterBoutRow = (slug: string): Promise<MasterBout | null> => readBout(slug);

/**
 * Send a master out and tell every village. `who` and `sector` are drawn when
 * left out; `openMs` is how long he walks and `moveMs` how long he stays in one sector.
 */
export async function startWanderingMaster(input: { who?: unknown; sector?: unknown; openMs?: unknown; moveMs?: unknown } = {}, now = Date.now()): Promise<{ ok: true; master: WanderingMaster } | { ok: false; error: string }> {
    const started = await withKvLock(MASTER_KEY, async () => {
        const current = await readMaster();
        if (current && walked(current, now).status === 'walking') return { ok: false as const, error: 'A wandering master is already on the road.' };
        const secret = randomBytes(16).toString('hex');
        const master = newWanderingMaster({ id: randomUUID().replace(/-/g, '').slice(0, 16), secret, now, draw: drawer(secret), who: input.who, sector: input.sector, openMs: input.openMs, moveMs: input.moveMs });
        if (!master) return { ok: false as const, error: 'He cannot set out from that sector, or there is no such master.' };
        if ((await writeMaster(master)) === null) throw new Error('Master write rejected.');
        return { ok: true as const, master };
    }, lockOptions);
    if (started.ok) {
        const { name, short } = MASTERS[started.master.who];
        await heraldAll('A wandering master is on the road', `${name} has been seen in sector ${started.master.sector}. He will fight anyone who asks, and he never stays long in one place. ${short} is said to stop halfway through a bout and refuse to stand up until he has been beaten at cards or with companions.`, `master:${started.master.id}:out`);
    }
    return started;
}

export async function stopWanderingMaster(now = Date.now()): Promise<boolean> {
    return withKvLock(MASTER_KEY, async () => {
        const master = await readMaster();
        if (!master || walked(master, now).status !== 'walking') return false;
        await writeMaster({ ...walked(master, now), status: 'stopped', endedAt: now });
        return true;
    }, lockOptions);
}

/**
 * Put a named player's bout at the halt, for the play-through test alone: it
 * saves the road fight and gives nothing away. Refused once they are past it.
 * With `settled`, a won match at that table is settled too, by the same rule a
 * real one is, so the last fight can be played.
 */
export async function seatMasterBout(playerName: string, settled?: unknown, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string }> {
    const slug = safeName(playerName);
    const master = await currentMaster(now);
    if (!slug || !master || master.status !== 'walking') return { ok: false, error: 'No wandering master is on the road.' };
    const table = settled === 'cards' || settled === 'pets' ? settled : null;
    const result = await changeBout(slug, master, now, (bout) => {
        const halted: MasterBout | null = bout.stage === 'road' && !bout.fight ? { ...bout, stage: 'halt', share: MASTER_HALT_SHARE } : table && bout.stage === 'halt' && !bout.match ? bout : null;
        if (!halted) return { ok: false, error: 'That player is not on the road part of a bout.' };
        return { ok: true, bout: table ? masterMatchSettled({ ...halted, match: { id: 'seated', no: halted.matchNo, table, startedAt: now, until: now } }, 'seated', 'won') : halted };
    });
    return result.ok ? { ok: true } : result;
}
