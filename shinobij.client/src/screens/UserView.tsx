import { TitleIcon } from "../components/TitleIcon";
/*
 * UserView — read-only profile of another player.
 *
 * Two tabs: Overview (avatar + bloodline + elements + rank) and
 * Achievements (the subset of ACHIEVEMENTS predicates that pass for the
 * viewed character). Clicking an achievement opens a detail overlay.
 *
 * Pure leaf component — all data flows through props. Depends only on
 * extracted modules (types/, constants/achievements, lib/elements).
 *
 * Extracted from App.tsx.
 */

import { sharedAvatarFor } from "../lib/shared-avatar";
import { displayPlayerName } from "../../../shared/player-name";
import { isNpcVillage } from "../../../shared/npc-village";
import { useState, useEffect, useMemo, useRef, type CSSProperties } from "react";
import { ReportControl } from "../components/ReportControl";
import "../styles/index/25-mobile-profile-tabs.css";
import "../styles/profile-skin.css";
import type { Character, ServerPlayerSummary, PlayerRecord } from "../types/character";
import type { SavedBloodline, Jutsu } from "../types/combat";
import { type Achievement, ACHIEVEMENTS, isAchievementUnlocked } from "../constants/achievements";
import { getCharacterElements } from "../lib/elements";
import { sendStandardDuel } from "../lib/duel-challenge";
import { requestFullRoster } from "../lib/roster-delta";
import { RankBadge } from "../components/RankBadge";
import { subscribeFollowing, follow, unfollow } from "../lib/friends";
import { NindoCard } from "../components/NindoCard";
import { titleStyleColor, fetchLegacyDefinitions, eraAgeName, useLegacyAvailability, type LegacyDefView } from "../lib/legacy";
import { LegacyBadge } from "../components/LegacyBadge";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { GameArtIcon } from "../components/GameArtIcon";
import { achievementBadgeSrc } from "../lib/achievement-badge";
import { artBackdropStyle } from "../lib/card-art-backdrop";
import "../styles/art-backdrop.css";

const ELEMENT_COLORS: Record<string, string> = {
    fire: "var(--red-400)", water: "var(--sj-spirit-bright)", earth: "#d4a574", lightning: "var(--sj-gold-bright)",
    wind: "var(--green-300)", ice: "var(--sj-text-primary)", wood: "var(--green-300)", lava: "var(--sj-warning)",
    storm: "var(--sj-spirit-bright)", sand: "#e7c08b", crystal: "var(--sj-gold-bright)", shadow: "var(--sj-text-secondary)",
    light: "var(--gold-300)", dark: "var(--sj-text-secondary)",
};
const RARITY_COLORS: Record<string, string> = {
    common: "var(--text-dim)", uncommon: "var(--green-300)", rare: "var(--sj-spirit-bright)",
    epic: "var(--sj-warning)", legendary: "#e6c477", mythic: "var(--red-300)",
};
const PROFESSION_LABEL: Record<string, string> = {
    healer: "Healer", vanguard: "Vanguard", petTamer: "Pet Tamer",
};
const elementColor = (el: string) => ELEMENT_COLORS[el.toLowerCase()] ?? "var(--slate-300)";
const rarityColor = (r: string) => RARITY_COLORS[(r ?? "").toLowerCase()] ?? "var(--text-dim)";
function chipStyle(accent: string): CSSProperties {
    return {
        display: "inline-flex", alignItems: "center", gap: 4,
        background: `color-mix(in srgb, ${accent} 12%, transparent)`, color: accent, border: `1px solid color-mix(in srgb, ${accent} 33%, transparent)`,
        borderRadius: 999, padding: "4px 10px", fontSize: "0.82rem", fontWeight: 600,
    };
}

