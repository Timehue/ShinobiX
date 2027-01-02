/*
 * The coast rematch (shared/coast-rematch.ts has the rules; docs/coast-of-exiles-plan.md section 8).
 *
 *   coast:rematch:<id>             the row: both clans, the window, the three depots, fight proofs
 *   coast:rematch-clan:<clanSlug>  the rematch ids a clan is in, on either side
 *   coast:rematch-run:<runId>      the Avenge objective run a rematch belongs to
 *   coast:rematch-index            ids not yet settled, for the scheduled pass
 *
 * A rematch opens when a clan picks Avenge the Clan against a clan that took a
 * contestable coast sector from it. Its result decides the rival's banner; the
 * objective's finale still pays everything else (api/clan/_objective-payout.ts).
 *
 * Every write to a row holds the row's own lock. A depot fight is scored once
 * per fight token, and a depot's mark is only ever its first.
 */
import { createHash, randomBytes } from 'node:crypto';
import { kv, type KvCasOp } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, clanRecordKey, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { countOwned, removeOwned } from '../craft/_forge.js';
import { runSaveDebitSaga, SaveDebitRefusal } from '../_save-debit-saga.js';
import { COAST_REMATCH_SUPPLY_SAGA } from '../_save-debit-kinds.js';
import { parseSettlementRequestId } from '../_settlement-receipts.js';
import { readClanRivalRow } from '../clan/_clan-rival.js';
import { coastSectorName } from '../../shared/coast-world.js';
import { COAST_REMATCH_DEPOT_TILES } from '../../shared/coast-rematch-depots.js';
import {
    COAST_REMATCH_DEPOTS, COAST_REMATCH_FIBER, COAST_REMATCH_FIBER_ITEM, COAST_REMATCH_NOTICE_MS, COAST_REMATCH_OPEN_MS, COAST_REMATCH_ROW_TTL_SEC,
    coastRematchPhase, coastRematchWinner, parseCoastRematchFightSource,
    type CoastRematchSide, type CoastRematchView,
} from '../../shared/coast-rematch.js';

type Mark = { player: string; at: number };
type Depot = { raid?: Mark; supply?: Mark; defense?: Mark };
type Clan = { clan: string; clanSlug: string };

export type CoastRematch = {
    id: string;
    /** The Avenge the Clan run that opened it. */
    runId: string;
    sector: number;
    raiders: Clan;
    holders: Clan;
    createdAt: number;
    opensAt: number;
    closesAt: number;
    depots: Depot[];
    /** Hashed fight tokens already scored. */
    proofs: string[];
    settled?: { winner: CoastRematchSide; at: number };
    settlementReceipts?: unknown;
};

const ROW_TTL_SEC = COAST_REMATCH_ROW_TTL_SEC;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
export const coastRematchKey = (id: string) => `coast:rematch:${id}`;
const clanKey = (clanSlug: string) => `coast:rematch-clan:${clanSlug}`;
export const coastRematchRunKey = (runId: string) => `coast:rematch-run:${runId}`;
const INDEX_KEY = 'coast:rematch-index';
const proofOf = (token: string) => createHash('sha256').update(String(token)).digest('hex').slice(0, 24);
const marksOf = (row: CoastRematch) => ({
    raid: row.depots.filter((depot) => depot.raid).length,
    defense: row.depots.filter((depot) => depot.defense).length,
});

function cleanRow(value: unknown): CoastRematch | null {
    const row = value as CoastRematch | null;
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !Array.isArray(row.depots) || row.depots.length !== COAST_REMATCH_DEPOTS) return null;
    return { ...row, proofs: Array.isArray(row.proofs) ? row.proofs : [] };
}
export const readCoastRematch = async (id: string) => cleanRow(await kv.get(coastRematchKey(id)));

