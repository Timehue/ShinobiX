import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayer } from '../_auth.js';
import { withKvLock } from '../_lock.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { recordEconomySaveDeltas } from '../_economy.js';
import { normalizeTitleKey } from '../_titles-registry.js';
import { promoSupporterFlag } from '../_subscription.js';
import type { PlayGamesRewardBundle } from '../../shared/play-games-rewards.js';
import { acknowledgePlayRewardPurchase, consumePlayRewardPurchase, verifyPlayRewardPurchase } from './_google-publisher.js';
import { claimPlayGamesReward, PlayRewardClaimError, type PlayRewardClaimDependencies, type PlayRewardReceipt } from './_rewards-core.js';

/** A replay-only claim found no grant in this save: the receipt paid another account. */
const NOT_THIS_ACCOUNT = { ok: false as const, status: 409, error: 'This Play reward receipt is already linked to another account.' };

/** The save's server-stamped `createdAt`, or null when it has none. */
export async function readSaveBornAt(playerName: string): Promise<number | null> {
    const save = await kv.get<{ character?: { createdAt?: unknown } }>(`save:${playerName}`);
    const raw = save?.character?.createdAt;
    const createdAt = Number(raw);
    return raw !== undefined && raw !== null && Number.isFinite(createdAt) ? createdAt : null;
}

/** The production wiring. Exported so tests run the real save writes with only Google faked. */
export const defaultDependencies: PlayRewardClaimDependencies = {
    readBornAt: readSaveBornAt,
    getReceipt: (key) => kv.get<PlayRewardReceipt>(key),
    setReceipt: (key, value) => kv.set(key, value),
    withLock: (key, action) => withKvLock(key, action, {
        ttlSec: 45,
        maxAttempts: 8,
        baseBackoffMs: 30,
        failClosed: true,
    }),
    verifyPurchase: verifyPlayRewardPurchase,
    acknowledgePurchase: acknowledgePlayRewardPurchase,
    consumePurchase: consumePlayRewardPurchase,
    grantTitle: async (playerName, title, options) => {
        const result = await mutatePlayerSave(playerName, ({ character }) => {
            const serverTitles = Array.isArray(character.serverTitles)
                ? character.serverTitles.filter((value): value is string => typeof value === 'string')
                : [];
            const alreadyOwned = serverTitles.some((owned) => normalizeTitleKey(owned) === normalizeTitleKey(title));
            if (alreadyOwned) {
                return { ok: true as const, character, value: { alreadyOwned: true }, write: false };
            }
            if (options?.replayOnly) return NOT_THIS_ACCOUNT;
            return {
                ok: true as const,
                character: { ...character, serverTitles: [...serverTitles, title] },
                value: { alreadyOwned: false },
            };
        });
        if (!result.ok) return result;
        return {
            ok: true,
            alreadyOwned: result.value.alreadyOwned,
            character: result.character,
            saveVersion: result._saveVersion,
        };
    },
    grantRyo: async (playerName, amount, purchaseDigest, options) => {
        const result = await mutatePlayerSave(playerName, ({ character }) => {
            const receipts = Array.isArray(character.playRewardPurchaseReceipts)
                ? character.playRewardPurchaseReceipts.filter((value): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))
                : [];
            if (receipts.includes(purchaseDigest)) {
                return { ok: true as const, character, value: { alreadyOwned: true }, write: false };
            }
            if (options?.replayOnly) return NOT_THIS_ACCOUNT;
            const balance = Math.max(0, Math.floor(Number(character.ryo) || 0));
            return {
                ok: true as const,
                character: {
                    ...character,
                    ryo: Math.min(Number.MAX_SAFE_INTEGER, balance + amount),
                    // Permanent hash receipts stay co-written with the credit.
                    // Play Console limits this repeatable offer to one per week.
                    playRewardPurchaseReceipts: [...receipts, purchaseDigest],
                },
                value: { alreadyOwned: false },
                // Economy telemetry (I-19): the Ryo cache, once per purchase digest.
                afterCommit: (committed) => {
                    void recordEconomySaveDeltas({ txnBase: `play.reward-ryo:${purchaseDigest}`, player: playerName, source: 'play.reward-ryo', before: character, after: committed.character });
                },
            };
        });
        if (!result.ok) return result;
        return {
            ok: true,
            alreadyOwned: result.value.alreadyOwned,
            character: result.character,
            saveVersion: result._saveVersion,
        };
    },
    grantBundle: async (playerName, bundle, purchaseDigest, options) => {
        const result = await mutatePlayerSave(playerName, ({ character }) => {
            const next = applyPlayRewardBundle(character, bundle, purchaseDigest);
            if (!next) return { ok: true as const, character, value: { alreadyOwned: true }, write: false };
            if (options?.replayOnly) return NOT_THIS_ACCOUNT;
            return {
                ok: true as const,
                character: next,
                value: { alreadyOwned: false },
                // Economy telemetry (I-19): the bundle's ryo, Fate Shards and Bone Charms.
                afterCommit: (committed) => {
                    void recordEconomySaveDeltas({ txnBase: `play.reward-bundle:${purchaseDigest}`, player: playerName, source: 'play.reward-bundle', before: character, after: committed.character });
                },
            };
        });
        if (!result.ok) return result;
        return {
            ok: true,
            alreadyOwned: result.value.alreadyOwned,
            character: result.character,
            saveVersion: result._saveVersion,
        };
    },
};

