import { professionThresholds } from "../lib/profession-bonuses";
import { PROFESSION_MAX_RANK } from "../constants/profession";
import type { CSSProperties } from "react";
import type { Character, Profession } from "../App";
import { GameArtIcon, type GameArtIconKind } from "../components/GameArtIcon";


const LABELS: Record<Profession, string> = {
    healer: "Healer",
    vanguard: "Vanguard",
    petTamer: "Pet Tamer",
};

const ACCENTS: Record<Profession, string> = {
    healer: "var(--sj-spirit-bright)",
    vanguard: "var(--sj-warning)",
    petTamer: "var(--green-300)",
};

const ICONS: Record<Profession, GameArtIconKind> = {
    healer: "healer",
    vanguard: "vanguard",
    petTamer: "petTamer",
};

export function ProfessionRankBar({
    character,
    compact = false,
    headquarters = false,
}: {
    character: Character;
    compact?: boolean;
    headquarters?: boolean;
}) {
    if (!character.profession) return null;
    const profession = character.profession;
    const rank = Math.max(1, Math.min(PROFESSION_MAX_RANK, character.professionRank ?? 1));
    const xp = character.professionXp ?? 0;
    const thresholds = professionThresholds(profession);

    // Threshold index N is the XP required to *reach the rank after N*.
    // Rank 1 therefore starts at zero and advances at thresholds[1].
    const currentRankXp = thresholds[Math.max(0, rank - 1)] ?? 0;
    const nextRankXp = rank >= PROFESSION_MAX_RANK ? null : (thresholds[rank] ?? null);
    const xpIntoRank = Math.max(0, xp - currentRankXp);
    const xpForNextRank = nextRankXp === null ? 0 : Math.max(1, nextRankXp - currentRankXp);
    const pct = nextRankXp === null
        ? 100
        : Math.max(0, Math.min(100, Math.round((xpIntoRank / xpForNextRank) * 100)));

    const accent = ACCENTS[profession];
    const label = LABELS[profession];
    const icon = ICONS[profession];

    if (headquarters) {
        return <section className="profession-rank-card ph-rank" aria-label={`${label} profession progress`}>
            <div className="ph-rank-emblem"><span>Rank</span><strong>{String(rank).padStart(2, "0")}</strong></div>
            <div className="ph-rank-copy">
                <div className="ph-meter-label"><strong>{nextRankXp === null ? "Profession mastered" : `The path to Rank ${rank + 1}`}</strong><span>{nextRankXp === null ? "Maximum rank" : `${pct}%`}</span></div>
                <div className="profession-progress-track ph-meter" role="progressbar" aria-label={`${label} rank progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
                <div className="ph-rank-caption"><span>{xp.toLocaleString()} total XP</span><span>{nextRankXp === null ? "Continue earning XP to deepen your mastery" : `${xpIntoRank.toLocaleString()} / ${xpForNextRank.toLocaleString()} XP to next rank`}</span></div>
            </div>
        </section>;
    }

    if (compact) {
        return (
            <div className="profession-rank-compact" style={{ display: "flex", alignItems: "center", gap: 8, "--profession-accent": accent } as CSSProperties}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: accent, fontWeight: 600 }}><GameArtIcon kind={icon} size={16} /> {label}</span>
                <span className="hint" style={{ fontSize: "0.78rem" }}>
                    Rank {rank}{nextRankXp !== null && ` · ${xpIntoRank.toLocaleString()} / ${xpForNextRank.toLocaleString()} XP`}
                    {nextRankXp === null && " · MAX"}
                </span>
                <div style={{ flex: 1, height: 6, background: "rgba(148,163,184,0.2)", borderRadius: 3, overflow: "hidden", maxWidth: 200 }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: accent, transition: "width 200ms" }} />
                </div>
            </div>
        );
    }

    return (
        <section className="summary-box profession-rank-card" aria-label={`${label} profession progress`} style={{ background: "var(--sj-surface-high)", border: `1px solid color-mix(in srgb, ${accent} 33%, transparent)`, "--profession-accent": accent } as CSSProperties}>
            <div className="profession-rank-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 5, color: accent, fontSize: "1.05rem" }}><GameArtIcon kind={icon} size={20} /> {label}</strong>
                <span className="hint">
                    Rank <strong style={{ color: accent }}>{rank}</strong>
                    {rank >= PROFESSION_MAX_RANK && <span style={{ marginLeft: 6, color: accent }}>· MAX</span>}
                </span>
            </div>
            <div className="profession-rank-progress" style={{ marginTop: 8 }}>
                <div className="profession-progress-labels" style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", marginBottom: 4 }}>
                    <span className="hint">Total XP: {xp.toLocaleString()}</span>
                    {nextRankXp !== null && (
                        <span className="hint">
                            {xpIntoRank.toLocaleString()} / {xpForNextRank.toLocaleString()} to Rank {rank + 1}
                        </span>
                    )}
                </div>
                <div className="profession-progress-track" role="progressbar" aria-label={`${label} rank progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} style={{ height: 8, background: "rgba(148,163,184,0.2)", borderRadius: 4, overflow: "hidden" }}>
                    <div className="profession-progress-fill" style={{ width: `${pct}%`, height: "100%", background: accent, transition: "width 300ms" }} />
                </div>
            </div>
        </section>
    );
}
