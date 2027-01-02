/*
 * Client side of Pet Showdown — the server-authoritative turn-based flagship
 * pet battle mode (/api/pet/showdown).
 *
 * The battle ENGINE lives only on the server: `start` seals the player's pets
 * and mints a session, each `turn` posts one round of commands and receives the
 * turn script (events) the battle screen plays back cinematically, and the
 * finishing turn's response carries the server-settled reward + character
 * snapshot (ryo is client-owned — the caller must ADOPT the returned character,
 * same as /api/pet/battle-result responses).
 *
 * All calls ride the auth-wrapped global fetch (installAuthFetch).
 */

import type {
    ShowdownCommand,
    ShowdownFormat,
    ShowdownStateView,
    ShowdownTier,
    ShowdownTurnResponse,
} from "../../../shared/pet-showdown-contract";
import type { FirstPactEncounterId, FirstPactProgress } from "../../../shared/first-pact-contract";
import { cleanPetIds, DUNGEON_PET_AUTHORITY_VERSION, dungeonPetWasWon, proofFields } from "../../../shared/dungeon-duel-proof";
import { confirmedTurn, hasBattle, hasPlayerSave, matchesRoster } from "./showdown-response";
import { exhibitionOf, fetchFirstPactProgress, hasPactProgress, type FirstPactExhibitionView, type FirstPactGrant } from "./first-pact-api";

export {
    SHOWDOWN_BENCH_SIZE,
    SHOWDOWN_FORMAT_SIZE,
    showdownPartnerLines,
    showdownTeamSize,
} from "../../../shared/pet-showdown-contract";

export type {
    ShowdownCommand,
    ShowdownEvent,
    ShowdownFormat,
    ShowdownPetView,
    ShowdownStateView,
    ShowdownTier,
    ShowdownTurnResponse,
} from "../../../shared/pet-showdown-contract";

function responseError(message: unknown, fallback: string) {
    return typeof message === "string" && message.trim() ? message : fallback;
}