/** A clan keeps its last 12 rematches; the index of every open one keeps far more, so none is dropped before it closes. */
const CLAN_LIST_CAP = 12;
const INDEX_CAP = 500;
/** Keep the run's banner decision, scheduler, row and both map listings together. */
async function publishRematch(row: CoastRematch, runKey: string) {
    const keys = [INDEX_KEY, clanKey(row.raiders.clanSlug), clanKey(row.holders.clanSlug)];
    const lists = await Promise.all(keys.map(key => kv.get<string[]>(key)));
    const changes: KvCasOp[] = [
        { op: 'cas', key: coastRematchKey(row.id), expected: null, value: row, ex: ROW_TTL_SEC },
        { op: 'cas', key: runKey, expected: null, value: row.id, ex: ROW_TTL_SEC },
    ];
    for (const [i, key] of keys.entries()) {
        const previous = lists[i] ?? null;
        const cap = key === INDEX_KEY ? INDEX_CAP : CLAN_LIST_CAP;
        changes.push({ op: 'cas', key, expected: previous, value: [...(previous ?? []), row.id].slice(-cap),
            ...(key === INDEX_KEY ? {} : { ex: ROW_TTL_SEC }) });
    }
    if (!kv.compareSetMany || !(await kv.compareSetMany(changes))) {
        throw new Error('The rematch and both clan listings could not be saved together.');
    }
}
async function dropFromList(key: string, id: string) {
    await withKvLock(key, async () => {
        const ids = (await kv.get<string[]>(key)) ?? [];
        if (ids.includes(id)) await kv.set(key, ids.filter((entry) => entry !== id));
    }, lockOptions);
}

/** Write a clan notice to a clan record. Never throws. */
async function noticeTo(clan: string, notice: { id: string; title: string; body: string }, now: number) {
    try {
        const key = clanRecordKey(clan);
        await withKvLock(key, async () => {
            const record = await kv.get<Record<string, unknown>>(key);
            if (!record) return;
            const notices = Array.isArray(record.notices) ? record.notices as Array<Record<string, unknown>> : [];
            if (notices.some((entry) => entry?.id === notice.id)) return;
            await kv.set(key, { ...record, notices: [{ ...notice, type: 'clan', author: 'System', authorRole: 'System', createdAt: now, pinned: true }, ...notices].slice(0, 50) });
        }, lockOptions);
    } catch (error) {
        console.warn('[coast-rematch] notice failed', safeLogValue(String(error)));
    }
}

/**
 * Open the rematch for an Avenge the Clan run, when its rival took a contestable
 * coast sector from the clan. Safe to repeat: one rematch per run. Never throws.
 */
export async function openCoastRematchForRun(run: { runId: string; clan: string; rival?: string }, now = Date.now()): Promise<CoastRematch | null> {
    try {
        if (!run.rival) return null;
        const rival = await readClanRivalRow(run.clan, now);
        const sector = rival?.coastSector;
        if (!rival || rival.reason !== 'land' || clanBareSlug(rival.clan) !== clanBareSlug(run.rival) || !sector || !COAST_REMATCH_DEPOT_TILES[sector]) return null;
        const runKey = coastRematchRunKey(run.runId);
        const opened = await withKvLock(runKey, async () => {
            const existing = await kv.get<string>(runKey);
            if (existing) return null;
            const row: CoastRematch = {
                id: `crm-${randomBytes(12).toString('hex')}`,
                runId: run.runId, sector,
                raiders: { clan: run.clan, clanSlug: clanBareSlug(run.clan) },
                holders: { clan: rival.clan, clanSlug: clanBareSlug(rival.clan) },
                createdAt: now, opensAt: now + COAST_REMATCH_NOTICE_MS, closesAt: now + COAST_REMATCH_NOTICE_MS + COAST_REMATCH_OPEN_MS,
                depots: Array.from({ length: COAST_REMATCH_DEPOTS }, () => ({})), proofs: [],
            };
            // Removals also hold the index lock. Simultaneous runs must keep each other's listings.
            await withKvLock(INDEX_KEY, () => publishRematch(row, runKey), lockOptions);
            return row;
        }, lockOptions);
        if (!opened) return null;
        const place = coastSectorName(sector) ?? `Sector ${sector}`;
        await noticeTo(opened.raiders.clan, { id: `coast-rematch:${opened.id}`, title: `Rematch at ${place}`,
            body: `Three depots open at ${place} in a day, for two days. Beat the guard at each one. More depots taken than ${opened.holders.clan} defends wins their banner.` }, now);
        await noticeTo(opened.holders.clan, { id: `coast-rematch:${opened.id}`, title: `${opened.raiders.clan} want a rematch at ${place}`,
            body: `Three depots open at ${place} in a day, for two days. Deliver ${COAST_REMATCH_FIBER} binding fiber to a depot and beat the ambush there to defend it. Defend as many as they take, and your banner stays yours.` }, now);
        return opened;
    } catch (error) {
        console.warn('[coast-rematch] open failed', safeLogValue(String(error)));
        return null;
    }
}