const PURCHASE_DIGEST = /^[a-f0-9]{64}$/;

function wallet(character: Record<string, unknown>, field: string, amount: number): number {
    const balance = Math.max(0, Math.floor(Number(character[field]) || 0));
    return Math.min(Number.MAX_SAFE_INTEGER, balance + amount);
}

/**
 * The character after opening a reward bundle, or null when this purchase
 * already opened it. The digest receipt, the currencies and the Supporter days
 * are one save write, so a retry can never pay part of the box twice.
 */
export function applyPlayRewardBundle(
    character: Record<string, unknown>,
    bundle: PlayGamesRewardBundle,
    purchaseDigest: string,
    now: number = Date.now(),
): Record<string, unknown> | null {
    const receipts = Array.isArray(character.playRewardPurchaseReceipts)
        ? character.playRewardPurchaseReceipts.filter((value): value is string => typeof value === 'string' && PURCHASE_DIGEST.test(value))
        : [];
    if (receipts.includes(purchaseDigest)) return null;
    const supporter = promoSupporterFlag(character, bundle.supporterDays, now);
    return {
        ...character,
        ryo: wallet(character, 'ryo', bundle.ryo),
        fateShards: wallet(character, 'fateShards', bundle.fateShards),
        boneCharms: wallet(character, 'boneCharms', bundle.boneCharms),
        ...(supporter ? { patreon: supporter } : {}),
        playRewardPurchaseReceipts: [...receipts, purchaseDigest],
    };
}

export function createPlayRewardClaimHandler(
    dependencies: PlayRewardClaimDependencies = defaultDependencies,
    authenticate: (req: VercelRequest, name: string) => Promise<string | null> = authedPlayer,
    rateLimit: (req: VercelRequest, res: VercelResponse, name: string) => Promise<boolean> =
        (req, res, name) => enforceRateLimitKv(req, res, 'play-reward-claim', 12, 60_000, name),
) {
    return async function playRewardClaimHandler(req: VercelRequest, res: VercelResponse) {
        cors(res, req);
        if (req.method === 'OPTIONS') return res.status(200).end();
        if (req.method !== 'POST') return res.status(405).end();
        try {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
            const playerName = safeName(String(body.playerName ?? ''));
            if (!playerName) return res.status(400).json({ error: 'Invalid player.' });
            const identity = await authenticate(req, playerName);
            if (!identity) return res.status(401).json({ error: 'Sign in to claim this Play reward.' });
            if (identity !== playerName) return res.status(403).json({ error: 'Claim the reward for the currently signed-in shinobi.' });
            if (!(await rateLimit(req, res, identity))) return;
            if (!String(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON ?? '').trim()) {
                return res.status(503).json({ error: 'Play reward delivery is not configured yet.' });
            }

            const result = await claimPlayGamesReward({
                playerName: identity,
                productId: String(body.productId ?? ''),
                purchaseToken: String(body.purchaseToken ?? ''),
            }, dependencies);
            return res.status(200).json({ ok: true, ...result });
        } catch (error) {
            if (error instanceof PlayRewardClaimError) return res.status(error.status).json({ error: error.message });
            console.error('[play/reward-claim]', safeLogValue(error));
            return res.status(503).json({ error: 'Play reward delivery is temporarily unavailable. Please retry.' });
        }
    };
}

export default createPlayRewardClaimHandler();
