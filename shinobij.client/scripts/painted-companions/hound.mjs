import { shoulderPlumes } from "./shoulder-plumes.mjs";
import { greatLion } from "./great-lions.mjs";
import { companionBody } from "./companion-body.mjs";
import { costumes } from "./companion-builds.mjs";
import { bind, clamp, curve, interpolate, mix, sculpt, smooth } from "./sculpt.mjs";
import { headdress, neckTie, plumeFan, sweptMane } from "./mantle.mjs";
import { muzzleLength, whiskers } from "./feline.mjs";
import { napeStudy } from "./plates.mjs";
import { crests } from "./heraldry.mjs";
import { antlers, hartLeg, flowingMane, kirinTail } from "./hart.mjs";
import { longHead } from "./muzzle.mjs";
import { winterMuzzle, moleHead, forestCoat } from "./forest-heads.mjs";
import { broadLeg } from "./plantigrade.mjs";
import { backCover } from "./coverings.mjs";
import { gaiter } from "./gaiters.mjs";
import { trailCloth } from "./trail-cloth.mjs";
import { foxCrown, foxPlume, plumeForm } from "./familiar.mjs";
import { elementalMane } from "./elemental-manes.mjs";
import { sweepPath } from "./trail.mjs";
import { woodland } from "./woodland.mjs";

const split = (a, b) => a.c + b.c > 0;
const mid = r => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
const vertical = rows => rows.map(([a, y, b, r]) => [a, y, b, y, r]);

// A half skull from the bridge to the occiput, reflected about the sagittal
// plane. The eye socket sits *behind* the brow, cheek and nasal bridge. The
// muzzle has its own depth all the way down to the lower lip.
const widths = [0, 5, 10, 15, 19, 24, 31, 39, 47, 53, 55, 52, 47, 38, 26, 12, 0];
const profiles = [
    [-44, .12, -36, -36, -36, -36, -37, -37, -37, -38, -39, -40, -41, -42, -43, -44, -44, -44, -44],
    [-39, .48, -18, -18, -18, -18, -18, -19, -20, -21, -23, -27, -31, -36, -41, -46, -51, -54, -55],
    [-30, .74, -5, -5, -5, -6, -7, -8, -9, -12, -17, -22, -31, -41, -51, -59, -66, -69, -70],
    [-18, .89, 6, 6, 5, 4, 3, 1, -2, -7, -14, -22, -31, -45, -58, -68, -75, -79, -80],
    [-10, .96, 9, 9, 8, 7, 5, 3, -1, -6, -14, -22, -34, -48, -61, -72, -80, -84, -85],
    [-6, .99, 10, 9, 7, 4, 2, 0, -3, -8, -16, -25, -36, -50, -64, -75, -82, -87, -88],
    [0, 1, 10, 9, 5, 2, 0, -3, -6, -10, -18, -28, -40, -53, -66, -77, -86, -90, -91],
    [5, 1, 15, 14, 10, 4, 1, -2, -6, -11, -18, -28, -40, -54, -68, -79, -88, -92, -93],
    [10, 1, 24, 23, 18, 10, 4, 0, -4, -10, -18, -27, -41, -54, -68, -79, -87, -91, -92],
    [14, .99, 33, 31, 24, 15, 7, 1, -4, -12, -21, -30, -41, -54, -67, -77, -85, -89, -90],
    [18, .97, 35, 34, 28, 20, 10, 2, -5, -13, -23, -32, -42, -54, -67, -76, -83, -87, -88],
    [23, .93, 34, 32, 28, 21, 11, 3, -5, -14, -23, -31, -42, -52, -65, -74, -81, -84, -85],
    [27, .88, 31, 30, 26, 19, 10, 3, -6, -15, -24, -33, -43, -52, -62, -70, -76, -80, -82],
    [31, .8, 28, 27, 24, 18, 11, 3, -7, -15, -24, -34, -43, -52, -60, -67, -72, -74, -75],
    [35, .71, 20, 19, 17, 13, 8, 2, -6, -14, -24, -34, -43, -50, -57, -63, -67, -69, -70],
    [39, .61, -5, -5, -6, -7, -9, -11, -16, -21, -26, -33, -40, -46, -52, -57, -61, -64, -65],
    [45, .39, -15, -15, -16, -16, -17, -19, -22, -25, -29, -32, -36, -41, -45, -49, -52, -53, -54],
    [47, .1, -27, -27, -28, -28, -28, -29, -30, -31, -33, -34, -35, -36, -37, -38, -39, -39, -39],
];

