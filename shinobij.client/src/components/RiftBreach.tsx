import { project } from './underground/projection';
import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { RiftBreachSite } from '../lib/rift-breach-layout';

export function RiftBreach({ site, active }: { site: RiftBreachSite; active: boolean }) {
    const id = useId().replaceAll(':', '');
    const p = project(site.x, site.y);
    // The rim is a painted ellipse. Keep its mouth open toward the camera
    // and let the energy rise vertically from the very same centre.
    const axis = Math.abs(site.angle) === 90 ? project(0, -1) : project(1, 0);
    return <g className={`rift-breach${active ? ' is-awake' : ''}`} data-room={site.roomId} data-anchor-cells={site.cells.join(',')}
        transform={`translate(${p.x} ${p.y}) matrix(${axis.x},${axis.y * .62},0,1,0,0)`} opacity={active ? 1 : .3}>
        <defs>
            <radialGradient id={`${id}-spill`}><stop stopColor="var(--hg-floor-accent)" stopOpacity=".3" /><stop offset="1" stopColor="var(--hg-floor-accent)" stopOpacity="0" /></radialGradient>
        </defs>
        <ellipse className="rift-breach-spill" cy=".45" rx={site.width * .65} ry="1.1" fill={`url(#${id}-spill)`} />
        <image className="rift-breach-art" href="/underground/rift-breach-v2.webp" x={-site.width / 2} y={-site.height / 2}
            width={site.width} height={site.height} preserveAspectRatio="none" />
    </g>;
}

/** Animate cached painted sprites with opacity/transform. SVG path animation
 * would repeatedly rasterize the effect instead of reusing its bitmap. */
export function RiftEnergyOverlay({ site, tilePx }: { site: RiftBreachSite; tilePx: number }) {
    const p = project(site.x, site.y);
    const style: CSSProperties = { left: (p.x - 2) * tilePx, top: (p.y - 2) * tilePx,
        width: 4 * tilePx, height: 3.5 * tilePx, transformOrigin: '50% 57.142857%',
        '--rift-wisp-rise': `${-tilePx * .45}px`, '--rift-mote-rise': `${-tilePx * .85}px` } as CSSProperties;
    return <div className="rift-energy-overlay" style={style} aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => <span key={i} className="rift-energy-ribbon" style={{
            left: `${(2 + (i - 1) * .36) / 4 * 100 - 11}%`, animationDelay: `${-i * 2}s` }}>
            <img src="/underground/rift-energy-plume-v2.webp" alt="" draggable={false} style={i === 1 ? { transform: 'scaleX(-1)' } : undefined} />
        </span>)}
        {Array.from({ length: 7 }, (_, i) => <i key={i} className="rift-energy-mote" style={{
            left: `${(2 + (i % 4 - 1.5) * .32) / 4 * 100}%`, top: `${(2.15 - (i % 3) * .24) / 3.5 * 100}%`, animationDelay: `${-i * .9}s` }} />)}
    </div>;
}
