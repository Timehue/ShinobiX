/** Spread occupants of the same courtyard tile while keeping their feet on it. */
export function shrineFigurePositions<T extends { tile: number }>(players: readonly T[], self: T | undefined, stepping?: number | null) {
    const groups = new Map<number, T[]>();
    for (const player of players) {
        const tile = player === self ? stepping ?? player.tile : player.tile;
        const group = groups.get(tile);
        if (group && player === self) group.unshift(player);
        else if (group) group.push(player);
        else groups.set(tile, [player]);
    }
    return Array.from(groups).flatMap(([tile, group]) => group.map((player, i) => {
        const offset = group.length > 1 ? (i / (group.length - 1) - 0.5) * 0.55 : 0;
        const left = (tile % 12 + 0.5 + offset) * 100 / 12;
        // The two outer labels face away from each other. Larger groups share
        // a count and the visitor list has every name. Keep "You" visible.
        const label = group.length === 1 ? 'center' : i === 0 ? 'left' : i === group.length - 1 ? 'right' : null;
        const others = label === 'right' && group.length > 2 ? group.length - 1 : 0;
        const labelSpace = label === 'left' ? left : label === 'right' ? 100 - left : 2 * Math.min(left, 100 - left) - 1;
        return { player, left, top: (Math.floor(tile / 12) + 0.5) * 100 / 12, label, others, labelSpace };
    }));
}