async function post(body: Record<string, unknown>): Promise<Response | null> {
    try {
        return await fetch("/api/pet/showdown", {
            method: "POST", signal: AbortSignal.timeout(30_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
    } catch {
        return null;
    }
}

/**
 * What the practice door can be pointed at.
 *
 * The three tiers are the player choosing their own opposition. `"sparring"` is
 * the opposite request — "match me" — and the server answers it by rolling the
 * tier itself and levelling the AI team pet-for-pet against the team brought.
 * It is not a fourth tier, so it never enters the shared contract: it is a mode
 * of asking, and only this endpoint's practice entry understands it.
 */
export type ShowdownOpposition = ShowdownTier | "sparring";

export async function startShowdown(
    playerName: string,
    format: ShowdownFormat,
    opposition: ShowdownOpposition,
    petIds: string[],
): Promise<{ state: ShowdownStateView } | { error: string }> {
    const sparring = opposition === "sparring";
    // The server ignores `tier` outright when sparring (it rolls its own), so
    // the value sent alongside is only ever the schema's default.
    const tier: ShowdownTier = sparring ? "scrapper" : opposition;
    const r = await post({ action: "start", playerName, format, tier, petIds, sparring });
    if (!r) return { error: "Network error: couldn't reach the Showdown." };
    const data = await r.json().catch(() => null) as { state?: ShowdownStateView; error?: string } | null;
    if (!r.ok || !hasBattle(data)) return { error: responseError(data?.error, "The Showdown gate is closed right now.") };
    return { state: data.state };
}

/** A natural road beast opens a server-selected, unpaid Colosseum fight. */
export async function startWandererShowdown(
    playerName: string,
    wanderer: { id: string; sector: number },
): Promise<{ state: ShowdownStateView; petIds: string[]; character: unknown; saveVersion: number } | { error: string }> {
    const r = await post({ action: "wanderer", playerName, wanderer });
    if (!r) return { error: "Network error: couldn't reach the Colosseum." };
    const data = await r.json().catch(() => null) as {
        state?: ShowdownStateView; petIds?: unknown; character?: unknown; _saveVersion?: unknown; error?: string;
    } | null;
    if (!r.ok || !hasBattle(data) || !matchesRoster(data.petIds, data.state) || !hasPlayerSave(data, playerName)) {
        return { error: responseError(data?.error, "The beast's challenge could not be started.") };
    }
    return { state: data.state, petIds: data.petIds, character: data.character, saveVersion: Number(data._saveVersion) };
}

export async function startFirstPactShowdown(
    playerName: string,
    encounterId: FirstPactEncounterId,
    petIds: string[],
    /** Court Replays only: re-fight a cleared battle on these settings. */
    replay?: { hard: boolean; unbroken: boolean },
): Promise<{ state: ShowdownStateView; progress: FirstPactProgress } | { error: string }> {
    const r = await post({ action: "first-pact", playerName, encounterId, petIds, ...(replay ? { replay } : {}) });
    if (!r) return { error: "The Celestial crossing could not reach the Colosseum." };
    const data = await r.json().catch(() => null) as {
        state?: ShowdownStateView;
        error?: string;
        firstPact?: { progress?: FirstPactProgress };
    } | null;
    if (!r.ok || !hasBattle(data) || !hasPactProgress(data.firstPact?.progress)) {
        return { error: responseError(data?.error, "The tournament gate is closed right now.") };
    }
    return { state: data.state, progress: data.firstPact.progress };
}

/**
 * A Hollow Gate pet duel, BOUND to the encounter that named it.
 *
 * Only the run's own identifiers travel. The server validates the run token and
 * the combat binding, then opens the Showdown session the binding already
 * named, or resumes it after a reload. It draws the format the way a road beast
 * does (a random 1v1, 2v2 or 3v3 capped by the ready carried pets, led by the
 * active pet) and fields the run's own Hounds. Nothing about either team is
 * sent from here.
 *
 * The duel pays nothing itself. Its terminal turn mints the receipt the Gate's
 * settlement endpoint redeems. `decided` means the duel already ended and its
 * session lapsed before the Gate settled it: settle that receipt, fight nothing.
 */
export type ShowdownHollowGateRef = { token: string; runId: string };
export type HollowGatePetDuelStart =
    | { state: ShowdownStateView; petIds: string[] }
    | { decided: { petReceipt: string; outcome: string } }
    | { error: string; retryable: boolean };

export async function startHollowGatePetDuel(
    playerName: string,
    hollowGate: ShowdownHollowGateRef,
): Promise<HollowGatePetDuelStart> {
    const r = await post({ action: "hollow-gate", playerName, hollowGate: { token: hollowGate.token, runId: hollowGate.runId } });
    if (!r) return { error: "The pet battle request could not be confirmed. Reopen the encounter to check its status.", retryable: true };
    const data = await r.json().catch(() => null) as {
        ok?: boolean; state?: ShowdownStateView; petIds?: unknown; decided?: { petReceipt?: unknown; outcome?: unknown }; error?: string;
    } | null;
    if (r.ok && data?.ok !== false && typeof data?.decided?.petReceipt === "string" && data.decided.petReceipt.trim()
        && typeof data.decided.outcome === "string" && ["win", "loss", "draw"].includes(data.decided.outcome)) {
        return { decided: { petReceipt: data.decided.petReceipt, outcome: data.decided.outcome } };
    }
    if (!r.ok || !hasBattle(data) || !matchesRoster(data.petIds, data.state)) {
        return {
            error: responseError(data?.error, "The seal would not open the duel."),
            // A truncated success may already have opened the duel.
            retryable: r.ok || r.status >= 500,
        };
    }
    return { state: data.state, petIds: data.petIds };
}

/**
 * Start a PAID arena bout — the Coliseum's reward loop.
 *
 * Deliberately separate from `startShowdown`, which is unlimited practice and
 * pays nothing. The arena matches you: the server picks the opposition scaled
 * to the team you bring, enforces the daily win cap up front, and seals the
 * payout into the session. No tier is sent, because a chosen tier on a paying
 * path is a difficulty slider on a faucet.
 *
 * A paid bout spends the fielded pets' one-use battle items at kickoff. When it
 * did, the reply carries the committed save, which the caller should adopt so
 * the roster stops showing the spent item.
 */
export async function startArenaBout(
    playerName: string,
    format: ShowdownFormat,
    petIds: string[],
): Promise<{ state: ShowdownStateView; dailyPetWins?: number; dailyCap?: number; character?: unknown; saveVersion?: number } | { error: string; capped?: boolean }> {
    const r = await post({ action: "arena", playerName, format, petIds });
    if (!r) return { error: "Network error: couldn't reach the arena." };
    const data = await r.json().catch(() => null) as
        { state?: ShowdownStateView; error?: string; capped?: boolean; dailyPetWins?: number; dailyCap?: number; character?: unknown; _saveVersion?: number } | null;
    if (!r.ok || !hasBattle(data)) {
        return { error: responseError(data?.error, "The arena gate is closed right now."), capped: data?.capped };
    }
    return { state: data.state, dailyPetWins: data.dailyPetWins, dailyCap: data.dailyCap,
        ...(hasPlayerSave(data, playerName) ? { character: data.character, saveVersion: data._saveVersion } : {}),
    };
}

/**
 * An AUTHORED encounter — the relic-dungeon Rare Beast Seal, or an
 * admin-authored VN choice with a pet battle in it.
 *
 * The descriptor is a SELECTOR, never an opponent. A dungeon seal names the
 * player's own server-minted run token; an authored VN battle names the event
 * and the authored (petId, difficulty) pair identifying which choice it is. The
 * server rebuilds the beast from its own copy of the authored content, so no
 * statline, level, kit or name for the opponent is ever sent from here — which
 * is exactly what kept these two fights on the old client-local sim.
 *
 * These bouts pay nothing. The dungeon's rewards come from its run settlement
 * and the event's from its completion.
 */
export type ShowdownEncounterRef =
    // slot "hold": the Beast Hold duel inside an Elemental boss fight.
    | { kind: "dungeon-seal"; runToken: string; slot?: "hold"; resumeSessionId?: string }
    | { kind: "story-event"; eventId: string; petId: string; difficulty?: string };

/** A terminal duel must match the original companion, slot and parent run, including after a lost reply. */
export function savedDungeonPetOutcome(character: unknown, encounter: ShowdownEncounterRef, sessionId: string, petId: string): "win" | "loss" | null {
    if (encounter.kind !== "dungeon-seal" || !encounter.runToken || !sessionId) return null;
    const run = (character as { activeDungeonRun?: Record<string, unknown> } | null)?.activeDungeonRun;
    const slot = encounter.slot ?? "guardian";
    const f = proofFields("pet", slot);
    if (!run || run.token !== encounter.runToken || run[f.arenaSessionId] !== sessionId
        || run[f.version] !== DUNGEON_PET_AUTHORITY_VERSION || run[f.lastProofId] !== sessionId
        || !Number.isFinite(run[f.settledAt])) return null;
    const roster = cleanPetIds(run[f.lastPetIds]);
    if (roster?.length !== 1 || roster[0] !== petId) return null;
    if (run[f.lastOutcome] === "loss" && run[f.defeated] !== true) return "loss";
    return dungeonPetWasWon(run, slot) ? "win" : null;
}

export async function startAuthoredEncounter(
    playerName: string,
    petId: string,
    encounter: ShowdownEncounterRef,
): Promise<{ state: ShowdownStateView; character?: unknown; _saveVersion?: number } | { completed: true; character: unknown; _saveVersion: number } | { error: string }> {
    const resumeId = encounter.kind === "dungeon-seal" ? encounter.resumeSessionId : undefined;
    const r = await post({ action: "encounter", playerName, petIds: resumeId ? [] : [petId], encounter });
    if (!r) return { error: "The pet battle request could not be confirmed. Reopen the encounter to check its status." };
    const data = await r.json().catch(() => null) as { ok?: boolean; state?: ShowdownStateView; error?: string; completed?: boolean; character?: unknown; _saveVersion?: number } | null;
    if (!r.ok || !data || data.ok === false) return { error: responseError(data?.error, "This encounter cannot be fought right now.") };
    const battle = hasBattle(data, resumeId) && data.state.format === "1v1"
        && data.state.player.length === 1 && data.state.enemy.length === 1 ? data.state : null;
    if (encounter.kind === "story-event") {
        if (battle && !data.completed && matchesRoster([petId], battle)) return { state: battle };
        return { error: "Reopen the event to confirm your selected companion." };
    }

    // A retry can field the originally admitted pet even after a roster change.
    // The recorded run, slot and battle identify that fight, not today's team.
    const retry = { error: "Reopen the Dungeon to confirm the saved pet battle." };
    if (!hasPlayerSave(data, playerName)) return retry;
    const run = (data.character as { activeDungeonRun?: Record<string, unknown> }).activeDungeonRun;
    if (!run || !encounter.runToken || run.token !== encounter.runToken) return retry;
    const slot = encounter.slot ?? "guardian";
    const fields = proofFields("pet", slot);
    const bound = run[fields.arenaSessionId];
    const proof = run[fields.proofId];
    const won = dungeonPetWasWon(run, slot);
    const save = { character: data.character, _saveVersion: data._saveVersion };
    if (data.completed === true) {
        if (data.state != null || !won || (bound != null && bound !== proof) || (resumeId && resumeId !== proof)) return retry;
        return { completed: true, ...save };
    }
    if (!battle || bound !== battle.sessionId || won !== (battle.outcome === "win") || (won && proof !== bound)) return retry;
    if (battle.finished && savedDungeonPetOutcome(data.character, encounter, battle.sessionId, battle.player[0].id) !== battle.outcome) return retry;
    return { state: battle, ...save };
}

export type ShowdownTurnResult = ShowdownTurnResponse | { expired: true } | null;

/** Submit commands for the displayed round. Retain it across the 503 retry so
 *  a lost reply cannot accidentally spend a second round. Older settlement
 *  recovery callers may omit the round for their already-finished session.
 *  A 404 means the session no longer exists (45-min TTL lapsed or already
 *  settled elsewhere) — surfaced distinctly so the battle screen can say
 *  "expired" instead of implying a transient connection problem. */
export async function submitShowdownTurn(
    playerName: string,
    sessionId: string,
    commands: ShowdownCommand[],
    expectedRound?: number,
): Promise<ShowdownTurnResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
        const r = await post({ action: "turn", playerName, sessionId, commands, expectedRound });
        if (!r) return null;
        if (r.status === 503 && attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 900));
            continue;
        }
        if (r.status === 404) return { expired: true };
        if (!r.ok) return null;
        const data = await r.json().catch(() => null) as ShowdownTurnResponse | null;
        return confirmedTurn(data, playerName, sessionId, expectedRound) ? data : null;
    }
    return null;
}

