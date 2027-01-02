/** Open meadow cells for harvest nodes, checked against each sector painting
 * on 2026-11-06. A walkable tile alone can be a paved road or plaza, so only
 * these reviewed grass cells support harvesting. Snow and volcano sectors have
 * none (ice and ash). One per forest, shadow and central wild sector. 59 and 60
 * were added on 2026-11-11, checked against their Midlands repaint. */
export const RESOURCE_MEADOW_TILES: Readonly<Record<number, readonly number[]>> = {
    // 2026-12-28: 1, 13, 14, 17, 19, 20, 47, 51, 61 and 62 moved one tile off the world painting's
    // towers, roots, boulders, bushes, roofs, lanterns and stalls, which are solid now.
    1: [95], 2: [90], 3: [91], 4: [106], 5: [46], 6: [80], 7: [91], 8: [45], 9: [106], 10: [88], 11: [91], 12: [105],
    13: [78], 14: [93], 15: [55], 16: [85], 17: [127], 18: [114], 19: [96], 20: [82], 21: [75], 22: [100], 23: [75],
    24: [85], 25: [75], 36: [90], 37: [89], 38: [90], 39: [87], 40: [97], 41: [98], 42: [76], 43: [101], 44: [87],
    45: [89], 46: [88], 47: [77], 48: [88], 49: [126], 50: [126], 51: [123], 52: [78], 53: [85], 55: [102], 56: [91],
    57: [104], 59: [32], 60: [93], 61: [79], 62: [34], 63: [125], 64: [53],
};
/** Natural rock faces checked against each sector painting, 2026-10-19.
 * A blocked navigation tile alone can be a roof, wall or tree. Only these
 * reviewed rock cells support mining; shorelines use authored hydrology. */
export const RESOURCE_ROCK_TILES: Readonly<Record<number, readonly number[]>> = {
    1: [116, 132, 143], // re-reviewed 2026-12-26 on the half-sector village repaint
    2: [0, 73, 95, 142],
    3: [12, 131],
    4: [24, 143],
    5: [36, 143],
    6: [24, 95],
    7: [0, 131],
    8: [23, 120],
    9: [110, 134, 138], // re-reviewed 2026-12-26
    10: [11, 18, 97],
    11: [6, 12, 143],
    12: [28, 98, 143],
    13: [6, 71, 132],
    14: [0, 75, 107],
    15: [0, 136, 142],
    16: [36, 88, 143],
    17: [121, 130, 136], // re-reviewed 2026-12-26; 121 and 130 need painted boulders
    18: [12, 95],
    19: [2, 143],
    20: [39, 131],
    21: [71, 120],
    22: [11, 108],
    23: [7, 120],
    24: [41, 143],
    25: [83, 132],
    26: [119, 121, 136], // re-reviewed 2026-12-26
    27: [11, 35, 120, 142],
    28: [48, 54, 131],
    29: [1, 11, 84, 120],
    30: [23, 77, 120],
    31: [6],
    32: [53],
    33: [95],
    36: [81],
    37: [83],
    38: [59],
    39: [138],
    40: [90],
    41: [138],
    42: [80],
    43: [95],
    44: [53],
    45: [83],
    46: [80],
    47: [138],
    48: [43],
    49: [6],
    51: [6],
    53: [138],
    55: [6],
    56: [75],
    57: [83],
    58: [26, 31],
    59: [138],
    61: [72],
    63: [83],
    64: [102],
    66: [92],
    // Cinderhold's composed floors (2026-11-08, re-authored 2026-11-11): one
    // plain ash-rock outcrop cell each (never a landmark), checked against the
    // admitted painting's hatched mask overlay.
    67: [118], 68: [96], 69: [26], 70: [12], 71: [50], 72: [84], 73: [108], 74: [86],
};

/** Standing trees for woodcutting nodes. A blocked navigation tile alone can be
 * a roof, wall or rock, so only cells checked by eye against the sector painting
 * belong here. Reviewed 2026-12-23 on gridded copies of the paintings: seven
 * forest sectors and two shadow sectors show real trees. Forest sector 16 is
 * fern and rock, and the central sectors checked (4, 36, 40, 44, 52, 60) have
 * blocked cells but no painted tree, so they carry none. */
export const RESOURCE_TREE_TILES: Readonly<Record<number, readonly number[]>> = {
    // re-reviewed 2026-12-27 on the one-world painting (painted trunks, kept solid in the walk mask)
    9: [142], 10: [75, 118, 123], 11: [37, 85], 12: [19, 41], 13: [69, 87], 14: [97], 15: [25, 33],
    17: [24], 18: [11, 118], 23: [20],
};
/** The painting each tree review was made against (FLOOR_ART_VERSIONS). A
 * repainted sector fails the terrain test until its trees are checked again. */
export const RESOURCE_TREE_ART: Readonly<Record<number, string>> = {
    9: '6f2d4d67c714', 10: '7a58ffe2323c', 11: 'b1f287eb12a3', 12: 'ab6749b4ae9b', 13: '030314801683',
    14: 'f7d7e5f5efb6', 15: 'e80f50631434', 17: 'd7ad951a8435', 18: '12ef364f2466', 23: 'aab80959d69e',
};
