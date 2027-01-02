import { confirmedEconomySave, pendingEconomyIntent, economyIntentSettled } from './economy-request-intent';
import { AMBIGUOUS_ACTION_MESSAGE } from './ambiguous-action';
import type { Character } from '../types/character';
import type { ActiveJutsuTraining, QueuedJutsuTraining } from '../types/combat';

type Result = { ok?: boolean; replayed?: boolean; character?: Character; activeJutsuTraining?: ActiveJutsuTraining | null; _saveVersion?: number; cost?: number; refund?: number; error?: string };

/** Only install a complete timed lesson. Older saves may lack server tokens. */
export function isJutsuLesson(value: unknown): value is ActiveJutsuTraining {
    const lesson = value as ActiveJutsuTraining | undefined;
    const valid = (item: ActiveJutsuTraining | QueuedJutsuTraining) => typeof item?.jutsuId === "string" && !!item.jutsuId
        && typeof item.label === "string" && (item.serverToken == null || typeof item.serverToken === "string")
        && Number.isSafeInteger(item.fromLevel) && item.fromLevel >= 0 && item.toLevel === item.fromLevel + 1
        && Number.isSafeInteger(item.ryoCost) && item.ryoCost >= 0
        && (item.currency == null || item.currency === "ryo" || (item.currency === "honorSeals"
            && Number.isSafeInteger(item.sealCost) && Number(item.sealCost) > 0));
    return !!lesson && valid(lesson) && Number.isSafeInteger(lesson.startedAt)
        && Number.isSafeInteger(lesson.endsAt) && lesson.endsAt >= lesson.startedAt
        && (lesson.next == null || (valid(lesson.next) && Number.isSafeInteger(lesson.next.durationMs) && lesson.next.durationMs > 0));
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
/** Longest server-hinted wait worth one automatic retry; longer ones are surfaced. */
const MAX_HINTED_RETRY_MS = 1_500;

// Both the gateway and the training handler may ask us to wait.
function hintedRetryMs(response: Response, data: unknown): number {
    const value = Number((data as { retryAfterMs?: unknown } | null)?.retryAfterMs);
    const header = response.headers.get('Retry-After')?.trim();
    const hint = !header ? 0 : /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
    return Math.max(0, Number.isFinite(hint) ? hint : 0, Number.isFinite(value) ? value : 0);
}

export async function mutateJutsuRyoTraining(playerName: string, action: 'start' | 'complete' | 'cancel' | 'finish' | 'queue' | 'cancel-queue' | 'advance', extra: Record<string, unknown>): Promise<Result> {
    const { bonusPct, ...rest } = extra;
    // A lost unlock must not become the first paid lesson on the next click.
    const intent = pendingEconomyIntent('progression', ['/api/training/jutsu-ryo', playerName.trim().toLowerCase(),
        action, rest.serverToken, rest.queuedToken, rest.jutsuId, rest.expectedFromLevel, rest.payWith]);
    const init: RequestInit = { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...rest, playerName, action, requestId: intent.requestId,
            ...(bonusPct === undefined ? {} : { trainingBonusPct: bonusPct }) }) };
    let lastError = AMBIGUOUS_ACTION_MESSAGE;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const response = await fetch('/api/training/jutsu-ryo', { ...init, signal: AbortSignal.timeout(20_000) });
            const data = await response.json().catch(() => null) as Result | null;
            if (response.ok) {
                if (!data || data.ok === false || data.error || !confirmedEconomySave(data, playerName)
                    || (data.activeJutsuTraining !== null && !isJutsuLesson(data.activeJutsuTraining))
                    || (!data.replayed && action === 'queue' && !data.activeJutsuTraining?.next)
                    || (!data.replayed && action === 'start' && Number(rest.expectedFromLevel) > 0 && !data.activeJutsuTraining)) {
                    return { error: AMBIGUOUS_ACTION_MESSAGE };
                }
                intent.complete();
                return data;
            }
            if (economyIntentSettled(response.status, data)) intent.complete();
            const hinted = hintedRetryMs(response, data);
            lastError = response.status === 408 || response.status >= 500
                ? AMBIGUOUS_ACTION_MESSAGE
                : response.status === 429 && hinted > 0
                ? `Jutsu training is busy. Try again in ${Math.max(1, Math.ceil(hinted / 1000))}s.`
                : data?.error || (RETRYABLE_STATUS.has(response.status)
                ? 'Jutsu training is temporarily busy. Please retry.'
                : 'Jutsu training was rejected.');
            if (!RETRYABLE_STATUS.has(response.status) || attempt === 1) break;
            if (hinted > MAX_HINTED_RETRY_MS) break;
            const delay = hinted > 0 ? hinted + 50 : 250;
            await new Promise((resolve) => globalThis.setTimeout(resolve, delay));
        } catch {
            lastError = AMBIGUOUS_ACTION_MESSAGE;
            if (attempt === 0) await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
        }
    }
    return { error: lastError };
}
