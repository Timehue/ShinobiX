import { randomUUID } from 'node:crypto';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { relevelAiProfile, type RelevelableProfile } from '../_ai-level-curves.js';
import { kv } from '../_storage.js';
import { resolveNaturalWanderer } from '../sector/_wanderer-encounter.js';
import { QUEST_BOOK, finalStageIndex, parseQuestbookSeal, questStage, stageTimerMs } from '../sector/_questbook.js';
import { STORY_RECKONINGS, ownedItemCount, parseStoryReckoningSeal } from '../sector/_story-reckoning.js';
import { bountyExpired, findBounty, normalizeBoard } from '../pvp/_bounty.js';
import { CONTRACT_HUNTER_COOLDOWN_MS, contractHunterCooldownKey, deriveContractHunter } from '../../shared/contract-hunter.js';
import { huntMissionById } from './_mission-catalog.js';
import { clampHuntQuality, huntQualityTier } from '../../shared/hunt-opening.js';
import { huntFormationFor } from './_hunt-trail.js';
import { savedCurrentSector } from './_mission-progress-receipt.js';
import { loadAiFightProfile, type AiFightProfile } from './_ai-fight-encounter.js';
import { ordinaryAiProfile } from './_ordinary-ai-encounter.js';
import { isOrdinaryPveEncounterId } from '../../shared/ordinary-pve-encounter.js';
import { MAX_CHALLENGE_AI_LOADOUT_JUTSU, progressiveOrdinaryAiJutsuIds, resolveAiProfileJutsu } from '../_ai-opponent-loadout.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { pveDifficultyHpMultiplier } from '../_pve-difficulty.js';
import { computeAiFightBaseReward } from './_ai-fight-token.js';
import { MAX_WILD_SECTOR, sectorBiomeOf } from '../../shared/sector-geo.js';
import { coastBiomeOf } from '../../shared/coast-world.js';
import { coastCastPortrait } from '../../shared/coast-cast.js';
import { COAST_MIN_LEVEL, COAST_REGION_LEVELS, coastRegionOf, isCoastSector } from '../../shared/world-maps.js';
import { applyQuestFightWin, questFightStart } from '../quests/_fight.js';
import { assertQuestClanStanding } from '../quests/_clan-facts.js';
import { coastGarrisonFightStart, coastGarrisonGuard } from '../coast/_land.js';
import { coastRematchFightStart } from '../coast/_rematch.js';
import { tideRunFightStart } from '../coast/_tide-run.js';
import { merchantFightStart } from '../world/_merchant-run.js';
import { smugglerFightStart } from '../world/_smuggler-run.js';
import { manhuntFightStart } from '../world/_manhunt.js';
import { infilFightStart } from '../world/_infiltration.js';
import { messengerFightStart } from '../world/_sealed-messenger.js';
import { holdoutFightStart } from '../world/_bandit-holdout.js';
import { masterFightStart } from '../world/_wandering-master.js';
import { weeklyOpFightStart } from '../world/_weekly-operation.js';
import { coastPatrolFightStart, coastPatrolName, coastPatrolStanding } from '../coast/_patrols.js';
import { banditAmbushReady, ordinaryWandererEncounter, parseWandererId, WANDERER_MAX_INDEX, WANDERER_NIGHT_INDEX } from '../../shared/wanderer-roster.js';
import { ROAD_NEMESIS_NAME, roadNemesisPresentAt, roadNemesisTier, roadNemesisTitle } from '../../shared/road-nemesis.js';
import { riftSealOf, riftSpawnCombatLevel, type RiftSealView } from '../../shared/wanderer-extra-slots.js';
import { parseRiftQuestSeal } from '../sector/_rift-quest.js';
import { patrolNameFor, patrolStance } from '../../shared/village-patrol.js';
import { getSectorOwnerVillage } from '../_sector-war-store.js';
import { activeVillageWarEnemiesOf } from '../world-state.js';
import { activeWorldCrisisEncounter } from '../world-crisis/_state.js';
import { narrativeGroupFor } from '../../shared/narrative-groups.js';
import { worldModePortrait } from '../../shared/world-mode-portrait.js';
import {
    isWorldAiFightKind,
    worldContextWinProofCount,
    type WorldAiFightActivePointer,
    type WorldAiFightContext,
    type WorldAiFightPendingChain,
    type WorldAiFightPendingOutcome,
    type WorldAiFightRequest,
} from '../../shared/world-ai-fight.js';

const MAX_WORLD_SECTOR = MAX_WILD_SECTOR;
/** The lowest level a coast garrison guard stands at in each region. */
const COAST_GARRISON_LEVEL_FLOOR = COAST_REGION_LEVELS.map(([low]) => low);
/** World fights must remain resumable/payable for at least the active solo-PvE
 * session's 30-minute lifetime. Ordinary AI tokens keep their existing TTL. */
export const WORLD_AI_FIGHT_TTL_SECONDS = 30 * 60;
export const WORLD_AI_ACTIVE_TTL_SECONDS = WORLD_AI_FIGHT_TTL_SECONDS;
export const WORLD_AI_CHAIN_TTL_SECONDS = 60 * 60;
export const WORLD_AI_BOUNTY_COOLDOWN_SECONDS = CONTRACT_HUNTER_COOLDOWN_MS / 1_000;

export type WorldAiFightSpec = {
    profile: AiFightProfile;
    context: WorldAiFightContext;
    environment: { biome: string };
};

export type HuntTrailState = {
    missionId: string;
    runId: string;
    progress: number;
    quality: number;
    acceptedAt: number;
    receiptResetPending?: boolean;
    decisionId?: string;
    packPending?: boolean;
    packSettled?: boolean;
    targetDefeated?: boolean;
    targetProofId?: string;
    lastDecision?: {
        id: string;
        sector: number;
        stage: number;
        choiceId: string;
        ambush: boolean;
        progress: number;
        quality: number;
        nextSector: number;
        decidedAt?: number;
    };
};

export type WorldAiChainLease = {
    playerName: string;
    chainId: string;
    kind: 'wanderer-ambush' | 'hunt-pack';
    sourceId: string;
    sector: number;
    nextStage: number;
    inFlightStage: number | null;
    status: 'active' | 'closed';
    lastProofId?: string;
    createdAt: number;
};

type WorldAiChainStore = Pick<typeof kv, 'get' | 'set' | 'del'>;

type QuestBossSpec = {
    name: string;
    statBonus: number;
    levelOffset: number;
    loadoutId: 'bruiser' | 'boss' | 'burst' | 'defender';
    scalesWithRivalry?: boolean;
};

const QUEST_BOSSES: Record<string, QuestBossSpec> = {
    'ashbound-raider': { name: 'Ashbound Raider', statBonus: 2, levelOffset: 1, loadoutId: 'bruiser' },
    'bell-wraith': { name: 'The Bell-Wraith', statBonus: 6, levelOffset: 2, loadoutId: 'boss' },
    'bandit-captain-goro': { name: 'Bandit Captain Goro', statBonus: 3, levelOffset: 1, loadoutId: 'bruiser' },
    'puppeteer-itoguchi': { name: 'Itoguchi, the Hand', statBonus: 5, levelOffset: 2, loadoutId: 'boss' },
    'hunter-shirakawa': { name: 'Hunter-Nin Shirakawa', statBonus: 6, levelOffset: 2, loadoutId: 'burst' },
    // Kept in the authoritative catalog for completeness even though its
    // Quest Book stage is resolved by the pet-combat runtime, not World AI.
    'raiju-storm-hound': { name: 'Raijū, the Storm-Hound', statBonus: 7, levelOffset: 2, loadoutId: 'boss' },
    'house-kuroban': { name: 'Kuroban, the Bodyguard', statBonus: 4, levelOffset: 1, loadoutId: 'bruiser' },
    'ashbound-cinder': { name: 'Cinder', statBonus: 3, levelOffset: 0, loadoutId: 'burst' },
    'ashbound-slag': { name: 'Slag', statBonus: 4, levelOffset: 0, loadoutId: 'defender' },
    'kazan-ashbound': { name: 'Kazan the Ashbound', statBonus: 8, levelOffset: 3, loadoutId: 'boss', scalesWithRivalry: true },
};

