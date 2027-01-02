import { roadFleeCost, type RoadFleeCost } from "../../../shared/road-flee";
import type { Character } from "../types/character";
import type { Wanderer } from "./wanderers";
import type { OrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';
import { ordinaryPvePortrait } from './ordinary-pve-presentation';
import type { AiFightRequest } from './ai-fight-request';

/** The flee price, said before the choice: every hostile that stops you shows it. */
export function roadFleePriceLine(character: Pick<Character, "hp" | "ryo" | "level">): string {
    const cost = roadFleeCost(character.hp, character.ryo, character.level);
    const parts = [cost.hp > 0 ? `lose ${cost.hp.toLocaleString()} HP` : "", cost.ryo > 0 ? `drop ${cost.ryo.toLocaleString()} ryo` : ""].filter(Boolean);
    return parts.length ? `If you flee, you ${parts.join(" and ")}.` : "You have nothing left to lose by running.";
}

/**
 * The hostile an exploration's rolled battle stands for, so it stops the player
 * in the same Fight/Flee encounter dialog as a road bandit. The server picks
 * the real opponent when the fight starts; this is only who blocks the path.
 */
export function exploreAmbushWanderer(requestId: string, level: number, encounter?: OrdinaryPveEncounter): Wanderer {
    return {
        id: `explore-ambush-${requestId}`, name: encounter?.displayName ?? "Unidentified Challenger", archetype: "bandit", verb: "attack",
        level: encounter?.level ?? level, homeTile: 0, waypoints: [], movement: "stationary", tellTint: "var(--red-400)", avatarKey: "bandit",
        ...(encounter ? { avatarImage: ordinaryPvePortrait(encounter) } : {}),
        greeting: "You picked the wrong ground to go digging in.",
    };
}

export function exploreAmbushDialogState(sector: number, requestId: string, level: number, encounter?: OrdinaryPveEncounter) {
    return { w: exploreAmbushWanderer(requestId, level, encounter), ambush: { sector, requestId }, ...(encounter ? { encounter } : {}) };
}

/** The server accepts only the receipt and descriptor id as authority. These
 * identity fields let an older client display a sealed roll without re-rolling. */
export function exploreAmbushFightRequest(sector: number, worldExploreRequestId: string, level: number, encounter?: OrdinaryPveEncounter): AiFightRequest {
    return { opponentId: encounter?.profileId ?? 'server-explore-opponent', opponentLevel: encounter?.level ?? level,
        battleKind: 'explore', returnScreen: 'worldMap', opponentName: encounter?.displayName ?? 'Unidentified Challenger',
        ...(encounter ? { encounter } : {}), sector, worldExploreRequestId };
}

/** Which ambush is being fled: a hostile on the road, or an exploration's rolled battle. */
export type RoadFleeTarget = { kind: "road" } | { kind: "explore"; sector: number; requestId: string }
    | { kind: "toll"; sector: number; wandererId: string };

export type RoadFleeResult =
    | { ok: true; cost: RoadFleeCost; totals: { hp: number; ryo: number }; _saveVersion?: number }
    | { ok: false; reason?: string; error: string };

/**
 * The server charges the price in shared/road-flee.ts; the client never sends
 * an amount. `fleeId` is one per Flee choice, so a retry is never charged twice.
 */
export async function fleeRoadAmbush(playerName: string, fleeId: string, target: RoadFleeTarget): Promise<RoadFleeResult> {
    const fallback = target.kind === 'toll'
        ? 'The toll payment could not be confirmed. Retry the payment to check it without paying twice.'
        : "You could not break away. Fight, or try to run again.";
    try {
        const res = await fetch("/api/sector/road-flee", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, fleeId, ...target }),
            // The choice cannot be dismissed, so a stalled request must end: a
            // retry with the same fleeId replays rather than charging again.
            signal: AbortSignal.timeout(12_000),
        });
        const data = await res.json().catch(() => ({})) as {
            ok?: boolean; fleeId?: string; reason?: string; error?: string; cost?: RoadFleeCost; totals?: { hp: number; ryo: number }; _saveVersion?: number;
        };
        if (res.ok && data?.ok === true && (data.fleeId === undefined || data.fleeId === fleeId)
            && data.cost && data.totals
            && [data.cost.hp, data.cost.ryo, data.totals.hp, data.totals.ryo].every(n => Number.isFinite(n) && n >= 0)
            && (data._saveVersion === undefined || (Number.isSafeInteger(data._saveVersion) && data._saveVersion >= 0))) {
            return { ok: true, cost: data.cost, totals: data.totals, _saveVersion: data._saveVersion };
        }
        return { ok: false, reason: data?.ok === false ? data.reason : undefined, error: typeof data?.error === 'string' && data.error || fallback };
    } catch {
        return { ok: false, error: fallback };
    }
}
