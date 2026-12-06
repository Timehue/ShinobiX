import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { safeName, cors } from '../_utils.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict, SAVE_VERSION_CONFLICT_REPLY } from '../save/_projected-write.js';
import { reportMissionEvent, professionXpAfterAward, type CompletedMissionInfo } from './_progress.js';
import { masteryHasCapstone } from '../_profession-mastery.js';
import { bumpLegacyStats } from '../_legacy-track.js';
import { settleServerPetExpedition } from '../pet/_progress.js';
import { spendPetHappiness } from '../pet/_happiness.js';
import { PET_EXPEDITION_TYPES, petExpeditionSealForToken, type PetExpeditionSeal, type PetExpeditionType } from './_pet-expedition-lease.js';
import { recordPetBreedingProgress } from '../pet/_breeding-requirements.js';
import { economyDial } from '../_economy-dials.js';
import { addOwned, countOwned } from '../craft/_forge.js';
import { craftMaterialName } from '../../shared/crafting-recipes.js';
import { petExpeditionReturnMaterials, type PetExpeditionMaterialReward } from '../../shared/pet-expedition-materials.js';
import {
    PET_EXPEDITION_DAILY_CAP,
    PET_EXPEDITION_LOG_CAP,
    PET_EXPEDITION_PROVISION_RULES,
    PET_EXPEDITION_RETURN_CHOICES,
    PET_EXPEDITION_RISK_RULES,
    PET_EXPEDITION_ROUTES,
    PET_EXPEDITION_REWARD_VERSION,
    TAMER_RYO_MULT,
    petExpeditionBaseRyo,
    petExpeditionMaterialChances,
    petExpeditionStory,
    resolvePetExpeditionChoice,
    type PetExpeditionReturnChoice,
} from '../../shared/pet-expedition-contract.js';
import { recordEconomyTxn } from '../_economy.js';

async function deliverPetExpeditionLegacy(
    playerName: string,
    expeditionReceipt: string,
    character?: Record<string, unknown> | null,
): Promise<boolean> {
    if (!expeditionReceipt) return true;
    return bumpLegacyStats(playerName, { petExpeditions: 1,
        ...(character?.profession === 'petTamer' ? { professionActions: 1 } : {}) }, {
        receiptId: `pet-expedition:${expeditionReceipt}`,
        characterForBootstrap: character ?? null,
    });
}

// Server-side Tamer XP for completed expeditions: 5 XP/min base, +50% for >=1h,
// +100% for >=4h, x2 daily First Expedition, x1.2 if petEscortBonusReady is
// consumed, then TAMER_XP_MULT. The client only displays the server's figure.
const MIN_EXPEDITION_MINUTES = 10;
// Longest legitimate expedition is 4 hours. Anything claimed beyond that is
// either a bot or a buggy client — clip at 240 min so XP / Ryo formulas
// can't be inflated by a forged body.
const MAX_EXPEDITION_MINUTES = 240;
// Hard daily ceiling on claims, even with the six-pet supporter roster running
// back-to-back short expeditions. Stops a 30s-spam attack from accumulating
// thousands of claims/day.
function utcDateKey(at: number | Date = Date.now()): string {
    return new Date(at).toISOString().slice(0, 10);
}
/**
 * TAMER_XP_MULT (default 0.5, range 0-1; kill value 1). Framework 3.12 / #37:
 * Tamer stays the fastest profession, at half its old rate (rank 10 in 2-4 days
 * instead of 1-2 for a heavy Tamer). Applied after the duration, first-of-day
 * and escort multipliers, so the pre-rebalance figure is reproduced bit-exactly at 1.
 */
export function tamerXpMult(): number {
    return economyDial('TAMER_XP_MULT', 0.5, { min: 0, max: 1 });
}

/**
 * TAMER_RYO_MULT (default 0.4 per owner ruling A6, range 0-1; kill value 1).
 * The env override of the shared code default. It is applied in exactly one
 * place, inside petExpeditionBaseRyo, so it also scales non-Tamer expeditions;
 * never multiply it in again here. Since main's reward version 2 (#446) that
 * base only prices expeditions launched before v2: new runs pay the ryo sealed
 * at launch by petExpeditionRewardPreview, which this dial does not touch.
 */
export function tamerRyoMult(): number {
    return economyDial('TAMER_RYO_MULT', TAMER_RYO_MULT, { min: 0, max: 1 });
}

export function tamerXpForExpedition(durationMinutes: number, opts: { isFirstToday: boolean; escortReady: boolean }): number {
    if (durationMinutes < MIN_EXPEDITION_MINUTES) return 0;
    const base = Math.floor(durationMinutes * 5);
    let mult = 1;
    if (durationMinutes >= 240) mult = 2;          // +100% for ≥4h
    else if (durationMinutes >= 60) mult = 1.5;    // +50% for ≥1h
    if (opts.isFirstToday) mult *= 2;
    if (opts.escortReady) mult *= 1.2;
    return Math.floor(Math.floor(base * mult) * tamerXpMult());
}

// Pet Tamer mission progress reporter. Pet expedition/training state is
// currently client-side, so this endpoint trusts the client's event claim
// but is rate-limited so it can't be spammed to inflate mission progress.
// Profession XP impact is small (~150 XP per
// mission completion); abuse risk is bounded by daily mission count + the
// per-save professionXp cap.
//
// When a server-side pet system exists, this endpoint should be replaced
// with direct hooks in the expedition/training-claim endpoints.

const VALID_EVENTS = ['expedition', 'long-expedition', 'pet-train'] as const;
type PetEvent = typeof VALID_EVENTS[number];

