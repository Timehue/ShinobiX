import * as THREE from "three";
import { showdownProjectileSample } from "./showdown-contact-vfx";
import type { PetArenaStyle } from "./pet-arena-style";

type Mark = readonly number[];
type Shot = {
    active: boolean;
    progress: number;
    arc?: number;
    path?: Parameters<typeof showdownProjectileSample>[0];
};

export interface SignatureFrame {
    caster: Mark;
    style?: PetArenaStyle;
    aim: Mark;
    hits: readonly Mark[];
    source?: THREE.Vector3;
    eye: THREE.Vector3;
    /** Portrait blend for the opening fan only. The actual shot never bends to fit. */
    portrait: number;
    element: string;
    move: string;
    /** Normalized channel, flight and contact. Negative contact is still in flight. */
    gather: number;
    travel: number;
    after: number;
    shot: Shot;
    siphon: boolean;
}

// Edge, highlight and brush cell in the shared coat painting. Rows count up
// from the bottom. The 384x192 inlays are above their 256x192 companion
// flares, which begin one third of the way across the painting after the fur.
const TONES: Record<string, readonly [number, number, number, number]> = {
    Bind: [0x4723ad, 0xc094ff, 0, 2],
    Physical: [0x854121, 0xffe7ad, 1, 2],
    Fire: [0xff1803, 0xff7c05, 0, 3],
    Water: [0x075cff, 0x14edff, 1, 3],
    Wind: [0x00b789, 0x80ff7c, 2, 3],
    Earth: [0xba4304, 0xffb52b, 1, 2],
    Lightning: [0x8646ff, 0xffc71a, 0, 2],
};

const { PI, sin, cos, max, min } = Math;
const ramp = THREE.MathUtils.smoothstep;
const turn = 2 * PI;

/** Tidal moves throw spray. Only ice techniques rain shards or freeze the floor. */
export function signatureFreezes(element: string, move: string) {
    return element === "Water" && /Glaci|Frost|Zero/.test(move);
}

// Each wide pass pulls colour out of an existing painted inlay or flare.
// Narrow passes supply a shaded edge and a moving sliver of reflected light.
// Use the same dry brush grain that breaks up the animal's coat.
const INK_FRAGMENT = `varying vec4 pen;
varying float radius,nib;
uniform vec3 hot,edge;
uniform float age;
uniform sampler2D pigment;
uniform vec2 cell;
void main(){
    bool ward=pen.z<0.;
    vec3 dark=ward ? vec3(.012,.32,.73) : edge;
    vec3 sun=ward ? vec3(.61,.96,1.) : hot;
    float p=pen.x, phase=age*6.-nib*11.;
    float y=pen.y/radius;
    float bow=sin(3.14159*p);
    float load=sin(7.*p-phase*.77);
    float u=p+.071*bow*load;
    vec2 grainUV=vec2(fract(.74*u-age*.31+nib),.5+y*.47+.023*load);
    float grain=texture2D(pigment,(.04+.92*grainUV)/vec2(3.,4.)).r-.5;
    float d=abs(y);
    float opacity=abs(pen.z);
    if(abs(pen.w)>1.5){
        float a=abs(pen.w)-2.;
        float v=.5+sign(pen.w)*y*.466+.08*bow*load+.064*grain;
        vec2 tile=ward ? vec2(1.,3.) : cell;
        float columns=3.;
        if(a>.5){
            tile+=vec2(1.5,-2.);
            if(a>.95&&tile.x<2.&&tile.y<.5)tile.x+=2.;
            columns=4.5;
            v+=(.49+.25*nib)*(u-.5);
        }
        vec3 ink=texture2D(pigment,(tile+clamp(vec2(u,v),.022,.978))/vec2(columns,8.),-.45).rgb;
        float value=max(max(ink.r,ink.g),ink.b);
        float edgeDist=d+.17*grain+.14*load*y;
        float coverage=smoothstep(.035,.37,value+.096*grain);
        float fade=(1.-smoothstep(.7,1.,edgeDist))*smoothstep(0.,.084,min(min(u,1.-u),min(v,1.-v)));
        vec3 lit=mix(dark,sun,a);
        vec3 body=ink*ink*(.78+.46*a+.41*grain);
        if(!ward&&cell.x>1.5)body*=mix(vec3(.038,.79,.74),vec3(.84,1.04,.96),a);
        float vein=pow(max(0.,1.-abs(y-.12*load)),3.)*bow;
        vec3 col=mix(body,lit*value,.19)+lit*vein*.2;
        gl_FragColor=vec4(col,coverage*.94+vein*.05)*opacity*fade;
        return;
    }
    float drift=.095*load*bow+.089*grain;
    float depth=abs(y+drift);
    float w=clamp(fwidth(y)*.5,.014,.35);
    float pressure=.32+.17*bow+.08*load+.095*grain;
    float cut=1.-smoothstep(pressure-w,pressure+w,depth);
    float body=1.-smoothstep(pressure*.72-w,pressure*.72+w,depth);
    float hotEdge=abs(y+drift+.105+.038*load);
    float stroke=1.-smoothstep(.045-w,.091+w,hotEdge);
    float spark=smoothstep(.42,.99,sin(11.*u-phase*1.56));
    float fleck=(1.-smoothstep(.01,.043+w,abs(y-.64-.09*load)))*spark;
    float halo=(1.-d)*(1.-d);
    vec3 pastel=mix(dark,sun,pen.w);
    vec3 colour=dark*(.16*cut+.48*halo)+pastel*(.71*body+.58*fleck);
    colour+=mix(sun,vec3(1.),.58+.41*spark)*stroke*(.71+.52*pen.w);
    float alpha=.84*cut+.15*body+.36*fleck;
    gl_FragColor=vec4(colour,min(alpha,1.))*opacity;
}`;

