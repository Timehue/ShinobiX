import { memo } from 'react';
import { sectorExits } from '../../../shared/sector-links';
import { sectorName } from '../../../shared/sector-geo';

/** A readout of the existing gates; travel still belongs to the map controls.
 * Memoised: the exits and names are fixed tables, so the props decide everything. */
export const SectorRoutes = memo(function SectorRoutes({ sector, stage = false }: { sector: number; stage?: boolean }) {
    const exits = sectorExits(sector);
    // The panel below the map scrolls independently. The inset list scrolls with the roster.
    return <section className={stage ? 'sector-routes sector-stage-routes' : 'sector-routes'}
        aria-label="Sector exits" tabIndex={stage ? 0 : undefined}>
        <strong>Paths from here</strong>
        {exits.length ? <ul>{exits.map(exit => <li key={exit.id}>
            <span>{exit.direction}</span><b>{sectorName(exit.destinationSector) ?? `Sector ${exit.destinationSector}`}</b>
        </li>)}</ul> : <p>No walking exits.</p>}
    </section>;
});