export function face(s, pet) {
    const h = pet.head;
    const [px, py, mx, my, earX, earTop, earBase, eyeWidth, scale] = pet.portrait;
    const [ex, ey] = h.eye;
    const depth = (h.nose[0] - ex) / 35;
    const muzzle = muzzleLength(pet);
    const river = pet.contour && pet.design.river && pet.design.slick;
    const fur = napeStudy.has(pet.id);
    const nape = fur || pet.details?.coat != null;
    const angle = .68;
    const sin = Math.sin(angle), cos = Math.cos(angle);
    const magnification = (mx - px) / (35 * depth * sin + eyeWidth * cos);
    const imageY = y => {
        if (!pet.coat) return py + (y - ey) / scale * (my - py) / 18;
        const dy = (y - ey) / scale;
        const h = magnification * scale;
        const gap = my - py;
        if (pet.design?.river) return py + interpolate([[-51, -h*42],[-8,-h*7.6],[0,0],
            [11,gap],[28,gap+h*16],[54,gap+h*34]],dy);
        return py + interpolate([[-48, -h * 46], [-10, -h * 9.8], [0, 0],
            [7, Math.min(gap * .46, h * 6.6)], [18, gap], [34, gap + h * 15], [56, gap + h * 37]], dy);
    };
    const project = v => {
        const z = v.z - ex;
        // Unfold the crown and back of the head by arc length. Both cheeks
        // use the visible (near) half of the painted three-quarter portrait.
        const behind = Math.max(0, -z / scale - 35);
        const x = mx - magnification * ((35 * depth - z) * sin + Math.abs(v.d) * cos);
        const edge = mx - magnification * ((35 * depth + scale * 35) * sin + scale * 51 * cos);
        const u = mix(x, edge - 1.39 * behind, smooth(behind / 22));
        const ny = (v.y - ey) / scale;
        if(pet.design?.seal){
            const t=smooth((17-Math.abs(ny))/11)*smooth((31-Math.abs((u-px)/(magnification*scale)))/16);
            const w=smooth((ny-5)/13);
            const height=imageY(v.y)-py;
            return s.face(mix(u,px,t*.193)+magnification*scale*2.2*w,
                py+height*(1-.175*t)-magnification*scale*1.31*w);
        }
        const y = imageY(v.y - (pet.coat ? .05 : .24) * ny * Math.exp(-ny * ny / 120));
        return s.mask(Math.max((pet.mask ?? pet.front)[0] + 27, u), y);
    };
    const rings = profiles.map(([y, w, ...z]) =>
        [ex + z.at(-1) * scale, ey + y * scale, ex + z[0] * depth, ey + y * scale, w * 55 * scale, 0, ...z]);
    s.sweep("skull", rings, "head", {
        sides: 32, steps: 2, chart: "skull",
        groom: {
            count: 720,
            style(t, c, lateral) {
                if (hasCheekFan(pet)) {
                    if (t > 4 && t < 13 && c < .225 && c > -.32) {
                        return { along: (t - 6) * .103, across: Math.sign(lateral), length: 15 * scale, spread: .2, lift: .37 };
                    }
                    if (c > -.38 || t < 2.7 || t > 14.2) return;
                    return { along: .9, across: -.38 * lateral, length: 13 * scale, spread: .17, lift: .205 };
                }
                if (pet.details?.coat != null && t > 2.2 && t < 13.6 && c < -.18) {
                    return { along: 1, across: -.18 * lateral, length: (15 + .69 * t) * scale, spread: .124, lift: .38 };
                }
                if (pet.design?.seal && t>9.1 && t<15.2 && c<.38) {
                    const ruff = smooth((t-9.1)/3.4)*smooth((.38-c)/.32);
                    return {along:1,across:.51*lateral,length:(10.5+ruff*5)*scale,
                        lift:.31+ruff*.142, spread:.136};
                }
                if ((pet.design?.river || pet.design?.hoof && !pet.design.stocky) && c > -.51) return;
                if (t < 1 || t > 15.3 || (c > .25 && t > 3 && t < 8.3) || (c > .46 && t >= 8.3)) return;
                if (nape && c < -.22 && t < 10.7) {
                    return { along: 1, across: -lateral * .31, length: 17 * scale, lift: .292, spread: .17 };
                }
                if (fur && t <= 3 && c > -.22) {
                    return { along: -.92, across: lateral * .43, length: 10.8 * scale, lift: .415, spread: .16 };
                }
                if (t <= 3 && c > -.2) return { along: -.94, across: lateral * .56, length: 8 * scale, lift: .32 };
                if (fur && t >= 8.3) {
                    const fall = smooth((t - 8.3) / 6);
                    return { along: .2 + .92 * fall, across: Math.sign(lateral) * (1 - .34 * fall),
                        length: (14 - fall * 3.1) * scale, spread: .104, lift: .28 - fall * .064 };
                }
                if (c < -.66) return { along: .92, across: -lateral * .35, length: 16 * scale, lift: .26 };
                return { along: (t - 5.4) * .119, across: Math.sign(lateral),
                    length: (t > 8 ? 14 : 16) * scale, spread: .128, lift: .33 };
            },
        },
        blend: v => Math.max(smooth((.11 - v.c) / .66), smooth((2.9 - v.t) / 2.35),
            pet.design?.hoof ? .91 * smooth((v.t - 12) / 2.5) : 0),
        shape(v) {
            const p = Math.min(v.j, v.n - v.j) / v.n * 32;
            const i = Math.floor(p), t = p - i;
            const z = mix(v.other[i], v.other[i + 1] ?? v.other[i], t);
            v.d = Math.sign(v.s) * mix(widths[i], widths[i + 1] ?? widths[i], t) * v.radius / 55;
            const y = (v.y - ey) / scale;
            const x = Math.abs(v.d) / scale;
            const socket = Math.exp(-((x - 19) ** 2 / 170 + y * y / 58));
            const rim = fur ? .42 : .31;
            v.z = ex + z * (z >= 0 ? depth : scale) + scale * socket * (rim * (x - 19) + 1);
            const socketZ = v.z;
            if (pet.design?.river) {
                const pad = Math.exp(-((y-19)**2/108+(x-13)**2/175));
                v.d *= 1 + .36 * pad;
                v.z += scale * (3.6*pad-2.3*socket);
                v.y -= scale * 7*smooth((z-13)/22);
            }
            if(pet.design?.seal){
                const cheek=smooth((y-6)/13)*smooth((44-y)/16);
                v.d*=1+.374*cheek*smooth((z+11)/33);
                v.z+=scale*7.29*cheek*smooth((x-11)/17)*smooth((z+18)/28);
                v.y+=scale*(1.304*cheek-1.31*smooth((-y-25)/22));
                v.z+=scale*4.11*smooth((-y-10)/26)*smooth((z+32)/18);
                const dome=smooth((-y-9)/27);
                const radial=Math.hypot((v.z-ex)/scale+36,x*.824);
                const height=-41.3+radial*radial*.00894;
                v.y=mix(v.y,ey+height*scale,dome);
                v.y+=scale*2.14*smooth((z-19)/14);
            }
            if (pet.design?.hoof) {
                const muzzle = smooth((z + 2) / 26);
                v.d *= 1 - .21 * smooth((x - 18) / 35) + .2 * muzzle;
                v.z -= 6 * scale * Math.exp(-((y + 15) ** 2 / 164)) * smooth((z + 7) / 11);
                v.z += 7 * scale * Math.exp(-((y - 3) ** 2 / 142 + x*x / 65));
                v.y += scale * (5.3 * muzzle * smooth((y - 15) / 16) - 5.2*smooth((-z - 32) / 40));
            }
            if (pet.design?.cat) {
                const pad = Math.exp(-((x - 13) ** 2 / 125 + (y - 21) ** 2 / 100));
                v.z += (4.8 * pad - 1.4 * socket) * scale;
                v.d *= 1 + .073 * pad;
            }
            if (y > 23 && x < 25) v.y += scale * 4 * smooth((y - 23) / 12) * smooth((25 - x) / 12);
            if (nape && z > -17) {
                // Keep the paint anchored at the landmarks above while
                // turning the far eye towards the three-quarter camera.
                v.paint = { z: v.z, d: v.d, y: v.y };
                const dx = x - 19;
                const u = smooth((18 - Math.abs(dx)) / 10) * smooth((12.7 - Math.abs(y)) / 7.5);
                const dome = 1.05 - .292 * dx + .065 * y + 1.39 * (1 - dx * dx / 90 - y * y / 92);
                v.z += (ex + scale * dome - socketZ) * u * (fur ? .76 : .51);
                v.d *= 1 + .074 * smooth((37 - x) / 14) * smooth((22 - Math.abs(y)) / 14);
                v.y += scale * u * dx * .087;
                if (pet.design?.cat) {
                    const bridge = smooth((z - 2) / 19);
                    v.z = ex + (v.z - ex) * mix(1, muzzle, bridge);
                    v.d *= 1 + .047 * bridge;
                }
            }
            if (river) {
                // Retain the painted landmarks. A river otter's broad,
                // short muzzle spreads into the cheek almost at eye level.
                const otter = pet.design.otter;
                const pad = smooth((z+9)/28)*smooth((y-4)/13)*smooth((46-y)/16);
                v.d *= 1 + (otter ? .364 : .126) * pad;
                v.z = ex + (v.z-ex)*mix(1,muzzle,smooth((z-2)/19));
                if (otter) {
                    v.y -= 4.6*scale*smooth((y-21)/21);
                    v.d *= 1+.082*smooth((x-21)/29);
                    v.y += 5.1*scale*smooth((-y-10)/32);
                }
            }
        },
        map: (v, back) => back
            ? nape ? s.cloth(8, .496 + Math.acos(-v.c) * .251, .042 + v.t * .052)
                : s.cloth(0, .48 + Math.acos(Math.max(-1, Math.min(1, -v.c))) * .26, .02 + v.t * .053)
            : project(v.paint ?? v),
    });
    // A raised leather nose with a round bridge and tapered lower edge.
    const nose = [[12, 28, 33, 4], [14, 29, 35.6, 7.3], [17, 30, 36.7, 7.8],
        [20, 30, 36.2, 6.5], [23, 31, 35, 3], [24, 31, 33, .8]];
    if (pet.design?.river) for(const row of nose) {
        row[0] -= pet.design?.seal ? 4.86 : 7;
        row[3] *= river && pet.design.otter ? 1.81 : 1.23;
    }
    if (pet.design?.cat) {
        for (const row of nose) row[3] *= row[0] < 17 ? 1.05 : .94 - .052 * (row[0] - 17);
    }
    s.sweep("nose", nose.map(([y, z, b, w]) => [ex + z * depth * muzzle, ey + y * scale,
        ex + b * depth * muzzle, ey + y * scale, w * scale]), "head",
    { sides: 20, map: v => pet.coat ? s.face(mx - 4 + v.d * magnification * .73,
        my + (v.y - ey - (pet.design?.seal ? 13.14 : pet.design?.river ? 11 : 18) * scale) * magnification * .74)
        : s.face(h.center * 2 + v.d * 1.62 / scale, 2 * interpolate(h.faceY, h.nose[1]) + 1.75 + (v.y - ey - 18 * scale) * 1.46 / scale) });

    if(pet.design?.seal)return;
    for (const [sideName, sign] of [["L", 1], ["R", -1]]) {
        const bone = "ear." + sideName;
        const base = ex - 43 * scale;
        const tip = h.ear[0][1] + (river ? pet.design.otter ? 5 : pet.id==="rare-34" ? -13 : pet.id==="rare-30" ? 3 : 0 : 0)*scale;
        const root = ey - 10 * scale;
        s.joint(bone, "head", base, root, sign * 29 * scale);
        const outline = pet.design?.otter
            ? [[0, 2, 2, 48, 0],[.09, 6, 8, 48, 0],[.26, 10, 12, 47, -1],[.5, 12, 13, 46, -2],
                [.77,14,14,43,-5],[.95,14,13,37,-3],[1.13,11,11,30,0]]
            : pet.design?.hoof && !pet.design?.stocky
            ? [[0, 1, 1, 73, -35], [.14, 6, 9, 66, -29], [.38, 11, 17, 55, -23],
                [.55, 13, 20, 48, -18], [.72, 15, 20, 41, -11], [.89, 14, 16, 34, -6], [1.14, 10, 10, 23, 0]]
            : pet.design?.round ? [[0, 2, 2, 39, 0], [.07, 7, 10, 39, 0], [.25, 11, 17, 39, -1],
            [.5, 15, 21, 37, -1], [.77, 17, 21, 34, 0], [.95, 17, 18, 30, -3], [1.19, 14, 14, 26, -7]]
            : [[0, 1, 1.2, 34, 1], [.12, 5, 6, 34, 2], [.34, 10, 12, 33, 3],
            [.58, 15, 17.5, 32, 2], [.76, 19, 20, 30, 0], [.91, 20, 21, 29, -4], [1.15, 15, 17, 27, -8]];
        if (river && pet.id === "rare-34") for (const row of outline) {
            row[2]*=1.164;
            row[3]+=6*(1-row[0]);
        }
        const ear = outline.map(([a, len, w, x, dz]) => [base + (dz - len) * scale, mix(tip, root, a),
            base + (dz + len) * scale, mix(tip, root, a), w * scale, sign * x * scale, a]);
        s.sweep(bone, ear, [[3, bone], [6, "head"]], {
            sides: 20, split,
            shape(v) {
                const x = v.d - v.lateral;
                const z = (v.z - v.cz) * (1 - .52 * Math.max(0, v.c) ** 3);
                v.d = v.lateral + x * .98 + sign * z * .265;
                v.z = v.cz + z * .84 - sign * x * .265;
            },
            map(v, inner) {
                const arc = Math.asin(v.s);
                if (inner) {
                    const u = nape ? .21 * v.s + .572 * arc : v.s;
                    const width = v.radius * (pet.coat ? magnification * .77 : 2.51 / scale);
                    return s.mask(earX - sign * u * width, mix(earTop + 8, earBase, v.other[0]));
                }
                return nape ? s.cloth(8, .52 + sign * arc * .294, .05 + v.other[0] * .76)
                    : s.cloth(0, .5 + v.s * v.radius * .015 / scale, .04 + v.other[0] * .66);
            },
        });
    }
}
export function leg(s, pet, pair, side, sign) {
    if (pet.design?.broad || pair === "front" && pet.design?.foreFloor) return broadLeg(s, pet, pair, side, sign);
    if (pet.design?.hoof) return hartLeg(s, pet, pair, side, sign);
    const { x, joint: [uz, uy, kz, ky, pz, py], path, paw } = pair === "front" ? pet.fore : pet.hind;
    const high = pair + "_upper." + side, low = pair + "_lower." + side, foot = pair + "_paw." + side;
    const parent = pair === "front" ? "chest" : "pelvis";
    const depth = x * sign;
    const wrapped = pet.pawStudy != null;
    s.joint(high, parent, uz, uy, depth);
    const length = py - uy;
    const groom = {
        count: 94, style: (t, c) => t > 1 && t < 3.3 && c < .65
            ? { along: 1, across: 0, length: length * .115, lift: .28 } : null,
    };
    if (pair === "hind") {
        // The hock is behind the knee and above the heel. A single bend
        // from the thigh to the paw would fold a wrapped ankle in half.
        const hock = "hock." + side;
        const spring = pet.design?.spring;
        const narrow = pet.contour && pet.design.river && !pet.design.broad;
        const kneeZ = narrow ? mix(uz,pz,.399) + length * .049
            : spring ? kz : mix(uz, pz, .34) + length * .127;
        const kneeY = uy + length * .39;
        const ankleZ = pz - length * (spring ? spring[0] : .024);
        const ankleY = py - length * (spring ? spring[1] : .269);
        s.joint(low, high, kneeZ, kneeY, depth);
        s.joint(hock, low, ankleZ, ankleY, depth);
        s.joint(foot, hock, pz, py, depth);
        const stop = (t, z, w, rad) => [z - w, uy + t * length, z + w, rad];
        const leg = [path[0], path[1], stop(.23, uz - x * .1, x * 1.48, x),
            stop(.39, kneeZ - x * .37, x * 1.24, x * .91),
            stop(.54, mix(kneeZ, ankleZ, .53), x * .96, x * .72),
            stop(.69, ankleZ + x * .21, x * .71, x * .59),
            stop(.77, ankleZ, x * .59, x * .55), stop(.91, pz - x * .065, x * .57, x * .54),
            stop(1.02, pz, x * .57, x * .49), stop(1.07, pz, x * .39, x * .34)];
        if (narrow) {
            leg[0] = stop(-.19, uz-x*.34, x*.644, x*.471);
            leg[1] = stop(-.022, uz - x*.38, x*1.26, x*.876);
            leg[2] = stop(.158, mix(uz,kneeZ,.41), x*1.734, x*1.065);
            leg[3] = stop(.36, mix(uz,kneeZ,.872), x*1.56, x*1.057);
            leg[4] = stop(.535, mix(kneeZ,ankleZ,.505), x*1.15, x*.858);
            leg[5] = stop(.678, ankleZ+x*.249, x*.802, x*.641);
        }
        const skin = narrow
            ? [[-.083,parent],[.201,high],[.584,low],[.652,low],[.812,hock],[.91,hock],[1.04,foot]]
            : [[-.21, parent], [.14, high], [.22, high], [.54, low], [.63, low], [.82, hock], [.91, hock], [1.04, foot]];
        const sample = (k, y) => interpolate(path.map(r => [r[1], r[k]]), y);
        if (wrapped) gaiter(s, leg, depth, ankleY + length * .037, py + length * .043, v => bind(skin, (v.y - uy) / length));
        // The painted profile has a narrow rim light at its edge. Follow
        // the grain of the coat around the hamstring to keep that rim
        // from spreading across the backs of both thighs.
        const lateral = narrow ? [-.11,-.02,.166,.167,.123,.036,0,0,0,0] : null;
        s.sweep(high, vertical(leg).map((r,i) => [...r, depth*(1+(lateral?.[i] ?? 0))]), v => bind(skin, (v.y - uy) / length), {
            sides: 16, groom, chart: pet.charts.haunch ? "haunch" : undefined,
            blend: v => smooth((.19 - v.c) / .85) * smooth((6.08 - v.t) / 1.24),
            map: (v, f) => f ? s.cloth(8, .49 + .42 * Math.abs(v.s), .04 + .151 * v.t)
                : s.flank(mix(sample(0, v.y), sample(2, v.y), .5 + .405 * v.c), v.y),
        });
    } else {
        s.joint(low, high, kz, ky, depth);
        s.joint(foot, low, pz, py, depth);
        const skin = [[uy - .2 * length, parent], [uy + .18 * length, high], [ky - .16 * length, high],
            [ky + .15 * length, low], [py - .14 * length, low], [py + .045 * length, foot]];
        if (wrapped) gaiter(s, path, depth, py - length * .248, py + length * .043, v => bind(skin, v.y));
        s.sweep(high, vertical(path).map(r => [...r, depth]), skin,
            { axis: "y", sides: 14, groom, chart: pet.charts.foreleg ? "foreleg" : undefined,
                blend: v => Math.max(smooth((v.t - 1.52) / 1.81), .8 * smooth((Math.abs(v.c) - .33) / .61)),
                map: pet.design?.forePaint ? (v, f) => {
                if (f) return s.cloth(8, .068 + .852 * Math.acos(v.c) / Math.PI, .06 + v.t * .148);
                const sample = k => interpolate(pet.design.forePaint.map(p => [p[0],p[k]]), v.y);
                return s.flank(sample(1)+v.c*sample(2),v.y);
            } : undefined });
    }
    const [a, b, top, floor, rad] = paw;
    const row = (y, left, right, radius) => [mix(a, b, left), mix(top, floor, y), mix(a, b, right),
        mix(top, floor, y), radius * rad, depth];
    const [cx, y, half, height] = pet.footPaint;
    const toes = v => {
        const high = (v.y - pet.origin[1]) / (floor - top);
        return s.flank(cx + half * (1.25 * v.c - .3), y + height * (1 + high * 1.24));
    };
    s.sweep(foot, [row(-.19, .04, .56, .56), row(.04, .03, .66, .79),
        row(.24, 0, .87, .96), row(.53, 0, .98, 1), row(.76, .03, 1, 1), row(.92, .11, .943, .955),
        row(1, .21, .84, .73)], foot, {
        sides: 26, chart: pet.coat && !wrapped ? undefined : pair === "front" ? "forepaw" : "hindpaw",
        blend: v => smooth((v.c + .28) / .78),
        shape(v) {
            const u = (v.d - depth) / rad;
            // Toe valleys are part of one rounded paw. The sole stays flat
            // against the contact plane at every camera angle.
            const crease = wrapped ? -.126 - Math.cos(4 * Math.PI * u) : Math.cos(3.1 * Math.PI * u) - .4;
            v.z += (pet.coat ? .049 * smooth((v.t - 1) / 2) : .031) * (b - a) * crease * Math.max(0, v.c);
            if (wrapped) v.d += rad * u * .065 * smooth((v.t - .8) / 2);
            v.y += pet.origin[1] - floor;
        },
        map: (v, f) => wrapped && f ? s.cloth(5, .5 + .482 * (v.d - depth) / rad, .07 + .916 * (1 + (v.y - pet.origin[1]) / (floor - top)))
            : pet.coat ? toes(v) : f ? s.face(cx + half * (v.d - depth) / rad, y + (1 + (v.y - pet.origin[1]) / (floor - top)) * height)
            : s.flank(v.z, v.y + floor - pet.origin[1]),
    });
}
function hasVelvetCoat(design) {
    return design?.cat && design.smoothTail && !design.sabres && !design.ram && !design.wings;
}

