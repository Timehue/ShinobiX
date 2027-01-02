/*
 * Clan save/load network helpers — read/write a clan document via the
 * /api/save endpoint, plus the village-guard queue POST. Thin fetch wrappers
 * with no dependency on App state. Extracted verbatim from App.tsx; App.tsx
 * imports them back (all five were App-local, never on the "../App" surface).
 */

import { playerSlug } from "./utils";
import type { ClanData, ClanMemberEntry, EnhancedClanData } from "../types/clan";

export function clanSlug(name: string): string {
    return "clan-" + name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
export async function fetchClanData(name: string): Promise<ClanData | null> {
    const result = await fetchClanDataDetailed(name);
    return result.ok ? result.data : null;
}

function validClanRoster(value: unknown): value is ClanData {
    const clan = value as Partial<EnhancedClanData> | null;
    const named = (row: { name: string }) => typeof row?.name === "string" && !!row.name.trim();
    return !!clan && typeof clan.name === "string" && !!clan.name.trim()
        && Array.isArray(clan.members) && clan.members.every(named)
        && (clan.joinRequests == null || (Array.isArray(clan.joinRequests) && clan.joinRequests.every(named)));
}

/** Return null when a refresh failed. An empty list means the village has no clans. */
export async function fetchVillageClans(village: string): Promise<ClanData[] | null> {
    try {
        const res = await fetch("/api/clans/list", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
        if (!res.ok) return null;
        const rows: unknown = await res.json();
        if (!Array.isArray(rows)) return null;
        const local = rows.filter(row => row?.village === village);
        const valid = local.filter(validClanRoster);
        if ((rows.length && !rows.some(row => typeof row?.village === "string")) || (local.length && !valid.length)) return null;
        return valid;
    } catch { return null; }
}

// Only the save endpoint's explicit 404 authorizes founding or reclaiming.
export async function fetchClanDataDetailed(name: string): Promise<{ ok: true; data: ClanData } | { ok: false; reason: "notFound" | "error" }> {
    try {
        const res = await fetch(`/api/save/${clanSlug(name)}`, { signal: AbortSignal.timeout(15_000) });
        if (res.status === 404) return { ok: false, reason: "notFound" };
        if (!res.ok) return { ok: false, reason: "error" };
        const data = await res.json() as ClanData;
        if (!validClanRoster(data) || clanSlug(data.name) !== clanSlug(name)) {
            return { ok: false, reason: "error" };
        }
        return { ok: true, data };
    } catch {
        return { ok: false, reason: "error" };
    }
}
// Thrown by writeClanData when the server rejects or can't be reached, so
// callers stop optimistically flipping local clan state (joining/founding/
// donating) on a write that never persisted. `status` is the HTTP status, or
// 0 for a network-level failure.
export class ClanSaveError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.name = "ClanSaveError";
        this.status = status;
    }
}

// Founding (or reclaiming) a clan sends the whole record, empty treasury
// included. Changes to an EXISTING clan go through writeClanUpdate instead.
export async function writeClanData(data: ClanData): Promise<void> {
    await postClanRecord(data.name, data);
}
// Existing clan edits carry just the fields the player changed and the
// corresponding values read before the change. The server compares these
// under the clan lock. Normalized display defaults are not stored values.
export async function writeClanUpdate(data: EnhancedClanData, previous: EnhancedClanData, snapshot: ClanData): Promise<void> {
    const stored: Partial<EnhancedClanData> = snapshot;
    const base: Record<string, unknown> = { createdAt: stored.createdAt ?? null };
    const patch: Record<string, unknown> = { _clanBase: base };
    for (const field of ["members", "joinRequests", "roleOverrides", "recruitment", "notices"] as const) {
        if (data[field] === previous[field]) continue;
        patch[field] = data[field];
        base[field] = stored[field] ?? null;
    }
    if (patch.roleOverrides) base.members = snapshot.members;
    await postClanRecord(snapshot.name, patch);
}

