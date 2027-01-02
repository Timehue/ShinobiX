/*
 * The Bandit Holdout (shared/bandit-holdout.ts has the rules): the one shared
 * row, each player's own row, where they really are, the fights, and the pay.
 *
 *   holdout:current        the holdout: its defences, what every player has
 *                          done against it, and who has been paid.
 *   holdout-sneak:<slug>   one player's sabotage job, assault and own tally.
 *
 * A player's row is the first word on what they did; the shared row counts it.
 * Their numbers only grow, so counting the same row twice changes nothing, and
 * a count that was lost is made good on that player's next read. The two rows
 * are never locked at once.
 *
 * Nothing here trusts the browser:
 *   - every action but walking away is refused unless the server's own
 *     presence record puts the player in the holdout's sector;
 *   - every cellar step is played by the server from its own row;
 *   - every fight is a sealed world fight (kind `holdout`), built from the
 *     holdout as it stands when the fight starts and scored once per fight
 *     token by api/missions/report-ai-fight.ts.
 * Pay is written once per player per holdout, behind a settlement receipt.
 *
 * Nothing a player must not predict can be worked out from what they are sent.
 * The rules ship in the browser bundle and the holdout's id is public, so each
 * sabotage job is seeded from a secret drawn when the holdout is raised:
 * sha256(secret:defence:player:attempt). The secret stays on the shared row and
 * the seed on the player's own row (as the run's `key`); neither is in any
 * reply or fight id. Which room holds the key and where each sentry starts come
 * from the seed. The walls are drawn by the browser from the run's public id,
 * one of a few names that the seed's unused tail picks.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { postVillageHerald } from '../_announce.js';
import { recordEconomyTxn } from '../_economy.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { onlineStore } from '../_realtime/online-store.js';
import { eventMedallion, withMedallion } from './_event-medallion.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { addOwned } from '../craft/_forge.js';
import { INFIL_SENTRIES, INFIL_SENTRY_STAT_BONUS, type Infiltration } from '../../shared/infiltration.js';
import { isHoldoutDefence } from '../../shared/bandit-holdout.js';
import { MERCHANT_VILLAGES, merchantResourceDraws } from '../../shared/merchant-run.js';
import { ITEM_STACK_KEY_CAP, ITEM_STACK_MAX, heldUnits } from '../../shared/stacked-materials.js';
import type { BossTransformationPlan } from '../../shared/boss-transformations.js';
import {
    HOLDOUT_OPEN_MS, HOLDOUT_RYO_SHARE, holdoutAssaultStart, holdoutCredit, holdoutPaidShare, holdoutPlayerSettle, holdoutReward, holdoutSneakAct,
    holdoutSneakFightSettled, holdoutStageSettled, holdoutStageStarted, holdoutTimedOut, holdoutView, newHoldout, newHoldoutPlayer, parseHoldoutFightSource,
    type Holdout, type HoldoutPaid, type HoldoutPlayer, type HoldoutPlayerResult, type HoldoutSneakAction, type HoldoutStageKind, type HoldoutTally, type HoldoutView,
} from '../../shared/bandit-holdout.js';

export const HOLDOUT_KEY = 'holdout:current';
/** The shared row outlives the holdout by two weeks, so a player who looks late is still paid. */
const ROW_TTL_SEC = 14 * 24 * 60 * 60;
const PLAYER_TTL_SEC = ROW_TTL_SEC;
/** A presence beat older than this no longer counts as standing in the sector. */
const PRESENT_MS = 45_000;
const lockOptions = { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 } as const;
const playerKey = (slug: string) => `holdout-sneak:${slug}`;

/** The seed of one sabotage job's cellars. Only the server can make it, and it is never sent to a player. */
const sneakSeed = (secret: string, defence: string, slug: string, attempt: number): string =>
    createHash('sha256').update(`${secret}:${defence}:${slug}:${attempt}`).digest('hex').slice(0, 40);

type Save = { character?: Record<string, unknown> } | null | undefined;
const levelOf = (character: Record<string, unknown> | undefined) => Math.max(1, Math.floor(Number(character?.level) || 1));

/** The full pay is this share of a daily-login purse of Ryō for the player's level. */
export const holdoutFullRyo = (level: number): number => Math.round(dailyLoginRyo(level) * HOLDOUT_RYO_SHARE);

