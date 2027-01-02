/*
 * The rift surge (shared/rift-surge.ts has the rules): the one shared row, what
 * a player sees of it, and the pay.
 *
 * Taking a rift and closing it stay with api/sector/rift-quest.ts, which asks
 * here where the mouth is (surgeForAccept) and reports a rift closed
 * (surgeRiftReported). What a rift closes is sealed on the player's own rift
 * quest when they take it, and a run counts once, by its run token. Nothing is
 * read from the request.
 *
 * Locks: rift-quest reports while it holds the player's save lock, so nothing
 * in this file may take a save lock while it holds the surge row's.
 */
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { postVillageHerald } from '../_announce.js';
import { recordEconomyTxn } from '../_economy.js';
import { onlineStore } from '../_realtime/online-store.js';
import { eventMedallion, withMedallion } from './_event-medallion.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { addOwned } from '../craft/_forge.js';
import { RIFT_QUESTS } from '../sector/_rift-quest.js';
import { MERCHANT_VILLAGES, merchantResourceDraws } from '../../shared/merchant-run.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import { riftConditionOfDay, riftConditionRule, RIFT_CONDITIONS } from '../../shared/rift-conditions.js';
import {
    SURGE_CONDITION_POINTS, SURGE_OPEN_MS, SURGE_RYO_LOGIN_PURSES, newRiftSurge, riftSurgeView, surgeOver, surgePaidShare, surgeReward, surgeRiftClosed, surgeRiftPoints, surgeTimedOut,
    type RiftSurge, type RiftSurgeView, type SurgePaid,
} from '../../shared/rift-surge.js';

export const RIFT_SURGE_KEY = 'rift-surge:current';
/** The row outlives the surge by two weeks, so a player who looks late is still paid. The next surge pays anyone left before it replaces this one. */
const ROW_TTL_SEC = 14 * 24 * 60 * 60;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;

type Character = Record<string, unknown>;
type Save = { character?: Character } | null | undefined;
const levelOf = (character: Character | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));
const fullRyo = (level: number) => Math.round(dailyLoginRyo(level) * SURGE_RYO_LOGIN_PURSES);

async function readRow(): Promise<RiftSurge | null> {
    const raw = await kv.get<RiftSurge>(RIFT_SURGE_KEY);
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.id === 'string' && !!raw.parts && Array.isArray(raw.runs) && !!raw.paid ? raw : null;
}
async function writeRow(surge: RiftSurge): Promise<void> {
    if ((await kv.set(RIFT_SURGE_KEY, surge, { ex: ROW_TTL_SEC })) === null) throw new Error('Rift surge write rejected.');
}

/** The surge as it stands now. */
export async function currentSurge(now = Date.now()): Promise<RiftSurge | null> {
    const seen = await readRow();
    if (!seen || surgeTimedOut(seen, now) === seen) return seen;
    return withKvLock(RIFT_SURGE_KEY, async () => {
        const fresh = await readRow();
        if (!fresh) return null;
        const timed = surgeTimedOut(fresh, now);
        if (timed !== fresh) {
            await writeRow(timed);
            void heraldAll('The rift surge is over', `The mouth in sector ${timed.sector} closed by itself before it could be shut. Everyone who closed a rift there is paid a smaller share on their next visit to the Mission Hall.`, `rift-surge:${timed.id}:expired`);
        }
        return timed;
    }, lockOptions);
}

function heraldAll(title: string, message: string, receipt: string): Promise<unknown> {
    return Promise.all(MERCHANT_VILLAGES.map((village) => postVillageHerald(village, title, message, { receiptId: `${receipt}:${village}` })))
        .catch((error) => console.warn('[rift-surge] herald failed', error instanceof Error ? error.message : String(error)));
}

function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

// ─── for the rift quest ─────────────────────────────────────────────────────

