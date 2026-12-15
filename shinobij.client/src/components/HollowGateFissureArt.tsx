import type { HollowGateFissureState } from '../lib/hollow-gate-arena';

const veins = 'M43 26L31 23 27 16 19 17 8 8M52 40L71 34 77 26 85 27 94 18M44 64L29 59 23 63 8 56M58 73L66 67 75 69 80 60 94 57M53 83L65 93 77 91M38 46L29 47 23 40';
const chips = 'M39 36l4-5 2 4-5 9zM52 48l10-5-5 9zM30 55l7 2-3 5zM60 61l6 5-3 1zM43 73l5 4-6 3zM55 19l6-2-6 9z';

export function HollowGateFissureArt({ state, edges = '', index }: { state: HollowGateFissureState; edges?: string; index: number }) {
    const across = edges.includes('e') || edges.includes('w');
    const start = edges.includes(across ? 'w' : 'n') ? 0 : 14;
    // The south/east parapet rises in front of the last tile. Compress the
    // end of the seam into the exposed stone below the lip of the wall.
    const end = edges.includes(across ? 'e' : 's') ? 100 : across ? 60 : 55;
    const path = index % 3
        ? 'M50 0L49 14 55 21 43 26 47 30 46 35 52 40 45 49 54 53 44 64 52 68 58 73 53 83 50 100'
        : 'M50 0L42 12 47 21 43 26 54 33 52 40 38 47 44 52 40 59 44 64 52 66 49 70 58 73 53 83 50 100';
    return <span className={`hg-fissure is-${state}`} data-near={end < 100 ? across ? 'east' : 'south' : undefined} aria-hidden="true">
        <svg viewBox="0 0 100 100" fill="none" strokeLinejoin="bevel">
            <g transform={`rotate(${across ? -90 : 0} 50 50) translate(0 ${start}) scale(1 ${(end - start) / 100}) ${index % 2 ? 'translate(100) scale(-1 1)' : ''}`}>
                <path d={path} stroke="#2b1210" strokeWidth="15" opacity=".4" />
                <path d={path} stroke="#e2a15b" strokeWidth="7.5" opacity=".43" transform="translate(1.5 1)" />
                <path d={path} stroke="#100e17" strokeWidth="7" />
                <path d={chips} fill="#261819" stroke="#ad7840" strokeWidth=".8" />
                <path d={veins} stroke="#191017" strokeWidth="2.1" />
                <g className="hg-fissure-fire">
                    <path d={veins} stroke="#fb6a19" strokeWidth="1.6" />
                    <path d={path} stroke="#e43b0b" strokeWidth="6.5" />
                    <path d={path} stroke="#ffad28" strokeWidth="3.5" />
                    <path d={path} stroke="#fffac3" strokeWidth="1.8" />
                </g>
            </g>
        </svg>
    </span>;
}
