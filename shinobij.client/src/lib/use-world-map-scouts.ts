/* eslint-disable react-hooks/set-state-in-effect, react-hooks/purity */
import { useEffect, useMemo, useState } from "react";
import type { PlayerRecord } from "../types/character";
import { villageOutskirtsSectorNumber } from "../data/sectors";
import { cwPollWars, onClanWarList, type CwWar } from "./clan-war-read-api";
import { fetchClanData } from "./clan-api";
import { scoutIntelTier } from "./clan-upgrades";
import { clanRecordBuildingLevel } from "../../../shared/beast-seal";

type ScoutInfo = { clan: string; tier: 0 | 1 | 2 | 3; enemyClans: string[] };
const inactive: ScoutInfo = { clan: '', tier: 0, enemyClans: [] };

/** The map can stay open across a declaration or ceasefire. Use the full lists
 * already read by the game and shrine, including successful empty responses. */
export function watchWorldMapScouts(clan: string, notify: (info: ScoutInfo) => void) {
    let cancelled = false;
    let latest: CwWar[] = [];
    let record: Awaited<ReturnType<typeof fetchClanData>>;
    const mine = clan.toLowerCase();
    const publish = () => {
        if (!record) return;
        // A beast seal can expire while the atlas stays open.
        const tier = scoutIntelTier(clanRecordBuildingLevel(record, "scoutNetwork", Date.now()));
        if (!tier) return notify(inactive);
        const enemyClans = latest
            .filter(w => !w.endedAt && Array.isArray(w.clans) && w.clans.some(c => c.toLowerCase() === mine))
            .map(w => w.clans.find(c => c.toLowerCase() !== mine) ?? "")
            .filter(Boolean);
        notify({ clan, tier, enemyClans });
    };
    const stop = onClanWarList(wars => {
        if (latest === wars) return;
        latest = wars;
        publish();
    });
    void cwPollWars();
    void fetchClanData(clan).then(result => {
        if (cancelled) return;
        record = result;
        publish();
    });
    return () => { cancelled = true; stop(); };
}

export function useWorldMapScouts(clanName: string | undefined, playerRoster: PlayerRecord[]) {
    const [snapshot, setSnapshot] = useState(inactive);
    useEffect(() => {
        setSnapshot(inactive);
        if (clanName) return watchWorldMapScouts(clanName, setSnapshot);
    }, [clanName]);
    const scoutInfo = snapshot.clan === clanName ? snapshot : inactive;
    const scoutedSectors = useMemo(() => {
        const map = new Map<number, PlayerRecord[]>();
        if (scoutInfo.tier < 1 || scoutInfo.enemyClans.length === 0) return map;
        const enemySet = new Set(scoutInfo.enemyClans.map((c) => c.toLowerCase()));
        const now = Date.now();
        for (const p of playerRoster) {
            const pClan = (p.clan ?? "").toLowerCase();
            if (!pClan || !enemySet.has(pClan)) continue;
            const sector = p.currentSector;
            if (typeof sector !== "number" || sector <= 0) continue;
            // Hide enemies sitting safe at their own village (home outskirts sector).
            if (sector === villageOutskirtsSectorNumber(p.village)) continue;
            // Only show recently-seen players (drop stale presence).
            if (p.lastSeenAt && now - p.lastSeenAt > 90_000) continue;
            const arr = map.get(sector) ?? [];
            arr.push(p);
            map.set(sector, arr);
        }
        return map;
    }, [playerRoster, scoutInfo]);
    return { scoutInfo, scoutedSectors };
}

export function scoutDotTitle(players: PlayerRecord[], tier: 1 | 2 | 3): string {
    if (tier >= 3) return "Enemy clan: " + players.map((p) => `${p.name} (Lv ${p.level})`).join(", ");
    if (tier === 2) return `Enemy clan here · ${players.length} · level${players.length > 1 ? "s" : ""} ${players.map((p) => p.level).join(", ")}`;
    return `Enemy clan spotted · ${players.length} member${players.length > 1 ? "s" : ""}`;
}
