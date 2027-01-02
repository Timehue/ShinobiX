import { playGamesRewardProduct, type PlayGamesRewardProduct } from '../../../shared/play-games-rewards';
import { hasPlayerSave } from './save-version';
import { isAppShell } from './surface';
import { takeEarlyPlayRewardEvents } from './play-reward-event-inbox';

type PlayGamesRequest = Record<string, unknown>;
type PlayGamesResponse = { available?: boolean; configured?: boolean; accepted?: boolean };
export type PlayRewardPurchase = { productId: string; purchaseToken: string };
export type PlayRewardBundleContents = { ryo: number; fateShards: number; boneCharms: number; supporterDays: number };
export type PlayRewardClaimResponse = {
    ok: true;
    rewardLabel: string;
    title?: string;
    ryo?: number;
    bundle?: PlayRewardBundleContents;
    granted: boolean;
    alreadyOwned: boolean;
    acknowledged: boolean;
    character?: unknown;
    saveVersion?: number;
};

/** One readable line for what a reward box paid, e.g. after the server opens it. */
export function describePlayRewardBundle(bundle: PlayRewardBundleContents): string {
    const parts = [
        bundle.ryo > 0 ? `${bundle.ryo.toLocaleString()} Ryo` : null,
        bundle.fateShards > 0 ? `${bundle.fateShards.toLocaleString()} Fate Shards` : null,
        bundle.boneCharms > 0 ? `${bundle.boneCharms.toLocaleString()} Bone Charms` : null,
        bundle.supporterDays > 0 ? `${bundle.supporterDays} days of Shinobi Supporter` : null,
    ].filter((part): part is string => part !== null);
    if (parts.length <= 1) return parts[0] ?? '';
    return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
const pendingRewardPurchases: PlayRewardPurchase[] = [];
const rewardPurchaseListeners = new Set<(purchase: PlayRewardPurchase) => void>();

function receivePlayRewardPurchases(detail: unknown): void {
    if (!Array.isArray(detail)) return;
    for (const value of detail) {
        if (!value || typeof value !== 'object') continue;
        const candidate = value as Partial<PlayRewardPurchase>;
        if (typeof candidate.productId !== 'string' || typeof candidate.purchaseToken !== 'string') continue;
        if (!playGamesRewardProduct(candidate.productId) || candidate.purchaseToken.length < 16 || candidate.purchaseToken.length > 4096) continue;
        if (pendingRewardPurchases.some((item) => item.productId === candidate.productId && item.purchaseToken === candidate.purchaseToken)) continue;
        const purchase = { productId: candidate.productId, purchaseToken: candidate.purchaseToken };
        if (rewardPurchaseListeners.size === 0) {
            pendingRewardPurchases.push(purchase);
            continue;
        }
        for (const listener of rewardPurchaseListeners) listener(purchase);
    }
}

function receivePlayRewardEvent(event: Event): void {
    if (event instanceof CustomEvent) receivePlayRewardPurchases(event.detail);
}

if (typeof window !== 'undefined') {
    window.addEventListener('shinobiPlayRewardPurchases', receivePlayRewardEvent);
    for (const detail of takeEarlyPlayRewardEvents()) receivePlayRewardPurchases(detail);
}

/** Subscribe to purchase receipts found by native Billing on app start/resume. */
export function onPlayRewardPurchases(listener: (purchase: PlayRewardPurchase) => void): () => void {
    rewardPurchaseListeners.add(listener);
    const queued = pendingRewardPurchases.splice(0, pendingRewardPurchases.length);
    for (const purchase of queued) listener(purchase);
    return () => rewardPurchaseListeners.delete(listener);
}

export function playRewardLabelForProduct(productId: string): string | null {
    return playGamesRewardProduct(productId)?.label ?? null;
}

/** An incomplete reply may follow a successful grant. Don't merge that save or
 * describe a different reward. Reopening rechecks the same server receipt. */
function confirmsPlayReward(data: Partial<PlayRewardClaimResponse>, product: PlayGamesRewardProduct): boolean {
    if (data.rewardLabel !== product.label || typeof data.granted !== 'boolean'
        || typeof data.alreadyOwned !== 'boolean' || typeof data.acknowledged !== 'boolean') return false;
    if (product.kind === 'title') return data.title === product.title && data.ryo === undefined && data.bundle === undefined;
    if (product.kind === 'ryo') return data.ryo === product.amount && data.title === undefined && data.bundle === undefined;
    const bundle = data.bundle;
    return !!bundle && data.ryo === undefined && data.title === undefined
        && bundle.ryo === product.contents.ryo && bundle.fateShards === product.contents.fateShards
        && bundle.boneCharms === product.contents.boneCharms && bundle.supporterDays === product.contents.supporterDays;
}

/** Send only the receipt to the server; the active game session supplies identity. */
export async function claimPlayRewardPurchase(
    playerName: string,
    purchase: PlayRewardPurchase,
): Promise<PlayRewardClaimResponse> {
    const product = playGamesRewardProduct(purchase.productId);
    if (!product) throw new Error('This Play reward is not supported.');
    const response = await fetch('/api/play/reward-claim', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerName, productId: purchase.productId, purchaseToken: purchase.purchaseToken }),
    });
    const data = await response.json().catch(() => ({})) as Partial<PlayRewardClaimResponse> & { error?: string };
    if (!response.ok || data?.ok !== true) {
        throw new Error(typeof data?.error === 'string' && data.error || 'Could not claim this Play reward. Please try again.');
    }
    if (!confirmsPlayReward(data, product)
        || !hasPlayerSave({ character: data.character, _saveVersion: data.saveVersion }, playerName)) {
        throw new Error('The game could not confirm this Play reward. Reopen the game to sync your save.');
    }
    return data as PlayRewardClaimResponse;
}

