import type { WorldAiFightContext } from "../../../shared/world-ai-fight";
import type { Character } from "../types/character";

// Client-side presentation/chain-recovery handoff for World Map fights.
//
// AiFightHost repairs this presentation record from server-sealed context before
// showing the canonical solo-PvE fight. WorldMap consumes only the settlement
// event/report echoed by that seal to continue a chain or a turn-in callback.
//
// The outcome is stamped here rather than inferred on the map from a totalAiKills
// delta, because that kill count syncs asynchronously (and can be clobbered by a
// save-conflict refetch). Inferring from it made real ambush WINS resolve as losses.
export const WANDERER_PENDING_KEY = "wandererFight.pending.v1";

export type WandererFightSettlement = {
    outcome: "win" | "loss" | "draw" | "forfeit";
    terminalReason?: import("../../../shared/solo-pve-terminal").SoloPveTerminalReason;
    worldContext: WorldAiFightContext;
    character?: Character | null;
    /** Provided on live events even when the reply has no character snapshot. */
    playerName?: string;
    /** In-memory reference to the existing local marker for this attempt. */
    presentationAt?: number;
    _saveVersion?: number;
};
export const WANDERER_FIGHT_SETTLED_EVENT = "shinobi:world-ai-fight-settled";

/** These wins still have an idempotent, server-verified progression callback
 * after combat settlement. Keep their presentation record until that callback
 * acknowledges success so a refresh or dropped response cannot strand the
 * player between "boss defeated" and the normal quest/turn-in state. */
export function worldFightNeedsDurableFollowUp(settlement: WandererFightSettlement): boolean {
    if (settlement.outcome !== "win") return false;
    const context = settlement.worldContext;
    return (context.kind === "wanderer-ambush" && context.finalStage === true)
        || context.kind === "questbook-boss"
        || context.kind === "story-reckoning";
}

function pendingMode(context: WorldAiFightContext): string {
    if (context.kind === "wanderer") return "single";
    if (context.kind === "wanderer-ambush") return "ambush";
    if (context.kind === "bounty-hunter") return "bountyHunter";
    if (context.kind === "hunt-pack") return "huntPack";
    if (context.kind === "hunt-target") return "huntTarget";
    if (context.kind === "questbook-boss") return "questboss";
    if (context.kind === "story-reckoning") return "storyReckoning";
    return context.kind;
}

export type WandererFightPresentation = {
    playerName: string;
    mode: string;
    sourceId: string;
    stage: number;
    sector: number;
    at: number;
    name?: string;
    level?: number;
    nemesis?: boolean;
    hostile?: boolean;
    hunterId?: string;
    hunterName?: string;
    bountyAmount?: number;
    storyReckoningId?: string;
    missionId?: string;
    chainId?: string;
    /** Bundled/display-only combat portrait. Never used to rebuild identity,
     * stats, rewards, or chain authority; it only survives a tab refresh so a
     * resumed road encounter does not fall back to initials. */
    enemyAvatar?: string;
};

/** Derive the complete callback identity from the server seal. This is also the
 * private-browsing fallback when localStorage is unavailable. */
export function wandererFightPresentationFromContext(
    playerName: string,
    context: WorldAiFightContext,
): WandererFightPresentation {
    return {
        playerName,
        mode: pendingMode(context),
        sourceId: context.sourceId,
        stage: context.stage,
        sector: context.sector,
        name: context.displayName,
        ...(context.chainId ? { chainId: context.chainId } : {}),
        nemesis: context.kind === "wanderer" && context.sourceId === "nemesis",
        hunterName: context.kind === "bounty-hunter" ? context.displayName : undefined,
        storyReckoningId: context.kind === "story-reckoning" ? context.sourceId : undefined,
        missionId: context.missionId ?? ((context.kind === "hunt-pack" || context.kind === "hunt-target") ? context.sourceId : undefined),
        at: Date.now(),
    };
}

/** Repair the local presentation record from server-sealed context. This is
 * called for both fresh starts and recovered active pointers. */
export function ensureWandererFightPending(
    playerName: string,
    context: WorldAiFightContext,
    enemyAvatar?: string,
): number | undefined {
    try {
        const existing = recoverWandererFightAvatar(playerName, context);
        const pending = wandererFightPresentationFromContext(playerName, context);
        if (enemyAvatar || existing) pending.enemyAvatar = enemyAvatar || existing;
        localStorage.setItem(WANDERER_PENDING_KEY, JSON.stringify(pending));
        return pending.at;
    } catch { return undefined; }
}

/** A second tab can replace the shared presentation marker before an earlier
 * fight settles or its turn-in finishes. Match the owner and the encounter at
 * every handoff, including the callback that removes the marker. */
