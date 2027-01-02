import { displayPlayerName } from "../../../shared/player-name";
import { TOURNAMENT_LABELS, tournamentEntryReady, type Tournament, type TournamentEntry } from "../../../shared/tournaments";
import { prepareArenaDistrictReturn } from "../lib/arena-navigation";
import { playerSlug } from "../lib/utils";
import { PROFESSION_MAX_RANK } from "../constants/profession";
import { professionThresholds } from "../lib/profession-bonuses";
import "../styles/index/40-village-social-panels.css";
// Relative-time display reads Date.now() in render by design; verbatim-moved from App.tsx (rule disabled file-wide there).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { weeklyBossExpiry, weeklyBossStandings, validWeeklyBossStatus } from "../lib/weekly-boss-reward-presentation";
import { observeServerDeadline, serverNow } from "../lib/server-clock";
import { hallPlayers, hallTop, seasonChampion, readRankedSeason, readWarfrontStandings, validAnnouncements, validEras, validHallEntries, type PetLadderRow, type SeasonArchiveRow, type SeasonInfo } from "../lib/hall-rankings";
import { requestFullRoster } from "../lib/roster-delta";
// Compact local chrome glyphs shared with the rest of the game.
import {
    type Character,
    type LbTab,
    type PlayerRecord,
    type Profession,
    type Screen
} from "../App";
import { loadArenaTournament, loadWarStandings, villageWarRecords, type WarStandingRecord } from "../lib/world-state";
import { WORLD_STATE_API } from "../constants/game";
import { fetchGauntletLeaderboard, type GauntletLbRow } from "../lib/pet-gauntlet-api";
import { RankBadge } from "../components/RankBadge";
import { CentralDestinationHeader } from "../components/CentralDestinationHeader";
import { GameArtIcon } from "../components/GameArtIcon";
import { WorldCrisisNewsEntry } from "../components/WorldCrisisNewsEntry";
import { WorldCrisis80NewsEntry } from "../components/WorldCrisis80NewsEntry";
import { WorldEraChapter } from "../components/WorldEraChapter";
import { fetchEraChapters } from "../lib/era-journeys";
import { ERA_CHAPTERS, eraMilestoneSummary, type EraChapterProgress } from "../../../shared/era-chapters";
import { fetchHallOfLegends, fetchAnnouncements, fetchEras, useLegacyAvailability, useLegacyMutationAvailability, type HallEntryView, type AnnouncementView, type EraView } from "../lib/legacy";

type WeeklyBossLb = {
    weekKey: string;
    bossName?: string;
    damageByPlayer?: Record<string, number>;
    startedAt?: number;
    expiresAt?: number;
    rewardsDistributed?: boolean;
    /** The server's live per-contributor ryo caps (api/weekly-boss.ts publicWeeklyBossState). */
    rewardCaps?: { playerRyo: number; mvpRyo: number };
};

const LEGACY_HALL_TABS = new Set<LbTab>(["legends", "eras"]);

function HallCountdown({ endsAt, boss = false }: { endsAt: number; boss?: boolean }) {
    const [now, setNow] = useState(serverNow);
    useEffect(() => {
        let timer: number | undefined;
        const update = () => {
            window.clearTimeout(timer);
            const next = serverNow();
            setNow(next);
            const ms = endsAt - next;
            if (ms > 0) timer = window.setTimeout(update, ms % 60_000 || 60_000);
        };
        const stop = observeServerDeadline(endsAt, update);
        document.addEventListener("visibilitychange", update);
        return () => {
            stop();
            window.clearTimeout(timer);
            document.removeEventListener("visibilitychange", update);
        };
    }, [endsAt]);
    const ms = endsAt - now;
    if (ms <= 0) return boss ? "Despawned" : "Season closed";
    const minutes = Math.ceil(ms / 60_000);
    const hours = Math.floor(minutes / 60);
    const duration = !boss && hours >= 24
        ? `${Math.floor(hours / 24)}d ${hours % 24}h`
        : `${hours}h ${minutes % 60}m`;
    return boss ? `${duration} to despawn` : `ends in ${duration}`;
}

function HolPlace({ rank }: { rank: number }) {
    return (
        <span className="hol-rank-num">
            {rank <= 3 && <GameArtIcon kind="crown" size={18} />}
            #{rank}
        </span>
    );
}

// One leaderboard row. Declared at module scope (it used to be a function
// inside HallOfLegends) so its component identity is stable: a fresh inner
// component type made React unmount and remount every row on every render.
// `me` is the viewer's display name, which the inner version closed over.
function HolRow({ me, rank, name, value, suffix = "", village, tier = false, detail }: { detail?: string; me: string; rank: number; name: string; value: number | string; suffix?: string; village?: string; tier?: boolean }) {
    const isMe = name === me;
    const badge = tier && typeof value === "number" ? <RankBadge rating={value} size="xs" /> : null;
    return (
        <div className={`hol-row ${isMe ? "hol-row-me" : ""}`}>
            <HolPlace rank={rank} />
            <span className="hol-name">{name}{detail && ` · ${detail}`}</span>
            {(village || badge) && <span className="hol-village">{village}{badge}</span>}
            <span className="hol-value">{typeof value === "number" ? value.toLocaleString() : value}{suffix}</span>
        </div>
    );
}