const EVENT_TO_KIND: Record<PetEvent, 'pet-tamer-expeditions' | 'pet-tamer-long-expeditions' | 'pet-tamer-pet-train'> = {
    'expedition': 'pet-tamer-expeditions',
    'long-expedition': 'pet-tamer-long-expeditions',
    'pet-train': 'pet-tamer-pet-train',
};

const VALID_EXPEDITION_TYPES = PET_EXPEDITION_TYPES;
type ExpType = PetExpeditionType;

/**
 * Report a collected expedition's daily-mission progress under its receipt (a
 * long expedition counts toward both kinds; the row matches a receipt by id AND
 * kind). A kind whose receipt the day's row already holds was counted by an
 * earlier attempt at this collect. Its completions stay out of the reply, so a
 * replay never toasts them a second time.
 */
async function reportExpeditionMissions(
    playerName: string,
    event: PetEvent,
    token: string,
    now?: Date,
): Promise<{ xpAwarded: number; missionsCompleted: CompletedMissionInfo[] }> {
    const kinds = event === 'long-expedition'
        ? [EVENT_TO_KIND[event], EVENT_TO_KIND.expedition]
        : [EVENT_TO_KIND[event]];
    let xpAwarded = 0;
    const missionsCompleted: CompletedMissionInfo[] = [];
    for (const kind of kinds) {
        const result = await reportMissionEvent({
            playerName,
            profession: 'petTamer',
            kind,
            ...(token ? { receiptId: `pet-expedition:${token}` } : {}),
            ...(now ? { now } : {}),
        });
        if (result.replayed) continue;
        xpAwarded += result.xpAwarded;
        missionsCompleted.push(...result.missionsCompleted);
    }
    return { xpAwarded, missionsCompleted };
}

/** The event a logged expedition reported. Its sealed duration is gone with the
 *  spent token, but each route has one fixed length and only Ruins runs 4h (the
 *  settle's `durationMinutes >= 240` split). */
function loggedExpeditionEvent(log: Record<string, unknown>): PetEvent {
    const type = VALID_EXPEDITION_TYPES.includes(log.expType as ExpType) ? log.expType as ExpType : 'scout';
    return PET_EXPEDITION_ROUTES[type].durationMinutes >= 240 ? 'long-expedition' : 'expedition';
}

/**
 * Mission progress for a collect that replays an already-settled expedition.
 * The settle commits before its mission report, so a report that fails (the
 * daily-mission lock contended past its fail-closed acquire, or the row write
 * failing) answers 500, and the client's retry lands here. The receipt lets a
 * re-report count only what never landed, but a day's row holds that day's
 * receipts only: a new UTC day starts a fresh set. So only an expedition
 * settled today is re-reported. An older one may already count in a row that
 * is gone, and counting it again would count it twice, so it stays lost
 * (loss-only). A profession chosen again after the settle gets a fresh board
 * the expedition never belonged to, so that replay counts nothing either.
 */
async function replayExpeditionMissions(
    playerName: string,
    character: Record<string, unknown> | null | undefined,
    log: Record<string, unknown>,
    event: PetEvent,
    token: string,
): Promise<CompletedMissionInfo[]> {
    const settledAt = Number(log.settledAt);
    if (character?.profession !== 'petTamer' || !Number.isSafeInteger(settledAt) || settledAt <= 0) return [];
    if (Number(character.professionChosenAt ?? 0) > settledAt) return [];
    // One clock reading for the day check AND the report, so a report that
    // crosses midnight after the check cannot land in the next day's row.
    const now = new Date();
    if (utcDateKey(settledAt) !== utcDateKey(now)) return [];
    return (await reportExpeditionMissions(playerName, event, token, now)).missionsCompleted;
}

/**
 * Economy telemetry (I-19) for one committed expedition haul, keyed on its
 * single-use receipt. Ryo and the common finds skip the recent-txn list (up to
 * 14 claims a player a day); the rare Fate Shard stays listed. Best-effort:
 * recordEconomyTxn never throws into the payout and ignores a zero delta.
 */
function recordExpeditionHaul(
    playerName: string,
    receipt: string,
    haul: { ryo: number; boneCharms: number; auraStones: number; fateShards: number },
    character: Record<string, unknown>,
): void {
    const txnId = (currency: string) => `pet-expedition:${receipt}:${currency}`;
    void recordEconomyTxn({ txnId: txnId('ryo'), player: playerName, currency: 'ryo', delta: haul.ryo, source: 'expedition.claim', balanceAfter: Number(character.ryo ?? 0) }, { list: false });
    void recordEconomyTxn({ txnId: txnId('boneCharms'), player: playerName, currency: 'boneCharms', delta: haul.boneCharms, source: 'expedition.claim', balanceAfter: Number(character.boneCharms ?? 0) }, { list: false });
    void recordEconomyTxn({ txnId: txnId('auraStones'), player: playerName, currency: 'auraStones', delta: haul.auraStones, source: 'expedition.claim', balanceAfter: Number(character.auraStones ?? 0) }, { list: false });
    void recordEconomyTxn({ txnId: txnId('fateShards'), player: playerName, currency: 'fateShards', delta: haul.fateShards, source: 'expedition.claim', balanceAfter: Number(character.fateShards ?? 0) });
}

/** Boonbringer doubles expedition Ryo and pet XP. Keep this server-owned so a
 * modified client cannot claim the bonus for a pet that does not have it. */
export function petExpeditionTraitMultiplier(pet: Record<string, unknown> | undefined): number {
    return pet?.trait === 'Boonbringer' ? 2 : 1;
}