export function mantle(s, pet, torso) {
    const rounded = pet.contour || pet.trim;
    // Sample the arched cloth on the same spline as the ribs. Preserve
    // the artist's irregular hem while taking the hard corners off the ridge.
    const back = rounded ? Array.from({ length: (pet.back.length - 1) * 8 + 1 },
        (_, i) => curve(pet.back, i / 8)) : pet.back;
    const sample = (z, k) => interpolate(back.map(r => [r[0], r[k]]), z);
    // Let the rear panel taper to a point between the shoulders. Expose
    // the flank rather than bridging the waist with a rectangular plate.
    const short = pet.contour && !pet.design.seal;
    const tapered = short || (pet.trim && !pet.design?.dragon && !pet.design?.biped);
    const edge = tapered ? pet.saddle.map(([z, y], i) => {
        const u = i / (pet.saddle.length - 1);
        const tuck = short ? (pet.design.cat ? .32 : pet.design.slick ? .51 : pet.design.river ? .573 : .43) :
            pet.design?.stocky ? .26 : pet.design?.deer ? .33 : pet.pace === "guardian" ? .2 : .28;
        const t = tuck * (1 - u);
        const at = mix(z, pet.saddle.at(-1)[0], t);
        const top = sample(at, 1);
        const depth = (sample(at, 2) - top) * .5;
        return [at, top + depth * (.045 + .92 * smooth(u / .72) + .1 * Math.sin(u * 13))];
    }) : pet.saddle;
    const rings = edge.map(([z, y]) => {
        const top = sample(z, 1), bottom = sample(z, 2), radius = sample(z, 3);
        const height = (bottom - top) * .5;
        const reach = Math.max(1, y - top);
        const flare = pet.design?.deer ? 1.19 + .137 * smooth((pet.hind.joint[0] + 73 - z) / 78)
            : pet.design?.heavyMantle ? (rounded ? 1.14 : 1.316) : rounded ? 1.09 : 1.19;
        return [z, top + 2 * height, z, top - 3, radius * flare, 0, reach / (height + 1.5)];
    });
    const arc = Math.PI * 1.3;
    s.sweep("mantle", rings, torso, {
        sides: 24, start: -arc / 2, arc, steps: rounded ? 5 : 2,
        shape(v) {
            const u = v.a / (arc / 2);
            const angle = u * Math.acos(Math.max(-.91, 1 - v.other[0]));
            const lift = 1 + (rounded ? .018 : .04) * Math.cos(10 * angle);
            v.d = Math.sin(angle) * v.radius * lift;
            v.y = v.cy - Math.cos(angle) * (v.cy - (sample(v.z, 1) - 3));
        },
        map: v => s.flank(v.z, Math.max(v.y, sample(v.z, 1) + 1)),
    });
    // The cloth along the ridge of the back has its own woven pattern.
    // A tangent projection of the flank would stretch a single row of
    // gilt stitches across the spine when seen from the rear or above.
    const trim = rings.map(([z, base, b, y, w]) => [z, base, b, y - 1.7, w * 1.04]);
    s.sweep("brocade", trim, torso, {
        sides: 14, steps: rounded ? 5 : 2, start: -.63, arc: 1.26,
        shape(v) {
            const width = tapered ? .12 + .88 * smooth(v.t / 2.7) : 1;
            v.d = Math.sin(v.a * width) * v.radius;
            if (rounded) {
                const top = sample(v.z, 1) - 4.7;
                v.y = top + (v.cy - top) * (1 - Math.cos(v.a * width));
            } else v.y -= Math.abs(v.a) ** 2 * 1.2;
        },
        map: v => s.cloth(4, .5 + .76 * v.a, .06 + .88 * v.t / (rings.length - 1)),
    });
    for (const sign of [-1, 1]) {
        const { x, joint: [z, y] } = pet.fore;
        const plating = pet.design?.dragon && !pet.design.biped;
        const fitted = plating || pet.design?.heavyMantle || pet.design?.shoulderCloth;
        const tiers = short ? 1 : pet.design?.dragon ? (pet.design?.biped ? 1 : 2) :
            pet.pace === "guardian" ? 3 : pet.pace === "pup" ? 1 : 2;
        for (let layer = 0; layer < tiers; layer++) {
            const upper = y - x * (1.41 + tiers * .2 - layer * .71) + (pet.design?.heavyMantle ? .29*x : 0);
            const rows = [[.04,.74,.46,.78], [.28,.99,.77,.88], [.67,1.18,1.02,.98],
                [.94,1.3,1.18,1.04], [1,1.31,1.18,1.05], [.98,1.23,1.01,1.04]];
            const rings = rows.map(([t, w, r, mid]) => {
                const radius = x * w * (short ? .85 : fitted ? 1.136 : 1);
                const h = upper + t * x * (pet.design?.dragon ? 1.03 : 1.23);
                if (fitted) return [z - radius - .15 * x, h, z + radius * .94, h,
                    r * x * 1.18, (mid + .116) * sign * x];
                return [z - radius - .14 * x, h, z + radius * .85, h, r * x, mid * sign * x];
            });
            const upperJoint = pet.design?.wings && pet.design?.biped ? "wing_upper." : "front_upper.";
            s.sweep("pauldron", rings, [[0, "chest"], [8, upperJoint + (sign === 1 ? "L" : "R")]], {
                sides: 18,
                shape(v) {
                    v.y += x * (.29 * v.c * v.c - .24 * v.c) * (1 - .37 * v.t / 5);
                    if (short) {
                        const flare = smooth(v.t / 4);
                        v.z -= x * .56 * flare;
                        v.y -= x * (.28 * v.c + .36 * v.c ** 2) * flare;
                        v.d *= .88 + .08 * flare;
                    }
                    if(pet.design?.dragon){
                        v.y+=x*.13*v.t/5*Math.cos(4.11*v.a+.572);
                        if(v.t>4)v.d*=1-.273*(v.t-4);
                    }
                },
                map: v => {
                    const u = Math.acos(v.c) / Math.PI;
                    // The hammered trim curves upwards at each corner.
                    // Keep its gold line on the turned edge of the plate.
                    if (fitted) return s.cloth(6, .965 - .93 * u,
                        .204 + .318 * Math.min(v.t / 3.84, 1) - .205 * (u-.5)**2);
                    return s.cloth(6, .92 - .84 * u, .078 + Math.min(v.t, 4.5) * .098);
                },
            });
        }
    }
    const gear = trailCloth(pet.id);
    const pleats = pet.pawStudy != null || pet.design?.deer || gear;
    const sections = pleats ? pet.shawl.flatMap((r, i) => i === 0 ? [r] :
        [.333, .667, 1].map(t => r.map((value, j) => mix(pet.shawl[i - 1][j], value, t)))) : pet.shawl;
    s.sweep("wrap", sections, [[0, "neck"], [sections.length - 1, "chest"]], {
        sides: 28,
        shape(v) {
            v.y -= Math.abs(v.s) * v.radius * .095;
            if (!pleats) return;
            // Gather fabric into the knot. Stagger the edges of the folds
            // along the ring so the tied cloth reads even in profile.
            const u = v.t / (sections.length - 1);
            const fold = Math.sin(Math.PI * (4.9 * u + .39 * v.s - .27 * v.c)) * Math.sin(u * Math.PI);
            const amount = 1 + .053 * fold + .02 * Math.cos(v.a * 3 + u * 5);
            v.d *= amount;
            v.z = mix(v.cz, v.z, amount);
            v.y += v.radius * (.078 * Math.sin(v.a * 2 + u * 2.46) + .017 * fold);
            if (hasVelvetCoat(pet.design) || pet.design?.seal || pet.design?.tuckWrap) {
                const inner = 1 - smooth(u / .115);
                v.d *= 1 - .47 * inner;
                v.z = mix(v.z, v.cz, .46 * inner);
                v.y += inner * v.radius * .14;
            }
            if (gear && pet.stockNeck) {
                // Run the underside of the scarf over a deep brisket.
                // Tuck the back under the mane without burying the knot.
                const r = pet.design.body[4];
                const reach = pet.design.brisket ?? .377;
                const gather = pet.design.brisket ? 1 - smooth(u / .246) : 0;
                v.z += r * (reach * (1 - .785 * gather) - .15 * u) * smooth((v.c + .47) / 1.47);
                v.d *= 1.071 + .24 * (reach - .377);
            }
            if (pet.design?.tuckWrap) {
                const edge = smooth((u-.862)/.138);
                const drape = Math.sin(u*Math.PI);
                const depth = smooth((v.c+.22)/1.22);
                v.z = mix(v.cz, v.z, 1 + .05*drape-.37*edge);
                v.d *= 1 + .051*drape-.35*edge;
                v.y -= (edge*.118 + depth*drape*.067)*v.radius;
                if(pet.stockNeck) {
                    v.z += depth*drape*.062*v.radius;
                    v.y += depth*(1-smooth(u/.24))*.208*v.radius;
                }
            }
        },
        map: v => {
            const u = Math.acos(v.c) / Math.PI;
            const t = v.t / (sections.length - 1);
            if (pet.design?.tuckWrap) return s.cloth(3, .089 + .81*u, .231+.702*t);
            return s.cloth(3, u, gear ? .048 + .912 * v.t / (sections.length - 1) : .15 + v.t * (pleats ? .06 : .18));
        },
    });
    if (pet.coat || pet.id.startsWith("starter-lightning")) return neckTie(s, pet);
    const [a, y, b, by, r] = pet.shawl[3];
    const z = mix(a, b, .7), d = -r * .71;
    s.joint("scarf", "chest", z, by - 8, d);
    s.sweep("scarf", [[z, by - .71 * r, z + .28 * r, by - .65 * r, r * .08, d],
        [z - .26 * r, by - .15 * r, z + .36 * r, by + .13 * r, r * .15, d * 1.19],
        [z - .52 * r, by + .36 * r, z + .25 * r, by + .67 * r, r * .11, d * 1.21],
        [z - .16 * r, by + .48 * r, z + .17 * r, by + .83 * r, r * .09, d * 1.17]],
    [[0, "chest"], [1.9, "scarf"]], { sides: 10, steps: 1, map: v => s.cloth(3, .28 + .22 * v.c, v.t / 3) });
}