const STORY_BOSSES: Record<string, QuestBossSpec> = {
    'story-reckoning-vanta-ninth': { name: 'Warden Sesk', statBonus: 4, levelOffset: 2, loadoutId: 'boss' },
    'story-reckoning-mori-working-copy': { name: 'Redactor Sella', statBonus: 4, levelOffset: 2, loadoutId: 'boss' },
    'story-reckoning-yura-exemption': { name: 'Meter-Warden Kree', statBonus: 4, levelOffset: 2, loadoutId: 'boss' },
    'story-reckoning-iro-sealed-shelf': { name: 'The Auction-Enforcer', statBonus: 4, levelOffset: 2, loadoutId: 'boss' },
    'story-reckoning-harrow-unbought': { name: 'Counterfeit Broker Vael', statBonus: 5, levelOffset: 3, loadoutId: 'boss' },
};


function finiteInt(value: unknown, min: number, max: number): number | null {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function cleanWorldAiFightRequest(raw: unknown): WorldAiFightRequest | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Record<string, unknown>;
    if (!isWorldAiFightKind(value.kind)) return null;
    const sourceId = typeof value.sourceId === 'string' ? value.sourceId.trim().slice(0, 96) : '';
    const crisis = value.kind === 'world-crisis';
    // A quest line's fights are the one kind that can stand on the Unmapped
    // Coast, whose sectors sit outside the home range. Every other kind keeps
    // the home bound, so no home encounter can be started from the coast.
    // A land contest's garrison fight is the other; it exists only on the coast.
    const onCoast = isCoastSector(Math.floor(Number(value.sector)));
    const coastOnly = value.kind === 'coast-garrison' || value.kind === 'coast-patrol' || value.kind === 'coast-rematch' || value.kind === 'tide-run';
    if (coastOnly && !onCoast) return null;
    const coastSector = (value.kind === 'quest-line' || coastOnly) && onCoast ? Math.floor(Number(value.sector)) : null;
    const sector = coastSector ?? finiteInt(value.sector, crisis ? 0 : 1, MAX_WORLD_SECTOR);
    if (!sourceId || !/^[A-Za-z0-9:_-]+$/.test(sourceId) || sector == null) return null;
    if (crisis && sector !== 0) return null;
    const stage = value.stage == null ? undefined : finiteInt(value.stage, 0, 9);
    if (value.stage != null && stage == null) return null;
    const chainId = typeof value.chainId === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(value.chainId) ? value.chainId : undefined;
    const decisionId = typeof value.decisionId === 'string' && /^[A-Za-z0-9:_-]{1,96}$/.test(value.decisionId) ? value.decisionId : undefined;
    const encounterId = isOrdinaryPveEncounterId(value.encounterId) ? value.encounterId : undefined;
    if (value.encounterId != null && (!encounterId || value.kind !== 'wanderer')) return null;
    const stageValue = stage ?? 0;
    const chained = value.kind === 'wanderer-ambush' || value.kind === 'hunt-pack';
    if (!chained && (stageValue !== 0 || chainId || decisionId)) return null;
    if (value.kind === 'wanderer-ambush' && decisionId) return null;
    if (value.kind === 'hunt-pack' && !decisionId) return null;
    if (chained && ((stageValue === 0 && chainId) || (stageValue > 0 && !chainId))) return null;
    return { kind: value.kind, sourceId, sector, ...(stage != null ? { stage } : {}), ...(chainId ? { chainId } : {}), ...(decisionId ? { decisionId } : {}), ...(encounterId ? { encounterId } : {}) };
}

export function worldAiActiveKey(playerName: string): string {
    return `world-ai-active:${playerName}`;
}

export function cleanWorldAiActivePointer(raw: unknown): WorldAiFightActivePointer | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Partial<WorldAiFightActivePointer>;
    if (typeof value.playerName !== 'string' || typeof value.token !== 'string' || typeof value.sessionId !== 'string') return null;
    const context = value.context;
    if (!context || !isWorldAiFightKind(context.kind) || typeof context.sourceId !== 'string') return null;
    const createdAt = Number(value.createdAt);
    if (!Number.isSafeInteger(createdAt) || createdAt < 0) return null;
    return value as WorldAiFightActivePointer;
}

export function newWorldChainId(): string {
    return randomUUID().replace(/-/g, '');
}

export function worldHuntKillEvidenceId(proofId: string): string {
    return `huntkill_${proofId}`.slice(0, 96);
}

export function cleanWorldAiPendingChain(raw: unknown): WorldAiFightPendingChain | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Partial<WorldAiFightPendingChain>;
    const request = cleanWorldAiFightRequest(value.request);
    const createdAt = Number(value.createdAt);
    if (!request || (request.kind !== 'wanderer-ambush' && request.kind !== 'hunt-pack')
        || !request.chainId || (request.stage ?? 0) <= 0
        || typeof value.displayName !== 'string'
        || !Number.isSafeInteger(createdAt) || createdAt < 0) return null;
    return { request: request as WorldAiFightPendingChain['request'], displayName: value.displayName.slice(0, 80), createdAt };
}

export function cleanWorldAiPendingOutcome(raw: unknown): WorldAiFightPendingOutcome | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as Partial<WorldAiFightPendingOutcome>;
    const sector = finiteInt(value.sector, 1, MAX_WORLD_SECTOR);
    const createdAt = Number(value.createdAt);
    if (value.kind !== 'wanderer-ambush-reward'
        || value.sourceId !== 'wanderer-ambush'
        || typeof value.claimId !== 'string' || !/^[A-Za-z0-9:_-]{8,128}$/.test(value.claimId)
        || typeof value.chainId !== 'string' || !/^[A-Za-z0-9_-]{8,96}$/.test(value.chainId)
        || sector == null || !Number.isSafeInteger(createdAt) || createdAt < 0) return null;
    return { kind: value.kind, claimId: value.claimId, chainId: value.chainId, sourceId: value.sourceId, sector, createdAt };
}

export function sameWorldAiFightRequest(a: WorldAiFightRequest, b: WorldAiFightRequest): boolean {
    return a.kind === b.kind && a.sourceId === b.sourceId && a.sector === b.sector
        && (a.stage ?? 0) === (b.stage ?? 0)
        && (a.chainId ?? '') === (b.chainId ?? '')
        && (a.decisionId ?? '') === (b.decisionId ?? '')
        && (a.encounterId ?? '') === (b.encounterId ?? '');
}

export { worldContextWinProofCount };

/** Advance the durable Quest Book / Story Reckoning seal from the exact sealed
 * world-boss proof. Called inside report-ai-fight's payout save mutation so a
 * tab crash cannot land the kill while losing the story transition. */
