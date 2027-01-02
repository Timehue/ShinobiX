/*
 * King of the Hill matches on The High Sill (shared/coast-hill.ts has the rules).
 *
 *   coast:hill:<id>              the match row
 *   coast:hill:open              ids of matches not yet over (challenged, scheduled, live)
 *   coast:hill:clan:<clanSlug>   a clan's recent match ids, for its view
 *
 * Every write to a match holds the match's own lock. The score moves only in
 * tickCoastHill, which reads the server's world presence: who of the eight
 * named players stands on the active hill. The scheduler ticks open matches
 * every two seconds, and reading a match ticks it too.
 *
 * The prize is the first harvest of the bonus deposit, the High Sill iron
 * ledge: each named player of the winning clan (both clans on a draw) takes it
 * once, standing at the ledge, within a day of the bell. It is a receipted save
 * write; nothing is paid from the client.
 */
import { recordEconomyTxn } from '../_economy.js';
import { createHash, randomBytes } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, clanRecordKey, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { onlineStore } from '../_realtime/online-store.js';
import { clanLeadershipRole } from '../clan/_leadership.js';
import { inventoryGrowthBlock } from '../_inventory-capacity.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave, type PlayerCharacter, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { grantCoastBrokerItem } from './_broker-shop.js';
import {
    HILLS, HILL_CHALLENGE_MS, HILL_DEPOSIT_ITEMS, HILL_DEPOSIT_TIDE_COINS, HILL_DEPOSIT_TILE, HILL_DEPOSIT_WINDOW_MS, HILL_MATCH_MS,
    HILL_NOTICE_MS, HILL_ROSTER, HILL_SECTOR, HILL_SIDES, activeHillIndex, freshHillScore, hillReachedWin, hillWinner, onHill,
    stepHill, tileDistance, type HillScore, type HillSide, type HillStatus,
} from '../../shared/coast-hill.js';

type Team = { clan: string; clanSlug: string; roster: string[] };
export type CoastHillMatch = {
    id: string;
    status: HillStatus;
    challenger: Team;
    defender: Team;
    createdAt: number;
    /** When an unanswered challenge lapses. */
    answerBy: number;
    startsAt?: number;
    endsAt?: number;
    lastTickAt?: number;
    score: HillScore;
    winner?: HillSide | 'draw';
    endedAt?: number;
    /** Who has taken the deposit harvest. */
    harvested: string[];
};

const OPEN_KEY = 'coast:hill:open';
export const coastHillKey = (id: string) => `coast:hill:${id}`;
const clanListKey = (clanSlug: string) => `coast:hill:clan:${clanSlug}`;
const ROW_TTL_SEC = 3 * 24 * 60 * 60;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const OPEN_STATUSES: readonly HillStatus[] = ['challenged', 'scheduled', 'live'];

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });

async function dropFromList(key: string, id: string) {
    await withKvLock(key, async () => {
        const ids = (await kv.get<string[]>(key)) ?? [];
        if (ids.includes(id)) await kv.set(key, ids.filter((entry) => entry !== id));
    }, lockOptions);
}

/** Write a pinned clan notice. Never throws. */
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
        console.warn('[coast-hill] notice failed', safeLogValue(String(error)));
    }
}

const readMatch = async (id: string) => {
    const row = await kv.get<CoastHillMatch>(coastHillKey(id));
    return row && typeof row === 'object' && typeof row.id === 'string' && row.challenger && row.defender ? row : null;
};

