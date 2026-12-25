import type { ReactNode } from "react";
import { avatarBannerById } from "../../../shared/avatar-banners";

/** Painted fittings, one file per banner. Bump the version when the art changes. */
export const avatarBannerArt = (id: string) => `/ui/avatar-banners/${id}.webp?v=20261224`;

/** The trim sits outside the portrait's crop, preserving its art, aura and hit target. */
export function AvatarBannerFrame({ id, children, as: Frame = "div" }: { id?: string; children: ReactNode; as?: "div" | "span" }) {
    const banner = avatarBannerById(id);
    if (!banner) return <>{children}</>;
    return (
        <Frame className="avatar-banner" data-banner={banner.id}>
            {children}
            <span className="avatar-banner-trim" role="img" aria-label={`${banner.name} avatar banner`} title={banner.name}>
                <img src={avatarBannerArt(banner.id)} alt="" width={320} height={320} decoding="async" draggable={false} />
            </span>
        </Frame>
    );
}
