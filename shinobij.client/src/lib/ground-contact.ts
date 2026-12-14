import type { LifePoint } from '../../../shared/sector-life';
import type { Biome } from '../types/core';

export type Surface = 'snow' | 'sand' | 'leaves' | 'dust' | 'wet';
export type Stride = { point?: LifePoint; at: number; distance: number; side: number };
export type Step = LifePoint & { direction: number; side: number };

/** Measured in tile space so a zoom, camera pan or rubber-band correction
 * cannot stamp a row of tracks. The footprint is behind the planted foot. */
export function footfall(state: Stride, position: LifePoint | undefined, now: number): Step | undefined {
    const previous = state.point, elapsed = now - state.at;
    state.at = now;
    state.point = position;
    if (!previous || !position || elapsed < 0 || elapsed > 380) {
        state.distance = 0;
        return;
    }
    const dx = position.col - previous.col, dy = position.row - previous.row;
    const d = Math.hypot(dx, dy);
    if (d > .85) { state.distance = 0; return; }
    if (d < .001) return;
    const spacing = d * 1000 > 3 * elapsed ? .55 : .345;
    state.distance += d;
    if (state.distance < spacing) return;
    state.distance %= spacing;
    state.side *= -1;
    const behind = .09 + state.distance;
    return {
        col: position.col - (dx * behind + dy * state.side * .056) / d,
        row: position.row - (dy * behind - dx * state.side * .056) / d,
        direction: Math.atan2(dx, -dy) + state.side * .12, side: state.side,
    };
}

/** Keep the sand close to the actual waterline. A wet road on the far side
 * of the same sector has a different contact from the shore. */
export function contactSurface(biome: Biome, weather: string, point: LifePoint, mask?: readonly string[]): Surface {
    if (biome === 'snow') return 'snow';
    if (weather === 'rain' || weather === 'thunderstorm') return 'wet';
    const x = Math.round(point.col), y = Math.round(point.row);
    if (mask && (mask[y]?.[x - 1] === '~' || mask[y]?.[x + 1] === '~' ||
        mask[y - 1]?.[x] === '~' || mask[y + 1]?.[x] === '~')) return 'sand';
    if (weather === 'ashfall' || mask?.[y]?.[x] === '=') return 'dust';
    return biome === 'forest' ? 'leaves' : 'dust';
}

export function lightAt(hour: number, weather: string) {
    const sun = Math.min(1, Math.max(0, (hour - 5) / 14));
    const strength = Math.sin(sun * Math.PI);
    const overcast = weather === 'rain' || weather === 'thunderstorm' || weather === 'ashfall';
    return {
        // Sun crosses from left to right. Contact shade remains after dusk.
        x: Math.cos(sun * Math.PI) * 22, y: -7 - strength * 4,
        darkness: Math.sqrt(strength) * (overcast ? .09 : .27),
    };
}
