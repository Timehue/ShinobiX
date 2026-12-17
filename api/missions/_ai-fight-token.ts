import { MAX_AI_FIGHT_RYO, MAX_AI_FIGHT_XP, aiFightPurseForLevel } from './_ai-fight-reward.js';
import type { WorldAiFightContext } from '../../shared/world-ai-fight.js';
import { cleanOrdinaryPveEncounter, type OrdinaryPveEncounter } from '../../shared/ordinary-pve-encounter.js';
import { MAX_WILD_SECTOR } from '../../shared/sector-geo.js';
import { isCoastSector } from '../../shared/world-maps.js';

// Matches the active Solo-PvE session lifetime at mint. The session's life then
// slides with each action, so a fight still being played extends its token
// (./_ai-fight-extend.ts) rather than losing its settlement authority mid-fight.
export const AI_FIGHT_TOKEN_TTL_SECONDS = 30 * 60;

/**
 * An Elemental Relic Dungeon boss fight waits at its Holds while the player
 * wins a Card duel and a beast duel elsewhere (api/solo-pve/_boss-hold.ts),
 * so its token must outlast those duels. The server picks this life at mint
 * for a fight sealed with Holds; nothing in a request can ask for it. Its
 * session lives up to 2 h after its last action, so the token gets 2.5 h.
 */
export const AI_FIGHT_HELD_TOKEN_TTL_SECONDS = 150 * 60;

/**
 * The longest a token can stay redeemable: a fight still being played keeps
 * extending its token (./_ai-fight-extend.ts), but never past this from mint.
 */
export const AI_FIGHT_EXTENDED_MAX_SECONDS = 6 * 60 * 60;

/** The longest life any AI-fight token can carry, extensions included. */
export const AI_FIGHT_MAX_TOKEN_TTL_SECONDS = AI_FIGHT_EXTENDED_MAX_SECONDS;

/** When a token stops being redeemable: its mint life, or a later extension,
 *  never past AI_FIGHT_EXTENDED_MAX_SECONDS from mint. */
export function aiFightTokenExpiresAt(token: Pick<AiFightToken, 'mintedAt' | 'ttlSeconds' | 'extendedUntil'>): number {
    const mintedAt = Math.floor(Number(token.mintedAt) || 0);
    const base = mintedAt + aiFightTokenTtlSeconds(token) * 1000;
    const extended = Math.floor(Number(token.extendedUntil) || 0);
    return Math.min(mintedAt + AI_FIGHT_EXTENDED_MAX_SECONDS * 1000, Math.max(base, extended));
}

/** The life a minted token was given: the held life only when sealed with it. */
export function aiFightTokenTtlSeconds(token: Pick<AiFightToken, 'ttlSeconds'> | null | undefined): number {
    return token?.ttlSeconds === AI_FIGHT_HELD_TOKEN_TTL_SECONDS ? AI_FIGHT_HELD_TOKEN_TTL_SECONDS : AI_FIGHT_TOKEN_TTL_SECONDS;
}

export type AiFightBattleKind = 'practice' | 'mission' | 'raidAi' | 'defense' | 'explore' | 'endless' | 'world' | 'dungeon';


/**
 * Battle kinds that happen IN THE OPEN WORLD, where combat is continuous: the
 * fighter brings the HP, chakra and stamina they actually have, and keeps
 * whatever is left when it ends (owner ruling, 2026-09-08).
 *
 * Excluded on purpose, because each hands the fighter a FRESH pool and would
 * otherwise turn its leftovers into a faucet:
 *   • 'practice' — a consensual spar, which also pays nothing.
 *   • 'dungeon'  — an instanced run with its own settlement.
 *   • 'endless'  — an Endless Tower wave, likewise instanced.
 * The Hollow Gate, story bosses, the Academy spar, the weekly boss and Tower
 * runs build their sessions elsewhere and are untouched by this.
 */
export const OPEN_WORLD_BATTLE_KINDS: ReadonlySet<AiFightBattleKind> = new Set<AiFightBattleKind>([
    'explore', 'world', 'mission', 'defense', 'raidAi',
]);

export function isOpenWorldBattleKind(kind: unknown): boolean {
    return typeof kind === 'string' && OPEN_WORLD_BATTLE_KINDS.has(kind as AiFightBattleKind);
}