// ─── the rows ───────────────────────────────────────────────────────────────

async function readHoldout(): Promise<Holdout | null> {
    const raw = await kv.get<Holdout>(HOLDOUT_KEY);
    return raw && typeof raw === 'object' && raw.version === 1 && typeof raw.id === 'string' && !!raw.fallen && !!raw.tally && !!raw.paid ? raw : null;
}
const writeHoldout = (holdout: Holdout) => kv.set(HOLDOUT_KEY, holdout, { ex: ROW_TTL_SEC });

/** The holdout as it stands now. Takes the lock only when its time has run out. */
async function currentHoldout(now: number): Promise<Holdout | null> {
    const seen = await readHoldout();
    if (!seen || holdoutTimedOut(seen, now) === seen) return seen;
    return withKvLock(HOLDOUT_KEY, async () => {
        const fresh = await readHoldout();
        if (!fresh) return null;
        const timed = holdoutTimedOut(fresh, now);
        if (timed !== fresh) {
            await writeHoldout(timed);
            void heraldAll('The bandits have gone', `The stockade in sector ${timed.sector} stood its full time, and the bandits left with what they had taken. Everyone who had a hand in the fight is paid a smaller share on their next visit to the Mission Hall.`, `holdout:${timed.id}:expired`);
        }
        return timed;
    }, lockOptions);
}

function heraldAll(title: string, message: string, receipt: string): Promise<unknown> {
    return Promise.all(MERCHANT_VILLAGES.map((village) => postVillageHerald(village, title, message, { receiptId: `${receipt}:${village}` })))
        .catch((error) => console.warn('[bandit-holdout] herald failed', error instanceof Error ? error.message : String(error)));
}

/**
 * Count what a player has done on the shared row. Returns the row as it stands
 * after. Takes the lock only when there is something new to count.
 */
async function credit(slug: string, tally: HoldoutTally, now: number): Promise<Holdout | null> {
    const seen = await currentHoldout(now);
    if (!seen || holdoutCredit(seen, slug, tally, now) === seen) return seen;
    const result = await withKvLock(HOLDOUT_KEY, async () => {
        const fresh = await readHoldout();
        if (!fresh || fresh.id !== seen.id) return { holdout: fresh, fell: false };
        const timed = holdoutTimedOut(fresh, now);
        const counted = holdoutCredit(timed, slug, tally, now);
        if (counted !== fresh) await writeHoldout(counted);
        return { holdout: counted, fell: timed.status === 'standing' && counted.status === 'fallen' };
    }, lockOptions);
    if (result.fell && result.holdout) {
        await heraldAll('The bandit holdout has fallen', `The stockade in sector ${result.holdout.sector} has been taken and its chief driven off. Everyone who had a hand in it is paid on their next visit to the Mission Hall.`, `holdout:${result.holdout.id}:fallen`);
    }
    return result.holdout;
}

/** A player's row for this holdout. One left over from an earlier holdout is not theirs for this one. */
async function readPlayer(slug: string, holdout: Holdout): Promise<{ player: HoldoutPlayer }> {
    const raw = await kv.get<HoldoutPlayer>(playerKey(slug));
    const stored = raw && typeof raw === 'object' && raw.version === 1 && raw.holdoutId === holdout.id && !!raw.tally ? raw : null;
    return { player: stored ?? newHoldoutPlayer(holdout.id) };
}

/** Change a player's row under its lock. `change` sees the row brought up to now. */
async function changePlayer<T>(slug: string, holdout: Holdout, now: number, change: (player: HoldoutPlayer) => { player: HoldoutPlayer; value: T }): Promise<T> {
    return withKvLock(playerKey(slug), async () => {
        const { player: seen } = await readPlayer(slug, holdout);
        const { player, value } = change(holdoutPlayerSettle(seen, holdout, now));
        // A row nobody has touched yet is not written until something happens on it.
        if (player !== seen) await kv.set(playerKey(slug), player, { ex: PLAYER_TTL_SEC });
        return value;
    }, lockOptions);
}

