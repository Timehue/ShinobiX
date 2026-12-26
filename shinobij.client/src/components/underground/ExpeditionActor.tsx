import { useId, useState, type CSSProperties } from 'react';
import { restClips, runningClips, strideClips, twoViews } from './actor-motion';
import revisions from '../../data/expedition-cast.json' with { type: 'json' };
import './expedition-actor.css';

function rhythm(seed: string) {
    let n = 0;
    for (let i = 0; i < seed.length; ++i) n = (n * 31 + seed.charCodeAt(i)) >>> 0;
    return { '--rest-time': (2800 + n % 1350) + 'ms', '--rest-phase': -(n % 2700) + 'ms' } as CSSProperties;
}

/**
 * Some paintings have warm highlights on both sides of the silhouette. Use
 * the alpha of the active pose to isolate the outer edge. The matrix selects
 * yellow highlights by their excess of red and green over blue, and gives
 * only those pixels a neutral shade. The final composite keeps the original
 * coverage, so fine hair stays sharp and no light spills beyond the figure.
 */
function SilhouetteInk({ id }: { id: string }) {
    return <svg width="0" height="0" focusable="false" style={{ position: 'absolute' }}>
        <defs>
            <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
                <feGaussianBlur in="SourceAlpha" stdDeviation="1.75" />
                <feComponentTransfer result="edge">
                    <feFuncA type="linear" slope="-4" intercept="4" />
                </feComponentTransfer>
                <feColorMatrix in="SourceGraphic" values="
                    .27 .30  .12 0  0
                    .18 .41  .09 0  0
                    .15 .28  .26 0  0
                    .60 4.2 -4.8 0 -.23" />
                <feComposite in2="edge" operator="in" />
                <feComposite in2="SourceGraphic" operator="atop" />
            </filter>
        </defs>
    </svg>;
}

/** Keep the other gait loaded while the player can change pace. Even on a
 * slow link, switching back uses the very same image and its ready state. */
function StrideSheet({ src, gait, active }: { src: string; gait?: 'run' | 'walk'; active: boolean }) {
    const [ready, setReady] = useState(false);
    return <img className={active ? ready ? 'actor-stride stride-ready' : 'actor-stride' : 'actor-spare'}
        style={active ? undefined : { display: 'none' }} data-run={gait === 'run' || undefined}
        data-walk={gait === 'walk' || undefined} data-ready={ready || undefined}
        src={src} draggable={false} alt="" decoding="async" onLoad={() => setReady(true)} />;
}

/**
 * A pose strip, bottom centre registered at the walking origin. Its sibling
 * still is kept until the strip has loaded. A fitted model, when present, owns
 * the entire pose. A missing or unknown clip never hides the original artwork.
 */
export function ExpeditionActor({ kind, seed = '', right, away, travel = false, gait = 'run', changeGait = false }: {
    kind: string; seed?: string; right?: boolean; away?: boolean; travel?: boolean; gait?: 'walk' | 'run'; changeGait?: boolean;
}) {
    const [painted, setPainted] = useState('');
    const inkId = useId();
    if (!restClips.has(kind)) return null;
    const figure = kind !== 'blood-altar' && kind !== 'vault-seal';
    const file = '/underground/actors/' + kind;
    const version = Object.hasOwn(revisions, kind) ? '?v=' + revisions[kind as keyof typeof revisions] : '';
    const ready = painted === kind;
    const runner = runningClips.has(kind);
    const walk = gait === 'walk' && runner;
    return <span className={ready ? 'expedition-actor pose-ready' : 'expedition-actor'} data-actor={kind} data-ready={ready || undefined}
        data-turns={twoViews.has(kind) || undefined} data-away={away || undefined}
        data-look={right === undefined ? undefined : right ? 'right' : 'left'}
        style={rhythm(kind + seed)} aria-hidden="true">
        {figure && <SilhouetteInk id={inkId} />}
        <span className="actor-poses" style={figure ? { '--pose-ink': `url(#${inkId})` } as CSSProperties : undefined}>
            <img className="actor-rest" key={kind} src={file + '-idle-v1.webp' + version} draggable={false} alt=""
                decoding="async" onLoad={() => setPainted(kind)} onError={() => setPainted('')} />
            {travel && strideClips.has(kind) && (!walk || changeGait) && <StrideSheet key={kind + '-step'}
                src={file + '-step-v1.webp' + version} gait={runner ? 'run' : undefined} active={!walk} />}
            {travel && runner && (walk || changeGait) && <StrideSheet key={kind + '-walk'}
                src={file + '-walk-v1.webp' + version} gait="walk" active={walk} />}
        </span>
    </span>;
}