export function UserView({
    viewingName,
    viewerCharacter,
    allServerPlayers,
    playerRoster,
    savedBloodlines,
    creatorJutsus,
    sharedImages,
    onMessage,
    onBack,
}: {
    viewingName: string;
    viewerCharacter: Character;
    allServerPlayers: ServerPlayerSummary[];
    playerRoster: PlayerRecord[];
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    sharedImages: Record<string, string>;
    onMessage: () => void;
    onBack: () => void;
}) {
    const legacyAvailable = useLegacyAvailability();
    const lower = viewingName.toLowerCase();
    const rosterEntry = playerRoster.find(p => p.name.toLowerCase() === lower);
    const serverEntry = allServerPlayers.find(p => p.name.toLowerCase() === lower);
    const viewedCharacter: Character | null = rosterEntry?.character ?? serverEntry?.character ?? null;
    // The first roster holds only players active this week; an older one comes with the full list.
    useEffect(() => { if (!viewedCharacter) requestFullRoster(); }, [viewedCharacter]);

    const [tab, setTab] = useState<'overview' | 'achievements'>('overview');
    const followInFlight = useRef(false);
    const [followBusy, setFollowBusy] = useState(false);
    const [followError, setFollowError] = useState<string | null>(null);
    const [selectedAchievement, setSelectedAchievement] = useState<Achievement | null>(null);

    useEffect(() => {
        if (!selectedAchievement) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSelectedAchievement(null); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedAchievement]);

    const [following, setFollowing] = useState<string[]>([]);
    const [challengeBusy, setChallengeBusy] = useState(false);
    useEffect(() => subscribeFollowing(viewerCharacter.name, setFollowing), [viewerCharacter.name]);

    // The viewed player's Legacy (public prestige — depth-audit finding: an
    // identity system only the owner could see). Resolves rank-free identity
    // presentation from the public definitions endpoint; null while flag-off.
    // A stale def never renders: the chip below also checks the def's id
    // against the currently viewed legacy, so no synchronous reset is needed.
    const [viewedLegacyDef, setViewedLegacyDef] = useState<LegacyDefView | null>(null);
    const viewedLegacyId = viewedCharacter?.legacy?.legacyId ?? null;
    useEffect(() => {
        if (!legacyAvailable || !viewedLegacyId) return;
        let alive = true;
        void fetchLegacyDefinitions().then(d => {
            if (alive) setViewedLegacyDef(d?.legacies.find(l => l.id === viewedLegacyId) ?? null);
        });
        return () => { alive = false; };
    }, [legacyAvailable, viewedLegacyId]);

    // ~140 predicates over the VIEWED player's character. That object comes from
    // the roster/server lists, so its reference only changes when they refresh,
    // while this screen re-renders every second with the viewer's idle regen.
    // `isAchievementUnlocked` reads nothing but its two arguments.
    const unlockedAchievements = useMemo(
        () => viewedCharacter ? ACHIEVEMENTS.filter(a => isAchievementUnlocked(viewedCharacter, a)) : [],
        [viewedCharacter],
    );

    if (!viewedCharacter) {
        return (
            <div className="card profile-page-card">
                <div className="profile-page-header"><div>
                    <h2>{displayPlayerName(viewingName)}</h2>
                    <p role="status">This shinobi's profile is not on the village roster yet. The roster refreshes every minute, and this page will fill in on its own when it arrives.</p>
                </div></div>
                <button className="back-btn" onClick={onBack}>Back</button>
            </div>
        );
    }

    const equippedBloodline = savedBloodlines.find(b => b.id === viewedCharacter.equippedBloodlineId);
    const ownedElements = getCharacterElements(viewedCharacter);
    const sharedAvatar = sharedAvatarFor(sharedImages, viewingName);
    const avatar = sharedAvatar || viewedCharacter.avatarImage || "";

    const isSelf = lower === viewerCharacter.name.toLowerCase();
    const isFollowed = following.some(f => f.toLowerCase() === lower);
    async function toggleFollow() {
        if (followInFlight.current) return;
        followInFlight.current = true;
        setFollowBusy(true);
        setFollowError(null);
        try {
            if (isFollowed) await unfollow(viewerCharacter.name, viewingName);
            else await follow(viewerCharacter.name, viewingName);
        } catch (cause) {
            setFollowError(cause instanceof Error ? cause.message : 'Could not update Following. Try again.');
        } finally {
            followInFlight.current = false;
            setFollowBusy(false);
        }
    }
    async function sendChallenge() {
        if (challengeBusy) return;
        setChallengeBusy(true);
        const r = await sendStandardDuel({ character: viewerCharacter, opponentName: viewingName, savedBloodlines, creatorJutsus });
        setChallengeBusy(false);
        alert(r.ok ? `Challenge sent to ${displayPlayerName(viewingName)}.` : (r.error ?? "Challenge could not be sent."));
    }

    const shownBloodline = viewedCharacter.publicBloodline;
    const bloodlineName = equippedBloodline?.name || shownBloodline?.name || viewedCharacter.bloodline;
    const storyTitle = viewedCharacter.storyTitle;
    const professionLabel = viewedCharacter.profession ? PROFESSION_LABEL[viewedCharacter.profession] : "";
    const professionArt = viewedCharacter.profession === "healer" ? "healer" : viewedCharacter.profession === "vanguard" ? "vanguard" : viewedCharacter.profession === "petTamer" ? "petTamer" : null;
    const pets = viewedCharacter.pets ?? [];
    const metrics: { label: string; value: string | number }[] = [
        { label: "Ranked Rating", value: viewedCharacter.rankedRating ?? 0 },
        { label: "PvP Kills", value: viewedCharacter.totalPvpKills ?? 0 },
        { label: "Battle Tower", value: (viewedCharacter.battleTowerBestFloor ?? 0) > 0 ? `Floor ${viewedCharacter.battleTowerBestFloor}` : "—" },
        { label: "Pets", value: pets.length },
    ];
    if (((viewedCharacter.rankedWins ?? 0) + (viewedCharacter.rankedLosses ?? 0)) > 0)
        metrics.push({ label: "Ranked W/L", value: `${viewedCharacter.rankedWins ?? 0}–${viewedCharacter.rankedLosses ?? 0}` });
    if ((viewedCharacter.warsWon ?? 0) > 0) metrics.push({ label: "Wars Won", value: viewedCharacter.warsWon ?? 0 });
    if ((viewedCharacter.totalVillageRaids ?? 0) > 0) metrics.push({ label: "Village Raids", value: viewedCharacter.totalVillageRaids ?? 0 });
    if ((viewedCharacter.totalTournamentsCompleted ?? 0) > 0) metrics.push({ label: "Tournaments", value: viewedCharacter.totalTournamentsCompleted ?? 0 });
    if ((viewedCharacter.loginStreak ?? 0) > 0) metrics.push({ label: "Login Streak", value: `${viewedCharacter.loginStreak}d` });

    return (
        <div className="card profile-page-card">
            <nav className="profile-mobile-tabs">
                {([
                    { id: 'overview',     label: 'Profile' },
                    { id: 'achievements', label: 'Achievements' },
                ] as const).map(({ id, label }) => (
                    <button
                        key={id}
                        className={`pmtab${tab === id ? ' pmtab-active' : ''}`}
                        onClick={() => setTab(id)}
                    >{id === "overview" ? <><GameArtIcon kind="vitality" size={16} /> {label}</> : <><GameArtIcon kind="crown" size={16} /> {label}</>}</button>
                ))}
            </nav>

            {/* ── Overview ─────────────────────────────── */}
            <div className={tab !== 'overview' ? 'profile-tab-hidden' : ''}>
                <div className="profile-page-header">
                    <div>
                        <h2>{viewedCharacter.accountName || viewedCharacter.name}</h2>
                        <p>Viewing another shinobi's profile.</p>
                    </div>
                    <button className="back-btn" onClick={onBack}>Back</button>
                </div>

                {!isSelf && (
                    <div className="profile-actions">
                        {/* Cinderhold shinobi are met only in the field: no message, challenge, follow or report (owner 2026-11-10: say so plainly). */}
                        {isNpcVillage(viewedCharacter.village) && <p role="note" style={{ margin: 0, alignSelf: "center" }}>You can't challenge or follow NPCs.</p>}
                        {!isNpcVillage(viewedCharacter.village) && <>
                        <button className="profile-action-btn" onClick={onMessage}><GameArtIcon kind="scroll" size={16} /> Message</button>
                        <button className="profile-action-btn" disabled={challengeBusy} onClick={() => void sendChallenge()}>
                            {challengeBusy ? "Sending…" : <><GameArtIcon kind="attack" size={16} /> Challenge</>}
                        </button>
                        <button
                            className={`profile-action-btn${isFollowed ? " following" : ""}`}
                            disabled={followBusy}
                            onClick={() => void toggleFollow()}
                        >{isFollowed ? "★ Following" : "☆ Follow"}</button>
                        <ReportControl targetType="player" targetName={viewingName} context="profile" style={{ alignSelf: "center", marginLeft: 2 }} />
                        </>}
                    </div>
                )}

                {followError && <p role="status">{followError}</p>}
                <section className="profile-build-panel" style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
                    {/* A rounded square, the same shape as the player's own picture in the
                        side panel (.left-profile-avatar). Avatars are uploaded square, and a
                        circle cut off their corners. */}
                    <div
                        className={`art-backdrop user-view-avatar${(viewedCharacter.legacy?.stage ?? 0) >= 2 ? ` legacy-aura-s${Math.min(5, viewedCharacter.legacy!.stage)}` : ""}`}
                        style={{ ...artBackdropStyle(avatar), width: 110, height: 110, borderRadius: 12, border: "3px solid var(--gold)", boxShadow: "0 0 0 3px rgba(230, 196, 119, 0.15)", overflow: "hidden", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.3)" }}
                    >
                        {avatar
                            ? <img src={avatar} alt={viewedCharacter.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                            : <span style={{ fontSize: "2rem", fontWeight: 700, color: "var(--gold)" }}>{viewedCharacter.name.slice(0, 2).toUpperCase()}</span>}
                    </div>
                    <div style={{ flex: 1, minWidth: 240 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <span style={{ fontSize: "1.7rem", fontWeight: 700, color: "var(--sj-text-primary)" }}>{viewedCharacter.accountName || viewedCharacter.name}</span>
                            {viewedCharacter.customTitle && (
                                <span style={{ color: viewedCharacter.customTitleStyle ? titleStyleColor(viewedCharacter.customTitleStyle) : "var(--gold)", fontWeight: 700, fontSize: "0.95rem" }}>
                                    «<TitleIcon value={viewedCharacter.customTitleIcon} />{viewedCharacter.customTitle}»
                                </span>
                            )}
                            {((viewedCharacter.rankedWins ?? 0) + (viewedCharacter.rankedLosses ?? 0)) > 0 && (
                                <RankBadge rating={viewedCharacter.rankedRating ?? 1000} showRating />
                            )}
                        </div>
                        <div style={{ color: "var(--text-dim)", marginTop: 4, fontSize: "0.95rem" }}>
                            {viewedCharacter.village} · {viewedCharacter.rankTitle} · Lv {viewedCharacter.level}/100
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                            {storyTitle && <span style={chipStyle("var(--gold)")}>{storyTitle}</span>}
                            <span style={chipStyle("var(--sj-text-secondary)")}><GameArtIcon kind="fateShard" size={15} /> {bloodlineName}</span>
                            {ownedElements.map((el) => <span key={el} style={chipStyle(elementColor(el))}>{el}</span>)}
                            {viewedCharacter.clan && <span style={chipStyle("var(--gold)")}><GameArtIcon kind="clanHall" size={15} /> {viewedCharacter.clan}{viewedCharacter.clanFounder ? " · Leader" : ""}</span>}
                            {professionLabel && <span style={chipStyle("var(--cyan)")}>{professionArt && <GameArtIcon kind={professionArt} size={15} />} {professionLabel}{viewedCharacter.professionRank ? ` · R${viewedCharacter.professionRank}` : ""}</span>}
                        </div>
                        {shownBloodline?.lore && <p className="hint"><i>{shownBloodline.lore}</i></p>}
                    </div>
                </section>

                {/* Legacy hero band — the viewed player's earned identity path, a
                    dedicated showcase (not a lost inline pill). Sits inside the
                    strict id-match guard, so flag-off (definitions 404 → null def)
                    renders nothing and stays byte-identical. Rank is owner-only:
                    name/title/flavor/era/stage only, single violet accent. */}
                {legacyAvailable && viewedCharacter.legacy && viewedCharacter.legacy.stage >= 2 && viewedLegacyDef && viewedLegacyDef.id === viewedCharacter.legacy.legacyId && (() => {
                    const L = viewedCharacter.legacy;
                    const roman = ["", "I", "II", "III", "IV", "V"][L.stage] ?? L.stage;
                    const earnedTitle = L.titles?.[L.titles.length - 1] ?? null;
                    const era = eraAgeName(L.eraBorn);
                    return (
                        <section style={{ marginTop: 12, borderRadius: 12, overflow: "hidden", border: "1px solid rgba(192,132,252,.35)" }}>
                            <div style={{ padding: "12px 14px", background: "var(--sj-surface-high)", display: "flex", gap: 12, alignItems: "center" }}>
                                <LegacyBadge badge={viewedLegacyDef.badge} name={viewedLegacyDef.name} size={54} stage={L.stage} />
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: ".6rem", letterSpacing: ".1em", textTransform: "uppercase", color: "var(--sj-warning)" }}><GameArtIcon kind="fateShard" size={15} /> Legacy</div>
                                    <b style={{ fontSize: "1.05rem", color: "var(--sj-gold-bright)" }}>{viewedLegacyDef.name}</b>
                                    <div style={{ fontSize: ".76rem", color: "var(--slate-300)" }}>
                                        Stage {roman}{earnedTitle ? ` · «${earnedTitle}»` : ""}
                                    </div>
                                </div>
                            </div>
                            <div style={{ padding: "10px 14px" }}>
                                <p style={{ margin: 0, fontSize: ".78rem", color: "var(--slate-300)", fontStyle: "italic" }}>{viewedLegacyDef.flavor}</p>
                                {era && <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "var(--sj-gold-bright)" }}><GameArtIcon kind="scroll" size={14} /> Taken up in {era}.</p>}
                            </div>
                        </section>
                    );
                })()}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginTop: 12 }}>
                    {metrics.map((m) => (
                        <div key={m.label} style={{ background: "rgba(15,23,42,0.7)", border: "1px solid rgba(230, 196, 119, 0.18)", borderRadius: 10, padding: "12px 14px" }}>
                            <div style={{ color: "var(--text-dim)", fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>{m.label}</div>
                            <div style={{ color: "var(--sj-text-primary)", fontSize: "1.3rem", fontWeight: 700, marginTop: 2 }}>{m.value}</div>
                        </div>
                    ))}
                </div>

                {pets.length > 0 && (
                    <section className="profile-build-panel" style={{ marginTop: 12 }}>
                        <h3 style={{ margin: "0 0 10px" }}>Pets</h3>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
                            {pets.slice(0, 8).map((p) => {
                                const petImg = petCardImage(p, sharedImages);
                                return (
                                    <div key={String(p.id)} className={petVisualVariantClass(p)} style={{ display: "flex", gap: 10, alignItems: "center", background: "rgba(15,23,42,0.7)", border: `1px solid ${rarityColor(p.rarity)}55`, borderRadius: 10, padding: 8 }}>
                                        <div style={{ width: 44, height: 44, borderRadius: 8, overflow: "hidden", flexShrink: 0, background: "rgba(0,0,0,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                            {petImg ? <img src={petImg} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <GameArtIcon kind="petTamer" size={28} />}
                                        </div>
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ color: "var(--sj-text-primary)", fontWeight: 600, fontSize: "0.9rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                                            <div style={{ color: rarityColor(p.rarity), fontSize: "0.76rem", textTransform: "capitalize" }}>{p.rarity} · Lv {p.level}{p.element ? ` · ${p.element}` : ""}</div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                )}

                <NindoCard nindo={viewedCharacter.nindo} nindoBg={viewedCharacter.nindoBg} ownerName={viewedCharacter.name} />
            </div>

            {/* ── Achievements ─────────────────────────── */}
            <div className={tab !== 'achievements' ? 'profile-tab-hidden' : ''}>
                <section className="achievements-panel">
                    <div className="achievements-heading">
                        <h3>Achievements</h3>
                        <span className="achievements-count">
                            {unlockedAchievements.length}/{ACHIEVEMENTS.length} unlocked
                        </span>
                    </div>
                    {(() => {
                        const unlocked = unlockedAchievements;
                        if (unlocked.length === 0) {
                            return <p className="hint">This shinobi hasn't unlocked any achievements yet.</p>;
                        }
                        return (
                            <div className="achievements-grid">
                                {unlocked.map(a => {
                                    const unlockedAt = viewedCharacter.achievementUnlockedAt?.[a.id];
                                    const unlockedAtLabel = unlockedAt ? new Date(unlockedAt).toLocaleDateString() : null;
                                    const classes = [
                                        "achievement-badge",
                                        "unlocked",
                                        a.hidden ? "is-secret" : "",
                                    ].filter(Boolean).join(" ");
                                    return (
                                        <button
                                            key={a.id}
                                            type="button"
                                            className={classes}
                                            onClick={() => setSelectedAchievement(a)}
                                            title={`${a.name}: click for details`}
                                        >
                                            <div className="achievement-icon">
                                                {/* The image guard retries a failed badge; if the retry
                                                    loads, undo the hide so the art covers the fallback again. */}
                                                <img
                                                    src={achievementBadgeSrc(a.id)}
                                                    alt=""
                                                    onLoad={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = ""; }}
                                                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
                                                />
                                                <GameArtIcon className="achievement-emoji" kind="crown" size={26} />
                                            </div>
                                            <div className="achievement-meta">
                                                <strong>{a.name}</strong>
                                                <small>{a.desc}</small>
                                                {unlockedAtLabel && <small className="achievement-unlocked-at">Unlocked {unlockedAtLabel}</small>}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        );
                    })()}
                </section>
            </div>

            {selectedAchievement && (
                <div className="achievement-detail-overlay" onClick={() => setSelectedAchievement(null)}>
                    <div
                        className={`achievement-detail-card ${selectedAchievement.hidden ? "is-secret" : ""}`}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            className="achievement-detail-close"
                            type="button"
                            onClick={() => setSelectedAchievement(null)}
                            aria-label="Close"
                        >×</button>
                        <div className="achievement-detail-badge">
                            <img
                                src={achievementBadgeSrc(selectedAchievement.id)}
                                alt=""
                                onLoad={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = ""; }}
                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
                            />
                            <GameArtIcon className="achievement-detail-fallback" kind="crown" size={90} />
                        </div>
                        <p className="achievement-detail-category">
                            {selectedAchievement.hidden ? "Secret · " : ""}{selectedAchievement.category}
                        </p>
                        <h2 className="achievement-detail-name">{selectedAchievement.name}</h2>
                        <p className="achievement-detail-desc">{selectedAchievement.desc}</p>
                        {(() => {
                            const at = viewedCharacter.achievementUnlockedAt?.[selectedAchievement.id];
                            return at ? (
                                <p className="achievement-detail-date">
                                    Unlocked {new Date(at).toLocaleString()}
                                </p>
                            ) : null;
                        })()}
                    </div>
                </div>
            )}
        </div>
    );
}
