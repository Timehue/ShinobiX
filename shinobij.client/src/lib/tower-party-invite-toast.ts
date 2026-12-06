/*
 * "You were invited to a Battle Towers party" — the only signal an invited
 * player gets outside the ready room.
 *
 * The problem this exists for: a targeted invitation is delivered by polling
 * GET /api/towers/party, and the ONLY thing that polls it is
 * TowerReadyRoomPanel — a component that lives three screens deep (Central Hub
 * → Celestial Tower → Battle Towers). So the host sat on "Awaiting invitation
 * responses" until the room expired two hours later while the invitee, who was
 * never on that screen, never learned anything had happened. The invite-code
 * path works out of band, which is probably why this went unnoticed.
 *
 * Transport: the player heartbeat, which is already the documented carrier for
 * pendingChallenges / pendingAttacker / pendingNotices — the same class of
 * "someone is waiting on you" signal. The heartbeat ships the raw per-player
 * invite index (tower-party-invites:<slug>) on the mget it was already making,
 * so this costs no extra request.
 *
 * Why the index alone is not enough to toast from: it is reconciled under a
 * lock on every party mutation, but nothing reconciles it when a party record
 * simply expires, so it can name a party that is gone. A toast that announces
 * an invitation the player cannot find is worse than no toast. So a NEW id is
 * only a TRIGGER: we fetch the real, server-validated envelope once and toast
 * from that. An id that validates away never becomes a toast, and the fetch
 * only happens when an unseen id actually appears.
 */

import { fetchTowerParty, type TowerPartyInvitationView } from "./towers-api";
import { gameToast } from "../components/GameToast";

/** Cap mirrors the server's slice; a runaway index must not become a toast storm. */
const MAX_TOASTS_PER_BEAT = 3;

const seenKey = (playerName: string) => `shinobix:towerInviteToasts:${playerName.toLowerCase()}`;

function readSeen(playerName: string): string[] {
    try {
        const raw = localStorage.getItem(seenKey(playerName));
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    } catch {
        // Private mode / cleared storage / quota — re-toasting once is a far
        // better failure than throwing inside the heartbeat handler.
        return [];
    }
}

function writeSeen(playerName: string, ids: string[]): void {
    try {
        if (ids.length) localStorage.setItem(seenKey(playerName), JSON.stringify(ids));
        else localStorage.removeItem(seenKey(playerName));
    } catch {
        /* nothing to do — the worst case is one repeated toast */
    }
}

function describe(invitation: TowerPartyInvitationView): string {
    const host = invitation.hostDisplayName?.trim() || invitation.hostSlug;
    const where = invitation.binding.mode === "spire"
        ? `Spire tier ${invitation.binding.ascensionTier}`
        : `floor ${invitation.binding.floor}`;
    return `${host} invited you to a Battle Towers party — ${where}. Open Battle Towers to accept.`;
}

/** In flight guard: the heartbeat beats every second and must never stack fetches. */
const validating = new Set<string>();
const latestInvites = new Map<string, readonly string[]>();
const nextBatchAt = new Map<string, number>();

/**
 * Called from the heartbeat handler with whatever `towerPartyInvites` the beat
 * carried (the field is omitted entirely when empty). Fire-and-forget.
 */
