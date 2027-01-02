/**
 * What a closed Catacombs run pays (owner rulings of 2026-12-04).
 *
 *   "1 shard per 10 points"   Hollow Shards, from the points a member holds
 *                             when the run ends.
 *   "Paid nothing"            a member who left the run early.
 *   "under a weekly cap"      the plan's words; the number is a draft (below).
 *
 * The points are the server's own count (bosses, mobs, knockouts), so nothing
 * here reads a number from a browser. The credit and its receipt are one save
 * write (`serverSettlementReceipts`), so paying a run twice pays once. The
 * member's row then records what was paid, for the summary the party is shown.
 *
 * Closing a run also frees what its fights still hold: battle leases, Tower
 * invites, and any mob that was standing over a member.
 */
import { createHash } from 'node:crypto';
import { clanPointWeekKey } from '../_clan-points.js';
import { recordEconomyTxn } from '../_economy.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { releaseTowerBattleLeases } from '../towers/_battle-lease.js';
import { clearTowerInvite } from '../towers/_tower-store.js';
import { safeName } from '../_utils.js';
import { abandonCatacombsFight } from './_fight-close.js';
import {
    catacombsDepsOf,
    catacombsMemberKey,
    editCatacombsMember,
    editCatacombsRun,
    type CatacombsDeps,
    type CatacombsMemberRow,
    type CatacombsRun,
} from './_run.js';

export const CATACOMBS_POINTS_PER_SHARD = 10;
/**
 * The most one run pays a member (plan, section 6; owner 2026-12-04: "Keep 150
 * total"). It is what the ten bosses of a run are worth to a fighter in all of
 * them. Mobs return every five minutes, so without it the total had no top.
 */
export const CATACOMBS_SHARDS_MAX = 150;
export const catacombsShardsFor = (points: number) => Math.min(CATACOMBS_SHARDS_MAX, Math.max(0, Math.floor((Number(points) || 0) / CATACOMBS_POINTS_PER_SHARD)));

const receiptId = (runId: string, slug: string) => `catacombs-${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 40)}`;

/**
 * Owner ruling 2026-12-04: 2,100, which is two runs a day at the 150 top. So
 * every honest run pays in full; the cap only bounds what a fault could pay
 * one player in an ISO week (the week clan points use).
 */
export const CATACOMBS_WEEKLY_SHARDS = 2_100;
/** The week of a member whose clan holds a Catacombs pass: three runs a day at the 150 top. */
export const CATACOMBS_PASS_WEEKLY_SHARDS = 3_150;
const WEEK_ROW_TTL_SEC = 21 * 24 * 60 * 60;

/** A player's week: what the Catacombs has paid them, and how much of it each run was allowed. */
type CatacombsWeekRow = { paid: number; runs: Record<string, number>; /** Set once a run under a pass has counted in this week. */ cap?: number };
const weekRow = (value: unknown): CatacombsWeekRow => {
    const row = value as Partial<CatacombsWeekRow> | null;
    return { paid: Math.max(0, Math.floor(Number(row?.paid) || 0)), runs: row?.runs && typeof row.runs === 'object' ? { ...row.runs } : {},
        ...(row?.cap === CATACOMBS_PASS_WEEKLY_SHARDS ? { cap: CATACOMBS_PASS_WEEKLY_SHARDS } : {}) };
};
/**
 * The week a run counts in is the week it closed, not the week it was paid, so
 * a payout tried again after midnight on Sunday reads the same row.
 */
export const catacombsWeekKey = (slug: string, run: Pick<CatacombsRun, 'settledAt' | 'endsAt'>) =>
    `catacombs-week:${safeName(slug)}:${clanPointWeekKey(new Date(run.settledAt ?? run.endsAt))}`;

/**
 * Take this run's share of a player's week: `shards`, or what is left under
 * the cap. The row remembers the number by run, so a payout tried again is
 * allowed exactly what it was allowed the first time. The payout's receipt is
 * sealed on that number and would not match another.
 */
