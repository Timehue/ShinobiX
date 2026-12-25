import { sectorRestorationPhases } from './sector-restoration-art';
import { sectorLifePainting } from './sector-life-art';
import type { WorldChunk } from '../../../shared/continuous-world-space';
import type { Scenery, DistrictArt, PaintBounds } from './painted-districts';

export function sceneryInView(piece: Scenery, left: number, top: number, right: number, bottom: number) {
    const x = piece.x - piece.anchorX * piece.width;
    const y = piece.y - piece.anchorY * piece.height;
    return x < right && x + piece.width > left && y < bottom && y + piece.height > top;
}

export function scenerySource(piece: Scenery, sector: number) {
    if (piece.workState) {
        const source = sectorLifePainting(sector);
        if (source === `/sector-life/${piece.workState.active}.webp`) return piece.workState.activeSource;
        for (const [key, art] of Object.entries(piece.workState.variants ?? {})) {
            if (source === `/sector-life/${key}.webp`) return art;
        }
    }
    if (!piece.restoration) return piece.source;
    const phase = sectorRestorationPhases(sector).find(entry=>entry.id===piece.restoration!.id)?.phase;
    return phase ? piece.restoration[phase] : piece.source;
}

export function decodedWorkPainting(piece: Scenery, source: string) {
    const state = piece.workState;
    if (!state) return source===piece.source ? piece.workPainting : undefined;
    if (source === piece.source) return state.base;
    if (source === state.activeSource) return state.active;
    return Object.entries(state.variants ?? {}).find(([, art]) => art === source)?.[0];
}

/** Both the terrain tile and the actor foreground draw from this foot-sorted list. */
export function createSceneryLayer(chunk: WorldChunk, pieces: readonly Scenery[],
    getArt: DistrictArt) {
    const scenery = [...pieces].sort((a,b) => a.y-b.y).map(piece => {
        const left = chunk.x + piece.x - piece.width * piece.anchorX;
        const top = chunk.y + piece.y - piece.height * piece.anchorY;
        const bounds: PaintBounds = [left, top, left + piece.width, top + piece.height];
        return {piece, bounds};
    });
    const displayed = new Map<Scenery, string>();
    const minX = Math.min(...scenery.map(({bounds}) => bounds[0]));
    const minY = Math.min(...scenery.map(({bounds}) => bounds[1]));
    const maxX = Math.max(...scenery.map(({bounds}) => bounds[2]));
    const maxY = Math.max(...scenery.map(({bounds}) => bounds[3]));
    function draw(target:CanvasRenderingContext2D|(()=>CanvasRenderingContext2D),left:number,top:number,right:number,bottom:number,frontOf=-Infinity) {
        if (right<=minX || bottom<=minY || left>=maxX || top>=maxY) return;
        for (const {piece, bounds} of scenery) {
            const foot = chunk.y+piece.y;
            if (foot<frontOf || !sceneryInView(piece,left-chunk.x,top-chunk.y,right-chunk.x,bottom-chunk.y)) continue;
            const [x,y] = bounds;
            const source = scenerySource(piece,chunk.sector);
            let drawn = source, image = getArt(source,bounds);
            const previous = piece.workState?.retainPrevious && displayed.get(piece);
            if (!image && previous && previous!==source) {
                drawn = previous;
                image = getArt(previous,bounds);
            }
            if (!image && source!==piece.source) {
                if (source===piece.restoration?.weathered) image=getArt(piece.restoration.restored,bounds);
                if (!image) {
                    drawn = piece.source;
                    image = getArt(piece.source,bounds);
                }
            }
            if (image) {
                if (piece.workState || piece.workPainting) displayed.set(piece,drawn);
                const ctx=typeof target==='function'?target():target;
                if (piece.crop) ctx.drawImage(image,...piece.crop,x,y,piece.width,piece.height);
                else ctx.drawImage(image,x,y,piece.width,piece.height);
            }
        }
    }
    return {draw, displayedWork: (piece:Scenery) => decodedWorkPainting(piece,displayed.get(piece) ?? '')};
}

/** A piece whose drawing follows the game: a shrine's support, a restored house, a work counter. */
export function statefulPiece(piece: Scenery) {
    return !!(piece.workState || piece.restoration || piece.workPainting);
}

/** The stateful pieces of a district painting, standing over the one mainland painting that
 *  replaces its ground. It owns no ground, so the painting stays the floor everywhere. */
export function canvasStatefulScenery(chunk: WorldChunk, painting: { scenery: readonly Scenery[] }, getArt: DistrictArt) {
    const layer = createSceneryLayer(chunk, painting.scenery.filter(statefulPiece), getArt);
    return {groundBounds: [] as PaintBounds[], contains: () => false, blendAt: () => 0, ground: () => {},
        objects: layer.draw, displayedWork: layer.displayedWork};
}

/** Draw-only layers keep the same interface as the actor foreground painter. */
export function sceneryLayer(chunk: WorldChunk, pieces: readonly Scenery[], getArt: DistrictArt) {
    return createSceneryLayer(chunk,pieces,getArt).draw;
}
