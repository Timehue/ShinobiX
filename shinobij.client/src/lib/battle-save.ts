import type { Character } from "../types/character";
import type { CreatorAi } from "../types/creator-ai";

// No screen persists a local combat snapshot any more. The last one — the
// retired StoryBoss mini-game's `storyBoss.battle.v1.<name>` record — was
// removed with its persister; a lingering `storyBoss` lock is retired on boot
// like the other pre-cutover kinds below.

// ── Battle lock (server-side refresh-flee guard) ─────────────────────────
// Remaining non-session screens can register an auxiliary server lock through
// api/battle/lock.ts. Current Solo PvE, PvP, and Tower hosts instead recover
// their sealed sessions from their own server stores. On boot App reconciles a
// supported legacy snapshot or retires a pre-cutover Arena/Endless/story lock;
// this marker never supplies combat state or reward authority.
export const BATTLE_LOCK_ID_KEY = "battleLock.activeId.v1";
// Set when a fight ends. A boot retry clears it only after acknowledgment.
// It distinguishes "fight ended, but the network resolve didn't
// land" (marker present → retry clear, never re-punish) from "localStorage was
// wiped mid-fight" (marker gone → the cleared-state loss). Lives in the same
// localStorage that a wipe destroys, which is exactly what makes the distinction
// work — a winner whose resolve failed keeps the marker and is not penalized.
export const BATTLE_LOCK_RESOLVED_KEY = "battleLock.resolvedId.v1";

// Read-only schema for pre-cutover Arena story context. No writer or local
// Arena persister remains: App reads this only during boot migration, routes a
// recoverable server-owned run back to its sealed entry point, then removes the
// legacy context and combat snapshot.
const ARENA_STORY_CTX_TTL_MS = 60 * 60 * 1000;
type ArenaStoryContext = { battle: { kind: string }; aiId: string; ai: CreatorAi | null; savedAt: number };
export function arenaStoryCtxKey(name: string): string { return `arenaStory.context.v1.${name}`; }
export function readArenaStoryContext(name: string): ArenaStoryContext | null {
    try {
        const raw = localStorage.getItem(arenaStoryCtxKey(name));
        if (!raw) return null;
        const ctx = JSON.parse(raw) as ArenaStoryContext;
        if (!Number.isFinite(ctx?.savedAt)) return null;
        const age = Date.now() - ctx.savedAt;
        if (age < 0 || age > ARENA_STORY_CTX_TTL_MS) return null;
        return typeof ctx.battle?.kind === "string" && ctx.battle.kind ? ctx : null;
    } catch { return null; }
}

// Keep the routing decision and the destination on the same snapshot.
// Higher-priority live fights can still bypass the legacy storage read.
export function arenaStoryKindReader(name: string) {
    let kind: string | null | undefined;
    return () => {
        if (kind === undefined) kind = readArenaStoryContext(name)?.battle.kind ?? null;
        return kind;
    };
}

export type ClientBattleLock = { battleId: string; kind: string; screen: string; startedAt: number; meta?: Record<string, unknown> };

export function mintBattleId(): string {
    try {
        if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "");
    } catch { /* fall through to the non-crypto id */ }
    return `${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
}

// Best-effort POST to the compatibility battle-lock endpoint. Never throws or
// turns the marker into combat authority; sealed hosts continue to rely on
// their own sessions, while remaining legacy screens retain their existing
// resolution behavior if this auxiliary request fails.
export async function postBattleLock(body: Record<string, unknown>): Promise<{ ok?: boolean; lock?: ClientBattleLock | null; alreadyLocked?: boolean } | null> {
    try {
        const res = await fetch("/api/battle/lock", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

export async function retryResolvedBattleLock(playerName: string, battleId: string): Promise<void> {
    const reply = await postBattleLock({ action: "resolve", playerName, battleId });
    if (reply?.ok !== true) return;
    try {
        // Another battle may have finished while the request was in flight.
        if (localStorage.getItem(BATTLE_LOCK_RESOLVED_KEY) === battleId) {
            localStorage.removeItem(BATTLE_LOCK_RESOLVED_KEY);
        }
    } catch { /* A later reload may safely retry the same id. */ }
}

// Compatibility check for lock kinds that still support a browser snapshot.
// Server-session hosts recover by run/session id before this branch. Retired
// Arena, Endless, and Arena-story records return false so App's boot path can
// clear or migrate them without reviving browser-owned combat authority.
// (playerName / character stay in the signature for the App boot caller; no
// remaining lock kind reads a per-player snapshot.)
export function battleResumeStateExists(lock: ClientBattleLock, _playerName: string, _character: Character | null): boolean {
    try {
        // All current shinobi combat uses server sessions. Local Arena snapshots
        // are rolling-upgrade residue and App retires their lock without loss.
        if (lock.kind === "arena") return false;
        // The retired StoryBoss mini-game's local snapshot is gone with its
        // persister, so a `storyBoss` lock never resumes either.
        if (lock.kind === "storyBoss") return false;
        // Endless now resumes from its server-owned SoloPveSession, never from
        // an Arena snapshot or locally persisted opponent/wave context.
        if (lock.kind === "endless") return false;
        // Story, creator-event, Academy, Dungeon, and Hollow Gate combat all
        // moved to server sessions. No local Arena story snapshot is resumable.
        if (lock.kind === "arenaStory") return false;
        if (lock.kind === "hollowGateTiles") {
            // Retired Hollow Gate Card Clash locks must never resume after an
            // upgrade. The boot flow clears the lock and returns to the shrine.
            return false;
        }
    } catch { return false; }
    return false;
}

// Legacy compatibility duration used only by retirement characterization.
export const ARENA_SAVE_TTL_MS = 60 * 60 * 1000;     // 1hr