function petTamerExpeditionMultFromRank(rank: number, profession: unknown): number {
    if (profession !== 'petTamer') return 1;
    const r = Math.max(0, Math.min(10, rank));
    return 1 + (10 + r * 1.5) / 100;
}

/** Free a pet whose expedition lease can't be settled — a legacy lease whose seal
 *  can't be reconstructed (no `serverSeal`, non-Tamer, non-maxed) or a tokenless
 *  pre-feature lease. Such an expedition can never legitimately pay out, so we clear
 *  it at ZERO reward (nothing about the unverifiable run is trusted) rather than let
 *  the pet stay wedged "busy" forever — a stuck lease blocks BOTH new expeditions
 *  and training. `expedition: undefined` (not `delete`) so the JSON autosave +
 *  mergePreservingImages don't resurrect it, matching settleServerPetExpedition.
 *  Matches by the exact lease token, else by petId; returns whether anything changed. */
export function clearStuckExpeditionLease(
    char: Record<string, unknown>,
    match: { token?: string; petId?: string },
): { pets: Array<Record<string, unknown>>; cleared: boolean } {
    const pets = Array.isArray(char.pets) ? char.pets as Array<Record<string, unknown>> : [];
    let cleared = false;
    const next = pets.map((pet) => {
        const exp = pet && typeof pet.expedition === 'object' && pet.expedition ? pet.expedition as Record<string, unknown> : null;
        if (!exp) return pet;
        const byToken = !!match.token && exp.token === match.token;
        // An explicit stale token must never fall back to a newer trip's pet id.
        const byId = !match.token && !!match.petId && String(pet.id ?? '') === match.petId;
        if (!byToken && !byId) return pet;
        const token = typeof exp.token === 'string' ? exp.token : '';
        if (token && petExpeditionSealForToken(char, token, '')) return pet;
        cleared = true;
        return { ...pet, expedition: undefined };
    });
    return { pets: next, cleared };
}

/** Match the inventory's 9,999-unit and 200-key limits before committing any
 * part of a haul. A completed trip remains collectable after making room. */
