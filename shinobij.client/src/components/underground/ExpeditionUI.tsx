import type { ReactNode } from 'react';
import { GameArtIcon, type GameArtIconKind } from '../GameArtIcon';
import './expedition-ui.css';

/** Keep the place name and the current goal readable outside the walking surface. */
export function ExpeditionHeading({ icon, label, children, id }: {
    icon: GameArtIconKind; label: ReactNode; children: ReactNode; id?: string;
}) {
    return <div className="expedition-heading">
        <span className="expedition-emblem" aria-hidden="true"><GameArtIcon kind={icon} size={34} /></span>
        <div><div className="expedition-kicker">{label}</div><h2 id={id}>{children}</h2></div>
    </div>;
}

export function ExpeditionMeter({ label, value, max, kind, testId, name, title, warning, percent = kind === 'threat' }: {
    label: string; value: number; max: number; kind: 'health' | 'chakra' | 'threat'; testId?: string;
    name?: string; title?: string; warning?: string; percent?: boolean;
}) {
    const current = Math.min(Math.max(0, value), Math.max(0, max));
    const ratio = max > 0 ? current / max : 0;
    const low = kind === 'threat' ? ratio >= .8 : ratio <= .3;
    return <div className="expedition-meter" data-meter={kind} data-low={low || undefined} title={title}>
        <div data-testid={testId}>{label} {warning && <small>{warning}</small>}<b>{current.toLocaleString()}{percent ? '%' : ' / ' + max.toLocaleString()}</b></div>
        <div role="progressbar" aria-label={name ?? label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={current} aria-valuetext={percent ? current + '%' : undefined}>
            <i style={{ width: ratio * 100 + '%' }} />
        </div>
    </div>;
}
