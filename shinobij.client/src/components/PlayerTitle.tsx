import type { CSSProperties } from "react";
import { titleStyleColor } from "../lib/legacy";
import { TitleIcon } from "./TitleIcon";

type PlayerTitleProps = {
    title?: string;
    styleId?: string;
    icon?: string;
    className?: string;
};

export function PlayerTitle({ title, styleId, icon, className = "" }: PlayerTitleProps) {
    if (!title) return null;
    return (
        <span className={`player-title ${className}`} style={{ "--title-ink": titleStyleColor(styleId) } as CSSProperties}>
            <TitleIcon value={icon} />
            <bdi>{title}</bdi>
        </span>
    );
}
