import type { Biome } from '../types/core';

export const SECTOR_AURA: Record<Biome, string> = {
    snow: "#cfe8ff", volcano: "transparent", shadow: "#c9a2ff", forest: "#9bf0a6", central: "transparent",
};

/** The cell centre includes the board's actual padding and gap. */
export function cellCentre(size: number, count: number, n: number, pad: number, gap: number): number {
    const tile = (size - 2 * pad - (count - 1) * gap) / count;
    return pad + n * (tile + gap) + tile / 2;
}

export function sectorGridSpacing(style: CSSStyleDeclaration) {
    return {
        padX: parseFloat(style.paddingLeft) || 0,
        padY: parseFloat(style.paddingTop) || 0,
        gapX: parseFloat(style.columnGap) || 0,
        gapY: parseFloat(style.rowGap) || 0,
    };
}

/**
 * How large people stand on the world map, as a share of their painted size. Players, starters,
 * villagers, road animals and the weekly boss all use it, so they keep their size next to each other.
 * continuous-world.css repeats it for the player and for other players (.612 by .7956 tiles).
 */
export const WORLD_FIGURE_SCALE = 0.85;

/** Shared width in tiles for players and other actors on a sector board. */
export const SECTOR_MARKER_W = 0.72 * WORLD_FIGURE_SCALE;

/** Standing figures share one footprint, with their feet at the tile centre. */
export const SECTOR_MARKER_H = SECTOR_MARKER_W * 1.30;
export const SECTOR_MARKER_ANCHOR = 100;

/** The weekly boss looms over everyone else. Intentional, and the ONLY exception. */
export const SECTOR_BOSS_SCALE = 1.5;

/**
 * Pixel size of a figure box for a given tile size. `scale` is for the boss;
 * every other actor leaves it at 1 so they come out identical by construction.
 */
export function sectorMarkerBox(tilePx: number, scale = 1): { w: number; h: number } {
    const t = Math.max(0, tilePx);
    return { w: t * SECTOR_MARKER_W * scale, h: t * SECTOR_MARKER_H * scale };
}

export type SectorMarker<T> = T & { fadeUntil: number };

/** Keep stable slots for visible players, then fill vacancies. Only a player
 * who was actually drawn can leave a fading marker. */
export function sectorPeerMarkers<T extends { name: string; sleeping: boolean }>(
    previous: readonly SectorMarker<T>[], peers: readonly T[], limit: number, now: number, reduceMotion: boolean,
): SectorMarker<T>[] {
    const incoming = new Map(peers.map(p => [p.name, p]));
    const shown: SectorMarker<T>[] = [];
    for (const sleeping of [false, true]) {
        for (const old of previous) {
            const peer = incoming.get(old.name);
            if (peer?.sleeping === sleeping) {
                shown.push({ ...peer, fadeUntil: 0 });
                incoming.delete(old.name);
                if (shown.length >= limit) return shown;
            }
        }
        for (const peer of incoming.values()) {
            if (peer.sleeping === sleeping) {
                shown.push({ ...peer, fadeUntil: 0 });
                incoming.delete(peer.name);
                if (shown.length >= limit) return shown;
            }
        }
    }
    if (reduceMotion) return shown;
    const current = new Set(shown.map(p => p.name));
    for (const old of previous) {
        if (current.has(old.name) || (old.fadeUntil && old.fadeUntil <= now)) continue;
        // Allow the 360ms exit effect to finish even when animationend is lost.
        shown.push(old.fadeUntil ? old : { ...old, fadeUntil: now + 500 });
        if (shown.length >= limit) break;
    }
    return shown;
}