export function applyWorldAiDurableProgression(
    record: Record<string, unknown>,
    character: Record<string, unknown>,
    context: WorldAiFightContext,
    outcome: 'win' | 'loss' | 'draw' | 'forfeit' | 'unknown',
    now = Date.now(),
): { character: Record<string, unknown>; recordPatch?: Record<string, unknown> } {
    if (outcome !== 'win' || !context.sealVersion) return { character };

    if (context.kind === 'quest-line') {
        // The win passes the quest stage, and grants a drop, in this same save
        // write. A stale or retried settlement finds a different seal and
        // changes nothing (api/quests/_fight.ts).
        return applyQuestFightWin(record, character, { questId: context.sourceId, stage: context.stage, sealVersion: context.sealVersion }, now);
    }

    if (context.kind === 'questbook-boss') {
        const seal = parseQuestbookSeal(record.activeQuestbookSeal);
        const entry = seal ? QUEST_BOOK[seal.id] : undefined;
        const stage = entry?.stages[seal?.stage ?? -1];
        if (!seal || seal.id !== context.sourceId || seal.stage !== context.stage
            || `${seal.id}:${seal.stage}:${seal.baseline}:${seal.at ?? 0}` !== context.sealVersion
            || worldContextWinProofCount(character, {
                kind: context.kind, sourceId: context.sourceId, stage: context.stage, sealVersion: context.sealVersion,
            }) < Math.max(1, Math.floor(Number(stage?.count) || 1))) return { character };
        if (!entry || !stage?.bossId || stage.metric !== 'totalAiKills' || seal.stage >= finalStageIndex(entry)) {
            return { character };
        }
        const nextIndex = seal.stage + 1;
        const nextStage = entry.stages[nextIndex]!;
        const timerMs = stageTimerMs(nextStage);
        const nextSeal = {
            id: seal.id,
            stage: nextIndex,
            baseline: Number(character[nextStage.metric]) || 0,
            at: now,
            ...(timerMs > 0 ? { deadline: now + timerMs } : {}),
            choices: { ...(seal.choices ?? {}) },
        };
        return {
            character: {
                ...character,
                activeQuestbook: {
                    id: nextSeal.id,
                    stage: nextSeal.stage,
                    baseline: nextSeal.baseline,
                    target: nextStage.count,
                    deadline: nextSeal.deadline ?? null,
                    choices: nextSeal.choices,
                },
            },
            recordPatch: { activeQuestbookSeal: nextSeal },
        };
    }

    if (context.kind === 'story-reckoning') {
        const seal = parseStoryReckoningSeal(record.activeStoryReckoningSeal);
        const def = STORY_RECKONINGS[context.sourceId];
        if (!seal || !def || seal.id !== context.sourceId || seal.stage !== 'task'
            || `${seal.id}:${seal.stage}:${seal.baseline}:${seal.at}` !== context.sealVersion
            || def.metric !== 'totalAiKills'
            || worldContextWinProofCount(character, {
                kind: context.kind, sourceId: context.sourceId, stage: context.stage, sealVersion: context.sealVersion,
            }) < Math.max(1, Math.floor(Number(def.target) || 1))) return { character };
        const inventory = Array.isArray(character.inventory) ? [...character.inventory] : [];
        if (ownedItemCount(character, def.dropItemId) < 1) inventory.push(def.dropItemId);
        const nextSeal = { ...seal, stage: 'return' as const };
        return {
            character: {
                ...character,
                inventory,
                activeStoryReckoning: {
                    id: def.id,
                    stage: 'return',
                    metric: def.metric,
                    baseline: seal.baseline,
                    target: def.target,
                    dropItemId: def.dropItemId,
                },
            },
            recordPatch: { activeStoryReckoningSeal: nextSeal },
        };
    }
    return { character };
}

export function worldAiChainKey(playerName: string, kind: string, sourceId: string): string {
    return `world-ai-chain:${playerName}:${kind}:${sourceId}`;
}

/** Both the map and the encounter gate use the original receipt time, even after a delayed retry. */
export function worldAiBountyWindow(settledAt: number, now = Date.now()): { until: number; ex: number } | null {
    const until = settledAt + CONTRACT_HUNTER_COOLDOWN_MS;
    if (!Number.isSafeInteger(until) || until <= now) return null;
    return { until, ex: Math.ceil((until - now) / 1000) };
}

export function worldAiBountyCooldownKey(playerName: string, sourceId: string): string {
    return contractHunterCooldownKey(playerName, sourceId);
}

function cleanWorldAiChainLease(raw: unknown): WorldAiChainLease | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = raw as WorldAiChainLease;
    if ((value.kind !== 'wanderer-ambush' && value.kind !== 'hunt-pack') || typeof value.chainId !== 'string') return null;
    if (value.status !== 'active' && value.status !== 'closed') return null;
    return value;
}

/** Single-flight cursor: one token per wave and exact next-stage ordering. */
export async function reserveWorldAiChainStage(playerName: string, context: WorldAiFightContext, store: WorldAiChainStore = kv): Promise<void> {
    if ((context.kind !== 'wanderer-ambush' && context.kind !== 'hunt-pack') || !context.chainId) return;
    const key = worldAiChainKey(playerName, context.kind, context.sourceId);
    const existing = cleanWorldAiChainLease(await store.get(key));
    if (context.stage === 0) {
        if (existing?.status === 'active') {
            // The first encounter can expire while its longer-lived wave marker remains.
            // No completed or extended fight may be replaced by this cleanup.
            const abandoned = existing.nextStage === 0 && existing.inFlightStage === 0 && !existing.lastProofId
                && Number.isSafeInteger(existing.createdAt)
                && Date.now() - existing.createdAt >= WORLD_AI_ACTIVE_TTL_SECONDS * 1000
                && !await store.get(worldAiActiveKey(playerName));
            if (!abandoned) throw new Error('world-chain-already-active');
        }
        const lease: WorldAiChainLease = {
            playerName, chainId: context.chainId, kind: context.kind, sourceId: context.sourceId,
            sector: context.sector, nextStage: 0, inFlightStage: 0, status: 'active', createdAt: Date.now(),
        };
        await store.set(key, lease, { ex: WORLD_AI_CHAIN_TTL_SECONDS });
        return;
    }
    if (!existing || existing.status !== 'active'
        || existing.chainId !== context.chainId
        || existing.sector !== context.sector
        || existing.nextStage !== context.stage
        || existing.inFlightStage !== null) {
        throw new Error('world-chain-cursor-mismatch');
    }
    await store.set(key, { ...existing, inFlightStage: context.stage }, { ex: WORLD_AI_CHAIN_TTL_SECONDS });
}

export async function releaseWorldAiChainStage(playerName: string, context: WorldAiFightContext, store: WorldAiChainStore = kv): Promise<void> {
    if ((context.kind !== 'wanderer-ambush' && context.kind !== 'hunt-pack') || !context.chainId) return;
    const key = worldAiChainKey(playerName, context.kind, context.sourceId);
    const existing = cleanWorldAiChainLease(await store.get(key));
    if (!existing || existing.chainId !== context.chainId || existing.inFlightStage !== context.stage) return;
    if (context.stage === 0 && existing.nextStage === 0) await store.del(key);
    else await store.set(key, { ...existing, inFlightStage: null }, { ex: WORLD_AI_CHAIN_TTL_SECONDS });
}

/** Reconstruct/repair the ephemeral chain cursor from the durable save proof.
 * This covers a process death after report saved the prior win but before it
 * advanced the lease, and a lease TTL expiring while the player was offline. */
export async function repairWorldAiChainForPending(
    playerName: string,
    character: Record<string, unknown>,
    pending: WorldAiFightPendingChain,
    store: WorldAiChainStore = kv,
): Promise<void> {
    const request = pending.request;
    const stage = request.stage;
    const priorWin = worldChainWin(character, request, request.chainId, stage - 1);
    if ((request.kind !== 'wanderer-ambush' && request.kind !== 'hunt-pack')
        || stage <= 0 || !priorWin) {
        throw new Error('world-chain-proof-missing');
    }
    const key = worldAiChainKey(playerName, request.kind, request.sourceId);
    const existing = cleanWorldAiChainLease(await store.get(key));
    if (existing && (existing.chainId !== request.chainId || existing.kind !== request.kind
        || existing.sourceId !== request.sourceId || existing.sector !== request.sector)) {
        throw new Error('world-chain-cursor-mismatch');
    }
    const repaired: WorldAiChainLease = {
        playerName,
        chainId: request.chainId,
        kind: request.kind,
        sourceId: request.sourceId,
        sector: request.sector,
        nextStage: stage,
        inFlightStage: null,
        status: 'active',
        lastProofId: typeof priorWin.proofId === 'string' ? priorWin.proofId : existing?.lastProofId,
        createdAt: existing?.createdAt ?? pending.createdAt,
    };
    if (!existing || existing.status !== 'active' || existing.nextStage !== stage || existing.inFlightStage !== null) {
        await store.set(key, repaired, { ex: WORLD_AI_CHAIN_TTL_SECONDS });
    }
}

