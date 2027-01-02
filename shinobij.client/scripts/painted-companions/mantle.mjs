import { mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// A raised cloth knot at the edge of the collar. Root both loose ends
// inside it. The knot and the first few rows travel with the wrap.
export function neckTie(s, pet) {
    const [a, ay, b, by, r] = pet.shawl[2];
    const cz = mix(a, b, .74), cy = mix(ay, by, .74);
    const d = -r * (pet.stockNeck && pet.details ? .963 : .862);
    s.joint("scarf", "chest", cz, cy, d);
    const list = [[-.29, .045], [-.23, .188], [-.07, .252], [.11, .246], [.21, .16], [.25, .042]];
    const knot = list.map(([y, r0]) => [cz - r0 * r, cy + y * r, cz + r0 * r, cy + y * r, r0 * r * .94, d]);
    s.sweep("knot", knot, [[0, "neck"], [3.2, "chest"]], {
        sides: 16,
        shape(v) { v.y += (v.z - cz) * .44; },
        map: v => s.cloth(3, .5 + v.c * .38, .055 + v.t * .17),
    });
    for (const sign of [-1, 1]) {
        const fringe = [[0, .05, .062], [.2, .14, .088], [.51, .164, .101], [.82, .211, .08],
            [.97, .238, .065], [1, .218, .035]];
        const sides = fringe.map(([t, w, radius]) => {
            const z = cz + t * (-.22 + sign * .26) * r;
            const y = cy + r * t * (sign > 0 ? 1.1 : .86);
            return [z - w * r, y, z + w * r, y, radius * r, d - t * (.18 + sign * .04) * r, t];
        });
        s.sweep("linen", sides, [[0, "chest"], [2.8, "scarf"]], {
            sides: 16, shape(v) {
                const u = v.other[0];
                v.d += (.048 * Math.cos(v.c * 5) - .188 * Math.sin(u * 2.8)) * r * u;
                v.y += r * u * (.135 * Math.cos(v.c * 3) + sign * v.c * .19);
            },
            map: v => s.cloth(3, .48 + .39 * v.c, v.other[0] * .97),
        });
    }
}

export function sweptMane(s, pet) {
    const { head: h, design: d } = pet;
    const [ex, ey] = h.eye;
    const f = h.scale, length = d.mane;
    const [x, y, width, height] = d.manePaint ?? [ex - 129 * f, ey - 38 * f, 66 * f, 65 * f];
    const tuft = (z, y0, w, radius, t) => [ex + f * (z - w), ey + f * y0,
        ex + f * (z + w), ey + f * y0, f * radius, 0, t];
    // Sweep a single crest down the nape, growing longer as the ruff
    // reaches the shoulder. Locks share its skin all the way to the tip.
    const crested = pet.pawStudy != null;
    const short = pet.stockNeck && pet.details;
    const rows = [tuft(-45,-34,7,9,0), crested ? tuft(-58,-27,13,21,.11) : tuft(-61,-31,17,26,.11),
        tuft(-67,-15,16 + 8 * length,41,.26), tuft(-73,3,23 + 11 * length,49,.46),
        tuft(-80,26,28 + 15 * length,51,.72), tuft(-86,47,25 + 11 * length,39,.9), tuft(-77,63,9,22,1)];
    s.sweep("hackles", rows, [[0, "head"], [2, "head"], [4, "neck"], [6, "chest"]], {
        sides: 28, steps: 3,
        shape(v) {
            v.z -= f * (5 * Math.cos(4 * v.a - v.t) + v.other[0] * length * 18);
        },
        // Carry the same dark-to-light fur through the overlap at the
        // skull, transitioning to the long mane at the shoulders.
        chart: crested ? "hackles" : undefined,
        blend: v => smooth((.792 - v.other[0]) / .48),
        map: (v, nape) => nape
            ? s.cloth(8, .494 + .226 * Math.acos(-v.c), .043 + .952 * v.other[0])
            : s.flank(x + width * (.94 - .89 * Math.acos(v.c) / Math.PI), y + height * v.other[0]),
        groom: {
            count: 1080,
            style: (t, c, lateral) => t > (crested ? 1.19 : 1.7) && t < (short ? 4.95 : 5.75) && c < .56 ? {
                along: .52 + .089 * t, across: Math.sign(lateral) * (1.25 + c),
                length: (short ? 11 + 6 * length : 15 + 16 * length) * f * Math.min(1, (t - (crested ? .45 : 1)) * .49),
                spread: .116, lift: .37,
            } : null,
        },
    });
}

// Four pairs around the central brush. Fan out in depth first, then
// curl the last third of each brush so neighbouring tips part in profile.
function windBrush(z, y, r, i, x, reach, dy, size) {
    const lane=Math.floor(i/2), side=Math.sign(x);
    const spread=[2.07, 3.25, 3.52, 2.14][lane];
    const rise=[-1.24,-.71,-.36,.05][lane];
    const curl=[.82,.53,-.47,-.82][lane];
    const loop=(t, radius, tip)=>{
        const wave = Math.sin(Math.PI*t), flare = Math.sin(2*Math.PI*t);
        const along = t*reach*(1+.077*side) + r*(.35*wave+.73*tip);
        const up = rise*t + .19*side*t + .46*flare - .41*wave + curl*tip;
        const lateral = x*.22*t + r*side*(spread*t-.17*flare-.44*tip);
        return [z-along, y+t*dy+r*up, r*radius*size*1.12, r*radius*size*.91, lateral];
    };
    return [loop(0,.194,0), loop(.153,.288,0), loop(.326,.477,0), loop(.5,.602,0),
        loop(.672,.584,.038), loop(.811,.467,.183), loop(.923,.273,.51), loop(1,.013,1)];
}

// The guardian carries one high central roll and three heavier brushes.
// Keep the high brush to the far side of the roll from the root onward.
const forkedBrushes = {
    "mythic-4": [
        [[0,0,15,0],[27,22,22,42],[68,51,32,71],[123,88,41,84],
            [175,121,39,93],[213,127,28,81],[253,118,15,52],[282,94,.63,27]],
        [[0,0,16,0],[41,24,22,-38],[80,54,35,-87],[127,70,41,-108],
            [174,66,38,-117],[212,45,28,-141],[248,31,18,-151],[285,44,.6,-159]],
        [[0,0,16,0],[39,-23,23,36],[71,-67,37,74],[107,-129,44,91],
            [164,-163,44,93],[217,-173,33,64],[276,-165,18,29],[318,-142,.7,-15]],
    ],
    "legendary-24": [
        [[0,0,17,0],[31,35,21,-31],[76,61,31,-61],[122,78,39,-77],
            [157,77,35,-79],[191,61,26,-91],[225,56,16,-114],[264,71,.6,-121]],
        [[0,0,16,0],[15,-37,21,23],[44,-78,34,46],[88,-107,39,70],
            [132,-121,36,86],[176,-116,27,101],[202,-119,15,117],[230,-142,.7,141]],
    ],
};

export function plumeFan(s, pet, slots) {
    const [base, next] = pet.tail;
    const z = (base[0] + base[2]) / 2, y = (base[1] + base[3]) / 2;
    const r = pet.design.body[4];
    const root = Math.min(z - r * .34, (next[0] + next[2]) / 2);
    for (const [i, [dz, dy, radius = 1, x = 0, shape = 1]] of slots.entries()) {
        const bone = "fan_" + i;
        const reach = Math.abs(dz);
        s.joint(bone, "tail_1", root, y);
        const bend = r * shape;
        const section = (t, d, h, w) => [z - t * reach + d * r, y + dy * t + h * bend, r * w * radius, r * w * radius, x * t];
        const wind = pet.trim && pet.id === "mythic-0";
        const fork = pet.trim && forkedBrushes[pet.id];
        const plume = wind ? windBrush(z,y,r,i,x,reach,dy,radius) :
            fork ? fork[i].map(([a,b,w,c])=>[z-a,y+b,w,w*.92,c]) :
            [section(0, 0, 0, .197), section(.2, 0, -.06, .38), section(.46, 0, -.33, .6),
            section(.68, 0, -.68, .686), section(.87, 0, -.8, .57),
            section(.957, 0, -.68, .31), section(1, 0, -.57, .14), section(1.044, 0, -.47, .018)];
        s.sweep("plume", sweepPath(plume), [[0,"pelvis"], [1, "tail_1"], [3.3, bone]], {
            sides: wind || fork ? 18 : 14, steps: wind || fork ? 4 : 2, distanceSteps: wind || fork ? 2 : 1,
            map: v => s.cloth(1, .5 + .39 * v.c, 1 - v.t / 7),
            groom: { count: 194, style: (t, c, l) => t > .89 && t < 6.19 ? {
                along: 1, across: .32 * l, length: r * (.49 - .22 * smooth((t - 4.5) / 1.77)), spread: .112, lift: .326,
            } : null },
        });
    }
}

export function headdress(s, pet) {
    const { design: d, head: h } = pet;
    const [ex, ey] = h.eye, r = h.scale;
    if (d?.horns) for (const sign of [-1,1]) {
        const curve = [[-22,-23,11,18], [-16,-33,12,19], [-12,-43,10,24],
            [-12,-53,7,29], [-17,-61,4.7,31], [-20,-69,2,28], [-19,-73,.35,26]];
        const horn = sweepPath(curve.map(([z, y, w, distance]) => [ex + r*z, ey + r*y, w*r, w*r, sign * r * distance]));
        s.sweep("horn", horn, "head", {
            sides: 14,
            map: v => s.face(897 + 11 * v.c - 12 * Math.sin(v.t * .71), 1267 - 15 * v.t),
        });
    }
    if (d?.crystals) for (const sign of [-1,1]) for (let i = 0; i < 4; i++) {
        const reach = pet.fore.x;
        const z = d.body[2] - (i * .48 + 1.1) * reach, y = d.body[3] - (1.03 + .14 * i) * reach;
        const axis = (u, w) => [z - reach * 2.2 * u, y - reach * (2.38 - .32 * i) * u,
            w * reach, w * reach * .76, sign * reach * (.53 + .92 * u)];
        s.sweep("crystal", sweepPath([axis(0, .12), axis(.43, .33), axis(.62, .36), axis(1, .009)]),
            [[0, "chest"], [4, "spine"]], { sides: 6, steps: 1, map: v => s.flank(361 - 17 * v.t + 9 * v.c, 890 - 11 * v.t - 7 * v.c) });
    }
}
