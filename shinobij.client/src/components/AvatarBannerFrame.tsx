import type { ReactNode } from "react";
import { avatarBannerById } from "../../../shared/avatar-banners";

const ornaments = new URL("../assets/avatar-banners.svg", import.meta.url).href;

/** The trim sits outside the portrait's crop, preserving its art, aura and hit target. */
export function AvatarBannerFrame({ id, children, as: Frame = "div" }: { id?: string; children: ReactNode; as?: "div" | "span" }) {
    const banner = avatarBannerById(id);
    if (!banner) return <>{children}</>;
    return (
        <Frame className="avatar-banner" data-banner={banner.id}>
            {children}
            <span className="avatar-banner-trim" role="img" aria-label={`${banner.name} avatar banner`} title={banner.name}>
                <svg viewBox="0 0 128 128" focusable="false" aria-hidden="true">
                    <use href={`${ornaments}#${banner.id}`} />
                </svg>
            </span>
        </Frame>
    );
}
