export type ExpeditionPath = { floor: number; width: number; sequence: number; tiles: number[] };

// Keep the origin as well as the last twelve accepted steps. A gap, including
// a floor change, invalidates the old path rather than inventing a shortcut.
export function appendExpeditionStep(prior: ExpeditionPath | undefined, floor: number, width: number, from: number, to: number): ExpeditionPath {
    const trace = prior?.floor === floor && prior.width === width && prior.tiles.at(-1) === from ? prior : null;
    return { floor, width, sequence: (trace?.sequence ?? 0) + 1, tiles: [...(trace?.tiles ?? [from]).slice(-12), to] };
}

export function stepsSince(trace: ExpeditionPath, last: number, from: number, to: number): number[] | null {
    const count = trace.sequence - last;
    if (count < 0 || count >= trace.tiles.length || trace.tiles.at(-1) !== to || trace.tiles.at(-1 - count) !== from) return null;
    const steps = trace.tiles.slice(trace.tiles.length - count);
    let tile = from;
    for (const next of steps) {
        if (Math.abs(next % trace.width - tile % trace.width) + Math.abs(Math.floor(next / trace.width) - Math.floor(tile / trace.width)) !== 1) return null;
        tile = next;
    }
    return steps;
}