/** True when a rematch decides this run's banner, so the finale does not hang it. */
export async function coastRematchDecidesBanner(runId: string): Promise<boolean> {
    return !!(await kv.get<string>(coastRematchRunKey(runId)));
}

/**
 * Close a rematch whose window has ended: record the winner, and when the
 * raiders win, hang the holders' banner on their trophy wall. Safe to repeat.
 */
export async function settleCoastRematch(id: string, now = Date.now()): Promise<CoastRematch | null> {
    const settled = await withKvLock(coastRematchKey(id), async () => {
        const row = await readCoastRematch(id);
        if (!row || row.settled || coastRematchPhase(row, now) !== 'closed') return row;
        const marks = marksOf(row);
        const next: CoastRematch = { ...row, settled: { winner: coastRematchWinner(marks.raid, marks.defense), at: now } };
        await kv.set(coastRematchKey(id), next, { ex: ROW_TTL_SEC });
        return next;
    }, lockOptions);
    if (!settled?.settled) return settled;
    if (settled.settled.winner === 'raiders') await hangBanner(settled);
    await dropFromList(INDEX_KEY, id);
    const marks = marksOf(settled);
    const place = coastSectorName(settled.sector) ?? `Sector ${settled.sector}`;
    const said = settled.settled.winner === 'raiders'
        ? `${settled.raiders.clan} took ${marks.raid} depots to ${marks.defense} defended. ${settled.holders.clan}'s banner hangs in their hall.`
        : `${settled.holders.clan} defended ${marks.defense} depots to ${marks.raid} taken, and kept their banner.`;
    for (const clan of [settled.raiders.clan, settled.holders.clan]) {
        await noticeTo(clan, { id: `coast-rematch-result:${settled.id}`, title: `The rematch at ${place} is over`, body: said }, settled.settled.at);
    }
    return settled;
}

/** The rival-banner trophy, the same entry Avenge the Clan's payout writes. Idempotent by run id. */
async function hangBanner(row: CoastRematch) {
    const key = clanRecordKey(row.raiders.clan);
    await withKvLock(key, async () => {
        const record = await kv.get<Record<string, unknown>>(key);
        if (!record) return;
        const trophies = Array.isArray(record.trophies) ? record.trophies as Array<Record<string, unknown>> : [];
        if (trophies.some((trophy) => trophy?.runId === row.runId)) return;
        const at = row.settled?.at ?? Date.now();
        await kv.set(key, { ...record, trophies: [{ kind: 'rival-banner', clan: row.holders.clan, runId: row.runId, at }, ...trophies].slice(0, 12) });
    }, lockOptions);
}

/** The scheduled pass: settle every rematch whose window has closed. */
export async function settleDueCoastRematches(now = Date.now()): Promise<string[]> {
    const done: string[] = [];
    for (const id of (await kv.get<string[]>(INDEX_KEY)) ?? []) {
        try {
            const row = await settleCoastRematch(id, now);
            if (!row) await dropFromList(INDEX_KEY, id);
            else if (row.settled) done.push(id);
        } catch (error) {
            console.warn('[coast-rematch] settle failed', safeLogValue(String(error)));
        }
    }
    return done;
}

// ── who may act ──────────────────────────────────────────────────────────────

async function clanOf(player: string, save?: Record<string, unknown> | null): Promise<string> {
    const record = save ?? await kv.get<Record<string, unknown>>(`save:${player}`);
    return String(((record?.character ?? {}) as Record<string, unknown>).clan ?? '').trim();
}
function sideOf(row: CoastRematch, clan: string): CoastRematchSide | null {
    const slug = clanBareSlug(clan);
    if (!slug) return null;
    if (slug === row.raiders.clanSlug) return 'raiders';
    return slug === row.holders.clanSlug ? 'holders' : null;
}

