import { displayPlayerName } from "../../../shared/player-name";
import { useEffect, useState } from "react";
import { GameIcon, type GameIconName } from "../components/icons/GameIcon";
import { InkLettering } from "../components/InkLettering";

const SS_ICON = { verticalAlign: "-0.12em", marginRight: "0.3rem" } as const;

type PublicTournament = {
    id?: string;
    name?: string;
    createdBy?: string;
    startsAt?: number;
    endsAt?: number;
    participants?: string[];
    advancedPlayers?: string[];
    winnerName?: string;
    endedAt?: number;
} | null;

type PublicLeaderboardBoardId =
    | "ranked"
    | "ranked2v2"
    | "petRanked"
    | "level"
    | "xp"
    | "kills"
    | "pets"
    | "endless"
    | "villageWars"
    | "professions"
    | "battleTower"
    | "hollowGate"
    | "spire"
    | "clans";
type PublicLeaderboardTab = PublicLeaderboardBoardId | "tournament";
type PublicLeaderboardRow = {
    rank: number;
    name: string;
    value: number;
    label: string;
    level?: number;
    village?: string;
    specialty?: string;
    clan?: string;
    online?: boolean;
    lastSeenAt?: number;
    members?: number;
    onlineMembers?: number;
};
type PublicLeaderboardBoard = {
    id: PublicLeaderboardBoardId;
    label: string;
    valueLabel: string;
    suffix: string;
    rows: PublicLeaderboardRow[];
};

