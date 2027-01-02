/*
 * PvP session plumbing — the combat-only save fetch (PlayerCombatSave), the
 * image-stripping session-payload stringifier, and the sealed session
 * environment selector (biome/weather; ranked ships neutral). Extracted
 * verbatim from App.tsx. normalizeCharacter stays in App (it normalizes the
 * whole legacy save shape) and is read here as a live binding.
 */
// Imported from the module, NOT from "../App". Reaching back into App pulled its
// .webp and component CSS into every consumer of this file, which is why nothing
// downstream of it could be loaded under node:test.
import { normalizeCharacter } from "./normalize-character";
import { playerSlug } from "./utils";
import { normalizeJutsu } from "./jutsu";
import { sanitizeArmorAndGloveItem } from "./items";
import type { Character } from "../types/character";
import type { GameItem, Jutsu, SavedBloodline } from "../types/combat";
import type { Screen } from "../types/core";
import type { PvpRecoveryContext } from "./pvp-pending-session";
import { bindPvpSessionCreateIntent } from "./pvp-session-intent";
import { isWildSector } from "./screen-guards";
import { setSectorReopen } from "./sector-return";
import {prepareClanWarReturn} from './clan-war-navigation';
import { prepareArenaDistrictReturn } from './arena-navigation';

export function preloadPvpChallengeModules<T>(
    saveData: boolean,
    loadCreate: () => Promise<T>,
    loadScreen: () => Promise<unknown>,
): Promise<T | null> {
    if (saveData) return Promise.resolve(null);
    void loadScreen().catch(() => {});
    return loadCreate().catch(() => null);
}

export function pvpChallengeAcceptanceMessage(error: unknown, challengerName: string): string {
    if (error instanceof Error && (
        error.message.startsWith("Equipped named gear could not be loaded.")
        || error.message.startsWith("One fighter's save could not be loaded.")
    )) return error.message;
    return `${challengerName}'s challenge could not be accepted. Try again if it is still pending.`;
}

export function hasVersionedPvpClaimSnapshot(claim: { character?: unknown; _saveVersion?: number } | undefined): boolean {
    return !!claim?.character && Number.isSafeInteger(claim._saveVersion) && Number(claim._saveVersion) > 0;
}

/** Spectators watch a PvP session without being combatants in world presence. */
export function pvpBattleIdForPresence(battleId: string | null, context: PvpRecoveryContext | null): string | null {
    return context?.spectatingFromSector != null || context?.spectatingFromScreen != null ? null : battleId;
}

/** Back can be pressed before the lazy battle view mounts, so shell exits
 * cannot rely exclusively on that view's unmount cleanup. */
export function leavePvpSpectator(battleId: string | null, context: PvpRecoveryContext | null, name?: string): void {
    if (!battleId || !name || (context?.spectatingFromScreen == null && context?.spectatingFromSector == null)) return;
    void fetch(`/api/pvp/spectate?id=${encodeURIComponent(battleId)}`, {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, action: 'leave' }),
    }).catch(() => {});
}

/*
 * Where a finished PvP fight sends this player, and what the button promises.
 *
 * `hospitalized` is the settled server verdict (api/pvp/_vitals-settlement.ts),
 * not a guess from the outcome — a fighter who FLED lost the battle and still
 * walks back to their spot in the sector, while a knocked-out or forfeiting
 * loser is admitted. shouldRedirectToHospital() would bounce an admitted player
 * off any other screen anyway; routing here is what stops the button promising
 * a sector return that the guard immediately overrides.
 *
 * Defaults to false so the pre-settlement render (and every non-continuous
 * mode) keeps the original destination.
 */