async function reserveCatacombsWeek(run: CatacombsRun, slug: string, shards: number, deps: CatacombsDeps): Promise<number> {
    const { kv, lock } = catacombsDepsOf(deps);
    const key = catacombsWeekKey(slug, run);
    return lock(key, async () => {
        const row = weekRow(await kv.get(key));
        const before = row.runs[run.id];
        if (typeof before === 'number') return before;
        // A week that has held a run under the clan's pass keeps the wider cap, so the
        // order the week's runs are paid in never changes what an honest run gets.
        const cap = run.pass || row.cap ? CATACOMBS_PASS_WEEKLY_SHARDS : CATACOMBS_WEEKLY_SHARDS;
        const allowed = Math.max(0, Math.min(shards, cap - row.paid));
        const next = { paid: row.paid + allowed, runs: { ...row.runs, [run.id]: allowed }, ...(cap === CATACOMBS_PASS_WEEKLY_SHARDS ? { cap } : {}) };
        if ((await kv.set(key, next, { ex: WEEK_ROW_TTL_SEC })) === null) {
            throw new Error(`Catacombs write rejected: ${key}`);
        }
        return allowed;
    }, { failClosed: true });
}

/** Give a run's share of the week back: the save it was for is gone, so nothing was paid. */
async function releaseCatacombsWeek(run: CatacombsRun, slug: string, deps: CatacombsDeps): Promise<void> {
    const { kv, lock } = catacombsDepsOf(deps);
    const key = catacombsWeekKey(slug, run);
    await lock(key, async () => {
        const row = weekRow(await kv.get(key));
        const held = row.runs[run.id];
        if (typeof held !== 'number') return;
        delete row.runs[run.id];
        const next = { paid: Math.max(0, row.paid - held), runs: row.runs, ...(row.cap ? { cap: row.cap } : {}) };
        if ((await kv.set(key, next, { ex: WEEK_ROW_TTL_SEC })) === null) throw new Error(`Catacombs write rejected: ${key}`);
    }, { failClosed: true });
}

/** `withheld` is set only when the weekly cap cut the payout: the shards it kept back. */
export type CatacombsPayout = { points: number; shards: number; left: boolean; withheld?: number };

