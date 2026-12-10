/** Horizontal centre, roof top, footing and width in local cells, measured from visible art. */
export type PaintedRoof = readonly [center: number, top: number, base: number, width: number];
export const paintedPlaceRoofs: Readonly<Partial<Record<number, Readonly<Record<string, PaintedRoof>>>>> = {
    1: {
        'village': [6.49, 6.38, 7.91, 2.66],
    },
    2: {
        'stronghold': [4.19, 5.3, 7.7, 2.65],
    },
    3: {
        'stronghold': [2.1, 6.12, 8.98, 2.2],
        'flower-pickers-shelter': [6, 7.47, 9.74, 2.2],
    },
    4: {
        'stronghold': [4.01, 5.51, 10.06, 2.71],
        'shrine': [9, 2.6, 4.9, 2.23],
    },
    5: {
        'stronghold': [1.94, -0.97, 2.95, 2.92],
    },
    6: {
        'stronghold': [4.94, 4.67, 7.99, 2.13],
    },
    7: {
        'stronghold': [4.21, 1.67, 4.95, 2.77],
    },
    8: {
        'stronghold': [9.07, 5.82, 8.94, 3.12],
    },
    9: {
        'village': [6.50, 6.37, 7.91, 1.8],
    },
    10: {
        'stronghold': [3.02, 1.94, 3.85, 1.98],
    },
    11: {
        'stronghold': [3.95, 6.86, 8.74, 2.47],
    },
    12: {
        'stronghold': [6.81, 4.77, 9.78, 2.5],
    },
    13: {
        'stronghold': [4.21, 0.62, 2.84, 2.63],
    },
    14: {
        'stronghold': [4.05, 1.91, 3.65, 1.98],
    },
    15: {
        'stronghold': [7.92, 6.21, 8.89, 2.9],
        'shrine': [2.46, 6.54, 8.89, 2.88],
        'heartwood-tea-counter': [9.06, 7.44, 8.88, 1.56],
    },
    16: {
        'stronghold': [7.01, 8.25, 9.9, 2],
    },
    17: {
        'village': [6.72, 5.56, 7.81, 2.86],
    },
    18: {
        'stronghold': [8.03, 5.49, 7.98, 2.46],
    },
    19: {
        'stronghold': [7.79, 5.87, 8.87, 3.07],
    },
    20: {
        'stronghold': [7.86, 6.55, 9.76, 2.94],
        'shuttered-boathouse': [7.54, 2.6, 4.45, 1.79],
    },
    21: {
        'old-toll-booth': [6.48, 3.36, 4.56, 1.32],
        'stronghold': [6.87, 0.91, 3.08, 2.48],
    },
    22: {
        'stronghold': [9.23, 5.18, 8.08, 2.64],
    },
    23: {
        'shrine': [2.77, 6.61, 8.93, 2.55],
        'stronghold': [8.71, 6.39, 8.93, 2.58],
    },
    24: {
        'stronghold': [8.95, 6.95, 9.93, 2.74],
    },
    26: {
        'village': [6.46, 5.28, 7.72, 3.74],
    },
    27: {
        'stronghold': [8.77, 0.51, 4.08, 2.88],
        'south-watch-post': [4.83, 1.92, 3.8, 2.06],
    },
    28: {
        'stronghold': [8.06, 6.88, 9.81, 2.65],
        'lower-road-kitchen': [5.44, 2.07, 3.93, 1.71],
    },
    29: {
        'stronghold': [8.18, 0.11, 3.28, 2.19],
    },
    30: {
        'stronghold': [8.02, 1.75, 3.93, 2.0],
    },
    31: {
        'shrine': [2.95, 6.16, 8.8, 2.81],
        'stronghold': [9.04, 6.20, 8.82, 2.17],
    },
    32: {
        'stronghold': [7.96, 3.18, 5.92, 2.09],
    },
    33: {
        'stronghold': [9.01, 0.00, 2.86, 2.99],
    },
    38: {
        'gorgewatch': [8.72, 1.18, 3.92, 2.16],
    },
    42: {
        'midlands-tea-house': [2.15, 5.4, 8.02, 3.35],
    },
    44: {
        'shrine': [7.93, 7.73, 9.81, 2.51],
    },
    50: {
        'esplanade-record-house': [2.66, 6.61, 8.64, 2.23],
        'esplanade-work-yard': [9.36, 5.6, 6.78, 2.2],
    },
    52: {
        'festival-welcome': [2.1, 0.92, 2.97, 3.12],
        'festival-steps-house': [1.62, 7.06, 8.89, 2.11],
        'festival-lantern-house': [4.42, 8.22, 9.76, 1.15],
        'festival-tea-counter': [9.53, 7.04, 8.64, 1.76],
    },
    56: {
        'shrine': [2.96, 0.71, 3.11, 2.49],
    },
    60: {
        'obsidian-waystation': [4, 4.57, 6.75, 2.26],
        'obsidian-north-watch': [2.98, 0.5, 2.75, 2.13],
    },
    62: {
        'grey-landing-relay': [3.4, 5.94, 8.01, 3.15],
        'grey-landing-memorial': [7.55, 6.72, 8.86, 2.2],
    },
    67: {
        'village': [6.48, 7.10, 8.48, 2.4],
    },
    68: {
        'stronghold': [2.88, 5.88, 7.86, 2.82],
    },
    69: {
        'stronghold': [8.35, 1.12, 3.85, 3.03],
    },
    70: {
        'stronghold': [8.22, 1.42, 3.87, 2.65],
    },
    71: {
        'stronghold': [8.6, 1.05, 3.83, 3.36],
    },
    72: {
        'stronghold': [5.26, 1.52, 3.82, 2.9],
    },
    73: {
        'stronghold': [8.21, 6.29, 7.84, 3.26],
    },
    74: {
        'stronghold': [4.22, 1.93, 3.85, 3.15],
    },
};

/** The visitor sees the arch when the taller village roof is above the camera. */
export const villageGateLintels: Readonly<Partial<Record<number, number>>> = {1: 7.16, 9: 7.18, 17: 6.55, 26: 6.75, 67: 7.49};

/** Top edge of the bare counter patch while its stall is still arriving. */
export const bareWorkplaces: Readonly<Partial<Record<number, Readonly<Record<string, number>>>>> = {52: {'festival-tea-counter': 8.28}};
