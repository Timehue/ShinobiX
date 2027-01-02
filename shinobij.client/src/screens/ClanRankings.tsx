// Season and lifetime standings derive from the protected campaign prestige on clan records.
import { useEffect, useState } from "react";
import { GameIcon } from "../components/icons/GameIcon";
import type { Character } from "../types/character";
import type { ClanData, EnhancedClanData } from "../types/clan";
import { enhanceClanData } from "../lib/clan-math";
import { cwPollWars } from "../lib/clan-war-api";
import { doctrineName } from "../lib/clan-doctrines";
import { DoctrineCrest } from "../components/DoctrineCrest";
import { ClanImageMark } from "../components/Marks";
import { GameArtIcon } from "../components/GameArtIcon";
import {clanCampaignStandings} from '../../../shared/clan-campaign-standings';
import {clanCampaignSeasonKey} from '../../../shared/clan-campaign-history';

type RankRow = {
    clan: EnhancedClanData;
    wins: number;
    losses: number;
    draws: number;
    inWar: boolean;
    points:number;rank:number;
};

export function ClanRankings({ character }: { character: Character }) {
    const [rows, setRows] = useState<RankRow[] | null>(null);
    const [period,setPeriod]=useState<'season'|'lifetime'>('season');
    const [error, setError] = useState(false);
    const [warUnavailable, setWarUnavailable] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const retry = () => { setRows(null); setError(false); setAttempt(n => n + 1); };
    const [season,setSeason]=useState(()=>clanCampaignSeasonKey(Date.now()));
    const [loadedPeriod,setLoadedPeriod]=useState<'season'|'lifetime'|null>(null);

    useEffect(() => {
        let alive = true;
        void (async () => {
            const [response, wars] = await Promise.all([
                fetch("/api/clans/list", { signal: AbortSignal.timeout(12_000) }),
                cwPollWars(),
            ]);
            if (!alive) return;
            const list = response.ok ? await response.json() : null;
            if (!alive) return;
            if (!Array.isArray(list) || !list.every(clan => typeof clan?.name === "string" && clan.name.trim()
                && Array.isArray(clan.members))) throw new Error("Invalid clan standings");
            const clans = list.map(c => enhanceClanData(c as ClanData & Partial<EnhancedClanData>));
            const byName = new Map(clans.map(c => [c.name, c]));
            if (byName.size !== clans.length) throw new Error("Duplicate clan name");

            // Only the live markers depend on the war list. Keep the earned
            // standings visible when that separate read is unavailable.
            const active = new Set((wars ?? []).filter(w => !w.endedAt).flatMap(w => w.clans.map(name => name.toLowerCase())));
            const now = Date.now();
            const standings = clanCampaignStandings(clans, period, now);
            setRows(standings.map(entry => ({
                clan: byName.get(entry.name)!, ...entry, inWar: active.has(entry.name.toLowerCase()),
            })));
            setWarUnavailable(!wars);
            setSeason(clanCampaignSeasonKey(now));
            setLoadedPeriod(period);
            setError(false);
        })().catch(() => { if (alive) setError(true); });
        return () => { alive = false; };
    }, [period, attempt]);

    if (error) return <div className="summary-box">
        <h3>Clan Rankings</h3>
        <p role="alert">Clan standings could not load.</p>
        <button type="button" onClick={retry}>Retry rankings</button>
    </div>;
    if (!rows||loadedPeriod!==period) return <div className="summary-box"><h3><GameIcon name="medal" size={16} style={{ verticalAlign: "-2px", color: "var(--sj-gold)" }} /> Clan Rankings</h3><p className="hint">Loading clan rankings…</p></div>;
    if (rows.length === 0) return <div className="summary-box"><h3><GameIcon name="medal" size={16} style={{ verticalAlign: "-2px", color: "var(--sj-gold)" }} /> Clan Rankings</h3><p className="hint">No clans exist yet. Found one and be the first on the board.</p></div>;

    return (
        <div className="summary-box">
            <h3><GameIcon name="medal" size={16} style={{ verticalAlign: "-2px", color: "var(--sj-gold)" }} /> Clan Rankings</h3>
            <p className="hint">{period==='season'?season:'Lifetime campaigns'} · 3 prestige per played victory, 1 per draw. Ties share a rank. Service cancellations and empty campaigns earn no prestige.</p>
            <div className="menu"><button aria-pressed={period==='season'} onClick={()=>setPeriod('season')}>Current season</button><button aria-pressed={period==='lifetime'} onClick={()=>setPeriod('lifetime')}>Campaign lifetime</button></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                {rows.map((row) => {
                    const isMine = !!character.clan && row.clan.name === character.clan;
                    const record = `${row.wins}W · ${row.losses}L${row.draws ? ` · ${row.draws}D` : ""}`;
                    return (
                        <div key={row.clan.name} className={`clan-member-row-v2${isMine ? " clan-member-me" : ""}`}>
                            <span className="clan-member-pos">#{row.rank}</span>
                            <ClanImageMark image={row.clan.image} name={row.clan.name} village={row.clan.village} frame={!!row.clan.campaignPrestige?.earnedBanners?.length} />
                            <div className="clan-member-info">
                                <span className="clan-member-name">{row.clan.name}{isMine ? " · YOUR CLAN" : ""}{row.inWar ? " · AT WAR" : ""}</span>
                                <span className="clan-member-sub">Lv.{row.clan.level} · {row.clan.members.length} member{row.clan.members.length === 1 ? "" : "s"} · {row.clan.village}</span>
                            </div>
                            <span
                                className="clan-rank-badge"
                                title={`${row.wins} win${row.wins === 1 ? "" : "s"} · ${row.losses} loss${row.losses === 1 ? "" : "es"} · ${row.draws} draw${row.draws === 1 ? "" : "s"}`}
                                style={{ background: "rgba(74,222,128,0.1)", color: "var(--green-400)", borderColor: "rgba(74,222,128,0.28)" }}
                            >
                                {row.points} prestige · {record}
                            </span>
                            <span className="clan-member-sub" style={{ marginLeft: 4, whiteSpace: "nowrap" }}><DoctrineCrest doctrine={row.clan.doctrine ?? "none"} size={18} /> {doctrineName(row.clan.doctrine ?? "none")}</span>
                        </div>
                    );
                })}
            </div>
            <p className="hint" style={{ marginTop: 10, fontSize: "0.72rem" }}><GameArtIcon kind="attack" size={14} /> {warUnavailable
                ? <><span role="status">War status unavailable.</span> <button type="button" onClick={retry}>Retry rankings</button></>
                : 'At-war clans are marked. The board updates as clan wars finish.'}</p>
        </div>
    );
}
