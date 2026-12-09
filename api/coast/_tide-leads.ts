/*
 * Tide Run lead clans and their contracts (docs/coast-of-exiles-plan.md 10.2;
 * owner ruling 2026-12-07: "lead = banner + job board").
 *
 *   coast:tide-run:volunteers               { [clanKey]: { clan, faction, at } }
 *   coast:tide-run:leads:<week>             { flood?: Lead, ebb?: Lead }  fixed the first time the week is read
 *   coast:tide-contracts:<week>:<slug>      { progress, claimed, seen }
 *
 * A clan's founder or a leader volunteers it, under the faction its banner
 * flies (the same check as every faction action). Each week, each side's lead
 * is picked from the volunteers whose faction is on that side, in turn: the
 * week number picks the next one, so the lead rotates among volunteers.
 *
 * The week after a decided Tide Run, every pledged member of the winning
 * side's lead clan has three escort contracts, and every pledged member of the
 * losing side's lead clan three interception jobs. A contract fills from the
 * same coast activity as faction jobs and pays Tide Coins and standing with the
 * player's pledge, once, through the save commit path with a receipt. A draw,
 * an idle week or a side without a lead gives no contracts.
 */
import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanRecordKey, safeName } from '../_utils.js';
import { clanLeadershipRole } from '../clan/_leadership.js';
import { recordEconomyTxn } from '../_economy.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { COAST_FACTIONS, COAST_FACTION_NAMES, cleanCoastPledge, cleanCoastStanding, type CoastFaction } from '../../shared/coast-factions.js';
import { TIDE_SIDES, tideRunResult, tideRunSides, tideRunWeek, type TideSide } from '../../shared/coast-tide-run.js';
import { coastFactionActionCheck, cleanCoastBanner } from './_banner.js';
import { readTideRunWeekSides } from './_tide-run.js';

export type TideContractKind = 'patrol' | 'garrison' | 'gather' | 'explore';
export type TideContractDef = { id: string; kind: TideContractKind; need: number; title: string; detail: string };
/** DRAFT amounts: a little above a daily faction job (40 Tide Coins, 15 standing), as a contract is a week's lead work. */
export const TIDE_CONTRACT_TIDE_COINS = 60;
export const TIDE_CONTRACT_STANDING = 20;
export const TIDE_CONTRACTS: Readonly<Record<'escort' | 'interception', readonly TideContractDef[]>> = {
    escort: [
        { id: 'escort-patrol', kind: 'patrol', need: 2, title: 'Clear the crew road', detail: 'Beat 2 patrols on coast roads.' },
        { id: 'escort-garrison', kind: 'garrison', need: 3, title: 'Guard the crossing', detail: 'Win 3 garrison fights in a coast land contest.' },
        { id: 'escort-gather', kind: 'gather', need: 5, title: 'Stock the boat', detail: 'Gather or fish at coast sites 5 times.' },
    ],
    interception: [
        { id: 'intercept-patrol', kind: 'patrol', need: 3, title: 'Shadow their escort', detail: 'Beat 3 patrols on coast roads.' },
        { id: 'intercept-garrison', kind: 'garrison', need: 2, title: 'Break their guard', detail: 'Win 2 garrison fights in a coast land contest.' },
        { id: 'intercept-explore', kind: 'explore', need: 4, title: 'Find their route', detail: 'Explore coast sectors 4 times.' },
    ],
};

type Lead = { clanKey: string; clan: string; faction: CoastFaction };
type Volunteer = { clan: string; faction: CoastFaction; at: number };
type ContractRow = { progress: Record<string, number>; claimed: Record<string, number>; seen: string[] };

export const TIDE_VOLUNTEERS_KEY = 'coast:tide-run:volunteers';
export const tideLeadsKey = (week: number) => `coast:tide-run:leads:${week}`;
const contractKey = (week: number, slug: string) => `coast:tide-contracts:${week}:${slug}`;
const TTL_SEC = 35 * 24 * 60 * 60;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const isFaction = (value: unknown): value is CoastFaction => typeof value === 'string' && (COAST_FACTIONS as readonly string[]).includes(value);

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });

