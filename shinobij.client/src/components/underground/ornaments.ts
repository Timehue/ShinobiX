import { finishes, type RiftCourt, type SceneTheme } from './finishes';

const tau = Math.PI * 2;

// Local space for wall reliefs is one pace across, with the origin on the lintel.
function stroke(c: CanvasRenderingContext2D, path: Path2D, color: string, weight = .018) {
    c.lineWidth = weight;
    c.strokeStyle = color;
    c.stroke(path);
}

function disk(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fillStyle = color;
    c.fill();
}

function ring(c: CanvasRenderingContext2D, radius: number, color: string, thickness: number) {
    const arc = new Path2D();
    arc.arc(0, 0, radius, 0, tau);
    stroke(c, arc, color, thickness);
}

/** Inlaid bronze, shallow enough to stand on. The elemental seals use a
 * different outline as well as a different colour, even in dimmed rooms. */
export function floorInlay(c: CanvasRenderingContext2D, theme: SceneTheme, lit: boolean, court?: RiftCourt) {
    const { style, trim, gate } = court ?? finishes[theme];
    const tomb = style === 'tomb', wind = theme === 'Wind', rift = theme === 'rift';
    c.save();
    c.globalAlpha = lit ? wind ? .56 : .76 : .37;
    const dark = '#0c111ccc', gold = trim + 'ab';
    disk(c, 0, 0, 1.07, dark.slice(0, 7) + '43');
    ring(c, 1.04, dark, .06);
    ring(c, 1.04, gold, .018);
    ring(c, .9, gold, .012);
    ring(c, .22, gold, .02);
    const petals = court?.divisions ?? (theme === 'Fire' || theme === 'Wind' || theme === 'Water' ? 3 : rift || theme === 'Earth' ? 6 : 4);
    const shape = new Path2D(court?.crest ?? (
        theme === 'Fire' ? 'M-.12-.24C-.34-.57.19-.56.01-.86C.52-.52.21-.11-.04-.26Q.22-.34.08-.54' :
        theme === 'Water' ? 'M0-.28A.33.33 0 1 1 .48-.53C.38-.67.11-.63.17-.49Q.23-.37.32-.5' :
        wind ? 'M0-.28Q-.45-.65.32-.78Q.88-.85.7-.62Q.59-.53.51-.66M-.04-.35Q-.19-.69.32-.69' :
        theme === 'Earth' ? 'M-.18-.3L-.29-.53L-.15-.78H.15L.29-.53L.18-.3Z' :
        theme === 'Lightning' ? 'M-.04-.8L-.31-.47H-.05L-.15-.25L.26-.54H.04L.22-.8Z' :
        rift ? 'M-.21-.51L0-.84L.14-.5L-.04-.27Z' :
        tomb ? 'M-.19-.35V-.72L0-.85L.19-.72V-.35ZM0-.65V-.44' :
        'M-.26-.51L0-.79L.26-.51L0-.27ZM-.32-.61L0-.88L.32-.61'));
    for (let i = 0; i < petals; i++) {
        stroke(c, shape, dark, .063);
        stroke(c, shape, gold, .028);
        disk(c, 0, -.97, .036, gate);
        c.rotate(tau / petals);
    }
    ring(c, .14, trim, .018);
    c.restore();
}

/** Timber lattice, stepped tomb niches, broken crystal and elemental carvings
 * all occupy real wall faces. No recess crosses the edge of its solid cell. */