type MemberCounts = Pick<ClanMemberEntry, "month" | "battleContrib" | "eventContrib" | "missionContrib">;

export async function syncClanMember(clan: string, { name, specialty }: ClanMemberEntry): Promise<MemberCounts | undefined> {
    const { memberCounts: row } = await postClanRecord(clan, { _syncMember: { name, specialty } });
    // A server without counters still confirms the refresh. Keep the fetched row.
    if (typeof row?.name !== "string" || !playerSlug(name) || playerSlug(row.name) !== playerSlug(name)
        || typeof row.month !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(row.month)) return;
    const { month, battleContrib, eventContrib, missionContrib } = row;
    if (![battleContrib, eventContrib, missionContrib].every(value => Number.isSafeInteger(value) && value >= 0)) return;
    return { month, battleContrib, eventContrib, missionContrib };
}

async function postClanRecord(name: string, body: object): Promise<{ memberCounts?: MemberCounts & { name: string } }> {
    let res: Response;
    try {
        res = await fetch(`/api/save/${clanSlug(name)}`, {
            method: "POST", signal: AbortSignal.timeout(20_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
    } catch {
        throw new ClanSaveError(0, "Your clan change may not have gone through. Wait until the game has saved, then refresh to check before you try again.");
    }
    const reply = await res.json().catch(() => null);
    if (!res.ok || reply?.ok !== true || reply?.persisted === false || reply?.error) {
        const detail = typeof reply?.error === "string" && reply.error;
        const fallback =
            res.status === 429 ? "The clan server is busy (rate limited). Wait a moment and retry." :
            res.status === 401 || res.status === 403 ? "You're not authorized to change this clan right now." :
            "Could not confirm the clan change. Refresh to check before trying again.";
        throw new ClanSaveError(res.status, detail || fallback);
    }
    return reply;
}
type GuardPost = { name: string; village: string; level?: number; defenseBonusPercent?: number };
type GuardAction = "queue" | "dequeue";

export function applyGuardDuty<T extends { name: string; village: string; guardQueued?: boolean }>(
    current: T | null, owner: Pick<GuardPost, "name" | "village">, queued: boolean,
): T | null {
    if (!current || current.name !== owner.name || current.village !== owner.village
        || !!current.guardQueued === queued) return current;
    return { ...current, guardQueued: queued };
}

// A refresh and an explicit departure can otherwise reach the server in
// reverse order. Chain manual requests by player, dropping redundant ticks.
const guardPosts = new Map<string, { action: GuardAction; village: string; pending: Promise<void> }>();
export async function postGuardQueue(action: GuardAction, payload: GuardPost, options?: { refresh: boolean }): Promise<void> {
    const key = payload.name.toLowerCase();
    const prior = guardPosts.get(key);
    if (prior && options?.refresh) {
        if (prior.action === "queue" && prior.village === payload.village) return prior.pending;
        return;
    }
    const send = () => sendGuardPost(action, payload);
    const pending = prior ? prior.pending.then(send, send) : send();
    guardPosts.set(key, { action, village: payload.village, pending });
    try {
        await pending;
    } finally {
        if (guardPosts.get(key)?.pending === pending) guardPosts.delete(key);
    }
}

async function sendGuardPost(action: GuardAction, payload: GuardPost): Promise<void> {
    const uncertain = "Your guard status could not be confirmed. Refresh to check your post before trying again.";
    let res: Response;
    try {
        res = await fetch(`/api/village-guard/${action}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(12_000),
        });
    } catch {
        throw new ClanSaveError(0, uncertain);
    }
    const data = await res.json().catch(() => null) as { ok?: boolean; error?: string } | null;
    if (!res.ok) {
        throw new ClanSaveError(res.status, typeof data?.error === "string" && data.error || "Your guard status did not change. Try again in a moment.");
    }
    if (data?.ok !== true || data.error) throw new ClanSaveError(0, uncertain);
}
