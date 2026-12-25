import { useEffect, useRef, useState } from "react";
import { AVATAR_BANNERS, avatarBannerById, bannerProgress, type AvatarBannerId } from "../../../shared/avatar-banners";
import type { Character } from "../types/character";
import { AvatarBannerFrame } from "./AvatarBannerFrame";
import { GameArtIcon } from "./GameArtIcon";
import { PlayerTitle } from "./PlayerTitle";
import { SmallPortrait } from "./SmallPortrait";
import "../styles/profile-ornaments.css";

type Props = {
    character: Character;
    avatarSrc?: string;
    busy: boolean;
    reveal: boolean;
    preview?: AvatarBannerId;
    onEquip: (id: AvatarBannerId | "") => Promise<boolean>;
};

export function AvatarBannerCollection({ character, avatarSrc, busy, reveal, preview, onEquip }: Props) {
    const worn = avatarBannerById(character.avatarBanner);
    const details = useRef<HTMLDetailsElement>(null);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!reveal || !details.current) return;
        details.current.open = true;
        const frame = requestAnimationFrame(() => {
            details.current?.querySelector("summary")?.focus({ preventScroll: true });
            details.current?.scrollIntoView({ block: "start" });
        });
        return () => cancelAnimationFrame(frame);
    }, [reveal]);
    const [picked, setPicked] = useState(() => avatarBannerById(preview) ?? worn ?? AVATAR_BANNERS[0]);
    const [notice, setNotice] = useState("");
    const name = character.accountName || character.name;
    const unlocked = AVATAR_BANNERS.filter(banner => bannerProgress(banner, character) === banner.goal);
    const progress = bannerProgress(picked, character);
    const active = picked.id === worn?.id;
    const available = progress === picked.goal;

    async function apply(id: AvatarBannerId | "") {
        setNotice("");
        if (await onEquip(id)) {
            setNotice(id ? `Now wearing ${picked.name}.` : "Banner removed.");
        }
    }

    return (
        <details ref={details} className="summary-box banner-collection" onToggle={event => setOpen(event.currentTarget.open)}>
            <summary>
                <GameArtIcon kind="clanNotices" size={28} />
                <span><strong>Avatar Banners</strong><small>{worn?.name ?? "No banner worn"}</small></span>
                <span className="banner-count">{unlocked.length} / {AVATAR_BANNERS.length} earned</span>
            </summary>
            {open && (
                <div className="banner-drawer">
                    <div className="banner-preview">
                        <AvatarBannerFrame id={picked.id}>
                            <div className="banner-portrait" role="img" aria-label={`${name} preview`}>
                                <SmallPortrait src={avatarSrc} name={name} />
                            </div>
                        </AvatarBannerFrame>
                        <div className="banner-preview-copy" aria-live="polite" aria-atomic="true">
                            <small>{picked.group} · {active ? "Wearing" : available ? "Earned" : "Locked"}</small>
                            <h3>{picked.name}</h3>
                            <p>{picked.requirement}{picked.goal > 1 && <b> {progress} / {picked.goal}</b>}</p>
                            <PlayerTitle title={character.customTitle} styleId={character.customTitleStyle} icon={character.customTitleIcon} />
                        </div>
                    </div>
                    <div className="banner-choices" role="group" aria-label="Preview a banner">
                        {AVATAR_BANNERS.map(banner => {
                            const earned = unlocked.includes(banner);
                            const wearing = worn?.id === banner.id;
                            const state = wearing ? "Wearing" : earned ? "Earned" : "Locked";
                            return (
                                <button
                                    type="button" key={banner.id} className="banner-choice"
                                    aria-pressed={banner.id === picked.id}
                                    aria-label={`${banner.name} · ${state}`}
                                    data-earned={earned} data-worn={wearing}
                                    title={`${banner.name} · ${banner.requirement}`}
                                    onClick={() => { setPicked(banner); setNotice(""); }}
                                    disabled={busy}
                                >
                                    <AvatarBannerFrame id={banner.id}>
                                        <span className="banner-choice-center">
                                            {wearing ? "✓" : earned ? "◆" : (
                                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                                    <rect x="5" y="10" width="14" height="11" rx="2" />
                                                    <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                                                </svg>
                                            )}
                                        </span>
                                    </AvatarBannerFrame>
                                    <span className="banner-choice-name">{banner.name}</span>
                                </button>
                            );
                        })}
                    </div>
                    <div className="banner-actions">
                        <button type="button" className="banner-equip" disabled={busy || !available || active} onClick={() => void apply(picked.id)}>
                            {active ? "Equipped" : available ? "Equip banner" : "Locked"}
                        </button>
                        {worn && <button type="button" className="banner-remove" disabled={busy} onClick={() => void apply("")}>Remove banner</button>}
                        <span role="status">{notice || "Free to wear. Visible in the tavern and on your profile."}</span>
                    </div>
                </div>
            )}
        </details>
    );
}
