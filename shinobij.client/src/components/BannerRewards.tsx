import { useId } from "react";
import { avatarBannerById, bannerProgress, type AvatarBannerId } from "../../../shared/avatar-banners";
import type { Character } from "../types/character";
import type { Screen } from "../types/core";
import { openAvatarBanners } from "../lib/activity-spine-navigation";
import { useOwnAvatar } from "../lib/own-avatar";
import { AvatarBannerFrame } from "./AvatarBannerFrame";
import { SmallPortrait } from "./SmallPortrait";
import "../styles/banner-rewards.css";

type Props = {
    character: Character;
    ids: readonly AvatarBannerId[];
    navigate: (screen: Screen) => unknown;
};

/** Reward cards open a preview. Equipping still requires the profile action. */
export function BannerRewards({ ids, character, navigate }: Props) {
    const avatar = useOwnAvatar(character);
    const group = useId();
    return (
        <aside className="banner-rewards" aria-label="Avatar banner rewards">
            <span className="banner-rewards-label">Avatar banners</span>
            {ids.map(id => {
                const banner = avatarBannerById(id)!;
                const progress = bannerProgress(banner, character);
                const earned = progress === banner.goal;
                const state = earned ? (character.avatarBanner === id ? "Wearing" : "Earned")
                    : banner.goal > 1 ? `${progress} / ${banner.goal}` : "Locked";
                return (
                    <button key={id} className="banner-reward" type="button" data-earned={earned}
                        aria-label={`Preview ${banner.name} avatar banner · ${state}`}
                        aria-describedby={group + id} onClick={() => openAvatarBanners(navigate, id)}>
                        <AvatarBannerFrame id={id} as="span">
                            <span className="banner-token" aria-hidden="true">
                                <SmallPortrait src={avatar} name={character.accountName || character.name} />
                            </span>
                        </AvatarBannerFrame>
                        <span className="banner-reward-copy">
                            <strong>{banner.name}</strong>
                            <small>{state}</small>
                            <span id={group + id}>{banner.requirement}</span>
                        </span>
                        <span className="banner-reward-arrow" aria-hidden="true">›</span>
                    </button>
                );
            })}
        </aside>
    );
}
