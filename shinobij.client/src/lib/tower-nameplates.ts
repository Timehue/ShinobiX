import { HEX_W } from "./tower-grid";

type Placement = { side: "left" | "right" | "inside"; width: number };

/** An actor in the next row stands over the normal underfoot label.
 * Find an empty lane beside each pair without moving tiles or targets.
 * Odd columns sit half a row lower, so check both neighboring rows.
 */
export function towerNameplates(occupied: ReadonlyMap<number, unknown>, columns: number, scale: number) {
    const result = new Map<number, Placement>();
    const used = new Set<number>();
    const step = HEX_W * .75;
    for (const pos of occupied.keys()) {
        if (!occupied.has(pos - columns) && !occupied.has(pos + columns)) continue;
        const x = pos % columns;
        function room(direction: number) {
            for (let distance = 1; distance <= 2; distance++) {
                const offset = direction * distance;
                if (x + offset < 0 || x + offset >= columns || used.has(pos + offset)) return distance - 1;
                const neighbor = pos + offset;
                if (occupied.has(neighbor) || occupied.has(neighbor - columns) || occupied.has(neighbor + columns)) {
                    return distance - 1;
                }
            }
            return 2;
        }
        const left = room(-1), right = room(1);
        const cells = Math.max(left, right);
        if (!cells) {
            result.set(pos, { side: "inside", width: 50 });
            continue;
        }
        const direction = right > left || (right === left && x >= columns / 2) ? 1 : -1;
        const width = Math.min(cells * step - 5, Math.max(55, Math.ceil(76 / Math.max(.6, scale))));
        result.set(pos, { side: direction > 0 ? "right" : "left", width });
        for (let i = 1; i <= Math.ceil(width / step); i++) used.add(pos + direction * i);
    }
    return result;
}