/** Pay one member of a settled run. Safe to repeat. */
export async function payCatacombsMember(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}): Promise<CatacombsPayout | null> {
    const { kv, now } = catacombsDepsOf(deps);
    if (run.status !== 'settled') return null;
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!member) return null;
    if (member.paid) {
        return { points: member.points ?? 0, shards: member.paid.shards, left: !!member.leftAt, ...(member.paid.withheld ? { withheld: member.paid.withheld } : {}) };
    }
    const points = member.points ?? 0;
    const earned = member.leftAt ? 0 : catacombsShardsFor(points);
    // The weekly cap is taken before the save is written, so the save is credited the capped number.
    let shards = earned > 0 ? await reserveCatacombsWeek(run, slug, earned, deps) : 0;
    let withheld = earned - shards;
    if (shards > 0) {
        const requestId = receiptId(run.id, slug);
        const fingerprint = `catacombs:${run.id}:${shards}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') return { ok: true as const, write: false, character, value: null as number | null };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The Catacombs payout receipt could not be read.' };
            const credited = { ...character, hollowShards: Math.max(0, Math.floor(Number(character.hollowShards) || 0)) + shards };
            return { ok: true as const, value: credited.hollowShards as number | null, character: appendSettlementReceipt(credited, seen.receipts,
                { requestId, fingerprint, value: { hollowShards: shards }, settledAt: now() }) };
        });
        // A save that is gone has nobody to pay; anything else is tried again by the next caller or the sweep.
        // The ledger line for a fresh credit; a replayed payout wrote its line the first time.
        if (saved.ok && saved.value !== null) {
            void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'hollowShards', delta: shards, source: 'catacombs.run', balanceAfter: saved.value }, { list: false });
        }
        if (!saved.ok && saved.code !== 'save-not-found' && saved.code !== 'character-not-found') throw new Error(`Catacombs payout failed for ${slug}: ${saved.error}`);
        if (!saved.ok) {
            // Nothing was credited, so the record says so and the week gets its share back.
            await releaseCatacombsWeek(run, slug, deps);
            shards = 0;
            withheld = 0;
        }
    }
    await editCatacombsMember(run.id, slug, (row) => row.paid ? null : { ...row, paid: { shards, at: now(), ...(withheld > 0 ? { withheld } : {}) } }, deps);
    return { points, shards, left: !!member.leftAt, ...(withheld > 0 ? { withheld } : {}) };
}

/**
 * End the fights a closed run still holds, and free their leases and invites.
 * A fight still being played ends as a loss, so its session cannot go on
 * holding its fighters after the run is gone. Safe to repeat.
 */
export async function releaseCatacombsFights(run: CatacombsRun): Promise<void> {
    for (const boss of Object.values(run.bosses ?? {})) {
        const call = boss.call;
        if (!call?.fightRunId) continue;
        await abandonCatacombsFight(call.fightRunId, call.joined);
        for (const name of call.joined) await clearTowerInvite(name).catch(() => undefined);
    }
    for (const state of Object.values(run.mobs?.state ?? {})) {
        if (state.by && state.fight?.kind === 'combat') await abandonCatacombsFight(state.fight.id, state.joined ?? [state.by]);
    }
}

/**
 * A member who leaves lets go of the mob that held them. If they were its only
 * fighter it walks its road again; if teammates are in the fight it goes on
 * without them.
 */
export async function releaseCatacombsMemberFights(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}): Promise<void> {
    const { kv } = catacombsDepsOf(deps);
    const member = await kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, slug));
    if (!member) return;
    if (member.fightRunId) {
        const fightRunId = member.fightRunId;
        // The last fighter still in the run is leaving: the fight ends as a loss now, so the boss
        // is free for the teammates who stayed. The next poll of the run counts it.
        const call = Object.values(run.bosses ?? {}).find((boss) => boss.call?.fightRunId === fightRunId)?.call;
        const others = (call?.joined ?? []).filter((name) => name !== slug);
        const rows = await Promise.all(others.map((name) => kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, name))));
        if (call && rows.every((row) => !row || !!row.leftAt)) await abandonCatacombsFight(fightRunId, call.joined);
        else await releaseTowerBattleLeases(fightRunId, [slug]).catch(() => undefined);
        await clearTowerInvite(slug).catch(() => undefined);
    }
    const mobId = member.mobId;
    if (!mobId) return;
    const fight = await editCatacombsRun<{ id: string; last: boolean } | null>(run.id, (current) => {
        const state = current.mobs?.state[mobId];
        const fighters = state?.by ? state.joined ?? [state.by] : [];
        if (!state || !fighters.includes(slug)) return { run: null, value: null };
        const rest = fighters.filter((name) => name !== slug);
        const next = { ...current.mobs!.state };
        // The last fighter gone: the mob is free. Otherwise the first teammate left is the one it holds.
        if (!rest.length || state.fight?.kind === 'card' || state.fight?.kind === 'pet') delete next[mobId];
        else next[mobId] = { ...state, by: rest[0]!, joined: rest };
        return { run: { ...current, mobs: { specs: current.mobs!.specs, state: next } }, value: state.fight?.kind === 'combat' ? { id: state.fight.id, last: !rest.length } : null };
    }, deps);
    // Alone in the fight: it ends as a loss, and the items spent in it still come off the save.
    if (fight?.last) await abandonCatacombsFight(fight.id, [slug]);
    else if (fight) await releaseTowerBattleLeases(fight.id, [slug]).catch(() => undefined);
    await editCatacombsMember(run.id, slug, (row) => {
        if (!row.mobId && !row.fightRunId) return null;
        const { mobId: _mob, fightRunId: _fight, ...free } = row;
        return free;
    }, deps);
}
