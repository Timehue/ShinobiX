import type { UndergroundFloorFeature as Fixture } from '../../../../shared/underground-floor-features';
import { ground, project } from './projection';
import { fitting, fittingsURL, type SceneTheme } from './finishes';

/** Shared by all the exposed roofs. Pattern coordinates are in tiles. */
export function RoofMaterials({ id }: { id: string }) {
    return <defs>
        <linearGradient id={id + '-glaze'} x2="0" y2="1">
            <stop stopColor="#0f0b1c" />
            <stop offset=".24" stopColor="#384257" />
            <stop offset=".85" stopColor="#1b212e" />
            <stop offset="1" stopColor="#0b0b18" />
        </linearGradient>
        <linearGradient id={id + '-soot'} x2="0" y2="1">
            <stop stopColor="#090913" stopOpacity=".9" />
            <stop offset="1" stopColor="#170c15" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id + '-contact'}>
            <stop stopColor="#080511" stopOpacity=".95" />
            <stop offset=".45" stopColor="#080511" stopOpacity=".74" />
            <stop offset="1" stopColor="#060412" stopOpacity="0" />
        </radialGradient>
        <pattern id={id + '-tile'} patternUnits="userSpaceOnUse" width=".158" height=".24">
            <path fill="#09091899" d="M0 0h.07v.24H0z" />
            <path fill="none" stroke="#b0bacc" strokeOpacity=".57" strokeWidth=".011"
                d="M.019 0v.22M.094 0v.21M0 .21Q.037 .184 .079 .21T.158 .21" />
            <path fill="none" stroke="#090914" strokeWidth=".019"
                d="M.065 0v.24M0 .23Q.036 .202 .079 .23T.158 .23" />
        </pattern>
    </defs>;
}

const halls = ['entry-hall', 'watch-barracks', 'armory', 'signal-chamber', 'supply-depot', 'training-hall',
    'war-archives', 'officer-quarters', 'cistern', 'seal-workshop', 'inner-guard', 'hush-vault'];

/** Map each furnished station onto its own wall panel and floor footprint.
 * The authoritative three-cell bay bounds both the art and movement. */
