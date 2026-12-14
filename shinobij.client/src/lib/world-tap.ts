import { worldDistance, type WorldPoint } from '../../../shared/continuous-world-space';
import type { WorldNode } from '../../../shared/continuous-world-navigation';
import type { WorldRoadCrossing } from '../../../shared/world-road-crossings';
import { SECTOR_GRID_WIDTH } from '../../../shared/sector-walk-mask';

/** A tap means a node closer than this. */
const TAP_REACH = 2;

/** Walkable nodes a tap could mean, nearest first. A tap on a bridge deck means
 *  the upper road: the road beneath shares the deck's coordinates but is hidden. */
export function tapCandidates(nodes: Iterable<WorldNode>, point: WorldPoint, crossings: readonly WorldRoadCrossing[]) {
    const deck = tapDeck(point, crossings);
    return [...nodes].map(node => ({ node, distance: worldDistance(node, point) + (deck && node.road === deck.under ? 3 : 0) }))
        .filter(item => item.distance < TAP_REACH).sort((a, b) => a.distance - b.distance);
}

function tapDeck(point: WorldPoint, crossings: readonly WorldRoadCrossing[]) {
    return crossings.find(c => Math.abs(c.horizontal ? point.x - c.x : point.y - c.y) <= 1.75
        && Math.abs(c.horizontal ? point.y - c.y : point.x - c.x) <= .95);
}

/** On a narrow screen the far arch can be just outside the view. A finger
 * aimed straight down the lower road can continue to the first clear cell
 * beyond it. Never switch levels or select the hidden cell on the deck. */
export function throughArch(player: WorldPoint, road: string | undefined, tap: WorldPoint,
    crossings: readonly WorldRoadCrossing[], index: ReturnType<typeof createTapIndex>) {
    if (!road) return;
    const bridge = tapDeck(tap, crossings);
    if (!bridge || bridge.under !== road) return;
    const axis = bridge.horizontal ? 'y' : 'x', side = bridge.horizontal ? 'x' : 'y';
    const ahead = bridge[axis] - player[axis];
    if (Math.abs(ahead) < 1 || Math.abs(ahead) > 4 || Math.abs(player[side] - bridge[side]) > .5 ||
        Math.abs(tap[side] - bridge[side]) > .5 || (tap[axis] - player[axis]) * ahead <= 0) return;
    // A short road can end at the mouth of the arch. Resolve its actual
    // connected neighbour, including a board tile at that position.
    const under = index(bridge, []).find(c => c.node.road === road && c.distance < .1);
    if (!under) return;
    const beyond = { x: bridge.x, y: bridge.y, [axis]: bridge[axis] + Math.sign(ahead) };
    return index(beyond, crossings).find(c => c.distance < .1 && under.node.neighbors.includes(c.node.id));
}

/** Cache the neighborhood of the last tap. Building a bucket for every world
 * cell on the first tap stalled walking on phones. The reach margin includes
 * candidates across the neighborhood edge, in the graph's original tie order. */
export function createTapIndex(nodes: Iterable<WorldNode>) {
    const all = Array.from(nodes);
    const side = SECTOR_GRID_WIDTH;
    let left = NaN, top = NaN;
    let nearby: WorldNode[] = [];
    return (point: WorldPoint, crossings: readonly WorldRoadCrossing[]) => {
        const x = Math.floor(point.x / side) * side, y = Math.floor(point.y / side) * side;
        if (x !== left || y !== top) {
            left = x;
            top = y;
            nearby = all.filter(node => node.x >= left - TAP_REACH && node.x < left + side + TAP_REACH
                && node.y >= top - TAP_REACH && node.y < top + side + TAP_REACH);
        }
        return tapCandidates(nearby, point, crossings);
    };
}