export function petExpeditionMaterialCapacityError(
    character: Record<string, unknown>,
    rewards: readonly PetExpeditionMaterialReward[],
): string | null {
    const stacks = Array.isArray(character.itemStacks) ? character.itemStacks as Array<Record<string, unknown>> : [];
    const storedIds = new Set(stacks.filter(stack => Number(stack?.count) > 0).map(stack => String(stack.itemId)));
    const quantities = new Map<string, number>();
    for (const reward of rewards) quantities.set(reward.itemId, (quantities.get(reward.itemId) ?? 0) + reward.count);
    const newIds = [...quantities.keys()].filter(id => !storedIds.has(id));
    if (storedIds.size + newIds.length > Math.max(200, storedIds.size)) {
        return 'Make room in your material stacks before collecting. Your expedition and its rewards remain ready.';
    }
    for (const [itemId, quantity] of quantities) {
        if (countOwned(character, itemId) + quantity > 9999) {
            return `Make room for ${craftMaterialName(itemId)} before collecting. Your expedition and its rewards remain ready.`;
        }
    }
    return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    // A small burst is valid when collecting queued pet actions. Unknown
    // callers are address-limited before auth; only the verified player can
    // charge their collection allowance below. 12, not 6: a supporter
    // roster runs six expeditions, and collecting all six plus one retry in a
    // minute used to answer "Rate limit exceeded." This limit guards no payout —
    // every reward needs a single-use, time-gated token under a daily cap below.
    if (!enforceRateLimit(req, res, 'report-pet-event-preauth', 240, 60_000)) return;

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const playerName = safeName(String(body.playerName ?? ''));
        // event/duration/expType/petLevel are re-derived from the sealed
        // expedition token below for expedition events (audit M1), so they're
        // `let`. They stay client-supplied only for the non-currency pet-train.
        let event = String(body.event ?? '') as PetEvent;
        let durationMinutes = Math.max(0, Math.min(MAX_EXPEDITION_MINUTES, Math.floor(Number(body.durationMinutes ?? 0))));
        let expType = (body.expType && VALID_EXPEDITION_TYPES.includes(body.expType) ? body.expType : null) as ExpType | null;
        let petLevel = Math.max(1, Math.min(100, Math.floor(Number(body.petLevel ?? 1))));
        const returnChoice = (body.returnChoice == null
            ? 'secure'
            : PET_EXPEDITION_RETURN_CHOICES.includes(body.returnChoice)
                ? body.returnChoice
                : null) as PetExpeditionReturnChoice | null;
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });
        if (!VALID_EVENTS.includes(event)) return res.status(400).json({ error: 'Invalid event.' });
        if (!returnChoice) return res.status(400).json({ error: 'Invalid expedition return choice.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'Can only report your own events.' });
        }
        if (!enforceRateLimit(req, res, 'report-pet-event', 12, 60_000, identity.admin ? playerName : identity.name)) return;
        if (event === 'pet-train') {
            return res.status(410).json({ error: 'Pet training progress is recorded only when a sealed training session completes.' });
        }

        // Cheap pre-lock peek; the authoritative read happens under the lock below.
        const saveKey = `save:${playerName}`;
        const bodyPetId = String(body.petId ?? '').slice(0, 64);
        // Free an unsettleable expedition lease (legacy null-seal / tokenless) at zero
        // reward so the pet isn't wedged busy forever. Returns the (possibly updated)
        // character + version for the client to mirror. No-op write when nothing matches
        // (e.g. a normal double-claim after the lease was already cleared).
        const selfHealStuckExpedition = async (match: { token?: string; petId?: string }): Promise<{ character: Record<string, unknown> | null; saveVersion: number }> => {
            // Clearing a lease is a value, so re-running it after a lost
            // compare-and-set lands it once.
            const healed = await retryOnSaveVersionConflict(() => mutatePlayerSave<null>(playerName, async ({ character: char }) => {
                const { pets, cleared } = clearStuckExpeditionLease(char, match);
                if (!cleared) return { ok: true, write: false, character: char, value: null };
                // Older trips can have a usable cache seal without durable
                // fallback fields. Preserve those too; recovery is not cancel.
                const storedPets = char.pets as Array<Record<string, unknown>>;
                for (let index = 0; index < pets.length; index++) {
                    const trip = storedPets[index]?.expedition as Record<string, unknown> | undefined;
                    const token = typeof trip?.token === 'string' ? trip.token : '';
                    if (token && !pets[index].expedition && await kv.get(`pet-exp-token:${playerName}:${token}`)) {
                        return { ok: true, write: false, character: char, value: null };
                    }
                }
                return { ok: true, character: { ...char, pets }, value: null };
            }));
            return healed.ok
                ? { character: healed.character, saveVersion: healed._saveVersion }
                : { character: null, saveVersion: 0 };
        };
        const preCheck = await kv.get<Record<string, unknown>>(saveKey);
        const preChar = preCheck?.character as Record<string, unknown> | undefined;
        const isTamer = preChar?.profession === 'petTamer';
        const isExpeditionEvent = event === 'expedition' || event === 'long-expedition';
        // All level-eligible pets can earn sealed expedition rewards. Profession
        // XP and Tamer missions remain exclusive to that profession.
        if (!isTamer && !isExpeditionEvent) {
            return res.status(200).json({ ok: true, petTamer: false });
        }

        // ── Expedition token: REQUIRED, single-use, time-gated (audit M1) ──
        // Expedition rewards (Ryo + premium drops + Tamer XP) are gated on a
        // token minted by /api/missions/expedition-start at launch. The token
        // seals expType/duration/petLevel so they can't be tampered with at
        // redeem, and an endsAt the redeem must be past so rewards require the
        // expedition to have actually run for its full duration. No fallback: an
        // expedition event without a valid, matured token earns nothing (returns
        // 200 + a reason so the client mirrors the zero-reward result cleanly).
        const NO_REWARD = { expeditionXp: 0, ryoEarned: 0, foundBone: 0, foundAura: 0, foundFate: 0, materialRewards: [], missionsCompleted: [] as never[] };
        // Pet Tamer mastery (Expeditioner path) reward multipliers, sealed into the
        // token at launch (PvE currency only). Default 1 = no bonus.
        let expRewardMult = 1;
        let expMaterialMult = 1;
        // Reward scale + Tamer flag sealed at mint. Defaults (1 / true) keep tokens
        // minted before the non-Tamer half-rate path redeeming at full Tamer rate.
        let rewardScale = 1;
        let tamerToken = true;
        let expeditionPetId = '';
        let expeditionTokenKey: string | null = null;
        let expeditionReceipt = '';
        let expeditionSeal: PetExpeditionSeal | null = null;
        if (event === 'expedition' || event === 'long-expedition') {
            const tokRaw: string | undefined = typeof body.expeditionToken === 'string' && body.expeditionToken.trim() ? body.expeditionToken.trim() : undefined;
            const tok = tokRaw && /^[A-Za-z0-9]+$/.test(tokRaw) ? tokRaw : undefined;
            if (!tok) {
                const healed = await selfHealStuckExpedition({ petId: bodyPetId });
                return res.status(200).json({ ok: true, petTamer: true, reason: 'missing-expedition-token', ...NO_REWARD, character: healed.character, _saveVersion: healed.saveVersion });
            }
            const tokenKey = `pet-exp-token:${playerName}:${tok}`;
            let tokenData = await kv.get<PetExpeditionSeal>(tokenKey);
            if (!tokenData) {
                // KV is an expiring acceleration cache. The exact server-owned
                // pet lease remains durable claim authority after that cache ages
                // out, including a conservative migration path for older leases.
                const current = await kv.get<Record<string, unknown>>(saveKey);
                tokenData = petExpeditionSealForToken(current?.character, tok, playerName);
                const currentChar = current?.character as Record<string, unknown> | undefined;
                const completed = (Array.isArray(currentChar?.petExpeditionLog)
                    ? currentChar.petExpeditionLog as Array<Record<string, unknown>>
                    : []).find((entry) => entry?.id === tok);
                if (!tokenData && completed) {
                    const replayedMissions = await replayExpeditionMissions(playerName, currentChar, completed, loggedExpeditionEvent(completed), tok);
                    if (!await deliverPetExpeditionLegacy(playerName, tok, currentChar)) {
                        return res.status(503).json({
                            error: 'The expedition is safe, but its Legacy record is still being sealed. Retry the same expedition.',
                            code: 'legacy-delivery-pending',
                            retryable: true,
                        });
                    }
                    // Re-read: a re-report pays the profession XP its row owes into the save.
                    const settled = await kv.get<Record<string, unknown>>(saveKey);
                    return res.status(200).json({
                        ok: true,
                        petTamer: isTamer,
                        replayed: true,
                        expeditionXp: Number(completed.tamerXp ?? 0),
                        petXpEarned: Number(completed.petXp ?? 0),
                        ryoEarned: Number(completed.ryo ?? 0),
                        foundBone: Number(completed.foundBone ?? 0),
                        foundAura: Number(completed.foundAura ?? 0),
                        foundFate: Number(completed.foundFate ?? 0),
                        materialRewards: Array.isArray(completed.materialRewards) ? completed.materialRewards : [],
                        story: String(completed.story ?? ''),
                        returnOutcome: String(completed.returnOutcome ?? 'secured'),
                        outcomeLabel: String(completed.outcomeLabel ?? 'Haul secured'),
                        happinessCost: Number(completed.happinessCost ?? 0),
                        character: settled?.character ?? null,
                        _saveVersion: Number(settled?._saveVersion ?? 0),
                        missionsCompleted: replayedMissions,
                    });
                }
            }
            if (!tokenData || tokenData.playerName.toLowerCase() !== playerName.toLowerCase()) {
                const healed = await selfHealStuckExpedition({ token: tok, petId: bodyPetId });
                return res.status(200).json({ ok: true, petTamer: true, reason: 'invalid-or-spent-expedition-token', ...NO_REWARD, character: healed.character, _saveVersion: healed.saveVersion });
            }
            // Must have actually elapsed (60s grace for clock/latency skew).
            if (Date.now() < Number(tokenData.endsAt ?? 0) - 60_000) {
                return res.status(200).json({ ok: true, petTamer: true, reason: 'expedition-not-complete', ...NO_REWARD });
            }
            // Remember the token key; it is consumed under the save lock below.
            expeditionTokenKey = tokenKey;
            expeditionReceipt = tok;
            expeditionSeal = tokenData;
            // Drive all reward math from the SEALED token values, not the client
            // body — including the expedition/long-expedition split (long fires
            // extra mission progress) which is re-derived from the sealed duration.
            if (tokenData.expType && VALID_EXPEDITION_TYPES.includes(tokenData.expType)) expType = tokenData.expType;
            durationMinutes = Math.max(0, Math.min(MAX_EXPEDITION_MINUTES, Math.floor(Number(tokenData.durationMinutes ?? durationMinutes))));
            petLevel = Math.max(1, Math.min(100, Math.floor(Number(tokenData.petLevel ?? petLevel))));
            event = durationMinutes >= 240 ? 'long-expedition' : 'expedition';
            // Capture the sealed mastery multipliers (clamped for safety).
            expRewardMult = Math.max(1, Math.min(2, Number(tokenData.expRewardMult ?? 1)));
            expMaterialMult = Math.max(1, Math.min(2, Number(tokenData.expMaterialMult ?? 1)));
            // Legacy runs retain their sealed partial-reward scale. New runs
            // seal complete payouts separately; the Tamer flag gates profession XP.
            rewardScale = Math.max(0, Math.min(1, Number(tokenData.rewardScale ?? 1)));
            tamerToken = tokenData.tamer !== false;
            expeditionPetId = String(tokenData.petId ?? '');
        }

        // Reward math, Tamer XP, pet progress, choice resolution, story log, and
        // token consumption settle in one save lock. The return choice is
        // client-picked but allowlisted; its random outcome is rolled and
        // persisted here.
        let expeditionXp = 0;
        let ryoEarned = 0;
        let petXpEarned = 0;
        let foundBone = 0;
        let foundAura = 0;
        let foundFate = 0;
        let expeditionStory = '';
        let returnOutcome = 'secured';
        let outcomeLabel = 'Haul secured';
        let happinessCost = 0;
        let firstExpedition = false;
        let escortBonus = false;
        let dailyCapHit = false;
        let materialRewards: PetExpeditionMaterialReward[] = [];
        let dailyClaimCount = 0;
        let dailyClaimCap = PET_EXPEDITION_DAILY_CAP;
        let tokenAlreadySpent = false;
        let replayedLog: Record<string, unknown> | null = null;
        const isExpedition = event === 'expedition' || event === 'long-expedition';
        if (isExpedition && returnChoice === 'investigate' && Number(expeditionSeal?.choiceVersion ?? 0) < 1) {
            return res.status(409).json({ error: 'This legacy expedition supports Secure haul only.' });
        }
        if (isExpedition && durationMinutes > 0) {
            // The token receipt commits with the payout, so re-running the whole
            // settlement after a lost compare-and-set pays it once (a save
            // deleted mid-call answers 404 and settles nothing, as before).
            const settlement = await retryOnSaveVersionConflict(() => mutatePlayerSave<null>(playerName, async ({ character: char }) => {
                const unwritten = { ok: true as const, write: false, character: char, value: null };
                if (expeditionTokenKey) {
                    const receipts = Array.isArray(char.redeemedPetExpeditionTokens)
                        ? (char.redeemedPetExpeditionTokens as unknown[]).filter((entry): entry is string => typeof entry === 'string').slice(-63)
                        : [];
                    if (receipts.includes(expeditionReceipt)) {
                        await kv.del(expeditionTokenKey).catch(() => undefined);
                        tokenAlreadySpent = true;
                        replayedLog = (Array.isArray(char.petExpeditionLog)
                            ? char.petExpeditionLog as Array<Record<string, unknown>>
                            : []).find((entry) => entry?.id === expeditionReceipt) ?? null;
                        return unwritten;
                    }
                    // The claim must still own this exact saved lease. A delayed
                    // response from an older expedition can never settle or clear
                    // a newer expedition for the same pet.
                    const pets = Array.isArray(char.pets) ? char.pets as Array<Record<string, unknown>> : [];
                    const leasePet = pets.find((pet) => String(pet?.id ?? '') === expeditionPetId);
                    const lease = leasePet?.expedition && typeof leasePet.expedition === 'object'
                        ? leasePet.expedition as Record<string, unknown>
                        : null;
                    if (!lease || lease.token !== expeditionReceipt) {
                        await kv.del(expeditionTokenKey).catch(() => undefined);
                        tokenAlreadySpent = true;
                        return unwritten;
                    }
                }

                const today = utcDateKey();
                const sameDay = char.lastExpeditionClaimDate === today;
                const claimedToday = sameDay ? Number(char.expeditionsClaimedToday ?? 0) : 0;
                // Caravan Master mastery capstone: +2 to the daily expedition cap.
                dailyClaimCap = PET_EXPEDITION_DAILY_CAP + (masteryHasCapstone('petTamer', char.masterySpec, 'caravan-master') ? 2 : 0);
                dailyClaimCount = claimedToday;
                if (claimedToday >= dailyClaimCap) {
                    // Do not consume the lease or token. The completed expedition
                    // stays ready and can be collected after the UTC reset.
                    dailyCapHit = true;
                    return unwritten;
                }
                const redeemedReceipts = expeditionTokenKey
                    ? {
                        redeemedPetExpeditionTokens: [
                            ...(Array.isArray(char.redeemedPetExpeditionTokens)
                                ? (char.redeemedPetExpeditionTokens as unknown[]).filter((entry): entry is string => typeof entry === 'string').slice(-63)
                                : []),
                            expeditionReceipt,
                        ],
                    }
                    : {};
                const isFirstToday = claimedToday === 0;
                const modernRewards = expeditionSeal?.rewardVersion === PET_EXPEDITION_REWARD_VERSION;
                const escortReady = !!char.petEscortBonusReady;
                firstExpedition = tamerToken && isFirstToday && !modernRewards;
                escortBonus = tamerToken && escortReady;
                const rank = Number(char.professionRank ?? 1);
                const rewardPet = (Array.isArray(char.pets) ? char.pets as Array<Record<string, unknown>> : [])
                    .find((pet) => String(pet?.id ?? '') === expeditionPetId);
                const boonMult = petExpeditionTraitMultiplier(rewardPet);
                const riskRule = PET_EXPEDITION_RISK_RULES[expeditionSeal?.risk ?? 'safe'];
                const provisionRule = PET_EXPEDITION_PROVISION_RULES[expeditionSeal?.provision ?? 'none'];
                const choice = resolvePetExpeditionChoice(returnChoice, Math.random());
                materialRewards = petExpeditionReturnMaterials(expeditionSeal?.materialRewards ?? [], choice.materialMultiplier);
                const capacityError = petExpeditionMaterialCapacityError(char, materialRewards);
                if (capacityError) return { ok: false as const, status: 409, error: capacityError };
                returnOutcome = choice.outcome;
                outcomeLabel = choice.label;
                happinessCost = riskRule.happinessCost;

                // New runs use the fixed reward lane, without first-run doubling.
                expeditionXp = tamerToken ? tamerXpForExpedition(durationMinutes, { isFirstToday: isFirstToday && !modernRewards, escortReady }) : 0;
                // The XP is credited in THIS write, beside the token receipt, so
                // a retry that finds the receipt has nothing left to pay. It used
                // to be a second save write after this one: when that write failed
                // (a contended save lock, a crash, a lost reply), the retry
                // replayed the receipt and the XP was never paid. Same rule and
                // amount as awardProfessionXp: only a current Pet Tamer is credited.
                const tamerXpCredit = expeditionXp > 0 && char.profession === 'petTamer'
                    ? professionXpAfterAward('petTamer', char.professionXp, char.professionRank, expeditionXp)
                    : null;

                if (expType) {
                    // Version 2 seals the full fixed-profession payout at launch.
                    // Keep the historical calculation for runs already underway;
                    // TAMER_RYO_MULT applies only to that historical base.
                    const tamerMult = !modernRewards && tamerToken ? petTamerExpeditionMultFromRank(rank, char.profession) : 1;
                    const firstBonus = !modernRewards && tamerToken && isFirstToday ? 2 : 1;
                    const dropBonus = !modernRewards && tamerToken ? (tamerMult - 1) + (isFirstToday ? 0.5 : 0) : 0;
                    ryoEarned = modernRewards
                        ? Math.round(Number(expeditionSeal?.ryoReward ?? 0) * boonMult * choice.ryoMultiplier)
                        : Math.round(petExpeditionBaseRyo(expType, petLevel, tamerRyoMult())
                            * tamerMult * firstBonus * expRewardMult * rewardScale * boonMult
                            * riskRule.ryoMultiplier * choice.ryoMultiplier);
                    const chances = modernRewards ? {
                        bone: Math.min(1, Number(expeditionSeal?.premiumChances?.bone ?? 0) * choice.materialMultiplier),
                        aura: Math.min(1, Number(expeditionSeal?.premiumChances?.aura ?? 0) * choice.materialMultiplier),
                        fate: Math.min(1, Number(expeditionSeal?.premiumChances?.fate ?? 0) * choice.materialMultiplier),
                    } : petExpeditionMaterialChances(expType, {
                        dropBonus, multiplier: expMaterialMult * riskRule.materialMultiplier
                            * provisionRule.materialMultiplier * choice.materialMultiplier, rewardScale,
                    });
                    foundBone = Math.random() < chances.bone ? 1 : 0;
                    foundAura = Math.random() < chances.aura ? 1 : 0;
                    foundFate = Math.random() < chances.fate ? (modernRewards ? expeditionSeal?.fateShardReward ?? 1 : 1) : 0;
                }

                // Stamp daily tracking + consume escort bonus + apply currencies.
                const pets = Array.isArray(char.pets) ? char.pets as Array<Record<string, unknown>> : [];
                const petXpMult = modernRewards ? boonMult
                    : (tamerToken ? petTamerExpeditionMultFromRank(rank, char.profession) * (isFirstToday ? 2 : 1) : 1)
                        * boonMult * provisionRule.petXpMultiplier;
                const nextPets = pets.map((pet) => {
                    if (String(pet?.id ?? '') !== expeditionPetId) return pet;
                    const settled = settleServerPetExpedition(pet, expType ?? 'scout', durationMinutes, petXpMult,
                        modernRewards ? Number(expeditionSeal?.petXpReward ?? 0) : undefined);
                    petXpEarned = settled.xp;
                    // Settle the daily bond decay BEFORE charging the bold-route
                    // cost, so the deduction comes off the happiness the pet
                    // actually holds and the decay stamp advances with the write
                    // (shared/pet-happiness.ts). Charging a stale value would let a
                    // long expedition's collect settle against pre-decay happiness.
                    return happinessCost > 0
                        ? spendPetHappiness(settled.pet, happinessCost, Date.now())
                        : settled.pet;
                });
                const expeditionPet = pets.find((pet) => String(pet?.id ?? '') === expeditionPetId);
                expeditionStory = petExpeditionStory({
                    token: expeditionReceipt,
                    type: expType ?? 'scout',
                    place: expeditionSeal?.place ?? '',
                    biome: expeditionSeal?.biome ?? 'central',
                    outcome: choice.outcome,
                });
                const logEntry = {
                    id: expeditionReceipt,
                    settledAt: Date.now(),
                    petId: expeditionPetId,
                    petName: String(expeditionPet?.nickname ?? expeditionPet?.name ?? 'Companion').slice(0, 80),
                    expType: expType ?? 'scout',
                    risk: expeditionSeal?.risk ?? 'safe',
                    provision: expeditionSeal?.provision ?? 'none',
                    returnChoice,
                    returnOutcome: choice.outcome,
                    outcomeLabel: choice.label,
                    story: expeditionStory,
                    sector: expeditionSeal?.sector ?? 0,
                    place: expeditionSeal?.place ?? '',
                    region: expeditionSeal?.region ?? '',
                    biome: expeditionSeal?.biome ?? 'central',
                    ryo: ryoEarned,
                    petXp: petXpEarned,
                    tamerXp: expeditionXp,
                    foundBone,
                    foundAura,
                    foundFate,
                    materialRewards,
                    happinessCost,
                    firstExpedition,
                    escortBonus,
                };
                const priorLog = Array.isArray(char.petExpeditionLog)
                    ? char.petExpeditionLog as Array<Record<string, unknown>>
                    : [];
                const progressedCharacter = recordPetBreedingProgress({
                    ...materialRewards.reduce((next, reward) => addOwned(next, reward.itemId, reward.count, true), char),
                    ...redeemedReceipts,
                    pets: nextPets,
                    petExpeditionLog: [...priorLog.slice(-(PET_EXPEDITION_LOG_CAP - 1)), logEntry],
                    lastExpeditionClaimDate: today,
                    expeditionsClaimedToday: claimedToday + 1,
                    ryo: Number(char.ryo ?? 0) + ryoEarned,
                    boneCharms: Number(char.boneCharms ?? 0) + foundBone,
                    auraStones: Number(char.auraStones ?? 0) + foundAura,
                    fateShards: Number(char.fateShards ?? 0) + foundFate,
                    ...(tamerXpCredit ? { professionXp: tamerXpCredit.xp, professionRank: tamerXpCredit.rank } : {}),
                    ...(escortReady ? { petEscortBonusReady: false } : {}),
                }, {
                    kind: 'expedition-complete',
                    petElement: String(expeditionPet?.element ?? ''),
                    receipt: `expedition:${expeditionReceipt}`,
                }).character;
                return {
                    ok: true,
                    character: progressedCharacter,
                    value: null,
                    afterCommit: async () => {
                        if (expeditionTokenKey) await kv.del(expeditionTokenKey).catch(() => undefined);
                        // Only the committed, paying settle reaches here: a replayed
                        // receipt, the claim cap and a stale lease write nothing.
                        recordExpeditionHaul(playerName, expeditionReceipt, {
                            ryo: ryoEarned, boneCharms: foundBone, auraStones: foundAura, fateShards: foundFate,
                        }, progressedCharacter);
                    },
                };
            }));
            if (!settlement.ok) return res.status(settlement.status).json({ error: settlement.error });
            if (tokenAlreadySpent) {
                const current = await kv.get<Record<string, unknown>>(saveKey);
                // The lock callback may assign this replay record; TypeScript
                // does not model closure writes across the awaited boundary.
                const replay = replayedLog as Record<string, unknown> | null;
                if (replay) {
                    const currentChar = (current?.character ?? null) as Record<string, unknown> | null;
                    const replayedMissions = await replayExpeditionMissions(playerName, currentChar, replay, event, expeditionReceipt);
                    if (!await deliverPetExpeditionLegacy(playerName, expeditionReceipt, currentChar)) {
                        return res.status(503).json({
                            error: 'The expedition is safe, but its Legacy record is still being sealed. Retry the same expedition.',
                            code: 'legacy-delivery-pending',
                            retryable: true,
                        });
                    }
                    // Clan objective bars: the replay heals a credit the first report lost.
                    const replayCredit = expeditionReceipt
                        ? await creditClanObjective({ player: playerName, activity: 'petExpedition', eventId: `pet-expedition:${expeditionReceipt}` })
                        : null;
                    // Re-read: a re-report pays the profession XP its row owes into the save.
                    const settled = await kv.get<Record<string, unknown>>(saveKey);
                    return res.status(200).json({
                        ok: true,
                        ...(replayCredit ? { clanObjectiveCredit: replayCredit } : {}),
                        petTamer: isTamer,
                        replayed: true,
                        expeditionXp: Number(replay.tamerXp ?? 0),
                        petXpEarned: Number(replay.petXp ?? 0),
                        ryoEarned: Number(replay.ryo ?? 0),
                        foundBone: Number(replay.foundBone ?? 0),
                        foundAura: Number(replay.foundAura ?? 0),
                        foundFate: Number(replay.foundFate ?? 0),
                        materialRewards: Array.isArray(replay.materialRewards) ? replay.materialRewards : [],
                        story: String(replay.story ?? ''),
                        returnOutcome: String(replay.returnOutcome ?? 'secured'),
                        outcomeLabel: String(replay.outcomeLabel ?? 'Haul secured'),
                        happinessCost: Number(replay.happinessCost ?? 0),
                        character: settled?.character ?? null,
                        _saveVersion: Number(settled?._saveVersion ?? 0),
                        missionsCompleted: replayedMissions,
                    });
                }
                return res.status(200).json({ ok: true, petTamer: isTamer, reason: 'invalid-or-spent-expedition-token', ...NO_REWARD, character: current?.character ?? null, _saveVersion: Number(current?._saveVersion ?? 0) });
            }
            // failClosed: this credits real currency (ryo/bone/aura/fate), so under
            // sustained save-lock contention we abort before consuming the token.
            // A retry can then redeem the same completed expedition cleanly.

            // Daily cap reached — short-circuit cleanly with the same shape
            // the pre-lock cap check used to return.
            if (dailyCapHit) {
                const capRecord = await kv.get<Record<string, unknown>>(saveKey);
                return res.status(200).json({
                    ok: true,
                    petTamer: isTamer,
                    reason: 'daily-expedition-cap',
                    expeditionXp: 0,
                    ryoEarned: 0,
                    foundBone: 0,
                    foundAura: 0,
                    foundFate: 0,
                    materialRewards: [],
                    dailyClaims: dailyClaimCount,
                    dailyCap: dailyClaimCap,
                    resetAt: Date.parse(`${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}T00:00:00.000Z`),
                    missionsCompleted: [],
                    character: capRecord?.character ?? null,
                    _saveVersion: Number(capRecord?._saveVersion ?? 0),
                });
            }
        }

        // Mission progress and profession XP remain Pet Tamer-only. Other
        // professions keep their sealed currency, materials, and pet XP.
        let missionsCompleted: CompletedMissionInfo[] = [];
        let missionXpAwarded = 0;
        if (isTamer) {
            // Receipted under the expedition token, so the replay of a collect
            // whose report failed can count it once (replayExpeditionMissions).
            ({ missionsCompleted, xpAwarded: missionXpAwarded } = await reportExpeditionMissions(playerName, event, expeditionReceipt));
        }

        // The save receipt makes this exact expedition replayable (its Tamer XP
        // committed with it). Deliver after mission progress so a transient
        // Legacy write cannot strand it; a 503 retry resumes only this receipt
        // and never pays the expedition twice.
        if (isExpeditionEvent && expeditionReceipt) {
            const legacyRecord = await kv.get<Record<string, unknown>>(saveKey);
            if (!await deliverPetExpeditionLegacy(
                playerName,
                expeditionReceipt,
                (legacyRecord?.character ?? null) as Record<string, unknown> | null,
            )) {
                return res.status(503).json({
                    error: 'The expedition is safe, but its Legacy record is still being sealed. Retry the same expedition.',
                    code: 'legacy-delivery-pending',
                    retryable: true,
                });
            }
        }
        // Clan objective bars: one point per expedition that came home and paid
        // (the daily expedition cap returned above). The receipt dedupes a replay.
        const clanObjectiveCredit = isExpeditionEvent && expeditionReceipt
            ? await creditClanObjective({ player: playerName, activity: 'petExpedition', eventId: `pet-expedition:${expeditionReceipt}` })
            : null;

        // Re-read for the final post-grant state.
        const finalRecord = await kv.get<Record<string, unknown>>(saveKey);
        const finalChar = finalRecord?.character as Record<string, unknown> | undefined;

        return res.status(200).json({
            ok: true,
            petTamer: isTamer,
            expeditionXp,
            petXpEarned,
            ryoEarned,
            foundBone,
            foundAura,
            foundFate,
            materialRewards,
            story: expeditionStory,
            returnChoice,
            returnOutcome,
            outcomeLabel,
            happinessCost,
            firstExpedition,
            escortBonus,
            dailyClaims: dailyClaimCount + 1,
            dailyCap: dailyClaimCap,
            balances: {
                ryo: Number(finalChar?.ryo ?? 0),
                boneCharms: Number(finalChar?.boneCharms ?? 0),
                auraStones: Number(finalChar?.auraStones ?? 0),
                fateShards: Number(finalChar?.fateShards ?? 0),
            },
            missionXpAwarded,
            missionsCompleted,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
            ...(isTamer ? {
                professionXp: Number(finalChar?.professionXp ?? 0),
                professionRank: Number(finalChar?.professionRank ?? 1),
            } : {}),
            _saveVersion: Number(finalRecord?._saveVersion ?? 0),
            character: finalChar,
        });
    } catch (err) {
        if (isPlayerSaveVersionConflict(err)) return res.status(503).json(SAVE_VERSION_CONFLICT_REPLY);
        console.error('[missions/report-pet-event]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
