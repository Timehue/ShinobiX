import { worldStandingFigureUrl } from '../../../shared/world-standing-figure';
import './world-standing-figure.css';
import { peerStandingKind } from '../lib/peer-standing-kind';

/** The front standing pose ships with the map so every actor can appear before its motion pages arrive. */
export function WorldStandingFigure({ kind = 'starter-one', name = '', accountName = name, className = '' }: {
    kind?: string; name?: string; accountName?: string; className?: string;
}) {
    const figure = peerStandingKind(accountName, kind);
    return <img className={`world-standing-figure ${className}`.trimEnd()} src={worldStandingFigureUrl(figure)}
        alt={name} decoding="async" draggable={false} />;
}
