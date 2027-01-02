import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../types/character";
import type { DuelChallenge } from "../types/duel-challenge";
import { challengeTargetsPlayer } from "./sector-attack-entry";
import { observeServerDeadline, serverNow } from "./server-clock";

// Matches expiredInvitation on the server. A receipt can outlive the request,
// and an official duel is checked against the active event when answered.
function deadline(c: DuelChallenge): number {
    if (c.accepted || c.declined || c.battleId || c.kageChallengeId
        || ("villageWarObjective" in c && c.villageWarObjective)) return Infinity;
    return Number.isFinite(c.createdAt) ? c.createdAt + 180_000 : 0;
}

export function openDuelChallenges(rows: DuelChallenge[], now = serverNow()): DuelChallenge[] {
    const open = rows.filter(row => deadline(row) > now);
    return open.length === rows.length ? rows : open;
}

function readable(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

/** Each successful heartbeat supplies the whole incoming list. The Arena also
 * keeps a local outgoing preview in this state until the reply replaces it. */
export function reconcileDuelInbox(
    current: DuelChallenge[], snapshot: DuelChallenge[] | undefined, player: string, dismissed: ReadonlySet<string>,
    normalize: (character: Character) => Character, now = serverNow(),
): DuelChallenge[] {
    if (!Array.isArray(snapshot)) return current;
    const incoming = new Map<string, DuelChallenge>();
    for (const row of snapshot) {
        if (!readable(row?.id) || !readable(row.toName) || !readable(row.fromName)
            || [row.accepted, row.declined, row.sectorAttack].some(flag => flag != null && typeof flag !== "boolean")
            || (row.accepted && row.declined) || (row.battleId != null && !readable(row.battleId))
            || !challengeTargetsPlayer(row, player) || dismissed.has(row.id) || deadline(row) <= now) continue;
        // Battle routing and reply delivery use the receipt even when a legacy
        // notice has no roster. A new invitation needs a readable challenger.
        const receipt = row.accepted || row.declined || row.battleId || row.sectorContest;
        if (typeof row.challenger !== "object" || !row.challenger || Array.isArray(row.challenger) || !readable(row.challenger.name)) {
            if (receipt) incoming.set(row.id, row);
            continue;
        }
        try {
            incoming.set(row.id, { ...row, challenger: normalize(row.challenger) });
        } catch {
            if (receipt) incoming.set(row.id, row);
        }
    }
    const retained = current.filter(row => !incoming.has(row.id) && !dismissed.has(row.id)
        && deadline(row) > now && (row.fromName.toLowerCase() === player.toLowerCase()
            || row.accepted || row.declined || row.battleId || row.sectorContest));
    if (!incoming.size && retained.length === current.length) return current;
    return [...retained, ...incoming.values()];
}

export function useDuelInbox() {
    const [duelChallenges, setDuelChallenges] = useState<DuelChallenge[]>([]);
    const dismissedChallengeIdsRef = useRef(new Set<string>());
    const [incomingAttackBanner, setIncomingAttackBanner] = useState("");
    const bannerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const nextDeadline = duelChallenges.reduce((earliest, row) => Math.min(earliest, deadline(row)), Infinity);
    useEffect(() => observeServerDeadline(nextDeadline, ready => {
        if (ready) setDuelChallenges(current => openDuelChallenges(current));
    }), [nextDeadline]);
    useEffect(() => () => clearTimeout(bannerTimer.current), []);

    const dismissChallengeLocally = useCallback((id: string) => {
        if (!id) return;
        dismissedChallengeIdsRef.current.add(id);
        setDuelChallenges(prev => prev.filter(c => c.id !== id));
    }, []);

    function showIncomingAttack(name: string) {
        if (!readable(name)) return;
        clearTimeout(bannerTimer.current);
        setIncomingAttackBanner(`${name} is attacking you!`);
        bannerTimer.current = setTimeout(() => setIncomingAttackBanner(""), 4000);
    }

    function resetDuelInbox() {
        clearTimeout(bannerTimer.current);
        setIncomingAttackBanner("");
        dismissedChallengeIdsRef.current.clear();
        setDuelChallenges([]);
    }

    return { duelChallenges, setDuelChallenges, dismissedChallengeIdsRef, dismissChallengeLocally,
        incomingAttackBanner, showIncomingAttack, resetDuelInbox };
}