/** All the strokes, including splash, share one indexed draw and one material.
 * Give a stroke a hot core, a broken edge and a soft coloured penumbra. The
 * outer light adds to the painting. The saturated edge stays visible on stone
 * and snow, even with neither bloom nor dynamic lights on a phone. */
export function createArenaBrush(layers: number, pigment: THREE.Texture, slots?: number) {
    const detail = min(3, max(1, Math.floor(layers)));
    const steps = 12 + 4 * detail;
    const stride = steps + 1;
    // A full storm at High can use 40 strokes at each of three hits.
    // Reserve space for the siphon, live wake and extra primary accents.
    const capacity = slots ?? 3 * (25 + 6 * detail);
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(capacity * stride * 6), 3).setUsage(THREE.DynamicDrawUsage);
    const ink = new THREE.BufferAttribute(new Float32Array(capacity * stride * 8), 4).setUsage(THREE.DynamicDrawUsage);
    const indices = new Uint16Array(6 * steps * capacity);
    for (let i = 0, k = 0; i < capacity; i++) {
        for (let j = 0; j < steps; j++) {
            const a = 2 * (i * stride + j);
            indices[k++] = a; indices[k++] = a + 1; indices[k++] = a + 2;
            indices[k++] = a + 2; indices[k++] = a + 1; indices[k++] = a + 3;
        }
    }
    geometry.setAttribute("position", position);
    geometry.setAttribute("stroke", ink);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const uniforms = {
        hot: { value: new THREE.Color() }, edge: { value: new THREE.Color() }, age: { value: 0 },
        pigment: { value: pigment }, cell: { value: new THREE.Vector2() },
    };
    const material = new THREE.ShaderMaterial({
        uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: `attribute vec4 stroke;varying vec4 pen;varying float radius,nib;
void main(){
 pen=stroke;
 radius=abs(stroke.y);
 nib=fract(float(gl_VertexID / ${stride * 2})*.618034);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`,
        fragmentShader: INK_FRAGMENT,
    });
    material.forceSinglePass = true;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;

    const points = Array.from({ length: stride }, () => new THREE.Vector3());
    const widths = new Float32Array(stride);
    const tangent = new THREE.Vector3(), side = new THREE.Vector3(), view = new THREE.Vector3();
    const eye = new THREE.Vector3();
    let paths = 0;
    function point(i: number, x: number, y: number, z: number, width: number) {
        points[i].set(x, y, z);
        widths[i] = width;
    }
    // Extrude in the plane normal to the view vector, or flat on the paving.
    // Recompute from the same centreline on a camera cut. Never keep a trail
    // of previous screen positions or move a stroke with the frame counter.
    // Fine filaments keep the original colour mix in [0,1]. Broad ribbons
    // carry the mix plus two and a sign for mirrored, paired brushwork.
    function stroke(opacity: number, accent: number, ground = false, brush = 0, flight = false, ward = false) {
        if (opacity <= .001) return;
        // A ward may overlap an incoming stroke of any element. Reserve
        // the opacity sign for the ward's independent pigment in this draw.
        if (ward) opacity = -opacity;
        const tone = brush ? Math.sign(brush) * (2 + accent) : accent;
        const start = 2 * stride * paths++;
        // The wake spirals around the flight path. Its own tangent can turn
        // back towards the caster several times before the shot clears the
        // muzzle. Use one projected flight axis so the two edges never swap.
        if (flight) tangent.subVectors(points[steps], points[0]);
        for (let j = 0; j <= steps; j++) {
            const p = points[j], index = start + 2 * j;
            if (!flight) tangent.subVectors(points[min(j + 1, steps)], points[max(j - 1, 0)]);
            if (ground) side.set(-tangent.z, 0, tangent.x);
            else side.crossVectors(view.subVectors(eye, flight ? points[0] : p), tangent);
            side.setLength(widths[j] * (Math.abs(brush) || 1));
            position.setXYZ(index, p.x - side.x, p.y - side.y, p.z - side.z);
            position.setXYZ(index + 1, p.x + side.x, p.y + side.y, p.z + side.z);
            // Interpolate distance and radius separately. Directly blending
            // -1..1 across a tapered quad kinks each line at the diagonal.
            const width = max(.0001, widths[j]);
            ink.setXYZW(index, j / steps, -width, opacity, tone);
            ink.setXYZW(index + 1, j / steps, width, opacity, tone);
        }
    }

    // The branch roots live on the same vertices as the main discharge.
    // Keep bends in world space while the camera moves or hit-stop holds.
    const spine = Array.from({ length: stride }, () => new THREE.Vector3());
    function discharge(x: number, y: number, z: number, tx: number, ty: number, tz: number,
        phase: number, weight: number, alpha: number, seed: number, crown = false) {
        if (alpha < .002 || weight <= 0) return;
        const dx = tx - x, dy = ty - y, dz = tz - z;
        const run = Math.hypot(dx, dz), span = min(1, Math.hypot(run, dy) * .39);
        if (!span) return;
        const sky = dy < -3;
        const ax = run > .001 ? dz / run : 1, az = run > .001 ? -dx / run : 0;
        const scale = span * weight, beat = phase * 5.2 + seed;
        for (let j = 0; j <= steps; j++) {
            const t = j / steps, arch = sin(t * PI), wave = scale * arch;
            const kink = .18 * sin(j * 2.14 + seed) + .067 * sin(j * 30.72 - beat);
            const slash = (.41 * sin(t * 9.1 + seed) + .19 * cos(beat + j * .82) + kink) * wave;
            const lift = (.24 * cos(j * .73 + seed) + .19 * sin(j * 2.49 + beat)) * wave;
            // The two prongs of an antler cast rise from a narrow root.
            // Clear the brow before opening the fork across the lane.
            const p = spine[j].set(x + dx * t + ax * slash + (sky ? az * lift : 0),
                max(.07, y + dy * t + (sky ? 0 : lift) + (crown ? 1.92 * wave : 0)),
                z + dz * t + az * slash - (sky ? ax * lift : 0));
            point(j, p.x, p.y, p.z, (.16 + .13 * arch + .21 * kink) * scale * (crown ? min(1, .16 + t * 2.8) : 1));
        }
        stroke(.97 * alpha, .05, false, -2.36, true);
        stroke(alpha, .14, false, 0, true);
        stroke(.9 * alpha, .98, false, .78, true);
        for (let i = 0; i < 2 + detail; i++) {
            const k = Math.round(steps * (.22 + .119 * i));
            const from = spine[k], next = spine[k + 3];
            const side = (i % 2 ? -1 : 1) * scale * (.56 + .31 * sin(2.7 * i - seed) + (sky ? .81 : 0));
            for (let j = 0; j <= steps; j++) {
                const t = j / steps, kink = sin(t * PI) * sin(j * 1.28 + beat + i * 5.8);
                const branch = t * (.97 + .36 * sin(4 * t)) + .18 * kink;
                const rise = side * (t * cos(i * 1.79 + seed) + .16 * kink);
                point(j, from.x + (next.x - from.x) * t + side * branch * ax + (sky ? rise * az : 0),
                    max(.079, from.y + (next.y - from.y) * t + (sky ? -t * t : rise)),
                    from.z + (next.z - from.z) * t + side * branch * az - (sky ? rise * ax : 0),
                    scale * (.097 + .034 * cos(j + i)) * (1 - t));
            }
            stroke(.86 * alpha, i % 2 ? .94 : .13, false, 0, true);
        }
    }

    // Slivers shear off in the direction of the hit. A sliver's tail samples
    // the same trajectory a little earlier. Water falls back to the floor,
    // fire lifts, air turns aside and grit skips off the stone.
    function fragments(at: Mark, yaw: number, age: number, element: string, size: number, height: number) {
        if (age < 0 || age >= 1) return;
        const wind = element === "Wind", fire = element === "Fire", water = element === "Water";
        const stone = element === "Earth", spark = element === "Lightning";
        const count = 6 + detail * 3;
        const seed = yaw * 2.3 + at[0] * .27;
        for (let i = 0; i < count; i++) {
            const n = i * 2.39996, a = yaw + .28 + n;
            const curl = wind ? 1.42 : fire ? .5 : water ? -.17 : .04;
            const speed = .77 + .22 * sin(4.7 * n + seed);
            const t = min(1, age / speed);
            if (t === 1) continue;
            const strength = 1 - ramp(t, .42, 1);
            const d = (.82 + .53 * cos(2 * n - seed)) * size;
            const bloom = .19 + .39 * (1 + cos(n + seed));
            const stride = (.38 + .62 * (1 - t) ** 3) * (i % 3 ? .39 : .69);
            for (let j = 0; j <= steps; j++) {
                const u = j / steps, p = max(0, t + stride * u + .07 - t * stride);
                const lift = p * (fire ? .91 + bloom : (water ? 3.24 : 2.07) * bloom - p * (stone ? 2.52 : 1.83));
                const theta = a + curl * p;
                const r = d * p * (2.23 - .77 * p);
                const forward = .64 * p * size;
                const width = (water ? .135 : stone ? .115 : spark ? .076 : .105) * size;
                point(j, at[0] + r * cos(theta) + forward * cos(yaw), max(.066, height + lift * size),
                    at[2] + r * sin(theta) + forward * sin(yaw), width * sin(PI * u) * (water ? .26 + u : 1.19 - u * .62));
            }
            if (i % 3 === 0) stroke(strength, i % 2 ? .09 : .93, false, i % 2 ? 2.1 : -2.9, true);
            stroke(strength * .91, i % 2 ? .26 : .98, false, 0, true);
        }
    }

    function begin(element: string, age: number, camera: THREE.Vector3) {
        paths = 0;
        eye.copy(camera);
        const [edge, hot, x, y] = TONES[element] ?? TONES.Wind;
        uniforms.cell.value.set(x, y);
        uniforms.edge.value.set(edge);
        uniforms.hot.value.set(hot);
        uniforms.age.value = age;
    }

    function finish() {
        mesh.visible = paths > 0;
        geometry.setDrawRange(0, paths * steps * 6);
        if (paths) {
            for (const attribute of [position, ink]) {
                attribute.clearUpdateRanges();
                attribute.addUpdateRange(0, paths * stride * 2 * attribute.itemSize);
                attribute.needsUpdate = true;
            }
        }
    }
    function clear() {
        paths = 0;
        mesh.visible = false;
        geometry.setDrawRange(0, 0);
    }
    return { mesh, point, stroke, steps, detail, eye, begin, finish, clear, discharge, fragments };
}