export function relief(c: CanvasRenderingContext2D, theme: SceneTheme, h: number, deep: boolean, lamp: boolean, lit: boolean, court?: RiftCourt) {
    const { style, trim, gate, wall } = court ?? finishes[theme];
    const dark = '#100f1a', fort = style === 'fort', shrine = style === 'shrine';
    c.save();
    c.scale(1, h);
    c.globalAlpha = lit ? .96 : .46;
    const fill = (color: string, x: number, y: number, w: number, d: number) => {
        c.fillStyle = color;
        c.fillRect(x, y, w, d);
    };
    const strip = (y: number) => {
        fill(dark, -.51, y, 1.02, .058);
        fill(trim, -.49, y, .98, .009);
    };
    strip(.05);
    strip(.88);
    if (fort || shrine) {
        fill(fort ? '#3e1b10d1' : wall, -.48, .11, .96, .76);
        for (let i = -4; i <= 4; i++) {
            const x = i * .101;
            fill(dark + 'bf', x - .024, .12, .048, .75);
            fill(trim + '65', x, .12, .01, .75);
        }
        for (const y of [.24, .67]) strip(y);
        if (!lamp) {
            fill(shrine ? '#21112b' : '#521b13', -.21, .17, .42, .62);
            for (const x of [-.18, .17]) fill(trim, x, .18, .01, .58);
            c.translate(0, .44);
            ring(c, .128, trim, .023);
            stroke(c, new Path2D('M0-.105L.099 0L0 .105L-.099 0Z'), trim);
        }
    } else if (style === 'tomb') {
        for (const y of [.17, .52]) {
            fill(dark, -.38, y, .76, .29);
            fill('#0006', -.35, y, .7, .1);
            fill('#ceab7544', -.36, y + .17, .72, .12);
            for (const x of [-.25, .24]) {
                fill(trim + '94', x - .014, y + .07, .03, .2);
                disk(c, x, y + .12, .026, trim);
            }
            if (deep || y === .52) {
                disk(c, 0, y + .16, .096, '#aa9070');
                fill('#af9370', -.046, y + .21, .092, .055);
                for (const x of [-.04, .04]) disk(c, x, y + .17, .027, dark);
            }
            fill(trim + 'ab', -.4, y + .29, .8, .014);
        }
    } else if (court && !lamp) {
        riftRecess(c, court, deep);
    } else if (style === 'rift') {
        const fracture = new Path2D('M-.23 .06L.06 .28L-.04 .39L.22 .58L.07 .67L.35 .88M.06 .28L.11 .22L.32 .13M-.04 .39L-.26 .58L-.23 .69L-.42 .85');
        stroke(c, fracture, dark, .087);
        stroke(c, fracture, trim + '83', .047);
        stroke(c, fracture, gate, .012);
    } else {
        const panel = new Path2D('M-.38 .18H.38V.81H-.38Z M-.31 .25H.31V.74H-.31Z');
        stroke(c, panel, dark, .057);
        stroke(c, panel, trim + 'aa', .013);
        if (!lamp) {
            c.translate(0, .5);
            ring(c, .18, dark, .094);
            ring(c, .19, trim + 'ae', .022);
            ring(c, .134, trim + 'c3', .013);
            if (theme === 'Earth') stroke(c, new Path2D('M-.13 0L0-.13L.13 0L0 .13Z'), trim);
            else if (theme === 'Lightning') stroke(c, new Path2D('M.1-.14L-.055 0H.04L-.082 .12'), gate, .035);
            else disk(c, 0, 0, .07, deep ? gate : trim);
        }
    }
    c.restore();
}

/** The same emblem is cut into the floor and mounted on the recesses.
 * Work in wall space so the panels recede with both sides of a corner. */