export function pvpResultReturn(context: PvpRecoveryContext | null, currentSector: number, hospitalized = false): { returnTarget: Screen; returnLabel: string } {
    if (hospitalized && context?.spectatingFromSector == null && context?.spectatingFromScreen == null)
        return { returnTarget: "hospital", returnLabel: "Go to Hospital" };
    // A plain duel taken while standing in the field goes back to that spot
    // (owner, 2026-10-09). Ranked, clan-war and Kage fights keep their hubs.
    const returnTarget: Screen = context?.spectatingFromSector != null ? "worldMap"
        : context?.spectatingFromScreen ?? (context?.firstPactRoad ? "firstPact" : context?.kageChallengeId ? "townHall" : context?.sectorAttack ? "worldMap"
            : context?.mode?.startsWith("clanWar") ? context.clanWarReturnScreen??"clan" : context?.mode === "ranked" ? "arenaDistrict"
                : duelFieldSector(context) != null ? "worldMap" : "battleArena");
    return {
        returnTarget,
        returnLabel: returnTarget === "worldMap" ? `Return to Sector ${context?.spectatingFromSector ?? context?.sector ?? currentSector}`
            : returnTarget === "villageHome" ? "Return Home"
            : returnTarget === "firstPact" ? "Return to the road" : returnTarget === "clan" ? "Return to Clan War"
                : returnTarget === "townHall" ? "Return to Town Hall"
                    : returnTarget === "arenaDistrict" ? (context?.spectatingFromScreen ? "Return to Spectator Board" : "Return to Ranked Arena") : "Return to Arena",
    };
}

/** The sealed ranked session repairs breadcrumbs written before return context existed. */
export function confirmRankedPvpContext(context: PvpRecoveryContext | null): PvpRecoveryContext {
    if (context?.spectatingFromScreen != null || context?.spectatingFromSector != null || context?.mode === 'ranked') return context;
    return { mode: 'ranked' };
}

/** Persist the destination before navigation, even if loading the Arena
 * triggers a document reload. Return the spectator's name for the in-memory
 * fallback when session storage is unavailable. */
export function preparePvpResultReturn(target: Screen, context: PvpRecoveryContext | null, currentSector: number, account: string): string | null {
    if (target === 'arenaDistrict' && context?.spectatingFromScreen === 'arenaDistrict') {
        prepareArenaDistrictReturn(account, 'spectate');
        return account;
    }
    if (target === 'arenaDistrict' && context?.mode === 'ranked' && context.spectatingFromScreen == null && context.spectatingFromSector == null) {
        prepareArenaDistrictReturn(account, 'ranked');
    }
    markPvpSectorReturn(target, context, currentSector);
    return null;
}

/*
 * The other half of "go back where I came from": reopen the sector BOARD, not
 * the world overview.
 *
 * `worldMap` is one screen hosting two views — the overworld, and a sector's
 * 12x12 board — selected by WorldMap's own `selectedSector`, which is ephemeral
 * React state wiped by the trip through the battle screen. So "Return to Sector
 * 44" landed on the overview and the winner had to walk back in, which is not
 * "the spot you attacked from".
 *
 * This is the same one-shot marker the explore ambush sets before its fight
 * (WorldMap consumes it on mount). The Hospital clears it on ITS mount, so an
 * admitted loser never reopens the sector they fell in — which is exactly why
 * this may be set for both fighters without special-casing the outcome.
 *
 * Village-outskirts raids run on a virtual sector shown by a different branch,
 * so `isWildSector` correctly leaves those on today's behaviour.
 */
export function markPvpSectorReturn(target: Screen, context: PvpRecoveryContext | null, currentSector: number): void {
    if (target !== "worldMap" || !context) return;
    if(context.mode?.startsWith('clanWar')&&context.clanWarReturnScreen==='worldMap'){prepareClanWarReturn();return;}
    if (!context.sectorAttack && context.spectatingFromSector == null) {
        const field = duelFieldSector(context);
        if (field != null) setSectorReopen(field);
        return;
    }
    const sector = Number(context.spectatingFromSector ?? context.sector ?? currentSector);
    if (isWildSector(sector)) setSectorReopen(sector);
}

/** The wild sector a plain duel was taken in, if it began on the World Map at all (an Arena challenge still carries where you stand). */
function duelFieldSector(context: PvpRecoveryContext | null): number | null {
    if (!context?.fromField || context.kageChallengeId || context.mode?.startsWith("clanWar") || context.mode === "ranked") return null;
    const sector = Number(context.sector);
    return context.sector != null && isWildSector(sector) ? sector : null;
}