export function matchesWandererFightPending(
    record: Partial<WandererFightPresentation> | null,
    playerName: string,
    context: WorldAiFightContext,
): boolean {
    return typeof record?.playerName === "string"
        && !!playerName.trim()
        && record.playerName.trim().toLowerCase() === playerName.trim().toLowerCase()
        && record.mode === pendingMode(context)
        && record.sourceId === context.sourceId
        && record.stage === context.stage
        && record.sector === context.sector
        && (record.chainId === undefined || record.chainId === context.chainId)
        && (!context.missionId || !record.missionId || record.missionId === context.missionId);
}

export function isRecentWorldFight(record: Partial<WandererFightPresentation>): boolean {
    const age = Date.now() - Number(record.at);
    return age >= 0 && age <= 30 * 60 * 1000;
}

type PendingWorldFight = WandererFightPresentation & {
    result?: string;
    settlement?: WandererFightSettlement;
};

export function readPendingWorldFight(): PendingWorldFight | null {
    try {
        const raw = localStorage.getItem(WANDERER_PENDING_KEY);
        return raw ? JSON.parse(raw) as PendingWorldFight : null;
    } catch { return null; }
}

function sameAttempt(record: PendingWorldFight, settlement: WandererFightSettlement): boolean {
    return (settlement.presentationAt === undefined || record.at === settlement.presentationAt)
        && (record.settlement?._saveVersion ?? 0) <= (settlement._saveVersion ?? 0);
}

/** A live result identifies its own player. A stored result omits the save
 * and may resume only from the corresponding current presentation. */
export function settledWandererPresentation(
    playerName: string,
    settlement: WandererFightSettlement,
    stored: PendingWorldFight | null,
): WandererFightPresentation | null {
    const owner = settlement.character?.name ?? settlement.playerName;
    if (owner !== undefined && (typeof owner !== "string" || owner.trim().toLowerCase() !== playerName.trim().toLowerCase())) return null;
    if (stored && matchesWandererFightPending(stored, playerName, settlement.worldContext)) {
        if (!sameAttempt(stored, settlement)) return null;
        if (isRecentWorldFight(stored)) return stored;
    }
    return owner ? wandererFightPresentationFromContext(playerName, settlement.worldContext) : null;
}

/** Recover only the portrait belonging to this exact server-sealed encounter.
 * The identity checks prevent a stale road NPC from lending its face to a new
 * fight; the value remains presentation-only. */
export function recoverWandererFightAvatar(
    playerName: string,
    context: WorldAiFightContext,
): string | undefined {
    const record = readPendingWorldFight();
    if (!record || !matchesWandererFightPending(record, playerName, context) || !isRecentWorldFight(record)) return undefined;
    return typeof record.enemyAvatar === "string" && record.enemyAvatar.trim() ? record.enemyAvatar : undefined;
}

/** Remove presentation recovery only for the account that just reconciled. */
export function clearWandererFightPending(playerName: string, context: WorldAiFightContext, expectedAt?: number): void {
    try {
        const record = readPendingWorldFight();
        if (!record || !matchesWandererFightPending(record, playerName, context)) return;
        if (expectedAt !== undefined && record.at !== expectedAt) return;
        if (context.chainId && record.settlement?.worldContext?.chainId && record.settlement.worldContext.chainId !== context.chainId) return;
        localStorage.removeItem(WANDERER_PENDING_KEY);
    } catch { /* private mode has no presentation marker to clear */ }
}

/** Persist and publish only a token-sealed server settlement. WorldMap listens
 * while mounted; the stored copy covers refresh/reconnect presentation recovery. */
export function stampWandererFightSettlement(settlement: WandererFightSettlement): void {
    try {
        const record = readPendingWorldFight();
        const playerName = settlement.character?.name ?? settlement.playerName;
        if (record && playerName && matchesWandererFightPending(record, playerName, settlement.worldContext)
            && sameAttempt(record, settlement)) {
            record.result = settlement.outcome === "win" ? "win" : settlement.outcome === "forfeit" ? "fled" : "loss";
            // The live event carries the authoritative character snapshot. Keep
            // localStorage small and presentation-only: refresh recovery needs the
            // sealed identity/outcome, never a second copy of the full player save.
            record.settlement = {
                outcome: settlement.outcome,
                terminalReason: settlement.terminalReason,
                worldContext: settlement.worldContext,
                _saveVersion: settlement._saveVersion,
            } satisfies WandererFightSettlement;
            localStorage.setItem(WANDERER_PENDING_KEY, JSON.stringify(record));
        }
    } catch { /* private mode: live event still continues the encounter */ }
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent<WandererFightSettlement>(WANDERER_FIGHT_SETTLED_EVENT, { detail: settlement }));
    }
}
