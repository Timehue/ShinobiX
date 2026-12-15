import { fitting, finishes, type RiftCourt, type SceneTheme } from './finishes';
import { floorInlay, relief, prisonDetail } from './ornaments';
import { ground, project } from './projection';
import { directions, type Edge, type buildArchitecture } from './architecture';

type Surface = [number, number, number, number];
type Point = { x: number; y: number };
type Frame = { left: number; top: number; width: number; height: number };
export type Tide = 'low' | 'high' | 'current';
type Material = { face: Surface; top: Surface; shade: string; rim: string };
const block: Surface = [192, 128, 64, 64];
const slate: Surface = [320, 88, 160, 40];
const chain: Surface = [256, 128, 160, 64];
const iron: Material = { face: slate, top: block, shade: '#0e101dcc', rim: '#daae6e99' };
const copper: Material = { face: [396, 0, 12, 63], top: [415, 9, 33, 12], shade: '#43140350', rim: '#ffcd86bf' };
const down = -project(0, 0, 1).y;
const pool = [416, 128, 64, 64] as Surface;

/** Render static architecture once per change of sight. An orthographic
 * projection maps the three visible planes of each solid exactly, including
 * on browsers with GPU effects disabled. Units are one board tile. */
export function drawArchitecture(surface: CanvasRenderingContext2D, atlas: HTMLImageElement | null,
    layout: ReturnType<typeof buildArchitecture>, frame: Frame, scale: number, floor: number, tide: Tide,
    river: HTMLImageElement | null, fittings: HTMLImageElement | null, modules: Map<string, HTMLCanvasElement>, theme: SceneTheme, court?: RiftCourt) {
    const { style, trim, light: bulb, cap, wall, mist, gate: signal } = court ?? finishes[theme];
    const prison = theme === 'prison', wet = prison || theme === 'Water', castle = style === 'fort', temple = style === 'temple';
    const stone: Material = { face: chain, top: slate, shade: wall, rim: prison ? '#adcee36b' : trim + '91' };
    const pier: Material = { face: block, top: block, shade: cap, rim: prison ? '#c1dfeb93' : trim + 'be' };
    let ctx = surface;
    const { left, top, width, height } = frame;
    const inFrame = (p: Point) => p.x > left - 2 && p.x < left + width + 2 && p.y > top - 2 && p.y < top + height + 2;
    ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    let dim = false;
    function plane(x: number, y: number, z = 0, axis?: 'x' | 'y') {
        const p = project(x, y, z);
        ctx.save();
        ctx.translate(p.x, p.y);
        if (axis === 'x') ctx.transform(ground[0], ground[1], 0, down, 0, 0);
        else if (axis === 'y') ctx.transform(ground[2], ground[3], 0, down, 0, 0);
        else ctx.transform(...ground, 0, 0);
    }
    function rect(color: string | CanvasGradient, x: number, y: number, w: number, h: number) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    }
    function texture(src: Surface, x: number, y: number, w: number, h: number, tint?: string) {
        if (atlas) ctx.drawImage(atlas, ...src, x, y, w, h);
        else rect(src === pool ? '#16848b' : '#476071', x, y, w, h);
        if (tint) rect(tint, x, y, w, h);
        if (dim) rect('#020c1b93', x, y, w, h);
    }
    function line(color: string, thickness: number, ...coords: number[]) {
        ctx.beginPath();
        for (let i = 0; i < coords.length; i += 2) ctx.lineTo(coords[i], coords[i + 1]);
        ctx.lineWidth = thickness;
        ctx.strokeStyle = color;
        ctx.stroke();
    }
    function glow(x: number, y: number, r: number, color: string) {
        if (dim) return;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, color);
        g.addColorStop(1, color.slice(0, 7) + '00');
        rect(g, x - r, y - r, 2 * r, 2 * r);
    }
    // Extrude a footprint from base to crown. Each face has its own UVs,
    // edge light and occlusion, including the submerged courses of the wall.
    function box(cx: number, cy: number, base: number, crown: number, w: number, d: number, material: Material) {
        const x = cx - w / 2, y = cy - d / 2, h = crown - base;
        for (const front of [true, false]) {
            const span = front ? w : d;
            plane(front ? x : x + w, front ? y + d : y, crown, front ? 'x' : 'y');
            texture(material.face, -.003, -.003, span + .006, h + .006, material.shade);
            const shade = ctx.createLinearGradient(0, 0, 0, h);
            shade.addColorStop(0, front ? '#03091135' : '#03091176');
            shade.addColorStop(1, base < 0 ? '#020919ec' : '#0a0c1c68');
            rect(shade, 0, 0, span, h);
            if (h > .45) {
                for (let i = .25; i < h; i += .25) {
                    const split = span * (Math.round(i * 4) % 2 ? .37 : .7);
                    line('#060c1e9c', .018, 0, i, span, i);
                    if (span > .58) line('#040b148a', .014, split, i - .25, split, i);
                }
            }
            ctx.restore();
        }
        plane(x, y, crown);
        ctx.save();
        if (w < d) { ctx.translate(w, 0); ctx.rotate(Math.PI / 2); }
        const topTexture = Math.max(w, d) < Math.min(w, d) * 1.5 && material === stone ? block : material.top;
        texture(topTexture, 0, 0, Math.max(w, d), Math.min(w, d), material === stone || material === pier ? prison ? undefined : cap : material.shade);
        ctx.restore();
        line('#080d1d', .024, 0, d, 0, 0, w, 0, w, d, 0, d);
        if (!dim) line(material.rim, .013, .012, d - .01, w - .01, d - .01, w - .01, .01);
        ctx.restore();
    }

    const edges = layout.edges.filter(e => inFrame(project(e.x, e.y)));
    const floors = layout.floors.filter(t => inFrame(project(t.x, t.y)));
    // Reflected cell light and broken ripples where the piers meet the
    // submerged plinth. Anchor them to world coordinates during a camera pan.
    for (const { x, y, side, role, lit } of edges) {
        const [dx, dy] = directions[side];
        dim = !lit;
        const cx = x + dx * .36, cy = y + dy * .36;
        const p = project(cx, cy, -.57);
        glow(p.x, p.y, 1.84, '#000715c0');
        if (dim) continue;
        const bright = role === 'gate' || role === 'bars';
        plane(cx, cy, -.58);
        ctx.rotate(side * Math.PI / 2);
        glow(0, -.28, bright ? 1.84 : 1.12, bright ? mist + '95' : mist + '52');
        ctx.restore();
        let seed = 1 + Math.abs((x * 921 + y * 1771 + side * 977) * 2);
        const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
        if (!wet) {
            for (let j = 0; j < 5; j++) {
                const x = p.x + (random() - .5) * 1.7, y = p.y + random() * 1.08;
                rect(bulb + '9a', x, y, .014, .012 + random() * .031);
            }
            continue;
        }
        for (let j = 0; j < 24; j++) {
            const weight = random();
            const a = p.x + (random() - .5) * 1.4;
            const b = p.y + (random() - .48) * .63 * (1 + weight);
            line(j % 4 ? '#44c6bd38' : bright ? '#74eae38c' : '#3bb3be68', .005 + random() * .011, a, b, a + random() * .2, b - .011);
        }
    }
    for (const { x, y, lit, bridge } of floors) {
        dim = !lit;
        plane(x, y);
        const random = (x * 31 + y * 17 + x * y * 7 + floor) % 13;
        // Stagger the joints beneath the water. Vary the tile and its mirror
        // independently to keep long galleries free of repeated patterns.
        if (random % 2) { ctx.translate(1, 0); ctx.scale(-1, 1); }
        if (!prison) {
            // Trim the exterior glow at the actual floor. Fine joints and an
            // edge bevel carry the underlying room painting over the grid.
            ctx.globalCompositeOperation = 'destination-out';
            rect('#000', -.005, -.005, 1.01, 1.01);
            ctx.globalCompositeOperation = 'source-over';
            if (lit) {
                rect(bridge ? '#0a102340' : random < 7 ? '#20193914' : '#13111c08', 0, 0, 1, 1);
                if (court) rect(court.stone + (random % 3 ? '36' : '48'), -.004, -.004, 1.008, 1.008);
                line('#07122342', .013, 0, 1, 0, 0, 1, 0);
                line('#fff5d21b', .012, 0, .984, .984, .984, .984, 0);
            }
        } else texture([random % 3 * 64, random % 5 < 2 ? 64 : 0, 64, 64], -.009, -.009, 1.018, 1.018,
            random < 5 ? '#0a233444' : '#031d3430');
        if (bridge && (prison || castle || theme === 'Wind')) {
            if (bridge === 'x') { ctx.translate(1, 0); ctx.rotate(Math.PI / 2); }
            for (let j = 0; j < 4; j++) {
                texture([409, 9, 47, 13], .006, j / 4, .988, .24, j % 2 ? '#11243680' : '#0b293e92');
                line('#8ce1db52', .016, .02, j / 4, .98, j / 4);
            }
            for (const end of [.08, .89]) rect('#dbac62', end, .07, .035, .035);
        }
        ctx.restore();
    }
    for (const { x, y, lit } of layout.seals) {
        if (!inFrame(project(x, y))) continue;
        dim = !lit;
        plane(x, y);
        if (!prison) {
            floorInlay(ctx, theme, lit, court);
            ctx.restore();
            continue;
        }
        ctx.beginPath();
        ctx.arc(0, 0, 1.06, 0, 2 * Math.PI);
        ctx.clip();
        texture([192, 0, 128, 128], -1.11, -1.11, 2.22, 2.22, '#0e56692e');
        ctx.restore();
    }
    if (tide !== 'low') {
        for (const { x, y, lit } of floors) {
            if (!lit) continue;
            plane(x, y);
            rect(tide === 'high' ? '#0e92bd38' : '#0eadae50', -.005, -.005, 1.01, 1.01);
            if (river && tide === 'current') {
                ctx.drawImage(river, (x % 4) * 100, (y % 4) * 100, 100, 100, 0, 0, 1, 1);
            }
            ctx.restore();
        }
    }
    // Feather the reflection in texture space so the pool of light dissolves
    // into the water without outlining an extra circular tile.
    const reflection = ctx.canvas.ownerDocument.createElement('canvas');
    reflection.width = 128;
    reflection.height = 64;
    const lampMask = reflection.getContext('2d');
    if (wet && atlas && lampMask) {
        lampMask.drawImage(atlas, 34, 130, 123, 56, 0, 0, 128, 64);
        lampMask.globalCompositeOperation = 'destination-in';
        const fade = lampMask.createRadialGradient(64, 0, 2, 64, 0, 60);
        fade.addColorStop(0, '#fff');
        fade.addColorStop(.5, '#ffffff9c');
        fade.addColorStop(1, '#fff0');
        lampMask.fillStyle = fade;
        lampMask.fillRect(0, 0, 128, 64);
    }
    for (const edge of edges) {
        const { x, y, side, role, lamp, lit } = edge;
        dim = !lit;
        plane(x, y);
        ctx.rotate(side * Math.PI / 2);
        const g = ctx.createLinearGradient(0, 0, 0, .74);
        g.addColorStop(0, '#010918c2');
        g.addColorStop(.3, '#01111f67');
        g.addColorStop(1, '#03192600');
        rect(g, -.5, 0, 1, .74);
        if (lit && (lamp || role === 'bars') && (side === 0 || side === 3)) {
            glow(0, .12, 1.38, bulb + '75');
            if (wet) {
                ctx.save();
                ctx.globalAlpha = .72;
                ctx.globalCompositeOperation = 'screen';
                ctx.drawImage(reflection, -.76, -.01, 1.52, 1.29);
                ctx.restore();
            }
        }
        if (role === 'gate') {
            glow(0, .18, .94, signal + '99');
            if (wet) texture(pool, -.5, -.32, 1, .52);
            else {
                texture(slate, -.5, -.32, 1, .52, wall);
                if (lit) rect(signal + '94', -.5, -.18, 1, .27);
            }
            for (const ny of [-.26, .17]) {
                rect('#0c1e29', -.52, ny, 1.04, .092);
                rect('#e1bc77', -.52, ny, 1.04, .024);
            }
            for (const ny of [.53, .72]) {
                line('#021c2b', .088, -.17, ny, 0, ny - .14, .17, ny);
                line(lit ? prison ? '#bcfff0' : '#fff8d7' : '#789b9b', .039, -.17, ny, 0, ny - .14, .17, ny);
            }
        }
        ctx.restore();
    }
    // Order the independent modules by ground contact, never by grid index.
    // A discovered threshold can show a sliver of its far landing. Shade
    // its open edges in floor space so the cut follows the angle of the bridge.
    for (const { x, y, side } of layout.fog) {
        if (!inFrame(project(x, y))) continue;
        plane(x, y);
        ctx.rotate(side * Math.PI / 2);
        const fade = ctx.createLinearGradient(0, 0, 0, .64);
        fade.addColorStop(0, '#040d19f2');
        fade.addColorStop(.5, '#06102083');
        fade.addColorStop(1, '#07111e00');
        rect(fade, -.51, -.014, 1.02, .67);
        ctx.restore();
    }
    // Short foreground parapets leave a clear line of sight to every tile.
    const draw: { depth: number; paint: () => void }[] = [];
    // Repeated piers and wall sections share their raster at this scale.
    // Entering another room can reuse the masonry without replaying every
    // bevel, chain and brick on the movement key's frame.
    const submit = (x: number, y: number, lit: boolean, id: string, radius: number, paint: () => void, bias = 0, headroom = 1.65) => {
        const p = project(x, y);
        draw.push({ depth: p.y + bias, paint: () => {
            dim = !lit;
            const key = (lit ? '+' : '-') + id;
            const ox = Math.ceil(radius * scale), oy = Math.ceil(headroom * scale);
            let part = modules.get(key);
            if (!part) {
                part = surface.canvas.ownerDocument.createElement('canvas');
                part.width = 2 * ox;
                part.height = oy + Math.ceil(1.15 * scale);
                const layer = part.getContext('2d');
                if (!layer) { paint(); return; }
                layer.setTransform(scale, 0, 0, scale, ox - p.x * scale, oy - p.y * scale);
                ctx = layer;
                paint();
                ctx = surface;
                modules.set(key, part);
            }
            surface.save();
            surface.resetTransform();
            surface.drawImage(part, Math.round((p.x - left) * scale) - ox, Math.round((p.y - top) * scale) - oy);
            surface.restore();
        } });
    };
    function lantern(x: number, y: number, z: number) {
        const p = project(x, y, z);
        ctx.save();
        ctx.translate(p.x, p.y);
        glow(0, 0, .98, bulb + '6e');
        glow(0, 0, .44, bulb + 'b9');
        rect('#221926', -.082, -.154, .164, .31);
        rect(dim ? '#936232' : bulb, -.073, -.129, .146, .25);
        if (!dim) rect('#fff2a9', -.044, -.108, .088, .208);
        for (const k of [-1, 1]) {
            rect('#3d2016', -.103, k * .123 - .015, .206, .03);
            rect('#f9a743', -.083, k * .123 - .014, .166, .009);
            rect('#573119', k * .045, -.115, .009, .23);
            rect('#6c3616', -.081, k * .055, .16, .009);
        }
        line('#190f16', .026, -.094, -.14, 0, -.204, .094, -.14);
        glow(0, 0, .21, bulb + '78');
        ctx.restore();
    }
    function segment(e: Edge) {
        const { side, x, y, role, lit } = e;
        const lamp = e.lamp || (prison && floor === 2 && role === 'stone');
        const [dx, dy] = directions[side];
        const alongX = dx === 0, far = dx + dy < 0;
        if (role === 'breach') {
            const cx = x + dx * .51, cy = y + dy * .51;
            submit(cx, cy, lit, 'breach' + side, .9, () =>
                box(cx, cy, -.7, -.07, alongX ? 1.02 : 1.13, alongX ? 1.13 : 1.02, stone));
            return;
        }
        const rail = role === 'rail' || role === 'parapet', bars = role === 'bars', gate = role === 'gate';
        const depth = bars ? 1.32 : role === 'rail' ? .17 : .34;
        const cx = x + dx * (depth / 2 - .025), cy = y + dy * (depth / 2 - .025);
        const z = role === 'parapet' ? .28 : rail ? .13 : far ? (bars ? 1.29 : style === 'tomb' ? 1.18 : 1.13) : .23;
        const length = 1.03;
        const seed = Math.floor(x * 17 + y * 11 + floor * 5);
        const banner = seed % 4 === 0 && !bars && !lamp;
        // Reserve the back niche of a small sanctuary for its guardian.
        const crown = bars && !prison && !(temple && side === 0);
        const finish = role !== 'stone' ? role : far
            ? lamp ? 'bulb' : banner ? 'cloth' : seed % 3 ? 'bars-dark' : 'stone'
            : seed % 4 !== 3 ? 'chain' : 'stone';
        const eaves = (temple && theme !== 'Earth' || castle || style === 'shrine' || court?.roof) && far && !rail;
        if (!gate) submit(cx, cy, lit, finish + side, lamp && far ? 1.28 : .96, () => {
            const w = alongX ? length : depth, d = alongX ? depth : length;
            box(cx, cy, far ? 0 : -.62, z, w, d, stone);
            box(cx, cy, z - .07, z + .04, w + .028, d + .028, rail ? copper : stone);
            if (eaves) {
                // Projected timber lintel and raised roof ridge. Each roof
                // stops short of a doorway, including open side passages.
                box(cx, cy, z + .025, z + .105, w + .13, d + .13, iron);
                box(cx, cy, z + .102, z + .173, w + .045, d + .045, pier);
                if (!bars) box(cx, cy, z + .167, z + .21, alongX ? 1.045 : .105, alongX ? .105 : 1.045, copper);
            }
            if (crown) {
                const foot = z + (eaves ? .175 : .04);
                box(cx, cy, foot, foot + .042, .64, .64, copper);
                box(cx, cy, foot + .042, foot + .084, .57, .57, iron);
                if (fittings) {
                    const slot = court?.shrine ?? fitting[theme], square = fittings.naturalWidth / 4;
                    const p = project(cx, cy, foot + .072), size = far ? .91 : .71;
                    glow(p.x, p.y - size * .42, size * .66, bulb + '65');
                    ctx.save();
                    ctx.globalAlpha = lit ? 1 : .42;
                    ctx.drawImage(fittings, slot % 4 * square, Math.floor(slot / 4) * square, square, square,
                        p.x - size / 2, p.y - size * .89, size, size);
                    ctx.restore();
                }
            }
            if (bars && prison) {
                // A grate lets the recessed cell breathe above the water.
                plane(cx, cy, z + .045);
                if (!alongX) ctx.rotate(Math.PI / 2);
                rect('#090c1b', -.39, -.49, .78, .98);
                glow(0, 0, .55, '#e879314d');
                for (let i = -3; i <= 3; i++) {
                    rect('#343444', i * .1 - .017, -.49, .043, .98);
                    rect('#7b7773', i * .1 + .014, -.48, .008, .96);
                }
                for (const end of [-.45, .4]) {
                    rect('#262132', -.405, end, .81, .065);
                    rect('#b08c5d', -.405, end, .81, .012);
                    for (const fx of [-.36, .35]) rect('#fdc278', fx, end + .012, .022, .022);
                }
                ctx.restore();
            }
            const px = cx + (alongX ? 0 : w / 2);
            const py = cy + (alongX ? d / 2 : 0);
            plane(px, py, z, alongX ? 'x' : 'y');
            if (!prison && far && !rail) {
                if (finish === 'stone' || finish === 'cloth' && style === 'rift') {
                    // Expose stretches of the brickwork between crests.
                    rect(trim + '97', -.5, .08, 1, .022);
                    rect(trim + '77', -.5, z - .12, 1, .017);
                } else {
                    relief(ctx, theme, z, bars, lamp, lit, court);
                }
            } else if (far && !rail) {
                if (banner || bars || (!lamp && seed % 3 !== 0)) {
                    rect('#090f1e', -.46, .04, .92, z - .055);
                    const src: Surface = banner ? [392, 0, 87, 88] : [320, 0, 72, 88];
                    texture(src, -.447, .062, .894, z - .093, lamp || bars || banner ? undefined : '#14193182');
                    if (!banner) {
                        for (let k = 0; k <= 5; k++) {
                            const edge = -.338 + k * .129;
                            rect('#140d11d9', edge, z * .28, .035, z * .56);
                            rect('#f199496e', edge + .006, z * .28, .009, z * .56);
                        }
                        glow(.01, z * .65, .56, bars ? '#ff9b234c' : '#e6751e2f');
                    }
                }
                rect('#121324', -.5, 0, 1, .074);
                rect('#e3b27081', -.5, 0, 1, .013);
                if ((floor === 3 && bars) || floor === 4) prisonDetail(ctx, floor, z, lit);
            } else if (!rail) {
                // The cut face is still masonry below the water line.
                texture(chain, -.49, .055, .98, .44, prison ? '#0c1c2b6b' : wall);
                if (!prison) {
                    rect(trim + '9f', -.48, .062, .96, .018);
                    rect(trim + '68', -.48, .33, .96, .015);
                }
                const fade = ctx.createLinearGradient(0, .09, 0, .79);
                fade.addColorStop(0, '#02121c0a');
                fade.addColorStop(1, '#041723f2');
                rect(fade, -.5, .055, 1, .76);
            }
            if ((prison || style === 'tomb') && !far && !rail && !bars && seed % 4 !== 3) {
                // Chains between the parapet anchors, with a glint along
                // each upper link. Keep the silhouette below the walk plane.
                for (let i = 0; i <= 12; i++) {
                    const u = i / 12, v = .13 + .63 * u * (1 - u);
                    const k = u * .91 - .45;
                    ctx.beginPath();
                    ctx.ellipse(k, v, .047, i % 2 ? .028 : .013, .6 - 1.2 * u, 0, Math.PI * 2);
                    ctx.strokeStyle = '#080d18';
                    ctx.lineWidth = .032;
                    ctx.stroke();
                    ctx.strokeStyle = dim ? '#363748' : '#ab8662';
                    ctx.lineWidth = .009;
                    ctx.stroke();
                }
            }
            ctx.restore();
            if (lamp && far) {
                const lx = x - dx * .13, ly = y - dy * .13;
                const mount = project(lx, ly, z + .04), bulb = project(lx, ly, z - .56);
                line('#20141d', .032, mount.x, mount.y, bulb.x, bulb.y);
                line('#b87e4d', .009, mount.x, mount.y, bulb.x, bulb.y);
                lantern(lx, ly, z - .56);
            }
        }, 0, crown && far ? 2.32 : 1.65);

        // Stone piers, iron straps and peaked bronze caps on the gateposts.
        const signs = gate || bars ? [-1, 1] : [1];
        for (const sign of signs) {
            const along = sign * .5, inset = gate ? .1 : rail ? .055 : .065;
            const px = x + dx * inset + (alongX ? along : 0);
            const py = y + dy * inset + (alongX ? 0 : along);
            const size = gate ? .245 : rail ? .16 : bars ? .3 : .23;
            const high = gate ? (far && !e.joined ? 1.42 : .47) : z + (eaves ? .235 : rail ? .18 : .12);
            const stud = gate || (!rail && !!(seed % 2));
            submit(px, py, lit, ['pier', role, far, high, stud].join('/'), .44, () => {
                box(px, py, far ? .006 : -.65, high, size, size, pier);
                box(px, py, high - .17, high - .09, size + .054, size + .054, gate ? copper : iron);
                box(px, py, high - .05, high + .046, size + .085, size + .085, pier);
                if (stud) {
                    box(px, py, high + .046, high + .066, size * .34, size * .34, copper);
                }
                if (gate) {
                    box(px, py, high + .046, high + .101, size * .63, size * .63, copper);
                    const p = project(px, py, high + .11);
                    glow(p.x, p.y, .37, signal + '92');
                    rect(lit ? '#fffce6' : '#58707b', p.x - .034, p.y - .035, .068, .07);
                } else if (!prison && !rail) {
                    box(px, py, high - .38, high - .33, size + .03, size + .03, copper);
                    if (style === 'rift' && (!court || court.motif === 'glass') && far && lit && stud && !bars) {
                        const p = project(px, py, high + .2);
                        glow(p.x, p.y, .27, bulb + 'ad');
                        line(signal, .04, p.x - .062, p.y, p.x, p.y - .152, p.x + .061, p.y, p.x, p.y + .114, p.x - .062, p.y);
                    }
                }
            }, .31);
        }
    }
    const perimeter = new Set(edges.filter(e => e.role === 'stone').map(e => e.x + '/' + e.y));
    for (const e of edges) {
        segment(e);
        if (e.side % 2 || e.role !== 'stone') continue;
        const rear = e.side === 0;
        for (const end of [-.5, .5]) {
            const corner = e.x + end;
            if (!perimeter.has(corner + '/' + (e.y + (rear ? .5 : -.5)))) continue;
            const x = corner + end * .23, y = e.y + (rear ? -.115 : .115);
            const z = rear && end < 0 ? 1.34 : rear ? 1.15 : .44;
            submit(x, y, e.lit, 'corner' + z, .46, () => {
                box(x, y, rear && end < 0 ? 0 : -.61, z, .44, .44, pier);
                box(x, y, z - .15, z - .045, .475, .475, iron);
                box(x, y, z - .045, z + .065, .51, .51, pier);
                box(x, y, z + .065, z + .12, .25, .25, copper);
            }, .36);
        }
    }
    draw.sort((a, b) => a.depth - b.depth);
    for (const item of draw) item.paint();
    const tint = prison ? ['', '', '#fd9c2616', '#165adc1c', '#1f253937', '#0971541a'][floor] : undefined;
    if (tint) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        rect(tint, left, top, width, height);
        ctx.restore();
    }
}
