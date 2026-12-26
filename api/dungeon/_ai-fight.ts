import { AI_PROFILE_CATALOG } from '../_ai-profile-catalog.js';
import type { AiFightProfile, AiFightScaling } from '../missions/_ai-fight-encounter.js';
import type { AiFightOutcome } from '../missions/_ai-fight-outcome.js';
import { isDungeonElement, type DungeonElement } from '../../shared/elemental-dungeons.js';
import { elementalBossProfile } from './_elemental-bosses.js';
import { dungeonGuardiansBeaten, dungeonHoldLosses } from './_proof-state.js';
import type { BossHoldLink } from '../solo-pve/_boss-hold.js';

export const DUNGEON_WARDEN_AUTHORITY_VERSION = 1;
export const DUNGEON_WARDEN_BASE_PROFILE_ID = 'boss-hollow-gate-warden';

/** The two holds an elemental boss fight pauses into: the Card hold at 66%
 * of its health, then the beast hold at 33%. Each breaks only on the run's
 * own hold proof (api/solo-pve/_boss-hold-proof.ts). */
export const DUNGEON_BOSS_CARD_HOLD_PCT = 66;
export const DUNGEON_BOSS_BEAST_HOLD_PCT = 33;

export type DungeonBossHolds = {
    runToken: string;
    element: DungeonElement;
    /** The run's lost hold duels when this fight began; only later ones are charged. */
    lossesAtStart?: { card: number; pet: number };
};

/** A held boss fight stays parked up to this long after its last action. */
export const DUNGEON_BOSS_ACTIVE_TTL_SECONDS = 2 * 60 * 60;

/** The Holds a boss fight is sealed with, in the order they rise. */
export function dungeonBossHoldLinks(holds: DungeonBossHolds): [BossHoldLink, BossHoldLink] {
    return [
        { breakerItemId: '', name: 'Card Hold', thresholdPct: DUNGEON_BOSS_CARD_HOLD_PCT, proof: 'card', runToken: holds.runToken, charged: holds.lossesAtStart?.card ?? 0 },
        { breakerItemId: '', name: 'Beast Hold', thresholdPct: DUNGEON_BOSS_BEAST_HOLD_PCT, proof: 'pet', runToken: holds.runToken, charged: holds.lossesAtStart?.pet ?? 0 },
    ];
}

export type DungeonAiFightAuthority = {
    battleKind: 'dungeon';
    opponentId: string;
    profile: AiFightProfile;
    scaling: AiFightScaling;
    dungeonRunToken: string;
    /** Set on an elemental run: the boss fight is sealed with its two holds. */
    bossHolds?: DungeonBossHolds;
};

function cleanRunToken(value: unknown): string {
    const token = typeof value === 'string' ? value.trim().slice(0, 80) : '';
    return /^[A-Za-z0-9_-]{8,80}$/.test(token) ? token : '';
}

function hash(value: string): number {
    let result = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
        result ^= value.charCodeAt(index);
        result = Math.imul(result, 16777619);
    }
    return result >>> 0;
}

export function dungeonWardenTier(playerName: string, runToken: string): 50 | 75 | 100 {
    return ([50, 75, 100] as const)[hash(`${playerName.toLowerCase()}:${runToken}`) % 3]!;
}

/** Reconstruct the Warden from server-owned run authority. The request's
 * opponent id, level, stats, jutsu and reward fields are never consulted. */
export function resolveDungeonAiFightAuthority(params: {
    playerName: string;
    character: Record<string, unknown>;
    dungeonRunToken: unknown;
}): DungeonAiFightAuthority {
    const dungeonRunToken = cleanRunToken(params.dungeonRunToken);
    const active = params.character.activeDungeonRun && typeof params.character.activeDungeonRun === 'object'
        && !Array.isArray(params.character.activeDungeonRun)
        ? params.character.activeDungeonRun as Record<string, unknown>
        : null;
    if (!dungeonRunToken || !active || active.token !== dungeonRunToken) {
        throw new Error('A matching active Dungeon run is required for this Warden.');
    }
    if (active.wardenDefeated === true) {
        throw new Error('This Dungeon Warden was already defeated.');
    }
    if (active.entry === 'free' && typeof active.exploreReceiptId !== 'string') {
        throw new Error('The discovered Dungeon must be bound to its exploration receipt first.');
    }
    // An elemental run fights its element's boss, on the Warden's body with its
    // own kit and three forms (api/dungeon/_elemental-bosses.ts), and only after
    // both guardians fall. A run that has no element (none should exist: every
    // run since Phase 1 records one) keeps the plain Warden, fought first.
    const element = isDungeonElement(active.element) ? active.element : null;
    if (element && !dungeonGuardiansBeaten(active)) {
        throw new Error('Both Dungeon guardians must be beaten before the boss.');
    }
    const base = AI_PROFILE_CATALOG[DUNGEON_WARDEN_BASE_PROFILE_ID];
    if (!base) throw new Error('The Dungeon Warden profile is unavailable.');
    const level = dungeonWardenTier(params.playerName, dungeonRunToken);
    const profile: AiFightProfile = element
        ? elementalBossProfile(base, element, level)
        : {
            ...structuredClone(base),
            id: `dungeon-warden-${level}`,
            name: level === 100 ? 'Abyssal Dungeon Warden'
                : level === 75 ? 'Sealed Dungeon Warden'
                    : 'Dungeon Warden',
        };
    const opponentId = profile.id;
    return {
        battleKind: 'dungeon',
        opponentId,
        profile,
        scaling: {
            level,
            statBonus: level === 100 ? 230 : level === 75 ? 175 : 130,
        },
        dungeonRunToken,
        ...(element ? { bossHolds: { runToken: dungeonRunToken, element, lossesAtStart: dungeonHoldLosses(active) } } : {}),
    };
}

