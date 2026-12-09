/*
 * SectorMap — a single hand-painted overhead adventure map,
 * drawn full-bleed behind the 12×12
 * movement grid. The whole sector is one cohesive painted board — paths, terrain
 * features and small points of interest, no empty centre — and the orb + gameplay
 * markers render on top (the existing grid overlay is untouched).
 *
 * Unlike SectorScene (the old biome VISTA, which over-scales + Ken Burns pans), the
 * map is a BOARD: it fills the grid exactly with no pan and no over-scale, so the
 * painted layout stays aligned under the tiles. A soft edge vignette frames the
 * board and lifts the centre so the orb stays readable on the trails. The painted
 * art is smooth (image-rendering:auto), overriding the grid's pixelated default.
 *
 * Default ON for everyone; opt-out with localStorage `sectorMap.v1 = "off"` (falls
 * back to the old SectorScene vista). All layers pointer-events:none + behind the
 * tiles, so click-to-move and the avatar/markers overlays are untouched.
 */
import { lazy, Suspense, useEffect, useState } from "react";
import type { SectorDirection } from "../../../shared/sector-links";
import { RUIN_RESTORATION_BOUNDS } from "../../../shared/sector-ruin-restoration-bounds";
import { sectorRestorationPhases, standingStructureArt } from "../lib/sector-restoration-art";
import { hasPaintedBoardStates, paintedBoardPreview, recoverBoardImage } from "../lib/sector-floor-layout";

const PaintedBoardStates = lazy(() => import("./PaintedBoardStates"));

// isSectorMapEnabled moved to ./sector-map-flag so this file only exports
// components (keeps react-refresh fast-refresh clean). Importers read it there.

/** Standing road-place buildings and restored ruins on a board viewed from afar (the continuous world paints its own floor). */
function RestoredRuins({ sector }: { sector: number }) {
    const [, tick] = useState(0);
    useEffect(() => { const id = setInterval(() => tick(n => n + 1), 5_000); return () => clearInterval(id); }, []);
    const pct = (n: number) => `${n / 10.24}%`;
    const art = [...standingStructureArt(sector), ...sectorRestorationPhases(sector).map(({ id, phase }) => ({ sprite: `${phase}-${id}`, box: RUIN_RESTORATION_BOUNDS[id]! }))];
    return <>{art.map(({ sprite, box: b }) => <img key={sprite} src={`/sector-buildings/${sprite}-v1.webp`} alt="" style={{ position: "absolute", left: pct(b[0]), top: pct(b[1]), width: pct(b[2]), height: pct(b[3]) }} />)}</>;
}
export function SectorMap({ image, sector }: { image?: string; enterDirection?: SectorDirection | null; sector?: number }) {
    const painted = sector !== undefined && !!image && image === paintedBoardPreview(sector);
    return (
        <>
            <div className="sector-floor-pan" aria-hidden="true">
                {painted ? <img className="sector-map-backdrop" src={image} alt="" width="480" height="480"
                    style={{width: '100%', height: '100%', objectFit: 'cover'}} onError={e => recoverBoardImage(e.currentTarget)} />
                    : <div className="sector-map-backdrop" style={{backgroundImage: image ? `url("${image}")` : undefined}} />}
                {painted && hasPaintedBoardStates(sector) && <Suspense fallback={null}><PaintedBoardStates sector={sector} /></Suspense>}
                {!painted && !!sector && <RestoredRuins sector={sector} />}
            </div>
            <div className="sector-map-vignette" aria-hidden="true" />
        </>
    );
}