/** Concede the bout. The server DECIDES the session as a loss rather than
 *  dropping it, so anything bound to the fight (a Hollow Gate encounter) still
 *  gets an outcome to settle. Resolves true once the concession is recorded. */
export async function forfeitShowdown(playerName: string, sessionId: string, onCommit?: (character: unknown, version: number) => boolean): Promise<boolean> {
    const r = await post({ action: "forfeit", playerName, sessionId });
    if (!r?.ok) return false;
    const data = await r.json().catch(() => null) as { ok?: boolean; character?: unknown; _saveVersion?: number } | null;
    if (data?.ok !== true) return false;
    if (onCommit) {
        if (!hasPlayerSave(data, playerName) || !onCommit(data.character, data._saveVersion)) return false;
    }
    return true;
}

/** Keep the Court's reset progress attached to its recorded concession. */
export async function forfeitFirstPactShowdown(
    playerName: string,
    sessionId: string,
): Promise<({ progress: FirstPactProgress; exhibition?: FirstPactExhibitionView | null } & FirstPactGrant) | { error: string }> {
    const r = await post({ action: "forfeit", playerName, sessionId });
    if (!r?.ok) return { error: "The Court could not record the concession. The bout is still recoverable; try again before leaving." };
    const data = await r.json().catch(() => null) as {
        ok?: boolean;
        firstPact?: { progress?: FirstPactProgress; exhibition?: FirstPactExhibitionView | null };
    } | null;
    if (data?.ok !== true) return { error: "The Court did not confirm the concession. Retry before leaving." };
    // A conceded Exhibition round ends the run; its view rides along.
    if (hasPactProgress(data.firstPact?.progress)) {
        return { progress: data.firstPact.progress, ...(data.firstPact.exhibition !== undefined ? { exhibition: exhibitionOf(data.firstPact.exhibition) } : {}) };
    }
    // An expired/already-removed session still answers ok. Read today's record
    // before closing, retaining any versioned completion grant it carries.
    return fetchFirstPactProgress(playerName);
}