function hasCheekFan(pet) {
    return !pet.stockNeck && !pet.design?.river && !pet.design?.hoof && !pet.design?.spring
        && !pet.details?.coat && !pet.design?.broad;
}
// Develop the rib cage and shoulder girdle without moving the joints,
// changing the sole plane or stretching the face painting.
function matureHound(pet, stage) {
    const limb = (leg, gain) => ({
        ...leg,
        path: leg.path.map(([a, y, b, width, ...rest], i) => {
            const mass = gain * (1 - .5 * i / (leg.path.length - 1));
            return [a - (b - a) * mass * .35, y, b + (b - a) * mass * .35, width * (1 + mass), ...rest];
        }),
        paw: leg.paw.map((v, i) => i === 4 ? v * (1 + gain * .55) : v),
    });
    const back = pet.back.map(([z, top, bottom, width], i) => {
        const shoulder = Math.exp(-(((i - 6.85) / 1.55) ** 2));
        const haunch = Math.exp(-(((i - 2.2) / 1.22) ** 2));
        const waist = Math.exp(-(((i - 4) / 1.08) ** 2));
        const depth = bottom - top;
        return [z, top - depth * (.07 * shoulder + .035 * haunch) * stage,
            bottom + depth * (.036 * shoulder - .047 * waist) * stage,
            width * (1 + stage * (.115 * shoulder + .064 * haunch - .03 * waist))];
    });
    return { ...pet, back, fore: limb(pet.fore, stage * .12), hind: limb(pet.hind, stage * .08),
        neck: pet.neck.map(([a, y, b, w, ...rest], i) =>
            [a, y, b, w * (1 + stage * .083 * Math.sin(Math.PI * i / (pet.neck.length - 1))), ...rest]),
        shawl: pet.shawl.map(([a, y, b, h, w, ...rest]) => [a, y, b, h, w * (1 + stage * .069), ...rest]) };
}