/** A player's row as it stands now. Takes the lock only when time has moved it. */
async function currentPlayer(slug: string, holdout: Holdout, now: number): Promise<HoldoutPlayer> {
    const { player } = await readPlayer(slug, holdout);
    if (holdoutPlayerSettle(player, holdout, now) === player) return player;
    return changePlayer(slug, holdout, now, (fresh) => ({ player: fresh, value: fresh }));
}

/** The server's own word on whether this player is standing in that sector now. */
function presentIn(slug: string, sector: number, now: number): boolean {
    const presence = onlineStore.get(slug);
    return !!presence && presence.sector === sector && now - presence.lastSeenAt < PRESENT_MS && !(presence.travelingUntil && presence.travelingUntil > now);
}

// ─── the pay ────────────────────────────────────────────────────────────────

const receiptId = (holdoutId: string, slug: string) => `hold-${createHash('sha256').update(`${holdoutId}:${slug}`).digest('hex').slice(0, 40)}`;
type Payout = { paid: HoldoutPaid; character?: Record<string, unknown>; _saveVersion?: number };
const NOTHING: HoldoutPaid = { ryo: 0, items: [] };
const over = (holdout: Holdout) => holdout.status === 'fallen' || holdout.status === 'expired';

/** Pay one player for a finished holdout, once. Null when it could not be written yet; the receipt makes the retry safe. */
async function payHoldout(holdout: Holdout, slug: string, now: number): Promise<Payout | null> {
    try {
        const requestId = receiptId(holdout.id, slug);
        const fingerprint = `bandit-holdout:${holdout.id}:${slug}`;
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') {
                const value = seen.receipt.value as Record<string, unknown>;
                return { ok: true as const, character, write: false, value: { paid: { ryo: Math.max(0, Math.floor(Number(value.ryo) || 0)), items: Array.isArray(value.items) ? value.items as HoldoutPaid['items'] : [] }, balance: null as number | null } };
            }
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The holdout receipt could not be read.' };
            const reward = holdoutReward(holdout, slug, holdoutFullRyo(levelOf(character)));
            if (!reward.ryo && !reward.draws) return { ok: true as const, character, write: false, value: { paid: NOTHING, balance: null } };
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0)) + reward.ryo;
            // Resources go into the pack's stacks, as a gathering find does. One that will not fit is left out.
            let stocked: Record<string, unknown> = { ...character, ryo: balance };
            const items = merchantResourceDraws(holdout.id, slug, reward.draws).filter((item) => {
                const stacks = Array.isArray(stocked.itemStacks) ? stocked.itemStacks as Array<Record<string, unknown>> : [];
                const fits = heldUnits(stocked, item.itemId) + item.count <= ITEM_STACK_MAX && (stacks.some((stack) => stack?.itemId === item.itemId) || stacks.length < ITEM_STACK_KEY_CAP);
                if (fits) stocked = addOwned(stocked, item.itemId, item.count, true);
                return fits;
            });
            const medallion = holdout.status === 'fallen' ? eventMedallion('world', holdout.id, slug) : [];
            stocked = withMedallion(stocked, medallion);
            const paid: HoldoutPaid = { ryo: reward.ryo, items: [...items, ...medallion] };
            return {
                ok: true as const, value: { paid, balance },
                character: appendSettlementReceipt(stocked, seen.receipts, { requestId, fingerprint, value: { holdoutId: holdout.id, outcome: holdout.status, share: holdoutPaidShare(holdout, slug), ...paid }, settledAt: now }),
            };
        });
        if (!saved.ok) throw new Error(saved.error);
        const { paid, balance } = saved.value;
        if (balance !== null && paid.ryo > 0) void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'ryo', delta: paid.ryo, source: 'world.holdout', balanceAfter: balance }, { list: false });
        await withKvLock(HOLDOUT_KEY, async () => {
            const fresh = await readHoldout();
            if (!fresh || fresh.id !== holdout.id || fresh.paid[slug] !== undefined) return;
            await writeHoldout({ ...fresh, paid: { ...fresh.paid, [slug]: paid } });
        }, lockOptions);
        return { paid, ...(balance !== null ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) };
    } catch (error) {
        console.warn('[bandit-holdout] payout failed', error instanceof Error ? error.message : String(error));
        return null;
    }
}

