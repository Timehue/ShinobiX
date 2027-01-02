import { displayPlayerName } from "../../../shared/player-name";
import { tournamentPhase, type TournamentSchedule } from "../../../shared/tournaments";
import { useEffect, useState } from "react";
import { observeServerDeadline, serverNow } from "../lib/server-clock";
import { readPublicBoards, readPublicGateWeek, readPublicTournament, type PublicLeaderboardTab } from "../lib/public-leaderboard";
import { GameIcon, type GameIconName } from "../components/icons/GameIcon";
import { InkLettering } from "../components/InkLettering";

const SS_ICON = { verticalAlign: "-0.12em", marginRight: "0.3rem" } as const;

// The boards, Gate week and tournament fail independently. Keep the all-time
// rankings mounted while the other two reload on demand.
function usePublicRead<T>(url: string, parse: (reply: unknown) => T) {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<{ data?: T; failed: boolean }>({ failed: false });
    useEffect(() => {
        let active = true;
        const request = new AbortController();
        const timer = window.setTimeout(() => request.abort(), 15_000);
        void fetch(url, { signal: request.signal })
            .then(response => {
                if (!response.ok) throw new Error("Request failed.");
                return response.json();
            })
            .then(parse)
            .then(data => { if (active) setResult({ data, failed: false }); })
            .catch(() => { if (active) setResult({ failed: true }); })
            .finally(() => window.clearTimeout(timer));
        return () => {
            active = false;
            window.clearTimeout(timer);
            request.abort();
        };
    }, [url, parse, attempt]);
    function retry() {
        setResult({ failed: false });
        setAttempt(value => value + 1);
    }
    return { ...result, retry };
}

function LoadError({ title, retry }: { title: string; retry: () => void }) {
    return (
        <div className="start-leaderboard-empty" role="status">
            <p>Could not load {title}. Check your connection and try again.</p>
            <button type="button" className="start-back-button" onClick={retry}>Retry</button>
        </div>
    );
}

function TournamentPanel() {
    const { data, failed, retry } = usePublicRead("/api/game-state", readPublicTournament);
    if (failed) return <LoadError title="the tournament schedule" retry={retry} />;
    if (!data) return <p className="start-leaderboard-empty">Loading tournament…</p>;
    const { schedule, tournament } = data;
    if (schedule) return <TournamentNotice schedule={schedule} />;
    if (!tournament) return <p className="start-leaderboard-empty">No tournament has been held yet.</p>;
    return (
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
                    {tournament.endedAt ? "Ended" : "Scheduled end"} {new Date(tournament.endedAt || tournament.endsAt).toLocaleString()}
                </p>
            )}
        </div>
    );
}

function WeeklyGatePanel() {
    const { data: gateWeek, failed, retry } = usePublicRead("/api/hollow-gate/depth-board?top=10", readPublicGateWeek);
    if (failed) return <LoadError title="this week's Hollow Gate standings" retry={retry} />;
    if (!gateWeek) return <p className="start-leaderboard-empty">Loading this week’s standings…</p>;
    return (
        <>
            <p className="start-leaderboard-empty">This week{gateWeek.affix ? ` · ${gateWeek.affix.name}: ${gateWeek.affix.blurb}` : ""}</p>
            {gateWeek.leaderboard.map(row => (
                <div key={`week:${row.name}`} className="start-leaderboard-row">
                    <span className="start-leaderboard-rank">#{row.rank}</span>
                    <span className="start-leaderboard-name">{displayPlayerName(row.name)}{row.village ? <span className="start-leaderboard-village"> - {row.village}</span> : null}</span>
                    <span className="start-leaderboard-value">Floor {row.floor}</span>
                </div>
            ))}
            {!gateWeek.leaderboard.length && <p className="start-leaderboard-empty">No floors recorded this week yet.</p>}
        </>
    );
}

function TournamentNotice({ schedule }: { schedule: TournamentSchedule }) {
    const [now, setNow] = useState(serverNow);
    const phase = tournamentPhase(schedule, now);
    const deadline = phase === "signup" ? schedule.signupEndsAt : phase === "live" ? schedule.endsAt : null;
    useEffect(() => {
        if (deadline === null) return;
        return observeServerDeadline(deadline, () => setNow(serverNow()));
    }, [deadline]);
    return (
        <div className="start-tournament-card">
            <h3>{phase === "signup" ? "Tournament signup open" : phase === "live" ? "Tournament live"
                : phase === "cancelled" ? "Tournament cancelled" : "Tournament complete"}</h3>
            {deadline !== null && <p>{phase === "signup" ? "Signup closes" : "Scheduled end"} {new Date(deadline).toLocaleString()}</p>}
            <p>Sign in and open Tournaments in the Arena District to see the bracket.</p>
        </div>
    );
}

export function PublicLeaderboard({ onBack }: { onBack: () => void }) {
    const [tab, setTab] = useState<PublicLeaderboardTab>("ranked");
    const { data: boards, failed, retry } = usePublicRead("/api/player/leaderboards?limit=25", readPublicBoards);

    const tabs: { id: PublicLeaderboardTab; label: string; icon: GameIconName }[] = [
        { id: "ranked",      label: "Ranked",       icon: "medal" },
        { id: "ranked2v2",   label: "Ranked 2v2",   icon: "medal" },
        { id: "petRanked",   label: "Pet Colosseum",   icon: "paw" },
        { id: "level",       label: "Level",        icon: "chakra" },
        { id: "kills",       label: "PvP kills", icon: "sword" },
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
        const label = t !== "tournament" && boards?.get(t)?.label;
        if (label) return label;
        switch (t) {
            case "ranked": return "Ranked Battle Rating (Elo)";
            case "ranked2v2": return "Ranked 2v2 Rating (Elo)";
            case "petRanked": return "Pet Colosseum Rating (Elo)";
            case "level": return "Highest Level";
            case "kills": return "Total PvP Kills";
            case "xp": return "Total Stat Points Earned";
            case "pets": return "Rewarded Pet Battle Wins";
            case "endless": return "Endless Tower · Lifetime Waves Cleared";
            case "villageWars": return "Village War Raids Completed";
            case "clans": return "Clan Power (Ranked Wins + PvP Kills)";
            case "tournament": return "Arena Tournament";
            case "professions": return "Top Profession XP (all professions)";
            case "battleTower": return "Battle Tower Best Floor";
            case "hollowGate": return "Hollow Gate Deepest Floor";
            case "spire": return "Endless Spire Highest Floor";
        }
    }

    const activeBoard = tab === "tournament" ? null : boards?.get(tab);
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
                            aria-pressed={tab === t.id}
                        onClick={() => setTab(t.id)}
                    >
                        <GameIcon name={t.icon} /> {t.label}
                    </button>
                ))}
            </div>

            <div className="start-leaderboard-board">
                <p className="start-leaderboard-board-label">{getLabel(tab)}</p>

                {tab === "hollowGate" && <>
                    <WeeklyGatePanel />
                    <p className="start-leaderboard-board-label">All time</p>
                </>}
                {tab === "tournament" ? <TournamentPanel /> :
                    failed || (boards && !activeBoard) ? <LoadError title="these rankings" retry={retry} /> :
                    !boards ? <p className="start-leaderboard-empty">Summoning legends...</p> :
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
                }
            </div>
        </div>
    );
}