export function hound(pet, low) {
    if (costumes[pet.id]) return companionBody(pet,low);
    if (pet.id==="mythic-15" || pet.id==="legendary-15") return greatLion(pet,low);
    const lynx = pet.trim && pet.id === "legendary-12";
    if (lynx) pet = matureHound(pet, 1.46);
    if (pet.design?.headStudy) {
        const r=pet.design.body[4];
        const belly=pet.design.dig ? .206 : pet.pace==="pup" ? .141 : .078;
        const lift=pet.design.dig ? -.04 : pet.pace==="guardian" ? .191 : .086;
        pet = {...pet,back:pet.back.map(([z,y,base,w],i)=>{
            const hip=Math.exp(-(((i-2.91)/1.87)**2));
            const chest=Math.exp(-(((i-6.11)/1.68)**2));
            return [z,y-r*(hip*.063+chest*lift),base+r*belly*hip,w*(1+hip*.146+chest*.07)];
        })};
    }
    if (pet.contour) {
        // Round the haunch, draw in the waist and turn the keel into the neck.
        const r = pet.design.body[4];
        const arch = pet.design.cat
            ? [0, .06, .19, .21, -.06, -.12, .12, .18, .09, 0, 0]
            : [0, .04, .13, .16, .01, -.12, -.01, .08, .09, 0, 0];
        const river = pet.design.river && !pet.design.seal;
        const belly = river ? [-.013,-.087,-.223,-.281,-.19,-.164,-.112,-.042,-.084,-.237,-.12]
            : [0, 0, -.02, -.055, -.18, -.065, .04, .045, -.05, -.19, -.11];
        const width = river ? [1,.97,.925,.91,.913,.928,.978,.987,.948,.925,1]
            : [1, 1, 1.01, 1.04, .93, .96, 1.06, 1.04, .98, .94, 1];
        pet = { ...pet, back: pet.back.map(([z, y, base, w], i) =>
            [z, y - r * arch[i], base + r * belly[i], w * width[i]]) };
        if (river) {
            // Carry the root of the tail through the upper third of the
            // rump. Keep the curve under it clear of the swinging thigh.
            pet.back[0][0] += .181*r;
            pet.back[1][0] += .084*r;
            pet.back[0][1] -= .208*r;
            pet.back[0][2] -= .208*r;
            pet.back[1][2] -= .085*r;
            if (!pet.design.broad) {
                // The near hind foot on the side study is already trailing.
                // Return it under the pelvis for the rig's neutral stance.
                // Otherwise the long tibia pinches when the foot swings in.
                const { hind } = pet;
                const delta=(hind.joint[0]-hind.joint[4])*.366;
                pet.hind={...hind,
                    joint:hind.joint.map((n,i)=>i===4?n+delta:n),
                    paw:hind.paw.map((n,i)=>i<2?n+delta:n),
                };
            }
            const taper = !pet.design.broad ? [1.22,1.16,1.034,1,1,1,1]
                : pet.design.otter ? [1.68,1.296,1.11,.981,.808,.81,1]
                : pet.id==="rare-30" ? [1.32,1.05,.847,.791,.72,.663,.732,1]
                : pet.id==="rare-41" ? [1.24,1,.847,.708,.627,.649,.713,1]
                : [1.26,1.09,1,1,1,1,1,1];
            pet.tail = sweepPath(pet.design.plume.map(([z,y,w],i)=>[z,y,w*taper[i]]));
        }
    }
    const s = sculpt(pet, low);
    const { fore, hind, head } = pet;
    const hip = hind.joint[0], shoulder = fore.joint[0], midBack = (hip + shoulder) / 2;
    s.joint("pelvis", "root", hip, hind.joint[1]);
    s.joint("spine", "pelvis", midBack, (fore.joint[1] + hind.joint[1]) / 2);
    s.joint("chest", "spine", shoulder, fore.joint[1]);
    s.joint("neck", "chest", ...mid(pet.shawl[1]));
    s.joint("head", "neck", head.back + 2, head.eye[1]);
    const torso = v => bind([[hip, "pelvis"], [midBack, "spine"], [shoulder, "chest"]], v.z);
    const hoof = pet.design?.hoof || pet.design?.broad || pet.design?.river;
    const fur = napeStudy.has(pet.id);
    const pelt = pet.details?.coat != null;
    const breast = v => hoof ? s.cloth(2, .02 + Math.abs(v.d) / pet.fore.x * .4,
        .07 + (v.y - head.eye[1]) / (fore.joint[1] - head.eye[1] + 2*fore.x) * .9)
        : s.cloth(2, .15 + Math.abs(v.d) / pet.fore.x * .406,
        .5 + (v.y - fore.joint[1]) / pet.fore.x * .224);
    s.sweep("torso", pet.back.map(([z, top, bottom, w]) => [z, bottom, z, top, w]), torso, {
        steps: pet.contour ? 6 : 2,
        distanceSteps: pet.contour ? 2 : 1,
        groom: pet.contour || lynx ? { count: 1350, style: (t, c, side) => t > 1 && t < 6.2 && c > -.3
            ? { along: -1, across: -.37 * side, length: pet.design.body[4] * (pet.design.river && !pet.design.seal ? .22 : .32),
                lift: .26, spread: .31, curl: .18 }
            : c < -.26 && t > 4.7 && t < 9.65
            ? { along: -.92, across: .27 * side, length: pet.design.body[4] * (t > 7 ? .4 : .24),
                lift: .35, spread: .21 } : null } : pet.design?.headStudy ? {
            count:1230,style:(t,c,side)=> t>1.23 && t<8.4 && c<.62
                ? { along:-.86,across:.77*side,length:pet.hind.x*.43,lift:.31,spread:.151 } : null,
        } : undefined,
        sides: pet.contour ? 32 : 24, split: hoof || fur || pelt ? undefined : v => v.t >= 7,
        chart: hoof ? "chest" : fur || pelt ? "rump" : undefined,
        blend: v => (fur || pelt) && v.t < 4 ? smooth((3.23 - v.t) / 1.94) : pet.design?.haunch && v.t < 3
            ? smooth((2.45-v.t)/1.82) : smooth((v.t - 6.3)/2.5),
        map: (v, f) => pet.design?.headStudy ? forestCoat(s,pet,v.t/10,Math.acos(v.c)/Math.PI)
            : f && (fur || pelt) && v.t < 4
            ? s.cloth(8, .48 + .476 * Math.abs(v.d) / (pet.hind.x * 2), .5 - .445 * v.c)
            : f && pet.design?.haunch && v.t < 3
            ? s.cloth(0,.08+.83*Math.abs(v.d)/pet.design.body[4],.49-.46*v.c)
            : f ? pet.coat ? breast(v)
            : s.cloth(2, .5 + v.d / pet.fore.x * .24, .45 + (v.y - fore.joint[1]) / pet.fore.x * .22) : s.flank(v.z, v.y),
    });
    // On the lightning family the mask painting includes the shadow cast by
    // the jaw. Follow the curve of the throat to carry it into the neck fur.
    function throat(v) {
        const [, , mx, my, , , , , scale] = pet.portrait;
        const y = pet.mask[1] + pet.mask[3] - my - 62;
        return s.mask(mx - scale * (35 + Math.acos(v.c) * 76),
            my + scale * 13 + y * v.t / (pet.neck.length - 1));
    }
    s.sweep("ruff", pet.stockNeck ?? vertical(pet.neck), [[0, "head"], [1.7, "neck"], [4.6, "chest"]], {
        sides: 24, chart: "ruff",
        shape(v) {
            if (pet.design?.tuckWrap) {
                const gather = .106*smooth((4.731-v.t)/1.877);
                v.z = mix(v.z,v.cz,gather);
                v.d *= 1-gather;
            }
            if (!fur) return;
            const inset = smooth((1.22 - v.t) / 1.17);
            v.z = mix(v.z, head.eye[0] - pet.portrait[8] * 53, inset * .82);
            v.d *= 1 - .45 * inset;
        },
        blend: v => smooth((v.c + .36) / .79),
        map: (v, f) => pet.design?.headStudy ? forestCoat(s,pet,1-v.t/6,Math.acos(v.c)/Math.PI)
            : f ? pet.stockNeck ? s.cloth(2, .12 + .26*Math.acos(v.c), .03 + .153*v.t)
            : pet.coat ? breast(v) : throat(v)
            : fur || pelt ? s.cloth(8, .489 + .239 * Math.acos(-v.c), .034 + v.t * .145)
            : s.cloth(0, .5 + .24 * Math.acos(-v.c), .05 + v.t * .125),
        groom: { count: hoof ? 934 : pet.coat ? 526 : 1030, style: (t, c, l) => !pet.coat
            ? t > .68 && t < (pet.pace === "guardian" ? 3.45 : pet.pace === "pup" ? 1.97 : 2.32) && c > -.74
                ? { along: .94, across: .43 * l, length: pet.fore.x * (pet.pace === "guardian" ? .65 : .432),
                    lift: .36, spread: .097 }
                : null
            : pelt && pet.design?.river && t < 3.4
            ? t > .88 && c < -.18
                ? { along: .96, across: -.28 * l, length: pet.fore.x * .48, lift: .26, spread: .12 }
                : null
            : (pet.stockNeck || pet.design?.tuckWrap) && t > .62 && t < 3.8
            ? null : hoof && t > .81 && t < 4
            ? { along: .84, across: l * .38, length: pet.fore.x * .68, lift: .31, spread: .17 }
            : pet.coat && t > 3.6 && t < 5.9 && c > -.02
            ? { along: 1, across: -l * .47, length: pet.fore.x * .56, spread: .145, lift: .255 }
            : t > 1 && t < 3.1 && Math.abs(c) < .75
            ? { along: 1, across: l * .26, length: pet.fore.x * .36, lift: .29, spread: .13 } : null },
    });
    for (const [side, sign] of [["L", 1], ["R", -1]]) {
        leg(s, pet, "hind", side, sign);
        leg(s, pet, "front", side, sign);
    }
    const shaped = pet.tail ? plumeForm(pet) : pet;
    const tail = pet.tail ? growTail(s, pet, shaped) : undefined;
    mantle(s, pet, torso);
    if (pet.contour || pet.trim) shoulderPlumes(s, pet, torso);
    if (pet.design?.quills || pet.design?.scales) backCover(s, pet, torso, tail);
    if (pet.trim && ["standard-46", "rare-49", "rare-9"].includes(pet.id)) woodland(s,pet,torso);
    if (pet.design?.deer && pet.design?.mane) sweptMane(s, pet);
    else if (pet.design?.hoof && pet.design?.mane && !pet.design.stocky) flowingMane(s, pet);
    else if (pet.design?.mane) sweptMane(s, pet);
    if (pet.design?.fan) plumeFan(s, pet, pet.design.fan);
    if (pet.design?.headStudy === "mole") moleHead(s,pet);
    else if (pet.design?.muzzle === "bear") winterMuzzle(s,pet);
    else if (pet.design?.muzzle) longHead(s,pet);
    else face(s, pet);
    if (hasCheekFan(pet)) foxCrown(s, pet);
    elementalMane(s, pet);
    if (shaped !== pet) foxPlume(s, shaped, tail);
    if (pet.trim && pet.design?.tine) kirinTail(s, pet, tail);
    headdress(s, pet);
    if (pet.design?.tine) antlers(s, pet);
    crests(s, pet);
    if (pet.design?.cat || pet.design?.river || pet.design?.vibrissae) whiskers(s, pet);
    return s.finish();
}