/**
 * Pay everyone a finished holdout still owes. A player is normally paid by
 * their own next look; this is for the ones who have not looked by the time
 * the next holdout is about to take the row. Never throws.
 */
async function payEveryoneOwed(holdout: Holdout | null, now: number): Promise<void> {
    if (!holdout || !over(holdout)) return;
    for (const slug of Object.keys(holdout.tally)) {
        if (holdout.paid[slug] !== undefined || holdoutPaidShare(holdout, slug) <= 0) continue;
        await payHoldout(holdout, slug, now);
    }
}

// ─── what the player sees and does ──────────────────────────────────────────

export type BanditHoldoutState = { holdout: HoldoutView | null; payout?: Payout };

async function stateOf(slug: string, holdout: Holdout, player: HoldoutPlayer, character: Record<string, unknown>, now: number): Promise<BanditHoldoutState> {
    const state: BanditHoldoutState = { holdout: holdoutView(holdout, player, { slug, here: presentIn(slug, holdout.sector, now), fullRyo: holdoutFullRyo(levelOf(character)) }, now) };
    if (over(holdout) && holdout.paid[slug] === undefined && holdoutPaidShare(holdout, slug) > 0) {
        const payout = await payHoldout(holdout, slug, now);
        if (payout && state.holdout) { state.holdout.paid = payout.paid; state.payout = payout; }
    }
    return state;
}

/** The holdout as this player sees it now, or `holdout: null` when none is out. Pays a finished one on the way. */
export async function banditHoldoutFor(slug: string, save: Save, now = Date.now()): Promise<BanditHoldoutState | null> {
    const character = save?.character;
    if (!character) return null;
    const seen = await currentHoldout(now);
    if (!seen) return { holdout: null };
    const player = await currentPlayer(slug, seen, now);
    // A count that was lost between the two rows is made good here.
    const holdout = await credit(slug, player.tally, now) ?? seen;
    return stateOf(slug, holdout, holdout.status === seen.status ? player : holdoutPlayerSettle(player, holdout, now), character, now);
}

export type HoldoutAction = HoldoutSneakAction | 'assault';
export const HOLDOUT_ACTIONS: readonly HoldoutAction[] = ['accept', 'enter', 'step', 'throw', 'extract', 'abandon', 'assault'];
export type HoldoutActResult = { ok: true; state: BanditHoldoutState } | { ok: false; status: number; error: string };

/** One thing the player does at the holdout. `accept` names the defence; a step's `dx` and `dy` are both zero for a wait. */
export async function banditHoldoutAct(slug: string, save: Save, action: HoldoutAction, input: { defence?: unknown; dx?: unknown; dy?: unknown }, now = Date.now()): Promise<HoldoutActResult> {
    const character = save?.character;
    if (!character) return { ok: false, status: 404, error: 'No character.' };
    if (isIncapacitated(character, now)) return { ok: false, status: 409, error: 'You are in the hospital.' };
    const seen = await currentHoldout(now);
    if (!seen) return { ok: false, status: 409, error: 'No bandit holdout is standing.' };
    const result = await changePlayer<HoldoutPlayerResult>(slug, seen, now, (player) => {
        // The stockade and its cellars are in one sector: everything but walking away is done from there.
        if (action !== 'abandon' && !presentIn(slug, seen.sector, now)) return { player, value: { ok: false, error: `The holdout is in sector ${seen.sector}. Go there first.` } };
        // Only the rules read `defence`, `dx` and `dy` from the request. The seed is made here and nowhere else.
        const arg = { defence: input.defence, dx: input.dx, dy: input.dy, ...(action === 'accept' && isHoldoutDefence(input.defence) ? { seed: sneakSeed(seen.secret, input.defence, slug, player.attempts) } : {}) };
        const done = action === 'assault' ? holdoutAssaultStart(player, seen, now) : holdoutSneakAct(player, seen, action, arg, now);
        return { player: done.ok ? done.player : player, value: done };
    });
    if (!result.ok) return { ok: false, status: 409, error: result.error };
    const holdout = await credit(slug, result.player.tally, now) ?? seen;
    return { ok: true, state: await stateOf(slug, holdout, result.player, character, now) };
}

// ─── the fights ─────────────────────────────────────────────────────────────