export type AiFightToken = {
    playerName: string;
    tokenId: string;
    mintedAt: number;
    maxXp: number;
    maxRyo: number;
    baseXp?: number;
    baseRyo?: number;
    rewardSource?: 'server-save' | 'legacy-client';
    opponentId?: string;
    opponentLevel?: number;
    sector?: number;
    /** Exact World exploration result that authorized this generic ambush. */
    worldExploreRequestId?: string;
    encounter?: OrdinaryPveEncounter;
    /** Exact raid-start authority reserved to this standalone session. */
    raidTokenId?: string;
    /** Server-authored field mission carried by this sealed raid proof. */
    raidMissionId?: string;
    /** Exact active Dungeon run whose Warden this session represents. */
    dungeonRunToken?: string;
    battleKind?: AiFightBattleKind;
    /** New normal-solo authority binding. Explicit runtime discrimination keeps
     * a solo session id from ever being interpreted as a Tower run id. */
    sessionRuntime?: 'solo-pve';
    sessionId?: string;
    /** Server-reconstructed World Map identity. Never copied from the request. */
    worldContext?: WorldAiFightContext;
    /** Exact start metadata + versioned non-evicting redemption authority. */
    rewardTrait?: string;
    redemptionAuthorityVersion?: 1;
    /** Set only to AI_FIGHT_HELD_TOKEN_TTL_SECONDS, for a fight sealed with Holds. */
    ttlSeconds?: number;
    /** Epoch ms the token stays redeemable past its mint life, while its fight is
     *  still being played (./_ai-fight-extend.ts). Server-written only. */
    extendedUntil?: number;
};

export type AiFightRewardClaim =
    | { ok: true; xp: number; ryo: number }
    | { ok: false; reason: 'invalid-ai-fight-token' | 'reward-exceeds-ai-fight-token' };

export function cleanAiFightToken(raw: unknown): string {
    const token = typeof raw === 'string' ? raw.trim().slice(0, 96) : '';
    return /^[A-Za-z0-9]+$/.test(token) ? token : '';
}

export function aiFightTokenKey(playerName: string, token: string): string {
    return `ai-fight-token:${playerName}:${token}`;
}

export function createAiFightTokenRecord(
    playerName: string,
    tokenId: string,
    now = Date.now(),
    context: { opponentId?: unknown; opponentLevel?: unknown; sector?: unknown; worldExploreRequestId?: unknown; encounter?: OrdinaryPveEncounter; raidTokenId?: unknown; raidMissionId?: unknown; dungeonRunToken?: unknown; baseXp?: unknown; baseRyo?: unknown; battleKind?: unknown; sessionRuntime?: unknown; sessionId?: unknown; worldContext?: WorldAiFightContext; rewardTrait?: unknown; ttlSeconds?: unknown } = {},
): AiFightToken {
    const sessionIdRaw = typeof context.sessionId === 'string' ? context.sessionId.trim().slice(0, 96) : '';
    const sessionId = /^[A-Za-z0-9:_-]+$/.test(sessionIdRaw) ? sessionIdRaw : undefined;
    const sessionRuntime = context.sessionRuntime === 'solo-pve' && sessionId ? 'solo-pve' as const : undefined;
    const opponentIdRaw = typeof context.opponentId === 'string' ? context.opponentId.trim().slice(0, 96) : '';
    const opponentId = /^[A-Za-z0-9:_-]+$/.test(opponentIdRaw) ? opponentIdRaw : undefined;
    const opponentLevelNum = Math.floor(Number(context.opponentLevel ?? 0));
    const opponentLevel = Number.isFinite(opponentLevelNum) && opponentLevelNum > 0
        ? Math.min(250, opponentLevelNum)
        : undefined;
    const sectorNum = Math.floor(Number(context.sector));
    const sector = Number.isSafeInteger(sectorNum) && sectorNum >= 1 && (sectorNum <= MAX_WILD_SECTOR || isCoastSector(sectorNum)) ? sectorNum : undefined;
    const baseXp = Math.max(0, Math.min(MAX_AI_FIGHT_XP, Math.floor(Number(context.baseXp ?? NaN))));
    const baseRyo = Math.max(0, Math.min(MAX_AI_FIGHT_RYO, Math.floor(Number(context.baseRyo ?? NaN))));
    const battleKindRaw = typeof context.battleKind === 'string' ? context.battleKind : '';
    const battleKind: AiFightBattleKind = battleKindRaw === 'mission'
        || battleKindRaw === 'raidAi'
        || battleKindRaw === 'defense'
        || battleKindRaw === 'explore'
        || battleKindRaw === 'endless'
        || battleKindRaw === 'world'
        || battleKindRaw === 'dungeon'
        ? battleKindRaw
        : 'practice';
    const rewardTrait = typeof context.rewardTrait === 'string' && context.rewardTrait.trim()
        ? context.rewardTrait.trim().slice(0, 64)
        : undefined;
    const worldExploreRequestIdRaw = typeof context.worldExploreRequestId === 'string'
        ? context.worldExploreRequestId.trim().slice(0, 96)
        : '';
    const worldExploreRequestId = /^[A-Za-z0-9_-]{8,96}$/.test(worldExploreRequestIdRaw)
        ? worldExploreRequestIdRaw
        : undefined;
    const raidTokenIdRaw = typeof context.raidTokenId === 'string' ? context.raidTokenId.trim().slice(0, 96) : '';
    const raidTokenId = /^[A-Za-z0-9_-]{8,96}$/.test(raidTokenIdRaw) ? raidTokenIdRaw : undefined;
    const raidMissionIdRaw = typeof context.raidMissionId === 'string' ? context.raidMissionId.trim().slice(0, 96) : '';
    const raidMissionId = /^[A-Za-z0-9_-]{1,96}$/.test(raidMissionIdRaw) ? raidMissionIdRaw : undefined;
    const dungeonRunTokenRaw = typeof context.dungeonRunToken === 'string' ? context.dungeonRunToken.trim().slice(0, 80) : '';
    const dungeonRunToken = /^[A-Za-z0-9_-]{8,80}$/.test(dungeonRunTokenRaw) ? dungeonRunTokenRaw : undefined;
    const encounter = cleanOrdinaryPveEncounter(context.encounter);
    return {
        playerName,
        tokenId,
        mintedAt: now,
        maxXp: MAX_AI_FIGHT_XP,
        maxRyo: MAX_AI_FIGHT_RYO,
        battleKind,
        redemptionAuthorityVersion: 1,
        ...(Number.isFinite(baseXp) ? { baseXp } : {}),
        ...(Number.isFinite(baseRyo) ? { baseRyo } : {}),
        ...(Number.isFinite(baseXp) && Number.isFinite(baseRyo) ? { rewardSource: 'server-save' as const } : {}),
        ...(opponentId ? { opponentId } : {}),
        ...(opponentLevel ? { opponentLevel } : {}),
        ...(sector ? { sector } : {}),
        ...(worldExploreRequestId ? { worldExploreRequestId } : {}),
        ...(encounter ? { encounter } : {}),
        ...(raidTokenId ? { raidTokenId } : {}),
        ...(raidMissionId ? { raidMissionId } : {}),
        ...(dungeonRunToken ? { dungeonRunToken } : {}),
        ...(sessionRuntime && sessionId ? { sessionRuntime, sessionId } : {}),
        ...(rewardTrait ? { rewardTrait } : {}),
        ...(context.ttlSeconds === AI_FIGHT_HELD_TOKEN_TTL_SECONDS ? { ttlSeconds: AI_FIGHT_HELD_TOKEN_TTL_SECONDS } : {}),
        ...(context.worldContext ? { worldContext: structuredClone(context.worldContext) } : {}),
    };
}