export type SurgeSeal = { id: string; points: number };
export type SurgeAccept = { ok: true; id: string; sector: number; pointsFor: (riftId: string, level: number) => number } | { ok: false; reason: 'surge-over' | 'surge-elsewhere' };

/** Whether this player may take a rift at the mouth now, and what each would close. */
export async function surgeForAccept(slug: string, now = Date.now()): Promise<SurgeAccept> {
    const surge = await currentSurge(now);
    if (!surge || surge.status !== 'open') return { ok: false, reason: 'surge-over' };
    if (!presentIn(slug, surge.sector, now)) return { ok: false, reason: 'surge-elsewhere' };
    return { ok: true, id: surge.id, sector: surge.sector, pointsFor: (riftId, level) => surgeRiftPoints(Object.values(RIFT_QUESTS), level).find((rift) => rift.id === riftId)?.points ?? 0 };
}

/**
 * Count a rift the server has verified as closed. Called before the rift's own
 * pay is committed: a run counts once, so a report that has to be sent again
 * adds nothing, and one whose pay went through can never have been missed.
 */
export async function surgeRiftReported(slug: string, seal: SurgeSeal, closed: { run: string; conditionKept: boolean }, now = Date.now()): Promise<boolean> {
    const result = await withKvLock(RIFT_SURGE_KEY, async () => {
        const surge = await readRow();
        if (!surge || surge.id !== seal.id) return { counted: false, shut: null };
        const next = surgeRiftClosed(surge, slug, { ...closed, points: seal.points }, now);
        if (next !== surge) await writeRow(next);
        return { counted: next.runs.length > surge.runs.length, shut: surge.status === 'open' && next.status === 'shut' ? next : null };
    }, lockOptions);
    if (result.shut) {
        void heraldAll('The rift surge is over', `The mouth in sector ${result.shut.sector} has been shut. Everyone who closed a rift there is paid on their next visit to the Mission Hall.`, `rift-surge:${result.shut.id}:shut`);
    }
    return result.counted;
}

// ─── the pay ────────────────────────────────────────────────────────────────

type Payout = { paid: SurgePaid; character?: Character; _saveVersion?: number };