export async function fetchShowdownState(
    playerName: string,
    sessionId: string,
): Promise<ShowdownStateView | null> {
    const r = await post({ action: "state", playerName, sessionId });
    if (!r || !r.ok) return null;
    const data = await r.json().catch(() => null) as { state?: ShowdownStateView } | null;
    return hasBattle(data, sessionId) ? data.state : null;
}

export type ShowdownRecovery = { state: ShowdownStateView; settlement?: ShowdownTurnResponse } | { expired: true } | { error: string };

/** Retain the resume pointer on an outage; claim either terminal outcome before closing it. */
export async function recoverShowdownSession(
    playerName: string, sessionId: string, accepts?: (state: ShowdownStateView) => boolean,
): Promise<ShowdownRecovery> {
    const r = await post({ action: 'state', playerName, sessionId });
    if (r?.status === 404) return { expired: true };
    const data = await r?.json().catch(() => null) as { state?: ShowdownStateView } | null;
    if (!r?.ok || !hasBattle(data, sessionId) || (accepts && !accepts(data.state))) {
        return { error: 'Your pet battle could not be loaded. Your saved battle is still available; try again.' };
    }
    if (!data.state.finished) return { state: data.state };
    const settlement = await submitShowdownTurn(playerName, sessionId, []);
    if (settlement && 'expired' in settlement) return settlement;
    if (!settlement?.state.finished || settlement.state.outcome !== data.state.outcome || (accepts && !accepts(settlement.state))) {
        return { error: 'Your pet battle result could not be confirmed. Try again before starting another battle.' };
    }
    return { state: settlement.state, settlement };
}
