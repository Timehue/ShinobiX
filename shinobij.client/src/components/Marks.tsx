import { DataIcon } from "./GameArtIcon";

/*
 * Tiny presentational mark / portrait components.
 *
 * Each renders an image when available and a painted fallback
 * otherwise. Pure props in, JSX out — no state, no effects, no closure
 * references to App.tsx. Extracted so they stop counting against
 * App.tsx's react-refresh warnings and can be reused independently.
 */

export function CardVisual({
    image,
    icon,
    label,
}: { image?: string; icon?: string; label: string }) {
    return image
        ? <img className="card-visual-thumb" src={image} alt={label} />
        : <span className="tile-icon"><DataIcon value={icon} size={30} /></span>;
}

export function ClanImageMark({
    image,
    name,
    frame=false,
}: { image?: string; name: string; village?: string;frame?:boolean }) {
    return image
        ? <img className={`clan-image-mark${frame?' clan-sigil-frame':''}`} src={image} alt={name} />
        : (
            <div aria-label={name} className={`clan-image-mark clan-image-fallback${frame?' clan-sigil-frame':''}`}>
                <DataIcon value="clanHall" size={30} />
            </div>
        );
}

export function LeaderPortrait({
    image,
    name,
    fallback = "?",
    fallbackImage,
}: { image?: string; name: string; fallback?: string; fallbackImage?: string }) {
    const src = image || fallbackImage;
    return src
        ? <img className="leader-portrait-img" src={src} alt={name} />
        : (
            <div className="leader-portrait-img leader-portrait-fallback" aria-label={name}>
                {fallback}
            </div>
        );
}

