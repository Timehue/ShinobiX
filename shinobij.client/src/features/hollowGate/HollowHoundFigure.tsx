import { useState } from 'react';
import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import art from '../../data/hollow-hound-encounter.json';
import './hollow-hound-figure.css';

export function HollowHoundFigure({ artBase, right, index }: { artBase: string | null; right?: boolean; index: number }) {
    const folder = artBase && artBase.replace(/\/$/, '') + '/hollow-hound/';
    const [loaded, setLoaded] = useState(false);
    return <>
        {!loaded && <>
            <WorldStandingFigure kind="hollow-hound" className="hg-hound-standing" />
            <ExpeditionActor kind="hollow-hound" right={right} seed={String(index)} />
        </>}
        {folder && <picture className="hg-hound-figure" aria-hidden="true" hidden={!loaded}>
            <source media="(prefers-reduced-motion: reduce)" srcSet={folder + art.still} />
            <source srcSet={folder + art.idle} />
            <img alt="" draggable={false} decoding="async"
                onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />
        </picture>}
    </>;
}
