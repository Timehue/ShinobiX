import type { Character } from '../types/character';
import type { SoloPveSession } from './solo-pve-api';
import type { StorySettlementDelivery } from '../../../shared/story-settlement-presentation';
import { recordServerConfirmedPlayEvent } from './google-play-games';
import { confirmedEconomySave, economyCharacterMatches } from './economy-request-intent';

/*
 * Server-authoritative story-boss combat (mirrors lib/hollow-gate-combat-api).
 * /api/story/boss-start seals the CURRENT milestone into a Solo-PvE session;
 * /api/story/settle (runId channel) pays the story reward only from the
 * completed, winning server session — the client never attests the outcome.
 */

export type StoryBossStartResult = {
    ok: boolean;
    runId: string;
    session: SoloPveSession;
    error?: string;
};

export type StoryBossSettleResult = {
    ok: boolean;
    replayed?: boolean;
    token?: string;
    progress: number;
    xp: number; // retired (character XP removed) — servers send 0
    statPoints?: number; // one-time milestone stat-pool grant
    ryo: number;
    auraDust: number;
    finale: boolean;
    title?: string;
    /** Card records minted by this authoritative settlement. */
    chronicleCards?: string[];
    character?: Character | null;
    _saveVersion?: number;
    error?: string;
    delivery?: StorySettlementDelivery;
    /** Local result card while a committed finale waits for its separate village confirmation. */
    villageConfirmationPending?: boolean;
};

/** Adopt the character immediately. Only a fully verified victory should
 * run the returned follow-up, inside the fight's existing retry scope. */
export type AdoptStorySettlement = (result: StoryBossSettleResult) => void | ((signal?: AbortSignal) => Promise<void>);

/** A committed reward with unfinished verification remains retryable. */
export class StorySettlementDeliveryError extends Error {
    readonly settlement: StoryBossSettleResult;
    constructor(message: string, settlement: StoryBossSettleResult) {
        super(message);
        this.settlement = settlement;
    }
}

async function readStoryStart(response: Response, kind: 'academy-spar' | 'story-boss', fallback: string): Promise<StoryBossStartResult> {
    const data = await response.json().catch(() => null) as StoryBossStartResult | null;
    const session = data?.session;
    if (!response.ok || data?.ok !== true || typeof data.runId !== 'string' || !data.runId
        || session?.runtime !== 'solo-pve' || session.sessionId !== data.runId || session.encounter?.kind !== kind
        || !Number.isFinite(session.player?.hp) || !Number.isFinite(session.enemy?.hp)) {
        throw new Error(data?.error ?? fallback);
    }
    return data;
}

type StoryFight = { playerName: string; runId: string };

function paidSettlement(value: Partial<StoryBossSettleResult> | null | undefined, fight: StoryFight): value is StoryBossSettleResult & { ok: true; character: Character } {
    if (value?.ok !== true || !economyCharacterMatches(value.character, fight.playerName)) return false;
    const { delivery, token, chronicleCards, statPoints } = value;
    // Older replies omitted the token. Never accept an explicit receipt for
    // another run, including inside a partial delivery response.
    return (token === undefined || token === 'run:' + fight.runId)
        && [value.progress, value.ryo, value.auraDust, statPoints ?? 0].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)
        && typeof value.finale === 'boolean' && (value.title === undefined || typeof value.title === 'string')
        && (chronicleCards === undefined || (Array.isArray(chronicleCards) && chronicleCards.every(id => typeof id === 'string' && !!id)))
        && (delivery === undefined || (delivery?.battle === 'confirmed' && delivery.personalReward === 'committed'
            && ['confirmed', 'unavailable'].includes(delivery.combatRecord)
            && ['confirmed', 'not-applicable', 'pending', 'unavailable'].includes(delivery.legacyRecord)));
}

async function readStorySettlement(response: Response, fight: StoryFight, fallback: string): Promise<StoryBossSettleResult> {
    const data = await response.json().catch(() => null) as (Partial<StoryBossSettleResult> & {
        rewardCommitted?: boolean; settlement?: StoryBossSettleResult;
    }) | null;
    const { settlement, rewardCommitted } = data ?? {};
    if (!response.ok || !paidSettlement(data, fight) || !confirmedEconomySave(data, fight.playerName)) {
        if (rewardCommitted === true && settlement?.delivery && paidSettlement(settlement, fight)) {
            // An older server can confirm the grant without returning a save
            // version. Show the receipt, but never replace the current character.
            const receipt = confirmedEconomySave(settlement, fight.playerName)
                ? settlement : { ...settlement, character: undefined };
            throw new StorySettlementDeliveryError(data?.error ?? fallback, receipt);
        }
        throw new Error(data?.error ?? fallback);
    }
    // The optional fight archive can expire after a win. A pending Legacy
    // record still needs the original run's retry before the next chapter.
    if (data.delivery?.legacyRecord === 'pending' || data.delivery?.legacyRecord === 'unavailable') {
        throw new StorySettlementDeliveryError(fallback, data);
    }
    return data;
}

export async function startStoryBossCombat(params: {
    playerName: string;
}): Promise<StoryBossStartResult> {
    const response = await fetch('/api/story/boss-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
    });
    return readStoryStart(response, 'story-boss', 'The story battle could not start.');
}

export async function settleStoryBossCombat(params: {
    playerName: string;
    runId: string;
}): Promise<StoryBossSettleResult> {
    const response = await fetch('/api/story/settle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, kind: 'storyBoss' }),
    });
    const result = await readStorySettlement(response, params, 'The story reward could not be verified.');
    // Story progression advances only on this server-sealed boss settlement;
    // a recovered response must not count the chapter twice.
    if (!result.replayed) {
        if (Number.isSafeInteger(result.progress) && result.progress >= 0) {
            void recordServerConfirmedPlayEvent('story_chapter_completed', { chapter: result.progress });
        }
    }
    return result;
}

/*
 * The onboarding spar, sealed the same way (step 5 of the AI-fight migration).
 * /api/story/spar-start owns the dummy end to end — no opponent, level or stat
 * is sent — and the settle below pays from the completed session instead of the
 * mint-at-start token the local spar had to attest with.
 */
export async function startAcademySparCombat(params: {
    playerName: string;
}): Promise<StoryBossStartResult> {
    const response = await fetch('/api/story/spar-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
    });
    return readStoryStart(response, 'academy-spar', 'The sparring match could not start.');
}

export async function settleAcademySparCombat(params: {
    playerName: string;
    runId: string;
}): Promise<StoryBossSettleResult> {
    const response = await fetch('/api/story/settle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, kind: 'academySparring' }),
    });
    return readStorySettlement(response, params, 'The sparring reward could not be verified.');
}