async function readVolunteers(): Promise<Record<string, Volunteer>> {
    const raw = await kv.get<Record<string, unknown>>(TIDE_VOLUNTEERS_KEY);
    const out: Record<string, Volunteer> = {};
    for (const [key, value] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
        const entry = value as Record<string, unknown>;
        if (entry && typeof entry.clan === 'string' && isFaction(entry.faction)) out[key] = { clan: entry.clan, faction: entry.faction, at: Number(entry.at) || 0 };
    }
    return out;
}

async function playerClan(slug: string): Promise<{ key: string; name: string; record: Record<string, unknown> } | null> {
    const name = String((await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`))?.character?.clan ?? '').trim();
    if (!name) return null;
    const record = await kv.get<Record<string, unknown>>(clanRecordKey(name));
    return record ? { key: clanRecordKey(name), name: String(record.name ?? name), record } : null;
}

/** A founder or leader puts the clan forward (or takes it back) for the Tide Run lead. */
export async function setTideVolunteer(slug: string, volunteer: boolean, now = Date.now()): Promise<{ ok: true; volunteered: boolean } | Refusal> {
    const clan = await playerClan(slug);
    if (!clan) return refuse(403, 'no-clan', 'You are not in a clan.');
    const role = clanLeadershipRole(clan.record, slug);
    if (role !== 'founder' && role !== 'leader') return refuse(403, 'not-leader', "Only the clan's founder or a leader can volunteer it.");
    const faction = cleanCoastBanner(clan.record.coastBanner);
    if (volunteer) {
        if (!faction) return refuse(403, 'no-banner', 'Your clan must fly a coast banner to lead a side.');
        const check = await coastFactionActionCheck(slug, faction);
        if (!check.ok) return check;
    }
    await withKvLock(TIDE_VOLUNTEERS_KEY, async () => {
        const all = await readVolunteers();
        if (volunteer) all[clan.key] = { clan: clan.name, faction: faction!, at: all[clan.key]?.at ?? now };
        else delete all[clan.key];
        await kv.set(TIDE_VOLUNTEERS_KEY, all);
    }, lockOptions);
    return { ok: true, volunteered: volunteer };
}

/**
 * Each side's lead for `week`. A side's lead is fixed for the week once picked;
 * a side nobody had volunteered for stays open, so a clan that volunteers later
 * in the week can still lead it.
 */
export async function tideLeads(week: number, now = Date.now()): Promise<Partial<Record<TideSide, Lead>>> {
    const fixed = await kv.get<Partial<Record<TideSide, Lead>>>(tideLeadsKey(week));
    if (fixed && TIDE_SIDES.every((side) => fixed[side])) return fixed;
    // Leads are only picked for the week that is running; a past week keeps what it had.
    if (week !== tideRunWeek(now)) return fixed ?? {};
    return withKvLock(tideLeadsKey(week), async () => {
        const held = (await kv.get<Partial<Record<TideSide, Lead>>>(tideLeadsKey(week))) ?? {};
        const picked = await pickTideLeads(week, held);
        if (TIDE_SIDES.some((side) => picked[side] && !held[side])) await kv.set(tideLeadsKey(week), picked, { ex: TTL_SEC });
        return picked;
    }, lockOptions).catch(() => fixed ?? {});
}

async function pickTideLeads(week: number, held: Partial<Record<TideSide, Lead>>): Promise<Partial<Record<TideSide, Lead>>> {
    const volunteers = await readVolunteers();
    const split = tideRunSides(week);
    const leads: Partial<Record<TideSide, Lead>> = { ...held };
    for (const side of TIDE_SIDES) {
        if (leads[side]) continue;
        const keys = Object.keys(volunteers).filter((key) => split[side].includes(volunteers[key]!.faction)).sort();
        // A clan whose banner has changed since it volunteered is passed over.
        const current: string[] = [];
        for (const key of keys) {
            const record = await kv.get<Record<string, unknown>>(key);
            if (record && cleanCoastBanner(record.coastBanner) === volunteers[key]!.faction) current.push(key);
        }
        if (!current.length) continue;
        const key = current[((week % current.length) + current.length) % current.length]!;
        leads[side] = { clanKey: key, clan: volunteers[key]!.clan, faction: volunteers[key]!.faction };
    }
    return leads;
}

/** Which contracts the player holds this week: the winner's lead clan escorts, the loser's intercepts. */
async function contractSet(slug: string, week: number): Promise<'escort' | 'interception' | null> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    if (!cleanCoastPledge(save?.character?.coastPledge)) return null;
    const clanName = String(save?.character?.clan ?? '').trim();
    if (!clanName) return null;
    const last = await readTideRunWeekSides(week - 1);
    if (!last) return null;
    const result = tideRunResult(last);
    if (!result.winner) return null;
    const leads = await kv.get<Partial<Record<TideSide, Lead>>>(tideLeadsKey(week - 1));
    const key = clanRecordKey(clanName);
    if (leads?.[result.winner]?.clanKey === key) return 'escort';
    const loser: TideSide = result.winner === 'flood' ? 'ebb' : 'flood';
    if (leads?.[loser]?.clanKey === key) return 'interception';
    return null;
}

function cleanContracts(raw: unknown): ContractRow {
    const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const numbers = (input: unknown) => Object.fromEntries(Object.entries(input && typeof input === 'object' ? input as Record<string, unknown> : {})
        .map(([key, n]) => [key, Math.max(0, Math.floor(Number(n) || 0))]));
    return { progress: numbers(value.progress), claimed: numbers(value.claimed), seen: Array.isArray(value.seen) ? value.seen.filter((id): id is string => typeof id === 'string').slice(-400) : [] };
}

/** Count a committed coast activity toward the player's contracts. Once per event id. Never throws. */
export async function noteTideContractActivity(slug: string, kind: string, eventId: string, now = Date.now()): Promise<void> {
    try {
        const week = tideRunWeek(now);
        const set = await contractSet(safeName(slug), week);
        if (!set) return;
        const defs = TIDE_CONTRACTS[set].filter((def) => def.kind === kind);
        if (!defs.length) return;
        const key = contractKey(week, safeName(slug));
        await withKvLock(key, async () => {
            const row = cleanContracts(await kv.get(key));
            if (row.seen.includes(eventId)) return;
            for (const def of defs) row.progress[def.id] = Math.min(def.need, (row.progress[def.id] ?? 0) + 1);
            row.seen = [...row.seen, eventId].slice(-400);
            await kv.set(key, row, { ex: TTL_SEC });
        }, lockOptions);
    } catch (error) {
        console.warn('[coast/tide-leads] contract progress not counted', error instanceof Error ? error.message : String(error));
    }
}

/** Pay a finished contract once: Tide Coins and standing with the player's pledge. */
export async function claimTideContract(slug: string, contractId: unknown, now = Date.now()): Promise<{ ok: true; paid: { tideCoins: number; standing: number; faction: CoastFaction } } | Refusal> {
    const week = tideRunWeek(now);
    const set = await contractSet(slug, week);
    const def = set ? TIDE_CONTRACTS[set].find((entry) => entry.id === contractId) : undefined;
    if (!def) return refuse(404, 'no-contract', 'You hold no such contract this week.');
    const key = contractKey(week, slug);
    return withKvLock(key, async () => {
        const row = cleanContracts(await kv.get(key));
        if (row.claimed[def.id]) return refuse(409, 'claimed', 'That contract is already paid.');
        if ((row.progress[def.id] ?? 0) < def.need) return refuse(409, 'not-done', 'That contract is not finished yet.');
        const requestId = `coast-tide-contract-${createHash('sha256').update(`${slug}:${week}:${def.id}`).digest('hex').slice(0, 40)}`;
        const fingerprint = `coast-tide-contract:${week}:${def.id}:${TIDE_CONTRACT_TIDE_COINS}:${TIDE_CONTRACT_STANDING}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') return { ok: true as const, character, value: { balance: null as number | null, faction: null as CoastFaction | null } };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The contract payout receipt could not be read.' };
            const faction = cleanCoastPledge(character.coastPledge)?.faction;
            if (!faction) return { ok: false as const, status: 403, error: 'Only pledged players are paid for contracts.' };
            const balance = Math.max(0, Math.floor(Number(character.tideCoins) || 0)) + TIDE_CONTRACT_TIDE_COINS;
            const earned = cleanCoastStanding(character.coastStanding);
            return { ok: true as const, value: { balance: balance as number | null, faction: faction as CoastFaction | null }, character: appendSettlementReceipt(
                { ...character, tideCoins: balance, coastStanding: { ...earned, [faction]: (earned[faction] ?? 0) + TIDE_CONTRACT_STANDING } }, seen.receipts,
                { requestId, fingerprint, value: { tideCoins: TIDE_CONTRACT_TIDE_COINS, standing: TIDE_CONTRACT_STANDING, faction }, settledAt: now }) };
        });
        if (!saved.ok) return refuse(saved.status, 'save-failed', saved.error);
        if (saved.value.balance !== null) {
            void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'tideCoins', delta: TIDE_CONTRACT_TIDE_COINS, source: 'coast.tide-contract', balanceAfter: saved.value.balance }, { list: false });
        }
        row.claimed[def.id] = now;
        await kv.set(key, row, { ex: TTL_SEC });
        const faction = saved.value.faction ?? cleanCoastPledge((await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`))?.character?.coastPledge)?.faction ?? 'banner';
        return { ok: true as const, paid: { tideCoins: TIDE_CONTRACT_TIDE_COINS, standing: TIDE_CONTRACT_STANDING, faction } };
    }, lockOptions);
}

export type TideLeadsView = {
    leads: Partial<Record<TideSide, { clan: string; faction: CoastFaction; factionName: string }>>;
    /** The caller's clan, if they may volunteer it, and whether it has. */
    volunteer: { clan: string; volunteered: boolean; canSet: boolean } | null;
    contracts: { set: 'escort' | 'interception'; list: Array<TideContractDef & { progress: number; claimed: boolean; tideCoins: number; standing: number }> } | null;
};

export async function tideLeadsView(slug: string, now = Date.now()): Promise<TideLeadsView> {
    const week = tideRunWeek(now);
    const [leads, volunteers, clan, set, row] = await Promise.all([
        tideLeads(week, now), readVolunteers(), playerClan(slug), contractSet(slug, week), kv.get(contractKey(week, slug)),
    ]);
    const contracts = cleanContracts(row);
    const role = clan ? clanLeadershipRole(clan.record, slug) : null;
    return {
        leads: Object.fromEntries(Object.entries(leads).map(([side, lead]) => [side, { clan: lead!.clan, faction: lead!.faction, factionName: COAST_FACTION_NAMES[lead!.faction] }])),
        volunteer: clan ? { clan: clan.name, volunteered: !!volunteers[clan.key], canSet: role === 'founder' || role === 'leader' } : null,
        contracts: set ? { set, list: TIDE_CONTRACTS[set].map((def) => ({ ...def, progress: Math.min(def.need, contracts.progress[def.id] ?? 0), claimed: !!contracts.claimed[def.id], tideCoins: TIDE_CONTRACT_TIDE_COINS, standing: TIDE_CONTRACT_STANDING })) } : null,
    };
}
