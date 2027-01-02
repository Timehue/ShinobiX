/*
 * A route through the infiltration that no sentry ever sees, found by search.
 * The tests use it to prove every cellar can be done unseen without a stone,
 * and the browser play-through uses it to walk one. The game never imports it.
 */
import { INFIL_DIRS, infilLayout, infilStep, type Infiltration } from './infiltration.js';

export type InfilMoveStep = readonly [number, number];
const MOVES: readonly InfilMoveStep[] = [...INFIL_DIRS, [0, 0]];
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

/** The steps from where this job stands to the way out with the ledger, never seen. Null when there is no such route. */
export function infilGhostRoute(start: Infiltration, limit = 400): InfilMoveStep[] | null {
    if (start.status !== 'inside' || start.alert !== 'quiet') return null;
    const layout = infilLayout(start.id, start.key);
    const cycle = layout.lanes.reduce((all, lane) => all * lane.length / gcd(all, lane.length), 1);
    const key = (run: Infiltration) => `${run.pos}:${run.steps % cycle}:${run.hasKey ? 1 : 0}${run.hasLedger ? 1 : 0}`;
    const seen = new Set([key(start)]);
    let edge: Array<{ run: Infiltration; path: InfilMoveStep[] }> = [{ run: start, path: [] }];
    for (let depth = 0; depth < limit && edge.length; depth += 1) {
        const next: typeof edge = [];
        for (const { run, path } of edge) {
            if (run.pos === layout.exit && run.hasLedger) return path;
            for (const move of MOVES) {
                const result = infilStep(run, move[0], move[1], 0);
                if (!result.ok || result.run.status !== 'inside' || result.run.alert !== 'quiet' || result.run.spotted > 0) continue;
                const id = key(result.run);
                if (seen.has(id)) continue;
                seen.add(id);
                next.push({ run: result.run, path: [...path, move] });
            }
        }
        edge = next;
    }
    return null;
}
