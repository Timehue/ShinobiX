import type { RefObject } from "react";
import type { Achievement, achievementReward } from "../constants/achievements";
import { achievementBadgeSrc } from "../lib/achievement-badge";
import { GameArtIcon } from "./GameArtIcon";
import { Modal } from "./ui/Modal";

type Props = {
    achievement: Achievement;
    unlockedAt?: number;
    locked?: boolean;
    reward?: ReturnType<typeof achievementReward>;
    returnFocusRef: RefObject<HTMLButtonElement | null>;
    onClose: () => void;
};

export function AchievementDialog({ achievement, unlockedAt, locked, reward, returnFocusRef, onClose }: Props) {
    return (
        <Modal
            open
            title={achievement.name}
            onClose={onClose}
            returnFocusRef={returnFocusRef}
            className={`achievement-detail-card${achievement.hidden ? " is-secret" : ""}${locked ? " is-locked" : ""}`}
        >
            <div className="achievement-detail-badge">
                <img
                    src={achievementBadgeSrc(achievement.id)}
                    alt=""
                    onLoad={event => { event.currentTarget.style.visibility = ""; }}
                    onError={event => { event.currentTarget.style.visibility = "hidden"; }}
                />
                <GameArtIcon className="achievement-detail-fallback" kind="crown" size={90} />
            </div>
            <p className="achievement-detail-category">
                {achievement.hidden ? "Secret · " : ""}{achievement.category}
            </p>
            <p className="achievement-detail-desc">{achievement.desc}</p>
            {reward && (
                <p className="achievement-detail-desc">
                    {reward.ryo === 0 && reward.fateShards === 0
                        ? "Recognition of your career milestone."
                        : <><strong>Reward</strong> · {reward.ryo.toLocaleString()} ryo{reward.fateShards
                            ? ` · ${reward.fateShards} Fate Shard${reward.fateShards > 1 ? "s" : ""}` : ""}</>}
                </p>
            )}
            {locked ? <p className="achievement-detail-date">Not yet earned.</p> : unlockedAt ? (
                <p className="achievement-detail-date">Unlocked {new Date(unlockedAt).toLocaleString()}</p>
            ) : null}
        </Modal>
    );
}
