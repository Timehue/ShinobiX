/** Village footprints (owner 2026-12-25: a village fills about half of its gate sector), 40 px per cell:
 * the outline of the village's wall and roof cells, with the gatehouse in the south wall. */
const outlines: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
    1: [[40,40],[200,40],[200,80],[240,80],[240,40],[440,40],[440,160],[400,160],[400,320],[40,320],[40,240],[80,240],[80,200],[40,200]],
    9: [[40,40],[200,40],[200,80],[240,80],[240,40],[400,40],[400,280],[360,280],[360,320],[40,320]],
    17: [[240,40],[400,40],[400,80],[440,80],[440,280],[400,280],[400,320],[80,320],[80,80],[240,80]],
    26: [[40,40],[440,40],[440,200],[400,200],[400,240],[440,240],[440,320],[40,320],[40,240],[80,240],[80,160],[40,160]],
    67: [[240,40],[440,40],[440,200],[400,200],[400,240],[440,240],[440,320],[40,320],[40,80],[240,80]],
};

export function insideVillageWall(sector: number, col: number, row: number): boolean {
    const points = outlines[sector];
    if (!points) return false;
    const x = col * 40, y = row * 40;
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i]!, [bx, by] = points[j]!;
        if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
    return inside;
}
