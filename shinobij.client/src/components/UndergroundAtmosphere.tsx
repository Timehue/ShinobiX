import { memo, type CSSProperties } from 'react';
import './underground-atmosphere.css';

type Floor = {
    tiles: readonly { kind: string; terrain?: string }[];
    width: number;
    visible: ReadonlySet<number>;
    tilePx: number;
    player: number;
    theme: 'Fire' | 'Earth' | 'Water' | 'Lightning' | 'Wind' | 'Crypt' | 'Rift' | 'Siege' | 'Breach' | 'Catacombs';
    torch?: number;
};

// Anchor motes to the floor, including during camera pans. Only nearby,
// uncovered cells can emit light. A stable phase keeps individual sparks
// from restarting in unison when a room comes into view.
export const UndergroundAtmosphere = memo(function UndergroundAtmosphere({ tiles, width, visible, tilePx, player, theme, torch }: Floor) {
    const x = player % width, y = Math.floor(player / width);
    const vents: number[] = [], stairs: number[] = [];
    for (const i of visible) {
        const tile = tiles[i];
        if (!tile || tile.kind === 'wall' || tile.terrain === 'wall' || Math.abs(i % width - x) > 7 || Math.abs(Math.floor(i / width) - y) > 5) continue;
        if (theme === 'Catacombs' && (tile.kind === 'exit' || tile.kind === 'descend')) stairs.push(i);
        else if ((Math.imul(i ^ (i >>> 4), 0x9e3779b1) >>> 0) < 0x53000000) vents.push(i);
    }
    const anchor = (i: number) => ({ left: (i % width + .5) * tilePx, top: (Math.floor(i / width) + .5) * tilePx });
    const strength = torch == null ? 1 : .16 + .84 * Math.min(1, Math.max(0, torch / 10));
    return <div className="cavern-air" data-theme={theme} aria-hidden="true"
        style={{ fontSize: tilePx, '--hearth': strength } as CSSProperties}>
        {torch != null && visible.has(player) && <span className="cavern-lamplight" style={anchor(player)} />}
        {vents.slice(0, 22).map(i => {
            const seed = Math.imul(i + 23, 0x45d9f3b) >>> 0;
            return <span key={i} className="cavern-vent" style={{
                ...anchor(i), '--phase': -(seed % 8100) + 'ms', '--period': 3100 + (seed >>> 10) % 3400 + 'ms',
                '--drift': ((seed >>> 18) % 100 - 50) / 100 + 'em',
                transform: 'translate(' + (seed % 79 - 39) / 100 + 'em,' + ((seed >>> 7) % 73 - 36) / 100 + 'em)',
            } as CSSProperties}><i /></span>;
        })}
        {stairs.map(i => <span key={i} className="cavern-stair-flame" data-direction={tiles[i]?.kind} style={anchor(i)} />)}
    </div>;
});
