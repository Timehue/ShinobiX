/*
 * The end of a Tracked Whistle trail in the coast world (api/coast/_whistle.ts).
 * Only a Wild Ascendants hunter reads the trail. When they stand in its den
 * sector, the beast that answered stands on the ground there, drawn from its
 * own 3D model as road beasts are, and a Capture button sits beside Explore.
 * Either one opens the normal wild-pet encounter, which CoastWorld shows full
 * screen. The server refuses the encounter anywhere but the den.
 */
import { useMemo, type ReactNode } from "react";
import { coastBeastKind } from "../../lib/coast-whistle-api";
import { petSpeciesTemplate, petWorldArt } from "../../lib/road-beast";
import { RoadBeastFigure } from "../../components/RoadBeastFigure";
import { centre, GRID } from "./coast-grid";
import { nearestInMask } from "../../../../shared/sector-walk-mask";
import type { WhistleDen } from "./coast-whistle-den";

/** The Capture button and its line, in the sector controls beside Explore. */
export default function CoastWhistleDen({ den, disabled, children }: { den: WhistleDen; disabled: boolean; children: ReactNode }) {
    const { here, busy, note } = den;
    return <>
        {(here || note) && <div className="coast-explore-control">
            {here && <button type="button" className="sector-hud-explore" disabled={busy || disabled} onClick={den.capture}>
                <span>{busy ? "Approaching…" : `Capture the ${here.name}`}</span>
                <small>{coastBeastKind(here) ? `${coastBeastKind(here)} · ` : ""}Whistle den</small>
            </button>}
            {den.failed && <button type="button" disabled={busy || disabled} onClick={den.reload}>Check trail again</button>}
            {note
                ? <p role="status">{note}</p>
                : here && <p role="status">A {here.name} answered your whistle. It watches you from its den.</p>}
        </div>}
        {children}
    </>;
}

function hash(text: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

/**
 * The beast itself, standing on the den's ground. Its spot is fixed by the
 * trail, so it stays put across visits. Choosing it starts the capture.
 */
export function CoastDenBeast({ den, mask, disabled, sharedImages }: { den: WhistleDen; mask: readonly string[]; disabled: boolean; sharedImages?: Record<string, string> }) {
    const trail = den.here;
    const art = useMemo(() => {
        const species = trail ? petSpeciesTemplate(trail.species) : null;
        return species ? petWorldArt(species, sharedImages) : null;
    }, [trail, sharedImages]);
    if (!trail || !art) return null;
    const tile = nearestInMask(mask, hash("den:" + trail.id) % (GRID * GRID));
    return <button type="button" className="coast-site coast-patrol coast-den-beast" style={centre(tile)} data-species={trail.species}
        disabled={disabled || den.busy} aria-label={`${trail.name} · Capture`} title={`${trail.name} · Capture`}
        onKeyDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); den.capture(); }}>
        <span className="sector-avatar-sprite">
            <span className="sector-avatar-body">
                <RoadBeastFigure key={art.speciesId} art={art} name={trail.name} />
            </span>
        </span>
    </button>;
}