/** The rematches this player's clan is in, as their side sees them. Settles any that have closed. */
export async function coastRematchViews(playerName: string, now = Date.now()): Promise<CoastRematchView[]> {
    const player = safeName(playerName);
    const clan = await clanOf(player);
    if (!clan) return [];
    const ids = (await kv.get<string[]>(clanKey(clanBareSlug(clan)))) ?? [];
    const views: CoastRematchView[] = [];
    const names = new Map<string, string>();
    const nameOf = async (slug: string | undefined) => {
        if (!slug) return null;
        if (!names.has(slug)) {
            const save = await kv.get<Record<string, unknown>>(`save:${slug}`);
            names.set(slug, String(((save?.character ?? {}) as Record<string, unknown>).name ?? slug));
        }
        return names.get(slug)!;
    };
    for (const id of ids) {
        let row = await readCoastRematch(id);
        if (row && !row.settled && coastRematchPhase(row, now) === 'closed') row = await settleCoastRematch(id, now);
        const side = row ? sideOf(row, clan) : null;
        if (!row || !side) continue;
        // A settled rematch is shown for a day after it closed, then dropped from the board.
        if (row.settled && now - row.settled.at > 24 * 60 * 60_000) continue;
        const marks = marksOf(row);
        const tiles = COAST_REMATCH_DEPOT_TILES[row.sector] ?? [0, 0, 0];
        views.push({
            id: row.id, sector: row.sector, sectorName: coastSectorName(row.sector) ?? `Sector ${row.sector}`,
            raiders: row.raiders.clan, holders: row.holders.clan, side,
            phase: coastRematchPhase(row, now), opensAt: row.opensAt, closesAt: row.closesAt, now,
            depots: await Promise.all(row.depots.map(async (depot, index) => ({
                index, tile: tiles[index]!,
                raidedBy: await nameOf(depot.raid?.player), suppliedBy: await nameOf(depot.supply?.player), defendedBy: await nameOf(depot.defense?.player),
            }))),
            raidMarks: marks.raid, defenseMarks: marks.defense, winner: row.settled?.winner ?? null,
        });
    }
    return views;
}

/** Every sector with an open or announced rematch for this clan. */
export async function coastRematchSectorsFor(clan: string, now = Date.now()): Promise<number[]> {
    const slug = clanBareSlug(String(clan ?? ''));
    if (!slug) return [];
    const ids = (await kv.get<string[]>(clanKey(slug))) ?? [];
    const rows = await Promise.all(ids.map(readCoastRematch));
    const sectors = new Set<number>();
    for (const row of rows) {
        if (row && sideOf(row, clan) && !row.settled && coastRematchPhase(row, now) !== 'closed') sectors.add(row.sector);
    }
    return [...sectors];
}

export async function coastRematchSectorFor(clan: string, now = Date.now()): Promise<number | null> {
    return (await coastRematchSectorsFor(clan, now))[0] ?? null;
}

// ── the depot fights ─────────────────────────────────────────────────────────

/**
 * Whether this player may fight at this depot now, and who they face. Throws a
 * sentence the player can read; the fight route shows it as it is.
 */
