/* eslint-disable react-hooks/purity */
import "../styles/index/40-village-social-panels.css";
import { useState, useEffect, useCallback } from "react";
// Compact local chrome glyphs shared with the rest of the game.
import { GiGreekTemple, GiCrossedSwords, GiBlackFlag, GiCrown, GiTrophy } from "../components/icons/LightweightGameIcons";
const SCH_ICON = { verticalAlign: "-0.12em", marginRight: "0.3rem" } as const;
import type { Character, PlayerRecord, VersionedCharacterCommit } from "../types/character";
import type { Screen } from "../types/core";
import { ClanBattlesTab } from "./ClanBattlesTab";
import { VillagePill } from "../components/Pills";
import { villages } from "../data/sectors";
import { CouncilCampaignCard } from "../components/CouncilCampaignCard";
import { arenaArrival, clearArenaArrival } from "../lib/arena-handoff";
import { clanBattleCount } from "../lib/clan-war-history";
import { cwPollWars, type CwChallenge, type CwWar } from "../lib/clan-war-api";
import { VILLAGE_WAR_GROUND_HP_MAX, villageWarHpMax, type VillageWar } from "../lib/world-state";
import { type ServerKageState, type ServerKageHistoryEntry, KAGE_END_REASON_LABEL, kageActivityLines, kageEligibility } from "../lib/kage-challenge-state";
import { visiblePoll } from "../lib/poll";
import { CW_DAMAGE } from "../constants/clan";
import { CentralDestinationHeader } from "../components/CentralDestinationHeader";
import { GameArtIcon } from "../components/GameArtIcon";

function CouncilHpBar({ current, max, color }: { current: number; max: number; color: string }) {
    const pct = Math.max(0, Math.min(100, (current / max) * 100));
    return (
        <div className="council-hp-track" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={current}>
            <div className="council-hp-fill" style={{ width: `${pct}%`, background: color }} />
        </div>
    );
}