export async function settleWorldAiChainStage(
    playerName: string,
    context: WorldAiFightContext,
    outcome: 'win' | 'loss' | 'draw' | 'forfeit' | 'unknown',
    proofId: string,
    store: WorldAiChainStore = kv,
    replayed = false,
): Promise<void> {
    if ((context.kind !== 'wanderer-ambush' && context.kind !== 'hunt-pack') || !context.chainId) return;
    const key = worldAiChainKey(playerName, context.kind, context.sourceId);
    const existing = cleanWorldAiChainLease(await store.get(key));
    if (existing?.lastProofId === proofId) return;
    // Only a server-confirmed save receipt may acknowledge a superseded wave.
    // If this wave is still in flight, finish the interrupted settlement below.
    if (replayed && (!existing || existing.chainId !== context.chainId
        || existing.status === 'closed' || existing.nextStage > context.stage)) return;
    if (!existing || existing.status !== 'active' || existing.chainId !== context.chainId
        || existing.sector !== context.sector || existing.inFlightStage !== context.stage) {
        throw new Error('world-chain-settlement-cursor-mismatch');
    }
    const closed = outcome !== 'win' || context.finalStage === true;
    await store.set(key, {
        ...existing,
        status: closed ? 'closed' : 'active',
        nextStage: closed ? existing.nextStage : context.stage + 1,
        inFlightStage: null,
        lastProofId: proofId,
    }, { ex: WORLD_AI_CHAIN_TTL_SECONDS });
}

/** Reconstruct one natural wanderer from the exact roster algorithm the World
 * Map uses (shared/wanderer-roster.ts — the SAME function, not a mirror), for
 * the server's current window, honouring the player's relocation map. Other
 * server entrypoints import this rather than accepting the client's
 * preview/name/verb as encounter authority. Returns `{ id: archetype, verb,
 * name, level }` — `id` is the ARCHETYPE id (callers store it as archetypeId). */
export function resolveNaturalWorldWanderer(sourceId: string, character: Record<string, unknown>, requestedSector: number, now: number, riftSeal: RiftSealView | null = null) {
    const w = resolveNaturalWanderer(sourceId, now, character, requestedSector, riftSeal);
    if (!w) return null;
    return { id: w.archetype, verb: w.verb, name: w.name, level: w.level };
}

function template(loadout: QuestBossSpec['loadoutId']): AiFightProfile {
    const id = loadout === 'boss' ? 'builtin-ai-central-champion'
        : loadout === 'defender' ? 'builtin-ai-mist-sentinel'
        : loadout === 'burst' ? 'builtin-ai-ember-duelist'
        : 'builtin-ai-rogue-ninja';
    const profile = builtinAiProfile(id);
    if (!profile) throw new Error(`Missing built-in AI template: ${id}`);
    return structuredClone(profile) as unknown as AiFightProfile;
}

export function worldRuntimeAiProfile(id: string, name: string, level: number, statBonus: number, loadout: QuestBossSpec['loadoutId'], challenge = false): AiFightProfile {
    const base = { ...template(loadout), id, name } as unknown as RelevelableProfile;
    if (!challenge || level < 61) return relevelAiProfile(base, level, statBonus) as unknown as AiFightProfile;
    const source = template(loadout);
    const sourceIds = Array.isArray(source.jutsuIds) ? source.jutsuIds.filter((id): id is string => typeof id === 'string') : [];
    // Named threats keep identity and progression bonuses. Their old
    // attrition shell is replaced by a shorter, trained tactical fight.
    // Give their legal stat budget its authored specialty and enough learned
    // follow-ups to contest a prepared player, rather than a new damage scale.
    const ordinaryKit = progressiveOrdinaryAiJutsuIds(source.id, level, 'elite');
    const ids = ordinaryKit ?? [...new Set([...sourceIds,
        'starter-nin-lightning-4', 'starter-buki-earth-2', 'starter-nin-earth-2', 'starter-buki-wind-1'])].slice(0, MAX_CHALLENGE_AI_LOADOUT_JUTSU);
    const trained = relevelAiProfile(base, level, statBonus, 0, resolveAiProfileJutsu(sourceIds));
    return { ...trained,
        // Their old thick armor compensated for sparse attacks. Keep the
        // full trained rotation should threaten through play rather than
        // require an attrition build to get through the shell.
        armorRawDR: Math.min(trained.armorRawDR, .35),
        hp: Math.ceil(maxHpForLevel(trained.level) * (loadout === 'boss' ? 1.2 : 1.1) / pveDifficultyHpMultiplier(trained.level)),
        jutsuIds: ids, rules: [], pveNamedChallenge: true, pveDifficulty: 'elite',
        tacticalTell: 'A trained rotation and counter blade punish repeated attacks. Clear Reflect or wait out its stance before committing a burst; Cleanse damaging conditions. Weapon swings recover for five rounds and signatures for seven.',
    } as unknown as AiFightProfile;
}

/** The missions' and world events' fighters carry their own face. Display only: nothing in the fight reads it. */
export const runtimeProfile: typeof worldRuntimeAiProfile = (id, name, ...rest) => {
    const profile = worldRuntimeAiProfile(id, name, ...rest);
    const avatarImage = worldModePortrait(id, name);
    return avatarImage ? { ...profile, avatarImage } : profile;
};

function playerLevel(character: Record<string, unknown>): number {
    return Math.max(1, Math.min(100, Math.floor(Number(character.level) || 1)));
}

function serverHuntTrail(character: Record<string, unknown>, missionId: string): HuntTrailState | null {
    const all = character.serverHuntTrails;
    if (!all || typeof all !== 'object' || Array.isArray(all)) return null;
    const value = (all as Record<string, unknown>)[missionId];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const state = value as HuntTrailState;
    return state.missionId === missionId && typeof state.runId === 'string' ? state : null;
}

function accepted(save: Record<string, unknown>, id: string): boolean {
    return Array.isArray(save.acceptedMissionIds) && save.acceptedMissionIds.some((value) => value === id);
}

function questChoiceBonus(id: string, choices?: Record<string, string>): number {
    const entry = QUEST_BOOK[id];
    if (!entry || !choices) return 0;
    let total = 0;
    for (const stage of entry.stages) {
        const choice = stage.choice?.options.find((option) => option.key === choices[stage.key]);
        total += Math.max(0, Math.floor(Number(choice?.bossStatBonus) || 0));
    }
    return total;
}

type ChainLocation = Pick<WorldAiFightRequest, 'kind' | 'sourceId' | 'sector'>;

function worldChainWin(character: Record<string, unknown>, request: ChainLocation, chainId: string, stage: number) {
    const wins = Array.isArray(character.worldAiChainWins) ? character.worldAiChainWins as Record<string, unknown>[] : [];
    return wins.find(entry => entry?.chainId === chainId
        && (entry.stage === stage || entry.stage === String(stage))
        && entry.kind === request.kind && entry.sourceId === request.sourceId
        && Number(entry.sector) === request.sector);
}

// Recovery and the reward claim must agree about the stages actually won.
// In particular, a missing stage cannot count as the first (zero) wave.
export function completedWorldChain(character: Record<string, unknown>, request: ChainLocation, chainId: string): boolean {
    const stages = request.kind === 'wanderer-ambush' ? 4 : request.kind === 'hunt-pack' ? 3 : 0;
    for (let stage = 0; stage < stages; stage++) {
        if (!worldChainWin(character, request, chainId, stage)) return false;
    }
    return stages > 0;
}

// Daily-capped ambush rewards can stay pending until tomorrow. Later hunts
// share this 40-win history and must leave the four outstanding proofs intact.
function winsBeforeNextWave(character: Record<string, unknown>): Record<string, unknown>[] {
    const wins = Array.isArray(character.worldAiChainWins) ? character.worldAiChainWins as Record<string, unknown>[] : [];
    if (wins.length < 40) return wins;
    const pending = cleanWorldAiPendingOutcome(character.worldAiPendingOutcome);
    if (!pending) return wins.slice(-39);
    const ambush = { kind: 'wanderer-ambush' as const, sourceId: pending.sourceId, sector: pending.sector };
    const reserved = new Set<Record<string, unknown>>();
    for (let stage = 0; stage < 4; stage++) {
        const win = worldChainWin(character, ambush, pending.chainId, stage);
        if (win) reserved.add(win);
    }
    let drop = wins.length - 39;
    return wins.filter(win => {
        if (drop <= 0 || reserved.has(win)) return true;
        drop--;
        return false;
    });
}

/** Repair old saves whose completed handoff survived an omitted-key merge.
 * Require every sealed win for this exact chain; invalid eligibility alone is
 * never permission to discard an unfinished fight or an unpaid outcome. */