export async function coastRematchFightStart(playerName: string, save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<{ name: string; statBonus: number; side: CoastRematchSide }> {
    const source = parseCoastRematchFightSource(sourceId);
    const row = source ? await readCoastRematch(source.rematchId) : null;
    if (!source || !row || row.sector !== sector) throw new Error('There is no rematch depot here.');
    const phase = coastRematchPhase(row, now);
    if (phase === 'notice') throw new Error('The depots are not open yet.');
    if (phase === 'closed' || row.settled) throw new Error('The rematch here is over.');
    const side = sideOf(row, await clanOf(safeName(playerName), save));
    if (!side) throw new Error('This rematch is between two other clans.');
    const depot = row.depots[source.depot]!;
    if (side === 'raiders') {
        if (depot.raid) throw new Error('Your clan has already taken this depot.');
        return { name: `${row.holders.clan} Depot Guard`, statBonus: 4, side };
    }
    if (depot.defense) throw new Error('Your clan has already defended this depot.');
    if (!depot.supply) throw new Error(`Deliver ${COAST_REMATCH_FIBER} binding fiber to this depot first.`);
    return { name: `${row.raiders.clan} Ambush`, statBonus: 4, side };
}

export type CoastRematchScore = { counted: boolean; reason?: string; side?: CoastRematchSide };

/** Count a depot fight the server has settled, once per fight token. Its depot keeps only its first mark. */
export async function recordCoastRematchWin(input: { playerName: string; sourceId: string; proofId: string; now?: number }): Promise<CoastRematchScore> {
    const source = parseCoastRematchFightSource(input.sourceId);
    if (!source) return { counted: false, reason: 'no-rematch' };
    const player = safeName(input.playerName);
    const clan = await clanOf(player);
    return withKvLock(coastRematchKey(source.rematchId), async (): Promise<CoastRematchScore> => {
        const now = input.now ?? Date.now();
        const row = await readCoastRematch(source.rematchId);
        if (!row) return { counted: false, reason: 'no-rematch' };
        const proof = proofOf(input.proofId);
        if (row.proofs.includes(proof)) return { counted: false, reason: 'replayed' };
        // The close is the close for both sides, as in a land contest a clan defends.
        if (row.settled || coastRematchPhase(row, now) !== 'open') return { counted: false, reason: 'closed' };
        const side = sideOf(row, clan);
        if (!side) return { counted: false, reason: 'not-in-rematch' };
        const depots = row.depots.map((depot) => ({ ...depot }));
        const depot = depots[source.depot]!;
        if (side === 'raiders') {
            if (depot.raid) return { counted: false, reason: 'taken', side };
            depot.raid = { player, at: now };
        } else {
            if (depot.defense) return { counted: false, reason: 'defended', side };
            if (!depot.supply) return { counted: false, reason: 'unsupplied', side };
            depot.defense = { player, at: now };
        }
        await kv.set(coastRematchKey(row.id), { ...row, depots, proofs: [...row.proofs, proof].slice(-200) }, { ex: ROW_TTL_SEC });
        return { counted: true, side };
    }, lockOptions);
}

// ── Hold Your Ground: supplying a depot ──────────────────────────────────────

export type CoastRematchSupply = { rematchId: string; depot: number; player: string; itemId: string; count: number };

/** The credit side lives with the other sagas (api/_save-debit-kinds.ts); re-exported for this module's callers. */
export { COAST_REMATCH_SUPPLY_SAGA };

/** A holder delivers binding fiber to a depot. Retry-safe by request id. */
export async function supplyCoastRematchDepot(input: { playerName: string; rematchId: unknown; depot: unknown; requestId: unknown; now?: number }) {
    const player = safeName(input.playerName), now = input.now ?? Date.now();
    const requestId = parseSettlementRequestId(input.requestId);
    const rematchId = String(input.rematchId ?? ''), depot = Number(input.depot);
    if (!requestId || !/^crm-[a-f0-9]{24}$/.test(rematchId) || !Number.isInteger(depot) || depot < 0 || depot >= COAST_REMATCH_DEPOTS) {
        throw new SaveDebitRefusal(400, 'Choose a depot, and keep the request id for a retry.');
    }
    const settled = await runSaveDebitSaga<Record<string, unknown>, CoastRematchSupply, Record<string, never>>({
        definition: COAST_REMATCH_SUPPLY_SAGA, playerName: player, requestId,
        identity: { rematchId, depot }, sharedKey: coastRematchKey(rematchId), resource: `item:${COAST_REMATCH_FIBER_ITEM}`, amount: COAST_REMATCH_FIBER,
        decide: ({ character, shared }) => {
            const row = cleanRow(shared);
            if (!row) return { ok: false, status: 404, error: 'That rematch is not on the board.' };
            const phase = coastRematchPhase(row, now);
            if (phase === 'notice') return { ok: false, status: 409, error: 'The depots are not open yet.' };
            if (phase === 'closed' || row.settled) return { ok: false, status: 409, error: 'The rematch is over.' };
            if (sideOf(row, String(character.clan ?? '')) !== 'holders') return { ok: false, status: 403, error: `Only ${row.holders.clan} supplies these depots.` };
            if (row.depots[depot]!.supply) return { ok: false, status: 409, error: 'That depot is already supplied. Beat the ambush there.' };
            if (countOwned(character, COAST_REMATCH_FIBER_ITEM) < COAST_REMATCH_FIBER) return { ok: false, status: 409, error: `You need ${COAST_REMATCH_FIBER} binding fiber in your pack.` };
            return {
                ok: true, character: removeOwned(character, COAST_REMATCH_FIBER_ITEM, COAST_REMATCH_FIBER),
                plan: { rematchId, depot, player, itemId: COAST_REMATCH_FIBER_ITEM, count: COAST_REMATCH_FIBER }, result: {},
            };
        },
        messages: {
            pending: 'Your fiber is recorded. Send the same delivery again to finish it.',
            refunded: 'The depot could not be reached. Your fiber was returned; deliver it again when ready.',
        },
    });
    return { character: settled.character, _saveVersion: settled._saveVersion, replayed: settled.replayed };
}
