import { adoptVillageMemberState, sharedVillageStateKey, villageMemberEditCount } from "./world-state";

/*
 * A village's members-only record: its treasury and Village Stores, upgrade
 * levels, contribution total, activity log, orders and daily agenda (owner
 * ruling 2026-10-08). The public /api/game-state frame no longer carries them;
 * GET /api/village/state serves them to the village's own members, and the
 * answer is merged into the shared village cache (lib/world-state.ts), where
 * every screen already reads village state.
 *
 * Imported only by screens that show those fields (the Town Hall and the World
 * Map), so none of it rides the startup bundle.
 */

const VILLAGE_MEMBER_STATE_API = "/api/village/state";
/** An unforced read of the same village is skipped inside this window. */
const VILLAGE_MEMBER_STATE_MIN_GAP_MS = 30_000;

let lastRead: { key: string; edits: number; at: number } | null = null;
let inFlight: { key: string; edits: number; promise: Promise<boolean> } | null = null;

function validMemberState(state: unknown): boolean {
    if (!state || typeof state !== "object" || Array.isArray(state)) return false;
    const { treasury, upgrades, notices, noticePosts, dailyAgenda, contributionPoints } = state as Record<string, unknown>;
    return [treasury, upgrades, notices, noticePosts, dailyAgenda, contributionPoints].some(field => field !== undefined)
        && [treasury, upgrades, dailyAgenda].every(field => field == null || (typeof field === "object" && !Array.isArray(field)))
        && (notices == null || (Array.isArray(notices) && notices.every(item => typeof item === "string")))
        && (noticePosts == null || (Array.isArray(noticePosts) && noticePosts.every(post => post && typeof post === "object" && !Array.isArray(post))))
        && (contributionPoints == null || Number.isFinite(contributionPoints));
}

/**
 * Read the player's own village record and merge it into the shared cache.
 * Resolves true when the cached village changed, so the caller can re-render.
 * Never rejects: a failed read leaves the cache as it was. `force` skips the
 * minimum gap (the Town Hall reads on its own 10-second poll).
 */
export function refreshVillageMemberState(village: string, options: { force?: boolean } = {}): Promise<boolean> {
    const name = village.trim();
    if (!name) return Promise.resolve(false);
    const key = sharedVillageStateKey(name);
    const edits = villageMemberEditCount();
    if (inFlight?.key === key && inFlight.edits === edits) return inFlight.promise;
    if (!options.force && lastRead?.key === key && lastRead.edits === edits
        && Date.now() - lastRead.at < VILLAGE_MEMBER_STATE_MIN_GAP_MS) return Promise.resolve(false);
    const read = (async () => {
        try {
            const response = await fetch(`${VILLAGE_MEMBER_STATE_API}?village=${encodeURIComponent(name)}`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
            if (!response.ok) return false;
            const data = await response.json();
            if (data?.ok !== true || typeof data.village !== "string" || sharedVillageStateKey(data.village) !== key
                || !validMemberState(data.state)
                || edits !== villageMemberEditCount()) return false;
            const changed = adoptVillageMemberState(name, data.state, edits);
            lastRead = { key, edits, at: Date.now() };
            return changed;
        } catch {
            return false;
        }
    })();
    inFlight = { key, edits, promise: read };
    void read.then(() => { if (inFlight?.promise === read) inFlight = null; });
    return read;
}