export function clearCompletedWorldAiPendingChain(character: Record<string, unknown>): Record<string, unknown> {
    const pending = cleanWorldAiPendingChain(character.worldAiPendingChain);
    if (!pending) return character;
    const request = pending.request;
    if (!completedWorldChain(character, request, request.chainId)) return character;
    return { ...character, worldAiPendingChain: null };
}

function requireChain(request: WorldAiFightRequest, character: Record<string, unknown>, stages: number, generatedChainId: string) {
    const stage = request.stage ?? 0;
    if (stage < 0 || stage >= stages) throw new Error('world-chain-stage-invalid');
    if (stage === 0) {
        if (request.chainId) throw new Error('world-chain-unexpected-id');
        return { stage, chainId: generatedChainId };
    }
    if (!request.chainId || !worldChainWin(character, request, request.chainId, stage - 1)) throw new Error('world-chain-proof-missing');
    return { stage, chainId: request.chainId };
}

/** Reconstruct a reachable World Map encounter entirely from server-owned state. */
export async function buildWorldAiFightSpec(params: {
    playerName: string;
    request: WorldAiFightRequest;
    save: Record<string, unknown>;
    now?: number;
    generatedChainId?: string;
}): Promise<WorldAiFightSpec> {
    const now = params.now ?? Date.now();
    const request = params.request;
    const character = params.save.character as Record<string, unknown> | undefined;
    if (!character) throw new Error('world-save-missing');
    const settledSector = savedCurrentSector(params.save);
    if (request.kind !== 'world-crisis' && (!Number.isFinite(settledSector) || settledSector !== request.sector)) throw new Error('world-sector-mismatch');
    const level = playerLevel(character);
    const generatedChainId = params.generatedChainId ?? newWorldChainId();

    if (request.kind === 'world-crisis') {
        const encounter = await activeWorldCrisisEncounter({
            playerName: params.playerName,
            character,
            sourceId: request.sourceId,
        });
        const scaledBonus = Math.min(encounter.statBonus, Math.max(0, Math.floor(level / 12)));
        return {
            profile: runtimeProfile(`world-crisis-${encounter.sourceId}`, encounter.name, level + 1, scaledBonus, encounter.loadoutId, true),
            environment: { biome: encounter.biome },
            context: {
                kind: request.kind,
                sourceId: encounter.sourceId,
                sector: 0,
                stage: 0,
                displayName: encounter.name,
                finalStage: true,
                crisisVillage: encounter.village,
            },
        };
    }

    const environment = { biome: coastBiomeOf(request.sector) ?? sectorBiomeOf(request.sector) };

    if (request.kind === 'quest-line') {
        // Everything about the fight comes from the stored quest stage. The
        // request names the quest and the sector the player is standing in.
        // A clan quest's fight asks what its other stages ask: the same clan, and long enough in it.
        await assertQuestClanStanding(params.playerName, params.save, request.sourceId);
        const start = questFightStart(params.save, request.sourceId, request.sector);
        const { fight } = start;
        const profileId = `world-questline-${start.questId}-${fight.id}`;
        const portrait = coastCastPortrait(fight.castId);
        return {
            // A boss with forms carries its plan on the profile; the fight seals it as it is built (api/solo-pve/_ai-encounter.ts).
            // Its cut-out portrait, when it has one, is sealed the same way: the fight screen draws the foe from the
            // sealed profile and from nothing the client sends, and a form's cut-scene is played over that picture.
            profile: { ...runtimeProfile(profileId, start.displayName, level + fight.levelOffset, fight.statBonus, fight.loadoutId, true),
                ...(portrait ? { avatarImage: portrait } : {}),
                ...(fight.forms ? { bossTransformation: fight.forms } : {}) },
            environment,
            context: {
                kind: request.kind, sourceId: start.questId, sector: request.sector, stage: start.stage,
                displayName: start.displayName, finalStage: true, sealVersion: start.sealVersion,
                ...(start.hold ? { questHold: start.hold } : {}),
            },
        };
    }

    if (request.kind === 'coast-garrison') {
        // A garrison fight for a land contest. Whether this player may fight it is
        // read from the contest itself: its window, its frozen roster, their own cap.
        const contest = await coastGarrisonFightStart(params.playerName, params.save, request.sector, request.sourceId, now);
        // The Unmoored post their own guard. A clan's is stronger the taller its Landing stands.
        const guard = await coastGarrisonGuard(contest);
        const floor = COAST_GARRISON_LEVEL_FLOOR[coastRegionOf(request.sector) - 1] ?? COAST_MIN_LEVEL;
        return {
            profile: runtimeProfile(`world-coast-garrison-${request.sector}`, guard.name, Math.min(100, Math.max(level, floor)), guard.statBonus, 'defender', false),
            environment,
            context: { kind: request.kind, sourceId: contest.id, sector: request.sector, stage: 0, displayName: guard.name, finalStage: true },
        };
    }

    if (request.kind === 'coast-rematch') {
        // A rematch depot: the raiders face the holders' guard, the holders the raiders' ambush.
        // Who may fight is read from the rematch row: its window, the clans, the depot's marks.
        const depot = await coastRematchFightStart(params.playerName, params.save, request.sector, request.sourceId, now);
        const floor = COAST_GARRISON_LEVEL_FLOOR[coastRegionOf(request.sector) - 1] ?? COAST_MIN_LEVEL;
        return {
            profile: runtimeProfile(`world-coast-rematch-${depot.side}`, depot.name, Math.min(100, Math.max(level, floor)), depot.statBonus, depot.side === 'raiders' ? 'defender' : 'bruiser', false),
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: depot.name, finalStage: true },
        };
    }

    if (request.kind === 'tide-run') {
        // A Tide Run chest fight: whether this player may fight it is read from the week's row.
        const fight = await tideRunFightStart(params.save, request.sector, request.sourceId, now);
        const floor = COAST_GARRISON_LEVEL_FLOOR[coastRegionOf(request.sector) - 1] ?? COAST_MIN_LEVEL;
        return {
            profile: runtimeProfile(`world-coast-tide-${request.sector}`, fight.name, Math.min(100, Math.max(level, floor)), fight.statBonus, 'defender', false),
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'merchant-run') {
        // A fight beside the walking merchant: his caravan guards for a raider, road bandits
        // for a guard. Who may start it is read from the run's row, and starting it ties that foe up.
        const fight = await merchantFightStart(params.save, request.sector, request.sourceId, now);
        return {
            profile: runtimeProfile(`world-merchant-${fight.foe}-${request.sector}`, fight.name, level, fight.statBonus, fight.foe === 'guard' ? 'defender' : 'bruiser', false),
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'weekly-op') {
        // The next fight at the captain's camp in the player's weekly Operation: an outer guard, or the captain
        // behind his Hold. Which one, and how hard, is read from the player's own row and from nothing they send.
        const fight = await weeklyOpFightStart(params.save, request.sector, request.sourceId, now);
        return {
            profile: { ...runtimeProfile(`world-weekly-op-${fight.archetype}-${request.sector}`, fight.name, level + fight.levelOffset, fight.statBonus, fight.archetype, true),
                ...(fight.forms ? { bossTransformation: fight.forms } : {}) },
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true,
                ...(fight.hold ? { questHold: fight.hold } : {}) },
        };
    }

    if (request.kind === 'holdout') {
        // A cellar sentry, or the next fight of the player's assault, sealed from the holdout as it stands now.
        const fight = await holdoutFightStart(params.save, request.sector, request.sourceId, now);
        return {
            profile: { ...runtimeProfile(`world-holdout-${fight.stage.kind}-${request.sector}`, fight.name, level + fight.levelOffset, fight.statBonus, fight.archetype, fight.challenge), openingHpShare: fight.hpShare,
                ...(fight.bossTransformation ? { bossTransformation: fight.bossTransformation } : {}) },
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'master') {
        // The Wandering Master, as hurt as this player has left him. Which part of the bout it is, his health and
        // his forms are read from the player's own bout and from nothing they send.
        const fight = await masterFightStart(params.save, request.sector, request.sourceId, now);
        const base = runtimeProfile(`world-master-${fight.stage}-${request.sector}`, fight.name, level + fight.levelOffset, fight.statBonus, fight.archetype, true);
        return {
            profile: { ...base, openingHpShare: fight.hpShare,
                ...(fight.bossTransformation ? { bossTransformation: fight.bossTransformation } : {}) },
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'messenger') {
        // A courier's guard for a raider who has waylaid it, or the informant's minder. Who may start it is read from the event's row.
        const fight = await messengerFightStart(params.save, request.sector, request.sourceId, now);
        return {
            profile: runtimeProfile(`world-messenger-${fight.foe}-${request.sector}`, fight.name, level, fight.statBonus, fight.foe === 'guard' ? 'defender' : 'bruiser', false),
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'infiltration') {
        // The sentry who has caught the player in the cellars. Which sentry, and that one has them at all,
        // is read from the player's own job and from nothing they send.
        const fight = await infilFightStart(params.save, request.sector, request.sourceId, now);
        return {
            profile: runtimeProfile(`world-infiltration-${request.sector}`, fight.name, level, fight.statBonus, 'bruiser', true),
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'manhunt') {
        // The deserter the player has tracked down. Whether he is in this sector, and how the fight opens
        // (ambushed, cornered or ready), is read from the player's own hunt and from nothing they send.
        const fight = await manhuntFightStart(params.save, request.sector, request.sourceId, now);
        const base = runtimeProfile(`world-manhunt-${fight.opening}-${request.sector}`, fight.name, level + 1, fight.statBonus, 'burst', true);
        return {
            profile: { ...base, openingHpShare: fight.hpShare },
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'smuggler-run') {
        // A fight for the road on the player's own smuggler's run: the bandits or the border patrol
        // blocking the sector they have just walked into. Whether it is theirs to start is read from their row.
        const fight = await smugglerFightStart(params.save, request.sector, request.sourceId, now);
        return {
            profile: runtimeProfile(`world-smuggler-${fight.hazard}-${request.sector}`, fight.name, level, fight.statBonus, fight.hazard === 'patrol' ? 'defender' : 'bruiser', false),
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: fight.name, finalStage: true },
        };
    }

    if (request.kind === 'coast-patrol') {
        // One of the coast's daily patrols or beasts. Its level is the sector's own, never the player's.
        const patrol = await coastPatrolFightStart(params.playerName, request.sector, request.sourceId, now);
        // The same name the board showed: who the Unmoored are to this player depends on the quests they have finished.
        const name = coastPatrolName(patrol.kind, coastPatrolStanding(request.sector, params.save));
        return {
            profile: runtimeProfile(`world-coast-patrol-${patrol.kind.id}`, name, patrol.level, patrol.kind.statBonus, patrol.kind.loadoutId, false),
            environment,
            context: { kind: request.kind, sourceId: patrol.id, sector: request.sector, stage: 0, displayName: name, finalStage: true },
        };
    }

    if (request.kind === 'wanderer') {
        if (request.sourceId === 'nemesis') {
            const nemesis = character.wandererNemesis as Record<string, unknown> | undefined;
            if (!nemesis || typeof nemesis !== 'object') throw new Error('world-nemesis-missing');
            // Kagero walks only the sectors his per-player presence gate opens
            // (shared/road-nemesis.ts), the same rule the map draws him from.
            if (!roadNemesisPresentAt(String(character.name ?? params.playerName), request.sector, now)) throw new Error('world-nemesis-not-here');
            const tier = roadNemesisTier(nemesis);
            const name = roadNemesisTitle(tier);
            // Capped at 100 like the level the map and dialog show for him.
            return { profile: runtimeProfile('world-wanderer-nemesis', name, Math.min(100, level + tier), Math.min(12, tier * 2), 'bruiser', true), environment,
                context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: name, finalStage: true } };
        }
        // The rift creature answers only to the SEALED rift on the save record,
        // never to the client-writable character.activeRiftQuest mirror.
        // riftSealOf applies the same festival-sector fallback the map draws from.
        const riftSeal = riftSealOf({ activeRiftQuest: parseRiftQuestSeal(params.save.activeRiftQuestSeal) });
        const natural = resolveNaturalWanderer(request.sourceId, now, character, request.sector, riftSeal);
        // 'contest' is the rival miner's optional fight over his seam.
        if (!natural || (natural.verb !== 'attack' && natural.verb !== 'contest')) throw new Error('world-wanderer-not-attackable');
        const encounter = natural ? ordinaryWandererEncounter(natural, level, request.sector, computeAiFightBaseReward(character)) : null;
        if (request.encounterId && request.encounterId !== encounter?.id) throw new Error('world-encounter-preview-stale');
        if (encounter) return {
            profile: { ...ordinaryAiProfile(encounter), id: `world-wanderer-${request.sourceId}` },
            environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: encounter.displayName, encounter, finalStage: true },
        };
        // The authored rift quest retains its separate player + 1 burst fight;
        // it does not roll ordinary difficulty or change its quest contract.
        if (natural.archetype !== 'riftspawn') throw new Error('world-wanderer-not-attackable');
        return { profile: runtimeProfile(`world-wanderer-${request.sourceId}`, natural.name, riftSpawnCombatLevel(level), 0, 'burst', true), environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: natural.name, finalStage: true } };
    }

    if (request.kind === 'patrol') {
        const wanderer = resolveNaturalWorldWanderer(request.sourceId, character, request.sector, now);
        if (!wanderer || wanderer.verb !== 'patrol') throw new Error('world-wanderer-not-patrol');
        const village = typeof character.village === 'string' ? character.village : '';
        const enemies = village ? await activeVillageWarEnemiesOf(village) : [];
        // The village that holds the sector owns its patrol (shared/village-patrol.ts).
        // Your own village's patrol does not fight you.
        const owner = await getSectorOwnerVillage(request.sector);
        const stance = patrolStance(owner, village, enemies);
        if (stance === 'home') throw new Error('world-patrol-own-village');
        // A warring holder's patrol fights as a Captain. A rival at peace is the
        // spar its dialog offers; only an unclaimed road keeps the old rule that
        // any war of yours hardens the patrol.
        const hostile = stance === 'rivalWar' || (stance === null && enemies.length > 0);
        const base = patrolNameFor(owner, stance, wanderer.name);
        const name = hostile ? `${base} Captain` : base;
        return { profile: runtimeProfile(`world-patrol-${request.sourceId}`, name, level + (hostile ? 3 : 1), hostile ? 7 : 3, hostile ? 'defender' : 'bruiser', hostile), environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: name, finalStage: true } };
    }

    if (request.kind === 'bounty-hunter') {
        const cooldown = await kv.get<{ until?: unknown }>(worldAiBountyCooldownKey(params.playerName, request.sourceId));
        if (Number(cooldown?.until) > now) throw new Error('world-bounty-cooldown');
        const board = normalizeBoard(await kv.get('pvp:bounties'));
        const bounty = findBounty(board, String(character.name ?? params.playerName));
        if (!bounty || bountyExpired(bounty, now)) throw new Error('world-bounty-missing');
        // The hunter is derived from the SHARED bounty record + this player's
        // validated level / settled sector (shared/contract-hunter.ts — the same
        // function every client in the sector renders from). Nothing in the
        // request body shapes it: a sourceId that does not match the derived id
        // is a stale or forged hunter and is refused.
        const hunter = deriveContractHunter(bounty, { name: bounty.target, level, currentSector: request.sector });
        if (!hunter) throw new Error('world-bounty-missing');
        if (request.sourceId !== hunter.id) throw new Error('world-bounty-stale');
        return { profile: runtimeProfile(`world-bounty-${request.sourceId}`, hunter.name, hunter.level, hunter.power, 'boss', true), environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: hunter.name, finalStage: true } };
    }

    if (request.kind === 'wanderer-ambush') {
        if (request.sourceId !== 'wanderer-ambush' || !banditAmbushReady(character.robberStreak)) throw new Error('world-ambush-ineligible');
        if (!request.stage && cleanWorldAiPendingOutcome(character.worldAiPendingOutcome)) {
            throw new Error('Reopen the World Map to collect your previous ambush reward first. If you reached the daily limit, return after midnight UTC.');
        }
        const chain = requireChain(request, character, 4, generatedChainId);
        const boss = chain.stage === 3;
        const name = boss ? 'Bandit Warlord' : 'Road Bandit';
        return { profile: runtimeProfile(`world-ambush-${chain.chainId}-${chain.stage}`, name, level + (boss ? 3 : chain.stage), boss ? 8 : 0, boss ? 'boss' : 'bruiser', boss), environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: chain.stage, chainId: chain.chainId, displayName: name, ...(boss ? { finalStage: true } : { nextStage: chain.stage + 1 }) } };
    }

    if (request.kind === 'hunt-pack' || request.kind === 'hunt-target') {
        const mission = huntMissionById(request.sourceId);
        if (!mission || !accepted(params.save, mission.id)) throw new Error('world-hunt-not-accepted');
        const trail = serverHuntTrail(character, mission.id);
        if (!trail) throw new Error('world-hunt-trail-missing');
        const required = Math.max(1, Math.floor(Number(mission.exploreCount) || 1));
        if (request.kind === 'hunt-pack') {
            if (!trail.packPending || trail.packSettled || !request.decisionId || request.decisionId !== trail.decisionId) throw new Error('world-hunt-pack-not-pending');
            if (!trail.lastDecision
                || trail.lastDecision.id !== trail.decisionId
                || trail.lastDecision.sector !== request.sector) throw new Error('world-hunt-pack-wrong-sector');
            const chain = requireChain(request, character, 3, generatedChainId);
            const beast = await loadAiFightProfile(mission.aiProfileId);
            if (!beast) throw new Error('world-hunt-profile-missing');
            const stem = String(beast.name ?? 'Beast').replace(/^the\s+/i, '').trim();
            const name = `${stem} ${['Yearling', 'Outrider', 'Packmate'][chain.stage]}`;
            // New ambushes are one Tower-engine encounter. Existing sequential
            // chains continue through their already-sealed stages during rollout.
            if (chain.stage === 0) {
                const huntFormation = huntFormationFor(trail.runId, request.kind, trail.decisionId);
                const packProfile = relevelAiProfile(beast as unknown as RelevelableProfile, level, 0) as unknown as AiFightProfile;
                return { profile: { ...packProfile, id: `world-hunt-pack-${mission.id}-${chain.chainId}-0`, name: stem, visual: beast.visual ?? beast.id }, environment,
                    context: { kind: request.kind, sourceId: mission.id, missionId: mission.id, huntRunId: trail.runId, decisionId: trail.decisionId, sector: request.sector, stage: 0, chainId: chain.chainId, displayName: stem, finalStage: true, huntFormation } };
            }
            return { profile: runtimeProfile(`world-hunt-pack-${mission.id}-${chain.chainId}-${chain.stage}`, name, level + chain.stage, 0, 'bruiser'), environment,
                context: { kind: request.kind, sourceId: mission.id, missionId: mission.id, huntRunId: trail.runId, decisionId: trail.decisionId, sector: request.sector, stage: chain.stage, chainId: chain.chainId, displayName: name, ...(chain.stage === 2 ? { finalStage: true } : { nextStage: chain.stage + 1 }) } };
        }
        if (Math.floor(trail.progress) < required - 1) throw new Error('world-hunt-trail-incomplete');
        if (trail.packPending && !trail.packSettled) throw new Error('world-hunt-pack-unsettled');
        if (trail.targetDefeated) throw new Error('world-hunt-target-already-defeated');
        if (request.sector !== mission.targetSector) throw new Error('world-hunt-wrong-sector');
        const base = await loadAiFightProfile(mission.aiProfileId);
        if (!base) throw new Error('world-hunt-profile-missing');
        const quality = clampHuntQuality(trail.quality);
        const opening = huntQualityTier(quality);
        // This template supplies proportions, not the final fighter's HP or
        // stats. Apply the trail once to the finished target in attachHuntCombat.
        const profile = relevelAiProfile(base as unknown as RelevelableProfile, level, 0) as unknown as AiFightProfile;
        return { profile, environment, context: { kind: request.kind, sourceId: mission.id, missionId: mission.id, huntRunId: trail.runId, sector: request.sector, stage: 0, displayName: String(profile.name ?? mission.id), finalStage: true, huntQuality: quality, huntOpening: opening, huntFormation: huntFormationFor(trail.runId, request.kind) } };
    }

    if (request.kind === 'questbook-boss') {
        const seal = parseQuestbookSeal(params.save.activeQuestbookSeal);
        if (!seal || seal.id !== request.sourceId) throw new Error('world-questbook-seal-mismatch');
        const sealVersion = `${seal.id}:${seal.stage}:${seal.baseline}:${seal.at ?? 0}`;
        const stage = questStage(seal.id, seal.stage);
        const boss = stage?.bossId ? QUEST_BOSSES[stage.bossId] : null;
        if (!stage || stage.metric !== 'totalAiKills' || !stage.bossId || !boss) throw new Error('world-questbook-stage-not-fight');
        let levelOffset = boss.levelOffset;
        let statBonus = boss.statBonus + questChoiceBonus(seal.id, seal.choices);
        let name = boss.name;
        const completedWaves = worldContextWinProofCount(character, {
            kind: 'questbook-boss', sourceId: seal.id, stage: seal.stage, sealVersion,
        });
        if (completedWaves >= Math.max(1, Math.floor(Number(stage.count) || 1))) throw new Error('world-context-already-won');
        if (stage.count > 1) {
            // Multi-wave authored stages (the Hollow Caravan) stay on the same
            // durable seal until every exact boss win exists. Each newly sealed
            // wave escalates from server-owned proof count; no client wave index
            // or counter can skip the sequence.
            levelOffset += completedWaves;
            statBonus += completedWaves * 2;
            name = `${name} — Wave ${completedWaves + 1}`;
        }
        if (boss.scalesWithRivalry) {
            const nemesis = character.wandererNemesis as Record<string, unknown> | undefined;
            const tier = Math.max(0, Math.floor(Number(nemesis?.tier) || 0));
            levelOffset += Math.min(12, tier * 2);
            statBonus += Math.min(8, tier * 2);
            if (tier >= 4) name += ', Risen';
        }
        const profileId = `world-questbook-${seal.id}-${stage.bossId}`;
        const groupId = stage.bossId === 'bandit-captain-goro' ? `goro-wave-${completedWaves + 1}` : undefined;
        name = narrativeGroupFor(profileId, groupId)?.name ?? name;
        return { profile: { ...runtimeProfile(profileId, name, level + levelOffset, statBonus, boss.loadoutId, true),
            ...(groupId ? { narrativeGroupId: groupId } : {}) }, environment,
            context: { kind: request.kind, sourceId: seal.id, sector: request.sector, stage: seal.stage, displayName: name, finalStage: true, sealVersion } };
    }

    if (request.kind === 'story-reckoning') {
        const seal = parseStoryReckoningSeal(params.save.activeStoryReckoningSeal);
        const definition = STORY_RECKONINGS[request.sourceId];
        const boss = STORY_BOSSES[request.sourceId];
        if (!seal || seal.id !== request.sourceId || seal.stage !== 'task' || definition?.metric !== 'totalAiKills' || !boss) throw new Error('world-story-seal-mismatch');
        const sealVersion = `${seal.id}:${seal.stage}:${seal.baseline}:${seal.at}`;
        if (worldContextWinProofCount(character, {
            kind: 'story-reckoning', sourceId: request.sourceId, stage: request.stage ?? 0, sealVersion,
        }) >= Math.max(1, Math.floor(Number(definition.target) || 1))) throw new Error('world-context-already-won');
        return { profile: runtimeProfile(`world-story-${request.sourceId}`, boss.name, level + boss.levelOffset, boss.statBonus, boss.loadoutId, true), environment,
            context: { kind: request.kind, sourceId: request.sourceId, sector: request.sector, stage: 0, displayName: boss.name, finalStage: true, sealVersion } };
    }

    throw new Error('world-encounter-unsupported');
}

