import { useEffect, useMemo, useRef, useState } from 'react';
import type { Wanderer } from '../../../shared/wanderer-roster';
import { landmarkTile } from '../../../shared/sector-landmark';
import { lifeStandingTiles } from '../../../shared/sector-life-standing';
import { SECTOR_FLOOR_LAYOUTS } from '../../../shared/sector-floor-layouts';
import { sectorArtKey } from '../../../shared/sector-geo';
import { isWalkableTile } from '../../../shared/sector-walk-mask';
import { gameToast } from './GameToast';
import { afterCombat, isCoveredByCombat } from '../lib/combat-cover';

/* What every mission or event drawn on the sector board needs. */

/** Free ground a step or two from `tile`, clear of `taken`. The open road comes first: no tree hangs over it. */
export function besideTile(sector: number, tile: number, taken: readonly number[] = [tile]): number {
    const mask = SECTOR_FLOOR_LAYOUTS[sectorArtKey(sector)]?.mask, residents = lifeStandingTiles(sector);
    let best = tile, least = Infinity;
    for (let row = -2; row <= 2; row += 1) for (let col = -2; col <= 2; col += 1) {
        const x = tile % 12 + col, y = Math.floor(tile / 12) + row, at = y * 12 + x;
        if (x < 1 || x > 10 || y < 1 || y > 10 || taken.includes(at) || !isWalkableTile(sector, at)) continue;
        const cost = Math.hypot(col, row) * 2 + Math.abs(row) * .5 + (mask?.[y]?.[x] === '=' ? 0 : 2) + (residents.includes(at) ? 5 : 0);
        if (cost < least) { best = at; least = cost; }
    }
    return best;
}

const pointedOut = new Set<string>();
/** Say once where to look: a player comes in by a road, and a phone shows only the ground near them. */
export function useLandmarkNote(id: string, text: string) {
    useEffect(() => {
        if (!id || pointedOut.has(id)) return;
        pointedOut.add(id);
        gameToast(text, { kind: 'info', duration: 7000, board: true });
    }, [id, text]);
}

/** One still figure in the middle of the sector while `id` is set. */
export function useLandmark(sector: number, id: string, figure: NonNullable<Wanderer['figure']>, name: string, tellTint: string, note: string, archetype: 'courier' | 'bandit' = 'courier'): Wanderer | null {
    useLandmarkNote(id && `${sector}:${id}`, note);
    return useMemo(() => {
        if (!id) return null;
        const home = landmarkTile(sector);
        return { id, level: 1, greeting: '', tellTint, homeTile: home, waypoints: [home], movement: 'stationary', verb: 'watch', archetype, name, avatarKey: archetype, figure };
    }, [sector, id, figure, name, tellTint, archetype]);
}

const TOLD_KEY = 'worldModes.told.v1';
/** True the first time this device hears that `id` is over. The result stays readable for days and is announced once. */
export function firstTelling(id: string): boolean {
    let told: string[] = [];
    try { told = JSON.parse(localStorage.getItem(TOLD_KEY) ?? '[]') as string[]; } catch { /* unreadable: tell it again */ }
    if (!Array.isArray(told)) told = [];
    if (told.includes(id)) return false;
    try { localStorage.setItem(TOLD_KEY, JSON.stringify([...told, id].slice(-40))); } catch { /* private mode: it may be told twice */ }
    return true;
}

const returned = new Map<string, { until: number; detail: unknown }>();
const watching = new Set<() => void>();
/** A mode's fight is settled. Once the player leaves its result screen, the mode's board hears of it through `useAfterFight`. */
export function fightSettled(mode: string, detail?: unknown): void {
    afterCombat(() => {
        returned.set(mode, { until: Date.now() + 10_000, detail });
        for (const look of watching) look();
    });
}
/**
 * Run `back` once, when the player is back on the board after this mode's fight.
 * Leaving a fight builds the whole map anew a moment later, so the board that
 * sent the fight off is gone by then and the new one has to pick it up.
 */
export function useAfterFight(mode: string, back: (detail: unknown) => void): void {
    const latest = useRef(back);
    useEffect(() => { latest.current = back; });
    useEffect(() => {
        let timer = 0;
        const look = () => {
            window.clearTimeout(timer);
            if (!returned.has(mode)) return;
            timer = window.setTimeout(() => {
                const fight = returned.get(mode);
                if (!fight || isCoveredByCombat()) return;
                returned.delete(mode);
                if (Date.now() < fight.until) latest.current(fight.detail);
            }, 400);
        };
        watching.add(look);
        look();
        return () => { watching.delete(look); window.clearTimeout(timer); };
    }, [mode]);
}

/** The time, kept by the second while a dialog is open. */
export function useOpenClock(open: boolean) {
    const [clock, setClock] = useState(() => Date.now());
    useEffect(() => {
        if (!open) return;
        const timer = window.setInterval(() => setClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [open]);
    return [clock, setClock] as const;
}