/** The reward an ordinary AI win seals from the stored save: the level-scaled
 *  purse (2026-10 rebalance) and the active pet's trait. The level is the
 *  server-derived save level, never a request value. */
export function computeAiFightBaseReward(character: Record<string, unknown> | null | undefined): { xp: number; ryo: number; trait: string | null } {
    const pets = Array.isArray(character?.pets) ? character.pets as Array<Record<string, unknown>> : [];
    const activePet = pets.find((pet) => pet && pet.id === character?.activePetId);
    const trait = activePet && typeof activePet.trait === 'string' ? activePet.trait : null;
    return {
        xp: trait === 'Swift' ? 125 : 100,
        ryo: aiFightPurseForLevel(character?.level, trait),
        trait,
    };
}

/**
 * The reward a token pays: its server-sealed baseXp/baseRyo, capped by its
 * ceiling. The client's claimed amounts are never read (owner ruling
 * 2026-11-29, full-game audit E9). Every mint since the server-save rebalance
 * seals the base, so a token without one is a stale or forged record and is
 * refused rather than paid from the request body. The claimed arguments stay
 * in the signature for the callers that still pass them.
 */
export function validateAiFightRewardClaim(token: AiFightToken | null | undefined, _claimedXp?: unknown, _claimedRyo?: unknown): AiFightRewardClaim {
    if (!token || !Number.isFinite(Number(token.maxXp)) || !Number.isFinite(Number(token.maxRyo))
        || !Number.isFinite(Number(token.baseXp)) || !Number.isFinite(Number(token.baseRyo))) {
        return { ok: false, reason: 'invalid-ai-fight-token' };
    }
    const maxXp = Math.max(0, Math.floor(Number(token.maxXp) || 0));
    const maxRyo = Math.max(0, Math.floor(Number(token.maxRyo) || 0));
    return {
        ok: true,
        xp: Math.max(0, Math.min(maxXp, Math.floor(Number(token.baseXp) || 0))),
        ryo: Math.max(0, Math.min(maxRyo, Math.floor(Number(token.baseRyo) || 0))),
    };
}
