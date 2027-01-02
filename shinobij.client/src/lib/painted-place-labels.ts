import { layoutWandererLabels, worldOverlaySelector } from './wanderer-label-layout';
import { CINDERHOLD_SECTORS } from '../../../shared/sector-geo';
import { displayedWorkPainting, subscribeDisplayedSectorFloor } from './sector-displayed-floor';
import { bareWorkplaces, paintedPlaceRoofs, villageGateLintels, type PaintedRoof } from './painted-place-roofs';

type Box = {x: number; y: number; width: number; height: number};
type Place = {id: string; center: number; roof: number; base: number; buildingWidth: number; bare?: boolean; lintel?: number; nameOnLintel?: boolean; keepAtRoof?: boolean; door?: Box; width: number; height: number};
const gap = 3;
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(min, n), max);
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Position names in viewport pixels, in order from the back of the painting to the front. */
export function placeRoofLabels(places: Place[], viewport: Box, obstacles: Box[]) {
    const placed = new Map<string, Box>();
    const occupied = [...obstacles];
    for (const place of [...places].sort((a, b) => a.roof - b.roof || a.base - b.base || a.id.localeCompare(b.id))) {
        const {center, roof, base, width, height} = place;
        const visibleHalf = place.keepAtRoof ? place.buildingWidth / 2 : 0;
        if (center + visibleHalf < viewport.x || center - visibleHalf > viewport.x + viewport.width ||
            base < viewport.y || roof > viewport.y + viewport.height) continue;
        const left = clamp(center - width / 2, viewport.x, viewport.x + viewport.width - width);
        const above = {x: left, y: roof - height - gap, width, height};
        const below = {...above, y: base + gap};
        // A centred plate can cover the visitor at a short building. Slide along the
        // footing or eave only as far as its painted corners, keeping the plate attached.
        const ends = (box: Box) => [center - place.buildingWidth / 2 + gap - width, center + place.buildingWidth / 2 - gap]
            .map(x => ({...box, x: clamp(x, viewport.x, viewport.x + viewport.width - width)}));
        const lintel: Box[] = [];
        if (place.lintel !== undefined && (place.nameOnLintel || above.y < viewport.y)) {
            const y = place.lintel - height - gap;
            // A partly visible gate beam can still carry its name at the top of the phone view.
            const onArch = place.nameOnLintel && place.lintel >= viewport.y - height / 2;
            lintel.push({...above, y: onArch ? Math.max(viewport.y, y) : y});
        }
        // Keep a bare site's name on the far edge of its pad even when the visitor
        // occupies the adjacent approach. Move just far enough to clear the visitor.
        const padEdge = place.bare ? [...occupied, ...(place.door ? [place.door] : [])]
            .filter(other => overlaps(above, other))
            .flatMap(other => [other.x - width - gap, other.x + other.width + gap])
            .map(x => ({...above, x: clamp(x, viewport.x, viewport.x + viewport.width - width)}))
            .filter(box => box.x <= center + place.buildingWidth / 2 && box.x + width >= center - place.buildingWidth / 2)
            .sort((a, b) => Math.abs(a.x - left) - Math.abs(b.x - left)) : [];
        // The kitchen is a lean-to set into the spire. Its foot and sides belong
        // to the quarry path. Keep its name on the visible roof as the camera pans.
        const roofEdge = {...above, y: Math.max(viewport.y, above.y)};
        const roofEnds = [-1, 1].map(side => ({
            ...roofEdge,
            x: clamp(center - width / 2 + side * Math.max(0, (place.buildingWidth - width) / 2 - gap),
                viewport.x, viewport.x + viewport.width - width),
        }));
        const candidates = place.keepAtRoof
            ? [...lintel, roofEdge, ...roofEnds]
            : place.id === 'lower-road-kitchen'
            ? [above, {...above, y: Math.max(above.y, viewport.y)}]
                .filter(box => box.y + height <= roof + (base - roof) / 3)
            : [...lintel, above, roofEdge, ...roofEnds, ...padEdge, below, ...ends(below), ...ends(above)];
        const box = candidates.find(box => box.y >= viewport.y && box.y + height <= viewport.y + viewport.height
            && !(place.door && overlaps(box, place.door)) && !occupied.some(other => overlaps(box, other)));
        if (box) { placed.set(place.id, box); occupied.push(box); }
    }
    return placed;
}

// Controls can appear or expand while everyone is stationary. Watch the map's
// own children only, so moving sprites do not trigger mutation work.
function watchWorldControls(scene: HTMLElement, schedule: () => void) {
    const resize = new ResizeObserver(schedule);
    resize.observe(scene);
    for (const node of scene.children) if (node.matches(worldOverlaySelector)) resize.observe(node);
    const controls = new MutationObserver(records => {
        for (const {addedNodes, removedNodes} of records) {
            for (const node of removedNodes) if (node instanceof Element && node.matches(worldOverlaySelector)) {
                resize.unobserve(node);
                schedule();
            }
            for (const node of addedNodes) if (node instanceof Element && node.matches(worldOverlaySelector)) {
                resize.observe(node);
            }
        }
    });
    controls.observe(scene, {childList:true});
    return () => { resize.disconnect(); controls.disconnect(); };
}