export type HoldoutFightStart = {
    name: string; statBonus: number; levelOffset: number;
    /** The share of a full body's health the foe opens with. */
    hpShare: number;
    /** The built-in fighter the foe is made from. */
    archetype: 'bruiser' | 'burst' | 'boss';
    challenge: boolean;
    /** The chief's forms, as the powder store stands now. Absent for everyone else. */
    bossTransformation?: BossTransformationPlan;
    stage: { kind: HoldoutStageKind | 'sentry'; index: number; total: number };
};

const sentryName = (guard: number) => INFIL_SENTRIES[guard]!.replace(/^the /, 'The ').replace(/\b(key-room|strongbox|strongroom|roving) sentry/, (text) => text.charAt(0).toUpperCase() + text.slice(1).replace('sentry', 'Sentry'));

/**
 * The start of a holdout fight, for api/missions/_world-ai-fight.ts: the cellar
 * sentry who caught the player, or the next fight of their assault, sealed here
 * from the holdout as it stands. Throws the reason when it is not theirs to start.
 */
export async function holdoutFightStart(save: Record<string, unknown>, sector: number, sourceId: string, now: number): Promise<HoldoutFightStart> {
    const source = parseHoldoutFightSource(sourceId);
    const character = save.character as Record<string, unknown> | undefined;
    const slug = safeName(String(character?.name ?? ''));
    if (!source) throw new Error('That fight is not yours to start.');
    if (!slug) throw new Error('world-save-missing');
    const holdout = await currentHoldout(now);
    if (!holdout || holdout.status !== 'standing') throw new Error('No bandit holdout is standing.');
    if (holdout.sector !== sector || !presentIn(slug, sector, now)) throw new Error(`The holdout is in sector ${holdout.sector}.`);
    if (source.id !== holdout.id) throw new Error('That fight is not yours to start.');
    if (source.type === 'sneak') {
        const job = (await currentPlayer(slug, holdout, now)).job;
        const run = job?.run;
        if (!job || !run || job.attempt !== source.job || run.status !== 'fight' || !run.fight || source.fight !== run.fights + run.fightsLost) throw new Error('No sentry has you.');
        return { name: sentryName(run.fight.guard), statBonus: INFIL_SENTRY_STAT_BONUS, levelOffset: 0, hpShare: 1, archetype: 'bruiser', challenge: true, stage: { kind: 'sentry', index: source.fight, total: 0 } };
    }
    const started = await changePlayer(slug, holdout, now, (player) => {
        const value = holdoutStageStarted(player, holdout, source.no, source.index, now);
        return { player: value.ok ? value.player : player, value };
    });
    if (!started.ok) throw new Error(started.error);
    const { spec } = started;
    return {
        name: spec.name, statBonus: spec.statBonus, levelOffset: spec.levelOffset, hpShare: spec.hpShare, archetype: spec.loadout, challenge: spec.challenge,
        ...(spec.forms ? { bossTransformation: spec.forms } : {}), stage: { kind: spec.kind, index: source.index, total: started.total },
    };
}

/** Score a fight the server has settled, once per fight token. Never throws. */
export async function recordHoldoutFight(input: { playerName: string; sourceId: string; proofId: string; won: boolean; now?: number }): Promise<{ counted: boolean }> {
    try {
        const now = input.now ?? Date.now();
        const source = parseHoldoutFightSource(input.sourceId);
        const slug = safeName(input.playerName);
        const holdout = await currentHoldout(now);
        if (!source || !slug || !holdout || source.id !== holdout.id) return { counted: false };
        const proof = createHash('sha256').update(`fight:${input.proofId}`).digest('hex').slice(0, 32);
        const result = await changePlayer<{ counted: boolean; tally: HoldoutTally | null }>(slug, holdout, now, (player) => {
            if (player.proofs.includes(proof)) return { player, value: { counted: false, tally: null } };
            const settled = source.type === 'sneak' ? holdoutSneakFightSettled(player, source.job, source.fight, input.won, now) : holdoutStageSettled(player, source.no, source.index, input.won, now);
            if (settled === player) return { player, value: { counted: false, tally: null } };
            return { player: { ...settled, proofs: [...settled.proofs, proof].slice(-40) }, value: { counted: true, tally: settled.tally } };
        });
        if (result.tally) await credit(slug, result.tally, now);
        return { counted: result.counted };
    } catch (error) {
        console.warn('[bandit-holdout] fight not recorded', error instanceof Error ? error.message : String(error));
        return { counted: false };
    }
}