type FlutterWebViewBridge = {
    callHandler?: (name: string, request: PlayGamesRequest) => Promise<unknown>;
};

function invokePlayGames(request: PlayGamesRequest): Promise<unknown> | null {
    if (typeof window === 'undefined' || !isAppShell()) return null;
    const bridge = (window as Window & { flutter_inappwebview?: FlutterWebViewBridge }).flutter_inappwebview;
    if (typeof bridge?.callHandler !== 'function') return null;
    try {
        return bridge.callHandler('shinobiPlayGames', request).catch(() => null);
    } catch {
        return null;
    }
}

/** Mirror only new unlocks returned by /api/achievements/sync after save commit. */
export function mirrorServerAchievementUnlocks(ids: readonly string[] | null | undefined): void {
    if (!ids?.length) return;
    for (const key of ids) {
        if (/^[a-z0-9_-]{1,64}$/i.test(key)) {
            void invokePlayGames({ action: 'unlockAchievement', key });
        }
    }
}

export async function isPlayGamesAuthenticated(): Promise<boolean> {
    const result = await invokePlayGames({ action: 'status' }) as PlayGamesResponse & { authenticated?: boolean } | null;
    return result?.available === true && result.authenticated === true;
}

/**
 * Emit a schema-configured Game Stats event after its gameplay result is
 * server-confirmed. Callers must not use this for client-predicted outcomes.
 */
export function recordServerConfirmedPlayEvent(
    key: string,
    properties: Record<string, string | number | boolean> = {},
): Promise<PlayGamesResponse | null> | null {
    if (!/^[a-z0-9_-]{1,64}$/i.test(key)) return null;
    return invokePlayGames({ action: 'recordEvent', key, properties }) as Promise<PlayGamesResponse | null> | null;
}

/** Platform UI is opened only in direct response to a player's deliberate tap. */
export function showPlayGamesAchievements(): Promise<boolean> | null {
    const result = invokePlayGames({ action: 'showAchievements' });
    return result ? result.then(value => value === true) : null;
}
