import { sectorFloorLayout } from "../lib/sector-floor-layout";
import { openBuildingCounter } from '../lib/sector-building-counter';
import { isNpcVillage } from "../../../shared/npc-village";
import { SECTOR_GRID_WIDTH } from "../../../shared/sector-walk-mask";
import { villageEntranceTiles } from "../../../shared/sector-floor-layouts";

/** The existing town admission flow remains owned by WorldMap. */
export function SectorVillageEntrance({ sector, village, present, onEnter }: {
    sector: number; village: string; present: boolean; onEnter: (name: string) => void;
}) {
    const layout = sectorFloorLayout(sector), entrance = layout?.village;
    if (!layout || !entrance) return null;
    const home = entrance.name === village;
    // Cinderhold is run by its own shinobi and is nobody's home. It has no
    // village raid (its shinobi are fought in the field and in sector and
    // village wars), so its gate opens the public counter only.
    const closed = isNpcVillage(entrance.name);
    const tileWidth = 100 / SECTOR_GRID_WIDTH;
    const gateCol = entrance.approach % SECTOR_GRID_WIDTH;
    const gateRow = Math.floor(entrance.approach / SECTOR_GRID_WIDTH);
    // Canvas taps on painted roofs still find the village. The DOM button
    // occupies just the gate so residents in the surrounding streets can be tapped.
    const footprint = villageEntranceTiles(layout).join(' ');
    return <button type="button" className="sector-village-entrance"
        data-footprint={footprint}
        style={{ left: `${(gateCol + 0.5) * tileWidth}%`, top: `${(gateRow + 0.5) * tileWidth}%`, width: `${tileWidth}%` }}
        disabled={!present} onClick={() => closed
            ? openBuildingCounter({buildingId:`village-${sector}`,entrance:{sector,tile:entrance.approach},restriction:`${entrance.name} admits no outsiders.`})
            : home
            ? openBuildingCounter({buildingId:`village-${sector}`,entrance:{sector,tile:entrance.approach},interior:()=>onEnter(entrance.name),interiorLabel:`Enter ${entrance.name}`})
            : onEnter(entrance.name)}
        aria-label={closed || home ? `Visit ${entrance.name} gate counter` : `View ${entrance.name} raid options`}>
        <span className="sector-place-plate" data-place-plate="village" data-approach={entrance.approach}>
            <span className="sector-village-entrance-name">{entrance.name}</span>
            <span className="sector-village-entrance-action">{closed ? 'Gate counter' : home ? 'Public counter' : 'Raid village'}</span>
        </span>
    </button>;
}