// ─── starting and stopping (admin) ──────────────────────────────────────────

/** The shared row as stored, secret and all. For this file's tests only: never hand it to a reply. */
export const readHoldoutRow = (now = Date.now()): Promise<Holdout | null> => currentHoldout(now);
/** The shared row without its secret, for the admin page. */
export type HoldoutPublicRow = Omit<Holdout, 'secret'>;
export const holdoutPublicRow = (holdout: Holdout): HoldoutPublicRow => { const { secret: _secret, ...rest } = holdout; return rest; };
export const readHoldoutPublicRow = async (now = Date.now()): Promise<HoldoutPublicRow | null> => { const holdout = await currentHoldout(now); return holdout ? holdoutPublicRow(holdout) : null; };
/**
 * A named player's sabotage job as the server holds it: the public id of its
 * walls, the key no player is sent, and the stored run. For the admin endpoint alone (the
 * play-through test rebuilds the job from the two to find an unseen route).
 * Null when they have no job under way.
 */
export async function readHoldoutSneakSeed(playerName: string, now = Date.now()): Promise<{ id: string; key: string; defence: string; attempt: number; sector: number; run: Infiltration } | null> {
    const slug = safeName(playerName);
    const holdout = await currentHoldout(now);
    if (!slug || !holdout) return null;
    const job = (await currentPlayer(slug, holdout, now)).job;
    if (!job || (job.run.status !== 'briefed' && job.run.status !== 'inside' && job.run.status !== 'fight')) return null;
    if (!job.run.key) return null;
    return { id: job.run.id, key: job.run.key, defence: job.defence, attempt: job.attempt, sector: job.run.sector, run: job.run };
}
/** For tests: a player's row as stored. */
export const readHoldoutPlayerRow = async (slug: string, now = Date.now()): Promise<HoldoutPlayer | null> => {
    const holdout = await currentHoldout(now);
    return holdout ? currentPlayer(slug, holdout, now) : null;
};

/**
 * Raise a holdout and tell every village. `openMs` is how long it stands (a
 * day when left out) and `sector` where (drawn from its id when left out).
 */
export async function startHoldout(input: { openMs?: unknown; sector?: unknown } = {}, now = Date.now()): Promise<{ ok: true; holdout: Holdout } | { ok: false; error: string }> {
    // The new holdout takes the row, and with it the last one's record of who is owed. Pay them first.
    await payEveryoneOwed(await currentHoldout(now), now);
    const started = await withKvLock(HOLDOUT_KEY, async () => {
        const current = await readHoldout();
        if (current && holdoutTimedOut(current, now).status === 'standing') return { ok: false as const, error: 'A bandit holdout is already standing.' };
        const holdout = newHoldout({ id: randomUUID().replace(/-/g, '').slice(0, 16), secret: randomBytes(16).toString('hex'), now, openMs: input.openMs, sector: input.sector });
        if (!holdout) return { ok: false as const, error: 'A holdout cannot stand in that sector.' };
        if ((await writeHoldout(holdout)) === null) throw new Error('Holdout write rejected.');
        return { ok: true as const, holdout };
    }, lockOptions);
    if (started.ok) {
        const hours = Math.max(1, Math.round((started.holdout.endsAt - now) / 3_600_000));
        await heraldAll('Bandits have raised a holdout', `A bandit chief has fortified a stockade in sector ${started.holdout.sector}. It stands for ${hours} ${hours === 1 ? 'hour' : 'hours'}. Sabotage its defences from the cellars, or assault the gate and beat the chief.`, `holdout:${started.holdout.id}:raised`);
    }
    return started;
}

export async function stopHoldout(now = Date.now()): Promise<boolean> {
    return withKvLock(HOLDOUT_KEY, async () => {
        const holdout = await readHoldout();
        if (!holdout || holdoutTimedOut(holdout, now).status !== 'standing') return false;
        await writeHoldout({ ...holdout, status: 'stopped', endedAt: now });
        return true;
    }, lockOptions);
}