function riftRecess(c: CanvasRenderingContext2D, { motif, trim, gate, cap }: RiftCourt, deep: boolean) {
    const dark = '#0f0c16';
    const carve = (path: string, tint: string, weight = .023, face?: string) => {
        const outline = new Path2D(path);
        if (face) { c.fillStyle = face; c.fill(outline); }
        stroke(c, outline, dark, weight + .047);
        stroke(c, outline, tint, weight);
    };
    // Let the painted masonry grain show through the worn relief.
    c.globalAlpha *= deep ? .88 : .71;
    c.fillStyle = cap;
    c.fillRect(-.46, .1, .92, .76);
    const gilt = trim + 'db';
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (motif === 'wheels') {
        // Raised wooden spokes with a brass band and iron hub.
        c.translate(0, .48);
        for (let i = 0; i < 10; i++) {
            c.rotate(tau / 10);
            carve('M0-.04V-.36M-.045-.34H.052', gilt, .041);
        }
        ring(c, .295, dark, .105);
        ring(c, .295, '#884217', .07);
        ring(c, .265, trim, .012);
        ring(c, .325, trim, .017);
        disk(c, 0, 0, .113, dark);
        ring(c, .09, gilt, .03);
        disk(c, 0, 0, .04, gate);
    } else if (motif === 'bamboo') {
        for (let i = -2; i <= 2; i++) {
            c.save();
            c.translate(i * .178, 0);
            c.rotate(i % 2 ? -.048 : .036);
            const y = i % 2 ? .34 : .56;
            const body = c.createLinearGradient(-.08, 0, .06, 0);
            body.addColorStop(0, '#0d231f');
            body.addColorStop(.75, '#3f7060');
            body.addColorStop(1, '#102925');
            c.fillStyle = body;
            c.fillRect(-.07, .11, .13, .75);
            c.fillStyle = gilt;
            c.fillRect(-.063, y, .13, .022);
            c.restore();
        }
        carve('M-.4 .8Q-.27 .48.2 .35M.09 .4Q-.04 .29-.02 .17Q.1 .23.09 .4M-.16 .53Q-.01 .43.22 .56Q.03 .63-.16 .53', gilt, .011, '#347959');
    } else if (motif === 'ribs') {
        for (const dir of [-1, 1]) {
            c.save();
            c.scale(dir, 1);
            for (let i = 0; i < 3; i++) {
                carve('M.39 .13Q.13 .08.06 .44Q.24 .25.39 .24Z', '#bb9463', .021, '#ba9969');
                c.translate(0, .2);
            }
            c.restore();
        }
    } else if (motif === 'masks') {
        carve('M-.45 .18Q0 .34.45 .18M0 .23V.38M-.33 .21V.71M.33 .21V.71', '#b33436');
        carve('M-.24 .28L0 .37L.24 .28L.19 .61L0 .8L-.19 .61Z', '#bb8f64', .026, '#d5b793');
        c.fillStyle = '#4a1721';
        c.fill(new Path2D('M-.17 .47L-.028 .55Q-.18 .58-.17 .47M.17 .47L.028 .55Q.18 .58.17 .47M-.06 .67L0 .6L.06 .67Z'));
        for (const x of [-.33, .33]) disk(c, x, .65, .044, trim);
    } else if (motif === 'arches') {
        carve('M-.3 .19V.83M.3 .19V.83', '#983019', .106);
        carve('M-.46 .2Q0 .28.46 .2M-.41 .38H.41', trim, .046);
        carve('M-.17 .81V.49H.17V.81M0 .49V.81', gilt, .015);
        disk(c, 0, .6, .045, gate);
    } else if (motif === 'chimes') {
        carve('M-.42 .16Q-.08 .32.42 .16M0 .23V.39M-.32 .21V.59M.32 .21V.59', gilt, .012);
        carve('M-.19 .63Q-.13 .57-.13 .46Q0 .25.13 .46Q.13 .57.19 .63Z', trim, .025, '#675434');
        disk(c, 0, .7, .046, gate);
        for (const x of [-.32, .32]) { c.fillStyle = deep ? '#cf7464' : '#cdbb9e'; c.fillRect(x-.038, .53, .076, .23); }
    } else {
        carve('M0 .11L.33 .48L0 .84L-.33 .48Z', trim, .023, '#273f75');
        carve('M-.22 .48L0 .22L.22 .48L0 .72Z', gate, .012, '#597abe');
        c.fillStyle = '#ceeef98c';
        c.fill(new Path2D('M0 .23L.22 .48L-.21 .48Z'));
    }
}

/** A face in the Drowned Prison has different fittings along each reach. */
export function prisonDetail(c: CanvasRenderingContext2D, floor: number, h: number, lit: boolean) {
    c.save();
    c.globalAlpha = lit ? 1 : .38;
    if (floor === 3) {
        const water = c.createLinearGradient(0, .24, 0, h);
        water.addColorStop(0, '#06213a17');
        water.addColorStop(.45, '#41c7da9a');
        water.addColorStop(1, '#94eeffe5');
        c.fillStyle = water;
        c.fillRect(-.27, .24, .54, h - .24);
        for (let i = -3; i <= 3; i++) {
            const x = i * .076;
            c.fillStyle = i % 2 ? '#75fff5bb' : '#0a46619a';
            c.fillRect(x, .4 + .07 * Math.cos(i), .029, h - .4);
            disk(c, x, h - .03, .058 + .013 * Math.sin(i), '#cefffd92');
        }
    }
    if (floor === 4) {
        for (const side of [-1, 1]) for (let i = 0; i < 14; i++) {
            const k = i / 13;
            const link = new Path2D();
            link.ellipse(side * (.42 - .82 * k), .14 + k * (.85 - .34 * k), .061, i % 2 ? .037 : .018, (k * .55 - .74) * side, 0, tau);
            stroke(c, link, '#080713', .047);
            stroke(c, link, i % 2 ? '#e4aa70' : '#89716a', .016);
        }
    }
    c.restore();
}
