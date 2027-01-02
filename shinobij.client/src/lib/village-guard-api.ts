import { abortableDelay } from "./pvp-session-runtime";
import { playerSlug } from "./utils";

export type VillageGuard = { name: string; level: number; village: string; defenseBonusPercent?: number };

/** Read-only guard presentation; the caller owns cancellation and late-result checks. */
export async function fetchVillageGuards(village: string, signal: AbortSignal): Promise<VillageGuard[]> {
    const response = await fetch('/api/village-guard/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    const rows = response.ok ? await response.json().catch(() => null) : null;
    if (signal.aborted || !Array.isArray(rows)) return [];
    const names = new Set<string>();
    return rows.filter(row => {
        if (!row || row.village !== village || typeof row.name !== "string" || !Number.isSafeInteger(row.level)
            || row.level < 1 || (row.defenseBonusPercent !== undefined && !Number.isFinite(row.defenseBonusPercent))) return false;
        const slug = playerSlug(row.name);
        if (!slug || names.has(slug)) return false;
        names.add(slug);
        return true;
    });
}

export type VillageGuardPostAnswer =
    | { kind: "duel"; guard: { name: string } }
    | { kind: "garrison" }
    | { kind: "refused"; message: string };

const POST_UNREACHABLE = "The village guard post could not be reached. Try again in a moment.";

type GuardPost = { attackerCharacter: unknown; village: string; guardName?: string };

async function guardPost(
    body: GuardPost & { battleId?: string },
    fetchFn: typeof fetch,
    signal?: AbortSignal,
): Promise<VillageGuardPostAnswer> {
    const refused = { kind: "refused", message: POST_UNREACHABLE } as const;
    try {
        const timeout = AbortSignal.timeout(10_000);
        const { village, guardName, battleId } = body;
        const name = (body.attackerCharacter as { name?: string } | null)?.name;
        const response = await fetchFn("/api/village-guard/challenge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ attackerCharacter: { name }, village, guardName, battleId }),
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        const data = await response.json();
        if (signal?.aborted || !data || typeof data !== "object" || Array.isArray(data)) return refused;
        if (!response.ok || data.error || data.ok === false) {
            return typeof data.error === "string" && data.error ? { kind: "refused", message: data.error } : refused;
        }
        // An empty object is the old empty-post reply. An unreadable reply or
        // an incomplete duel cannot authorize a different fight.
        if (!Object.keys(data).length || (!data.guardCharacter && (data.pvp === false
            || (data.noGuard === true && data.pvp === undefined)))) return { kind: "garrison" };
        const guard = data.guardCharacter;
        if (data.pvp !== true || data.noGuard || typeof guard?.name !== "string" || !playerSlug(guard.name)
            || (typeof name === "string" && playerSlug(guard.name) === playerSlug(name))
            || (data.guardName !== undefined && (typeof data.guardName !== "string"
                || playerSlug(data.guardName) !== playerSlug(guard.name)))) return refused;
        return { kind: "duel", guard };
    } catch {
        return refused;
    }
}

/** A roster name alone cannot start a duel. The post selects a reachable guard. */
export async function askVillageGuardPost(
    body: GuardPost, fetchFn: typeof fetch = fetch, signal?: AbortSignal,
): Promise<VillageGuardPostAnswer> {
    return guardPost(body, fetchFn, signal);
}

/** The selection and the notice share the guard post's three-second window.
 * Wait only for the remainder, after the battle and sector are already live. */
export async function notifyVillageGuard(
    body: GuardPost & { battleId: string; guardName: string },
    selectedAt: number,
    scope: { signal: AbortSignal; isCurrent: () => boolean },
    fetchFn: typeof fetch = fetch,
): Promise<boolean> {
    if (!scope.isCurrent() || scope.signal.aborted) return false;
    const wait = 3000 - (performance.now() - selectedAt);
    if (wait > 0) await abortableDelay(wait, scope.signal).catch(() => {});
    if (!scope.isCurrent() || scope.signal.aborted) return false;
    const post = await guardPost(body, fetchFn, scope.signal);
    return scope.isCurrent() && !scope.signal.aborted && post.kind === "duel"
        && playerSlug(post.guard.name) === playerSlug(body.guardName);
}