// Fetch the authenticated bracket only on this tab. The public schedule
// deliberately contains no player identities or custom tournament text.
function TournamentRecord({ player, navigate }: { player: string; navigate: (screen: Screen) => void }) {
    const [event, setEvent] = useState<Tournament | null>();
    const [failed, setFailed] = useState(false);
    const [request, setRequest] = useState(0);
    const previous = loadArenaTournament();
    useEffect(() => {
        let active = true;
        void import("../features/tournaments/client").then(({ tournamentRequest }) => tournamentRequest()).then(data => {
            if (data.playerId && data.playerId !== playerSlug(player)) throw new Error("Tournament viewer changed.");
            if (active) setEvent(data.event);
        }).catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [request, player]);
    const entries = event?.entries.filter(entry => tournamentEntryReady(entry, event.mode)) ?? [];
    const champion = entries.find(entry => entry.id === event?.champion);
    const label = (entry: TournamentEntry) => entry.members.map(member => displayPlayerName(member.name)).join(" + ");
    return <>
        {failed ? <p role="alert">Could not load the tournament board.{" "}
            <button onClick={() => { setFailed(false); setRequest(n => n + 1); }}>Retry</button></p>
            : event === undefined ? <p className="hol-empty" role="status">Loading tournament…</p>
            : !event && !previous && <p className="hol-empty">No tournament is on record yet.</p>}
        {event && <section className="hol-tournament-card" aria-label="Tournament record">
            <p className="hol-board-label">{TOURNAMENT_LABELS[event.mode]}</p>
            <h3>{event.name}</h3>
            <p>{event.status === "signup" ? `Signup closes ${new Date(event.signupEndsAt).toLocaleString()}`
                : event.status === "live" ? `Round ${event.round} of ${event.rounds} · Ends ${new Date(event.endsAt).toLocaleString()}`
                    : event.status === "cancelled" ? "Tournament cancelled" : "Tournament complete"}</p>
            {champion ? <p><strong>{event.mode === "2v2" ? "Champions" : "Champion"} · {label(champion)}</strong></p>
                : event.status === "complete" && <p>No champion was crowned.</p>}
            <p><strong>Confirmed {event.mode === "2v2" ? "pairs" : "players"} ({entries.length})</strong> {entries.map(label).join(", ")}</p>
            <button onClick={() => { prepareArenaDistrictReturn(player, "tournaments"); navigate("arenaDistrict"); }}>View bracket</button>
        </section>}
        {previous && previous.id !== event?.id && <section className="hol-tournament-card" aria-label="Hosted tournament">
            <p className="hol-board-label">Hosted tournament</p>
            <h3>{previous.name}</h3>
            <p>Hosted by {displayPlayerName(previous.createdBy)}</p>
            <p><strong>Participants ({previous.participants?.length ?? 0})</strong> {(previous.participants ?? []).map(displayPlayerName).join(", ")}</p>
            {previous.advancedPlayers?.length > 0 && <p><strong>Advanced</strong> {previous.advancedPlayers.map(displayPlayerName).join(", ")}</p>}
            {previous.winnerName && <p><strong>Champion · {displayPlayerName(previous.winnerName)}</strong></p>}
            <p className="hol-tournament-ended">{previous.endedAt ? `Ended ${new Date(previous.endedAt).toLocaleDateString()}`
                : previous.endsAt > serverNow() ? `Ends ${new Date(previous.endsAt).toLocaleDateString()}` : "Tournament window closed"}</p>
        </section>}
    </>;
}

export function HallOfLegends({ character, setScreen, playerRoster, onVersionedCharacter }: { character: Character; setScreen: (s: Screen) => void; playerRoster: PlayerRecord[]; updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>; onVersionedCharacter: (character: Character, version?: number) => boolean }) {
    const legacyAvailable = useLegacyAvailability();
    const canRecordChapter = useLegacyMutationAvailability();
    // Deep-link support: the Daily Briefing's "World news" teaser (and any
    // other surface) can land the player on a specific tab via a one-shot
    // sessionStorage hint — previously a mythic headline opened the Ranked
    // Elo table (depth-audit finding).
    const [selectedTab, setTab] = useState<LbTab>(() => {
        try {
            const hint = window.sessionStorage?.getItem("hall.initialTab");
            if (hint) {
                try { window.sessionStorage.removeItem("hall.initialTab"); } catch { /* The hint is still readable. */ }
                if (hint === "news" || hint === "legends" || hint === "eras") return hint as LbTab;
            }
        } catch { /* private mode */ }
        return "ranked";
    });
    const tab = !legacyAvailable && LEGACY_HALL_TABS.has(selectedTab) ? "ranked" : selectedTab;
    const [professionFilter, setProfessionFilter] = useState<Profession>("healer");
    const [weeklyBoss, setWeeklyBoss] = useState<WeeklyBossLb | null>(null);
    const [weeklyBossLoaded, setWeeklyBossLoaded] = useState(false);
    const [weeklyBossError, setWeeklyBossError] = useState("");
    const [weeklyBossRequest, setWeeklyBossRequest] = useState(0);
    const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
    const [loadRequest, setLoadRequest] = useState(0);
    function clearLoadError(key: string) {
        setLoadErrors(current => {
            if (!current[key]) return current;
            const next = { ...current };
            delete next[key];
            return next;
        });
    }
    function setLoadError(key: string, message: string) {
        setLoadErrors(current => ({ ...current, [key]: message }));
    }
    function selectTab(nextTab: LbTab) {
        if (!legacyAvailable && LEGACY_HALL_TABS.has(nextTab)) return;
        if (nextTab === tab) return;
        if (nextTab === "weeklyBoss") { setWeeklyBossLoaded(false); setWeeklyBossError(""); }
        setTab(nextTab);
    }
    function retryWeeklyBoss() {
        setWeeklyBossLoaded(false); setWeeklyBossError("");
        setWeeklyBossRequest((request) => request + 1);
    }
    // Lists every account, not just those active this week (lib/roster-delta.ts).
    useEffect(requestFullRoster, []);
    useEffect(() => {
        if (tab !== "weeklyBoss") return;
        let alive = true;
        fetch("/api/weekly-boss", { signal: AbortSignal.timeout(15_000) }).then(r => {
            if (!r.ok) throw new Error(`Weekly boss HTTP ${r.status}`);
            return r.json();
        }).then(data => {
            if (!validWeeklyBossStatus(data?.boss)) throw new Error("Incomplete boss status.");
            if (alive) { setWeeklyBoss(data.boss); setWeeklyBossError(""); }
        }).catch(() => {
            if (alive) { setWeeklyBoss(null); setWeeklyBossError("Could not load the weekly boss."); }
        }).finally(() => { if (alive) setWeeklyBossLoaded(true); });
        return () => { alive = false; };
    }, [tab, weeklyBossRequest]);
    // Village W/L war records. Seed from the polled world-state cache for an
    // instant render, then refresh directly on tab open so it's current even if
    // the global poller hasn't run yet.
    const [warStandings, setWarStandings] = useState<WarStandingRecord[]>(() => loadWarStandings());
    useEffect(() => {
        if (tab !== "villageWars") return;
        let alive = true;
        fetch(WORLD_STATE_API, { signal: AbortSignal.timeout(15_000) }).then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
        }).then(data => {
            const rows = villageWarRecords(data?.standings);
            if (!rows) throw new Error("Incomplete village standings.");
            if (alive) {
                setWarStandings(rows);
                clearLoadError("villageWars");
            }
        }).catch(() => { if (alive) setLoadError("villageWars", "Village-war records could not be refreshed."); });
        return () => { alive = false; };
    }, [tab, loadRequest]);
    // Ranked season clock + last season's champions (for the ranked tab header).
    const [season, setSeason] = useState<SeasonInfo | null>(null);
    // Warfront is the offline positional ladder; Colosseum uses Pet Elo above.
    const [petLadders, setPetLadders] = useState<{ tactical: PetLadderRow[] } | null>(null);
    useEffect(() => {
        if (tab !== "ranked") return;
        let alive = true;
        const grab = (mode: string) => fetch(`/api/pet-ladder?mode=${mode}&top=10`, { signal: AbortSignal.timeout(15_000) }).then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
        });
        grab("tactical").then((t) => {
            if (alive) {
                setPetLadders({ tactical: readWarfrontStandings(t) });
                clearLoadError("ranked");
            }
        }).catch(() => { if (alive) setLoadError("ranked", "Global pet ladders could not be loaded."); });
        return () => { alive = false; };
    }, [tab, loadRequest]);
    useEffect(() => {
        if (tab !== "ranked") return;
        let alive = true;
        fetch("/api/ranked-season", { signal: AbortSignal.timeout(15_000) }).then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
        }).then(data => {
            if (alive) {
                setSeason(readRankedSeason(data));
                clearLoadError("season");
            }
        }).catch(() => { if (alive) setLoadError("season", "Ranked season details could not be loaded."); });
        return () => { alive = false; };
    }, [tab, loadRequest]);
    // Weekly Pet Gauntlet board (shared-seed run; server-validated reward token).
    const [gauntletLb, setGauntletLb] = useState<{ weekKey: string; rows: GauntletLbRow[] } | null>(null);
    useEffect(() => {
        if (tab !== "gauntlet") return;
        let alive = true;
        fetchGauntletLeaderboard(25)
            .then(({ weekKey, leaderboard }) => {
                if (alive) {
                    setGauntletLb({ weekKey, rows: leaderboard });
                    clearLoadError("gauntlet");
                }
            })
            .catch(() => { if (alive) setLoadError("gauntlet", "The gauntlet leaderboard could not be loaded."); });
        return () => { alive = false; };
    }, [tab, loadRequest]);
    // Legacy system: permanent server history + the world news feed + eras.
    // null = still loading, so the tabs show a loading line instead of flashing
    // the permanent empty-state copy mid-fetch (polish-audit finding).
    const [hallEntries, setHallEntries] = useState<HallEntryView[] | null>(null);
    const [worldNews, setWorldNews] = useState<AnnouncementView[] | null>(null);
    const [eraViews, setEraViews] = useState<EraView[] | null>(null);
    const [personalChapters, setPersonalChapters] = useState<{ playerName: string; chapters: EraChapterProgress[] } | null>(null);
    const chapterRequest = useRef(0);
    useEffect(() => {
        if (tab !== "eras" || !legacyAvailable) return;
        let alive = true;
        const refresh = () => {
            const request = ++chapterRequest.current;
            void fetchEraChapters(character.name).then(chapters => {
                if (!alive || request !== chapterRequest.current) return;
                setPersonalChapters({ playerName: character.name, chapters });
                clearLoadError("chapters");
            }).catch(() => {
                if (alive && request === chapterRequest.current) setLoadError("chapters", "Your chapter records could not be refreshed.");
            });
            // The timeline and personal record belong to the same refresh.
            // A late response must not rewind an era or resurrect a dismissed error.
            void fetchEras().then(result => {
                if (!alive || request !== chapterRequest.current) return;
                if (!result || !validEras(result.eras)) return setLoadError("eras", "World era records could not be loaded.");
                setEraViews(result.eras);
                clearLoadError("eras");
            });
        };
        refresh();
        const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 30_000);
        return () => { alive = false; window.clearInterval(timer); };
    }, [tab, legacyAvailable, character.name, loadRequest]);
    useEffect(() => {
        if (tab !== "news" && (!legacyAvailable || (tab !== "legends" && tab !== "eras"))) return;
        let alive = true;
        if (tab === "news") void fetchAnnouncements(30).then(result => {
            if (!alive) return;
            if (!result || !validAnnouncements(result.announcements)) return setLoadError("news", "World news could not be loaded.");
            setWorldNews(result.announcements);
            clearLoadError("news");
        });
        else void fetchHallOfLegends().then(result => {
            if (!alive) return;
            // Unlocked ages also list the legends recorded during their reign.
            const key = tab === "eras" ? "eraLegends" : "legends";
            if (!result || !validHallEntries(result.entries)) return setLoadError(key, "Permanent legend records could not be loaded.");
            setHallEntries(result.entries);
            clearLoadError(key);
        });
        return () => { alive = false; };
    }, [legacyAvailable, tab, loadRequest]);
    const all = hallPlayers(character, playerRoster);
    const me = character.accountName || character.name;
    const { top25, staffDamage } = weeklyBossStandings(weeklyBoss?.damageByPlayer ?? {});
    const chapters = personalChapters?.playerName === character.name ? personalChapters.chapters : null;
    const chapterError = loadErrors.chapters || (chapters && eraViews?.some(era =>
        ERA_CHAPTERS.some(def => def.eraId === era.id) && !chapters.some(record => record.eraId === era.id))
        ? "Some chapter records are missing." : "");
    const loadError = loadErrors[tab] || (tab === "ranked" && loadErrors.season)
        || (tab === "eras" && (chapterError || (eraViews?.some(era => era.status === "unlocked") && loadErrors.eraLegends)));

    function sortedTop(field: (c: Character) => number, n = 10) {
        return hallTop(all, field, n);
    }

    // Clan aggregation
    const clanMap = new Map<string, { score: number; members: number }>();
    for (const c of all) {
        if (!c.clan) continue;
        const existing = clanMap.get(c.clan) ?? { score: 0, members: 0 };
        clanMap.set(c.clan, {
            score: existing.score + (c.rankedWins ?? 0) + (c.totalPvpKills ?? 0),
            members: existing.members + 1,
        });
    }
    const topClans = [...clanMap.entries()]
        .sort((a, b) => b[1].score - a[1].score || b[1].members - a[1].members || a[0].localeCompare(b[0]))
        .slice(0, 10);


    // "Legends of this Age": Hall entries forged inside an unlocked era's reign.
    // An era's window runs from when IT began (unlockedAt; the genesis era has
    // none → 0) up to when the NEXT unlocked era took over (or now, for the
    // current age). Only unlocked eras have a reign; the milestone_active era is
    // the age not yet begun.
    function legendsOfEra(era: EraView, allEras: EraView[], entries: HallEntryView[]): HallEntryView[] {
        if (era.status !== "unlocked") return [];
        const start = era.unlockedAt ?? 0;
        const next = [...allEras]
            .filter((e) => e.number > era.number && e.status === "unlocked" && (e.unlockedAt ?? 0) > start)
            .sort((a, b) => (a.unlockedAt ?? 0) - (b.unlockedAt ?? 0))[0];
        const end = next?.unlockedAt ?? Infinity;
        return entries
            .filter((en) => en.status !== "revoked" && en.status !== "hidden" && en.ts >= start && en.ts < end)
            .sort((a, b) => b.ts - a.ts);
    }

    const tabs: { id: LbTab; label: string; icon: ReactNode }[] = [
        { id: "ranked",      label: "Ranked",       icon: <GameArtIcon kind="crown" size={18} /> },
        { id: "kills",       label: "PvP kills",  icon: <GameArtIcon kind="attack" size={18} /> },
        { id: "xp",          label: "Most points",   icon: <GameArtIcon kind="training" size={18} /> },
        { id: "clans",       label: "Top clans",     icon: <GameArtIcon kind="clanHall" size={18} /> },
        { id: "pets",        label: "Pet wins",      icon: <GameArtIcon kind="petTamer" size={18} /> },
        { id: "gauntlet",    label: "Gauntlet",      icon: <GameArtIcon kind="attack" size={18} /> },
        { id: "endless",     label: "Endless",       icon: <GameArtIcon kind="warning" size={18} /> },
        { id: "villageWars", label: "Village Wars",  icon: <GameArtIcon kind="attack" size={18} /> },
        { id: "weeklyBoss",  label: "Weekly Boss",   icon: <GameArtIcon kind="warning" size={18} /> },
        { id: "tournament",  label: "Tournament",    icon: <GameArtIcon kind="crown" size={18} /> },
        { id: "professions", label: "Professions",   icon: <GameArtIcon kind="vanguard" size={18} /> },
        { id: "news",        label: "World news",  icon: <GameArtIcon kind="scroll" size={18} /> },
        ...(legacyAvailable ? [
            { id: "legends" as const, label: "Legends",   icon: <GameArtIcon kind="crown" size={18} /> },
            { id: "eras" as const,    label: "World eras", icon: <GameArtIcon kind="biomeShadow" size={18} /> },
        ] : []),
    ];

    // Profession leaderboard helpers. XP keeps accruing past the Rank 10
    // threshold (rank just clamps at 10), so a maxed Healer who keeps healing
    // shows higher than one who just hit max — leaderboards stay meaningful.
    const professionTabs: { id: Profession; label: string; accent: string; icon: ReactNode }[] = [
        { id: "healer", label: "Healer", accent: "#22d3ee", icon: <GameArtIcon kind="healer" size={18} /> },
        { id: "vanguard", label: "Vanguard", accent: "#f97316", icon: <GameArtIcon kind="vanguard" size={18} /> },
        { id: "petTamer", label: "Pet Tamer", accent: "#84cc16", icon: <GameArtIcon kind="petTamer" size={18} /> },
    ];
    function topByProfession(p: Profession, n = 10) {
        return all
            .filter(c => c.profession === p)
            .sort((a, b) => (b.professionXp ?? 0) - (a.professionXp ?? 0))
            .slice(0, n);
    }
    function rankLabel(c: Character): string {
        const rank = Math.max(1, Math.min(PROFESSION_MAX_RANK, c.professionRank ?? 1));
        const xp = c.professionXp ?? 0;
        const thresholds = c.profession ? professionThresholds(c.profession) : [];
        const maxXp = thresholds[PROFESSION_MAX_RANK] ?? 0;
        if (rank >= PROFESSION_MAX_RANK && xp > maxXp) {
            return `R${PROFESSION_MAX_RANK}+${(xp - maxXp).toLocaleString()}`;
        }
        return `R${rank}`;
    }

    return (
        <div className="card hol-screen">
            <CentralDestinationHeader
                art="/legacy/hall-of-legends-banner.webp"
                backLabel="Central"
                eyebrow="The Thousand Gates · Living Record"
                icon={<GameArtIcon kind="crown" size={28} />}
                onBack={() => setScreen("centralHub")}
                statusLabel="Known contenders"
                statusValue={playerRoster.length}
                subtitle="Rankings, champions and war records for every mode."
                title="Hall of Legends"
                tone="gold"
            />

            <div className="hol-tabs" role="group" aria-label="Hall of Legends boards">
                {tabs.map(t => (
                    <button type="button" key={t.id} className={`hol-tab ${tab === t.id ? "hol-tab-active" : ""}`} aria-pressed={tab === t.id} onClick={() => selectTab(t.id)}>
                        {t.icon} {t.label}
                    </button>
                ))}
            </div>

            <div className="hol-board">
                {loadError && (
                    <div className="summary-box" role="alert" style={{ marginBottom: "0.8rem", borderColor: "var(--danger)" }}>
                        <span>{loadError}</span>{" "}
                        <button onClick={() => {
                            clearLoadError(tab);
                            if (tab === "ranked") clearLoadError("season");
                            if (tab === "eras") { clearLoadError("chapters"); clearLoadError("eraLegends"); }
                            setLoadRequest(request => request + 1);
                        }}>Retry</button>
                    </div>
                )}
                {tab === "ranked" && (
                    <>
                        {season?.current && (
                            <div style={{ padding: "10px 14px", marginBottom: "0.8rem", borderRadius: 10, background: "rgba(120,53,15,0.35)", border: "1px solid rgba(230, 196, 119, 0.5)" }}>
                                <strong style={{ color: "var(--gold)" }}><GameArtIcon kind="crown" size={18} />Ranked Season {season.current.id}</strong>
                                <span style={{ color: "#e7d9b0" }}> · <HallCountdown endsAt={season.current.endsAt} /></span>
                                <p className="hint" style={{ margin: "4px 0 0", fontSize: "0.76rem" }}>The top three players above 1,000 Elo on each ladder earn rewards. Champions receive a Warforged Relic and aura stones. Ratings move halfway toward 1,000 at season end.</p>
                            </div>
                        )}
                        <p className="hol-board-label"><GameArtIcon kind="attack" size={18} />Ranked Battle Rating (Elo)</p>
                        {sortedTop(c => c.rankedRating ?? 1000).map((c, i) => (
                            <HolRow me={me} key={c.name} rank={i+1} name={c.accountName || c.name} value={c.rankedRating ?? 1000} suffix=" Elo" village={c.village} tier />
                        ))}
                        <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="petTamer" size={18} />Pet Colosseum Rating (Elo)</p>
                        {sortedTop(c => c.petRankedRating ?? 1000).map((c, i) => (
                            <HolRow me={me} key={`pet-${c.name}`} rank={i+1} name={c.accountName || c.name} value={c.petRankedRating ?? 1000} suffix=" Elo" village={c.village} tier />
                        ))}
                        <p className="hint" style={{ marginTop: "1rem", marginBottom: "0.2rem", opacity: 0.75 }}><GameArtIcon kind="roleDefender" size={16} /> Warfront is an offline ladder: set a defense and challenge nearby ranks. Standings persist across seasons.</p>
                        <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="roleDefender" size={18} />Beastbound Warfront Ladder: Top 10</p>
                        {petLadders?.tactical.length
                            ? petLadders.tactical.map((e) => <HolRow me={me} key={`plt-${e.rank}`} rank={e.rank} name={e.name} value={`${e.record.wins}W ${e.record.losses}L`} village={e.village} />)
                            : petLadders ? <p className="hol-empty">No squads ranked yet.</p>
                            : !loadErrors.ranked && <p className="hol-empty">Loading Warfront standings…</p>}
                        {season?.lastSeason && (() => {
                            const player = seasonChampion(season.lastSeason.player);
                            const pet = seasonChampion(season.lastSeason.pet);
                            const champs = [
                                player ? { ...player, mode: "PvP" } : null,
                                pet ? { ...pet, mode: "Pet" } : null,
                            ].filter(Boolean) as (SeasonArchiveRow & { mode: string })[];
                            return (
                                <>
                                    <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="crown" size={18} />Season {season.lastSeason.id} Champions</p>
                                    {champs.length === 0
                                        ? <p className="hol-empty">No champions crowned last season.</p>
                                        : champs.map((ch) => (
                                            <HolRow me={me} key={ch.mode} rank={1} name={ch.name} value={`${ch.rating} Elo`} suffix={` · ${ch.mode}`} village={ch.village} />
                                        ))}
                                </>
                            );
                        })()}
                    </>
                )}
                {tab === "kills" && (
                    <>
                        <p className="hol-board-label">Total PvP Kills</p>
                        {sortedTop(c => c.totalPvpKills ?? 0).map((c, i) => (
                            <HolRow me={me} key={c.name} rank={i+1} name={c.accountName || c.name} value={c.totalPvpKills ?? 0} suffix=" kills" village={c.village} />
                        ))}
                    </>
                )}
                {tab === "xp" && (
                    <>
                        <p className="hol-board-label">Total Stat Points Earned</p>
                        {sortedTop(c => c.xp).map((c, i) => (
                            <HolRow me={me} key={c.name} rank={i+1} name={c.accountName || c.name} value={c.xp} suffix=" pts" village={c.village} />
                        ))}
                    </>
                )}
                {tab === "clans" && (
                    <>
                        <p className="hol-board-label">Clan Power (Ranked Wins + PvP Kills)</p>
                        {topClans.length === 0
                            ? <p className="hol-empty">No clan data available yet.</p>
                            : topClans.map(([clan, data], i) => (
                                <div key={clan} className={`hol-row ${character.clan === clan ? "hol-row-me" : ""}`}>
                                    <HolPlace rank={i + 1} />
                                    <span className="hol-name">{clan}</span>
                                    <span className="hol-village">{data.members} member{data.members !== 1 ? "s" : ""}</span>
                                    <span className="hol-value">{data.score.toLocaleString()} pts</span>
                                </div>
                            ))
                        }
                    </>
                )}
                {tab === "pets" && (
                    <>
                        <p className="hol-board-label">Rewarded Pet Battle Wins</p>
                        {sortedTop(c => c.totalPetWins ?? 0).map((c, i) => (
                            <HolRow me={me} key={c.name} rank={i+1} name={c.accountName || c.name} value={c.totalPetWins ?? 0} suffix=" wins" village={c.village} />
                        ))}
                    </>
                )}
                {tab === "gauntlet" && (
                    <>
                        <p className="hint" style={{ margin: "0 0 0.5rem" }}><GameArtIcon kind="attack" size={18} />Pet Gauntlet: this week's best runs. Each run is a random draft against a gauntlet of enemies, ranked by rounds cleared, then hearts left. Rewards pay Ryo (server-validated).</p>
                        <p className="hol-board-label"><GameArtIcon kind="crown" size={18} />Weekly Gauntlet: Top 25{gauntletLb?.weekKey ? ` · ${gauntletLb.weekKey}` : ""}</p>
                        {loadErrors.gauntlet && !gauntletLb?.rows.length ? null : !gauntletLb
                            ? <p className="hol-empty">Loading this week's board…</p>
                            : gauntletLb.rows.length === 0
                                ? <p className="hol-empty">No runs submitted yet this week.</p>
                                : gauntletLb.rows.map((e) => (
                                    <HolRow me={me} key={`g-${e.rank}`} rank={e.rank} name={e.name} value={`${e.roundsCleared}/10 rounds`} suffix={` · ${e.heartsLeft}❤`} village={e.village} />
                                ))}
                    </>
                )}
                {tab === "endless" && (
                    <>
                        <p className="hol-board-label">Endless Tower · Lifetime Waves Cleared</p>
                        {sortedTop(c => c.totalEndlessTowerWins ?? 0).map((c, i) => (
                            <HolRow me={me} key={c.name} rank={i+1} name={c.accountName || c.name} value={c.totalEndlessTowerWins ?? 0} suffix=" waves" village={c.village} />
                        ))}
                    </>
                )}
                {tab === "villageWars" && (
                    <>
                        {/* Four small boards under one tab: wars won, MVP wall,
                            lifetime damage, raid count. All four read from
                            character fields populated by the server war-reward claim
                            at war-end time. */}
                        <p className="hol-board-label"><GameArtIcon kind="crown" size={18} />Wars Won</p>
                        {(() => {
                            const top = sortedTop(c => c.warsWon ?? 0).filter(c => (c.warsWon ?? 0) > 0);
                            return top.length === 0
                                ? <p className="hol-empty">No village war victories recorded yet.</p>
                                : top.map((c, i) => (
                                    <HolRow me={me} key={`won-${c.name}`} rank={i+1} name={c.accountName || c.name} value={c.warsWon ?? 0} suffix={` win${(c.warsWon ?? 0) === 1 ? "" : "s"}`} village={c.village} />
                                ));
                        })()}
                        <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="crown" size={18} />MVP Wall</p>
                        {(() => {
                            const top = sortedTop(c => c.warMvpCount ?? 0).filter(c => (c.warMvpCount ?? 0) > 0);
                            return top.length === 0
                                ? <p className="hol-empty">No war MVPs crowned yet.</p>
                                : top.map((c, i) => (
                                    <HolRow me={me} key={`mvp-${c.name}`} rank={i+1} name={c.accountName || c.name} value={c.warMvpCount ?? 0} suffix={` MVP${(c.warMvpCount ?? 0) === 1 ? "" : "s"}`} village={c.village} />
                                ));
                        })()}
                        <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="attack" size={18} />All-Time War Damage</p>
                        {(() => {
                            const top = sortedTop(c => c.lifetimeWarDamage ?? 0).filter(c => (c.lifetimeWarDamage ?? 0) > 0);
                            return top.length === 0
                                ? <p className="hol-empty">No war damage tallied yet.</p>
                                : top.map((c, i) => (
                                    <HolRow me={me} key={`dmg-${c.name}`} rank={i+1} name={c.accountName || c.name} value={c.lifetimeWarDamage ?? 0} suffix=" HP" village={c.village} />
                                ));
                        })()}
                        <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="attack" size={18} />Raids Completed</p>
                        {sortedTop(c => c.totalVillageRaids ?? 0).map((c, i) => (
                            <HolRow me={me} key={`raid-${c.name}`} rank={i+1} name={c.accountName || c.name} value={c.totalVillageRaids ?? 0} suffix=" raids" village={c.village} />
                        ))}
                        {/* Per-village W/L record from the server (api/world-state
                            standings). Ranked by win differential, then wins. */}
                        <p className="hol-board-label" style={{ marginTop: "1rem" }}><GameArtIcon kind="clanHall" size={18} />Village War Records</p>
                        {(() => {
                            const rows = [...warStandings]
                                .filter(s => s && s.village && ((s.wins ?? 0) + (s.losses ?? 0)) > 0)
                                .sort((a, b) => ((b.wins - b.losses) - (a.wins - a.losses)) || (b.wins - a.wins));
                            return rows.length === 0
                                ? !loadErrors.villageWars && <p className="hol-empty">No village war records yet.</p>
                                : rows.map((s, i) => (
                                    <HolRow
                                        me={me}
                                        key={`standing-${s.village}`}
                                        rank={i+1}
                                        name={s.village}
                                        value={`${s.wins}W – ${s.losses}L`}
                                        suffix={s.lastResult ? (s.lastResult === "win" ? " · last: won" : " · last: lost") : ""}
                                    />
                                ));
                        })()}
                    </>
                )}
                {tab === "weeklyBoss" && (
                    <>
                        <p className="hol-board-label">Weekly Boss: Top 25 Damage Dealers</p>
                        {!weeklyBossLoaded
                            ? <p className="hol-empty">Loading weekly boss…</p>
                            : weeklyBossError
                            ? <p className="hol-empty">{weeklyBossError} <button onClick={retryWeeklyBoss}>Retry</button></p>
                            : !weeklyBoss
                            ? <p className="hol-empty">No weekly boss is active right now.</p>
                            : (
                                <>
                                    <div style={{ marginBottom: "0.6rem", padding: "0.5rem", background: "#0a0a1a", borderRadius: 6 }}>
                                        <strong>{weeklyBoss.bossName ?? "Weekly Boss"}</strong> ({weeklyBoss.weekKey})
                                        <span style={{ marginLeft: 8 }}>· {weeklyBoss.rewardsDistributed ? "Despawned" :
                                            <HallCountdown boss endsAt={weeklyBossExpiry(weeklyBoss, serverNow())} />}</span>
                                    </div>
                                    <p className="hint" style={{ fontSize: "0.78rem", margin: "0 0 0.4rem" }}>
                                        Top 10 receive a Weekly Boss Core · Top 25 receive a Dungeon Key · Every contributor banks 10 stat points and has a 5% chance of an upgrade gear piece · MVP also gets 2× ryo.
                                        {weeklyBoss.rewardCaps && ` Ryo shares cap at ${weeklyBoss.rewardCaps.playerRyo.toLocaleString()} (MVP ${weeklyBoss.rewardCaps.mvpRyo.toLocaleString()}).`}
                                    </p>
                                    {top25.map(([name, dmg], i) => {
                                        const player = all.find(c => c.name.toLowerCase() === name.toLowerCase());
                                        const tier = i === 0 ? "MVP · core + key" : i < 10 ? "core + key" : "key";
                                        return (
                                            <HolRow me={me} key={name} rank={i + 1} name={player?.accountName || player?.name || name}
                                                value={dmg} suffix={` dmg · ${tier}`} village={player?.village} />
                                        );
                                    })}
                                    {staffDamage > 0 && <p className="hint">Staff damage {staffDamage.toLocaleString()} · Unranked</p>}
                                    {top25.length === 0 && <p className="hol-empty">No ranked damage yet this week.</p>}
                                </>
                            )
                        }
                    </>
                )}
                {tab === "tournament" && <TournamentRecord key={character.name} player={character.name} navigate={setScreen} />}
                {tab === "professions" && (
                    <>
                        <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                            {professionTabs.map(p => (
                                <button
                                    key={p.id}
                                    aria-pressed={professionFilter === p.id}
                                        onClick={() => setProfessionFilter(p.id)}
                                    style={{
                                        background: professionFilter === p.id ? p.accent : "rgba(15,18,34,0.6)",
                                        color: professionFilter === p.id ? "#0a0a1a" : p.accent,
                                        border: `1px solid ${p.accent}88`,
                                        padding: "6px 12px",
                                        borderRadius: 4,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                    }}
                                >
                                    {p.icon} {p.label}
                                </button>
                            ))}
                        </div>
                        <p className="hol-board-label">
                            Top {professionTabs.find(p => p.id === professionFilter)?.label}s by Profession XP
                        </p>
                        {(() => {
                            const top = topByProfession(professionFilter);
                            if (top.length === 0) {
                                return <p className="hol-empty">No {professionTabs.find(p => p.id === professionFilter)?.label}s in the world yet.</p>;
                            }
                            return top.map((c, i) => (
                                <HolRow
                                    me={me}
                                    key={c.name}
                                    rank={i + 1}
                                    name={c.accountName || c.name}
                                        detail={rankLabel(c)}
                                    value={c.professionXp ?? 0}
                                    suffix=" XP"
                                    village={c.village}
                                />
                            ));
                        })()}
                        <p className="hint" style={{ marginTop: 8, fontSize: "0.78rem" }}>
                            Profession XP keeps counting past Rank 10. There are no more rank rewards, but it still counts on the leaderboard.
                        </p>
                    </>
                )}
                {tab === "legends" && (
                    loadErrors.legends && !hallEntries?.length ? null : hallEntries === null
                        ? <p className="hol-empty">Opening the great book…</p>
                        : hallEntries.length === 0
                        ? <p className="hol-empty">No legends have been written yet. The first mythic awakening, era unlock, or server-first will be recorded here permanently.</p>
                        : hallEntries.map((e) => (
                            <div key={e.id} className="card" style={{ padding: "10px 12px", marginBottom: 8, opacity: e.status === "revoked" ? 0.55 : 1 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                                    <b style={{ color: "var(--slate-200)", textDecoration: e.status === "revoked" ? "line-through" : "none" }}>{e.title}</b>
                                    <span style={{ fontSize: ".7rem", color: "#9aa3b2" }}>{new Date(e.ts).toLocaleDateString()}</span>
                                </div>
                                <p style={{ margin: "4px 0 0", fontSize: ".78rem", color: "var(--slate-300)" }}>{e.description}</p>
                                {e.status === "revoked" && <p style={{ margin: "4px 0 0", fontSize: ".7rem", color: "var(--red-400)" }}>Revoked{e.correctionNote ? `: ${e.correctionNote}` : ""}</p>}
                                {e.status === "corrected" && e.correctionNote && <p style={{ margin: "4px 0 0", fontSize: ".7rem", color: "#e6c477" }}>Corrected: {e.correctionNote}</p>}
                            </div>
                        ))
                )}
                {tab === "eras" && (
                    loadErrors.eras && !eraViews?.length ? null : eraViews === null
                        ? <p className="hol-empty">Turning back the chapters…</p>
                        : eraViews.length === 0
                        ? <p className="hol-empty">The chapters of this world have not been written yet.</p>
                        : eraViews.map((e) => (
                            <div key={e.id} className="card" style={{ padding: 0, marginBottom: 12, overflow: "hidden", opacity: e.status === "locked" ? 0.55 : 1 }}>
                                <div style={{ position: "relative" }}>
                                    <img src={e.banner} alt={e.name} style={{ width: "100%", maxHeight: 130, objectFit: "cover", display: "block", filter: e.status === "unlocked" ? "none" : "saturate(.35) brightness(.7)" }} onError={(ev) => { (ev.currentTarget as HTMLImageElement).style.display = "none"; }} />
                                    <div style={{ position: "absolute", left: 12, bottom: 8, textShadow: "0 1px 6px rgba(0,0,0,.9)" }}>
                                        <b style={{ fontSize: "1rem", color: e.status === "unlocked" ? "var(--gold-300)" : "var(--slate-300)" }}>{e.name}</b>
                                        <span style={{ marginLeft: 8, fontSize: ".7rem", color: e.status === "unlocked" ? "var(--green-300)" : "var(--purple-400)" }}>
                                            {e.status === "unlocked" ? "WORLD UNLOCKED" : e.status === "milestone_active" ? "WORLD IN PROGRESS" : "WORLD SEALED"}
                                        </span>
                                    </div>
                                </div>
                                <div style={{ padding: "10px 12px" }}>
                                    <p style={{ margin: 0, fontSize: ".78rem", color: "var(--slate-300)" }}>{e.description}</p>
                                    <p style={{ margin: "4px 0 0", fontSize: ".72rem", color: "#9aa3b2", fontStyle: "italic" }}>{e.lore}</p>
                                    {(e.chronicle?.length ?? 0) > 0 && (
                                        <ul style={{ margin: "8px 0 0", paddingLeft: 16, display: "grid", gap: 3 }}>
                                            {e.chronicle!.map((line, i) => (
                                                <li key={i} style={{ fontSize: ".72rem", color: "#9aa3b2", lineHeight: 1.4 }}>{line}</li>
                                            ))}
                                        </ul>
                                    )}
                                    {e.unlockedBy && (
                                        <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "var(--purple-400)" }}>
                                            Opened by <b>{e.unlockedBy}</b>{e.unlockedVillage ? ` of ${e.unlockedVillage}` : ""}{e.unlockedAt ? ` · ${new Date(e.unlockedAt).toLocaleDateString()}` : ""}
                                        </p>
                                    )}
                                    {/* Finisher memorial — the once-ever credited trigger stays on
                                        the card AFTER the age unlocks (the milestone view is gone by
                                        then). The most dramatic moment of the chapter, permanent. */}
                                    {e.status === "unlocked" && e.trigger?.fired && e.trigger.firedBy && (
                                        <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "#e6c477" }}>
                                            ✦ The age turned when <b>{e.trigger.firedBy}</b>{e.trigger.firedByVillage ? ` of ${e.trigger.firedByVillage}` : ""} struck the final blow: {e.trigger.label}.
                                        </p>
                                    )}
                                    {e.status === "unlocked" && hallEntries !== null && (() => {
                                        // The legends forged during this age — pulled from the
                                        // Hall by time window (legendsOfEra). Silent when the age
                                        // has none yet, so it never renders an empty header.
                                        const legends = legendsOfEra(e, eraViews ?? [], hallEntries);
                                        if (legends.length === 0) return null;
                                        const shown = legends.slice(0, 6);
                                        const oldest = legends[legends.length - 1]; // legendsOfEra is newest-first
                                        return (
                                            <div style={{ marginTop: 8, borderTop: "1px solid rgba(148,163,184,.15)", paddingTop: 8 }}>
                                                <p style={{ margin: "0 0 2px", fontSize: ".66rem", letterSpacing: ".08em", textTransform: "uppercase", color: "var(--purple-400)" }}>
                                                    Legends of this Age <span style={{ color: "#9aa3b2" }}>· {legends.length}</span>
                                                </p>
                                                {oldest && (
                                                    <p style={{ margin: "0 0 5px", fontSize: ".68rem", color: "#9aa3b2", fontStyle: "italic" }}>
                                                        It opened with {oldest.player ? <b style={{ color: "var(--slate-300)" }}>{displayPlayerName(oldest.player)}</b> : "the first of them"} and the {oldest.title}.
                                                    </p>
                                                )}
                                                <ul style={{ margin: 0, paddingLeft: 16, display: "grid", gap: 2 }}>
                                                    {shown.map((l) => (
                                                        <li key={l.id} style={{ fontSize: ".72rem", color: "var(--slate-300)", lineHeight: 1.35 }}>
                                                            <b style={{ color: "var(--slate-200)" }}>{l.title}</b>{l.player ? ` — ${displayPlayerName(l.player)}${l.village ? ` of ${l.village}` : ""}` : ""}
                                                        </li>
                                                    ))}
                                                </ul>
                                                {legends.length > shown.length && (
                                                    <button
                                                        onClick={() => selectTab("legends")}
                                                        style={{ marginTop: 6, background: "transparent", border: "none", color: "var(--purple-400)", fontSize: ".7rem", cursor: "pointer", padding: 0 }}
                                                    >
                                                        +{legends.length - shown.length} more in the Hall of Legends →
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })()}
                                    {e.status === "milestone_active" && e.milestones.length > 0 && (() => {
                                        // Every requirement matters; an average is not an ETA.
                                        return (
                                            <p style={{ margin: "4px 0 8px", fontSize: ".74rem", color: "#c4b5fd", fontStyle: "italic" }}>
                                                {eraMilestoneSummary(e.milestones, e.trigger)}
                                            </p>
                                        );
                                    })()}
                                    {e.status === "milestone_active" && e.milestones.map((m) => (
                                        <div key={m.metric} style={{ marginTop: 6 }}>
                                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".72rem", color: m.done ? "var(--green-300)" : "var(--slate-300)" }}>
                                                <span>{m.done ? "✓ " : ""}{m.label}</span>
                                                <span>{m.current.toLocaleString()} / {m.required.toLocaleString()}</span>
                                            </div>
                                            <div style={{ height: 6, borderRadius: 3, background: "rgba(148,163,184,.15)", overflow: "hidden" }}>
                                                <div style={{ height: "100%", width: `${m.done ? 100 : Math.min(100, (m.current / Math.max(1, m.required)) * 100)}%`, background: m.done ? "var(--green-400)" : "var(--purple-400)" }} />
                                            </div>
                                        </div>
                                    ))}
                                    {e.status === "milestone_active" && e.trigger && (
                                        <p style={{ margin: "8px 0 0", fontSize: ".72rem", color: e.trigger.fired ? "var(--green-300)" : "#e6c477" }}>
                                            {e.trigger.fired ? `✓ Final trigger struck by ${e.trigger.firedBy}` : `Final trigger: ${e.trigger.label}`}
                                        </p>
                                    )}
                                    {e.status === "milestone_active" && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                                        {([['missions', 'Carry missions'], ['arenaDistrict', 'Win shinobi duels'], ['worldMap', 'Find wanderers'], ['hollowGateShrine', 'Explore the Gate'], ['logbook', 'Your Legacy path']] as const).map(([destination, label]) => <button key={destination} type="button" className="btn" onClick={() => setScreen(destination)}>{label} →</button>)}
                                    </div>}
                                    <WorldEraChapter eraId={e.id} playerName={character.name} progress={chapters?.find(chapter => chapter.eraId === e.id)} recordUnavailable={!!chapterError} canMutate={canRecordChapter} setScreen={setScreen} onVersionedCharacter={onVersionedCharacter} onProgress={progress => { chapterRequest.current += 1; setPersonalChapters(current => current?.playerName === character.name ? { ...current, chapters: current.chapters.map(chapter => chapter.eraId === progress.eraId ? progress : chapter) } : current); setLoadRequest(current => current + 1); }} />
                                </div>
                            </div>
                        ))
                )}
                {tab === "news" && (
                    loadErrors.news && !worldNews?.length ? null : worldNews === null
                        ? <p className="hol-empty">Listening for word from the roads…</p>
                        : worldNews.length === 0
                        ? <p className="hol-empty">The world is quiet. For now.</p>
                        : worldNews.map((a) => a.type === "world_crisis_80_awakened" ? (
                            <WorldCrisis80NewsEntry key={a.id} announcement={a} setScreen={setScreen} />
                        ) : a.type === "world_crisis_awakened" ? (
                            <WorldCrisisNewsEntry key={a.id} announcement={a} setScreen={setScreen} />
                        ) : (
                            <div key={a.id} className="card" style={{ padding: "10px 12px", marginBottom: 8, borderLeft: `3px solid ${a.importance === "mythic" ? "var(--purple-400)" : a.importance === "high" ? "var(--gold-2)" : "var(--slate-600)"}` }}>
                                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                                    <b style={{ color: a.importance === "mythic" ? "var(--purple-400)" : a.importance === "high" ? "var(--gold-2)" : "var(--slate-200)" }}>
                                        {/* Server-firsts are once-ever world history — mark them so the
                                            feed distinguishes "first EVER" from "another mythic moment". */}
                                        {a.type === "server_first" && <span style={{ fontSize: ".6rem", fontWeight: 800, letterSpacing: ".1em", color: "var(--purple-400)", border: "1px solid var(--purple-400)", borderRadius: 4, padding: "1px 5px", marginRight: 6, verticalAlign: "1px" }}>ONCE EVER</span>}
                                        {a.title}
                                    </b>
                                    <span style={{ fontSize: ".7rem", color: "#9aa3b2" }}>{new Date(a.ts).toLocaleString()}</span>
                                </div>
                                <p style={{ margin: "4px 0 0", fontSize: ".78rem", color: "var(--slate-300)" }}>{a.message}</p>
                            </div>
                        ))
                )}
            </div>
        </div>
    );
}
