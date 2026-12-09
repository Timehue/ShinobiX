import { CONTINUOUS_WORLD_SPACE as space } from '../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../shared/continuous-world-navigation';
import { districtPaintings, paintedDistrict } from '../src/lib/painted-districts';
import { HEARTWOOD } from '../src/lib/heartwood-trial-assets';
import { heartwoodTrial } from '../src/lib/heartwood-trial';
import { liveLandscapeSource, worldTerrainSource } from '../src/lib/world-floor-warm';
import { originalFloorThumb } from '../src/lib/sector-floor-layout';
import { SECTOR_PLACES, sectorArtKey } from '../../shared/sector-geo';

export const sectors = [HEARTWOOD, ...districtPaintings.map(p => p.sector)].sort((a,b) => a-b);
export const stateful = districtPaintings.filter(p => p.scenery.some(piece => piece.restoration || piece.workState)).map(p => p.sector).sort((a,b) => a-b);
const ids = new Set([...SECTOR_PLACES.map(p => p.id), ...sectors.map(sectorArtKey), 0, 99]);
const originalKeys = new Set([...ids].filter(id => !sectors.includes(id)).map(sectorArtKey));
const stillNeedsThumb = new Set([...ids].filter(id => !sectors.includes(id) || liveLandscapeSource(id)).map(sectorArtKey));
const retiredKeys = [...new Set(sectors.map(sectorArtKey))].filter(key => !originalKeys.has(key)).sort((a,b) => a-b);
const retiredThumbs = sectors.filter(id => !stillNeedsThumb.has(sectorArtKey(id))).map(originalFloorThumb);
export const retiredBoards = [...retiredKeys.map(key => 'sector-map/s'+key+'.webp'),
    ...new Set(retiredThumbs.filter((url): url is string => !!url).map(url => url.slice(1)))];

/** Authoring only. Use the playable floor and foreground painters at the same world coordinates. */
export async function render(sector: number) {
    const chunk = space.chunks.find(c => c.sector === sector)!;
    const bounds = [chunk.x, chunk.y, chunk.x+12, chunk.y+12] as const;
    const images = new Map<string, HTMLImageElement>();
    const pending = new Set<string>();
    const getArt = (source: string) => {
        if (!images.has(source)) pending.add(source);
        return images.get(source);
    };
    const terrain = sector === HEARTWOOD ? buildWorldNavigation(space).terrain : undefined;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 480;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(40, 0, 0, 40, -40*chunk.x, -40*chunk.y);
    for (;;) {
        const painter = terrain ? heartwoodTrial(chunk, space.roads, terrain, getArt)
            : paintedDistrict(chunk, districtPaintings.find(p => p.sector === sector)!, getArt);
        ctx.clearRect(chunk.x, chunk.y, 12, 12);
        const underlay = getArt(worldTerrainSource(sector));
        if (underlay) ctx.drawImage(underlay,chunk.x,chunk.y,12,12);
        painter.ground(ctx, ...bounds);
        painter.objects(ctx, ...bounds);
        if (!pending.size) return canvas.toDataURL('image/png').split(',')[1];
        const requests = [...pending];
        pending.clear();
        await Promise.all(requests.map(async source => {
            const image = new Image();
            image.src = source;
            await image.decode().catch(() => { throw new Error('Could not decode ' + source); });
            images.set(source,image);
        }));
    }
}