export async function noteTowerPartyInvites(
    ids: readonly string[] | undefined,
    playerName: string,
    deps: {
        fetchParty?: typeof fetchTowerParty;
        toast?: (message: string) => void;
        isCurrent?: () => boolean;
        now?: () => number;
        /** Shows the Catacombs screen: the first beat offers the way back into a run left open (lib/catacombs-return.ts). */
        openCatacombs?: () => void;
    } = {},
): Promise<void> {
    if (!playerName) return;
    listenForCatacombsInvites();
    const { openCatacombs } = deps;
    if (openCatacombs && typeof window !== "undefined") void import("./catacombs-return").then((module) => module.offerCatacombsReturn(playerName, openCatacombs)).catch(() => {});
    const account = playerName.toLowerCase();
    const live = [...new Set((ids ?? []).filter((id) => typeof id === "string" && !!id))];
    latestInvites.set(account, live);

    // The toast is the ONLY signal an invited player gets, so firing it into a
    // hidden tab would lose it outright — the receipt would be written, nothing
    // would ever be seen, and we would be back to the bug this fixes. Hold
    // instead: the heartbeat keeps beating while hidden (deliberately — see
    // lib/heartbeat-cadence), so the invitation is announced on return.
    const canAnnounce = () => (deps.isCurrent?.() ?? true) && (typeof document === "undefined" || !document.hidden);
    if (!canAnnounce()) return;

    const seen = readSeen(playerName);

    // Prune ids that are no longer offered, so a re-invitation to the same party
    // toasts again rather than being silently swallowed by a stale receipt.
    const pruned = seen.filter((id) => live.includes(id));
    if (!live.length) {
        nextBatchAt.delete(account);
        if (pruned.length !== seen.length) writeSeen(playerName, pruned);
        return;
    }

    const unseen = live.filter((id) => !pruned.includes(id));
    if (!unseen.length) {
        if (pruned.length !== seen.length) writeSeen(playerName, pruned);
        return;
    }
    if (validating.has(account)) return;
    const now = deps.now ?? Date.now;
    if (now() < (nextBatchAt.get(account) ?? 0)) return;

    validating.add(account);
    try {
        const fetchParty = deps.fetchParty ?? fetchTowerParty;
        const toast = deps.toast ?? ((message: string) => gameToast(message, { kind: "info" }));
        const envelope = await fetchParty(playerName);
        if (!canAnnounce()) return;
        const invitations = envelope?.invitations ?? [];

        // Only ids the SERVER still vouches for. An index entry whose party has
        // expired is dropped here and recorded as seen, so it cannot re-trigger
        // this fetch on the next beat.
        const stillLive = latestInvites.get(account) ?? [];
        const confirmed = invitations.filter((invitation) => unseen.includes(invitation.partyId) && stillLive.includes(invitation.partyId));
        const shown = confirmed.slice(0, MAX_TOASTS_PER_BEAT);
        for (const invitation of shown) toast(describe(invitation));
        if (confirmed.length > shown.length) nextBatchAt.set(account, now() + 8_000);
        else nextBatchAt.delete(account);
        // Overflow remains unseen for a later beat; cancelled/expired index
        // entries can be retired without announcing a nonexistent invitation.
        const invalid = unseen.filter(id => !invitations.some(invitation => invitation.partyId === id));
        writeSeen(playerName, [...new Set([...pruned, ...invalid, ...shown.map(invitation => invitation.partyId)])].filter(id => stillLive.includes(id)));
    } catch {
        // Offline or a transient 5xx: record nothing, so the next beat retries.
        // The unseen ids stay unseen and the toast is delayed, never lost.
    } finally {
        validating.delete(account);
    }
}

/*
 * "You were invited to a Catacombs party": the server sends it over the socket to the invited player
 * alone (api/catacombs/party.ts), wherever they are in the game. A player who is offline sees the
 * invitation only when they next open the Catacombs ready room, which lists it.
 */
// The first heartbeat starts it, in the browser only: the socket module does not load under the test runner.
let listening = false;
function listenForCatacombsInvites(): void {
    if (listening || typeof window === "undefined") return;
    listening = true;
    void import("./presence-socket").then(({ onCatacombs }) => onCatacombs((event, data) => {
        const kick = data as { reason?: string; by?: string } | null;
        if (event === "catacombs:kick" && kick?.reason === "invite") gameToast(`${typeof kick.by === "string" && kick.by ? kick.by : "A clanmate"} invited you to a Catacombs party. Open the Hollow Gate on the world map to accept.`, { kind: "info" });
    })).catch(() => {});
}

/** Test seam: the in-flight guard is module state and must be resettable. */
export function resetTowerPartyInviteToastState(): void {
    validating.clear();
    latestInvites.clear();
    nextBatchAt.clear();
}
