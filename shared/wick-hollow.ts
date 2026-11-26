// North is up. Blank cells are bedrock. Dots are floor, colons are cut steps,
// Tildes are deep water, 'o' marks a stepping stone in the pool.
export const WICK_HOLLOW_ROWS = [
    '',
    '',
    '',
    '',
    '                          ...   ..',
    '                          ...   ...',
    '                     ...  .........',
    '                     ..............',
    '                 ................',
    '                ...........  ::.',
    '                .::....      ::.',
    '    ....        .::.         ......',
    '  ........      .::.         ......',
    '  ........  ..........       ......',
    '......................          ...',
    '......................          ...',
    '..................              ...',
    '  ........                      ...',
    '     ..                    ........',
    '     ..                    ........',
    '     ........              ........',
    '     ........              ........',
    '     ........               ...',
    '        ......              ...',
    '    .........~~~~~~~~~~~    ...',
    '    .........~~~~~~~~~~~ ......',
    '  .........~~~~~~~~~~~~~~......',
    '  .........~~~~~~~~~~~~........',
    '  ............~~~~~~~~~........',
    '  ............ooooooooo........',
    '    .....~~~~~~~~~o~~~~.......',
    '       ..~~~~~~~~~o~~',
    '     ....~~~~~~~~~o~~ ::',
    '         ~~~~~~~~~o~~.::.',
    '             ~~~~........',
    '                 ........',
    '',
    '',
] as const;

// The rock clusters sit on wall ledges overlooking the corridor.
export const WICK_ROCK_LEDGES = [
    [27,3], [33,3], [22,5], [24,6], [19,7], [7,10], [33,10],
    [14,12], [10,13], [29,17], [31,17], [10,19], [25,24], [3,25],
] as const;

export const WICK_LAMPS = [[5,10], [17,7], [13,22], [27,24]] as const;
export const WICK_GUARDIAN_TEMPLATE = 'rare-5';

export function hollowTile(x:number,y:number) { return WICK_HOLLOW_ROWS[y]?.[x] ?? ' '; }

export function hollowWalkable(tile:string) {
    return tile==='.' || tile===':' || tile==='o';
}
