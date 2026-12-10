/** Registered outer tidal shelves, indexed in twelve-cell blocks for terrain caching.
 * Row y = 168 + 12i lists its blocks, one character each: block x = 12 * (code - 48). */
const rows: Record<number, readonly number[]> = {};
'3|23467|234567|6||<@ABCFG|<=@ABCDEFGHI|<=BCDELMN|BCDLMN|?@BCGHMN|567?@ACDGH|5678;<?@ABCD|56789:;<?@ABC|56789:;<ABCEKL|89:;<ABCEFGHJKL|9:;FGHIJK|GHI'.split('|').forEach((row, i) => {
    if (row) rows[168 + 12 * i] = [...row].map(c => 12 * (c.charCodeAt(0) - 48));
});
export const tidalShore = { x: 35, y: 179, width: 332, height: 190, rows } as const;
