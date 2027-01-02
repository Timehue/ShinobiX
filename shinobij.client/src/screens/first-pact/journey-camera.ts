import { showdownFov } from '../../lib/showdown-camera';

export const journeyOrderCamera = [0, 10.8, 14] as const;

// Both ranks share the same lanes. Only perspective narrows the far pair.
export function journeyRankSlot(index: number, count: number, side: 'player' | 'enemy'): [number,number,number] {
    const ally = side === 'player';
    const spread = count > 2 ? 5 : 7.6;
    const x = count === 1 ? (ally ? -2.8 : 2.8) : (index - (count-1)/2) * spread;
    return [x, 0, ally ? 4.4 : -6.2];
}

export function journeyOrderLens(width: number, height: number, portraits: number, warning: number) {
    // Short screens leave the left bank to the rival portraits.
    const landscape = width >= 550 && height <= 250;
    const top = landscape ? height * .19 : portraits + 6;
    const bottom = height - warning - 10;
    // Frame the highest target marker and the outer rim of the near ring.
    // Keep a margin at the edges for tails on narrow phones.
    const focal = Math.max(.45*height, Math.min(1.55*height, .64*width, (bottom-top)/.61));
    const zoom = 2*focal*Math.tan(showdownFov(width/height)*Math.PI/360)/Math.max(1,height);
    const offsetX = landscape ? -Math.round(width*.105) : 0;
    const offsetY = Math.round((height - top - bottom) / 2 + .033*focal);
    return { zoom, offsetX, offsetY };
}
