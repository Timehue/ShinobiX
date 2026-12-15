import type { RelayView } from '../../../../shared/seal-relay';
import { guardianFlank, partySpread, project, type Flank } from './projection';

/** Give players sharing the same tile distinct drawing positions. Prefer
 * the emptier shoulder if a nearby resident would cover the companion. */
export function arrangeParty<T extends { tile: number; name: string; partyKey: string }>(
    members: readonly T[], at: number, width: number, guardian: number,
    residents: readonly { tile: number }[] = [],
): (T & { flank?: Flank })[] {
    const occupied = [at, guardian, ...residents.map(r => r.tile), ...members.map(m => m.tile)];
    return members.map((m, index) => {
        const tile = m.tile;
        const paired = members.findIndex((other, i) => i !== index && other.tile === tile);
        const side = guardianFlank(tile, guardian, width);
        const first = side === 'left' && tile === at ? 'right' : 'left';
        if (paired >= 0) return { ...m, flank: index < paired ? first : first === 'left' ? 'right' : 'left' };
        if (occupied.indexOf(tile) === occupied.lastIndexOf(tile)) return { ...m, flank: side };
        if (side && tile === at) return { ...m, flank: first };
        const crowded = (flank: Flank) => occupied.some(other => {
            if (other < 0 || other === tile) return false;
            const p = project(other % width - tile % width, Math.floor(other / width) - Math.floor(tile / width));
            return Math.abs(p.x - partySpread(flank) * .76) < .55 && Math.abs(p.y + .12) < .8;
        });
        return { ...m, flank: crowded('left') && !crowded('right') ? 'right' : 'left' };
    });
}

export function trailMembers(party: RelayView | null | undefined, tiles: readonly { kind: string }[],
    at: number, width: number, guardian: number, residents?: readonly { tile: number }[]) {
    const floor = party?.members.find(m => m.self)?.trail?.floor;
    if (!party || !floor) return [];
    const members = party.members.flatMap(({ self, name, title, trail }) => {
        if (self || trail?.tile == null || trail.floor !== floor) return [];
        const tile = trail.tile;
        if (!tiles[tile] || tiles[tile].kind === 'wall') return [];
        const subtitle = trail.call === 'help' ? 'Needs help' : trail.call === 'regroup' ? 'Regroup' : title || 'Party';
        return [{ name, partyKey: name, subtitle, trail, tile }];
    });
    return arrangeParty(members, at, width, guardian, residents);
}
