import { memo, useMemo } from "react";
import { displayPlayerName } from "../../../shared/player-name";
import type { TavernMessage } from "../types/pvp-ui";
import { AvatarBannerFrame } from "./AvatarBannerFrame";
import { SmallPortrait } from "./SmallPortrait";
import { PlayerTitle } from "./PlayerTitle";
import { ReportControl } from "./ReportControl";
import { GiCrown, GiLaurelCrown } from "./icons/LightweightGameIcons";
import { GameArtIcon } from "./GameArtIcon";

const STAGE_ROMAN = ["", "I", "II", "III", "IV", "V"];

type Props = {
    message: TavernMessage;
    timeFormat: Intl.DateTimeFormat;
    avatar?: string;
    banner?: string;
    level?: number;
    rank?: string;
    title?: string;
    styleId?: string;
    icon?: string;
    mine: boolean;
    kage?: string;
    onViewProfile?: (name: string) => void;
    onReply: (message: TavernMessage) => void;
};

/** Pass only the visible identity fields. Regen, roster refreshes and a new
 * save object for this character shouldn't repaint a whole conversation. */
export const TavernLine = memo(function TavernLine({
    message, timeFormat, avatar, banner, level, rank, title, styleId, icon, mine, kage, onViewProfile, onReply,
}: Props) {
    const { ts, author, system, text, replyTo, legacyStage } = message;
    const name = displayPlayerName(author);
    const sentTime = useMemo(() => {
        const sentAt = new Date(ts);
        return Number.isNaN(sentAt.getTime()) ? "—" : timeFormat.format(sentAt);
    }, [ts, timeFormat]);
    const profile = !system && onViewProfile;
    const portrait = system ? <GameArtIcon kind="clanNotices" size={36} /> :
        <SmallPortrait src={avatar} name={name} />;

    return (
        <article className={`tavern-message${mine ? " tavern-mine" : ""}${system ? " tavern-herald" : ""}`}>
            <div className="tavern-avatar-col">
                <AvatarBannerFrame id={system ? undefined : banner}>
                    {profile ? (
                        <button type="button" className="tavern-avatar" onClick={() => profile(author)}
                            aria-label={`View ${name}'s profile`}>{portrait}</button>
                    ) : <div className="tavern-avatar">{portrait}</div>}
                </AvatarBannerFrame>
                {level != null && !system && <span className="tavern-level-badge">Lv {level}</span>}
                <span className="tavern-time tavern-time-small">{sentTime}</span>
            </div>
            <div className="tavern-body">
                <div className="tavern-meta">
                    <div className="tavern-byline">
                        {profile ? (
                            <button type="button" className="tavern-author" onClick={() => profile(author)}>{name}</button>
                        ) : <span className="tavern-author">{name}</span>}
                        {kage && <span className="tavern-kage" title={`${kage} Kage`}><GiCrown aria-hidden="true" /> Kage</span>}
                        {rank && !system && <span className="tavern-rank">{rank}</span>}
                        {/* Only a message stamped by the server can show a Legacy stage. */}
                        {legacyStage != null && legacyStage >= 2 && (
                            <span className="tavern-legacy" title={`Legacy Stage ${STAGE_ROMAN[legacyStage] ?? legacyStage}`}>
                                <GiLaurelCrown aria-hidden="true" /> {STAGE_ROMAN[legacyStage] ?? legacyStage}
                            </span>
                        )}
                    </div>
                    <div className="tavern-actions">
                        <span className="tavern-time">{sentTime}</span>
                        <button type="button" className="tavern-reply-btn" onClick={() => onReply(message)} aria-label={`Reply to ${name}`}>
                            <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
                                <path d="M8 3 2 9l6 6v-4c5 0 8 1 10 5 0-6-3-9-10-9Z" />
                            </svg>
                            <span>Reply</span>
                        </button>
                        {!mine && !system && (
                            <ReportControl targetType="message" targetName={author} targetId={String(ts)} context="village-chat" />
                        )}
                    </div>
                    {!system && <PlayerTitle className="tavern-custom-title" title={title} styleId={styleId} icon={icon} />}
                </div>
                {replyTo && (
                    <div className="tavern-quote">
                        <span className="tavern-quote-author">↩ {displayPlayerName(replyTo.author)}</span>
                        <span className="tavern-quote-text">{replyTo.text}</span>
                    </div>
                )}
                <p className="tavern-text">{text}</p>
            </div>
        </article>
    );
});