export function bindPaintedPlaceLabels(chunk: HTMLElement, sector: number, painted = true) {
    const roofs = painted ? paintedPlaceRoofs[sector] : undefined, scene = chunk.closest<HTMLElement>('.continuous-world-map') ?? chunk.parentElement;
    if (!scene) return;
    if (!roofs) return watchWorldControls(scene, () => layoutWandererLabels(chunk));
    let frame = 0, geometry = '';
    const plates = () => Array.from(chunk.querySelectorAll<HTMLElement>('[data-place-plate]'));
    function layout() {
        frame = 0;
        const bounds = scene!.getBoundingClientRect(), board = chunk.getBoundingClientRect(), cell = board.width / 12;
        if (!cell) return;
        const entries = plates().flatMap(label => {
            const id = label.dataset.placePlate!, roof: PaintedRoof | undefined = roofs![id], button = label.parentElement;
            if (!roof || !button) return [];
            // The old yard hit box extends north into the east approach lane.
            // Keep its foot fixed and stop its invisible target at the paving.
            if (id === 'esplanade-work-yard' && !button.style.maxHeight) {
                button.style.maxHeight = `calc(${button.style.top} - 50%)`;
            }
            label.dataset.roofLabel = 'true';
            const title = label.firstElementChild?.firstChild?.textContent ?? '';
            label.toggleAttribute('data-long-name', title.length > 26);
            return [{label, id, roof, button}];
        });
        const player = scene!.querySelector<HTMLElement>('.continuous-world-self')?.getBoundingClientRect();
        const obstacles: Box[] = Array.from(chunk.querySelectorAll('.resource-world-node, [data-life-resident] .sector-avatar-body'), node => node.getBoundingClientRect())
            .filter(box => box.width > 0 && box.height > 0);
        for (const overlay of scene!.querySelectorAll(worldOverlaySelector)) {
            const box = overlay.getBoundingClientRect();
            if (box.width && box.height) obstacles.push(box);
        }
        if (sector === 50) {
            // Reserve the two east approach cells for walking, including the
            // final step from the road mouth to the arrival tile.
            obstacles.push({x: board.left + 10 * cell, y: board.top + 5 * cell, width: 2 * cell, height: cell});
        }
        let stoodAt = -1;
        if (player?.width && player.height) {
            obstacles.push({x: player.left, y: player.top, width: player.width, height: player.height + 2});
            const col = Math.floor((player.left + player.width / 2 - board.left) / cell);
            const row = Math.floor((player.bottom - board.top) / cell);
            stoodAt = row * 12 + col;
        }
        const positions = entries.map(({label, id, roof, button}) => {
            const approach = Number(label.dataset.approach);
            const bare = !displayedWorkPainting(sector) ? bareWorkplaces[sector]?.[id] : undefined;
            const lintel = id === 'village' ? villageGateLintels[sector] : undefined;
            return {
                label, button: button.getBoundingClientRect(), id, bare: bare !== undefined,
                center: board.left + cell * roof[0], roof: board.top + cell * (bare ?? roof[1]), base: board.top + cell * roof[2],
                nameOnLintel: lintel !== undefined, keepAtRoof: sector === 66 || CINDERHOLD_SECTORS.includes(sector),
                buildingWidth: cell * roof[3], lintel: lintel === undefined ? undefined : board.top + cell * lintel,
                door: approach === stoodAt ? {x: board.left + approach % 12 * cell, y: board.top + Math.floor(approach / 12) * cell, width: cell, height: cell} : undefined,
                width: label.offsetWidth, height: label.offsetHeight,
            };
        });
        const result = placeRoofLabels(positions, {x: bounds.left + 2, y: bounds.top + 2, width: bounds.width - 4, height: bounds.height - 4}, obstacles);
        for (const {label, id, button} of positions) {
            const box = result.get(id);
            label.style.visibility = box ? '' : 'hidden';
            if (box) {
                label.style.left = (box.x - button.left) + 'px';
                label.style.top = (box.y - button.top) + 'px';
            }
        }
        layoutWandererLabels(chunk);
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(layout); };
    const stopControls = watchWorldControls(scene, schedule);
    const stopWorkplace = bareWorkplaces[sector] ? subscribeDisplayedSectorFloor(sector, schedule) : undefined;
    // The camera pans the wrapper around the chunk (continuous-world-mover), so watch both.
    const mover = chunk.parentElement?.classList.contains('continuous-world-mover') ? chunk.parentElement : undefined;
    const camera = new MutationObserver(() => {
        const next = chunk.style.transform + '/' + chunk.style.width + '/' + (mover?.style.transform ?? '');
        if (next !== geometry) { geometry = next; schedule(); }
    });
    camera.observe(chunk, {attributes: true, attributeFilter: ['style']});
    if (mover) camera.observe(mover, {attributes: true, attributeFilter: ['style']});
    const content = new MutationObserver(records => {
        const surfaces = '[data-place-plate], .resource-world-node, [data-life-resident]';
        if (records.some(r => (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('[data-place-plate]') ||
            [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && (n.matches(surfaces) || n.querySelector(surfaces))))) schedule();
    });
    content.observe(chunk, {subtree: true, childList: true, characterData: true});
    layout();
    return () => {
        stopWorkplace?.(); camera.disconnect(); stopControls(); content.disconnect(); cancelAnimationFrame(frame);
        for (const label of plates()) {
            if (label.dataset.placePlate === 'esplanade-work-yard') label.parentElement?.style.removeProperty('max-height');
            delete label.dataset.roofLabel;
            label.style.removeProperty('left'); label.style.removeProperty('top'); label.style.removeProperty('visibility');
        }
    };
}
