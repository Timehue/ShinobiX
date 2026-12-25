import { useState } from "react";
import { DataIcon } from "./GameArtIcon";

/*
 * Tiny presentational mark / portrait components.
 *
 * Each renders an image when available and a painted fallback
 * otherwise. A broken portrait affects only the failed resource.
 */

export function CardVisual({
    image,
    icon,
    label,
}: { image?: string; icon?: string; label: string }) {
    const [failed, setFailed] = useState<string>();
    return image && failed !== image
        ? <img key={image} onError={() => setFailed(image)} className="card-visual-thumb" src={image} alt={label} />
        : <span className="tile-icon"><DataIcon value={icon} size={30} /></span>;
}

export function ClanImageMark({
    image,
    name,
    frame=false,
}: { image?: string; name: string; village?: string;frame?:boolean }) {
    const [failed, setFailed] = useState<string>();
    return image && failed !== image
        ? <img key={image} onError={() => setFailed(image)} className={`clan-image-mark${frame?' clan-sigil-frame':''}`} src={image} alt={name} />
        : (
            <div role="img" aria-label={name} className={`clan-image-mark clan-image-fallback${frame?' clan-sigil-frame':''}`}>
                <DataIcon value="clanHall" size={30} />
            </div>
        );
}

export function LeaderPortrait({
    image,
    name,
    fallback = "?",
    fallbackImage,
    pending = false,
}: { image?: string; name: string; fallback?: string; fallbackImage?: string; pending?: boolean }) {
    const [failed, setFailed] = useState<string>();
    const src = image || fallbackImage;
    return !pending && src && src !== failed
        ? <img key={src} className="leader-portrait-img" src={src} alt={name} onError={() => setFailed(src)} />
        : (
            <div role="img" className="leader-portrait-img leader-portrait-fallback" aria-label={name} aria-busy={pending}>
                {fallback}
            </div>
        );
}