export function worldChainHealRequired(request: WorldAiFightRequest): { chainId: string; priorStage: number } | null {
    const stage = request.stage ?? 0;
    return stage > 0 && request.chainId ? { chainId: request.chainId, priorStage: stage - 1 } : null;
}

export function applyWorldChainHeal(character: Record<string, unknown>, request: WorldAiFightRequest): Record<string, unknown> {
    const required = worldChainHealRequired(request);
    if (!required) return character;
    if (!worldChainWin(character, request, required.chainId, required.priorStage)) throw new Error('world-chain-proof-missing');
    const receipts = Array.isArray(character.worldAiChainHeals) ? character.worldAiChainHeals as Array<Record<string, unknown>> : [];
    const id = `${required.chainId}:${request.stage}`;
    if (receipts.some((entry) => entry?.id === id)) return character;
    const maxHp = Math.max(1, Math.floor(Number(character.maxHp) || 1));
    const hp = Math.max(0, Math.min(maxHp, Math.floor(Number(character.hp) || 0) + Math.floor(maxHp / 3)));
    return { ...character, hp, worldAiChainHeals: [...receipts.slice(-39), { id, at: Date.now() }] };
}

function trailMap(character: Record<string, unknown>): Record<string, HuntTrailState> {
    return character.serverHuntTrails && typeof character.serverHuntTrails === 'object' && !Array.isArray(character.serverHuntTrails)
        ? { ...(character.serverHuntTrails as Record<string, HuntTrailState>) }
        : {};
}

