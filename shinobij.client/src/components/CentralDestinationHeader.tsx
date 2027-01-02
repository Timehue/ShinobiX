import { GameLettering } from "../components/GameLettering";
import type { CSSProperties, ReactNode } from "react";
import "../styles/central-skin.css";

type CentralDestinationHeaderProps = {
    art?: string;
    backLabel?: string;
    backDisabled?: boolean;
    eyebrow: string;
    icon: ReactNode;
    onBack: () => void;
    statusLabel?: string;
    statusValue?: ReactNode;
    subtitle: string;
    title: string;
    tone?: "azure" | "gold" | "violet" | "crimson";
};

export function CentralDestinationHeader({
    art,
    backLabel = "Central",
    backDisabled,
    eyebrow,
    icon,
    onBack,
    statusLabel,
    statusValue,
    subtitle,
    title,
    tone = "gold",
}: CentralDestinationHeaderProps) {
    const style = art
        ? ({ "--destination-art": `url(${art})` } as CSSProperties)
        : undefined;

    return (
        <header className={`central-destination-header${art ? " has-art" : ""}`} data-tone={tone} style={style}>
            <button type="button" className="central-destination-back" disabled={backDisabled} onClick={onBack}
                aria-label={/^(?:Back\b|Return to )/.test(backLabel) ? undefined : `Return to ${backLabel}`}>
                <span aria-hidden="true">←</span>
                <span>{backLabel}</span>
            </button>

            <div className="central-destination-identity">
                <span className="central-destination-icon" aria-hidden="true">{icon}</span>
                <div className="central-destination-copy">
                    <span className="central-destination-eyebrow">{eyebrow}</span>
                    <h2><GameLettering text={title} /></h2>
                    <p>{subtitle}</p>
                </div>
            </div>

            {statusLabel && (
                <div className="central-destination-status">
                    <span>{statusLabel}</span>
                    <strong>{statusValue}</strong>
                </div>
            )}
        </header>
    );
}