export function createSignatureTrails(layers: number, pigment: THREE.Texture) {
    const { mesh, point, stroke, steps, detail, eye, begin, finish, discharge, fragments } = createArenaBrush(layers, pigment);
    function sweep(at: Mark, radius: number, spin: number, alpha: number) {
        for (let i = 0; i <= detail; i++) {
            for (let k = 0; k <= steps; k++) {
                const t = k / steps;
                const a = spin + i * 2.4 + (i ? 1.29 + .64 * i : 3.06) * t;
                const r = radius * (.61 + .14 * i + t * (.49 - .12 * i) + .042 * sin(t * 11.4 + i));
                point(k, at[0] + r * cos(a), .062 + i * .008, at[2] + r * sin(a),
                    (i ? .113 : .26) * sin(PI * t) * (1.45 - t));
            }
            stroke(alpha * (i ? .73 : 1), i % 2, true);
        }
    }

    // The opening silhouette rises BEHIND the animal. Keep the centre empty
    // so the audience can see the eyes, breath and compression of the legs.
    function channel(f: SignatureFrame, angle: number) {
        const g = f.gather, alpha = ramp(g, 0, .35) * (1 - ramp(f.travel, 0, .33));
        if (!alpha) return;
        const { caster, element, source } = f;
        const jagged = element === "Lightning", tide = element === "Water", rock = element === "Earth";
        const frost = signatureFreezes(element, f.move);
        const reach = .38 + .62 * ramp(g, .05, .84);
        sweep(caster, 1.73 * reach, angle + 1.42 * g, alpha * .64);
        const dx = cos(angle), dz = sin(angle);
        const wind = element === "Wind";
        // Allow for the outer bristles as well as the path. The stone ring
        // stays low. Wind and water arch behind the back row. Sparks and
        // tongues of fire spread the furthest on the close diagonal.
        const span = 1 - f.portrait * (rock ? .04 : wind ? .265 : tide ? .33 : .37);
        const plumes = 1 + detail;
        const style = f.style, bite = style?.strike === "bite", coil = style?.strike === "coil";
        const wings = style?.flight || /Lion/.test(f.move);
        const bearing = style?.approach ?? 0;
        for (let i = 0; i < plumes * 2; i++) {
            // The low pair unfurls first. Stagger the tips, then pinch the
            // entire fan toward the pet on release while the wake stretches.
            const pair = Math.floor(i / 2), wing = i % 2 ? -1 : 1, u = pair / plumes;
            const fan = (.3 + .7 * ramp(g, .29 * u, .66 + .36 * u)) * (1 - .4 * ramp(f.travel, 0, .34));
            for (let k = 0; k <= steps; k++) {
                const t = k / steps, a = t * PI;
                const flick = jagged ? .13 * sin(k * 2.31 + g * 3 + i) : rock ? 0 : .09 * sin(2 * a + u - g * 7);
                const swirl = a * 1.32 + u * 1.53 + g * 2.2 + wing * bearing;
                const curve = coil ? cos(a * 1.23 + g * 1.71) * sin(a) * 1.17
                    : wings ? t * (.75 - .51 * u) : bite ? -.79 * t ** 3 : .21 * sin(a + i + g);
                const crest = tide ? sin(a * 1.56) * .59 : jagged ? .13 * t : wind ? .39 * sin(a * 1.3 - u) : .25 * sin(a * 3.18 - u * 3 + g * 9.6);
                const side = span * wing * (rock ? (1 + .89 * u) * cos(swirl)
                    : .74 + (t * (1.81 - u * 1.54) + crest + flick + curve + wing * bearing * .43 * t) * fan);
                // A wave crests over the shoulders. Bolts fork upward and
                // the fire tongues whip back at different heights.
                const back = span * (rock ? wing * (1 + u * .89) * sin(swirl)
                    : coil ? .27 + .84 * (1 + sin(swirl + i))
                    : frost ? .16 + 1.22 * t + .29 * sin(a)
                    : tide ? .1 + .92 * t + 1.12 * sin(a * .97)
                    : (1.83 - u * .24) * t + .53 * sin(a) + .07);
                const lift = rock ? (.06 + t * t * (style?.heavy ? 1.81 : 1.02)) * (.48 + .86 * u)
                    : bite && !frost ? t * (3.52 - u * 1.23) + sin(a) * .31 + flick
                    : wings ? t * (2.19 + 1.56 * u) + .66 * sin(a) + flick
                    : frost ? t * (1.92 + 2.25 * u) + .37 * sin(a)
                    : tide ? (.49 + .57 * u) * (3.17 + .25 * sin(g * 5 + i)) * sin(2.51 * t)
                    : t * (1.82 + 2.46 * u + (wind || jagged ? 0 : .42 * sin(g * 7 + i))) + .2 * sin(a + g * 4) + flick;
                point(k, caster[0] - dx * back - dz * side, max(.06, .15 + fan * lift), caster[2] - dz * back + dx * side,
                    (jagged ? .105 : rock ? .145 : wind ? .32 : .39 - u * .21) * fan * sin(a * .99) * (1.2 - .7 * t) * (.58 + .42 * span));
            }
            const flare = pair % 2 ? (u > .6 ? .99 : .86) : .04 + u * .23;
            stroke(alpha * (.61 + g * .39), flare, false, wing * (jagged ? 4.3 : rock ? 2.2 : 1.93 + u));
        }
        if (!source) return;
        // Feed the live casting socket. The final sweep contracts into the
        // moving mouth, horn, wing, tail or hand as the projectile separates.
        for (let i = 0; i < 2 + detail; i++) {
            for (let k = 0; k <= steps; k++) {
                const t = k / steps, a = i * 2.4 + g * 7.2 + t * (rock ? .27 : 2.7);
                const r = (1 - t) * (1.45 - g * .71 + (jagged ? .19 * sin(k * 4.41 + g * 9) : 0));
                const side = r * cos(a), front = r * (.61 + .57 * sin(1.9 * t + i));
                point(k, source.x + dx * front - dz * side, source.y + r * sin(a), source.z + dz * front + dx * side,
                    (.043 + .073 * g) * sin(PI * t));
            }
            stroke(alpha * ramp(g, .3, .76), i % 2);
        }
    }

    const sample = { x: 0, y: 0, z: 0, progress: 0 };
    function wake(f: SignatureFrame, angle: number) {
        const { shot, source, aim, element } = f;
        const tide = element === "Water", bolt = element === "Lightning", fan = element === "Wind";
        // Only the blizzard advances from a moving source. Use the detached
        // projectile's own path for every other wake, including its lob.
        const path = shot.path;
        if (tide ? !source : !shot.active || !path) return;
        const p = tide ? f.travel : shot.progress;
        const shell = tide ? ramp(p, 0, .2) * (1 - ramp(f.after, 0, .19)) : ramp(p, 0, .12);
        if (!shell) return;
        const dx = cos(angle), dz = sin(angle);
        const span = tide || bolt ? p : min(p, .68);
        // Open the plume with the distance the head has actually covered.
        // A close target must never produce a full-width sheet at the jaw.
        const length = tide && source ? Math.hypot(aim[0] - source.x, aim[2] - source.z)
            : path ? Math.hypot(path.toX - path.fromX, path.toZ - path.fromZ) : 0;
        const open = min(1, span * length * .4);
        // Flames climb and stone dust settles. Keep both streaming along
        // the arc. Only a lightning trail should break into sharp corners.
        const flame = element === "Fire", stone = element === "Earth";
        if (bolt && path) {
            showdownProjectileSample(path, p, shot.arc ?? 0, 0, sample);
            discharge(path.fromX, path.fromY ?? 1.2, path.fromZ, sample.x, sample.y, sample.z,
                p, 1.13, shell, angle);
        }
        for (let i = 0; i < (fan ? 3 : 2 + detail); i++) {
            // Let the cooling tips peel up separately. If they all reach
            // the same point, the fire reads as a solid triangular pennant.
            const tail = flame ? span * (1 - open * (i % 4) * .094) : span;
            for (let j = 0; j <= steps; j++) {
                const t = j / steps, along = p - tail * (1 - t);
                const a = i * 2.4 + t * (tide ? 3.1 : bolt ? 8.6 : 2.6 + open) + p * (flame || stone ? 5 : 8);
                const bow = open * sin(t * PI);
                const curl = flame ? open * (1 - t) ** 2 : 0;
                const r = bow * (bolt ? .11 + .17 * sin(j * 27.1 + a)
                    : tide ? p * (.77 + .34 * sin(4.1 * t + i)) : .14 + .047 * i) + curl * (.27 + .084 * i);
                const lateral = fan ? (i - 1) * sin(PI * along) : cos(a) * r;
                const lift = sin(a) * r + (flame ? curl * .4 + bow * (.16 + .11 * sin(i + t * 8 - p * 11))
                    : stone ? -.49 * bow * (1 - t) : 0);
                if (tide && source) {
                    sample.x = source.x + (aim[0] - source.x) * along;
                    sample.y = source.y + (1.45 - source.y) * along;
                    sample.z = source.z + (aim[2] - source.z) * along;
                } else if (path) showdownProjectileSample(path, along, shot.arc ?? 0, 0, sample);
                const width = flame ? .37 * t * (.61 + t * .55) * (1 - ramp(t, .86, 1))
                    : (bolt ? .23 : tide ? .54 : fan ? .41 : .32) * t * (1.9 - t) * (1 - ramp(t, .83, 1));
                point(j, sample.x - dz * lateral, sample.y + lift, sample.z + dx * lateral, open * width);
            }
            stroke(shell * (bolt ? .43 : .82 + .17 * (i % 2)), i % 2, false, i % 2 ? -1.52 : 1.94, true);
        }
    }

    // Break in the direction of travel, leaving an opening around the face.
    function burst(f: SignatureFrame, at: Mark, yaw: number, strength: number) {
        const { after: t, element, move } = f;
        const earth = element === "Earth", wave = element === "Water";
        const storm = element === "Lightning", gale = element === "Wind";
        const crest = f.style?.flight || /Phoenix|Coronation|Rebirth|Lion|Skytalon|Skydancer/.test(move);
        const frost = signatureFreezes(element, move);
        const roots = earth && /Feast|Tree|Gaia/.test(move);
        const rise = .39 + .61 * (1 - (1 - min(1, t * 3.7)) ** 3);
        const flow = 1 - ramp(t, .54, 1);
        const reach = strength * (1 - (1 - t) ** 4);
        const seed = at[0] * .87 - at[2] * .39 + (f.style?.approach ?? 0) * 2.3;
        if (storm) {
            // One irregular tree per actual victim. Drift only the smallest
            // leaders as the discharge drains through the floor.
            const az = yaw + seed;
            discharge(at[0] + 2.4 * cos(az), 8.3, at[2] + 2.4 * sin(az),
                at[0], .29, at[2], t * .7, 1.37 * strength, (1 - ramp(t, .14, .74)) * strength, seed);
        } else {
            sweep(at, .61 + reach * 2.6, yaw + seed + 2 * t, strength * .8 * (1 - ramp(t, .28, .94)));
        }
        fragments(at, yaw, t, element, strength * 1.44, earth ? .18 : .94);

        const count = storm ? 3 + detail : 4 + 2 * detail, dx = cos(yaw), dz = sin(yaw);
        const strike = f.style?.strike;
        const leading = strike === "bite" || strike === "gore" ? 4 : strike === "lash" ? 5
            : strike === "pounce" || f.style?.heavy ? 3 : strike === "coil" ? 2 : 0;
        for (let i = 0; i < count; i++) {
            const animal = strength === 1 && i < leading;
            const sign = i % 2 ? 1 : -1, n = 2 * Math.floor(i / 2) / count;
            const pitch = i * turn / count + .17 * sin(seed + i * 4.8);
            for (let j = 0; j <= steps; j++) {
                const s = j / steps, bow = sin(s * PI);
                const a = yaw + pitch, curl = PI * s + t * 4 + pitch;
                let x: number, z: number, h: number, w: number;
                if (animal) {
                    // Carry the caster's motion through the landing. The
                    // element still supplies the surrounding spray or debris.
                    let across: number, ahead: number;
                    const cut = ramp(t, .024 * i, .28 + .031 * i);
                    if (strike === "bite") {
                        // The lower teeth rise against two longer fangs.
                        const upper = i < 2;
                        const close = (upper ? 1 : -1) * (1.43 - .88 * cut);
                        across = sign * (1.43 - .86 * s + .26 * bow);
                        ahead = .45 - 1.41 * s + .37 * cut;
                        h = max(.09, 1.27 + close * (upper ? 1.27 : .78) * (1 - .61 * s)
                            - (upper ? .95 : -.83) * s * s);
                        w = (.46 - .32 * s) * bow;
                    } else if (strike === "pounce") {
                        const reach = s * (.52 + .48 * cut);
                        const hand = (f.style?.approach ?? 0) > 0 ? 1 : -1;
                        across = hand * ((reach - .57) * 3.44 + (i - 1) * .47 + cut * .33);
                        ahead = -.24 - .86 * bow + .56 * cut;
                        h = max(.11, 3.26 + .27 * i - 2.68 * reach - 1.07 * cut);
                        w = .32 * bow * (1.3 - .67 * s);
                    } else if (strike === "lash" || strike === "coil") {
                        // A sea creature hooks its tips back over the wave.
                        // A serpent closes a pair of winding coils instead.
                        const hook = strike === "lash";
                        const sweep = pitch + (hook ? 1.31 * s : 5.47 * s) + t * 3;
                        const d = hook ? .81 + 1.52 * sin(2.86 * s) : 2.15 - .98 * cut + .23 * bow;
                        across = d * cos(sweep);
                        ahead = d * sin(sweep);
                        h = .16 + rise * (hook ? (2.37 + n * 3.8) * sin(2.47 * s) + .51 * bow
                            : .27 + 2.95 * s + .43 * sign);
                        w = (hook ? .53 : .34) * (1 - s * .78) * sin(s * PI * .96);
                    } else if (strike === "gore") {
                        // Forks join the leading antlers at the same height.
                        const join = i < 2 ? 0 : .47, r = join + s * (1 - join);
                        across = sign * (.22 + 1.33 * r + .23 * sin(PI * r) - (join ? .81 * s : 0));
                        ahead = .91 * r - .38;
                        h = .11 + 4.73 * r * rise;
                        w = (.43 - .26 * r) * bow;
                    } else {
                        // A heavy impact heaves the ground up behind the target.
                        across = (i - 1) * (.78 + .77 * s);
                        ahead = .49 + .82 * s + .34 * bow;
                        h = .12 + (i === 1 ? 3.46 : 2.34) * s * rise;
                        w = .54 * bow * (1.16 - .76 * s);
                    }
                    x = dx * ahead - dz * across;
                    z = dz * ahead + dx * across;
                } else if (storm) {
                    const kink = bow * (.17 * sin(j * 2.73 + i + seed) + .09 * sin(j * 7.36 - t * 5));
                    const d = (s * (2.2 + .8 * sin(2 * i + seed)) + kink) * rise;
                    x = cos(a) * d - sin(a) * kink;
                    z = sin(a) * d + cos(a) * kink;
                    h = max(.083, .09 + (1 - s) ** 3 * (1.11 + .47 * sign) + kink * (1 - s));
                    w = (.18 + kink * .32) * (1 - s);
                } else if (earth) {
                    // Fractures run outward, then lift alternating spears of
                    // amber. Harvest moves bend the spears into growing roots.
                    const q = a + (roots ? s * 1.8 + .15 * sin(curl * 3) : .06 * sin(j * 2.16 + i));
                    const lift = max(0, (s - .41) / .59);
                    const r = roots ? min(1, s * 2.44) * (1.18 + .7 * n) + lift * (.7 + .35 * sin(curl)) : s * 3.37;
                    x = r * cos(q) * rise;
                    z = r * sin(q) * rise;
                    h = .062 + (roots ? lift * (sign > 0 ? 3.6 + n : 1.6 + n) * rise * (1 - ramp(t, .6, 1)) : 0);
                    w = (roots ? .26 + .21 * sin(lift * PI) : .28 + .07 * sin(j + i)) * (1 - s * .76);
                } else if (wave) {
                    // Crest, curl over and break into spray or ice rain.
                    const q = a + (frost ? 2.7 * s + t * 3.6 : s * 1.79 + t * 2.6);
                    const crest = s * (frost ? 1.3 : 2.19 + t * .85);
                    const r = .71 + sin(crest) * (1.15 + n * .78) * rise;
                    x = r * cos(q);
                    z = r * sin(q);
                    h = .12 + (sign > 0 ? 4.36 : 2.77) * rise * (frost ? s * s * .47 : sin(crest * .76));
                    w = (frost ? .23 : .56) * (bow + .18) * (1 - s * .36);
                } else if (crest) {
                    // Paired fans sweep out in feather order. The lion folds
                    // the tips down over the vortex, the firebird lifts them.
                    const u = gale ? 1 - s : s;
                    const side = sign * (.12 + (2.94 - n * 1.06) * u + .37 * bow);
                    const back = .39 + 1.49 * bow + .22 * sin(curl);
                    x = -dz * side + dx * back;
                    z = dx * side + dz * back;
                    h = .19 + rise * (u * (2.2 + n * 4) + .32 * sin(u * turn + 4 * t) + .46);
                    w = (.43 - n * .21) * bow * (1.24 - u * .74);
                } else if (gale) {
                    // Intersecting sickle cuts around the two vortex strands.
                    const q = a + s * 4.45 + t * 6.6;
                    const r = 1.5 + (.92 + n * .46) * bow;
                    x = r * cos(q);
                    z = r * sin(q);
                    h = .2 + (n * 3 + 1.62 + sign * (s - .5) * 2.67) * rise;
                    w = .43 * bow * bow * (.55 + s);
                } else {
                    // Broad, twisting flame petals with irregular licking tips.
                    const q = a + s * 1.66 + t * 2.16 + .13 * sin(curl * 4);
                    const r = .45 + (1.66 + n * .65) * sin(2.29 * s) + .14 * sin(curl * 3);
                    x = r * cos(q);
                    z = r * sin(q);
                    h = .13 + s * rise * (3.52 + n * 2.4 + .4 * sin(curl * 3));
                    w = .49 * bow * (1.13 + .25 * sin(curl * 4) - s * .43);
                }
                // Keep the painted body in front of the denser effects.
                const near = (eye.x - at[0]) * x + (eye.z - at[2]) * z;
                const thin = !storm && !earth ? 1 - .73 * ramp(near, 0, 13) : 1;
                point(j, at[0] + x * strength, h, at[2] + z * strength, w * thin * (.7 + .3 * rise));
            }
            stroke(flow * strength, i % 3 ? .06 : .98, earth && !roots && !animal,
                sign * (animal ? 1.85 : storm ? 2.1 : crest ? 2.6 : 1.93));
            if (storm || animal) stroke(flow * strength * (animal ? .8 : 1), i % 2 ? .91 : .17, false, 0, !animal);
        }
        // Carry the gusts up around the outside of the visible funnel. On
        // the camera side they narrow to a thread, leaving the target clear.
        if (gale) {
            for (let i = 0; i <= detail; i++) {
                for (let j = 0; j <= steps; j++) {
                    const s = j / steps, u = .73 * i / detail + .27 * s;
                    const a = yaw + u * 15 + t * 7 + .84 * i + (1 - strength) * 9, r = (.59 + u * 2.12) * strength;
                    const x = r * cos(a), z = r * sin(a);
                    const near = (eye.x - at[0]) * x + (eye.z - at[2]) * z;
                    point(j, at[0] + x, (.37 + u * 5.9) * rise, at[2] + z,
                        (.32 + .47 * u) * sin(s * PI) * (1 - .77 * ramp(near, 0, 13)));
                }
                stroke(flow * strength * .95, i % 2 ? .86 : .14, false, 1.11);
            }
        }
    }

    function draw(f: SignatureFrame) {
        const { caster, aim, gather, travel, after, hits } = f;
        begin(f.element, gather + travel + max(0, after) * 2, f.eye);
        if (after < 0) {
            const yaw = Math.atan2(aim[2] - caster[2], aim[0] - caster[0]);
            channel(f, yaw);
            wake(f, yaw);
        } else if (after < 1 && hits.length) {
            if (f.element === "Water") wake(f, Math.atan2(aim[2] - caster[2], aim[0] - caster[0]));
            for (let i = 0; i < min(3, hits.length); i++) {
                const at = hits[i], yaw = Math.atan2(at[2] - caster[2], at[0] - caster[0]);
                burst(f, at, yaw, at[0] === aim[0] && at[2] === aim[2] ? 1 : .82);
            }
            if (f.siphon) {
                // An actual health return travels from the first struck enemy.
                // Never imply recovery for an absorbed hit or a full-health pet.
                const at = hits[0], back = ramp(after, .35, .87);
                const tail = ramp(after, .5, .98);
                if (back > tail) {
                    for (let j = 0; j <= steps; j++) {
                        const s = j / steps, t = tail + s * (back - tail);
                        point(j, at[0] + (caster[0] - at[0]) * t, .83 + sin(PI * t) * 3,
                            at[2] + (caster[2] - at[2]) * t, .17 * sin(s * PI));
                    }
                    stroke(ramp(back - tail, 0, .18), 1);
                }
            }
        }
        finish();
    }
    return { mesh, draw };
}