export function ShinobiCouncilHall({ character, setScreen, playerRoster, launchClanWarBattle, onBack, onVersionedCharacter }: { character: Character; setScreen: (s: Screen) => void; playerRoster: PlayerRecord[]; launchClanWarBattle: (ch: CwChallenge, warId?: string) => void; onBack: () => void; onVersionedCharacter: VersionedCharacterCommit }) {
    const [tab, setTab] = useState<"wars" | "clanBattles" | "kage">(
        () => arenaArrival(character.name, "shinobiCouncil") !== undefined ? "clanBattles" : "wars",
    );
    useEffect(() => clearArenaArrival("shinobiCouncil"), []);
    // Server-owned Kage state per village (authoritative reign history), fetched
    // when the Kage Records tab opens. Replaces the old client-synthesized,
    // per-viewer Date.now() history.
    const [kageStates, setKageStates] = useState<Record<string, ServerKageState>>({});
    // The register load is a real state, not an absence: while it was undefined
    // the vacant-seat row simply wasn't drawn, so a failed fetch looked exactly
    // like an occupied seat — the most valuable action in the game, silently
    // missing.
    const [kageLoad, setKageLoad] = useState<"loading" | "ready" | "error">("loading");
    const [claimBusy, setClaimBusy] = useState(false);

    // --- Village Wars ---
    const [activeVillageWars, setActiveVillageWars] = useState<VillageWar[]>([]);
    const [warLoadError, setWarLoadError] = useState("");
    const [villageWarsLoading, setVillageWarsLoading] = useState(true);

    useEffect(() => {
        let alive = true;
        async function refreshVillageWars() {
            try {
                const response = await fetch("/api/world-state");
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const data = await response.json() as { wars?: VillageWar[] };
                if (!alive) return;
                if (!Array.isArray(data.wars) || !data.wars.every(war =>
                    Array.isArray(war?.villages) && war.villages.length === 2 && war.hp
                    && (war.campaignVersion === 2 || war.campaignVersion === 3 || Number.isFinite(war.warGroundHp))
                )) throw new Error("Incomplete village wars");
                setActiveVillageWars(data.wars.filter(war => !war.endedAt));
                setWarLoadError("");
            } catch {
                if (alive) setWarLoadError("Live village-war data is temporarily unavailable.");
            } finally {
                if (alive) setVillageWarsLoading(false);
            }
        }
        const stop = visiblePoll(refreshVillageWars, 15_000, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, []);

    function topContributorForVillage(war: VillageWar, village: string): string {
        const top = Object.values(war.contributions ?? {})
            .filter(entry => entry.side === village)
            .sort((a, b) => b.damage - a.damage || b.pvpKills - a.pvpKills || b.raids - a.raids)[0];
        return top ? `${top.name} · ${top.damage.toLocaleString()} dmg` : "—";
    }

    // --- Clan Wars ---
    const [clanWars, setClanWars] = useState<CwWar[]>([]);
    const [clanWarsLoading, setClanWarsLoading] = useState(true);
    const [clanWarsError, setClanWarsError] = useState("");

    const refreshClanWars = useCallback(async () => {
        const wars = await cwPollWars();
        if (wars) setClanWars(wars.filter(war => !war.endedAt));
        setClanWarsError(wars ? "" : "Live clan-war data is temporarily unavailable.");
        setClanWarsLoading(false);
    }, []);
    useEffect(() => visiblePoll(refreshClanWars, 15_000, 0.1, { immediate: true }), [refreshClanWars]);

    function topContributorForClan(war: CwWar, clan: string): string {
        const tallies = new Map<string, { wins: number; damage: number }>();
        for (const challenge of war.completedChallenges) {
            if (challenge.status !== "completed" || !challenge.result || challenge.result === "draw") continue;
            const won = (challenge.result === "from-wins" && challenge.fromClan === clan)
                || (challenge.result === "to-wins" && challenge.fromClan !== clan);
            if (!won) continue;
            const winners = challenge.fromClan === clan
                ? [challenge.fromPlayer, challenge.fromPlayer2]
                : [challenge.acceptedPlayer, challenge.acceptedPlayer2];
            for (const name of winners.filter((entry): entry is string => Boolean(entry))) {
                const current = tallies.get(name) ?? { wins: 0, damage: 0 };
                current.wins += 1;
                current.damage += CW_DAMAGE[challenge.mode];
                tallies.set(name, current);
            }
        }
        const top = [...tallies.entries()].sort(([, a], [, b]) => b.wins - a.wins || b.damage - a.damage)[0];
        return top ? `${top[0]} · ${top[1].wins} win${top[1].wins === 1 ? "" : "s"}` : "—";
    }

    // Fetch the authoritative Kage state for every village when the tab opens.
    useEffect(() => {
        if (tab !== "kage") return;
        let alive = true;
        // `kageLoad` starts at "loading" and is only ever settled from the
        // resolution below — a synchronous reset here would cascade a render,
        // and re-opening the tab with the register already cached should show
        // the cached rows rather than blink back to a spinner.
        Promise.all(villages.map(v =>
            fetch(`/api/village/kage?village=${encodeURIComponent(v)}`)
                .then(r => r.ok ? r.json() : null)
                .then((s: ServerKageState | null) => [v, s] as const)
                .catch(() => [v, null] as const)
        )).then(entries => {
            if (!alive) return;
            const map: Record<string, ServerKageState> = {};
            for (const [v, s] of entries) if (s) map[v] = s;
            setKageStates(map);
            // The viewer's OWN village is the one that gates the claim row, so
            // that is the read whose failure has to be surfaced.
            setKageLoad(map[character.village] ? "ready" : "error");
        });
        return () => { alive = false; };
    }, [tab, character.village]);

    // --- Vacant seat in the viewer's own village (inactivity vacancy etc.) ---
    // Mirrors the server's canClaimVacantSeat: the challenge gates minus the
    // seated Kage and minus the ryo stake (nothing is staked on a claim).
    const homeKage = kageStates[character.village];
    const homeSeatOpen = !!homeKage?.kageSystemUnlocked && !homeKage.seatedKage;
    // Nothing is STAKED on a claim, so the ryo requirement does not apply. Match
    // on the requirement's id — the old `!label.endsWith("ryo")` test would have
    // started demanding the ryo stake the moment that label was reworded.
    const claimBlockers = homeSeatOpen
        ? kageEligibility(character, Date.now()).filter(req => !req.ok && req.id !== "ryo")
        : [];
    async function claimSeat() {
        if (claimBusy) return;
        setClaimBusy(true);
        try {
            const res = await fetch("/api/village/kage", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "claim", village: character.village, playerName: character.name }),
            });
            const data = await res.json().catch(() => ({})) as ServerKageState & { error?: string };
            if (!res.ok) return alert(data.error || "Could not claim the Kage seat.");
            setKageStates(prev => ({ ...prev, [character.village]: data }));
            alert(`The council rises.\n\n${character.name} of ${character.village} takes the Kage seat. The village answers to you now. Hold the seat against every challenger, and be seen in your own streets. If you are absent for ten days, the council opens the seat again.`);
        } catch {
            // Without this the rejection was unhandled and the player saw
            // NOTHING — no success, no failure, on the most valuable action in
            // the game. The seat is server-owned, so a failed request changed
            // nothing; say so and let them try again.
            alert("Your Kage claim could not be confirmed. Refresh the council to check who holds the seat before trying again.");
        } finally {
            setClaimBusy(false);
        }
    }

    // --- Kage History (server-owned) ---
    const allKageHistory: ServerKageHistoryEntry[] = villages.flatMap(v => {
        const s = kageStates[v];
        if (!s) return [];
        const history = (s.history ?? []).map(e => ({ ...e, village: e.village || v }));
        // Display-only fallback for a legacy pre-history seated Kage: use the
        // server's OWN seatedAt/unlockedAt timestamp — never Date.now() — and do
        // not persist it. Once the seat next changes, real history takes over.
        if (s.seatedKage && !history.some(e => !e.endedAt && e.name === s.seatedKage)) {
            history.push({ name: s.seatedKage, village: v, seatedAt: s.seatedAt ?? s.unlockedAt ?? 0, defenseCount: s.defenseCount });
        }
        return history;
    });
    // Sort: current Kages first (no endedAt), then by seatedAt desc
    const sortedKageHistory = [...allKageHistory].sort((a, b) => {
        if (!a.endedAt && b.endedAt) return -1;
        if (a.endedAt && !b.endedAt) return 1;
        return b.seatedAt - a.seatedAt;
    });

    function formatDuration(ms: number): string {
        const days = Math.floor(ms / 86400000);
        const hours = Math.floor((ms % 86400000) / 3600000);
        if (days > 0) return `${days}d ${hours}h`;
        const mins = Math.floor((ms % 3600000) / 60000);
        if (hours > 0) return `${hours}h ${mins}m`;
        return `${mins}m`;
    }

    return (
        <div className="card council-screen">
            <CentralDestinationHeader
                art="/ui/menu-v1/council.webp"
                backLabel="Central"
                eyebrow="The Thousand Gates · War Council"
                icon={<GiGreekTemple />}
                onBack={onBack}
                statusLabel="Active conflicts"
                statusValue={warLoadError || clanWarsError ? "—" : villageWarsLoading || clanWarsLoading ? "…" : activeVillageWars.length + clanWars.length}
                subtitle="Live village and clan-war intelligence, command records, and the lineage of the Kage."
                title="Shinobi Council Hall"
                tone="violet"
            />

            <div className="council-tabs">
                <button aria-current={tab === "wars" ? "page" : undefined} className={`council-tab ${tab === "wars" ? "council-tab-active" : ""}`} onClick={() => setTab("wars")}><GiCrossedSwords style={SCH_ICON} />Active wars</button>
                <button aria-current={tab === "clanBattles" ? "page" : undefined} className={`council-tab ${tab === "clanBattles" ? "council-tab-active" : ""}`} onClick={() => setTab("clanBattles")}><GiBlackFlag style={SCH_ICON} />Clan Battles</button>
                <button aria-current={tab === "kage" ? "page" : undefined} className={`council-tab ${tab === "kage" ? "council-tab-active" : ""}`} onClick={() => setTab("kage")}><GiCrown style={SCH_ICON} />Kage records</button>
            </div>

            {tab === "wars" && <><section className="council-section">
                <h3 className="council-section-title"><GiCrossedSwords style={SCH_ICON} />Village Wars</h3>
                {warLoadError && <p className="council-empty" role="status">{warLoadError} Retrying automatically…</p>}
                {villageWarsLoading ? <p className="council-empty">Loading village wars…</p>
                    : activeVillageWars.length === 0
                    ? !warLoadError && <p className="council-empty">No active village wars.</p>
                    : activeVillageWars.map(war => {
                        const [vA, vB] = war.villages;
                        const hpA = war.hp[vA] ?? 0;
                        const hpB = war.hp[vB] ?? 0;
                        // Ramparts raise a village's war HP past the 5,000 base.
                        const maxA = villageWarHpMax(war, vA);
                        const maxB = villageWarHpMax(war, vB);
                        const topA = topContributorForVillage(war, vA);
                        const topB = topContributorForVillage(war, vB);
                        return (
                            <div key={war.id} className="council-war-card">
                                <div className="council-vs-row">
                                    <div className={`council-side ${character.village === vA ? "council-mine" : ""}`}>
                                        <VillagePill village={vA} highlight={character.village === vA} />
                                        <span className="council-hp-label">{(war.campaignVersion === 2 || war.campaignVersion === 3) ? `${(war.warPoints?.[vA] ?? 0).toLocaleString()} War Points` : `${hpA.toLocaleString()} / ${maxA.toLocaleString()} HP`}</span>
                                        {(war.campaignVersion !== 2 && war.campaignVersion !== 3) && <CouncilHpBar current={hpA} max={maxA} color="var(--success)" />}
                                        <span className="council-top"><GiTrophy style={SCH_ICON} />{topA}</span>
                                    </div>
                                    <div className="council-vs">VS</div>
                                    <div className={`council-side council-side-right ${character.village === vB ? "council-mine" : ""}`}>
                                        <VillagePill village={vB} highlight={character.village === vB} />
                                        <span className="council-hp-label">{(war.campaignVersion === 2 || war.campaignVersion === 3) ? `${(war.warPoints?.[vB] ?? 0).toLocaleString()} War Points` : `${hpB.toLocaleString()} / ${maxB.toLocaleString()} HP`}</span>
                                        {(war.campaignVersion !== 2 && war.campaignVersion !== 3) && <CouncilHpBar current={hpB} max={maxB} color="var(--danger)" />}
                                        <span className="council-top"><GiTrophy style={SCH_ICON} />{topB}</span>
                                    </div>
                                </div>
                                <div className="council-war-meta">
                                    {(war.campaignVersion === 2 || war.campaignVersion === 3) ? `War Shrine: Sector ${war.warGroundSector} · Ends ${new Date(war.campaignEndsAt ?? 0).toLocaleString()}` : `War Ground: Sector ${war.warGroundSector} · Ground HP ${war.warGroundHp.toLocaleString()} / ${VILLAGE_WAR_GROUND_HP_MAX.toLocaleString()}`}
                                    {war.capturedBy ? ` · Captured by ${war.capturedBy}` : ""}
                                </div>
                            </div>
                        );
                    })
                }
            </section>

            <section className="council-section">
                <h3 className="council-section-title"><GiCrossedSwords style={SCH_ICON} />Clan Wars</h3>
                {clanWarsError && <p className="council-empty" role="status">{clanWarsError} Retrying automatically…</p>}
                {clanWarsLoading
                    ? <p className="council-empty">Loading clan wars…</p>
                    : clanWars.length === 0
                        ? !clanWarsError && <p className="council-empty">No active clan wars.</p>
                        : clanWars.map(cw => {
                            if (cw.campaignView) return <CouncilCampaignCard key={cw.id} clans={cw.clans} view={cw.campaignView} myClan={character.clan} />;
                            const [clanA, clanB] = cw.clans;
                            const hpA = cw.hp[clanA] ?? 0;
                            const hpB = cw.hp[clanB] ?? 0;
                            const maxA = cw.hpMax?.[clanA] ?? 1000;
                            const maxB = cw.hpMax?.[clanB] ?? 1000;
                            const topA = topContributorForClan(cw, clanA);
                            const topB = topContributorForClan(cw, clanB);
                            return (
                                <div key={cw.id} className="council-war-card">
                                    <div className="council-vs-row">
                                        <div className={`council-side ${character.clan === clanA ? "council-mine" : ""}`}>
                                            <span className="council-village-name">{clanA}</span>
                                            <span className="council-hp-label">{cw.villages?.[clanA]} · {hpA.toLocaleString()} / {maxA.toLocaleString()} HP</span>
                                            <CouncilHpBar current={hpA} max={maxA} color="var(--sj-gold-bright)" />
                                            <span className="council-top"><GiTrophy style={SCH_ICON} />{topA}</span>
                                        </div>
                                        <div className="council-vs">VS</div>
                                        <div className={`council-side council-side-right ${character.clan === clanB ? "council-mine" : ""}`}>
                                            <span className="council-village-name">{clanB}</span>
                                            <span className="council-hp-label">{cw.villages?.[clanB]} · {hpB.toLocaleString()} / {maxB.toLocaleString()} HP</span>
                                            <CouncilHpBar current={hpB} max={maxB} color="var(--sj-warning)" />
                                            <span className="council-top"><GiTrophy style={SCH_ICON} />{topB}</span>
                                        </div>
                                    </div>
                                    <div className="council-war-meta">
                                        Started {new Date(cw.startedAt).toLocaleString()} · {clanBattleCount(cw)} completed
                                    </div>
                                </div>
                            );
                        })
                }
            </section></>}

            {tab === "clanBattles" && <ClanBattlesTab
                key={JSON.stringify([character.name, character.clan])}
                character={character} onVersionedCharacter={onVersionedCharacter} playerRoster={playerRoster}
                setScreen={setScreen} launchClanWarBattle={launchClanWarBattle}
                wars={clanWars} loading={clanWarsLoading} listUnavailable={!!clanWarsError} refresh={refreshClanWars}
                onDeclared={war => setClanWars(previous => [war, ...previous.filter(row => row.id !== war.id)])}
            />}

            {tab === "kage" && <section className="council-section">
                <h3 className="council-section-title"><GiCrown style={SCH_ICON} />Kage Records: All Villages</h3>
                {kageLoad === "loading" && <p className="council-empty" role="status">Reading the Kage register…</p>}
                {kageLoad === "error" && <p className="council-empty council-kage-warning" role="status">
                    The Kage register could not be reached, so this page cannot say whether your village's seat is held or open. Reopen this tab to try again.
                </p>}
                {kageLoad === "ready" && homeSeatOpen && <div className="council-kage-row council-kage-vacant">
                    <div className="council-kage-seal"><GiCrown /></div>
                    <div className="council-kage-info">
                        <span className="council-kage-vacant-kicker">The seat stands empty</span>
                        <span className="council-kage-name">No Kage rules {character.village}.</span>
                        <VillagePill village={character.village} highlight />
                    </div>
                    <div className="council-claim-panel">
                        {claimBlockers.length === 0
                            ? <>
                                <button className="council-claim-btn" onClick={() => void claimSeat()} disabled={claimBusy}>
                                    <GiCrown style={SCH_ICON} />{claimBusy ? "Presenting yourself…" : "Claim the Kage seat"}
                                </button>
                                <p className="council-claim-note">Nothing stands in your way. Take it before another does.</p>
                            </>
                            : <div className="council-claim-requirements">
                                <p className="council-claim-requirements-title">The council will hear you once you have:</p>
                                <ul className="council-claim-req-list">
                                    {claimBlockers.map(b => (
                                        <li key={b.id}>{b.label}{b.detail ? <span className="council-claim-req-detail"> ({b.detail})</span> : null}</li>
                                    ))}
                                </ul>
                                <p className="council-claim-note">No ryo is staked on an empty seat. You only need what's listed above.</p>
                            </div>}
                    </div>
                </div>}
                {sortedKageHistory.length === 0
                    ? <p className="council-empty">No Kage have been seated yet. Defeat your village's story boss to open the Kage system.</p>
                    : sortedKageHistory.map((entry, i) => {
                        const isActive = !entry.endedAt;
                        const duration = isActive ? Date.now() - entry.seatedAt : (entry.endedAt! - entry.seatedAt);
                        const isMe = entry.name === character.name;
                        const activity = isActive ? kageActivityLines(kageStates[entry.village], Date.now()) : null;
                        return (
                            <div key={`${entry.name}-${entry.village}-${i}`} className={`council-kage-row ${isMe ? "council-kage-me" : ""} ${isActive ? "council-kage-active" : ""}`}>
                                <div className="council-kage-seal"><GiCrown /></div>
                                <div className="council-kage-info">
                                    <span className="council-kage-name">{entry.name}</span>
                                    <VillagePill village={entry.village} highlight={entry.village === character.village} />
                                </div>
                                <div className="council-kage-tenure">
                                    {isActive
                                        ? <span className="council-kage-current"><GameArtIcon kind="crown" size={15} /> Current Kage</span>
                                        : <span className="council-kage-former">Former</span>
                                    }
                                    <span className="council-kage-time">
                                        {isActive ? `${formatDuration(duration)} in office` : `Served ${formatDuration(duration)}`}
                                    </span>
                                    <span className="council-kage-date">
                                        {isActive
                                            ? `Since ${new Date(entry.seatedAt).toLocaleDateString()}`
                                            : `${new Date(entry.seatedAt).toLocaleDateString()} – ${new Date(entry.endedAt!).toLocaleDateString()}`
                                        }
                                    </span>
                                    {typeof entry.defenseCount === "number" && entry.defenseCount > 0 && <span className="council-kage-date"><GameArtIcon kind="roleDefender" size={14} /> {entry.defenseCount} successful defense{entry.defenseCount === 1 ? "" : "s"}</span>}
                                    {activity && <span className="council-kage-date">{activity.lastActive}</span>}
                                    {activity?.warning && <span className="council-kage-date council-kage-warning"><GameArtIcon kind="warning" size={14} /> {activity.warning}</span>}
                                    {!isActive && entry.endedReason && <span className="council-kage-date">{KAGE_END_REASON_LABEL[entry.endedReason]}{entry.wonBy ? ` by ${entry.wonBy}` : ""}</span>}
                                </div>
                            </div>
                        );
                    })
                }
            </section>}
        </div>
    );
}

// ── ClanBattlesTab ──────────────────────────────────────────────────
// New server-managed clan-war system. Lives inside Shinobi Council
// Hall as a dedicated tab. Owns its own polling loop + state; the
// parent only needs to mount it.
// ── Clan-war PvP Chronicle Showdown screen ──────────────────────────
// Server-managed Chronicle Showdown. Both players' decks +
// the board live in cw-tilecards:<challengeId> on the server (service-role
// only — NOT anon-readable; the raw row holds both hands and every
// face-down card, so only the handler's per-viewer projection ships). This
// component polls /api/clan/war/tilecards?action=state every 1.5s,
// renders the board + the current player's hand, submits placements
// via action=move, and detects game-end. The server applies HP damage
// to the parent clan war atomically with the game-ending move, so no
// manual report is ever called from here.