// PvP session environment selector. The server reads biome + weather elements
// from the SEALED session at create time and intentionally ignores them on
// every move (it would otherwise be a trust-the-client hole). Until this
// helper landed, no session-create payload shipped biome/weather at all, so
// the server's terrainMultiplier (+10% type-matched) and weatherMultiplier
// (+5%/-2% by element) were dead in live PvP. Ranked still ships neutral
// (biome='central', no weather) so element-of-the-day can't skew ladder play.
// All other PvP modes (sector, village-guard, spar, clan-war) ride the live
// biome/weather. Falls through normalizeBiome/normalizeElement on the server,
// so unknown values become 'central' / '' rather than failing the request.
export function pvpSessionEnvironment(
    isRanked: boolean,
    biome: string,
    positiveElement: string | undefined,
    negativeElement: string | undefined,
): { biome: string; weatherPositiveElement: string; weatherNegativeElement: string } {
    if (isRanked) return { biome: "central", weatherPositiveElement: "", weatherNegativeElement: "" };
    return {
        biome,
        weatherPositiveElement: positiveElement ?? "",
        weatherNegativeElement: negativeElement ?? "",
    };
}

export function stringifyPvpSessionPayload(payload: unknown) {
    return JSON.stringify(bindPvpSessionCreateIntent(payload), (_key, value) => typeof value === "string" && value.startsWith("data:image") ? "" : value);
}

export type PlayerCombatSave = {
    character?: Character;
    savedBloodlines?: SavedBloodline[];
    creatorJutsus?: Jutsu[];
    creatorItems?: GameItem[];
    /**
     * Present only when reading your OWN save (a foreign read is projected down
     * to the public DTO). Reading your own save settles elapsed state — a
     * completed journey, an expired Hollow Gate run — and persisting that bumps
     * `_saveVersion`. Callers that read their own save MUST adopt it, or their
     * next autosave echoes a stale base version, takes a 409, and raises a
     * save-recovery banner for a divergence that never happened.
     */
    _saveVersion?: number;
};

export async function fetchPlayerCombatSave(name: string): Promise<PlayerCombatSave | null> {
    try {
        // ?combatOnly=1 asks the server to strip mission progress, lifetime
        // counters, hollow gate state, etc. — none of which combat reads.
        // Shaves ~50–150KB per fetch (×2 fetches per challenge accept / raid).
        const slug = playerSlug(name);
        if (!slug) return null;
        const res = await fetch(`/api/save/${encodeURIComponent(name.toLowerCase())}?combatOnly=1`, {
            signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) return null;
        const data = await res.json() as PlayerCombatSave & { ok?: boolean };
        const fighter = data?.character;
        // Normalization supplies level-one defaults. Only apply it to an identified fighter.
        if (!fighter || data.ok === false || typeof fighter.name !== "string" || playerSlug(fighter.name) !== slug
            || !Number.isSafeInteger(fighter.level) || fighter.level < 1) return null;
        if (data._saveVersion !== undefined && (!Number.isSafeInteger(data._saveVersion) || data._saveVersion < 0)) return null;
        const saved = Array.isArray(data.savedBloodlines) ? data.savedBloodlines : [];
        const created = Array.isArray(data.creatorJutsus) ? data.creatorJutsus : [];
        const createdItems = Array.isArray(data.creatorItems) ? data.creatorItems : [];
        return {
            character: normalizeCharacter(fighter),
            savedBloodlines: saved.map((bloodline) => ({
                ...bloodline,
                jutsus: (bloodline.jutsus ?? []).map(normalizeJutsu),
            })),
            // Do NOT rebalance here — admin-saved values must survive combat loading.
            // rebalanceNonBloodlineJutsu must only run on initial creation, never on reads.
            creatorJutsus: created.map(normalizeJutsu),
            creatorItems: createdItems.map(sanitizeArmorAndGloveItem),
            _saveVersion: data._saveVersion,
        };
    } catch {
        return null;
    }
}
// Strip image data URLs from anywhere in the serialized resume payload
// before writing to localStorage. The opponent + party objects carry full
// Pet records, and a 2MB data URL × N pets will blow the ~5MB quota — the
// try/catch around setItem swallowed the failure silently so the player
// had no idea their other localStorage writes were also failing. Images
// are recoverable from sharedImages on remount anyway.
export function stripDataUrlImages(value: unknown): unknown {
    if (typeof value === "string") {
        return value.startsWith("data:image") ? "" : value;
    }
    if (Array.isArray(value)) return value.map(stripDataUrlImages);
    if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            out[k] = stripDataUrlImages(v);
        }
        return out;
    }
    return value;
}