function growTail(s, pet, shaped) {
    s.joint("tail_1", "pelvis", ...mid(pet.tail[0]));
    s.joint("tail_2", "tail_1", ...mid(pet.tail[2]));
    s.joint("tail_3", "tail_2", ...mid(pet.tail[4]));
    const tail = [[0, "pelvis"], [1, "tail_1"], [3, "tail_2"], [5, "tail_3"]];
    const fine = pet.design?.river && !pet.design.broad;
    const velvet = hasVelvetCoat(pet.design);
    const jerboa = pet.id === "rare-42" && pet.trim;
    s.sweep("tail", shaped.tail, tail, { sides: 20, steps: jerboa ? 6 : 3,
        // A slender tail with a tight curl still needs the arc between
        // its landmarks at battle distance. Reduce around the shaft only.
        distanceSteps: jerboa ? 4 : pet.trim && pet.design?.spring ? 3 : velvet || (pet.contour && pet.design.slick) ? 2 : pet.design?.smoothTail && (pet.design.spring || pet.design.vibrissae) ? 3 : 1,
        chart: pet.pawStudy != null ? "tailcoat" : undefined,
        blend: v => fine ? .81 : smooth((2.28 - v.t) / 1.87),
        map: (v, f) => jerboa ? s.wild(v.t>10.85?"frost":"night",.519+.42*v.s,.069+.067*v.t)
            : pet.id === "legendary-26" && pet.trim
            ? s.wild("night",.48+.449*v.s,.064+.083*v.t)
            : pet.design?.headStudy ? forestCoat(s,pet,1-v.t/5,Math.acos(v.c)/Math.PI)
            : f ? s.cloth(8, .062 + .876 * Math.acos(v.c) / Math.PI, .09 + (fine ? .146 : .353) * v.t)
            : pet.coat ? s.flank(mix(v.cz, v.z, .91), mix(v.cy, v.y, .91))
            : s.cloth(1, .1 + Math.acos(v.c) * .25, .99 - .98 * v.t / (pet.tail.length - 1)),
        groom: velvet ? { count: 614, style(t, c, lateral) {
            const tip = smooth((t + 4.6 - pet.tail.length) / 2.9);
            return t < .54 || t > pet.tail.length - 1.63 ? null
                : { along: 1, across: .17 * lateral, length: pet.hind.x * (.29 + .12 * tip), lift: .212, spread: .144 };
        } } : pet.design?.smoothTail ? null : { count: pet.coat ? 509 : 332, style: (t, c, lateral) => t > .35 && t < (pet.coat ? pet.tail.length - 1.24 : 6.8) && c > -.65
            ? { along: .91, across: lateral * .16, length: pet.hind.x * .7, lift: .29 } : null },
    });
    if(jerboa){
        // The tail itself is slender. The black and white flag at the
        // tip swings with the last tail bone, with its own soft fringe.
        for(let i=-2;i<=2;i++){
            const path=[[156,955,4],[130,930,10],[98,925,13],[65,939,10],[42,965,6],[30,1007,.29]]
                .map(([z,y,r],j)=>[z+i*(2-j)*2.1,y-i*j*2.82,r,r*.82,i*(3+j*1.44)]);
            s.sweep("brush",sweepPath(path),"tail_3",{
                sides:10,steps:4,distanceSteps:2,
                map:v=>s.wild(v.t>2.66?"frost":"night",.5+.412*v.s,.061+.175*v.t),
                groom:{count:89,style:t=>t>1.45&&t<4.45?{along:1,across:.17*i,length:15,lift:.19}:null},
            });
        }
    }
    return tail;
}
