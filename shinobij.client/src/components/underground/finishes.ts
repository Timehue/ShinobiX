import type { DungeonElement } from '../../../../shared/elemental-dungeons';

export type SceneTheme = 'prison' | 'gallery' | 'charnel' | 'deep' | 'crypt' | 'reliquary' | 'ossuary' | 'abyss'
    | 'rift' | 'fortress' | 'obsidian' | 'siege' | DungeonElement;

export function hollowTheme(floor: number, rift: boolean, water: boolean): SceneTheme {
    if (rift) return 'rift';
    if (water) return 'prison';
    return floor > 15 ? 'abyss' : floor > 10 ? 'ossuary' : floor > 5 ? 'reliquary' : 'crypt';
}

type Style = 'prison' | 'fort' | 'shrine' | 'tomb' | 'rift' | 'temple';
export type Finish = {
    style: Style;
    wall: string;
    cap: string;
    trim: string;
    light: string;
    gate: string;
    mist: string;
};

// The masonry relief keeps its original texture under the translucent glazes.
// Each family has its own profile, lintels, recesses and floor inlays.
function glaze(style: Style, wall: string, cap: string, trim: string, light: string, gate: string, mist: string): Finish {
    return { style, wall, cap, trim, light, gate, mist };
}
export const finishes: Record<SceneTheme, Finish> = {
    prison:     glaze('prison', '#0b172742', '#12213750', '#b0763e', '#ffa439', '#22e9db', '#0baca5'),
    fortress:   glaze('fort', '#7336138e', '#5b2d1fc0', '#e2ae59', '#ffad43', '#e9b659', '#c57933'),
    siege:      glaze('fort', '#672127a8', '#351524c2', '#db9c59', '#ff6431', '#ff843d', '#df3622'),
    obsidian:   glaze('fort', '#260f23c4', '#1b1724be', '#e68859', '#fa472c', '#ed4262', '#a2273b'),
    crypt:      glaze('shrine', '#36313883', '#30264587', '#c28660', '#ffa453', '#70d9d0', '#628796'),
    reliquary:  glaze('shrine', '#34234692', '#42315c9a', '#ffbf63', '#ffc545', '#ffd77d', '#8963ad'),
    ossuary:    glaze('tomb', '#393a31a3', '#86776586', '#ddc192', '#aefcde', '#aaf5d2', '#439091'),
    abyss:      glaze('shrine', '#0a233bb0', '#0a3246a1', '#5fede0', '#79e3ff', '#a67eff', '#3745c7'),
    rift:       glaze('rift', '#211541ac', '#39226899', '#ac83fb', '#b78dff', '#85c2ff', '#7337dc'),
    gallery:    glaze('tomb', '#79624295', '#bc9e7297', '#f7c578', '#ffab39', '#64dad3', '#b58a56'),
    charnel:    glaze('tomb', '#601e0a9b', '#6734229f', '#da8d50', '#ff6427', '#ffb444', '#ba3818'),
    deep:       glaze('tomb', '#152a29a6', '#2b4c52ae', '#7eafa3', '#48ecd3', '#6eeaf9', '#106c7e'),
    Fire:       glaze('temple', '#521c12a8', '#53171fab', '#fc9938', '#ff630e', '#ffba42', '#ff4a09'),
    Water:      glaze('temple', '#05374991', '#1754619d', '#86d6cf', '#f7a738', '#53edff', '#1899ca'),
    Wind:       glaze('temple', '#98613394', '#6d291abe', '#ffc866', '#ffe982', '#adffeb', '#8acab9'),
    Earth:      glaze('temple', '#7e36109e', '#bd73317e', '#f8c76c', '#ffac26', '#ffd671', '#b57114'),
    Lightning:  glaze('temple', '#16195584', '#171d479a', '#df9867', '#7eb6ff', '#97edff', '#6354ed'),
};

// One transparent atlas of sixteen fittings in reading order. The prison
// keeps its open iron ventilation grates. Its surface needs no extra fetch.
export const fittingsURL = '/underground/shrine-fittings-v1.webp';
export const fitting = {
    Fire: 0, Water: 1, Wind: 2, Earth: 3,
    Lightning: 4, rift: 5, gallery: 6, charnel: 7,
    deep: 8, reliquary: 9, ossuary: 10, abyss: 11,
    siege: 12, fortress: 13, obsidian: 14, crypt: 15,
} satisfies Record<Exclude<SceneTheme, 'prison'>, number>;

// A quest keeps its architecture on every floor. A save with an unknown
// variant can always use the original rift stonework.
function riftCourt(motif: string, crest: string, divisions: number, shrine: number, roof: boolean,
    wall: string, cap: string, trim: string, light: string, gate: string, mist: string, stone: string, hue: number) {
    return { motif, crest, divisions, shrine, roof, stone, hue, ...glaze('rift', wall, cap, trim, light, gate, mist) };
}
export type RiftCourt = ReturnType<typeof riftCourt>;
const courts = {
    'rift-legacy-echo': riftCourt('chimes', 'M0-.27C-.38-.51-.23-.68-.07-.85L0-.79L.07-.85C.23-.68.38-.51 0-.27M0-.36V-.68',
        5, fitting.Water, true, '#462c4b94','#292441c9','#ebbd82','#f6b466','#c2a0fd','#9d649f','#7c525b', 18),
    'rift-hollow-stalker': riftCourt('bamboo', 'M-.09-.24Q-.4-.62.16-.86Q.37-.39-.09-.24M-.13-.23L.12-.77',
        3, fitting.deep, false, '#12332fbd','#123339c7','#8cc5ab','#6cd6cb','#90e7bf','#087361','#025744', -109),
    'rift-beast-warren': riftCourt('ribs', 'M0-.29Q-.23-.41-.18-.78L0-.69L.18-.78Q.23-.41 0-.29',
        7, fitting.charnel, false, '#4d2e18bd','#412418bc','#e5ba78','#ff8637','#f2be63','#c45022','#794121', 136),
    'rift-engine-echo': riftCourt('wheels', 'M-.12-.34V-.64H-.08V-.83H.08V-.64H.12V-.34ZM0-.42V-.59',
        10, fitting.Lightning, false, '#2034439e','#492519bd','#db8c49','#ff9b3e','#73d2dd','#447e92','#264855', -70),
    'rift-hollow-name': riftCourt('masks', 'M-.13-.29L-.25-.74L0-.63L.25-.74L.13-.29ZM-.12-.52L0-.44L.12-.52',
        4, fitting.crypt, true, '#4b152dd1','#391329bd','#eb9686','#ff7865','#e598bc','#c13862','#6b1830', 67),
    'rift-mirror-shard': riftCourt('glass', 'M-.21-.51L0-.84L.14-.5L-.04-.27ZM0-.84L-.04-.27',
        6, fitting.rift, false, '#152845bc','#263966ae','#96b4f4','#9da2ff','#8adfff','#4743ce','#313876', -32),
    'rift-gate-heir': riftCourt('arches', 'M-.28-.75Q0-.63.28-.75M-.22-.58H.22M-.13-.69L-.18-.29M.13-.69L.18-.29',
        4, fitting.fortress, true, '#6c1a19c7','#481d1bd6','#f2be5c','#ff973b','#ffde77','#dc5425','#732117', 116),
};
export function riftCourtFor(id?: string): RiftCourt | undefined {
    return id && Object.hasOwn(courts, id) ? courts[id as keyof typeof courts] : undefined;
}
