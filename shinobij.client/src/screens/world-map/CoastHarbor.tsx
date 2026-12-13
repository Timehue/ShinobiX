// Positions are a percentage of the painting. Light sources sit in the
// painted openings, with the water response down-slope of the threshold.
const shores: Record<number, { lamps?: number[][]; wash?: number[][]; flight?: string }> = {
    101: { lamps: [[25.3, 78.6], [84.2, 78.9]], wash: [[9.3, 82, -6], [25, 94, 19]], flight: 'slip' },
    102: { wash: [[88, 8, 31]], flight: 'strand' },
    104: { lamps: [[82.3, 52.9]], wash: [[84, 88, -39], [94, 72, -49]], flight: 'shoal' },
    105: { lamps: [[66.4, 30.7]], wash: [[92, 16, 35]] },
    111: { wash: [[8, 88, 36], [23, 96, 16]] },
    116: { lamps: [[18.6, 9.4]], wash: [[13, 37, -18], [9, 49, -31], [13, 95, 34]], flight: 'quay' },
    117: { lamps: [[33.5, 18.4]], wash: [[30, 54, -4], [5, 14, -46]] },
    119: { lamps: [[74.1, 21.5]], wash: [[7, 17, -66]] },
};

function Gull() {
    return <svg viewBox="0 0 56 36">
        <g className="gull-wing-far">
            <path fill="#a3adb1" d="M24 19Q14 5 0 3L11 11 7 10 21 22Z" />
            <path fill="#494b51" d="M12 7Q8 4 0 3L11 11 7 10 13 14Z"/>
        </g>
        <path fill="#858380" d="m18 21-7 4 9-1q8 3 15-4l3-4-5-2-4 3-7 2z"/>
        <path fill="#f8eee0" d="m14 22 14-5q8-8 9 .5l-6 2-5 3-5-1Z"/>
        <path fill="#be8445" d="m36 15 5 2-5 .6z"/>
        <g className="gull-wing-near">
            <path fill="#f9f2df" d="M23 19Q41 9 44 10L56 17 44 14Q38 15 26 23Z"/>
            <path fill="#b7b7b4" d="M25 22Q40 13 44 14L50 17 43 16 26 24Z"/>
            <path fill="#423e40" d="M48 12 56 17 49 15 54 18 45 15Z"/>
        </g>
    </svg>;
}

/** The hull, work stations, people and navigation belong to the existing
 * site/quest components. These accents never receive input or map labels. */
export function CoastHarbor({ sector, landedCatch }: { sector: number; landedCatch: boolean }) {
    const shore = shores[sector];
    if (!shore) return null;
    return <div className="coast-tide" aria-hidden="true">
        {shore.lamps?.map(([x, y]) => <span className="threshold-light" key={x} style={{ left: x + '%', top: y + '%' }} />)}
        {shore.wash?.map(([x, y, angle], i) => <svg className="shore-wash" viewBox="0 0 90 24" key={x}
            style={{ left: x + '%', top: y + '%', rotate: angle + 'deg', animationDelay: -1.8 * i + 's' }}>
            <path fill="#cee6d4" d="M0 10Q22 14 31 10L37 11 47 8 70 9 86 5Q71 11 56 10L36 14 20 13Z"/>
            <path fill="#c3ddd2" d="M21 17 34 16 38 14 49 15 33 18ZM54 14 70 11 64 14ZM14 6 23 7 12 8Z"/>
        </svg>)}
        {shore.flight && <div className={'shore-flight along-' + shore.flight}>
            <Gull />
            {sector === 104 && landedCatch && <Gull />}
        </div>}
    </div>;
}
