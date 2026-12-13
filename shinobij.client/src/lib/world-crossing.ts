/** The server switches sectors mid-road. A pause for another tap is still
 * part of the crossing. Restore work controls at rest on the destination. */
export function crossingAt(col: number, row: number, road: string | undefined, moving: boolean, crossing: boolean) {
    return !!road || col <= -.5 || row <= -.5 || col >= 11.5 || row >= 11.5 || (crossing && moving);
}
