/* eslint-disable react-hooks/set-state-in-effect -- intentional fetch-on-mount +
   20s interval refresh; verbatim move from App.tsx, which carries the same
   file-level disable for this idiomatic data-fetch effect. */
import { useCallback, useEffect, useState } from "react";
import { openClanBattles } from "../lib/arena-handoff";
import { clanBattleCount, clanWarResult } from "../lib/clan-war-history";
import { cwPollWars, type CwWar, type CwChallenge } from "../lib/clan-war-api";
import {ClanWarCampaignPanel} from './ClanWarCampaignPanel';
import { visiblePoll } from "../lib/poll";
import { ClanWarManual } from "./ClanWarManual";
import { GameArtIcon } from "./GameArtIcon";
import { CW_HP_MAX, CW_DAMAGE } from "../constants/clan";
import { clanStoresReadout, clanWarFedToday, type ClanStoresTone } from "../lib/clan-stores";
import type { Character } from "../types/character";
import type { Screen } from "../types/core";

// Tone → the palette the rest of Clan Hall already uses for the same three
// meanings (calm / caution / alarm). Colour is never the only carrier: every
// readout also spells its state out in the sentence beneath the figures.
const RATION_TONE_COLOR: Record<ClanStoresTone, string | undefined> = {
    neutral: undefined,
    warn: "#e6c477",
    danger: "var(--red-300)",
};