export function PublicLeaderboard({ onBack }: { onBack: () => void }) {
    const [tab, setTab] = useState<PublicLeaderboardTab>("ranked");
    const [boards, setBoards] = useState<Partial<Record<PublicLeaderboardBoardId, PublicLeaderboardBoard>>>({});
    const [tournament, setTournament] = useState<PublicTournament>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    // Bumped by Retry to run the same load again.
    const [loadAttempt, setLoadAttempt] = useState(0);
    // The weekly Deepest Floor board, read each time its tab opens (and on
    // Retry), so a week rollover shows the new affix. A failed read leaves only
    // the all-time board.
    const [gateWeek, setGateWeek] = useState<{ affix?: { name: string; blurb: string }; leaderboard?: { rank: number; name: string; floor: number; village?: string }[] } | null>(null);
    useEffect(() => {
        if (tab !== "hollowGate") return;
        let cancelled = false;
        fetch("/api/hollow-gate/depth-board?top=10")
            .then(r => r.ok ? r.json() : null)
            .then(data => { if (!cancelled) setGateWeek(data); })
            .catch(() => undefined);
        return () => { cancelled = true; };
    }, [tab, loadAttempt]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(false);
            try {
                const [leaderboardRes, gameStateRes] = await Promise.all([
                    fetch("/api/player/leaderboards?limit=25"),
                    fetch("/api/game-state").catch(() => null),
                ]);
                if (!leaderboardRes.ok) throw new Error(`Leaderboard HTTP ${leaderboardRes.status}`);
                const leaderboardData = await leaderboardRes.json() as { boards?: PublicLeaderboardBoard[] };
                if (!cancelled) {
                    const nextBoards: Partial<Record<PublicLeaderboardBoardId, PublicLeaderboardBoard>> = {};
                    for (const board of Array.isArray(leaderboardData.boards) ? leaderboardData.boards : []) {
                        nextBoards[board.id] = board;
                    }
                    setBoards(nextBoards);
                }

                if (gameStateRes && gameStateRes.ok) {
                    const gs = await gameStateRes.json() as { arenaTournament?: PublicTournament };
                    if (!cancelled) setTournament(gs.arenaTournament ?? null);
                }
            } catch {
                if (!cancelled) setError(true);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [loadAttempt]);

    const tabs: { id: PublicLeaderboardTab; label: string; icon: GameIconName }[] = [
        { id: "ranked",      label: "Ranked",       icon: "medal" },
        { id: "ranked2v2",   label: "Ranked 2v2",   icon: "medal" },
        { id: "petRanked",   label: "Pet Colosseum",   icon: "paw" },
        { id: "level",       label: "Level",        icon: "chakra" },
        { id: "kills",       label: "Kill streaks", icon: "sword" },
        { id: "xp",          label: "Most points",  icon: "bolt" },
        { id: "clans",       label: "Top clans",    icon: "sigil" },
        { id: "pets",        label: "Pet wins",     icon: "paw" },
        { id: "endless",     label: "Endless",      icon: "chakra" },
        { id: "villageWars", label: "Village Wars", icon: "sword" },
        { id: "professions", label: "Professions",  icon: "dumbbell" },
        { id: "battleTower", label: "Battle Tower", icon: "medal" },
        { id: "spire",       label: "Spire",        icon: "medal" },
        { id: "hollowGate",  label: "Hollow Gate",  icon: "shard" },
        { id: "tournament",  label: "Tournament",   icon: "medal" },
    ];

    function getLabel(t: PublicLeaderboardTab): string {
        if (t !== "tournament" && boards[t]?.label) return boards[t]!.label;
        switch (t) {
            case "ranked": return "Ranked Battle Rating (Elo)";
            case "ranked2v2": return "Ranked 2v2 Rating (Elo)";
            case "petRanked": return "Pet Colosseum Rating (Elo)";
            case "level": return "Highest Level";
            case "kills": return "Total PvP Kills";
            case "xp": return "Total Stat Points Earned";
            case "pets": return "Pet Colosseum Wins";
            case "endless": return "Endless Tower - Waves Survived";
            case "villageWars": return "Village War Raids Completed";
            case "clans": return "Clan Power (Ranked Wins + PvP Kills)";
            case "tournament": return "Last Tournament";
            case "professions": return "Top Profession XP (all professions)";
            case "battleTower": return "Battle Tower Best Floor";
            case "hollowGate": return "Hollow Gate Deepest Floor";
            case "spire": return "Endless Spire Highest Floor";
        }
    }

    const activeBoard = tab === "tournament" ? null : boards[tab];
    const activeRows = activeBoard?.rows ?? [];

    return (
        <div className="card start-leaderboard">
            <div className="start-back-row">
                <button className="start-back-button" onClick={onBack}>Back</button>
            </div>

            <div className="start-leaderboard-header">
                <div style={{ flex: 1 }}>
                    <h2><GameIcon name="medal" style={SS_ICON} /><InkLettering text="Hall of Legends" /></h2>
                    <p className="start-leaderboard-subtitle">Eternal records of the world's greatest shinobi.</p>
                </div>
            </div>

            <div className="start-leaderboard-tabs">
                {tabs.map(t => (
                    <button
                        key={t.id}
                        className={`start-leaderboard-tab ${tab === t.id ? "is-active" : ""}`}
                        onClick={() => setTab(t.id)}
                    >
                        <GameIcon name={t.icon} /> {t.label}
                    </button>
                ))}
            </div>

            <div className="start-leaderboard-board">
                <p className="start-leaderboard-board-label">{getLabel(tab)}</p>

                {loading && <p className="start-leaderboard-empty">Summoning legends...</p>}
                {!loading && error && (
                    <div className="start-leaderboard-empty" role="status">
                        <p style={{ margin: "0 0 12px" }}>The Hall of Legends could not be loaded right now. Check your connection and try again.</p>
                        <button type="button" className="start-back-button" style={{ fontStyle: "normal" }} onClick={() => setLoadAttempt((n) => n + 1)}>Retry</button>
                    </div>
                )}

                {tab === "hollowGate" && gateWeek && <>
                    <p className="start-leaderboard-empty">This week{gateWeek.affix ? ` · ${gateWeek.affix.name}: ${gateWeek.affix.blurb}` : ""}</p>
                    {(gateWeek.leaderboard ?? []).map(row => (
                        <div key={`week:${row.name}`} className="start-leaderboard-row">
                            <span className="start-leaderboard-rank">#{row.rank}</span>
                            <span className="start-leaderboard-name">{displayPlayerName(row.name)}{row.village ? <span className="start-leaderboard-village"> - {row.village}</span> : null}</span>
                            <span className="start-leaderboard-value">Floor {row.floor}</span>
                        </div>
                    ))}
                    {!gateWeek.leaderboard?.length && <p className="start-leaderboard-empty">No floors recorded this week yet.</p>}
                    <p className="start-leaderboard-board-label">All time</p>
                </>}
                {!loading && !error && tab !== "tournament" && (
                    activeRows.length === 0
                        ? <p className="start-leaderboard-empty">No shinobi have recorded glory yet.</p>
                        : activeRows.map((row, i) => {
                            const rankCls = i === 0 ? "top-1" : i === 1 ? "top-2" : i === 2 ? "top-3" : "";
                            const medal = `#${row.rank || i + 1}`;
                            const detail = row.members
                                ? `${row.members} member${row.members !== 1 ? "s" : ""}${row.onlineMembers ? `, ${row.onlineMembers} online` : ""}`
                                : row.clan || row.village || "";
                            return (
                                <div key={`${tab}:${row.name}`} className={`start-leaderboard-row ${rankCls}`}>
                                    <span className="start-leaderboard-rank">{medal}</span>
                                    <span className="start-leaderboard-name">
                                        {displayPlayerName(row.name)}
                                        {detail ? <span className="start-leaderboard-village"> - {detail}</span> : null}
                                    </span>
                                    <span className="start-leaderboard-value">{row.label || row.value.toLocaleString()}</span>
                                </div>
                            );
                        })
                )}

                {!loading && !error && tab === "tournament" && (
                    !tournament
                        ? <p className="start-leaderboard-empty">No tournament has been held yet.</p>
                        : (
                            <div className="start-tournament-card">
                                <h3>{tournament.name ?? "Arena Tournament"}</h3>
                                {tournament.createdBy && <p><strong>Hosted by:</strong> {tournament.createdBy}</p>}
                                <p>
                                    <strong>Participants ({tournament.participants?.length ?? 0}):</strong>{" "}
                                    {(tournament.participants ?? []).join(", ") || "-"}
                                </p>
                                {tournament.advancedPlayers && tournament.advancedPlayers.length > 0 && (
                                    <p><strong>Advanced Players:</strong> {tournament.advancedPlayers.join(", ")}</p>
                                )}
                                {tournament.winnerName ? <p><strong>Champion:</strong> {tournament.winnerName}</p> : null}
                                {tournament.endsAt && (
                                    <p className="start-tournament-ended">
                                        Ended {new Date(tournament.endsAt).toLocaleDateString()}
                                    </p>
                                )}
                            </div>
                        )
                )}
            </div>
        </div>
    );
}