/** World-only progression applied inside report-ai-fight's single save commit. */
export function applyWorldAiFightSettlement(
    character: Record<string, unknown>,
    context: WorldAiFightContext,
    outcome: 'win' | 'loss' | 'draw' | 'forfeit' | 'unknown',
    proofId: string,
    settledAt = Date.now(),
): Record<string, unknown> {
    const won = outcome === 'win';
    if (context.kind === 'hunt-pack' || context.kind === 'hunt-target') {
        const trail = context.missionId ? serverHuntTrail(character, context.missionId) : null;
        if (!trail || trail.runId !== context.huntRunId) return character;
    }
    let next = character;

    // The KV cooldown guards fight starts; mirror its deadline in the saved
    // character so the World Map removes this hunter as soon as settlement ACKs
    // and still keeps it hidden after a reload.
    if (context.kind === 'bounty-hunter') {
        const cooldowns = character.wandererCooldowns && typeof character.wandererCooldowns === 'object' && !Array.isArray(character.wandererCooldowns)
            ? character.wandererCooldowns as Record<string, unknown>
            : {};
        const currentUntil = Number(cooldowns[context.sourceId]) || 0;
        next = { ...next, wandererCooldowns: { ...cooldowns, [context.sourceId]: Math.max(currentUntil, settledAt + CONTRACT_HUNTER_COOLDOWN_MS) } };
    }

    // The robber streak (-> bandit ambush gauntlet) belongs to the bandit gang:
    // the daytime roll (slots 0..WANDERER_MAX_INDEX), whose only hostile is the
    // bandit. Losing to a bandit OR a night ninja puts the player on Kagero's
    // list (shared/road-nemesis.ts). Kagero's own fights move only his tier;
    // the angler/miner and rift-creature slots move neither.
    const slot = context.kind === 'wanderer' ? parseWandererId(context.sourceId)?.index : undefined;
    const roadGang = slot !== undefined && slot <= WANDERER_MAX_INDEX;
    const nightNinja = slot === WANDERER_NIGHT_INDEX;
    const markedByKagero = () => character.wandererNemesis ? {} : {
        wandererNemesis: {
            name: ROAD_NEMESIS_NAME,
            level: Math.max(1, Math.floor(Number(character.level) || 1) + 1),
            tier: 1,
        },
    };
    const streak = Math.max(0, Math.floor(Number(character.robberStreak) || 0));
    if (context.kind === 'wanderer' && context.sourceId === 'nemesis') {
        const nemesis = character.wandererNemesis as Record<string, unknown> | undefined;
        next = won
            ? { ...next, wandererNemesis: null }
            : { ...next, ...(nemesis ? { wandererNemesis: { ...nemesis, name: ROAD_NEMESIS_NAME, tier: roadNemesisTier(nemesis) + 1 } } : {}) };
    } else if (roadGang) {
        next = won ? { ...next, robberStreak: streak + 1 } : { ...next, robberStreak: 0, ...markedByKagero() };
    } else if (nightNinja && !won) {
        next = { ...next, ...markedByKagero() };
    }
    if (context.kind === 'wanderer-ambush' && (!won || context.finalStage === true)) {
        next = { ...next, robberStreak: 0 };
        if (won && context.finalStage === true && context.chainId) {
            next = {
                ...next,
                worldAiPendingOutcome: {
                    kind: 'wanderer-ambush-reward',
                    claimId: `ambush:${context.chainId}:${context.sector}`,
                    chainId: context.chainId,
                    sourceId: 'wanderer-ambush',
                    sector: context.sector,
                    createdAt: Date.now(),
                } satisfies WorldAiFightPendingOutcome,
            };
        }
    }

    if (won && context.chainId) {
        if (!worldChainWin(next, context, context.chainId, context.stage)) {
            const win = {
                id: `${context.chainId}:${context.stage}`, chainId: context.chainId, stage: context.stage,
                kind: context.kind, sourceId: context.sourceId, sector: context.sector, proofId, at: Date.now(),
            };
            next = { ...next, worldAiChainWins: [...winsBeforeNextWave(next), win] };
        }
    }

    if (context.chainId && (context.kind === 'wanderer-ambush' || context.kind === 'hunt-pack')) {
        if (won && typeof context.nextStage === 'number' && context.finalStage !== true) {
            next = {
                ...next,
                worldAiPendingChain: {
                    request: {
                        kind: context.kind,
                        sourceId: context.sourceId,
                        sector: context.sector,
                        stage: context.nextStage,
                        chainId: context.chainId,
                        ...(context.decisionId ? { decisionId: context.decisionId } : {}),
                    },
                    displayName: context.displayName,
                    createdAt: Date.now(),
                } satisfies WorldAiFightPendingChain,
            };
        } else {
            const pending = cleanWorldAiPendingChain(next.worldAiPendingChain);
            if (pending?.request.chainId === context.chainId) {
                // The save writer preserves omitted fields. An explicit null
                // prevents a settled wave from being restored on the next read.
                next = { ...next, worldAiPendingChain: null };
            }
        }
    }

    if (context.kind === 'hunt-pack' && context.missionId) {
        const trails = trailMap(next);
        const trail = trails[context.missionId];
        if (trail && trail.runId === context.huntRunId && trail.decisionId === context.decisionId && trail.packPending && !trail.packSettled) {
            const terminalWin = won && context.finalStage === true;
            if (!won || terminalWin) {
                const delta = terminalWin ? 1 : -1;
                trails[context.missionId] = {
                    ...trail,
                    quality: clampHuntQuality(Math.floor(Number(trail.quality) || 0) + delta),
                    // Pack combat is a terminal detour on either outcome. A loss
                    // worsens the eventual target opening but does not strand the
                    // contract behind an unintended pack rematch.
                    packPending: false,
                    packSettled: true,
                };
                next = { ...next, serverHuntTrails: trails };
            }
        }
    }
    if (won && context.kind === 'hunt-target' && context.missionId) {
        const trails = trailMap(next);
        const trail = trails[context.missionId];
        if (trail && trail.runId === context.huntRunId && !trail.targetDefeated) {
            // Use the exact evidence id written to the mission receipt so claim
            // can prove that this active trail and this sealed target win are the
            // same event (and reject a generic AI fight against the same profile).
            const targetProofId = worldHuntKillEvidenceId(proofId);
            trails[context.missionId] = { ...trail, targetDefeated: true, targetProofId };
            next = { ...next, serverHuntTrails: trails };
        }
    }
    if (won && (context.kind === 'questbook-boss' || context.kind === 'story-reckoning')) {
        const wins = Array.isArray(next.worldAiContextWins) ? next.worldAiContextWins as Array<Record<string, unknown>> : [];
        const sealVersion = context.sealVersion ?? '';
        const id = `${context.kind}:${context.sourceId}:${context.stage}:${sealVersion}:${proofId}`;
        if (!wins.some((entry) => entry?.proofId === proofId)) {
            next = { ...next, worldAiContextWins: [...wins.slice(-39), { id, kind: context.kind, sourceId: context.sourceId, stage: context.stage, sealVersion, proofId, at: Date.now() }] };
        }
    }
    return next;
}