// Clan Wars panel — embedded inside Clan Hall's "Wars" tab. The full
// challenge inbox + composer lives in the Shinobi Council Hall →
// Clan Battles tab; this panel is a lightweight summary + jump-link
// so clan-bound players know about an active war without leaving
// the Clan Hall. Reads the same KV-backed war record via
// /api/clan/war/list (10s CDN cache) so HP stays in sync.
// Drained verbatim from App.tsx (2026-06-18) — behaviour unchanged; ClanHall is
// the sole consumer.
export function ClanWarsPanel({ character, clanName, provisions, storesOpen = true, onOpenTreasury, setScreen, onLaunchBattle,canProvision=false }: { character: Character; clanName: string; provisions?: number | null; storesOpen?: boolean; onOpenTreasury?: () => void; setScreen: (s: Screen) => void;onLaunchBattle?:(challenge:CwChallenge,warId:string)=>void;canProvision?:boolean }) {
    const [wars, setWars] = useState<CwWar[]>([]);
    const [loading, setLoading] = useState(true);
    const [unavailable, setUnavailable] = useState(false);
    const [showClanWarManual, setShowClanWarManual] = useState(false);
    // The fed/unfed verdict is scoped to a UTC day, so it has to be read
    // against a clock rather than frozen. It is stamped with the war list, so
    // it is re-read on the same 20s beat instead of ticking in render (which
    // would make the render impure).
    const [storesNow, setStoresNow] = useState(() => Date.now());

    const refresh = useCallback(async () => {
        const list = await cwPollWars();
        setUnavailable(list === null);
        if (list) setWars(list);
        setStoresNow(Date.now());
        setLoading(false);
    }, []);
    useEffect(() => {
        void refresh();
        return visiblePoll(refresh, 20_000);
    }, [refresh]);

    const activeWar = wars.find(w => !w.endedAt && w.clans.includes(clanName));
    const enemyClan = activeWar?.clans.find(c => c !== clanName) ?? "";
    // Village Stores clan mirror: every active clan war burns its rations out
    // of clanTreasury.provisions once a day. Surfaced, never re-decided — the
    // server owns both the burn and the fed/unfed verdict.
    const ourActiveWars = wars.filter(w => !w.endedAt && w.clans.includes(clanName));
    const unfedWars = ourActiveWars.filter(w => clanWarFedToday(w, clanName, storesNow) === false).length;
    // The FED half of the same verdict. Counted separately rather than inferred
    // from `activeWars - unfedWars`, because a war the pass has not reached yet
    // today is neither — it is silence.
    const fedWars = ourActiveWars.filter(w => clanWarFedToday(w, clanName, storesNow) === true).length;
    const rations = storesOpen ? clanStoresReadout({ clanName, provisions, activeWars: ourActiveWars.length, unfedWars, fedWars }) : null;
    const recentEnded = wars
        .filter(w => w.endedAt && w.clans.includes(clanName))
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
        .slice(0, 3);

    if (activeWar?.campaignView) return <ClanWarCampaignPanel key={activeWar.campaignView.instanceId} war={activeWar} name={character.name} clanName={clanName} onRefresh={refresh} onLaunchBattle={onLaunchBattle} onOpenMap={()=>setScreen('worldMap')} canProvision={canProvision}/>;
    if (unavailable && !wars.length) return <p role="alert">Could not reach the war council. <button onClick={() => void refresh()}>Retry</button></p>;
    if (!activeWar&&recentEnded[0]?.campaignView) return <><ClanWarCampaignPanel war={recentEnded[0]} name={character.name} clanName={clanName} onRefresh={refresh} onLaunchBattle={onLaunchBattle}/><div className="menu"><button onClick={()=>setScreen('shinobiCouncil')}>Plan the next campaign</button></div></>;

    return (
        <div className="summary-box">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h3 style={{ margin: 0 }}><GameArtIcon kind="attack" size={20} /> Clan Wars</h3>
                <button
                    type="button"
                    onClick={() => setShowClanWarManual(v => !v)}
                    title="How does Clan War work?"
                    style={{ padding: "0.15rem 0.5rem", fontSize: "0.85rem", borderRadius: 999, border: "1px solid var(--blue-400)", background: "var(--slate-800)", color: "var(--blue-400)", cursor: "pointer", width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}
                >
                    ?
                </button>
            </div>
            <p className="hint">
                Clan Wars use 24 hours of preparation followed by 72 hours of scored battles.
                Declare a campaign in <strong>Shinobi Council Hall → Clan Battles</strong>. Older HP wars continue under their original rules.
            </p>

            {showClanWarManual && <ClanWarManual legacy={!!activeWar&&!activeWar.campaignView} onClose={() => setShowClanWarManual(false)} />}

            {loading && <p className="hint">Loading clan war state…</p>}

            {!loading && activeWar && (
                <div className="war-record-card" style={{ background: "#1f0a0a", borderColor: "var(--red-400)", marginTop: 10 }}>
                    <strong style={{ color: "var(--red-400)" }}><GameArtIcon kind="warning" size={17} /> Active Clan War vs {enemyClan}</strong>
                    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                        <div>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem" }}>
                                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{clanName}</span>
                                <span style={{ flexShrink: 0, marginLeft: 8 }}>{(activeWar.hp[clanName] ?? 0).toLocaleString()} / {(activeWar.hpMax?.[clanName] ?? CW_HP_MAX).toLocaleString()} HP</span>
                            </div>
                            <div className="bar" style={{ background: "var(--sj-surface-low)" }}>
                                <span style={{ width: `${Math.max(0, Math.min(100, ((activeWar.hp[clanName] ?? 0) / (activeWar.hpMax?.[clanName] ?? CW_HP_MAX)) * 100))}%`, background: "var(--success)" }} />
                            </div>
                        </div>
                        <div>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem" }}>
                                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{enemyClan}</span>
                                <span style={{ flexShrink: 0, marginLeft: 8 }}>{(activeWar.hp[enemyClan] ?? 0).toLocaleString()} / {(activeWar.hpMax?.[enemyClan] ?? CW_HP_MAX).toLocaleString()} HP</span>
                            </div>
                            <div className="bar enemy-bar" style={{ background: "var(--sj-surface-low)" }}>
                                <span style={{ width: `${Math.max(0, Math.min(100, ((activeWar.hp[enemyClan] ?? 0) / (activeWar.hpMax?.[enemyClan] ?? CW_HP_MAX)) * 100))}%`, background: "var(--danger)" }} />
                            </div>
                        </div>
                    </div>
                    <small style={{ display: "block", marginTop: 6, color: "var(--text-dim)" }}>
                        Started {new Date(activeWar.startedAt).toLocaleDateString()} · {activeWar.completedChallenges.length} battles completed · {activeWar.pendingChallenges.length} pending
                    </small>
                    <div className="menu" style={{ marginTop: 8 }}>
                        <button onClick={() => openClanBattles(character.name, setScreen)}><GameArtIcon kind="clanHall" size={17} /> Open Clan Battles</button>
                    </div>
                </div>
            )}

            {!loading && !activeWar && (
                <div style={{ background: "var(--sj-surface-low)", border: "1px solid var(--slate-700)", borderRadius: 6, padding: "0.8rem", marginTop: 10 }}>
                    <p style={{ margin: 0 }}>{clanName} is not currently in a clan war.</p>
                    <p className="hint" style={{ marginTop: 6 }}>
                        Clan Founder, Leader, or Officer can declare war from the Shinobi Council Hall → Clan Battles tab.
                        New campaigns have 24 hours of preparation, followed by 72 hours of scored battles. Four battle queues and golden-shrine bonus fights decide the winner.
                    </p>
                    <div className="menu" style={{ marginTop: 8 }}>
                        <button onClick={() => openClanBattles(character.name, setScreen)}><GameArtIcon kind="clanHall" size={17} /> Open Clan Battles</button>
                    </div>
                </div>
            )}

            {!loading && rations && (
                <section className="summary-box" style={{ marginTop: 12 }}>
                    <h4 style={{ margin: "0 0 6px" }}><GameArtIcon kind="rations" size={18} /> War Rations</h4>
                    <div className="treasury-grid">
                        <p><strong>Clan stores:</strong> {rations.held ?? "None stocked yet"}</p>
                        <p><strong>Daily war cost:</strong> {rations.burn}</p>
                        {rations.cover && <p><strong>Covers:</strong> {rations.cover}</p>}
                    </div>
                    <p className="hint" style={{ marginTop: 6, color: RATION_TONE_COLOR[rations.tone] }}>{rations.line}</p>
                    {onOpenTreasury && <div className="menu" style={{ marginTop: 6 }}>
                        <button type="button" onClick={onOpenTreasury}><GameArtIcon kind="rations" size={17} /> Open the Treasury tab</button>
                    </div>}
                </section>
            )}

            {!loading && recentEnded.length > 0 && (
                <div style={{ marginTop: 14 }}>
                    <h4 style={{ margin: "0 0 6px" }}>Recent Clan Wars</h4>
                    <div className="war-record-grid">
                        {recentEnded.map(w => {
                            const opponent = w.clans.find(c => c !== clanName) ?? "?";
                            const result = clanWarResult(w, clanName);
                            const color = result === "Victory" ? "var(--green-400)" : result === "Defeat" ? "var(--red-400)" : "var(--text-dim)";
                            const scores = w.campaignView?.scores ?? w.hp;
                            const mvp = w.mvpByClan?.[clanName];
                            return (
                                <div key={w.id} className="war-record-card">
                                    <strong style={{ color }}><GameArtIcon kind={result === "Victory" ? "crown" : result === "Defeat" ? "warning" : "roleSage"} size={17} /> {result} vs {opponent}</strong>
                                    <small>{w.campaignView ? "War Points" : "HP"} · {clanName} {(scores[clanName] ?? 0).toLocaleString()} · {opponent} {(scores[opponent] ?? 0).toLocaleString()}</small>
                                    <small>{clanBattleCount(w)} · Ended {w.endedAt ? new Date(w.endedAt).toLocaleDateString() : "—"}</small>
                                    {mvp && <small><GameArtIcon kind="crown" size={15} /> MVP: {mvp}</small>}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {activeWar && <p className="hint" style={{ marginTop: 14, fontSize: "0.78rem" }}>
                In this HP war, damage depends on the challenge. Combat ({CW_DAMAGE.pvp1v1} / {CW_DAMAGE.pvp2v2}) &gt; Pet ({CW_DAMAGE.pet1v1} / {CW_DAMAGE.pet2v2}) &gt; Chronicle Showdown ({CW_DAMAGE.tilecards}). Drive the enemy clan to 0 HP to win.
            </p>}
            <p className="hint" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>You are playing as {character.name}.</p>
        </div>
    );
}
