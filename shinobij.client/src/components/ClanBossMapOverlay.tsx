/* eslint-disable react-hooks/set-state-in-effect -- clear stale server-backed map state when access closes. */
import { useEffect, useState } from "react";
import { fetchClanBoss, type ClanBossView } from "../lib/clan-boss-api";
import { ACTIVITY_SECTION_EVENT } from "../lib/activity-spine-navigation";
import { serverNow } from "../lib/server-clock";
import { visiblePoll } from "../lib/poll";
import { sameJsonValue } from "../lib/pvp-session-runtime";
import type { Screen } from "../types/core";
import type { WorldSectorClanBossMarker } from "./SectorClanBossStandee";

/** Opens the Clan Hall on its Boss tab, where the clan-only party lobby lives. */
export function openClanBossLobby(navigate: (screen: Screen) => void): void {
    try { sessionStorage.setItem("clan.initialView", "boss"); } catch { /* the hall opens on its default tab */ }
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(ACTIVITY_SECTION_EVENT, { detail: { key: "clan.initialView", section: "boss" } }));
    navigate("clan");
}

/**
 * The week's Clan Boss on the World Map. It holds the operation sector the
 * Clan Hall names, and shows only to a player in a clan whose clan has not
 * killed it yet this week. The boss and its sector change once a week, so a
 * slow poll is plenty.
 */
export function useClanBossMap(enabled: boolean, playerName: string, navigate: (screen: Screen) => void) {
    const [view, setView] = useState<ClanBossView | null>(null);
    useEffect(() => {
        if (!enabled || !playerName) {
            setView(null);
            return;
        }
        let alive = true;
        const load = () => {
            return fetchClanBoss(playerName)
                .then(data => { if (alive) setView(prev => sameJsonValue(prev, data) ? prev : data); })
                .catch(() => { /* Best effort: no figure if unavailable. */ });
        };
        const stop = visiblePoll(load, 60_000, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, [enabled, playerName]);

    useEffect(() => {
        if (!view?.active || !view.endsAt) return;
        const timer = window.setTimeout(() => setView(prev => prev === view ? null : prev), Math.max(0, view.endsAt - serverNow()));
        return () => window.clearTimeout(timer);
    }, [view]);
    const live = enabled && view?.active && (!view.endsAt || view.endsAt > serverNow()) && view.inClan && view.boss && view.myClan && !view.myClan.killed ? view : null;
    const sector = live?.boss?.sectorId ?? null;
    /** The Clan Boss standing in `selectedSector`, clickable to open the lobby, or null. */
    const standeeIn = (selectedSector: number | null): WorldSectorClanBossMarker | null => live?.boss && live.myClan && sector === selectedSector
        ? { bossId: live.boss.id, name: live.boss.name, clanName: live.myClan.clanName, onOpen: () => openClanBossLobby(navigate) }
        : null;
    return { sector, name: live?.boss?.name, standeeIn };
}
