import { useEffect, useState } from 'react';
import { CombatWeatherLayer } from '../../components/CombatWeatherLayer';
import { serverNow } from '../../lib/server-clock';
import { dayCycleDisabled, SKY_REFRESH_MS } from '../../lib/day-cycle';
import { journeyClimate, journeySky } from '../../../../shared/first-pact-sky';
import { journeySitePlan } from '../../../../shared/first-pact-site-tiles';
import { frontierPlan } from '../../../../shared/first-pact-frontier';
import type { JourneyArea } from '../../../../shared/first-pact-journey-world';
import { paintedRooms } from './journey-room-paint';

/** Rooms, cellars and caves keep their own light at any hour. */
export function underOpenSky(area: JourneyArea) {
    if (area.frontier) return !['cave', 'mine', 'ruin', 'house'].includes(frontierPlan(area.id)?.look ?? 'house');
    return area.id !== 'wick-hollow' && !paintedRooms[area.id] && !journeySitePlan(area.id, false);
}

// Lanternwood's cedars are painted at dusk already. A full evening wash turns them black.
const paintedDusk = new Set(['lanternwood-town', 'lanternwood-road']);

/** How much of the hour's color lies over a place. The paintings carry their own light, so it only leans on them. */
export function skyStrength(area: JourneyArea) {
    if (!underOpenSky(area)) return 0;
    return paintedDusk.has(area.id) ? .25 : .55;
}

export function useJourneySky(district: number) {
    const [now, setNow] = useState(() => serverNow());
    useEffect(() => {
        const timer = window.setInterval(() => { if (!document.hidden) setNow(serverNow()); }, SKY_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, []);
    return journeySky(district, now);
}

/** Rain, snow, ash and haze over the road. The controls stay above it. */
export function JourneyWeather({ area }: { area: JourneyArea }) {
    const sky = useJourneySky(area.district);
    if (dayCycleDisabled() || !underOpenSky(area)) return null;
    return <CombatWeatherLayer biome={journeyClimate(area.district)} weather={sky.weather}/>;
}

/** The game's chromatic coloring, worked out per pixel because Safari has no canvas filter. */
export function chromaticSheet(sheet: HTMLImageElement) {
    const canvas = document.createElement('canvas');
    canvas.width = sheet.naturalWidth; canvas.height = sheet.naturalHeight;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c) return sheet;
    c.drawImage(sheet, 0, 0);
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height), d = pixels.data;
    const turn = 24 * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn), s = 1.35;
    for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const gray = .213 * d[i] + .715 * d[i + 1] + .072 * d[i + 2];
        const r = gray + (d[i] - gray) * s, g = gray + (d[i + 1] - gray) * s, b = gray + (d[i + 2] - gray) * s;
        const l = .213 * r + .715 * g + .072 * b;
        d[i] = l + cos * (r - l) + sin * (-.213 * r - .715 * g + .928 * b);
        d[i + 1] = l + cos * (g - l) + sin * (.143 * r + .14 * g - .283 * b);
        d[i + 2] = l + cos * (b - l) + sin * (-.787 * r + .715 * g + .072 * b);
    }
    c.putImageData(pixels, 0, 0);
    const image = new Image();
    image.src = canvas.toDataURL();
    return image;
}