async function playerClan(slug: string): Promise<{ name: string; slug: string; record: Record<string, unknown> } | null> {
    const name = String((await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`))?.character?.clan ?? '').trim();
    if (!name) return null;
    const record = await kv.get<Record<string, unknown>>(clanRecordKey(name));
    return record ? { name: String(record.name ?? name), slug: clanBareSlug(String(record.name ?? name)), record } : null;
}

const memberSlugs = (record: Record<string, unknown>) =>
    (Array.isArray(record.members) ? record.members : []).map((member) => safeName(String((member as Record<string, unknown>)?.name ?? ''))).filter(Boolean);

/** Four distinct members of the clan, as slugs, or why not. */
function cleanRoster(record: Record<string, unknown>, raw: unknown): string[] | Refusal {
    if (!Array.isArray(raw)) return refuse(400, 'bad-roster', `Name ${HILL_ROSTER} clan members.`);
    const roster = [...new Set(raw.map((name) => safeName(String(name ?? ''))).filter(Boolean))];
    if (roster.length !== HILL_ROSTER) return refuse(400, 'bad-roster', `Name ${HILL_ROSTER} different clan members.`);
    const members = new Set(memberSlugs(record));
    const outsider = roster.find((slug) => !members.has(slug));
    if (outsider) return refuse(400, 'not-member', 'Every named player must be in your clan.');
    return roster;
}

async function leaderClan(slug: string): Promise<{ name: string; slug: string; record: Record<string, unknown> } | Refusal> {
    const clan = await playerClan(slug);
    if (!clan) return refuse(403, 'no-clan', 'You are not in a clan.');
    const role = clanLeadershipRole(clan.record, slug);
    if (role !== 'founder' && role !== 'leader') return refuse(403, 'not-leader', "Only the clan's founder or a leader can do that.");
    return clan;
}

async function clanHasOpenMatch(ids: string[] | null, now: number): Promise<boolean> {
    if (!ids?.length) return false;
    const matches = await kv.mget<CoastHillMatch[]>(...ids.map(coastHillKey));
    return matches.some(row => row && OPEN_STATUSES.includes(row.status)
        && (row.status === 'challenged' ? now < row.answerBy : now < (row.endsAt ?? Infinity)));
}

/** A clan can be on either side of an invitation. Publish both lists and the
 * scheduler entry with the match, so a partial write cannot strand either side. */
async function reserveHillMatch(match: CoastHillMatch): Promise<Refusal | null> {
    return withKvLock(OPEN_KEY, async () => {
        const ownKey = clanListKey(match.challenger.clanSlug);
        const targetKey = clanListKey(match.defender.clanSlug);
        const [own, target, open] = await Promise.all([ownKey, targetKey, OPEN_KEY].map(key => kv.get<string[]>(key)));
        if (await clanHasOpenMatch(own ?? null, match.createdAt)) return refuse(409, 'busy', 'Your clan already has a hill challenge open.');
        if (await clanHasOpenMatch(target ?? null, match.createdAt)) return refuse(409, 'target-busy', 'That clan already has a hill challenge open.');
        const recent = (key: string, ids?: string[] | null) => ({
            op: 'cas' as const, key, expected: ids ?? null, value: [...(ids ?? []), match.id].slice(-20), ex: ROW_TTL_SEC,
        });
        if (!kv.compareSetMany || !await kv.compareSetMany([
            { op: 'cas', key: coastHillKey(match.id), expected: null, value: match, ex: ROW_TTL_SEC },
            recent(ownKey, own), recent(targetKey, target),
            // Only history is capped. Every ongoing match must still be scored.
            { op: 'cas', key: OPEN_KEY, expected: open ?? null, value: [...(open ?? []), match.id] },
        ])) return refuse(409, 'challenge-changed', 'The hill challenges changed. Try again.');
        return null;
    }, lockOptions);
}

/** A founder or leader challenges another clan and names four members. */
export async function challengeCoastHill(slug: string, input: { clan: unknown; roster: unknown }, now = Date.now()): Promise<{ ok: true; match: CoastHillMatch } | Refusal> {
    const own = await leaderClan(slug);
    if ('ok' in own) return own;
    const targetName = String(input.clan ?? '').trim();
    const target = targetName ? await kv.get<Record<string, unknown>>(clanRecordKey(targetName)) : null;
    if (!target) return refuse(404, 'no-such-clan', 'No clan goes by that name.');
    const targetSlug = clanBareSlug(String(target.name ?? targetName));
    if (targetSlug === own.slug) return refuse(400, 'same-clan', 'Your clan cannot challenge itself.');
    const roster = cleanRoster(own.record, input.roster);
    if (!Array.isArray(roster)) return roster;
    const match: CoastHillMatch = {
        id: `chm-${randomBytes(12).toString('hex')}`,
        status: 'challenged',
        challenger: { clan: own.name, clanSlug: own.slug, roster },
        defender: { clan: String(target.name ?? targetName), clanSlug: targetSlug, roster: [] },
        createdAt: now, answerBy: now + HILL_CHALLENGE_MS, score: freshHillScore(), harvested: [],
    };
    const refusal = await reserveHillMatch(match);
    if (refusal) return refusal;
    await noticeTo(match.defender.clan, { id: `coast-hill:${match.id}`, title: `${own.name} challenge you to King of the Hill`,
        body: `${own.name} want to fight for the hills on The High Sill. Your founder or a leader has 30 minutes to accept and name four members. The match starts ten minutes after that.` }, now);
    hillTickHint(now);
    return { ok: true, match };
}

/** The challenged clan's founder or a leader answers. */
export async function answerCoastHill(slug: string, input: { id: unknown; accept: boolean; roster?: unknown }, now = Date.now()): Promise<{ ok: true; match: CoastHillMatch } | Refusal> {
    const own = await leaderClan(slug);
    if ('ok' in own) return own;
    const id = String(input.id ?? '');
    const roster = input.accept ? cleanRoster(own.record, input.roster) : [];
    if (!Array.isArray(roster)) return roster;
    const result = await withKvLock(coastHillKey(id), async () => {
        const row = await readMatch(id);
        if (!row || row.defender.clanSlug !== own.slug) return refuse(404, 'no-challenge', 'Your clan has no such challenge.');
        if (row.status !== 'challenged' || now >= row.answerBy) return refuse(409, 'closed', 'That challenge is no longer open.');
        const next: CoastHillMatch = input.accept
            ? { ...row, status: 'scheduled', defender: { ...row.defender, roster }, startsAt: now + HILL_NOTICE_MS, endsAt: now + HILL_NOTICE_MS + HILL_MATCH_MS }
            : { ...row, status: 'declined', endedAt: now };
        await kv.set(coastHillKey(id), next, { ex: ROW_TTL_SEC });
        return { ok: true as const, match: next };
    }, lockOptions);
    if (!result.ok) return result;
    if (result.match.status !== 'scheduled') await dropFromList(OPEN_KEY, id);
    const body = result.match.status === 'scheduled'
        ? `${result.match.defender.clan} accepted. The match on The High Sill starts in ten minutes. Named players: stand on the active hill.`
        : `${result.match.defender.clan} declined the challenge.`;
    await noticeTo(result.match.challenger.clan, { id: `coast-hill-answer:${id}`, title: 'King of the Hill', body }, now);
    hillTickHint(now);
    return result;
}

/** The challenging clan's founder or a leader withdraws an unanswered challenge. */
export async function cancelCoastHill(slug: string, idRaw: unknown, now = Date.now()): Promise<{ ok: true; match: CoastHillMatch } | Refusal> {
    const own = await leaderClan(slug);
    if ('ok' in own) return own;
    const id = String(idRaw ?? '');
    const result = await withKvLock(coastHillKey(id), async () => {
        const row = await readMatch(id);
        if (!row || row.challenger.clanSlug !== own.slug) return refuse(404, 'no-challenge', 'Your clan has no such challenge.');
        if (row.status !== 'challenged') return refuse(409, 'closed', 'Only an unanswered challenge can be withdrawn.');
        const next: CoastHillMatch = { ...row, status: 'cancelled', endedAt: now };
        await kv.set(coastHillKey(id), next, { ex: ROW_TTL_SEC });
        return { ok: true as const, match: next };
    }, lockOptions);
    if (result.ok) await dropFromList(OPEN_KEY, id);
    return result;
}

export type HillPresence = (rosters: Record<HillSide, string[]>, now: number) => Array<{ slug: string; tile: number | undefined }>;

// A sector list can still contain a departure tile. Read each named player
// directly so completed trips settle and travelers cannot stand at either end.
function standingOnSill(slug: string, now: number) {
    const player = onlineStore.get(slug, now);
    if (!player || player.sector !== HILL_SECTOR || (player.travelingUntil ?? 0) > now || player.tile === undefined) return null;
    return { sector: player.sector, tile: player.tile };
}

const livePresence: HillPresence = (rosters, now) => {
    const named = new Set([...rosters.challenger, ...rosters.defender]);
    const standing: { slug: string; tile: number }[] = [];
    for (const slug of named) {
        const position = standingOnSill(slug, now);
        if (position) standing.push({ slug, tile: position.tile });
    }
    return standing;
};

/** Move a match forward to `now`. Safe to call often and from anywhere. */
export async function tickCoastHill(id: string, now = Date.now(), presence: HillPresence = livePresence): Promise<CoastHillMatch | null> {
    const before = await readMatch(id);
    if (!before) return null;
    if (!OPEN_STATUSES.includes(before.status)) return before;
    const after = await withKvLock(coastHillKey(id), async () => {
        let row = await readMatch(id);
        if (!row || !OPEN_STATUSES.includes(row.status)) return row;
        if (row.status === 'challenged') {
            if (now < row.answerBy) return row;
            row = { ...row, status: 'expired', endedAt: now };
        } else {
            if (row.status === 'scheduled') {
                if (now < row.startsAt!) return row;
                row = { ...row, status: 'live', lastTickAt: row.startsAt };
            }
            const startsAt = row.startsAt!, endsAt = row.endsAt!;
            const until = Math.min(now, endsAt);
            const last = row.lastTickAt ?? startsAt;
            if (until > last) {
                const current = row;
                const standing = presence({ challenger: current.challenger.roster, defender: current.defender.roster }, now);
                const hill = activeHillIndex(until - startsAt);
                const present = Object.fromEntries(HILL_SIDES.map((side) => [side,
                    standing.filter((player) => current[side].roster.includes(player.slug) && onHill(HILLS[hill]!, player.tile)).length])) as Record<HillSide, number>;
                // A step that crosses into the next hill's window only counts from the change.
                const boundary = startsAt + hill * (HILL_MATCH_MS / HILLS.length);
                const from = hill !== row.score.hill ? Math.max(last, boundary) : last;
                row = { ...row, score: stepHill(row.score, hill, present, until - from), lastTickAt: until };
            }
            if (hillReachedWin(row.score) || now >= endsAt) row = { ...row, status: 'done', winner: hillWinner(row.score), endedAt: Math.min(now, endsAt) };
        }
        await kv.set(coastHillKey(id), row, { ex: ROW_TTL_SEC });
        return row;
    }, lockOptions);
    if (after && !OPEN_STATUSES.includes(after.status)) {
        await dropFromList(OPEN_KEY, id);
        if (after.status === 'done') {
            const scored = after.score.points.challenger + after.score.points.defender > 0;
            const line = !scored
                ? 'Nobody held a hill on The High Sill, so the match ended with no score. The iron ledge stays shut.'
                : after.winner === 'draw'
                ? `The match on The High Sill ended level, ${after.score.points.challenger} to ${after.score.points.defender}. The deposit is open to the named players of both clans for a day.`
                : `${after[after.winner!].clan} won on The High Sill, ${after.score.points[after.winner!]} to ${after.score.points[after.winner === 'challenger' ? 'defender' : 'challenger']}. Their named players take the first harvest of the iron ledge.`;
            for (const side of HILL_SIDES) await noticeTo(after[side].clan, { id: `coast-hill-result:${id}`, title: 'King of the Hill result', body: line }, now);
        }
    }
    return after;
}

// The scheduler asks often; most of the time nothing is open. The open list is
// only read when a match may be running, or every 30 seconds otherwise.
let nextIdleCheckAt = 0;
function hillTickHint(now: number) { nextIdleCheckAt = Math.min(nextIdleCheckAt, now); }

/** Move every open match forward. Never throws. */
export async function tickCoastHills(now = Date.now(), presence: HillPresence = livePresence): Promise<void> {
    if (now < nextIdleCheckAt) return;
    try {
        const ids = (await kv.get<string[]>(OPEN_KEY)) ?? [];
        if (!ids.length) { nextIdleCheckAt = now + 30_000; return; }
        nextIdleCheckAt = 0;
        for (const id of ids) {
            try {
                const row = await tickCoastHill(id, now, presence);
                if (!row || !OPEN_STATUSES.includes(row.status)) await dropFromList(OPEN_KEY, id);
            } catch (error) {
                console.warn('[coast-hill] match tick failed', safeLogValue(String(error)));
            }
        }
    } catch (error) {
        console.warn('[coast-hill] tick failed', safeLogValue(String(error)));
    }
}

/**
 * Which deposit harvests a player may take: matches their side won or drew, within the window.
 * A match nobody scored in was never played, so it opens no deposit: otherwise two
 * clans could book empty matches against each other and both collect.
 */
const harvestSide = (row: CoastHillMatch, slug: string): HillSide | null => {
    if (row.status !== 'done' || !row.winner) return null;
    if (row.score.points.challenger + row.score.points.defender <= 0) return null;
    const side = HILL_SIDES.find((entry) => row[entry].roster.includes(slug));
    if (!side) return null;
    return row.winner === 'draw' || row.winner === side ? side : null;
};

const hillDayKey = (slug: string, now: number) => 'coast:hill:paid:' + slug + ':' + new Date(now).toISOString().slice(0, 10);
const sameUtcDay = (a: number, b: number) => Math.floor(a / 86_400_000) === Math.floor(b / 86_400_000);

/** Take the first harvest of the iron ledge, standing at it. Once per player per match, and once a day. */
export async function harvestCoastHillDeposit(slug: string, idRaw: unknown, now = Date.now(), at: { sector: number; tile: number } | null = null): Promise<{ ok: true; items: typeof HILL_DEPOSIT_ITEMS; tideCoins: number; replayed: boolean; character: PlayerCharacter; _saveVersion: number } | Refusal> {
    const id = String(idRaw ?? '');
    const row = await readMatch(id);
    if (!row || !harvestSide(row, slug)) return refuse(404, 'no-harvest', 'You have no deposit harvest from that match.');
    if (now > (row.endedAt ?? 0) + HILL_DEPOSIT_WINDOW_MS) return refuse(409, 'lapsed', 'The harvest lapsed a day after the match ended.');
    const where = at ?? standingOnSill(slug, now);
    if (!where || where.sector !== HILL_SECTOR || !Number.isInteger(where.tile) || where.tile < 0 || tileDistance(where.tile, HILL_DEPOSIT_TILE) > 2) {
        return refuse(409, 'not-at-deposit', 'Walk to the High Sill iron ledge to take the harvest.');
    }
    const receiptId = `coast-hill-harvest-${createHash('sha256').update(`${slug}:${id}`).digest('hex').slice(0, 40)}`;
    const fingerprint = `coast-hill-harvest:${id}`;
    // The match a player was last paid for today (UTC). Held under its own lock, so two matches cannot both pay.
    const dayKey = hillDayKey(slug, now);
    return withKvLock(coastHillKey(id), () => withKvLock(dayKey, async () => {
        const paidFor = await kv.get<string>(dayKey);
        const fresh = await readMatch(id);
        if (!fresh || !harvestSide(fresh, slug)) return refuse(404, 'no-harvest', 'You have no deposit harvest from that match.');
        const out: { refused: Refusal | null } = { refused: null };
        const stop = (why: Refusal): PlayerSaveMutation<never> => { out.refused = why; return { ok: false, status: why.status, error: why.error }; };
        const taken = fresh.harvested.includes(slug);
        const saved = await mutatePlayerSave<{ replayed: boolean; settledAt: number }>(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, receiptId, fingerprint);
            if (seen.status === 'replay') return { ok: true, character, write: false, value: { replayed: true, settledAt: seen.receipt.settledAt } };
            if (seen.status !== 'fresh') return stop(refuse(409, 'request-conflict', 'The harvest receipt could not be read.'));
            // The match row says it was taken, but the save's receipt has rolled off: never grant it twice.
            if (taken || paidFor === id) return stop(refuse(409, 'already-harvested', 'You already took this harvest.'));
            // Older saves may have committed a harvest before its daily marker was written.
            if (paidFor || seen.receipts.some(r => r.fingerprint.startsWith('coast-hill-harvest:') && sameUtcDay(r.settledAt, now))) {
                return stop(refuse(409, 'daily-paid', 'The ledge pays once a day. You already took today’s harvest.'));
            }
            let paid: PlayerCharacter = character;
            for (const { itemId, count } of HILL_DEPOSIT_ITEMS) {
                const granted = grantCoastBrokerItem(paid, itemId, count);
                if (!granted.ok) return stop(refuse(granted.status, granted.errorCode, granted.error));
                paid = granted.character;
            }
            paid = { ...paid, tideCoins: Math.max(0, Math.floor(Number(paid.tideCoins) || 0)) + HILL_DEPOSIT_TIDE_COINS };
            const grew = inventoryGrowthBlock(character, paid);
            if (grew) return stop(refuse(grew.status, grew.reason, grew.error));
            return {
                ok: true, value: { replayed: false, settledAt: now },
                character: appendSettlementReceipt(paid, seen.receipts, {
                    requestId: receiptId, fingerprint, value: { matchId: id }, settledAt: now,
                }),
                atomicProof: {
                    key: dayKey, expected: null, value: id, ex: 2 * 24 * 60 * 60,
                    additionalOps: [{ op: 'cas', key: coastHillKey(id), expected: fresh,
                        value: { ...fresh, harvested: [...fresh.harvested, slug] }, ex: ROW_TTL_SEC }],
                },
            };
        });
        if (!saved.ok) return out.refused ?? refuse(saved.status, saved.code ?? 'save-failed', saved.error);
        if (!saved.value.replayed) void recordEconomyTxn({ txnId: receiptId, player: slug, currency: 'tideCoins', delta: HILL_DEPOSIT_TIDE_COINS, source: 'coast.hill', balanceAfter: Number(saved.character.tideCoins) || 0 }, { list: false });
        if (saved.value.replayed) {
            // Repair a legacy partial write without spending a later day's harvest.
            if (!paidFor && sameUtcDay(saved.value.settledAt, now)) await kv.set(dayKey, id, { ex: 2 * 24 * 60 * 60, nx: true });
            if (!taken) await kv.set(coastHillKey(id), { ...fresh, harvested: [...fresh.harvested, slug] }, { ex: ROW_TTL_SEC });
        }
        return { ok: true as const, items: HILL_DEPOSIT_ITEMS, tideCoins: HILL_DEPOSIT_TIDE_COINS, replayed: saved.value.replayed, character: saved.character, _saveVersion: saved._saveVersion };
    }, lockOptions), lockOptions);
}

export type CoastHillView = {
    clan: { name: string; canLead: boolean; members: string[] } | null;
    matches: Array<{
        id: string; status: HillStatus; side: HillSide; you: boolean;
        clans: Record<HillSide, string>; rosters: Record<HillSide, string[]>;
        answerBy: number; startsAt?: number; endsAt?: number;
        points: Record<HillSide, number>; hill: { name: string; index: number } | null; holder: HillSide | null;
        winner?: HillSide | 'draw'; harvest: 'open' | 'taken' | 'daily-paid' | null;
    }>;
    rule: { roster: number; deposit: { items: typeof HILL_DEPOSIT_ITEMS; tideCoins: number } };
};

/** The caller's clan's hill matches, moved forward first. */
export async function coastHillView(slug: string, now = Date.now()): Promise<CoastHillView> {
    const clan = await playerClan(slug);
    const rule = { roster: HILL_ROSTER, deposit: { items: HILL_DEPOSIT_ITEMS, tideCoins: HILL_DEPOSIT_TIDE_COINS } };
    if (!clan) return { clan: null, matches: [], rule };
    const role = clanLeadershipRole(clan.record, slug);
    const canLead = role === 'founder' || role === 'leader';
    const members = canLead ? (Array.isArray(clan.record.members) ? clan.record.members : []).map((member) => String((member as Record<string, unknown>)?.name ?? '')).filter(Boolean) : [];
    const ids = ((await kv.get<string[]>(clanListKey(clan.slug))) ?? []).slice(-6).reverse();
    const matches: CoastHillView['matches'] = [];
    const paidFor = ids.length ? await kv.get<string>(hillDayKey(slug, now)) : null;
    for (const id of ids) {
        const row = await tickCoastHill(id, now);
        if (!row) continue;
        if (!OPEN_STATUSES.includes(row.status) && now > (row.endedAt ?? row.createdAt) + HILL_DEPOSIT_WINDOW_MS) continue;
        const side: HillSide = row.challenger.clanSlug === clan.slug ? 'challenger' : 'defender';
        const live = row.status === 'live' && row.startsAt !== undefined;
        const index = live ? activeHillIndex(Math.min(now, row.endsAt!) - row.startsAt!) : null;
        const canHarvest = harvestSide(row, slug) !== null && now <= (row.endedAt ?? 0) + HILL_DEPOSIT_WINDOW_MS;
        matches.push({
            id: row.id, status: row.status, side, you: row[side].roster.includes(slug),
            clans: { challenger: row.challenger.clan, defender: row.defender.clan },
            rosters: { challenger: row.challenger.roster, defender: row.defender.roster },
            answerBy: row.answerBy, startsAt: row.startsAt, endsAt: row.endsAt,
            points: row.score.points, hill: index === null ? null : { name: HILLS[index]!.name, index }, holder: live ? row.score.holder : null,
            ...(row.winner ? { winner: row.winner } : {}),
            harvest: !canHarvest ? null : row.harvested.includes(slug) || paidFor === id ? 'taken' : paidFor ? 'daily-paid' : 'open',
        });
    }
    return { clan: { name: clan.name, canLead, members }, matches, rule };
}