/** Pay one player for a surge that is over, once. Null when it could not be written yet; the receipt makes the retry safe. */
async function paySurge(surge: RiftSurge, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = `surge-${createHash('sha256').update(`${surge.id}:${slug}`).digest('hex').slice(0, 40)}`;
        const fingerprint = `rift-surge:${surge.id}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                return { ok: true as const, character, write: false, value: { paid: { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), items: Array.isArray(value.items) ? value.items as SurgePaid['items'] : [] }, balance: null as number | null } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The surge receipt could not be read.' };
            const reward = surgeReward(surge, slug, fullRyo(levelOf(character)));
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0)) + reward.ryo;
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Character = { ...character, ryo: balance };
            const items = merchantResourceDraws(surge.id, slug, reward.draws).filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const medallion = surge.status === 'shut' && reward.ryo > 0 ? eventMedallion('world', surge.id, slug) : [];
            stocked = withMedallion(stocked, medallion);
            const paid: SurgePaid = { ryo: reward.ryo, items: [...items, ...medallion] };
            return {
                ok: true as const, value: { paid, balance },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { surgeId: surge.id, outcome: surge.status, ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balance } = saved.value;
        if (balance !== null && paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.rift-surge', balanceAfter: balance }, { list: false });
        await withKvLock(RIFT_SURGE_KEY, async () => {
            const fresh = await readRow();
            if (fresh && fresh.id === surge.id && fresh.paid[slug] === undefined) await writeRow({ ...fresh, paid: { ...fresh.paid, [slug]: paid } });
        }, lockOptions);
        return { paid, ...(balance !== null ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        console.warn('[rift-surge] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// ─── what the player sees ───────────────────────────────────────────────────

export type SurgeRiftOffer = {
    id: string; levelReq: number; floors: number; bossName: string;
    /** What closing it closes, and what keeping today's condition adds. */
    points: number; conditionPoints: number;
    condition: { name: string; rule: string };
};
export type RiftSurgeState = { surge: (RiftSurgeView & { rifts: SurgeRiftOffer[]; carrying: string | null }) | null; payout?: Payout };

export function surgeOffers(level: number, now: number): SurgeRiftOffer[] {
    return surgeRiftPoints(Object.values(RIFT_QUESTS), level).map(({ id, points }) => {
        const def = RIFT_QUESTS[id]!, condition = riftConditionOfDay(id, now);
        return { id, levelReq: def.levelReq, floors: def.floors, bossName: def.bossName, points, conditionPoints: SURGE_CONDITION_POINTS,
            condition: { name: RIFT_CONDITIONS.find((entry) => entry.id === condition)!.name, rule: riftConditionRule(condition, def.floors) } };
    });
}

/** The surge as this player sees it now, or null when none is out. Pays a finished one on the way. */
export async function riftSurgeFor(slug: string, save: Save, now = Date.now()): Promise<RiftSurgeState | null> {
    const character = save?.character;
    if (!character) return null;
    const surge = await currentSurge(now);
    if (!surge) return { surge: null };
    const level = levelOf(character), quest = character.activeRiftQuest as { bossName?: unknown } | null | undefined;
    const view = riftSurgeView(surge, { slug, here: presentIn(slug, surge.sector, now), fullRyo: fullRyo(level) }, now);
    const state: RiftSurgeState = { surge: { ...view, rifts: view.status === 'open' ? surgeOffers(level, now) : [], carrying: quest ? String(quest.bossName ?? 'another rift') : null } };
    if (surgeOver(surge) && surge.paid[slug] === undefined && surgePaidShare(surge, slug) > 0) {
        const payout = await paySurge(surge, slug, now);
        if (payout && state.surge) { state.surge.paid = payout.paid; state.payout = payout; }
    }
    return state;
}

// ─── opening and stopping (admin) ───────────────────────────────────────────

/** Open a mouth and tell every village. Whoever the last one still owes is paid first, since the new one takes its row. */
export async function startRiftSurge(input: { sector?: unknown; openMs?: unknown; needed?: unknown } = {}, now = Date.now()): Promise<{ ok: true; surge: RiftSurge } | { ok: false; error: string }> {
    const last = await currentSurge(now);
    if (last && surgeOver(last)) {
        for (const slug of Object.keys(last.parts)) if (last.paid[slug] === undefined && surgePaidShare(last, slug) > 0) await paySurge(last, slug, now);
    }
    const started = await withKvLock(RIFT_SURGE_KEY, async () => {
        const current = await readRow();
        if (current && surgeTimedOut(current, now).status === 'open') return { ok: false as const, error: 'A rift surge is already open.' };
        const surge = newRiftSurge({ id: randomUUID().replace(/-/g, '').slice(0, 16), now, pick: randomInt(1_000_000) / 1_000_000, ...input });
        if (!surge) return { ok: false as const, error: 'A rift cannot open in that sector.' };
        await writeRow(surge);
        return { ok: true as const, surge };
    }, lockOptions);
    if (started.ok) {
        const hours = Math.max(1, Math.round((started.surge.endsAt - now) / 3_600_000));
        await heraldAll('A rift surge has begun', `The Hollow Gate has broken through in sector ${started.surge.sector}. The mouth will stand open for ${hours} ${hours === 1 ? 'hour' : 'hours'} unless enough of its rifts are closed. Anyone of level 12 or higher can go in.`, `rift-surge:${started.surge.id}:open`);
    }
    return started;
}

export async function stopRiftSurge(now = Date.now()): Promise<boolean> {
    return withKvLock(RIFT_SURGE_KEY, async () => {
        const surge = await readRow();
        if (!surge || surgeTimedOut(surge, now).status !== 'open') return false;
        await writeRow({ ...surge, status: 'stopped', endedAt: now });
        return true;
    }, lockOptions);
}
