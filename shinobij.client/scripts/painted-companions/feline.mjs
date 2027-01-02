import { sweepPath } from "./trail.mjs";

// Keep the whisker roots and raised nose on the same shortened profile.
export function muzzleLength(pet) {
    if (pet.contour && pet.design.river && pet.design.slick) {
        if (pet.design.otter) return .627;
        return pet.id === "rare-34" ? .951 : pet.id === "rare-41" ? .771 : .864;
    }
    if (!pet.design?.cat) return 1;
    if (pet.id === "standard-2" || pet.id === "rare-2") return .701;
    return ["rare-12", "rare-26", "rare-29", "rare-32"].includes(pet.id) ? .796 : .9;
}

// Each whisker grows from inside the cheek pad, flares out and down,
// and tapers to a point. The root, tip and jaw share one skull pivot.
export function whiskers(s, pet) {
    const { head, design } = pet;
    const [ex, ey] = head.eye;
    const f = head.scale;
    const depth = (head.nose[0] - ex) / 35 * muzzleLength(pet);
    if (design.lion) {
        const mane = [[-21, -38, 35, 37], [-37, -56, 56, 59], [-53, -64, 81, 74],
            [-77, -66, 93, 78], [-100, -50, 88, 72], [-128, -28, 92, 60], [-142, 16, 76, 37], [-152, 35, 61, 12]];
        const [x, y, w, height] = design.lion;
        s.sweep("lion_ruff", mane.map(([z, top, bot, width]) =>
            [ex + z * f, ey + bot * f, ex + z * f, ey + top * f, width * f]),
        [[0, "head"], [3, "head"], [5, "neck"], [7, "chest"]], {
            sides: 32, steps: 3,
            shape(v) {
                v.d += Math.sin(v.a * 6 + v.t * .59) * 4 * f;
                v.y += Math.cos(v.a * 8 - .36 * v.t) * 5 * f;
            },
            map: v => s.face(x + w * (1 - v.t / 7), y + height * Math.acos(v.c) / Math.PI),
            groom: { count: 1530, style: (t, c, l) => t > .65 && t < 6 ? {
                along: 1, across: Math.sign(l) * (.48 - .18 * c), length: (21 + 5 * c) * f,
                lift: .268, spread: .127,
            } : null },
        });
    }
    for (const [side, sign] of [["L", 1], ["R", -1]]) {
        const at = (z, y, x, radius) => [ex + z * depth, ey + y * f, f * radius, f * radius, f * x * sign];
        // Retain the outer whiskers at distance. Their sweep can define
        // the bounds of the face and the framed size of the entire animal.
        const sparse = s.low && (pet.trim || pet.contour);
        if (!s.low || sparse) for (let i = 0; i < 5; i += sparse ? 2 : 1) {
            const length = 61 + 12 * Math.sin(3 * i);
            const drop = 4.6 * i;
            const flare = [at(16, 13 + i * 2.1, 8, .48), at(22, 14 + 1.7 * i, 15, .41),
                at(25, 12 + 3.6 * i, 30, .394), at(19, 11 + drop, length * .76, .28), at(8 - i, 13 + drop * 1.65, length, .05)];
            if(design.seal){
                for(const p of flare){
                    p[2]*=.73;
                    p[3]*=.73;
                    p[4]*=.827;
                }
            }
            const fine = (design.river && !design.seal) || design.vibrissae;
            if (fine) {
                // Shorter, fine whiskers sweep back over the round river
                // muzzle. Keep the far tips below the bridge in profile.
                for (const [j, p] of flare.entries()) {
                    const t = j / (flare.length - 1);
                    p[0] = ex + depth * (14 + 34 * t - 45 * t * t);
                    p[1] = ey + f * (14 + i * 1.81 + (i - 2.42) * 2.3 * t + (i + 2) * t * t);
                    if (design.vibrissae) {
                        p[0] = ex + depth * (23 + 7*t - 20*t*t);
                        p[1] += (head.nose[1] - ey - f*14)*.61;
                    }
                    p[2] *= .71;
                    p[3] *= .71;
                    p[4] = f * sign * (7 + (length * .89 - 7) * t);
                }
            }
            s.sweep("whisker", sweepPath(flare), "head", {
                sides: 6, ...(fine ? { steps: 4 } : {}), map: v => design.seal ? s.wild("ink silk",.48+.357*v.c,.05+.183*v.t) : s.cloth(2, .36, .61 + .08 * v.c),
            });
        }
        const frost = pet.trim && pet.id === "legendary-12";
        const tuft = frost ? design.tuft * 1.53 : design.tuft;
        if (tuft) {
            const z = ex - 42 * f;
            const y = head.ear[0][1];
            const locks = [0, -3, 4, 6, -5];
            for (const [i, offset] of locks.entries()) {
                const lock = (u, w) => [z + (offset - 16 * u * u) * f, y + (12 - tuft * u * (1 + .16 * Math.sin(i))) * f,
                    w * f, w * f, (34 + (frost ? 16 : 8) * u + .58 * offset) * f * sign];
                s.sweep("tuft", sweepPath([lock(0, 2), lock(.27, 2.8), lock(.55, 2.1), lock(.8, 1.1), lock(1, .06)]),
                    "ear." + side, { sides: 6, map: v => s.mask(pet.portrait[4] + 5 * v.c, pet.portrait[5] + 5 - 2 * v.t) });
            }
        }
        if (design.sabres) {
            if (pet.trim && pet.id === "legendary-4") {
                const steel = [at(15,19,12,6.3),at(22,24,14,6.7),at(26,31,15,6.5),
                    at(27,42,16,5.1),at(24,54,16,3.7),at(18,65,15,1.7),at(12,71,14,.18)];
                s.sweep("sabre",sweepPath(steel),"head",{
                    sides:12,steps:3,distanceSteps:2,
                    map:v=>s.wild("steel",.49+.442*v.c,.9-.136*v.t),
                });
                s.sweep("fang band",sweepPath([at(22,24,14,6.4),at(24,27,14,7.47),at(26,30,15,6.2)]),
                    "head",{sides:12,map:v=>s.wild("gold",.5+.451*v.c,.21+.32*v.t)});
                continue;
            }
            const fang = [at(17, 22, 11, 5.6), at(21, 27, 14, 5.4), at(22, 33, 14, 4.9),
                at(20, 46, 15, 3.1), at(14, 57, 14, .2)];
            s.sweep("sabre", sweepPath(fang), "head", { sides: 10, map: v => s.face(931 - 4.1 * v.t + 4 * v.c, 624 + 9 * v.t) });
        }
    }
}
