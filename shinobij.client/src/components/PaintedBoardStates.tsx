import { useEffect, useState } from 'react';
import { districtPaintings, scenerySource } from '../lib/painted-districts';

const percent = (cells: number) => (cells / 12 * 100) + '%';

/** A distant board has its default scenery baked in. Draw only a changed repair or workplace. */
export default function PaintedBoardStates({sector}: {sector: number}) {
    const [, refresh] = useState(0);
    useEffect(() => {
        const interval = setInterval(() => refresh(n => n + 1), 5_000);
        return () => clearInterval(interval);
    }, []);
    const painting = districtPaintings.find(p => p.sector === sector);
    return <>{painting?.scenery.filter(p => p.restoration || p.workState).sort((a,b) => a.y-b.y).map(piece => {
        const source = scenerySource(piece, sector);
        if (source === piece.source) return null;
        const style = {position: 'absolute' as const, left: percent(piece.x - piece.anchorX * piece.width),
            top: percent(piece.y - piece.anchorY * piece.height), width: percent(piece.width), height: percent(piece.height)};
        return piece.crop ? <svg key={piece.source} style={style} viewBox={piece.crop.join(' ')} preserveAspectRatio="none"><image href={source} /></svg>
            : <img key={piece.source} src={source} alt="" style={style} />;
    })}</>;
}
