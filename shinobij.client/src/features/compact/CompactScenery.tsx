import type { CSSProperties } from 'react';
import { compactAnchors, compactFloor, type CompactRun } from '../../../../shared/compact-case';
import { compactFreightCart, compactUsesSiteRules } from '../../../../shared/compact-hideout-flow';
import { scenePosition } from '../../components/underground/projection';

type Props = { run: CompactRun; tile: number; visible: ReadonlySet<number> };

export function CompactScenery({ run, tile, visible }: Props) {
    if (!compactUsesSiteRules(run)) return null;
    const { width } = compactFloor(run.clan);
    const anchors = compactAnchors(run.clan);
    const place = (cell: number) => ({
        ...scenePosition(cell % width + .5, Math.floor(cell / width) + .5, tile),
        '--compact-object-size': `${tile}px`,
    } as CSSProperties);
    const cart = compactFreightCart(run);
    return <>
        {cart && visible.has(cart.cell) &&
            <span role="img" aria-label={cart.ready ? 'Cleared freight cart with two iron bands' : 'Freight cart with two iron bands'}
                className="compact-scenery compact-scenery--cart" style={place(cart.cell)} data-cell={cart.cell}
                data-cart={cart.moving ? 'moving' : 'parked'}>
                <img src="/underground/war-wagon-v1.webp" alt="" draggable={false} />
                <i aria-hidden="true" className="compact-cart-bands" />
            </span>}
        {(run.clan ?? 'caldera') === 'caldera' && <>
            {visible.has(anchors.watch) && <span className="compact-scenery compact-scenery--watch-cord" aria-hidden="true"
                style={place(anchors.watch)}><i /><i /></span>}
            {visible.has(anchors.bell) && <span className="compact-scenery compact-scenery--alarm-cord" aria-hidden="true"
                style={place(anchors.bell)} data-cut={run.bellCut}><i /></span>}
        </>}
        {run.clan === 'census' && <>
            {visible.has(anchors.watch) && <span className="compact-scenery compact-scenery--lantern" style={place(anchors.watch)}
                role="img" aria-label="Steady lantern with a shadow" data-lantern="steady">
                <i aria-hidden="true" className="compact-lantern-shadow" />
                <span className="compact-lantern-lamp"><img src="/sector-map/western-eaves/woodcutters-lantern.avif" alt="" draggable={false} /></span>
            </span>}
            {visible.has(anchors.bell) && <span className="compact-scenery compact-scenery--lantern" style={place(anchors.bell)}
                role="img" aria-label="Swaying lantern with no shadow" data-lantern="swaying">
                <span className="compact-lantern-lamp"><img src="/sector-map/western-eaves/woodcutters-lantern.avif" alt="" draggable={false} /></span>
            </span>}
        </>}
    </>;
}
