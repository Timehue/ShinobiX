import { GameLettering } from "../components/GameLettering";
import type { CSSProperties, ReactNode } from "react";
import "../styles/index/39-civic-facilities.css";
import { FACILITY_PRESENTATION, type FacilityId } from "../lib/facility-presentation";
import { BackToVillageButton } from "./BackToVillageButton";

export type FacilityHeroMetric = {
    label: string;
    value: ReactNode;
    tone?: "default" | "good" | "warning";
};

export function FacilityHero({
    facility,
    eyebrow,
    title,
    description,
    metrics,
    tip,
    onBack,
    backLabel, compact = false,
}: {
    facility: FacilityId;
    eyebrow: string;
    title: string;
    description: string;
    metrics: FacilityHeroMetric[];
    tip?: ReactNode;
    onBack?: () => void;
    compact?: boolean; backLabel?: string;
}) {
    const back = onBack && <BackToVillageButton onClick={onBack} label={backLabel} />;
    const presentation = FACILITY_PRESENTATION[facility];
    const style = {
        "--facility-art": `url(${presentation.hero})`,
        "--facility-accent": presentation.accent,
    } as CSSProperties;

    return (
        <header
            className={`facility-hero facility-hero--${facility}${compact ? " facility-hero--compact" : ""}`}
            style={style}
        >
            <div className="facility-hero-main">
                {tip ? <div className="facility-hero-actions">{back}{tip}</div> : back}
                <div className="facility-hero-copy">
                    <p className="facility-hero-kicker">{eyebrow}</p>
                    <h2><GameLettering text={title} /></h2>
                    <p>{description}</p>
                </div>
            </div>
            <dl className="facility-hero-metrics" aria-label={`${title} overview`}>
                {metrics.map((metric) => (
                    <div key={metric.label} data-tone={metric.tone ?? "default"}>
                        <dt>{metric.label}</dt>
                        <dd>{metric.value}</dd>
                    </div>
                ))}
            </dl>
        </header>
    );
}