export function FortressStation({ feature: f, x, north, vault, lit, theme, id }: {
    id: string; theme: SceneTheme; feature: Fixture; x: number; north: boolean; vault: boolean; lit: boolean;
}) {
    const name = !vault && f.roomId === 11 ? 'blood-altar' : halls[f.roomId];
    const height = north ? 1 : f.role === 'cistern' ? 1.9 : 1.4;
    const [a, b, c, d] = ground;
    const y = f.top + (north ? -.08 : .08);
    const depth = north ? .98 : .86, z = north ? 1.27 : .6;
    // Project the pitch into the roof plane, keeping the eave flush with
    // the lintel and the short foreground wall clear of the walkable row.
    const pitch = north ? .31 : .09, rise = -project(0, 0, pitch).y;
    const hi = -project(0, 0, z).y;
    const front = project(f.left, y + depth, z), side = project(f.left + f.span, y, z);
    const top = project(f.left, y, z + pitch), base = project(f.left, y + depth);
    const length = f.span;
    const standard = north && f.left > x && theme !== 'prison' ? fitting[theme] : undefined;
    const foot = project(f.left + length / 2, y + depth * .47, z + pitch * .58);
    const stone = '/underground/fortress-corridor-floor-v3.webp';
    const size = theme === 'siege' ? 1.18 : .94;
    const timber = vault ? '#473027' : '#311827';
    const rail = vault ? '#bf844a' : '#c7643d';
    return <g className="underground-fixture underground-built-in" data-room={f.roomId}
        data-purpose={f.purpose} data-collision={f.cells.join(',')} data-role={f.role} opacity={lit ? 1 : .57}>
        <g transform={`matrix(${ground},${base.x},${base.y})`}>
            <rect x="-.02" width={length + .06} height={north ? .25 : .1} fill={`url(#${id}-soot)`} />
        </g>
        <g transform={`matrix(${c},${d},0,${hi},${side.x},${side.y})`}>
            <path d={`M0 ${-rise / hi}L${depth} 0V1H0Z`} fill="#190f1b" stroke="#0a0811" strokeWidth=".033" />
            <rect x=".065" y=".09" width={depth - .13} height=".82" fill={timber} stroke="#805335" strokeWidth=".018" />
            {[.2, .4, .6, .8].map(k => <path key={k} d={`M.08 ${k}H${depth - .08}`} stroke="#170f1b" strokeWidth=".025" />)}
            <image href={stone} x=".045" y=".055" width={depth - .09} height=".88" opacity=".37" preserveAspectRatio="none" />
            <rect x=".15" y=".06" width=".08" height=".87" fill="#201423" stroke="#865732" strokeWidth=".013" />
            <rect x={depth - .23} y=".06" width=".08" height=".87" fill="#201423" stroke="#865732" strokeWidth=".013" />
        </g>
        <g transform={`matrix(${a},${b},0,${hi},${front.x},${front.y})`}>
            <svg className="underground-architecture-bay" width={length} height="1" viewBox={`${f.left - x} 0 ${length} ${height}`} preserveAspectRatio="none" overflow="hidden">
                <image href={`/underground/fortress-room-${name}-${north ? 'north' : 'south'}-v3.webp`} width="7" height={height} preserveAspectRatio="none" />
            </svg>
            <rect width={length} height="1" fill="none" stroke="#211118" strokeWidth=".05" />
            <rect width={length} height=".25" fill={`url(#${id}-soot)`} />
            <path d={`M-.04 .06H${length + .04}M0 .91H${length}`} stroke={rail} strokeWidth=".016" />
        </g>
        <g transform={`matrix(${a},${b},${c},${d + rise / depth},${top.x},${top.y})`}>
            <rect x="-.045" width={length + .09} height={depth} fill={`url(#${id}-glaze)`} stroke="#120f1c" strokeWidth=".051" />
            <rect x="-.045" width={length + .09} height={depth} fill={`url(#${id}-tile)`} />
            <image href={stone} width={length} height={depth} opacity=".25" preserveAspectRatio="none" />
            <rect x="-.045" width={length + .09} height={depth} fill={north ? '#4c223124' : '#110e2366'} />
            <path d={`M-.07 -.12Q-.09 .035 .31 0H${length - .31}Q${length + .09} .035 ${length + .07} -.12`}
                stroke="#121321" strokeWidth=".104" fill="none" />
            <path d={`M-.08 -.16Q-.09 -.012 .31 -.042H${length - .31}Q${length + .09} -.012 ${length + .08} -.16M-.04 ${depth}H${length + .04}`}
                stroke={rail} strokeOpacity=".84" strokeWidth=".022" fill="none" />
            {[-.05, length - .036].map(k => <g key={k}>
                <rect x={k} y="-.05" width=".086" height={depth + .08} fill="#281925" stroke="#0d0c17" strokeWidth=".016" />
                <rect x={k} width=".019" height={depth + .025} fill={rail} />
                <circle cx={k + .044} cy={depth} r=".056" stroke={rail} strokeWidth=".02" fill="#261624" />
                <circle cx={k + .044} cy={depth} r=".023" fill="#e9b96b" />
            </g>)}
        </g>
        {standard != null && <g transform={`translate(${foot.x},${foot.y})`}>
            <g transform={`matrix(${ground},0,0)`}>
                <ellipse cx=".07" rx=".7" ry=".52" fill={`url(#${id}-contact)`} />
                <path d="M-.33 -.12L-.12 -.31H.13L.33 -.1V.16L.12 .35H-.13L-.33 .16Z" stroke="#0e0a17" strokeWidth=".029" fill="#271a23" />
                <path d="M.33 -.08V.16L.12 .35V.23L.33 .05Z" fill="#140e1a" />
                <path d="M-.33 -.16L-.12 -.35H.13L.33 -.16V.08L.12 .27H-.13L-.33 .08Z" stroke={rail} strokeWidth=".017" fill="#281e26" />
                <ellipse rx=".31" ry=".29" fill={`url(#${id}-contact)`} />
            </g>
            <svg x={-size / 2} y={-size * .905} width={size} height={size}
                overflow="hidden" viewBox={`${standard % 4} ${Math.floor(standard / 4)} 1 1`}>
                <image href={fittingsURL} width="4" height="4" />
            </svg>
        </g>}
    </g>;
}