/** Stamp only the exact active run represented by the sealed AI token. On a
 * key-bought run, loss, draw and forfeit remain retryable (the key is spent)
 * but can never satisfy Dungeon settlement. A free run found while exploring
 * a sector ENDS on any non-win: fleeing or losing the Warden closes the
 * encounter and resolves its discovery receipt, so the world map never pulls
 * the player back into a fight they walked away from.
 *
 * A token whose run is gone (abandoned or replaced mid-fight) settles as a
 * consequence-only fight: no run is stamped and nothing is proved, but the
 * caller still applies the HP outcome and releases the token. Refusing here
 * used to wedge the fight on "outcome could not be confirmed" forever, since
 * no retry can bring an abandoned run back. */
export function applyDungeonWardenSettlement(params: {
    character: Record<string, unknown>;
    dungeonRunToken: unknown;
    opponentId: unknown;
    proofId: string;
    outcome: AiFightOutcome;
    now?: number;
}): { ok: true; character: Record<string, unknown> } | { ok: false; error: string } {
    const dungeonRunToken = cleanRunToken(params.dungeonRunToken);
    const active = params.character.activeDungeonRun && typeof params.character.activeDungeonRun === 'object'
        && !Array.isArray(params.character.activeDungeonRun)
        ? params.character.activeDungeonRun as Record<string, unknown>
        : null;
    if (!dungeonRunToken) {
        return { ok: false, error: 'The sealed Warden fight no longer matches the active Dungeon run.' };
    }
    if (!active || active.token !== dungeonRunToken) return { ok: true, character: params.character };
    if (active.wardenDefeated === true) {
        return active.wardenProofId === params.proofId
            ? { ok: true, character: params.character }
            : { ok: false, error: 'This Dungeon Warden was already defeated by another sealed fight.' };
    }
    if (active.entry === 'free' && params.outcome !== 'win') {
        const now = params.now ?? Date.now();
        const receipts = Array.isArray(params.character.serverFreeDungeonProbeReceipts)
            ? params.character.serverFreeDungeonProbeReceipts as unknown[]
            : [];
        return { ok: true, character: {
            ...params.character,
            activeDungeonRun: null,
            serverFreeDungeonProbeReceipts: receipts.map((entry) => {
                if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
                const receipt = entry as Record<string, unknown>;
                return receipt.token === dungeonRunToken && !receipt.resolvedAt ? { ...receipt, resolvedAt: now } : receipt;
            }),
        } };
    }
    const nextRun: Record<string, unknown> = {
        ...active,
        combatAuthorityVersion: DUNGEON_WARDEN_AUTHORITY_VERSION,
        wardenLastOutcome: params.outcome,
        wardenLastProofId: params.proofId,
        wardenProfileId: typeof params.opponentId === 'string' ? params.opponentId : '',
        wardenSettledAt: params.now ?? Date.now(),
        ...(params.outcome === 'win' ? {
            wardenDefeated: true,
            wardenProofId: params.proofId,
            wardenDefeatedAt: params.now ?? Date.now(),
        } : {}),
    };
    return { ok: true, character: { ...params.character, activeDungeonRun: nextRun } };
}

/** The level of the boss this run proved beaten, read from its sealed profile id (`...-50`, `-75` or `-100`). */
export function defeatedWardenLevel(active: Record<string, unknown> | null): number | undefined {
    const tier = /-(50|75|100)$/.exec(String(active?.wardenProfileId ?? ''));
    return tier ? Number(tier[1]) : undefined;
}

export function dungeonWardenWasDefeated(active: Record<string, unknown> | null): boolean {
    return active?.combatAuthorityVersion === DUNGEON_WARDEN_AUTHORITY_VERSION
        && active.wardenDefeated === true
        && typeof active.wardenProofId === 'string'
        && /^[A-Za-z0-9]{8,96}$/.test(active.wardenProofId);
}
