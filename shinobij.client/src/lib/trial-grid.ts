import type { KeyboardEvent } from 'react';

export const arrows = '↑→↓←';
export const directions = ['north', 'east', 'south', 'west'];

export function tilePosition(tile: number, width = 5) {
    return 'row ' + (1 + Math.floor(tile / width)) + ', column ' + (1 + tile % width);
}

// Same clockwise order as the board directions. Only the boat uses T.
export function boardKey(event: KeyboardEvent, tide = false) {
    if (event.altKey || event.ctrlKey || event.metaKey) return -1;
    const index = tide && event.key.toLowerCase() === 't' ? 4
        : ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(event.key);
    if (index >= 0) event.preventDefault();
    return index;
}
